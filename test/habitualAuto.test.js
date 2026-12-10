'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const HabitualAuto = require('../lib/habitualAuto');
const { HABITUAL_GOAL } = require('../lib/rankPerks');

const NOW = new Date('2026-12-10T12:00:00Z');

function dbWith(users) {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, account_id TEXT);
        CREATE TABLE player_points (account_id TEXT, source TEXT, createdAt TEXT);
    `);
    HabitualAuto.ensureSchema(db);
    const addUser = db.prepare('INSERT INTO users VALUES (?, ?)');
    const addPoint = db.prepare('INSERT INTO player_points VALUES (?, ?, ?)');
    for (const [name, days, games] of users) {
        addUser.run(name, 'acc-' + name);
        for (let i = 0; i < Math.max(days, games); i++) {
            const day = new Date(NOW.getTime() - (i % Math.max(days, 1)) * 86400000).toISOString();
            addPoint.run('acc-' + name, i < games ? 'juego' : 'diario', day);
        }
    }
    return db;
}

const isHabitual = (db, u) => Boolean(db.prepare('SELECT 1 FROM habitual_users WHERE username = ?').get(u));

test('Habitual se da solo al cumplir el objetivo, y no antes', () => {
    const db = dbWith([['ana', HABITUAL_GOAL.activeDays, HABITUAL_GOAL.games], ['pepe', 3, 5]]);
    assert.equal(HabitualAuto.maybeGrant(db, 'ana', { now: NOW }), true);
    assert.equal(isHabitual(db, 'ana'), true);
    assert.equal(HabitualAuto.maybeGrant(db, 'ana', { now: NOW }), false, 'no lo repite');
    assert.equal(HabitualAuto.maybeGrant(db, 'pepe', { now: NOW }), false);
    assert.equal(isHabitual(db, 'pepe'), false);
});

test('Si el admin lo quita, no vuelve solo; si lo da, se borra el veto', () => {
    const db = dbWith([['ana', HABITUAL_GOAL.activeDays, HABITUAL_GOAL.games]]);
    HabitualAuto.maybeGrant(db, 'ana', { now: NOW });
    assert.equal(HabitualAuto.setManual(db, 'ana', false, 'xarlie'), true);
    assert.equal(isHabitual(db, 'ana'), false);
    assert.equal(HabitualAuto.maybeGrant(db, 'ana', { now: NOW }), false);
    assert.equal(HabitualAuto.isRevokedManually(db, 'ana'), true);
    assert.deepEqual(HabitualAuto.revokedList(db), ['ana']);

    assert.equal(HabitualAuto.setManual(db, 'ana', true, 'xarlie'), true);
    assert.equal(isHabitual(db, 'ana'), true);
    assert.equal(HabitualAuto.isRevokedManually(db, 'ana'), false);
    assert.equal(HabitualAuto.setManual(db, 'nadie', true), false, 'solo cuentas registradas');
});

test('No se da a quien tiene un rango superior', () => {
    const db = dbWith([['vera', HABITUAL_GOAL.activeDays, HABITUAL_GOAL.games]]);
    assert.equal(HabitualAuto.maybeGrant(db, 'vera', { now: NOW, skip: u => u === 'vera' }), false);
    assert.equal(isHabitual(db, 'vera'), false);
});

test('Servidor: el admin conserva dar y quitar, y hay revisión periódica', () => {
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(server, /socket\.on\('setHabitualRank'[\s\S]{0,700}HabitualAuto\.setManual/);
    assert.match(server, /setInterval\(\(\) => \{\s*try \{ sweepAutoHabitual\(\)/);
    assert.match(server, /maybeAutoGrantHabitual\(username\)/);
});
