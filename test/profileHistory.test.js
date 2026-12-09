'use strict';

// Perfil: últimas 3 ganancias de puntos, últimos 3 gastos y pasaporte resumido.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { ensureRoomAccessTable, getPlayerRoomProfile } = require('../lib/playerRoomStats');

function setupDb() {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, account_id TEXT, created_at TEXT);
        INSERT INTO users VALUES ('ana', 'h', 'acc-ana', '2026-01-01T00:00:00Z');
        CREATE TABLE player_points (id TEXT PRIMARY KEY, player TEXT NOT NULL, points INTEGER NOT NULL,
            source TEXT, room TEXT, reason TEXT, createdAt TEXT, account_id TEXT);
        CREATE TABLE user_avatar_unlocks (username TEXT, item_key TEXT, cost INTEGER, unlockedAt TEXT, account_id TEXT);
    `);
    ensureRoomAccessTable(db);
    const add = db.prepare('INSERT INTO player_points VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (let i = 1; i <= 5; i++) {
        add.run('g' + i, 'ana', i * 5, 'juego', 'sudoku', 'Ganancia ' + i, `2026-12-0${i}T10:00:00Z`, 'acc-ana');
    }
    add.run('s1', 'ana', -50, 'tienda', '', 'Compra', '2026-12-08T10:00:00Z', 'acc-ana');
    const unlock = db.prepare('INSERT INTO user_avatar_unlocks VALUES (?, ?, ?, ?, ?)');
    for (let i = 1; i <= 5; i++) unlock.run('ana', 'item' + i, 10, `2026-12-0${i}T11:00:00Z`, 'acc-ana');
    return db;
}

test('el perfil trae las 3 últimas ganancias (solo positivas) y los 3 últimos gastos', () => {
    const profile = getPlayerRoomProfile(setupDb(), { username: 'ana', room: 'hub' });
    assert.deepEqual(profile.recentEarnings.map(e => e.reason), ['Ganancia 5', 'Ganancia 4', 'Ganancia 3']);
    assert.deepEqual(profile.recentEarnings.map(e => e.points), [25, 20, 15]);
    assert.equal(profile.recentPurchases.length, 3);
    assert.equal(profile.recentPurchases[0].itemKey, 'item5');
});

test('el pasaporte del perfil va resumido y el historial se pinta escapado', () => {
    const main = fs.readFileSync(path.join(__dirname, '../public/js/main.js'), 'utf8');
    assert.match(main, /passport-book is-summary/);
    assert.doesNotMatch(main, /<div class="passport-cover">/);
    assert.match(main, /Últimas 3 ganancias/);
    assert.match(main, /Últimos 3 gastos/);
    assert.doesNotMatch(main, /Últimas 10 compras/);
    assert.match(main, /escapeHtml\(label\)/);
});
