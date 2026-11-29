'use strict';

const { randomUUID } = require('crypto');
const {
    ensureAccountPointsSchema,
    getAccountPointsTotal
} = require('./accountPoints');

const ALLOWED_SOURCES = new Set(['manual', 'torneos', 'juego', 'bonus', 'penalizacion', 'tienda']);

function normalizePlayerName(raw) {
    if (typeof raw !== 'string') return '';
    const clean = raw.trim().toLowerCase();
    if (!clean || clean === 'anónimo' || clean === 'anonimo' || clean.length > 80) return '';
    return clean;
}

function normalizeSource(raw) {
    const clean = String(raw || 'manual').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
    if (!clean) return 'manual';
    return ALLOWED_SOURCES.has(clean) ? clean : clean;
}

function ensurePlayerPointsTable(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS player_points (
            id TEXT PRIMARY KEY,
            player TEXT NOT NULL,
            points INTEGER NOT NULL DEFAULT 0,
            source TEXT NOT NULL DEFAULT 'manual',
            room TEXT DEFAULT '',
            reason TEXT DEFAULT '',
            createdAt TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_player_points_player ON player_points (LOWER(player));
        CREATE INDEX IF NOT EXISTS idx_player_points_created ON player_points (createdAt);
    `);

    ensureAccountPointsSchema(db);
}

function getPlayerTotalPoints(db, player) {
    const target = normalizePlayerName(player);
    if (!target) return 0;
    const row = db.prepare(`
        SELECT COALESCE(SUM(points), 0) AS total
        FROM player_points
        WHERE LOWER(TRIM(player)) = ?
    `).get(target);
    return Number(row?.total || 0);
}

function awardPlayerPoints(db, payload = {}) {
    ensurePlayerPointsTable(db);
    const player = normalizePlayerName(payload.player);
    if (!player) {
        throw new Error('Debes indicar un nombre de jugador válido.');
    }

    const numericPoints = Number(payload.points);
    if (!Number.isInteger(numericPoints) || numericPoints === 0) {
        throw new Error('La cantidad de puntos debe ser un número entero distinto de 0.');
    }
    if (Math.abs(numericPoints) > 100000) {
        throw new Error('La cantidad de puntos excede el límite permitido (±100.000).');
    }

    const source = normalizeSource(payload.source);
    const room = String(payload.room || '').trim().slice(0, 60);
    const reason = String(payload.reason || '').trim().slice(0, 200);
    const createdAt = typeof payload.createdAt === 'string' && payload.createdAt.trim()
        ? payload.createdAt.trim()
        : new Date().toISOString();
    const id = 'pts_' + Date.now() + '_' + randomUUID().slice(0, 8);

    const accountId = typeof payload.accountId === 'string' &&
        payload.accountId.trim()
        ? payload.accountId.trim()
        : null;

    db.prepare(`
        INSERT INTO player_points
            (id, player, points, source, room, reason, createdAt, account_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, player, numericPoints, source, room, reason, createdAt, accountId);

    const entry = {
        id,
        player,
        points: numericPoints,
        source,
        room,
        reason,
        createdAt
    };

    return {
        entry,
        totalPoints: accountId
            ? getAccountPointsTotal(db, accountId)
            : getPlayerTotalPoints(db, player)
    };
}

function awardBulkPlayerPoints(db, items = []) {
    if (!Array.isArray(items) || items.length === 0) return [];
    ensurePlayerPointsTable(db);
    const tx = db.transaction((list) => list.map((item) => awardPlayerPoints(db, item)));
    return tx(items);
}

function getPlayerPointsSummary(db, player, limit = 15) {
    ensurePlayerPointsTable(db);
    const target = normalizePlayerName(player);
    if (!target) {
        return { player: '', totalPoints: 0, entriesCount: 0, history: [] };
    }
    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 15));
    const agg = db.prepare(`
        SELECT COALESCE(SUM(points), 0) AS totalPoints, COUNT(*) AS entriesCount
        FROM player_points
        WHERE LOWER(TRIM(player)) = ?
    `).get(target);

    const history = db.prepare(`
        SELECT id, player, points, source, room, reason, createdAt
        FROM player_points
        WHERE LOWER(TRIM(player)) = ?
        ORDER BY createdAt DESC, rowid DESC
        LIMIT ?
    `).all(target, safeLimit).map((r) => ({
        id: r.id,
        player: normalizePlayerName(r.player) || r.player,
        points: Number(r.points || 0),
        source: r.source || 'manual',
        room: r.room || '',
        reason: r.reason || '',
        createdAt: r.createdAt || ''
    }));

    return {
        player: target,
        totalPoints: Number(agg?.totalPoints || 0),
        entriesCount: Number(agg?.entriesCount || 0),
        history
    };
}


function getAccountPointsSummary(db, accountId, limit = 15) {
    ensurePlayerPointsTable(db);

    const id = String(accountId || '').trim();
    if (!id) {
        return { accountId: '', totalPoints: 0, entriesCount: 0, history: [] };
    }

    const safeLimit = Math.max(1, Math.min(100, Number(limit) || 15));

    const agg = db.prepare(`
        SELECT COALESCE(SUM(points), 0) AS totalPoints, COUNT(*) AS entriesCount
        FROM player_points
        WHERE account_id = ?
    `).get(id);

    const history = db.prepare(`
        SELECT id, player, points, source, room, reason, createdAt
        FROM player_points
        WHERE account_id = ?
        ORDER BY createdAt DESC, rowid DESC
        LIMIT ?
    `).all(id, safeLimit).map(row => ({
        id: row.id,
        player: normalizePlayerName(row.player) || row.player,
        points: Number(row.points || 0),
        source: row.source || 'manual',
        room: row.room || '',
        reason: row.reason || '',
        createdAt: row.createdAt || ''
    }));

    return {
        accountId: id,
        totalPoints: Number(agg?.totalPoints || 0),
        entriesCount: Number(agg?.entriesCount || 0),
        history
    };
}

function getPointsLeaderboard(db, options = {}) {
    ensurePlayerPointsTable(db);
    const safeLimit = Math.max(1, Math.min(200, Number(options.limit) || 50));
    const sourceFilter = String(options.source || 'all').trim().toLowerCase();
    const hasSourceFilter = sourceFilter && sourceFilter !== 'all';

    const whereClauses = [
        "TRIM(player) != ''",
        "LOWER(TRIM(player)) NOT IN ('anónimo', 'anonimo')"
    ];
    const params = [];
    if (hasSourceFilter) {
        whereClauses.push("LOWER(TRIM(source)) = ?");
        params.push(sourceFilter);
    }

    const rows = db.prepare(`
        SELECT
            LOWER(TRIM(player)) AS player,
            COALESCE(SUM(points), 0) AS totalPoints,
            COUNT(*) AS movements,
            MAX(createdAt) AS lastAwardedAt
        FROM player_points
        WHERE ${whereClauses.join(' AND ')}
        GROUP BY LOWER(TRIM(player))
        ORDER BY totalPoints DESC, movements DESC, player ASC
        LIMIT ?
    `).all(...params, safeLimit);

    const leaderboard = rows.map((row, idx) => ({
        rank: idx + 1,
        player: row.player,
        totalPoints: Number(row.totalPoints || 0),
        movements: Number(row.movements || 0),
        lastAwardedAt: row.lastAwardedAt || null
    }));

    const recentSql = hasSourceFilter
        ? `SELECT id, LOWER(TRIM(player)) AS player, points, source, room, reason, createdAt
           FROM player_points
           WHERE LOWER(TRIM(source)) = ?
           ORDER BY createdAt DESC, rowid DESC
           LIMIT 25`
        : `SELECT id, LOWER(TRIM(player)) AS player, points, source, room, reason, createdAt
           FROM player_points
           ORDER BY createdAt DESC, rowid DESC
           LIMIT 25`;

    const recentMovements = (hasSourceFilter
        ? db.prepare(recentSql).all(sourceFilter)
        : db.prepare(recentSql).all()
    ).map((r) => ({
        id: r.id,
        player: r.player,
        points: Number(r.points || 0),
        source: r.source || 'manual',
        room: r.room || '',
        reason: r.reason || '',
        createdAt: r.createdAt || ''
    }));

    return { leaderboard, recentMovements };
}

function migratePlayerPoints(db, fromPlayer, toPlayer) {
    const src = normalizePlayerName(fromPlayer);
    const dst = normalizePlayerName(toPlayer);
    if (!src || !dst || src === dst) return 0;
    try {
        const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='player_points'").get();
        if (!exists) return 0;
        const info = db.prepare(`UPDATE player_points SET player = ? WHERE LOWER(TRIM(player)) = ?`).run(dst, src);
        return Number(info.changes || 0);
    } catch (_) {
        return 0;
    }
}

module.exports = {
    ALLOWED_SOURCES,
    normalizePlayerName,
    ensurePlayerPointsTable,
    getPlayerTotalPoints,
    awardPlayerPoints,
    awardBulkPlayerPoints,
    getPlayerPointsSummary,
    getAccountPointsSummary,
    getPointsLeaderboard,
    migratePlayerPoints
};
