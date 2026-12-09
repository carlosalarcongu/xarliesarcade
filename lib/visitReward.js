'use strict';

// Recompensa por visita: +5/+8/+10 xarcoins según rango (lib/rankPerks.js)
// al saldo de una cuenta verificada cada vez
// que abre Xarlie's Arcade, como máximo una vez por hora (ventana móvil de
// 60 minutos desde la última recompensa, no por hora de reloj).
//
// Se llama cuando el servidor verifica la sesión del socket (restaurar sesión
// o iniciar sesión). La identidad sale siempre del socket verificado, nunca de
// lo que envíe el cliente. La comprobación y el apunte van en una transacción
// inmediata: dos pestañas abiertas a la vez no cobran dos veces.

const { randomUUID } = require('crypto');
const { ensurePlayerPointsTable } = require('./playerPoints');
const {
    ensureAccountPointsSchema,
    getAccountPointsTotal,
    getLegacyPlayerPointsTotal
} = require('./accountPoints');
const { notifyPointsAwarded } = require('./arcadeNotifications');
const { perksFor, rankForUsername } = require('./rankPerks');

const VISIT_POINTS = 5;
const VISIT_COOLDOWN_MS = 60 * 60 * 1000;

function ensureVisitRewardSchema(db) {
    if (db.__visitRewardSchemaReady) return;
    ensurePlayerPointsTable(db);
    ensureAccountPointsSchema(db);
    db.exec(`
        CREATE TABLE IF NOT EXISTS visit_rewards (
            player_key TEXT PRIMARY KEY,
            account_id TEXT,
            last_reward_at TEXT NOT NULL,
            last_entry_id TEXT NOT NULL
        );
    `);
    db.__visitRewardSchemaReady = true;
}

function resolveIdentity(db, username) {
    const player = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!player) return null;
    let accountId = null;
    const hasUsers = db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'"
    ).get();
    if (hasUsers && db.pragma('table_info("users")').some(column => column.name === 'account_id')) {
        accountId = db.prepare(
            'SELECT account_id FROM users WHERE LOWER(TRIM(username)) = ?'
        ).get(player)?.account_id || null;
    }
    return { key: accountId ? 'account:' + accountId : 'user:' + player, accountId, player };
}

// Devuelve { entry, totalPoints, accountId } si se ha premiado, o null.
function grantVisitReward(db, username, options = {}) {
    if (!db || typeof db.prepare !== 'function') return null;
    ensureVisitRewardSchema(db);
    const identity = resolveIdentity(db, username);
    if (!identity) return null;

    const nowMs = (options.now ? options.now() : new Date()).getTime();
    // Registrado +5, Habitual +8, Whitelist/Admin +10.
    const visitPoints = Math.max(VISIT_POINTS, perksFor(rankForUsername(db, identity.player)).visitReward);

    const tx = db.transaction(() => {
        const row = db.prepare('SELECT last_reward_at FROM visit_rewards WHERE player_key = ?').get(identity.key);
        if (row) {
            const last = Date.parse(row.last_reward_at);
            if (Number.isFinite(last) && nowMs - last < VISIT_COOLDOWN_MS) return null;
        }

        const createdAt = new Date(nowMs).toISOString();
        const entry = {
            id: 'pts_' + nowMs + '_' + randomUUID().slice(0, 12),
            player: identity.player,
            points: visitPoints,
            source: 'bonus',
            room: 'arcade',
            reason: 'Visita a Xarlie\'s Arcade',
            createdAt
        };
        db.prepare(`
            INSERT INTO player_points (id, player, points, source, room, reason, createdAt, account_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(entry.id, entry.player, entry.points, entry.source, entry.room,
            entry.reason, entry.createdAt, identity.accountId);
        db.prepare(`
            INSERT INTO visit_rewards (player_key, account_id, last_reward_at, last_entry_id)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(player_key) DO UPDATE SET
                account_id = excluded.account_id,
                last_reward_at = excluded.last_reward_at,
                last_entry_id = excluded.last_entry_id
        `).run(identity.key, identity.accountId, createdAt, entry.id);

        const totalPoints = identity.accountId
            ? getAccountPointsTotal(db, identity.accountId)
            : getLegacyPlayerPointsTotal(db, identity.player);
        return { entry, totalPoints, accountId: identity.accountId };
    });

    const result = tx.immediate();
    if (!result) return null;

    try {
        options.io?.emit?.('points:updated', {
            player: result.entry.player,
            totalPoints: result.totalPoints,
            entry: result.entry
        });
    } catch (_) {}
    try {
        notifyPointsAwarded(options.center || null, {
            entry: result.entry,
            accountId: result.accountId,
            game: 'arcade',
            summary: `+${visitPoints} & visita`,
            description: `Has recibido ${visitPoints} xarcoins por entrar en Xarlie's Arcade. ` +
                `Vuelve dentro de una hora para ganar otros ${visitPoints}.`
        });
    } catch (_) {}
    return result;
}

module.exports = {
    resolveIdentity,
    VISIT_POINTS,
    VISIT_COOLDOWN_MS,
    ensureVisitRewardSchema,
    grantVisitReward
};
