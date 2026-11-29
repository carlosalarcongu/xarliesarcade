'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

// Impide que este test abra accidentalmente arcade.db.
process.env.XARLIESARCade_TEST = '1';
process.env.XARLIESARCADE_TEST = '1';

const { awardActivity } = require('../lib/activityRewards');
const { ensureAccountPointsSchema } = require('../lib/accountPoints');
const { getAccountPointsTotal } = require('../lib/accountPoints');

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

        CREATE TABLE account_game_identities (
            account_id TEXT NOT NULL,
            game TEXT NOT NULL,
            player_key TEXT NOT NULL,
            linked_at TEXT NOT NULL,
            linked_by TEXT,
            PRIMARY KEY(account_id, game)
        );

        INSERT INTO account_game_identities
        VALUES ('account-tito', 'mus', 'tito', '2026-11-29', 'admin');
    `);

    ensureAccountPointsSchema(db);
    return db;
}

test('las recompensas de Mus se asocian a la cuenta vinculada', () => {
    const db = fixture();
    const emitted = [];

    try {
        const results = awardActivity({
            emit: (event, payload) => emitted.push({ event, payload })
        }, {
            game: 'mus',
            roomId: 'HerasPro',
            activityId: 'match:100',
            rewards: [
                { player: 'tito', points: 10, reason: 'Victoria' },
                { player: 'acebo', points: 5, reason: 'Participación' }
            ]
        }, db);

        assert.equal(results.length, 2);

        const tito = db.prepare(`
            SELECT player, points, account_id
            FROM player_points WHERE player='tito'
        `).get();

        assert.equal(tito.points, 10);
        assert.equal(tito.account_id, 'account-tito');

        const acebo = db.prepare(`
            SELECT player, points, account_id
            FROM player_points WHERE player='acebo'
        `).get();

        assert.equal(acebo.points, 5);
        assert.equal(acebo.account_id, null);

        assert.equal(getAccountPointsTotal(db, 'account-tito'), 10);
        assert.equal(emitted.length, 2);
    } finally {
        db.close();
    }
});

test('la misma actividad no vuelve a premiar una cuenta después de renombrar su jugador', () => {
    const db = fixture();

    try {
        const io = { emit() {} };

        const first = awardActivity(io, {
            game: 'mus',
            roomId: 'HerasPro',
            activityId: 'match:200',
            rewards: [
                { player: 'tito', points: 10, reason: 'Victoria' }
            ]
        }, db);

        assert.equal(first.length, 1);

        db.prepare(`
            UPDATE account_game_identities
            SET player_key='tito_nuevo'
            WHERE account_id='account-tito' AND game='mus'
        `).run();

        const second = awardActivity(io, {
            game: 'mus',
            roomId: 'HerasPro',
            activityId: 'match:200',
            rewards: [
                { player: 'tito_nuevo', points: 10, reason: 'Victoria' }
            ]
        }, db);

        assert.equal(second.length, 0);
        assert.equal(getAccountPointsTotal(db, 'account-tito'), 10);

        assert.equal(
            db.prepare('SELECT COUNT(*) AS n FROM player_points').get().n,
            1
        );
    } finally {
        db.close();
    }
});

test('los jugadores no vinculados siguen recibiendo puntos independientes', () => {
    const db = fixture();

    try {
        const results = awardActivity({ emit() {} }, {
            game: 'elmas',
            roomId: 'DUBLIN',
            activityId: 'activity-300',
            rewards: [
                { player: 'ikea', points: 13, reason: 'Victoria' }
            ]
        }, db);

        assert.equal(results.length, 1);

        const movement = db.prepare(`
            SELECT account_id FROM player_points WHERE player='ikea'
        `).get();

        assert.equal(movement.account_id, null);
        assert.equal(getAccountPointsTotal(db, 'account-tito'), 0);
    } finally {
        db.close();
    }
});
