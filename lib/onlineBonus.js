'use strict';

// Bonificación de admin: +10 puntos a cada cuenta verificada conectada en ese
// momento (sockets con sesión verificada). Una cuenta con varias pestañas
// recibe los puntos una sola vez. Cada pulsación lleva un requestId: si el
// cliente reintenta la misma, no se vuelve a pagar.

const { randomUUID } = require('crypto');
const { ensurePlayerPointsTable } = require('./playerPoints');
const {
    ensureAccountPointsSchema,
    getAccountPointsTotal,
    getLegacyPlayerPointsTotal
} = require('./accountPoints');
const { notifyPointsAwarded } = require('./arcadeNotifications');
const { resolveIdentity } = require('./visitReward');

const ONLINE_BONUS_POINTS = 10;

function ensureOnlineBonusSchema(db) {
    ensurePlayerPointsTable(db);
    ensureAccountPointsSchema(db);
    db.exec(`
        CREATE TABLE IF NOT EXISTS online_bonus_events (
            request_id TEXT PRIMARY KEY,
            actor TEXT NOT NULL,
            points INTEGER NOT NULL,
            recipients INTEGER NOT NULL,
            created_at TEXT NOT NULL
        );
    `);
}

function onlineUsernames(io) {
    const names = new Set();
    const sockets = io?.sockets?.sockets;
    if (!sockets || typeof sockets.values !== 'function') return names;
    for (const socket of sockets.values()) {
        const name = socket?.data?.authenticatedUsername;
        if (typeof name === 'string' && name.trim()) names.add(name.trim().toLowerCase());
    }
    return names;
}

// Devuelve { success, recipients: [player...], duplicate? }.
function grantOnlineBonus(db, io, { requestId, actor = 'admin', center = null } = {}) {
    if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(requestId)) {
        return { success: false, error: 'Solicitud no válida.' };
    }
    ensureOnlineBonusSchema(db);

    const previous = db.prepare('SELECT recipients FROM online_bonus_events WHERE request_id = ?').get(requestId);
    if (previous) return { success: true, duplicate: true, count: previous.recipients, recipients: [] };

    // Una entrada por cuenta (o por nombre si la cuenta no tiene account_id).
    const identities = new Map();
    for (const name of onlineUsernames(io)) {
        const identity = resolveIdentity(db, name);
        if (identity && !identities.has(identity.key)) identities.set(identity.key, identity);
    }

    const tx = db.transaction(() => {
        if (db.prepare('SELECT 1 FROM online_bonus_events WHERE request_id = ?').get(requestId)) return null;
        const createdAt = new Date().toISOString();
        const insert = db.prepare(`
            INSERT INTO player_points (id, player, points, source, room, reason, createdAt, account_id)
            VALUES (?, ?, ?, 'bonus', 'arcade', ?, ?, ?)
        `);
        const results = [];
        for (const identity of identities.values()) {
            const entry = {
                id: 'pts_' + Date.now() + '_' + randomUUID().slice(0, 12),
                player: identity.player,
                points: ONLINE_BONUS_POINTS,
                source: 'bonus',
                room: 'arcade',
                reason: 'Bonificación a los conectados',
                createdAt
            };
            insert.run(entry.id, entry.player, entry.points, entry.reason, createdAt, identity.accountId);
            const totalPoints = identity.accountId
                ? getAccountPointsTotal(db, identity.accountId)
                : getLegacyPlayerPointsTotal(db, identity.player);
            results.push({ entry, totalPoints, accountId: identity.accountId });
        }
        db.prepare(`
            INSERT INTO online_bonus_events (request_id, actor, points, recipients, created_at)
            VALUES (?, ?, ?, ?, ?)
        `).run(requestId, String(actor).slice(0, 80), ONLINE_BONUS_POINTS, results.length, createdAt);
        return results;
    });

    const results = tx.immediate();
    if (!results) return { success: true, duplicate: true, count: 0, recipients: [] };

    for (const result of results) {
        try {
            io?.emit?.('points:updated', {
                player: result.entry.player,
                totalPoints: result.totalPoints,
                entry: result.entry
            });
        } catch (_) {}
        try {
            notifyPointsAwarded(center, {
                entry: result.entry,
                accountId: result.accountId,
                type: 'bonus',
                game: 'arcade',
                summary: `🎁 +${ONLINE_BONUS_POINTS} &`,
                description: `Un administrador ha regalado ${ONLINE_BONUS_POINTS} xarcoins a todos los que están conectados ahora mismo.`
            });
        } catch (_) {}
    }
    return { success: true, count: results.length, recipients: results.map(r => r.entry.player) };
}

module.exports = {
    ONLINE_BONUS_POINTS,
    ensureOnlineBonusSchema,
    onlineUsernames,
    grantOnlineBonus
};
