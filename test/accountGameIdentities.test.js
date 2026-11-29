'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const {
    ensureAccountGameIdentitiesSchema,
    getAccountGameIdentity,
    getAccountByGameIdentity,
    listAccountGameIdentities,
    linkAccountGameIdentity,
    renameAccountGameIdentity
} = require('../lib/accountGameIdentities');

function fixture() {
    const db = new Database(':memory:');

    db.exec(`
        CREATE TABLE users (
            username TEXT PRIMARY KEY,
            password TEXT,
            email TEXT,
            account_id TEXT UNIQUE
        );

        INSERT INTO users VALUES
            ('usuario1', 'test', 'u1@test.invalid', 'account-1'),
            ('usuario2', 'test', 'u2@test.invalid', 'account-2');
    `);

    ensureAccountGameIdentitiesSchema(db);
    return db;
}

test('el esquema es idempotente y permite vincular una identidad', () => {
    const db = fixture();

    try {
        ensureAccountGameIdentitiesSchema(db);

        const result = linkAccountGameIdentity(db, {
            accountId: 'account-1',
            game: 'mus',
            playerKey: 'JugadorMus',
            linkedBy: 'administrador',
            now: new Date('2026-11-29T12:00:00.000Z')
        });

        assert.equal(result.created, true);
        assert.equal(result.identity.player_key, 'JugadorMus');
        assert.equal(result.identity.linked_by, 'administrador');

        const lookup = getAccountByGameIdentity(db, 'mus', 'jugadormus');
        assert.equal(lookup.account_id, 'account-1');
        assert.equal(lookup.username, 'usuario1');
    } finally {
        db.close();
    }
});

test('un jugador no puede vincularse a dos cuentas', () => {
    const db = fixture();

    try {
        linkAccountGameIdentity(db, {
            accountId: 'account-1',
            game: 'fifa',
            playerKey: 'JugadorFIFA'
        });

        assert.throws(() => linkAccountGameIdentity(db, {
            accountId: 'account-2',
            game: 'fifa',
            playerKey: 'jugadorfifa'
        }), /otra cuenta/);
    } finally {
        db.close();
    }
});

test('una cuenta no puede tener dos jugadores distintos del mismo juego', () => {
    const db = fixture();

    try {
        linkAccountGameIdentity(db, {
            accountId: 'account-1',
            game: 'mus',
            playerKey: 'JugadorUno'
        });

        assert.throws(() => linkAccountGameIdentity(db, {
            accountId: 'account-1',
            game: 'mus',
            playerKey: 'JugadorDos'
        }), /ya tiene una identidad/);
    } finally {
        db.close();
    }
});

test('un cambio de identificador conserva la cuenta vinculada', () => {
    const db = fixture();

    try {
        linkAccountGameIdentity(db, {
            accountId: 'account-1',
            game: 'mus',
            playerKey: 'NombreAnterior'
        });

        const result = renameAccountGameIdentity(db, {
            accountId: 'account-1',
            game: 'mus',
            expectedPlayerKey: 'NombreAnterior',
            newPlayerKey: 'NombreNuevo'
        });

        assert.equal(result.changed, true);
        assert.equal(result.identity.account_id, 'account-1');
        assert.equal(result.identity.player_key, 'NombreNuevo');

        assert.equal(getAccountByGameIdentity(db, 'mus', 'NombreAnterior'), null);
        assert.equal(getAccountByGameIdentity(db, 'mus', 'NombreNuevo').account_id, 'account-1');

        assert.equal(
            getAccountGameIdentity(db, 'account-1', 'mus').player_key,
            'NombreNuevo'
        );

        assert.equal(listAccountGameIdentities(db, 'account-1').length, 1);
    } finally {
        db.close();
    }
});

test('no permite cambiar una identidad con referencia antigua ni apropiarse de otra', () => {
    const db = fixture();

    try {
        linkAccountGameIdentity(db, {
            accountId: 'account-1',
            game: 'fifa',
            playerKey: 'JugadorUno'
        });

        linkAccountGameIdentity(db, {
            accountId: 'account-2',
            game: 'fifa',
            playerKey: 'JugadorDos'
        });

        assert.throws(() => renameAccountGameIdentity(db, {
            accountId: 'account-1',
            game: 'fifa',
            expectedPlayerKey: 'NombreIncorrecto',
            newPlayerKey: 'NombreNuevo'
        }), /no coincide/);

        assert.throws(() => renameAccountGameIdentity(db, {
            accountId: 'account-1',
            game: 'fifa',
            expectedPlayerKey: 'JugadorUno',
            newPlayerKey: 'jugadordos'
        }), /otra cuenta/);

        assert.equal(
            getAccountGameIdentity(db, 'account-1', 'fifa').player_key,
            'JugadorUno'
        );
    } finally {
        db.close();
    }
});

test('no permite vincular una cuenta inexistente', () => {
    const db = fixture();

    try {
        assert.throws(() => linkAccountGameIdentity(db, {
            accountId: 'no-existe',
            game: 'mus',
            playerKey: 'Jugador'
        }), /cuenta indicada no existe/);
    } finally {
        db.close();
    }
});
