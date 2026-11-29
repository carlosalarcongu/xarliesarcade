'use strict';

const fs = require('fs');
const path = require('path');
const { ensureAccountPointsSchema } = require('./accountPoints');
const {
    ensureAccountGameIdentitiesSchema,
    linkAccountGameIdentity
} = require('./accountGameIdentities');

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


function migrateMusActivityPoints(db, sourceMusName, targetUser, accountId) {
    const result = {
        pointsUpdated: 0,
        rewardsUpdated: 0,
        unattributedPointsPreserved: 0
    };

    if (!accountId) return result;

    const tables = db.prepare(`
        SELECT name FROM sqlite_master WHERE type='table'
    `).all().map(row => row.name);

    if (!tables.includes('activity_point_rewards') ||
        !tables.includes('player_points')) {
        return result;
    }

    ensureAccountPointsSchema(db);

    const sourceKey = String(sourceMusName || '').trim().toLowerCase();

    const rewards = db.prepare(`
        SELECT event_key, player_key, entry_id, account_id
        FROM activity_point_rewards
        WHERE LOWER(TRIM(player_key))=?
          AND LOWER(event_key) LIKE 'activity:mus:%'
    `).all(sourceKey);

    const allSourcePoints = db.prepare(`
        SELECT id FROM player_points
        WHERE LOWER(TRIM(player))=?
    `).all(sourceKey);

    const migratedIds = new Set(rewards.map(row => row.entry_id));

    const updateReward = db.prepare(`
        UPDATE activity_point_rewards
        SET player_key=?, account_id=?
        WHERE event_key=? AND entry_id=?
          AND LOWER(TRIM(player_key))=?
          AND (account_id IS NULL OR account_id=?)
    `);

    const updatePoint = db.prepare(`
        UPDATE player_points
        SET player=?, account_id=?
        WHERE id=?
          AND (account_id IS NULL OR account_id=?)
    `);

    const run = db.transaction(() => {
        // Validar todos los conflictos antes de modificar ningún movimiento.
        for (const reward of rewards) {
            if (reward.account_id && reward.account_id !== accountId) {
                throw new Error(
                    `La recompensa ${reward.entry_id} ya pertenece a otra cuenta.`
                );
            }

            const point = db.prepare(`
                SELECT account_id FROM player_points WHERE id=?
            `).get(reward.entry_id);

            if (point?.account_id && point.account_id !== accountId) {
                throw new Error(
                    `El movimiento ${reward.entry_id} ya pertenece a otra cuenta.`
                );
            }

            const duplicatePlayer = db.prepare(`
                SELECT entry_id
                FROM activity_point_rewards
                WHERE event_key=?
                  AND LOWER(TRIM(player_key))=?
                  AND entry_id<>?
                LIMIT 1
            `).get(reward.event_key, targetUser, reward.entry_id);

            if (duplicatePlayer) {
                throw new Error(
                    'Ya existe una recompensa de Mus para ese jugador y evento.'
                );
            }

            const duplicateAccount = db.prepare(`
                SELECT entry_id
                FROM activity_point_rewards
                WHERE event_key=?
                  AND account_id=?
                  AND entry_id<>?
                LIMIT 1
            `).get(reward.event_key, accountId, reward.entry_id);

            if (duplicateAccount) {
                throw new Error(
                    'La cuenta ya tiene una recompensa asociada a ese evento.'
                );
            }
        }

        for (const reward of rewards) {
            const updatedReward = updateReward.run(
                targetUser,
                accountId,
                reward.event_key,
                reward.entry_id,
                sourceKey,
                accountId
            );

            if (updatedReward.changes === 1) {
                result.rewardsUpdated++;
            }

            const updatedPoint = updatePoint.run(
                targetUser,
                accountId,
                reward.entry_id,
                accountId
            );

            result.pointsUpdated += updatedPoint.changes;
        }
    });

    run();

    result.unattributedPointsPreserved =
        allSourcePoints.filter(row => !migratedIds.has(row.id)).length;

    return result;
}

function linkAppUserWithMusPlayer(db, options) {
    const { appUsername, musPlayerName, dbFilePath, backupDir, extraAppUsers = [] } = options || {};
    const cleanAppUser = typeof appUsername === 'string' ? appUsername.trim().toLowerCase() : '';
    const cleanMusPlayer = typeof musPlayerName === 'string' ? musPlayerName.trim() : '';

    if (!cleanAppUser) throw new Error('Debes seleccionar un usuario registrado de la aplicación.');
    if (!cleanMusPlayer) throw new Error('Debes seleccionar un jugador de Mus.');

    const appUserRow = db.prepare('SELECT username, account_id FROM users WHERE LOWER(username) = ?').get(cleanAppUser);
    const isExtraAdmin = Array.isArray(extraAppUsers) && extraAppUsers.some(u => String(u || '').trim().toLowerCase() === cleanAppUser);
    if (!appUserRow && !isExtraAdmin) {
        throw new Error(`El usuario de la aplicación "${cleanAppUser}" no existe como cuenta válida de la app.`);
    }
    const targetUser = appUserRow ? appUserRow.username.trim().toLowerCase() : cleanAppUser;

    if (appUserRow) {
        if (!appUserRow.account_id) {
            throw new Error('La cuenta no tiene account_id. Ejecuta la migración de cuentas antes de vincularla.');
        }
        ensureAccountGameIdentitiesSchema(db);
    }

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
        }

        // Migrar partidas pendientes (mus_pending_matches)
        let pendingUpdated = 0;
        if (sourceMusName !== targetUser) {
            for (const col of ['p1', 'p2', 'p3', 'p4']) {
                const info = db.prepare(`UPDATE mus_pending_matches SET ${col} = ? WHERE ${col} = ?`).run(targetUser, sourceMusName);
                pendingUpdated += info.changes;
            }
        }

        // Migrar situaciones guardadas (mus_situations)
        let situationsUpdated = 0;
        if (sourceMusName !== targetUser) {
            for (const col of ['p1', 'p2', 'p3', 'p4']) {
                const info = db.prepare(`UPDATE mus_situations SET ${col} = ? WHERE ${col} = ?`).run(targetUser, sourceMusName);
                situationsUpdated += info.changes;
            }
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

        // Migrar puntos acumulados en player_points
        const pointMigration = appUserRow?.account_id
            ? migrateMusActivityPoints(
                db,
                sourceMusName,
                targetUser,
                appUserRow.account_id
            )
            : {
                pointsUpdated: 0,
                rewardsUpdated: 0,
                unattributedPointsPreserved: 0
            };

        // Asegurar acceso a Mus (mus_whitelist) para el usuario enlazado
        db.prepare('INSERT OR IGNORE INTO mus_whitelist (username) VALUES (?)').run(targetUser);
        if (lowerSource !== targetUser) {
            db.prepare('DELETE FROM mus_whitelist WHERE LOWER(username) = ?').run(lowerSource);
        }

        // Guardar la vinculación permanente de la cuenta con el jugador canónico.
        let accountIdentity = null;
        if (appUserRow && appUserRow.account_id) {
            accountIdentity = linkAccountGameIdentity(db, {
                accountId: appUserRow.account_id,
                game: 'mus',
                playerKey: targetUser,
                linkedBy: options.linkedBy || null
            }).identity;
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
            tournamentsUpdated,
            pointsUpdated: pointMigration.pointsUpdated,
            rewardsUpdated: pointMigration.rewardsUpdated,
            unattributedPointsPreserved: pointMigration.unattributedPointsPreserved,
            accountIdentity
        };
    });

    return runMerge();
}

module.exports = {
    createDatabaseBackup,
    linkAppUserWithMusPlayer
};
