'use strict';

function normalizeGame(value) {
    const game = String(value || '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,32}$/.test(game)) {
        throw new Error('Identificador de juego no válido.');
    }
    return game;
}

function normalizePlayerKey(value) {
    const key = typeof value === 'string' ? value.trim() : '';
    if (!key || key.length > 128 || /[\u0000-\u001f]/.test(key)) {
        throw new Error('Identificador de jugador no válido.');
    }
    return key;
}

function ensureAccountGameIdentitiesSchema(db) {
    const usersExists = db.prepare(`
        SELECT 1 FROM sqlite_master
        WHERE type='table' AND name='users'
    `).get();

    if (!usersExists) {
        throw new Error('No existe la tabla users.');
    }

    const columns = db.prepare('PRAGMA table_info(users)').all();
    if (!columns.some(column => column.name === 'account_id')) {
        throw new Error(
            'users.account_id todavía no existe. Ejecuta primero la migración de cuentas.'
        );
    }

    db.exec(`
        CREATE TABLE IF NOT EXISTS account_game_identities (
            account_id TEXT NOT NULL,
            game TEXT NOT NULL,
            player_key TEXT NOT NULL,
            linked_at TEXT NOT NULL,
            linked_by TEXT,
            PRIMARY KEY (account_id, game)
        );

        CREATE UNIQUE INDEX IF NOT EXISTS
            idx_account_game_identity_player
        ON account_game_identities(game, lower(trim(player_key)));

        CREATE INDEX IF NOT EXISTS
            idx_account_game_identity_account
        ON account_game_identities(account_id);
    `);
}

function assertAccountExists(db, accountId) {
    if (!accountId || !db.prepare(
        'SELECT 1 FROM users WHERE account_id=? LIMIT 1'
    ).get(accountId)) {
        throw new Error('La cuenta indicada no existe.');
    }
}

function getAccountGameIdentity(db, accountId, game) {
    return db.prepare(`
        SELECT account_id, game, player_key, linked_at, linked_by
        FROM account_game_identities
        WHERE account_id=? AND game=?
    `).get(String(accountId || '').trim(), normalizeGame(game)) || null;
}

function getAccountByGameIdentity(db, game, playerKey) {
    return db.prepare(`
        SELECT i.account_id, u.username, i.game, i.player_key,
               i.linked_at, i.linked_by
        FROM account_game_identities i
        JOIN users u ON u.account_id=i.account_id
        WHERE i.game=? AND lower(trim(i.player_key))=?
    `).get(
        normalizeGame(game),
        normalizePlayerKey(playerKey).toLowerCase()
    ) || null;
}

function listAccountGameIdentities(db, accountId) {
    return db.prepare(`
        SELECT account_id, game, player_key, linked_at, linked_by
        FROM account_game_identities
        WHERE account_id=?
        ORDER BY game
    `).all(String(accountId || '').trim());
}

function linkAccountGameIdentity(db, options = {}) {
    const accountId = String(options.accountId || '').trim();
    const game = normalizeGame(options.game);
    const playerKey = normalizePlayerKey(options.playerKey);
    const linkedBy = options.linkedBy == null
        ? null
        : String(options.linkedBy).trim().slice(0, 128);
    const now = options.now instanceof Date ? options.now : new Date();

    if (!Number.isFinite(now.getTime())) {
        throw new Error('Fecha de vinculación no válida.');
    }

    return db.transaction(() => {
        assertAccountExists(db, accountId);

        const existing = getAccountGameIdentity(db, accountId, game);

        if (existing) {
            if (existing.player_key.trim().toLowerCase() === playerKey.toLowerCase()) {
                return { created: false, identity: existing };
            }
            throw new Error(
                `La cuenta ya tiene una identidad vinculada para ${game}.`
            );
        }

        const owner = getAccountByGameIdentity(db, game, playerKey);
        if (owner && owner.account_id !== accountId) {
            throw new Error(
                `Ese jugador de ${game} ya está vinculado a otra cuenta.`
            );
        }

        db.prepare(`
            INSERT INTO account_game_identities
                (account_id, game, player_key, linked_at, linked_by)
            VALUES (?, ?, ?, ?, ?)
        `).run(accountId, game, playerKey, now.toISOString(), linkedBy);

        return {
            created: true,
            identity: getAccountGameIdentity(db, accountId, game)
        };
    })();
}

function renameAccountGameIdentity(db, options = {}) {
    const accountId = String(options.accountId || '').trim();
    const game = normalizeGame(options.game);
    const expectedPlayerKey = normalizePlayerKey(options.expectedPlayerKey);
    const newPlayerKey = normalizePlayerKey(options.newPlayerKey);

    return db.transaction(() => {
        assertAccountExists(db, accountId);

        const current = getAccountGameIdentity(db, accountId, game);

        if (!current ||
            current.player_key.trim().toLowerCase() !== expectedPlayerKey.toLowerCase()) {
            throw new Error(
                'La identidad vinculada no coincide con la esperada. No se ha modificado.'
            );
        }

        if (expectedPlayerKey.toLowerCase() === newPlayerKey.toLowerCase()) {
            return { changed: false, identity: current };
        }

        const owner = getAccountByGameIdentity(db, game, newPlayerKey);
        if (owner && owner.account_id !== accountId) {
            throw new Error('El nuevo identificador ya pertenece a otra cuenta.');
        }

        const result = db.prepare(`
            UPDATE account_game_identities
            SET player_key=?
            WHERE account_id=? AND game=?
              AND lower(trim(player_key))=?
        `).run(
            newPlayerKey,
            accountId,
            game,
            expectedPlayerKey.toLowerCase()
        );

        if (result.changes !== 1) {
            throw new Error('No se pudo actualizar la identidad vinculada.');
        }

        return {
            changed: true,
            identity: getAccountGameIdentity(db, accountId, game)
        };
    })();
}

module.exports = {
    ensureAccountGameIdentitiesSchema,
    getAccountGameIdentity,
    getAccountByGameIdentity,
    listAccountGameIdentities,
    linkAccountGameIdentity,
    renameAccountGameIdentity
};
