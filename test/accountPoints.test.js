'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const {
    ensurePlayerPointsTable,
    awardPlayerPoints,
    getAccountPointsSummary
} = require('../lib/playerPoints');

const {
    ensureAccountPointsSchema,
    resolveAccountIdForGamePlayer,
    getAccountPointsTotal,
    getLegacyPlayerPointsTotal
} = require('../lib/accountPoints');

function fixture() {
    const db = new Database(':memory:');

    db.exec(`
        CREATE TABLE player_points (
            id TEXT PRIMARY KEY,
            player TEXT NOT NULL,
            points INTEGER NOT NULL,
            source TEXT,
            room TEXT,
            reason TEXT,
            createdAt TEXT
        );

        CREATE TABLE activity_point_rewards (
            event_key TEXT NOT NULL,
            player_key TEXT NOT NULL,
            entry_id TEXT NOT NULL UNIQUE,
            createdAt TEXT NOT NULL,
            PRIMARY KEY(event_key, player_key)
        );

        CREATE TABLE users (
            username TEXT PRIMARY KEY,
            account_id TEXT UNIQUE
        );

        CREATE TABLE account_game_identities (
            account_id TEXT NOT NULL,
            game TEXT NOT NULL,
            player_key TEXT NOT NULL
        );

        INSERT INTO player_points
        VALUES ('p1','ikea',13,'juego','DUBLIN','Participación','2026-11-29');

        INSERT INTO activity_point_rewards
        VALUES ('activity:elmas:DUBLIN:e1','ikea','p1','2026-11-29');

        INSERT INTO account_game_identities
        VALUES ('account-1','mus','tito');
    `);

    return db;
}

test('la migración conserva los registros históricos y añade account_id', () => {
    const db = fixture();

    try {
        ensureAccountPointsSchema(db);
        ensureAccountPointsSchema(db);

        assert.ok(db.pragma('table_info(player_points)')
            .some(c => c.name === 'account_id'));

        assert.ok(db.pragma('table_info(activity_point_rewards)')
            .some(c => c.name === 'account_id'));

        assert.equal(
            db.prepare('SELECT points FROM player_points WHERE id=?').get('p1').points,
            13
        );

        assert.equal(
            db.prepare('SELECT player_key FROM activity_point_rewards').get().player_key,
            'ikea'
        );

        assert.equal(
            db.prepare('SELECT account_id FROM player_points WHERE id=?').get('p1').account_id,
            null
        );
    } finally {
        db.close();
    }
});

test('la deduplicación por cuenta y evento impide cobrar dos veces', () => {
    const db = fixture();

    try {
        ensureAccountPointsSchema(db);

        db.prepare(`
            UPDATE activity_point_rewards SET account_id='account-1'
            WHERE entry_id='p1'
        `).run();

        assert.throws(() => {
            db.prepare(`
                INSERT INTO activity_point_rewards
                    (event_key, player_key, entry_id, createdAt, account_id)
                VALUES ('activity:elmas:DUBLIN:e1','otro','p2','2026-11-29','account-1')
            `).run();
        }, /UNIQUE constraint failed/);
    } finally {
        db.close();
    }
});

test('se resuelve la cuenta solo mediante una vinculación explícita', () => {
    const db = fixture();

    try {
        assert.equal(resolveAccountIdForGamePlayer(db, 'MUS', 'Tito'), 'account-1');
        assert.equal(resolveAccountIdForGamePlayer(db, 'elmas', 'tito'), null);
    } finally {
        db.close();
    }
});

test('el saldo de cuenta no incorpora puntos de jugadores independientes', () => {
    const db = fixture();

    try {
        ensureAccountPointsSchema(db);

        db.prepare(`
            INSERT INTO player_points
                (id, player, points, source, createdAt, account_id)
            VALUES ('p2','nuevo',7,'manual','2026-11-29','account-1')
        `).run();

        assert.equal(getAccountPointsTotal(db, 'account-1'), 7);
        assert.equal(getLegacyPlayerPointsTotal(db, 'ikea'), 13);
    } finally {
        db.close();
    }
});


test('los movimientos asociados a una cuenta mantienen un saldo separado', () => {
    const db = fixture();

    try {
        ensurePlayerPointsTable(db);

        awardPlayerPoints(db, {
            player: 'ikea',
            accountId: 'account-1',
            points: 20,
            source: 'manual',
            reason: 'Saldo de cuenta'
        });

        awardPlayerPoints(db, {
            player: 'ikea',
            points: 7,
            source: 'juego',
            reason: 'Jugador independiente'
        });

        const account = getAccountPointsSummary(db, 'account-1');

        assert.equal(account.totalPoints, 20);
        assert.equal(account.entriesCount, 1);
        assert.equal(account.history[0].reason, 'Saldo de cuenta');

        assert.equal(getAccountPointsTotal(db, 'account-1'), 20);
        assert.equal(getLegacyPlayerPointsTotal(db, 'ikea'), 20);
    } finally {
        db.close();
    }
});

test('un movimiento de cuenta devuelve el saldo de cuenta y no el saldo por nombre', () => {
    const db = fixture();

    try {
        ensurePlayerPointsTable(db);

        db.prepare(`
            INSERT INTO player_points
                (id, player, points, source, createdAt)
            VALUES ('legacy','ikea',30,'juego','2026-11-29')
        `).run();

        const result = awardPlayerPoints(db, {
            player: 'ikea',
            accountId: 'account-1',
            points: 10,
            source: 'tienda',
            reason: 'Ajuste de cuenta'
        });

        assert.equal(result.totalPoints, 10);
        assert.equal(getAccountPointsTotal(db, 'account-1'), 10);
        assert.equal(getLegacyPlayerPointsTotal(db, 'ikea'), 43);
        assert.equal(getPlayerTotalPointsForTest(db, 'ikea'), 53);
    } finally {
        db.close();
    }
});

function getPlayerTotalPointsForTest(db, player) {
    return Number(db.prepare(`
        SELECT COALESCE(SUM(points), 0) AS total
        FROM player_points
        WHERE LOWER(TRIM(player)) = LOWER(TRIM(?))
    `).get(player).total);
}
