'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const { ensureAccountPointsSchema } = require('../lib/accountPoints');
const { ensureAccountGameIdentitiesSchema } = require('../lib/accountGameIdentities');

const {
    ensureAccountRenameSchema,
    getAccountRenameStatus,
    renameAccount
} = require('../lib/accountRename');

function createFixture(points = 150) {
    const db = new Database(':memory:');

    db.exec(`
        CREATE TABLE users (
            username TEXT PRIMARY KEY,
            password TEXT,
            email TEXT
        );

        CREATE TABLE sessions (
            token TEXT PRIMARY KEY,
            username TEXT,
            is_authenticated INTEGER,
            last_seen TEXT
        );

        CREATE TABLE player_points (
            id TEXT PRIMARY KEY,
            player TEXT NOT NULL,
            points INTEGER NOT NULL,
            source TEXT,
            room TEXT,
            reason TEXT,
            createdAt TEXT
        );

        CREATE TABLE torneos (
            id TEXT PRIMARY KEY,
            creator TEXT,
            viewWhitelist TEXT,
            editWhitelist TEXT,
            participants TEXT,
            bracketData TEXT,
            matches TEXT
        );
    `);

    db.prepare(`
        INSERT INTO users (username, password, email)
        VALUES (?, ?, ?)
    `).run('usuario1', 'password-test', 'test@example.invalid');

    // Simula la migración de una cuenta ya existente.
    ensureAccountRenameSchema(db);
    ensureAccountPointsSchema(db);

    const accountId = db.prepare(
        'SELECT account_id FROM users WHERE username=?'
    ).get('usuario1').account_id;

    db.prepare(`
        INSERT INTO sessions (token, username, is_authenticated, last_seen)
        VALUES (?, ?, ?, ?)
    `).run('token-test-123', 'usuario1', 1, '2026-11-29');

    db.prepare(`
        INSERT INTO player_points
        (id, player, points, source, room, reason, createdAt, account_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        'points-test-1', 'usuario1', points,
        'manual', '', 'Puntos de prueba', '2026-11-29T10:00:00.000Z',
        accountId
    );

    return db;
}

test('el primer cambio es gratuito y conserva cuenta, puntos y sesiones', () => {
    const db = createFixture(150);

    try {
        const originalId = db.prepare(
            'SELECT account_id FROM users WHERE username=?'
        ).get('usuario1').account_id;

        const result = renameAccount(db, {
            username: 'usuario1',
            newName: 'usuario2',
            now: new Date('2026-11-29T12:00:00.000Z')
        });

        assert.equal(result.success, true);
        assert.equal(result.cost, 0);

        const user = db.prepare(
            'SELECT username, password, email, account_id FROM users'
        ).get();

        assert.equal(user.username, 'usuario2');
        assert.equal(user.password, 'password-test');
        assert.equal(user.email, 'test@example.invalid');
        assert.equal(user.account_id, originalId);

        assert.equal(
            db.prepare('SELECT username FROM sessions').get().username,
            'usuario2'
        );

        assert.equal(
            db.prepare('SELECT SUM(points) AS total FROM player_points').get().total,
            150
        );

        assert.equal(
            db.prepare('SELECT player FROM player_points').get().player,
            'usuario2'
        );

        assert.equal(
            db.prepare('SELECT COUNT(*) AS n FROM account_name_changes').get().n,
            1
        );
    } finally {
        db.close();
    }
});

test('el cambio adicional cuesta 100 puntos y no reinicia el plazo gratuito', () => {
    const db = createFixture(150);

    try {
        renameAccount(db, {
            username: 'usuario1',
            newName: 'usuario2',
            now: new Date('2026-11-01T12:00:00.000Z')
        });

        const status = getAccountRenameStatus(db, 'usuario2', new Date('2026-11-02T12:00:00.000Z'));
        assert.equal(status.canRenameFree, false);
        assert.equal(status.cost, 100);

        const result = renameAccount(db, {
            username: 'usuario2',
            newName: 'usuario3',
            now: new Date('2026-11-02T12:00:00.000Z')
        });

        assert.equal(result.cost, 100);
        assert.equal(result.points, 50);

        const finalStatus = getAccountRenameStatus(
            db, 'usuario3', new Date('2026-11-02T12:00:00.000Z')
        );
        assert.equal(finalStatus.points, 50);
        assert.equal(finalStatus.canRenameFree, false);

        const charge = db.prepare(`
            SELECT points, source, reason
            FROM player_points
            WHERE reason='Cambio de nombre de cuenta'
        `).get();

        assert.equal(charge.points, -100);
        assert.equal(charge.source, 'tienda');
    } finally {
        db.close();
    }
});

test('al alcanzar siete días vuelve a estar disponible el cambio gratuito', () => {
    const db = createFixture(0);

    try {
        renameAccount(db, {
            username: 'usuario1',
            newName: 'usuario2',
            now: new Date('2026-11-01T12:00:00.000Z')
        });

        const status = getAccountRenameStatus(db, 'usuario2', new Date('2026-11-08T12:00:00.000Z'));
        assert.equal(status.canRenameFree, true);
        assert.equal(status.cost, 0);

        const result = renameAccount(db, {
            username: 'usuario2',
            newName: 'usuario3',
            now: new Date('2026-11-08T12:00:00.000Z')
        });

        assert.equal(result.cost, 0);
    } finally {
        db.close();
    }
});

test('un saldo insuficiente provoca rollback completo', () => {
    const db = createFixture(99);

    try {
        renameAccount(db, {
            username: 'usuario1',
            newName: 'usuario2',
            now: new Date('2026-11-01T12:00:00.000Z')
        });

        assert.throws(() => {
            renameAccount(db, {
                username: 'usuario2',
                newName: 'usuario3',
                now: new Date('2026-11-02T12:00:00.000Z')
            });
        }, /Necesitas 100 xarcoins/);

        assert.equal(
            db.prepare('SELECT username FROM users').get().username,
            'usuario2'
        );

        assert.equal(
            db.prepare('SELECT SUM(points) AS total FROM player_points').get().total,
            99
        );

        assert.equal(
            db.prepare('SELECT COUNT(*) AS n FROM account_name_changes').get().n,
            1
        );
    } finally {
        db.close();
    }
});

test('no permite apropiarse de un nombre que pertenece a otra cuenta', () => {
    const db = createFixture(150);

    try {
        db.prepare(`
            INSERT INTO users (username, password, email)
            VALUES (?, ?, ?)
        `).run('usuario3', 'other-password', 'other@example.invalid');

        assert.throws(() => {
            renameAccount(db, {
                username: 'usuario1',
                newName: 'usuario3',
                now: new Date('2026-11-29T12:00:00.000Z')
            });
        }, /ya pertenece a una cuenta/);

        assert.equal(
            db.prepare('SELECT username FROM users WHERE account_id IS NOT NULL AND username=?')
                .get('usuario1').username,
            'usuario1'
        );

        assert.equal(
            db.prepare('SELECT COUNT(*) AS n FROM account_name_changes').get().n,
            0
        );
    } finally {
        db.close();
    }
});

test('renombrar una cuenta actualiza solo su identidad Mus vinculada y conserva autores', () => {
    const db = createFixture(150);

    try {
        const accountId = db.prepare(`
            SELECT account_id FROM users WHERE username='usuario1'
        `).get().account_id;

        ensureAccountGameIdentitiesSchema(db);

        db.exec(`
            CREATE TABLE mus_players (name TEXT PRIMARY KEY);

            CREATE TABLE mus_matches (
                id TEXT PRIMARY KEY,
                p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT,
                addedBy TEXT
            );

            CREATE TABLE mus_pending_matches (
                id TEXT PRIMARY KEY,
                p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT,
                addedBy TEXT
            );

            CREATE TABLE mus_situations (
                id TEXT PRIMARY KEY,
                p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT,
                addedBy TEXT
            );

            CREATE TABLE mus_rooms (
                name TEXT PRIMARY KEY,
                tournamentState TEXT
            );

            CREATE TABLE mus_whitelist (
                username TEXT PRIMARY KEY
            );
        `);

        db.prepare('INSERT INTO account_game_identities VALUES (?, ?, ?, ?, ?)').run(
            accountId, 'mus', 'CarlitosMus',
            '2026-11-29T10:00:00.000Z', 'admin'
        );

        db.prepare('INSERT INTO mus_players VALUES (?)').run('CarlitosMus');

        db.prepare(`
            INSERT INTO mus_matches VALUES (?, ?, ?, ?, ?, ?)
        `).run('m1', 'CarlitosMus', 'ana', 'luis', 'pepe', 'autor_historico');

        db.prepare(`
            INSERT INTO mus_pending_matches VALUES (?, ?, ?, ?, ?, ?)
        `).run('m2', 'CarlitosMus', 'ana', 'luis', 'pepe', 'autor_historico');

        db.prepare(`
            INSERT INTO mus_situations VALUES (?, ?, ?, ?, ?, ?)
        `).run('s1', 'CarlitosMus', 'ana', 'luis', 'pepe', 'autor_historico');

        db.prepare('INSERT INTO mus_whitelist VALUES (?)').run('usuario1');

        db.prepare(`
            INSERT INTO mus_rooms VALUES (?, ?)
        `).run('Liga', JSON.stringify({
            players: ['CarlitosMus', 'ana', 'luis', 'pepe']
        }));

        const result = renameAccount(db, {
            username: 'usuario1',
            newName: 'usuario2',
            now: new Date('2026-11-29T12:00:00.000Z')
        });

        assert.equal(result.linkedMus, true);
        assert.equal(result.musPlayerPreviousName, 'CarlitosMus');

        assert.equal(
            db.prepare('SELECT name FROM mus_players').get().name,
            'usuario2'
        );

        assert.equal(
            db.prepare('SELECT p1 FROM mus_matches WHERE id=?').get('m1').p1,
            'usuario2'
        );

        assert.equal(
            db.prepare('SELECT addedBy FROM mus_matches WHERE id=?').get('m1').addedBy,
            'autor_historico'
        );

        assert.deepEqual(
            JSON.parse(db.prepare('SELECT tournamentState FROM mus_rooms').get().tournamentState).players,
            ['usuario2', 'ana', 'luis', 'pepe']
        );

        assert.equal(
            db.prepare('SELECT player_key FROM account_game_identities').get().player_key,
            'usuario2'
        );

        assert.equal(
            db.prepare('SELECT username FROM mus_whitelist').get().username,
            'usuario2'
        );

        assert.equal(
            db.prepare('SELECT SUM(points) AS total FROM player_points WHERE account_id=?')
                .get(accountId).total,
            150
        );
    } finally {
        db.close();
    }
});

test('el estado de renombrado no mezcla puntos independientes con los de la cuenta', () => {
    const db = createFixture(150);

    try {
        db.prepare(`
            INSERT INTO player_points
            (id, player, points, source, room, reason, createdAt, account_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
        `).run(
            'points-independent',
            'usuario1',
            999,
            'manual',
            '',
            'Puntos de otro jugador',
            '2026-11-29T11:00:00.000Z'
        );

        const status = getAccountRenameStatus(
            db,
            'usuario1',
            new Date('2026-11-29T12:00:00.000Z')
        );

        assert.equal(status.success, true);
        assert.equal(status.points, 150);
    } finally {
        db.close();
    }
});

test('renombrar actualiza identidad El MÁS y recompensas ligadas a la cuenta', () => {
    const db = createFixture(150);

    try {
        const accountId = db.prepare(
            "SELECT account_id FROM users WHERE username='usuario1'"
        ).get().account_id;

        ensureAccountGameIdentitiesSchema(db);

        db.exec(`
            CREATE TABLE activity_point_rewards (
                event_key TEXT NOT NULL,
                player_key TEXT NOT NULL,
                entry_id TEXT NOT NULL UNIQUE,
                createdAt TEXT NOT NULL,
                account_id TEXT,
                PRIMARY KEY (event_key, player_key)
            );
        `);

        db.prepare(`
            INSERT INTO account_game_identities
            VALUES (?, 'elmas', ?, ?, ?)
        `).run(
            accountId,
            'JugadorElMas',
            '2026-11-29T10:00:00.000Z',
            'test'
        );

        db.prepare(`
            INSERT INTO activity_point_rewards
            VALUES (?, ?, ?, ?, ?)
        `).run(
            'activity:elmas:DUBLIN:event-1',
            'JugadorElMas',
            'entry-account',
            '2026-11-29T10:00:00.000Z',
            accountId
        );

        const result = renameAccount(db, {
            username: 'usuario1',
            newName: 'usuario2',
            now: new Date('2026-11-29T12:00:00.000Z')
        });

        assert.equal(result.success, true);
        assert.equal(result.linkedElmas, true);
        assert.equal(result.elmasPlayerPreviousName, 'JugadorElMas');

        assert.equal(
            db.prepare(`
                SELECT player_key FROM account_game_identities
                WHERE account_id=? AND game='elmas'
            `).get(accountId).player_key,
            'usuario2'
        );

        const reward = db.prepare(`
            SELECT player_key, account_id
            FROM activity_point_rewards
            WHERE entry_id='entry-account'
        `).get();

        assert.equal(reward.player_key, 'usuario2');
        assert.equal(reward.account_id, accountId);

        assert.equal(
            db.prepare("SELECT username FROM users WHERE account_id=?")
                .get(accountId).username,
            'usuario2'
        );
    } finally {
        db.close();
    }
});

test('una colisión de recompensas impide el renombrado y revierte todos los cambios', () => {
    const db = createFixture(150);

    try {
        const accountId = db.prepare(
            "SELECT account_id FROM users WHERE username='usuario1'"
        ).get().account_id;

        ensureAccountGameIdentitiesSchema(db);

        db.exec(`
            CREATE TABLE activity_point_rewards (
                event_key TEXT NOT NULL,
                player_key TEXT NOT NULL,
                entry_id TEXT NOT NULL UNIQUE,
                createdAt TEXT NOT NULL,
                account_id TEXT,
                PRIMARY KEY (event_key, player_key)
            );
        `);

        db.prepare(`
            INSERT INTO account_game_identities
            VALUES (?, 'elmas', ?, ?, ?)
        `).run(
            accountId,
            'JugadorElMas',
            '2026-11-29T10:00:00.000Z',
            'test'
        );

        const eventKey = 'activity:elmas:DUBLIN:event-collision';

        const insertReward = db.prepare(`
            INSERT INTO activity_point_rewards
            VALUES (?, ?, ?, ?, ?)
        `);

        insertReward.run(
            eventKey,
            'JugadorElMas',
            'entry-owned',
            '2026-11-29T10:00:00.000Z',
            accountId
        );

        insertReward.run(
            eventKey,
            'usuario2',
            'entry-independent',
            '2026-11-29T10:00:00.000Z',
            null
        );

        assert.throws(
            () => renameAccount(db, {
                username: 'usuario1',
                newName: 'usuario2',
                now: new Date('2026-11-29T12:00:00.000Z')
            }),
            /colisión|colision|recompensa/i
        );

        assert.equal(
            db.prepare("SELECT username FROM users WHERE account_id=?")
                .get(accountId).username,
            'usuario1'
        );

        assert.equal(
            db.prepare(`
                SELECT player_key FROM account_game_identities
                WHERE account_id=? AND game='elmas'
            `).get(accountId).player_key,
            'JugadorElMas'
        );

        assert.equal(
            db.prepare(`
                SELECT COUNT(*) AS n FROM activity_point_rewards
            `).get().n,
            2
        );
    } finally {
        db.close();
    }
});

test('una identidad de juego sin migración implementada impide el renombrado', () => {
    const db = createFixture(150);

    try {
        const accountId = db.prepare(
            "SELECT account_id FROM users WHERE username='usuario1'"
        ).get().account_id;

        ensureAccountGameIdentitiesSchema(db);

        db.prepare(`
            INSERT INTO account_game_identities
            VALUES (?, 'fifa', ?, ?, ?)
        `).run(
            accountId,
            'JugadorFifa',
            '2026-11-29T10:00:00.000Z',
            'test'
        );

        assert.throws(
            () => renameAccount(db, {
                username: 'usuario1',
                newName: 'usuario2',
                now: new Date('2026-11-29T12:00:00.000Z')
            }),
            /migración segura|migracion segura/i
        );

        assert.equal(
            db.prepare("SELECT username FROM users WHERE account_id=?")
                .get(accountId).username,
            'usuario1'
        );
    } finally {
        db.close();
    }
});
