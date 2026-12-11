'use strict';

const ROOM_ALIASES = Object.freeze({
    pinturilloimp: 'pinturilloImp',
    pinturillo: 'pinturilloImp',
    cyl: 'cifrasyletras',
    'cifras-y-letras': 'cifrasyletras',
    dark: 'darkstories',
    'dark-stories': 'darkstories',
    tier: 'tierlist',
    'tier-list': 'tierlist'
});

function normalizeRoomKey(rawRoom) {
    const clean = String(rawRoom || '').trim();
    if (!clean) return 'hub';
    const lower = clean.toLowerCase();
    return ROOM_ALIASES[lower] || clean;
}

function ensureRoomAccessTable(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS room_access_history (
            username TEXT NOT NULL,
            room TEXT NOT NULL,
            count INTEGER NOT NULL DEFAULT 0,
            lastAccess TEXT,
            PRIMARY KEY (username, room)
        )
    `);

    // Backfill inicial desde analytics.recentRooms si la tabla aún está vacía
    const existing = db.prepare('SELECT COUNT(*) AS c FROM room_access_history').get()?.c || 0;
    if (existing === 0) {
        try {
            const rows = db.prepare('SELECT name, lastVisit, recentRooms FROM analytics').all();
            const counts = new Map();
            for (const row of rows) {
                const user = String(row.name || '').trim().toLowerCase();
                if (!user) continue;
                let rooms = [];
                try {
                    rooms = JSON.parse(row.recentRooms || '[]');
                } catch (_) {
                    rooms = [];
                }
                if (!Array.isArray(rooms)) continue;
                for (const r of rooms) {
                    const roomKey = normalizeRoomKey(r);
                    if (!roomKey || roomKey === 'hub' || roomKey === 'analytics') continue;
                    const mapKey = user + '::' + roomKey.toLowerCase();
                    const prev = counts.get(mapKey) || { username: user, room: roomKey, count: 0, lastAccess: row.lastVisit || null };
                    prev.count += 1;
                    if (row.lastVisit && (!prev.lastAccess || row.lastVisit > prev.lastAccess)) {
                        prev.lastAccess = row.lastVisit;
                    }
                    counts.set(mapKey, prev);
                }
            }
            if (counts.size > 0) {
                const insert = db.prepare(`
                    INSERT INTO room_access_history (username, room, count, lastAccess)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(username, room) DO UPDATE SET
                        count = room_access_history.count + excluded.count,
                        lastAccess = COALESCE(excluded.lastAccess, room_access_history.lastAccess)
                `);
                const tx = db.transaction((items) => {
                    for (const item of items) {
                        insert.run(item.username, item.room, item.count, item.lastAccess);
                    }
                });
                tx(Array.from(counts.values()));
            }
        } catch (_) {}
    }
}

function recordPlayerRoomAccess(db, username, room, timestamp) {
    const user = String(username || '').trim().toLowerCase();
    const roomKey = normalizeRoomKey(room);
    if (!user || user === 'anónimo' || user === 'anonimo' || user.length > 80) return;
    if (!roomKey || roomKey === 'hub' || roomKey === 'analytics' || roomKey.length > 80) return;
    const nowIso = timestamp || new Date().toISOString();
    try {
        db.prepare(`
            INSERT INTO room_access_history (username, room, count, lastAccess)
            VALUES (?, ?, 1, ?)
            ON CONFLICT(username, room) DO UPDATE SET
                count = room_access_history.count + 1,
                lastAccess = excluded.lastAccess
        `).run(user, roomKey, nowIso);
    } catch (_) {}
}

const { AVATAR_ITEM_LABELS } = require('./userAvatars');
const BASE_ELO = 1000;

const ROOM_DISPLAY_NAMES = Object.freeze({
    hub: 'Inicio',
    impostor: 'El Impostor',
    lobo: 'El Lobo',
    anecdotas: 'Anécdotas',
    elmas: 'El MÁS...',
    tabu: 'Tabú',
    pinturillo: 'El Falso Artista',
    pinturilloimp: 'El Falso Artista',
    cyl: 'Cifras y Letras',
    cifrasyletras: 'Cifras y Letras',
    orden: 'Orden',
    give: 'Give',
    mus: 'Mus',
    contexto: 'Contexto Diario',
    sudoku: 'Sudoku Diario',
    consejo: 'El Consejo',
    fiesta: 'Fiesta',
    fifa: 'FIFA',
    torres: 'Torres',
    darkstories: 'Dark Stories',
    beber: 'Beber',
    tierlist: 'Tier List',
    torneos: 'Torneos',
    perfilia: 'PERFILIA',
    unanimix: 'UNANIMIX',
    axf: 'A-X-F',
    subastax: 'SUBASTAX'
});

function ensureUserBioSchema(db) {
    try {
        const hasUsers = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get();
        if (!hasUsers) return;
        const cols = db.pragma('table_info("users")').map(c => c.name);
        if (!cols.includes('bio')) {
            db.exec("ALTER TABLE users ADD COLUMN bio TEXT DEFAULT ''");
        }
    } catch (_) {}
}

function getPurchaseCategoryLabel(itemKey) {
    const field = String(itemKey || '').split(':')[0];
    if (['titlePrefix', 'nameStyle', 'cardStyle', 'badge', 'collection'].includes(field)) return 'Diseño de Carta';
    if (['widgetTrail', 'entranceEffect'].includes(field)) return 'Efectos de Animación';
    return 'Diseño de Monigote';
}

function computePlayerMusStats(matches, targetUsername) {
    const target = String(targetUsername || '').trim().toLowerCase();
    const K_FACTOR = 32;
    const ratings = Object.create(null);
    const lastDelta = Object.create(null);

    const ensure = (key) => {
        if (ratings[key] === undefined) {
            ratings[key] = BASE_ELO;
            lastDelta[key] = 0;
        }
    };

    const ordered = [...(Array.isArray(matches) ? matches : [])]
        .sort((a, b) => Number(a.id) - Number(b.id));

    let roundsWon = 0;
    let roundsLost = 0;
    let matchesPlayed = 0;
    let matchesWon = 0;
    let matchesLost = 0;

    let streakType = null; // 'win' | 'loss' | null
    let streakRounds = 0;
    let bestWinStreak = 0;
    let bestLossStreak = 0;

    for (const m of ordered) {
        const s1 = Number(m.s1) || 0;
        const s2 = Number(m.s2) || 0;
        if (s1 + s2 === 0) continue;

        const p1 = String(m.p1 || '').trim().toLowerCase();
        const p2 = String(m.p2 || '').trim().toLowerCase();
        const p3 = String(m.p3 || '').trim().toLowerCase();
        const p4 = String(m.p4 || '').trim().toLowerCase();

        const team1 = [p1, p2].filter(Boolean);
        const team2 = [p3, p4].filter(Boolean);
        if (!team1.length || !team2.length) continue;

        // 1. ELO (misma fórmula que computeChessEloStats en public/js/mus.js)
        const totalRounds = s1 + s2;
        const actual1 = s1 > s2 ? 1 : (s1 < s2 ? 0 : 0.5);
        const movMultiplier = s1 === s2 ? 1 : (1 + 0.15 * (Math.abs(s1 - s2) / totalRounds));

        team1.forEach(ensure);
        team2.forEach(ensure);

        const r1 = team1.reduce((acc, p) => acc + ratings[p], 0) / team1.length;
        const r2 = team2.reduce((acc, p) => acc + ratings[p], 0) / team2.length;
        const expected1 = 1 / (1 + Math.pow(10, (r2 - r1) / 400));
        const delta = K_FACTOR * movMultiplier * (actual1 - expected1);

        team1.forEach(p => {
            ratings[p] += delta;
            lastDelta[p] = delta;
        });
        team2.forEach(p => {
            ratings[p] -= delta;
            lastDelta[p] = -delta;
        });

        // 2. Rondas y rachas del jugador objetivo
        const inTeam1 = team1.includes(target);
        const inTeam2 = !inTeam1 && team2.includes(target);
        if (!inTeam1 && !inTeam2) continue;

        const myScore = inTeam1 ? s1 : s2;
        const oppScore = inTeam1 ? s2 : s1;

        matchesPlayed += 1;
        roundsWon += myScore;
        roundsLost += oppScore;

        if (myScore > oppScore) matchesWon += 1;
        else if (myScore < oppScore) matchesLost += 1;

        // Rachas en rondas (igual que renderRanking en public/js/mus.js: ignora partidas <= 1 ronda)
        if (s1 + s2 > 1 && myScore !== oppScore) {
            const won = myScore > oppScore;
            if (won) {
                if (streakType === 'win') {
                    streakRounds += myScore;
                } else {
                    streakType = 'win';
                    streakRounds = myScore;
                }
                if (streakRounds > bestWinStreak) bestWinStreak = streakRounds;
            } else {
                if (streakType === 'loss') {
                    streakRounds += oppScore;
                } else {
                    streakType = 'loss';
                    streakRounds = oppScore;
                }
                if (streakRounds > bestLossStreak) bestLossStreak = streakRounds;
            }
        }
    }

    const totalR = roundsWon + roundsLost;
    const winRate = totalR > 0 ? Number(((roundsWon / totalR) * 100).toFixed(1)) : 0;
    const elo = ratings[target] !== undefined ? Math.round(ratings[target]) : BASE_ELO;
    const eloDelta = lastDelta[target] !== undefined ? Math.round(lastDelta[target]) : 0;

    return {
        roundsWon,
        roundsLost,
        matchesPlayed,
        matchesWon,
        matchesLost,
        winRate,
        elo,
        eloDelta,
        currentWinStreak: streakType === 'win' ? streakRounds : 0,
        currentLossStreak: streakType === 'loss' ? streakRounds : 0,
        bestWinStreak,
        bestLossStreak
    };
}

function getPlayerRoomProfile(db, options) {
    const { username, room, musRoom, authManagers } = options || {};
    const target = String(username || '').trim().toLowerCase();
    const roomKey = normalizeRoomKey(room);
    if (!target) return null;

    const managersSet = authManagers instanceof Set
        ? authManagers
        : new Set(Array.isArray(authManagers) ? authManagers.map(x => String(x).toLowerCase()) : []);

    let rank = 'GUEST';
    if (managersSet.has(target)) {
        rank = 'ADMIN';
    } else {
        try {
            const wl = db.prepare('SELECT 1 FROM mus_whitelist WHERE LOWER(username) = ?').get(target);
            const usr = db.prepare('SELECT 1 FROM users WHERE LOWER(username) = ?').get(target);
            let habitual = null;
            try { habitual = db.prepare('SELECT 1 FROM habitual_users WHERE LOWER(username) = ?').get(target); } catch (_) {}
            if (wl) rank = 'WHITELIST';
            else if (habitual && usr) rank = 'HABITUAL';
            else if (usr) rank = 'REGISTERED';
        } catch (_) {}
    }

    let roomVisits = 0;
    let lastRoomAccess = null;
    let totalRoomVisits = 0;
    try {
        const row = db.prepare('SELECT count, lastAccess FROM room_access_history WHERE username = ? AND LOWER(room) = LOWER(?)').get(target, roomKey);
        if (row) {
            roomVisits = Number(row.count || 0);
            lastRoomAccess = row.lastAccess || null;
        }
        const totalRow = db.prepare('SELECT COALESCE(SUM(count), 0) AS total FROM room_access_history WHERE username = ?').get(target);
        totalRoomVisits = Number(totalRow?.total || 0);
    } catch (_) {}

    let musStats = null;
    if (roomKey === 'mus') {
        try {
            const cleanMusRoom = String(musRoom || '').trim();
            const matches = (!cleanMusRoom || cleanMusRoom === 'GLOBAL')
                ? db.prepare('SELECT * FROM mus_matches').all()
                : (cleanMusRoom.toUpperCase() === 'ABSOLUTA'
                    ? db.prepare("SELECT * FROM mus_matches WHERE roomId IS NOT NULL AND LOWER(roomId) != 'mofas'").all()
                    : db.prepare('SELECT * FROM mus_matches WHERE roomId = ?').all(cleanMusRoom));
            musStats = computePlayerMusStats(matches, target);
        } catch (_) {
            musStats = computePlayerMusStats([], target);
        }
    }

    let accountId = null;
    let registeredAt = null;
    let bio = '';
    try {
        ensureUserBioSchema(db);
        const userCols = db.pragma('table_info("users")').map(c => c.name);
        const hasAccountId = userCols.includes('account_id');
        const hasCreatedAt = userCols.includes('created_at');
        const hasBio = userCols.includes('bio');
        const selectCols = ['username'];
        if (hasAccountId) selectCols.push('account_id');
        if (hasCreatedAt) selectCols.push('created_at');
        if (hasBio) selectCols.push('bio');
        const uRow = db.prepare(`SELECT ${selectCols.join(', ')} FROM users WHERE LOWER(TRIM(username)) = ?`).get(target);
        if (uRow) {
            accountId = uRow.account_id || null;
            registeredAt = uRow.created_at || null;
            bio = typeof uRow.bio === 'string' ? uRow.bio.trim() : '';
        }
    } catch (_) {}

    let pointsSummary = { totalPoints: 0, entriesCount: 0 };
    try {
        const ptRow = accountId
            ? db.prepare("SELECT COALESCE(SUM(points), 0) AS total, COUNT(*) AS cnt, MIN(createdAt) AS firstAt FROM player_points WHERE account_id = ?").get(accountId)
            : db.prepare("SELECT COALESCE(SUM(points), 0) AS total, COUNT(*) AS cnt, MIN(createdAt) AS firstAt FROM player_points WHERE LOWER(TRIM(player)) = ? AND account_id IS NULL").get(target);
        if (ptRow) {
            pointsSummary = {
                totalPoints: Number(ptRow.total || 0),
                entriesCount: Number(ptRow.cnt || 0)
            };
            if (!registeredAt && rank !== 'GUEST' && ptRow.firstAt) {
                registeredAt = ptRow.firstAt;
            }
        }
    } catch (_) {}

    let favoriteRoom = null;
    try {
        const favRow = db.prepare(`
            SELECT LOWER(room) AS room, SUM(count) AS totalCount, MIN(lastAccess) AS firstAccess
            FROM room_access_history
            WHERE LOWER(TRIM(username)) = ? AND LOWER(room) NOT IN ('hub', 'profile', 'points', 'analytics', 'authadmin', 'torneosview')
            GROUP BY LOWER(room)
            ORDER BY totalCount DESC, MAX(lastAccess) DESC
            LIMIT 1
        `).get(target);
        if (favRow && favRow.room) {
            favoriteRoom = {
                room: favRow.room,
                label: ROOM_DISPLAY_NAMES[favRow.room] || favRow.room.toUpperCase(),
                visits: Number(favRow.totalCount || 0)
            };
        }
        if (!registeredAt && rank !== 'GUEST') {
            const firstAccessRow = db.prepare(`
                SELECT MIN(lastAccess) AS firstAccess
                FROM room_access_history
                WHERE LOWER(TRIM(username)) = ?
            `).get(target);
            if (firstAccessRow?.firstAccess) registeredAt = firstAccessRow.firstAccess;
        }
    } catch (_) {}

    // Últimas 3 ganancias de puntos (apuntes positivos del libro de puntos).
    let recentEarnings = [];
    try {
        const rows = accountId
            ? db.prepare(`
                SELECT points, source, room, reason, createdAt
                FROM player_points
                WHERE account_id = ? AND points > 0
                ORDER BY createdAt DESC, rowid DESC
                LIMIT 3
            `).all(accountId)
            : db.prepare(`
                SELECT points, source, room, reason, createdAt
                FROM player_points
                WHERE LOWER(TRIM(player)) = ? AND account_id IS NULL AND points > 0
                ORDER BY createdAt DESC, rowid DESC
                LIMIT 3
            `).all(target);
        recentEarnings = rows.map(r => ({
            points: Number(r.points || 0),
            source: r.source || 'manual',
            room: r.room || '',
            reason: String(r.reason || '').slice(0, 120),
            createdAt: r.createdAt || null
        }));
    } catch (_) {}

    let recentPurchases = [];
    try {
        const hasUnlocks = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='user_avatar_unlocks'").get();
        if (hasUnlocks) {
            const unlockCols = db.pragma('table_info("user_avatar_unlocks")').map(c => c.name);
            const rows = (accountId && unlockCols.includes('account_id'))
                ? db.prepare(`
                    SELECT item_key, cost, unlockedAt
                    FROM user_avatar_unlocks
                    WHERE account_id = ?
                    ORDER BY unlockedAt DESC, rowid DESC
                    LIMIT 3
                `).all(accountId)
                : db.prepare(`
                    SELECT item_key, cost, unlockedAt
                    FROM user_avatar_unlocks
                    WHERE LOWER(TRIM(username)) = ?
                    ORDER BY unlockedAt DESC, rowid DESC
                    LIMIT 3
                `).all(target);

            recentPurchases = rows.map(r => ({
                itemKey: r.item_key,
                label: AVATAR_ITEM_LABELS[r.item_key] || r.item_key,
                category: getPurchaseCategoryLabel(r.item_key),
                cost: Number(r.cost || 0),
                unlockedAt: r.unlockedAt || null
            }));
        }
    } catch (_) {}

    return {
        username: target,
        rank,
        bio,
        registeredAt,
        favoriteRoom,
        recentPurchases,
        recentEarnings,
        room: roomKey,
        roomVisits,
        lastRoomAccess,
        totalRoomVisits,
        musStats,
        points: pointsSummary
    };
}

module.exports = {
    normalizeRoomKey,
    ensureRoomAccessTable,
    recordPlayerRoomAccess,
    ensureUserBioSchema,
    computePlayerMusStats,
    getPlayerRoomProfile
};
