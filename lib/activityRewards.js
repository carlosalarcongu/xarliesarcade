'use strict';

const path = require('path');
const { randomUUID } = require('crypto');
const Database = require('better-sqlite3');
const {
    ensureAccountPointsSchema,
    resolveAccountIdForGamePlayer
} = require('./accountPoints');
const {
    getDefaultNotificationCenter,
    notifyPointsAwarded,
    gameLabel
} = require('./arcadeNotifications');
const { addRankBonus, publishRankBonus } = require('./rankPerks');

let db = null;

function getDb() {
    if (process.env.XARLIESARCADE_TEST === '1') {
        throw new Error('Las pruebas deben inyectar una base SQLite aislada.');
    }
    if (db) return db;

    db = new Database(path.join(__dirname, '../arcade.db'));
    db.pragma('busy_timeout = 5000');

    const { ensurePlayerPointsTable } = require('./playerPoints');
    ensurePlayerPointsTable(db);

    db.exec(`
        CREATE TABLE IF NOT EXISTS activity_point_rewards (
            event_key TEXT NOT NULL,
            player_key TEXT NOT NULL,
            entry_id TEXT NOT NULL UNIQUE,
            createdAt TEXT NOT NULL,
            PRIMARY KEY (event_key, player_key)
        );
        CREATE INDEX IF NOT EXISTS idx_activity_rewards_created
        ON activity_point_rewards(createdAt);
    `);

    ensureAccountPointsSchema(db);

    return db;
}

function normalizePlayer(value) {
    if (typeof value !== 'string') return '';
    const player = value.trim().toLowerCase();

    if (!player || player.length > 80 ||
        player === 'anónimo' || player === 'anonimo') return '';

    return player;
}

function beginActivitySession(room, game, roomId) {
    if (!room || typeof room !== 'object') return '';

    const id = randomUUID();
    room.__pointsActivitySession = {
        id,
        game: String(game || '').slice(0, 32),
        roomId: String(roomId || '').slice(0, 60)
    };

    return id;
}

function awardActivity(io, options = {}, databaseOverride = null) {
    try {
        const game = String(options.game || '').trim().toLowerCase();
        const roomId = String(options.roomId || '').trim().slice(0, 60);
        const activityId = String(options.activityId || '').trim().slice(0, 100);

        if (!game || !activityId || !Array.isArray(options.rewards)) return [];

        const eventKey = 'activity:' + game + ':' + roomId + ':' + activityId;
        const aggregated = new Map();

        for (const reward of options.rewards) {
            if (!reward || typeof reward !== 'object') continue;

            const player = normalizePlayer(reward.player);
            const points = Number(reward.points);

            if (!player || !Number.isInteger(points) || points <= 0 || points > 10000) {
                continue;
            }

            if (!aggregated.has(player)) {
                aggregated.set(player, { player, points: 0, reasons: [] });
            }

            const item = aggregated.get(player);
            item.points += points;

            if (reward.reason) item.reasons.push(String(reward.reason));
        }

        if (!aggregated.size) return [];

        const database = databaseOverride || getDb();
        if (!database || typeof database.prepare !== 'function') {
            throw new Error('Base de datos de actividad no válida.');
        }
        ensureAccountPointsSchema(database);

        const transaction = database.transaction(items => {
            const results = [];

            const claim = database.prepare(`
                INSERT OR IGNORE INTO activity_point_rewards
                (event_key, player_key, entry_id, createdAt, account_id)
                VALUES (?, ?, ?, ?, ?)
            `);

            const insertPoint = database.prepare(`
                INSERT INTO player_points
                (id, player, points, source, room, reason, createdAt, account_id)
                VALUES (?, ?, ?, 'juego', ?, ?, ?, ?)
            `);

            const getAccountTotal = database.prepare(`
                SELECT COALESCE(SUM(points), 0) AS total
                FROM player_points
                WHERE account_id = ?
            `);

            const getPlayerTotal = database.prepare(`
                SELECT COALESCE(SUM(points), 0) AS total
                FROM player_points
                WHERE account_id IS NULL
                  AND LOWER(TRIM(player)) = ?
            `);

            for (const item of items) {
                const id = 'pts_' + Date.now() + '_' + randomUUID().slice(0, 12);
                const createdAt = new Date().toISOString();

                const accountId = resolveAccountIdForGamePlayer(
                    database, game, item.player
                );

                const claimed = claim.run(
                    eventKey, item.player, id, createdAt, accountId
                );

                // No volver a premiar al mismo jugador por el mismo resultado.
                if (claimed.changes !== 1) continue;

                const reason = [...new Set(item.reasons)].join(' · ').slice(0, 200)
                    || 'Recompensa por actividad: ' + game;

                insertPoint.run(
                    id, item.player, item.points, roomId, reason,
                    createdAt, accountId
                );

                // Extra por rango (Habitual ×1.25, Whitelist ×1.5).
                const rankBonus = addRankBonus(database, {
                    accountId, player: item.player, basePoints: item.points, room: roomId
                });

                const total = accountId
                    ? getAccountTotal.get(accountId)
                    : getPlayerTotal.get(item.player);

                results.push({
                    accountId,
                    entry: {
                        id,
                        player: item.player,
                        points: item.points,
                        source: 'juego',
                        room: roomId,
                        reason,
                        createdAt
                    },
                    totalPoints: Number(total?.total || 0)
                });
                if (rankBonus) {
                    results.push({
                        accountId,
                        rankBonus: true,
                        entry: rankBonus,
                        totalPoints: Number(total?.total || 0)
                    });
                }
            }

            return results;
        });

        const results = transaction([...aggregated.values()]);

        for (const result of results) {
            try {
                io?.emit('points:updated', {
                    player: result.entry.player,
                    totalPoints: result.totalPoints,
                    entry: result.entry
                });
            } catch (error) {
                console.error('[activityRewards] Error notificando puntos:', error);
            }
        }

        // Aviso general a cada jugador premiado (una vez por apunte).
        const center = getDefaultNotificationCenter();
        for (const result of results) {
            if (result.rankBonus) {
                publishRankBonus(center, result.entry, { accountId: result.accountId, game });
                continue;
            }
            try {
                notifyPointsAwarded(center, {
                    entry: result.entry,
                    accountId: result.accountId,
                    game,
                    label: gameLabel(game)
                });
            } catch (error) {
                console.error('[activityRewards] Error creando el aviso de puntos:', error);
            }
        }

        if (results.length) {
            console.log('[activityRewards] ' + game + '/' + roomId +
                ': ' + results.length + ' jugadores premiados');
        }

        return results;
    } catch (error) {
        console.error('[activityRewards] Error concediendo recompensas:', error);
        return [];
    }
}

module.exports = { beginActivitySession, awardActivity };
