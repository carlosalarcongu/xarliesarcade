'use strict';

// +5 pts por abrir el Arcade, como máximo una vez por hora (ventana móvil).
// SQLite en memoria: nunca toca arcade.db.

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { grantVisitReward, VISIT_POINTS } = require('../lib/visitReward');

function setupDb() {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, account_id TEXT);
        INSERT INTO users VALUES ('ana', 'h', 'acc-ana'), ('bea', 'h', NULL);
    `);
    return db;
}

const total = (db, accountId) =>
    db.prepare('SELECT COALESCE(SUM(points),0) AS t FROM player_points WHERE account_id = ?').get(accountId).t;

test('da 5 puntos por visita y como máximo una vez por hora', () => {
    const db = setupDb();
    let now = new Date('2026-12-09T10:00:00Z');
    const clock = () => now;
    const events = [];
    const notes = [];
    const io = { emit: (event, payload) => events.push({ event, payload }) };
    const center = { publishGeneral: item => notes.push(item) };

    const first = grantVisitReward(db, 'Ana ', { now: clock, io, center });
    assert.equal(VISIT_POINTS, 5);
    assert.equal(first.entry.points, 5);
    assert.equal(first.totalPoints, 5);
    assert.equal(total(db, 'acc-ana'), 5);
    assert.equal(events[0].event, 'points:updated');
    assert.equal(notes.length, 1);
    assert.ok(notes[0].summary.split(/\s+/).length <= 3);

    now = new Date('2026-12-09T10:59:59Z');
    assert.equal(grantVisitReward(db, 'ana', { now: clock }), null, 'antes de una hora no suma');
    assert.equal(total(db, 'acc-ana'), 5);

    now = new Date('2026-12-09T11:00:00Z');
    assert.equal(grantVisitReward(db, 'ana', { now: clock }).totalPoints, 10);
    assert.equal(total(db, 'acc-ana'), 10);
});

test('cuentas sin account_id usan el nombre; sin usuario no hay recompensa', () => {
    const db = setupDb();
    const result = grantVisitReward(db, 'bea', { now: () => new Date('2026-12-09T10:00:00Z') });
    assert.equal(result.accountId, null);
    assert.equal(result.totalPoints, 5);
    assert.equal(grantVisitReward(db, '', {}), null);
    assert.equal(grantVisitReward(db, null, {}), null);
});
