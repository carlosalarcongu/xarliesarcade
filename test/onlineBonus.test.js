'use strict';

// Admin: +10 pts a cada cuenta verificada conectada, una vez por cuenta y
// una vez por solicitud. SQLite en memoria: nunca toca arcade.db.

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { grantOnlineBonus } = require('../lib/onlineBonus');

function setup(socketUsers) {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, account_id TEXT);
        INSERT INTO users VALUES ('ana', 'h', 'acc-ana'), ('bea', 'h', 'acc-bea');
    `);
    const sockets = new Map(socketUsers.map((user, i) => [
        's' + i, { data: user ? { authenticatedUsername: user } : {} }
    ]));
    const events = [];
    const io = { sockets: { sockets }, emit: (event, payload) => events.push({ event, payload }) };
    return { db, io, events };
}

const total = (db, accountId) =>
    db.prepare('SELECT COALESCE(SUM(points),0) AS t FROM player_points WHERE account_id = ?').get(accountId).t;

test('da 10 puntos a cada cuenta conectada, una vez aunque tenga varias pestañas', () => {
    const { db, io, events } = setup(['ana', 'ana', 'bea', null]);
    const notes = [];
    const res = grantOnlineBonus(db, io, {
        requestId: 'bonus-0001', actor: 'xarlie', center: { publishGeneral: n => notes.push(n) }
    });
    assert.equal(res.success, true);
    assert.equal(res.count, 2);
    assert.deepEqual(res.recipients.sort(), ['ana', 'bea']);
    assert.equal(total(db, 'acc-ana'), 10);
    assert.equal(total(db, 'acc-bea'), 10);
    assert.equal(events.filter(e => e.event === 'points:updated').length, 2);
    assert.equal(notes.length, 2);
});

test('repetir la misma solicitud no vuelve a pagar; una nueva sí', () => {
    const { db, io } = setup(['ana']);
    grantOnlineBonus(db, io, { requestId: 'bonus-0001' });
    const again = grantOnlineBonus(db, io, { requestId: 'bonus-0001' });
    assert.equal(again.duplicate, true);
    assert.equal(total(db, 'acc-ana'), 10);
    grantOnlineBonus(db, io, { requestId: 'bonus-0002' });
    assert.equal(total(db, 'acc-ana'), 20);
});

test('rechaza solicitudes sin identificador válido', () => {
    const { db, io } = setup(['ana']);
    assert.equal(grantOnlineBonus(db, io, { requestId: 'x' }).success, false);
});
