'use strict';

// Ventajas de cada rango (dic 2026). Una sola tabla para todo el servidor:
//
// | Rango      | Xarcoins | Visita | Pistas gratis/día | Tienda | Amigos | Torneos/día |
// | Invitado   | —        | —      | —                 | —      | —      | —           |
// | Registrado | ×1       | +5     | 0                 | 0 %    | 50     | 1           |
// | Habitual   | ×1.25    | +8     | 1 por juego       | −10 %  | 100    | 2           |
// | Whitelist  | ×1.5     | +10    | 2 por juego       | −20 %  | 200    | 3           |
// | Admin      | ×1.5     | +10    | 2 por juego       | −20 %  | 200    | sin límite  |
//
// El multiplicador se apunta como un movimiento aparte («Bonus de rango»)
// dentro de la misma transacción que la ganancia: el apunte original no
// cambia y el extra se ve en el historial. Solo se aplica a lo ganado jugando
// (no a la visita, que ya va por rango, ni a regalos del admin, amistades o
// bonificaciones de conectados).
//
// El rango se lee de la BD por cuenta, igual que en server.js:
// ADMIN_USERNAMES, mus_whitelist (Whitelist) y habitual_users (Habitual).

const { randomUUID } = require('crypto');
const { ADMIN_USERNAMES } = require('./socketAuthorization');

const RANK_PERKS = Object.freeze({
    ANONYMOUS: Object.freeze({ label: 'Invitado', earnMultiplier: 1, visitReward: 0, freeHintsPerDay: 0, shopDiscount: 0, maxFriends: 0, tournamentsPerDay: 0 }),
    REGISTERED: Object.freeze({ label: 'Registrado', earnMultiplier: 1, visitReward: 5, freeHintsPerDay: 0, shopDiscount: 0, maxFriends: 50, tournamentsPerDay: 1 }),
    HABITUAL: Object.freeze({ label: 'Habitual', earnMultiplier: 1.25, visitReward: 8, freeHintsPerDay: 1, shopDiscount: 0.10, maxFriends: 100, tournamentsPerDay: 2 }),
    WHITELIST: Object.freeze({ label: 'Whitelist', earnMultiplier: 1.5, visitReward: 10, freeHintsPerDay: 2, shopDiscount: 0.20, maxFriends: 200, tournamentsPerDay: 3 }),
    ADMIN: Object.freeze({ label: 'Admin', earnMultiplier: 1.5, visitReward: 10, freeHintsPerDay: 2, shopDiscount: 0.20, maxFriends: 200, tournamentsPerDay: null })
});

function tableExists(db, table) {
    try {
        return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
    } catch (_) {
        return false;
    }
}

function listed(db, table, username) {
    if (!tableExists(db, table)) return false;
    try {
        return Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE LOWER(TRIM(username)) = ?`).get(username));
    } catch (_) {
        return false;
    }
}

function cleanName(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

// Rango de una cuenta registrada por nombre ('ANONYMOUS' si no existe).
function rankForUsername(db, username) {
    const name = cleanName(username);
    if (!name || !db) return 'ANONYMOUS';
    if (ADMIN_USERNAMES.has(name)) return 'ADMIN';
    if (!tableExists(db, 'users')) return 'ANONYMOUS';
    const exists = db.prepare('SELECT 1 FROM users WHERE LOWER(TRIM(username)) = ?').get(name);
    if (!exists) return 'ANONYMOUS';
    if (listed(db, 'mus_whitelist', name)) return 'WHITELIST';
    if (listed(db, 'habitual_users', name)) return 'HABITUAL';
    return 'REGISTERED';
}

function usernameForAccount(db, accountId) {
    if (!accountId || !tableExists(db, 'users')) return '';
    try {
        return cleanName(db.prepare('SELECT username FROM users WHERE account_id = ?').get(accountId)?.username);
    } catch (_) {
        return '';
    }
}

function rankForAccount(db, accountId) {
    const name = usernameForAccount(db, accountId);
    return name ? rankForUsername(db, name) : 'ANONYMOUS';
}

function perksFor(rank) {
    return RANK_PERKS[rank] || RANK_PERKS.ANONYMOUS;
}

function rankBonusPoints(rank, basePoints) {
    const base = Number(basePoints);
    if (!Number.isFinite(base) || base <= 0) return 0;
    return Math.floor(base * (perksFor(rank).earnMultiplier - 1));
}

function multiplierText(rank) {
    return '×' + String(perksFor(rank).earnMultiplier).replace('.', ',');
}

// Apunta el extra por rango de una ganancia ya apuntada. Llamar dentro de la
// misma transacción que la ganancia. Devuelve el apunte o null.
function addRankBonus(db, { accountId, player, basePoints, room = '', createdAt = null } = {}) {
    if (!accountId || !player) return null;
    const rank = rankForAccount(db, accountId);
    const points = rankBonusPoints(rank, basePoints);
    if (points <= 0) return null;
    const entry = {
        id: 'pts_' + Date.now() + '_' + randomUUID().slice(0, 12),
        player: cleanName(player),
        points,
        source: 'bonus',
        room: String(room || '').slice(0, 60),
        reason: `Bonus de rango ${perksFor(rank).label} (${multiplierText(rank)})`,
        createdAt: createdAt || new Date().toISOString()
    };
    db.prepare(`
        INSERT INTO player_points (id, player, points, source, room, reason, createdAt, account_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(entry.id, entry.player, entry.points, entry.source, entry.room, entry.reason, entry.createdAt, accountId);
    entry.rank = rank;
    entry.basePoints = Number(basePoints);
    return entry;
}

// Aviso del extra por rango (resumen de máx. 3 palabras: «+10 & rango»).
function rankBonusNotification(entry, { accountId, game = '' } = {}) {
    return {
        id: 'points:' + entry.id,
        accountId,
        player: entry.player,
        type: 'bonus',
        game: game || entry.room || '',
        summary: `+${entry.points} & rango`,
        description: `Bonus de rango ${perksFor(entry.rank).label} (${multiplierText(entry.rank)}): ` +
            `+${entry.points} xarcoins sobre los ${entry.basePoints} ganados.`
    };
}

function publishRankBonus(center, entry, options = {}) {
    if (!center || !entry) return null;
    try {
        return center.publishGeneral(rankBonusNotification(entry, options));
    } catch (_) {
        return null;
    }
}

// --- Pistas gratis -----------------------------------------------------------

function ensureFreeHintSchema(db) {
    if (db.__freeHintSchemaReady) return;
    db.exec(`
        CREATE TABLE IF NOT EXISTS free_hint_uses (
            account_id TEXT NOT NULL,
            game TEXT NOT NULL,
            day_key TEXT NOT NULL,
            used INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (account_id, game, day_key)
        );
    `);
    db.__freeHintSchemaReady = true;
}

function freeHintsLeft(db, accountId, game, dayKey) {
    if (!accountId) return 0;
    const allowance = perksFor(rankForAccount(db, accountId)).freeHintsPerDay;
    if (!allowance) return 0;
    ensureFreeHintSchema(db);
    const row = db.prepare('SELECT used FROM free_hint_uses WHERE account_id = ? AND game = ? AND day_key = ?')
        .get(accountId, game, dayKey);
    return Math.max(0, allowance - Number(row?.used || 0));
}

// Gasta una pista gratis si queda. Llamar dentro de la transacción del cobro.
function consumeFreeHint(db, accountId, game, dayKey) {
    if (freeHintsLeft(db, accountId, game, dayKey) <= 0) return false;
    db.prepare(`
        INSERT INTO free_hint_uses (account_id, game, day_key, used) VALUES (?, ?, ?, 1)
        ON CONFLICT(account_id, game, day_key) DO UPDATE SET used = used + 1
    `).run(accountId, game, dayKey);
    return true;
}

// --- Progreso hacia Habitual -----------------------------------------------
// Orientativo: el rango lo da el administrador a mano. Sirve para que el
// jugador vea qué se espera y para que el admin vea quién lo cumple.

const HABITUAL_GOAL = Object.freeze({ activeDays: 15, windowDays: 30, games: 30 });

function habitualProgress(db, accountId, now = new Date()) {
    const empty = { activeDays: 0, games: 0, goal: HABITUAL_GOAL, ready: false };
    if (!accountId || !tableExists(db, 'player_points')) return empty;
    const since = new Date(now.getTime() - HABITUAL_GOAL.windowDays * 86400000).toISOString();
    try {
        const activeDays = Number(db.prepare(`
            SELECT COUNT(DISTINCT substr(createdAt, 1, 10)) AS n FROM player_points
            WHERE account_id = ? AND createdAt >= ?
        `).get(accountId, since)?.n || 0);
        const games = Number(db.prepare(`
            SELECT COUNT(*) AS n FROM player_points WHERE account_id = ? AND source = 'juego'
        `).get(accountId)?.n || 0);
        return {
            activeDays, games, goal: HABITUAL_GOAL,
            ready: activeDays >= HABITUAL_GOAL.activeDays && games >= HABITUAL_GOAL.games
        };
    } catch (_) {
        return empty;
    }
}

// --- Tienda ------------------------------------------------------------------

function discountedPrice(rank, cost) {
    const base = Number(cost) || 0;
    if (base <= 0) return 0;
    return Math.max(1, Math.round(base * (1 - perksFor(rank).shopDiscount)));
}

module.exports = {
    RANK_PERKS,
    HABITUAL_GOAL,
    habitualProgress,
    perksFor,
    rankForUsername,
    rankForAccount,
    rankBonusPoints,
    addRankBonus,
    rankBonusNotification,
    publishRankBonus,
    freeHintsLeft,
    consumeFreeHint,
    discountedPrice
};
