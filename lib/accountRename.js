'use strict';

const { randomUUID } = require('crypto');
const {
    ensureAccountPointsSchema,
    getAccountPointsTotal
} = require('./accountPoints');
const {
    ensureAccountGameIdentitiesSchema
} = require('./accountGameIdentities');

const DAY_MS = 24 * 60 * 60 * 1000;
const FREE_INTERVAL_MS = 7 * DAY_MS;
const PAID_CHANGE_COST = 100;

const RESERVED_NAMES = new Set([
    'administrador m',
    'administrador g',
    'administrador de mus',
    'xarlie',
    'musero',
    'japa',
    'fifero'
]);

function tableExists(db, table) {
    return Boolean(db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
    ).get(table));
}

function hasColumn(db, table, column) {
    if (!tableExists(db, table)) return false;
    return db.pragma(`table_info("${table}")`).some(c => c.name === column);
}

function ensureAccountRenameSchema(db) {
    if (!hasColumn(db, 'users', 'account_id')) {
        db.exec('ALTER TABLE users ADD COLUMN account_id TEXT');
    }

    db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_account_id
        ON users(account_id)
        WHERE account_id IS NOT NULL;

        CREATE TABLE IF NOT EXISTS account_name_changes (
            id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL,
            old_name TEXT NOT NULL,
            new_name TEXT NOT NULL,
            paid_points INTEGER NOT NULL DEFAULT 0,
            changed_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_account_name_changes_account
        ON account_name_changes(account_id, changed_at);
    `);

    const users = db.prepare(
        "SELECT username FROM users WHERE account_id IS NULL OR TRIM(account_id) = ''"
    ).all();

    const update = db.prepare(
        "UPDATE users SET account_id=? WHERE username=? AND (account_id IS NULL OR TRIM(account_id)='')"
    );

    const tx = db.transaction(rows => {
        for (const row of rows) update.run(randomUUID(), row.username);
    });
    tx(users);
}

function getAccountRenameStatus(db, username, referenceDate = new Date()) {
    const clean = String(username || '').trim().toLowerCase();
    const user = db.prepare(`
        SELECT username, account_id FROM users
        WHERE LOWER(TRIM(username))=?
    `).get(clean);

    if (!user || !user.account_id) {
        return { success: false, error: 'No se encuentra una cuenta registrada.' };
    }

    const lastFree = db.prepare(`
        SELECT changed_at FROM account_name_changes
        WHERE account_id=? AND paid_points=0
        ORDER BY changed_at DESC LIMIT 1
    `).get(user.account_id);

    const referenceTime = referenceDate instanceof Date
        ? referenceDate.getTime()
        : Number(referenceDate);
    const now = Number.isFinite(referenceTime) ? referenceTime : Date.now();
    const lastTime = lastFree ? Date.parse(lastFree.changed_at) : null;

    // Si hay un registro gratuito previo con fecha inválida, no conceder otro gratis.
    const canRenameFree = !lastFree ||
        (Number.isFinite(lastTime) && now >= lastTime + FREE_INTERVAL_MS);

    // El saldo pertenece a la cuenta, no al nombre visible del jugador.
    const points = Number(getAccountPointsTotal(db, user.account_id) || 0);

    return {
        success: true,
        username: user.username,
        accountId: user.account_id,
        canRenameFree,
        cost: canRenameFree ? 0 : PAID_CHANGE_COST,
        points,
        nextFreeAt: lastFree && Number.isFinite(lastTime)
            ? new Date(lastTime + FREE_INTERVAL_MS).toISOString()
            : null
    };
}

function valueExists(db, table, column, value) {
    if (!tableExists(db, table) || !hasColumn(db, table, column)) return false;
    return Boolean(db.prepare(
        `SELECT 1 FROM "${table}" WHERE LOWER(TRIM("${column}"))=? LIMIT 1`
    ).get(value));
}

function jsonContainsName(raw, targetName) {
    if (typeof raw !== 'string' || !raw.trim()) return false;
    let data;
    try {
        data = JSON.parse(raw);
    } catch (_) {
        throw new Error('El estado JSON tiene un formato inválido. Cambio cancelado.');
    }

    function walk(node) {
        if (typeof node === 'string') return node.trim().toLowerCase() === targetName;
        if (Array.isArray(node)) return node.some(walk);
        if (node && typeof node === 'object') return Object.values(node).some(walk);
        return false;
    }
    return walk(data);
}

function rewriteJsonName(raw, oldName, newName) {
    if (typeof raw !== 'string' || !raw.trim()) return raw;
    let data;
    try {
        data = JSON.parse(raw);
    } catch (_) {
        throw new Error('El estado JSON tiene un formato inválido. Cambio cancelado.');
    }

    function walk(node) {
        if (typeof node === 'string') {
            return node.trim().toLowerCase() === oldName ? newName : node;
        }
        if (Array.isArray(node)) return node.map(walk);
        if (node && typeof node === 'object') {
            const result = {};
            for (const [key, value] of Object.entries(node)) {
                const nextKey = key.trim().toLowerCase() === oldName ? newName : key;
                if (Object.prototype.hasOwnProperty.call(result, nextKey)) {
                    throw new Error('Conflicto de nombres en el estado JSON. Cambio cancelado.');
                }
                result[nextKey] = walk(value);
            }
            return result;
        }
        return node;
    }
    return JSON.stringify(walk(data));
}

function replaceAclList(raw, oldName, newName) {
    let list;
    try {
        list = JSON.parse(raw || '[]');
    } catch (_) {
        throw new Error('Hay una lista de permisos de torneo con formato inválido. Contacta con un administrador.');
    }

    if (!Array.isArray(list)) {
        throw new Error('Hay una lista de permisos de torneo con formato inválido.');
    }

    const mapped = list.map(value =>
        typeof value === 'string' && value.trim().toLowerCase() === oldName
            ? newName : value
    );

    return JSON.stringify([...new Set(mapped)]);
}


function ensureAvatarUnlockAccountSchema(db) {
    if (!tableExists(db, 'user_avatar_unlocks')) return;

    if (!hasColumn(db, 'user_avatar_unlocks', 'account_id')) {
        db.exec('ALTER TABLE user_avatar_unlocks ADD COLUMN account_id TEXT');
    }

    if (tableExists(db, 'users') && hasColumn(db, 'users', 'account_id')) {
        db.exec(`
            UPDATE user_avatar_unlocks
            SET account_id = (
                SELECT u.account_id
                FROM users u
                WHERE LOWER(TRIM(u.username)) =
                      LOWER(TRIM(user_avatar_unlocks.username))
            )
            WHERE account_id IS NULL
              AND (
                SELECT COUNT(*)
                FROM users u
                WHERE LOWER(TRIM(u.username)) =
                      LOWER(TRIM(user_avatar_unlocks.username))
                  AND u.account_id IS NOT NULL
              ) = 1;
        `);
    }
}

function renameAccount(db, options = {}) {
    const oldName = String(options.username || '').trim().toLowerCase();
    const newName = String(options.newName || '').trim().toLowerCase();
    const now = options.now instanceof Date ? options.now : new Date();

    if (!oldName) throw new Error('No se ha podido identificar tu cuenta.');
    if (!/^[a-z0-9]{1,32}$/.test(newName)) {
        throw new Error('El nuevo nombre debe tener entre 1 y 32 caracteres: solo letras y números.');
    }
    if (oldName === newName) throw new Error('El nuevo nombre coincide con el actual.');
    if (RESERVED_NAMES.has(oldName) || RESERVED_NAMES.has(newName)) {
        throw new Error('Las cuentas reservadas del sistema no pueden cambiar de nombre ni utilizarse como destino.');
    }
    if (!Number.isFinite(now.getTime())) {
        throw new Error('La fecha del cambio de nombre no es válida.');
    }

    // Preparar los esquemas antes de iniciar la transacción.
    ensureAccountRenameSchema(db);
    ensureAccountGameIdentitiesSchema(db);
    ensureAccountPointsSchema(db);
    ensureAvatarUnlockAccountSchema(db);

    const nowIso = now.toISOString();

    const run = db.transaction(() => {
        const user = db.prepare(`
            SELECT username, account_id
            FROM users
            WHERE LOWER(TRIM(username))=?
        `).get(oldName);

        if (!user || !user.account_id) {
            throw new Error('La cuenta no existe o no tiene una identidad interna válida.');
        }

        if (db.prepare(`
            SELECT 1 FROM users
            WHERE LOWER(TRIM(username))=?
        `).get(newName)) {
            throw new Error('Ese nombre ya pertenece a una cuenta registrada.');
        }

        const accountId = user.account_id;

        // Solo se permiten juegos con migración de identidad implementada.
        const linkedIdentities = db.prepare(`
            SELECT game, player_key
            FROM account_game_identities
            WHERE account_id=?
            ORDER BY game
        `).all(accountId);

        const supportedGames = new Set(['mus', 'elmas']);
        const unsupportedGames = linkedIdentities
            .map(identity => identity.game)
            .filter(game => !supportedGames.has(game));

        if (unsupportedGames.length) {
            throw new Error(
                'Cambio cancelado: todavía no existe una migración segura para las identidades de ' +
                unsupportedGames.join(', ') + '.'
            );
        }

        const musIdentity = linkedIdentities.find(identity => identity.game === 'mus');
        const elmasIdentity = linkedIdentities.find(identity => identity.game === 'elmas');

        const linkedMus = Boolean(musIdentity);
        const linkedElmas = Boolean(elmasIdentity);

        const musOldName = linkedMus
            ? String(musIdentity.player_key || '').trim()
            : '';

        const elmasOldName = linkedElmas
            ? String(elmasIdentity.player_key || '').trim()
            : '';

        // Evitar colisiones en espacios de identidad que sí vamos a modificar.
        if (valueExists(db, 'mus_whitelist', 'username', newName)) {
            throw new Error('Ese nombre ya figura en la Whitelist.');
        }

        if (tableExists(db, 'habitual_users') && valueExists(db, 'habitual_users', 'username', newName)) {
            throw new Error('Ese nombre ya figura en la lista de usuarios Habituales.');
        }

        if (valueExists(db, 'user_avatars', 'username', newName)) {
            throw new Error('Ya existe una personalización de avatar con ese nombre.');
        }

        if (linkedMus) {
            if (!tableExists(db, 'mus_players') ||
                !valueExists(db, 'mus_players', 'name', musOldName.toLowerCase())) {
                throw new Error('La identidad Mus vinculada no existe en mus_players. Cambio cancelado.');
            }

            if (valueExists(db, 'mus_players', 'name', newName)) {
                throw new Error('Ya existe un jugador de Mus con el nuevo nombre.');
            }

            const otherOwner = db.prepare(`
                SELECT account_id
                FROM account_game_identities
                WHERE game='mus'
                  AND LOWER(TRIM(player_key))=?
                  AND account_id<>?
            `).get(newName, accountId);

            if (otherOwner) {
                throw new Error('El nuevo jugador de Mus ya está vinculado a otra cuenta.');
            }
        }

        if (tableExists(db, 'user_avatar_unlocks')) {
            const conflict = db.prepare(`
                SELECT 1
                FROM user_avatar_unlocks
                WHERE LOWER(TRIM(username))=?
                  AND (account_id IS NULL OR account_id<>?)
                LIMIT 1
            `).get(newName, accountId);

            if (conflict) {
                throw new Error('Ya existen desbloqueos de avatar asociados al nuevo nombre.');
            }
        }

        // No sobrescribir recompensas independientes con la misma clave de evento.
        if (
            tableExists(db, 'activity_point_rewards') &&
            hasColumn(db, 'activity_point_rewards', 'account_id') &&
            hasColumn(db, 'activity_point_rewards', 'player_key') &&
            hasColumn(db, 'activity_point_rewards', 'event_key') &&
            hasColumn(db, 'activity_point_rewards', 'entry_id')
        ) {
            const rewardConflict = db.prepare(`
                SELECT owned.event_key
                FROM activity_point_rewards owned
                JOIN activity_point_rewards occupied
                  ON occupied.event_key=owned.event_key
                 AND LOWER(TRIM(occupied.player_key))=?
                WHERE owned.account_id=?
                  AND LOWER(TRIM(owned.player_key))<>?
                  AND occupied.entry_id<>owned.entry_id
                LIMIT 1
            `).get(newName, accountId, newName);

            if (rewardConflict) {
                throw new Error(
                    'Cambio cancelado: ya existe una recompensa independiente para el nuevo nombre en el mismo evento.'
                );
            }
        }

        // Los puntos de la cuenta se calculan exclusivamente mediante account_id.
        const balance = getAccountPointsTotal(db, accountId);

        const lastFree = db.prepare(`
            SELECT changed_at
            FROM account_name_changes
            WHERE account_id=? AND paid_points=0
            ORDER BY changed_at DESC
            LIMIT 1
        `).get(accountId);

        const lastTime = lastFree ? Date.parse(lastFree.changed_at) : null;

        if (lastFree && !Number.isFinite(lastTime)) {
            throw new Error('No se puede verificar el plazo del cambio gratuito. Contacta con un administrador.');
        }

        const free = !lastFree ||
            now.getTime() >= lastTime + FREE_INTERVAL_MS;

        const cost = free ? 0 : PAID_CHANGE_COST;

        if (!free && balance < cost) {
            throw new Error(`Necesitas ${cost} xarcoins. Tu saldo disponible es ${balance}.`);
        }

        // Preparar las ACL de los torneos sin tocar participantes ni resultados.
        const tournaments = tableExists(db, 'torneos')
            ? db.prepare(`
                SELECT id, creator, viewWhitelist, editWhitelist
                FROM torneos
            `).all()
            : [];

        const rewrittenTournaments = [];

        for (const tournament of tournaments) {
            if (String(tournament.creator || '').trim().toLowerCase() === newName) {
                throw new Error('Ese nombre ya tiene torneos asociados como creador.');
            }

            const originalView = tournament.viewWhitelist || '[]';
            const originalEdit = tournament.editWhitelist || '[]';

            const parsedView = JSON.parse(originalView);
            const parsedEdit = JSON.parse(originalEdit);

            if (!Array.isArray(parsedView) || !Array.isArray(parsedEdit)) {
                throw new Error('Hay una lista de permisos de torneo con formato inválido.');
            }

            if (
                parsedView.some(v => typeof v === 'string' && v.trim().toLowerCase() === newName) ||
                parsedEdit.some(v => typeof v === 'string' && v.trim().toLowerCase() === newName)
            ) {
                throw new Error('El nuevo nombre ya figura en permisos de un torneo.');
            }

            rewrittenTournaments.push({
                id: tournament.id,
                creator: String(tournament.creator || '').trim().toLowerCase() === oldName
                    ? newName
                    : tournament.creator,
                view: replaceAclList(originalView, oldName, newName),
                edit: replaceAclList(originalEdit, oldName, newName)
            });
        }

        // Identidad principal: se conserva account_id.
        db.prepare(`
            UPDATE users
            SET username=?
            WHERE account_id=?
        `).run(newName, accountId);

        // Datos inequívocamente propiedad de la cuenta.
        if (tableExists(db, 'sessions') && hasColumn(db, 'sessions', 'username')) {
            db.prepare(`
                UPDATE sessions SET username=?
                WHERE LOWER(TRIM(username))=?
            `).run(newName, oldName);
        }

        if (tableExists(db, 'mus_whitelist') &&
            hasColumn(db, 'mus_whitelist', 'username')) {
            db.prepare(`
                UPDATE mus_whitelist SET username=?
                WHERE LOWER(TRIM(username))=?
            `).run(newName, oldName);
        }

        if (tableExists(db, 'habitual_users') &&
            hasColumn(db, 'habitual_users', 'username')) {
            db.prepare(`
                UPDATE habitual_users SET username=?
                WHERE LOWER(TRIM(username))=?
            `).run(newName, oldName);
        }

        if (tableExists(db, 'user_avatars') &&
            hasColumn(db, 'user_avatars', 'username')) {
            db.prepare(`
                UPDATE user_avatars SET username=?
                WHERE LOWER(TRIM(username))=?
            `).run(newName, oldName);
        }

        if (tableExists(db, 'user_avatar_unlocks')) {
            db.prepare(`
                UPDATE user_avatar_unlocks
                SET username=?
                WHERE account_id=?
            `).run(newName, accountId);
        }

        // Los movimientos de puntos conservan sus IDs, importes y fechas.
        // Solo cambia el nombre mostrado; account_id permanece inalterado.
        db.prepare(`
            UPDATE player_points
            SET player=?
            WHERE account_id=?
        `).run(newName, accountId);

        // Mantener sincronizadas las claves de recompensas de esta cuenta.
        if (
            tableExists(db, 'activity_point_rewards') &&
            hasColumn(db, 'activity_point_rewards', 'account_id') &&
            hasColumn(db, 'activity_point_rewards', 'player_key')
        ) {
            db.prepare(`
                UPDATE activity_point_rewards
                SET player_key=?
                WHERE account_id=?
            `).run(newName, accountId);
        }

        // Actualizar exclusivamente la identidad Mus declarada para la cuenta.
        if (linkedMus) {
            const changedPlayer = db.prepare(`
                UPDATE mus_players
                SET name=?
                WHERE LOWER(TRIM(name))=?
            `).run(newName, musOldName.toLowerCase());

            if (changedPlayer.changes !== 1) {
                throw new Error('No se pudo actualizar el jugador Mus vinculado.');
            }

            for (const table of [
                'mus_matches',
                'mus_pending_matches',
                'mus_situations'
            ]) {
                if (!tableExists(db, table)) continue;

                for (const column of ['p1', 'p2', 'p3', 'p4']) {
                    if (hasColumn(db, table, column)) {
                        db.prepare(`
                            UPDATE "${table}"
                            SET "${column}"=?
                            WHERE LOWER(TRIM("${column}"))=?
                        `).run(newName, musOldName.toLowerCase());
                    }
                }
            }

            if (tableExists(db, 'mus_rooms') &&
                hasColumn(db, 'mus_rooms', 'tournamentState')) {
                const rooms = db.prepare(`
                    SELECT name, tournamentState
                    FROM mus_rooms
                    WHERE tournamentState IS NOT NULL
                `).all();

                const updateRoom = db.prepare(`
                    UPDATE mus_rooms
                    SET tournamentState=?
                    WHERE name=?
                `);

                for (const room of rooms) {
                    const containsOld = jsonContainsName(
                        room.tournamentState,
                        musOldName.toLowerCase()
                    );

                    const containsNew = jsonContainsName(
                        room.tournamentState,
                        newName
                    );

                    if (containsOld && containsNew) {
                        throw new Error(
                            `La sala "${room.name}" contiene ambos nombres. Cambio cancelado.`
                        );
                    }

                    const updated = rewriteJsonName(
                        room.tournamentState,
                        musOldName.toLowerCase(),
                        newName
                    );

                    if (updated !== room.tournamentState) {
                        updateRoom.run(updated, room.name);
                    }
                }
            }

            const linkUpdate = db.prepare(`
                UPDATE account_game_identities
                SET player_key=?
                WHERE account_id=? AND game='mus'
                  AND LOWER(TRIM(player_key))=?
            `).run(newName, accountId, musOldName.toLowerCase());

            if (linkUpdate.changes !== 1) {
                throw new Error('No se pudo actualizar la vinculación permanente de Mus.');
            }
        }

        // Actualizar la identidad permanente de El MÁS.
        if (linkedElmas) {
            const changedIdentity = db.prepare(`
                UPDATE account_game_identities
                SET player_key=?
                WHERE account_id=?
                  AND game='elmas'
                  AND LOWER(TRIM(player_key))=?
            `).run(newName, accountId, elmasOldName.toLowerCase());

            if (changedIdentity.changes !== 1) {
                throw new Error('No se pudo actualizar la vinculación permanente de El MÁS.');
            }
        }

        // Propiedad y permisos de torneos: participantes y resultados quedan intactos.
        if (tableExists(db, 'torneos')) {
            const updateTournament = db.prepare(`
                UPDATE torneos
                SET creator=?, viewWhitelist=?, editWhitelist=?
                WHERE id=?
            `);

            for (const item of rewrittenTournaments) {
                updateTournament.run(
                    item.creator,
                    item.view,
                    item.edit,
                    item.id
                );
            }
        }

        // El coste se registra directamente en el libro de la cuenta.
        if (cost > 0) {
            db.prepare(`
                INSERT INTO player_points
                    (id, player, points, source, room, reason, createdAt, account_id)
                VALUES (?, ?, ?, 'tienda', '', 'Cambio de nombre de cuenta', ?, ?)
            `).run(
                'rename_' + randomUUID(),
                newName,
                -cost,
                nowIso,
                accountId
            );
        }

        db.prepare(`
            INSERT INTO account_name_changes
                (id, account_id, old_name, new_name, paid_points, changed_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            randomUUID(),
            accountId,
            oldName,
            newName,
            cost,
            nowIso
        );

        return {
            success: true,
            oldName,
            newName,
            accountId,
            cost,
            points: balance - cost,
            linkedMus,
            linkedElmas,
            musPlayerPreviousName: linkedMus ? musOldName : null,
            elmasPlayerPreviousName: linkedElmas ? elmasOldName : null
        };
    });

    return run();
}

module.exports = {
    RESERVED_NAMES,
    PAID_CHANGE_COST,
    FREE_INTERVAL_MS,
    ensureAccountRenameSchema,
    getAccountRenameStatus,
    renameAccount
};
