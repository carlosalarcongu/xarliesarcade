'use strict';

const fs = require('fs');
const path = require('path');

function replaceNameInTournamentJson(rawJson, oldName, newName) {
    if (typeof rawJson !== 'string' || !rawJson.trim()) return rawJson;
    let parsed;
    try {
        parsed = JSON.parse(rawJson);
    } catch (_) {
        return rawJson;
    }

    function walk(node) {
        if (typeof node === 'string') {
            return node === oldName ? newName : node;
        }
        if (Array.isArray(node)) {
            const mapped = node.map(walk);
            // Si es un array de nombres de jugadores (strings), evitar duplicados al unificar
            if (mapped.every(x => typeof x === 'string') && mapped.includes(newName)) {
                return Array.from(new Set(mapped));
            }
            return mapped;
        }
        if (node && typeof node === 'object') {
            const next = {};
            for (const [k, v] of Object.entries(node)) {
                next[k] = walk(v);
            }
            return next;
        }
        return node;
    }

    return JSON.stringify(walk(parsed));
}

function createDatabaseBackup(db, dbFilePath, backupDir) {
    if (!dbFilePath || dbFilePath === ':memory:') return null;
    if (!fs.existsSync(dbFilePath)) return null;
    const dir = backupDir || path.join(path.dirname(dbFilePath), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = path.join(dir, `arcade_pre_mus_link_${stamp}.db`);
    try {
        db.pragma('wal_checkpoint(TRUNCATE)');
    } catch (_) {}
    fs.copyFileSync(dbFilePath, backupFile);
    return backupFile;
}

function linkAppUserWithMusPlayer(db, options) {
    const { appUsername, musPlayerName, dbFilePath, backupDir, extraAppUsers = [] } = options || {};
    const cleanAppUser = typeof appUsername === 'string' ? appUsername.trim().toLowerCase() : '';
    const cleanMusPlayer = typeof musPlayerName === 'string' ? musPlayerName.trim() : '';

    if (!cleanAppUser) throw new Error('Debes seleccionar un usuario registrado de la aplicación.');
    if (!cleanMusPlayer) throw new Error('Debes seleccionar un jugador de Mus.');

    const appUserRow = db.prepare('SELECT username FROM users WHERE LOWER(username) = ?').get(cleanAppUser);
    const isExtraAdmin = Array.isArray(extraAppUsers) && extraAppUsers.some(u => String(u || '').trim().toLowerCase() === cleanAppUser);
    if (!appUserRow && !isExtraAdmin) {
        throw new Error(`El usuario de la aplicación "${cleanAppUser}" no existe como cuenta válida de la app.`);
    }
    const targetUser = appUserRow ? appUserRow.username.trim().toLowerCase() : cleanAppUser;

    const musPlayerRow = db.prepare('SELECT name FROM mus_players WHERE name = ?').get(cleanMusPlayer);
    if (!musPlayerRow) {
        throw new Error(`El jugador de Mus "${cleanMusPlayer}" no existe en mus_players.`);
    }
    const sourceMusName = musPlayerRow.name;

    // 1. Preservar la base de datos con copia de seguridad previa
    const backupPath = createDatabaseBackup(db, dbFilePath, backupDir);

    // 2. Ejecutar unificación en una transacción atómica
    const runMerge = db.transaction(() => {
        const lowerSource = sourceMusName.toLowerCase();

        // Prevalece el estilo del monigote del usuario de la aplicación, NO el del jugador de Mus
        const appAvatar = db.prepare('SELECT username, config FROM user_avatars WHERE LOWER(username) = ?').get(targetUser);
        if (lowerSource !== targetUser) {
            db.prepare('DELETE FROM user_avatars WHERE LOWER(username) = ?').run(lowerSource);
        }
        // Si appAvatar existía bajo otra capitalización, normalizar clave a targetUser manteniendo su config
        if (appAvatar && appAvatar.username !== targetUser) {
            db.prepare('INSERT OR REPLACE INTO user_avatars (username, config, updatedAt) VALUES (?, ?, ?)')
              .run(targetUser, appAvatar.config, new Date().toISOString());
            db.prepare('DELETE FROM user_avatars WHERE username = ?').run(appAvatar.username);
        }

        // Unificar en mus_players
        db.prepare('INSERT OR IGNORE INTO mus_players (name) VALUES (?)').run(targetUser);
        if (sourceMusName !== targetUser) {
            db.prepare('DELETE FROM mus_players WHERE name = ?').run(sourceMusName);
        }

        // Migrar partidas confirmadas (mus_matches)
        let matchesUpdated = 0;
        if (sourceMusName !== targetUser) {
            for (const col of ['p1', 'p2', 'p3', 'p4']) {
                const info = db.prepare(`UPDATE mus_matches SET ${col} = ? WHERE ${col} = ?`).run(targetUser, sourceMusName);
                matchesUpdated += info.changes;
            }
            db.prepare('UPDATE mus_matches SET addedBy = ? WHERE LOWER(addedBy) = ?').run(targetUser, lowerSource);
        }

        // Migrar partidas pendientes (mus_pending_matches)
        let pendingUpdated = 0;
        if (sourceMusName !== targetUser) {
            for (const col of ['p1', 'p2', 'p3', 'p4']) {
                const info = db.prepare(`UPDATE mus_pending_matches SET ${col} = ? WHERE ${col} = ?`).run(targetUser, sourceMusName);
                pendingUpdated += info.changes;
            }
            db.prepare('UPDATE mus_pending_matches SET addedBy = ? WHERE LOWER(addedBy) = ?').run(targetUser, lowerSource);
        }

        // Migrar situaciones guardadas (mus_situations)
        let situationsUpdated = 0;
        if (sourceMusName !== targetUser) {
            for (const col of ['p1', 'p2', 'p3', 'p4']) {
                const info = db.prepare(`UPDATE mus_situations SET ${col} = ? WHERE ${col} = ?`).run(targetUser, sourceMusName);
                situationsUpdated += info.changes;
            }
            db.prepare('UPDATE mus_situations SET addedBy = ? WHERE LOWER(addedBy) = ?').run(targetUser, lowerSource);
        }

        // Migrar estados de torneos en mus_rooms
        let tournamentsUpdated = 0;
        if (sourceMusName !== targetUser) {
            const rooms = db.prepare('SELECT name, tournamentState FROM mus_rooms WHERE tournamentState IS NOT NULL').all();
            for (const room of rooms) {
                const updatedJson = replaceNameInTournamentJson(room.tournamentState, sourceMusName, targetUser);
                if (updatedJson !== room.tournamentState) {
                    db.prepare('UPDATE mus_rooms SET tournamentState = ? WHERE name = ?').run(updatedJson, room.name);
                    tournamentsUpdated++;
                }
            }
        }

        // Asegurar acceso a Mus (mus_whitelist) para el usuario enlazado
        db.prepare('INSERT OR IGNORE INTO mus_whitelist (username) VALUES (?)').run(targetUser);
        if (lowerSource !== targetUser) {
            db.prepare('DELETE FROM mus_whitelist WHERE LOWER(username) = ?').run(lowerSource);
        }

        return {
            ok: true,
            appUsername: targetUser,
            musPlayerName: sourceMusName,
            backupPath,
            preservedUserAvatar: Boolean(appAvatar),
            matchesUpdated,
            pendingUpdated,
            situationsUpdated,
            tournamentsUpdated
        };
    });

    return runMerge();
}

module.exports = {
    createDatabaseBackup,
    linkAppUserWithMusPlayer
};
