'use strict';

// Ventajas por rango (lib/rankPerks.js) y su uso en Wordle, la visita, la
// tienda y los amigos. SQLite en memoria.

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

process.env.XARLIESARCADE_TEST = '1';

const {
    RANK_PERKS, rankForUsername, rankForAccount, addRankBonus, freeHintsLeft, consumeFreeHint,
    discountedPrice, habitualProgress, HABITUAL_GOAL
} = require('../lib/rankPerks');
const { createWordle, getTodayGameId } = require('../games/wordle');
const { grantVisitReward } = require('../lib/visitReward');
const { unlockUserAvatarItem } = require('../lib/userAvatars');
const { createFriends } = require('../lib/friends');
const { ensurePlayerPointsTable } = require('../lib/playerPoints');
const { ensureAccountPointsSchema } = require('../lib/accountPoints');

const TODAY = new Date('2026-12-12T12:00:00Z');
const TODAY_ID = getTodayGameId(TODAY);

function setupDb() {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, account_id TEXT);
        INSERT INTO users VALUES
            ('reg', 'h', 'acc-reg'), ('hab', 'h', 'acc-hab'), ('wl', 'h', 'acc-wl'), ('xarlie', 'h', 'acc-x');
        CREATE TABLE mus_whitelist (username TEXT PRIMARY KEY);
        INSERT INTO mus_whitelist VALUES ('wl');
        CREATE TABLE habitual_users (username TEXT PRIMARY KEY, granted_at TEXT);
        INSERT INTO habitual_users VALUES ('hab', NULL);
    `);
    ensurePlayerPointsTable(db);
    ensureAccountPointsSchema(db);
    return db;
}

const balance = (db, accountId) =>
    db.prepare('SELECT COALESCE(SUM(points),0) AS t FROM player_points WHERE account_id = ?').get(accountId).t;

function seed(db, accountId, player, points) {
    db.prepare(`INSERT INTO player_points (id, player, points, source, room, reason, createdAt, account_id)
        VALUES (?, ?, ?, 'manual', '', 'saldo', ?, ?)`)
        .run('seed_' + Math.random(), player, points, new Date().toISOString(), accountId);
}

test('el rango sale de la BD: Admin, Whitelist, Habitual, Registrado e Invitado', () => {
    const db = setupDb();
    assert.equal(rankForUsername(db, 'xarlie'), 'ADMIN');
    assert.equal(rankForUsername(db, 'wl'), 'WHITELIST');
    assert.equal(rankForUsername(db, 'hab'), 'HABITUAL');
    assert.equal(rankForUsername(db, 'reg'), 'REGISTERED');
    assert.equal(rankForUsername(db, 'nadie'), 'ANONYMOUS');
    assert.equal(rankForAccount(db, 'acc-hab'), 'HABITUAL');
    assert.equal(RANK_PERKS.HABITUAL.earnMultiplier, 1.25);
    assert.equal(RANK_PERKS.WHITELIST.earnMultiplier, 1.5);
});

test('bonus de rango: ×1.25 Habitual, ×1.5 Whitelist, nada para Registrado', () => {
    const db = setupDb();
    assert.equal(addRankBonus(db, { accountId: 'acc-reg', player: 'reg', basePoints: 20, room: 'x' }), null);
    assert.equal(addRankBonus(db, { accountId: 'acc-hab', player: 'hab', basePoints: 20, room: 'x' }).points, 5);
    const wl = addRankBonus(db, { accountId: 'acc-wl', player: 'wl', basePoints: 20, room: 'x' });
    assert.equal(wl.points, 10);
    assert.match(wl.reason, /Bonus de rango Whitelist/);
    assert.equal(balance(db, 'acc-wl'), 10);
    assert.equal(addRankBonus(db, { accountId: null, player: 'invitado', basePoints: 20 }), null);
});

test('pistas gratis por día y juego: Habitual 1, Whitelist 2, Registrado 0', () => {
    const db = setupDb();
    assert.equal(freeHintsLeft(db, 'acc-reg', 'wordle', '2026-12-12'), 0);
    assert.equal(consumeFreeHint(db, 'acc-hab', 'wordle', '2026-12-12'), true);
    assert.equal(consumeFreeHint(db, 'acc-hab', 'wordle', '2026-12-12'), false);
    assert.equal(freeHintsLeft(db, 'acc-hab', 'contexto', '2026-12-12'), 1, 'cada juego tiene su cupo');
    assert.equal(freeHintsLeft(db, 'acc-hab', 'wordle', '2026-12-13'), 1, 'se renueva cada día');
    assert.equal(freeHintsLeft(db, 'acc-wl', 'wordle', '2026-12-12'), 2);
});

test('descuento de tienda: −10 % Habitual, −20 % Whitelist, mínimo 1', () => {
    assert.equal(discountedPrice('REGISTERED', 100), 100);
    assert.equal(discountedPrice('HABITUAL', 100), 90);
    assert.equal(discountedPrice('WHITELIST', 100), 80);
    assert.equal(discountedPrice('WHITELIST', 1), 1);
    assert.equal(discountedPrice('WHITELIST', 0), 0);
});

test('Wordle: Whitelist cobra el bonus de rango y usa pistas gratis sin gastar saldo', async () => {
    const db = setupDb();
    const notifications = [];
    const wordle = createWordle({
        db,
        now: () => TODAY,
        wordSource: { getAnswer: async () => 'playa', isValidWord: async () => true },
        ranking: { load: () => ({}), save() {}, add() {} },
        notificationCenter: { publishGeneral: n => notifications.push(n) }
    });
    const socket = { id: 's1', data: { authenticatedUsername: 'wl' }, handlers: new Map(),
        on(e, h) { this.handlers.set(e, h); }, emit() {} };
    wordle.handleSocket({ emit() {} }, socket);
    const act = p => new Promise(r => socket.handlers.get('wordle_action')(p, r));

    const state = await act({ type: 'getState' });
    assert.equal(state.freeHints, 2);
    const h1 = await act({ type: 'hint', gameId: TODAY_ID, requestId: 'req-free-0001' });
    assert.equal(h1.success, true);
    assert.equal(h1.free, true);
    assert.equal(balance(db, 'acc-wl'), 0, 'la pista gratis no cobra');
    await act({ type: 'hint', gameId: TODAY_ID, requestId: 'req-free-0002' });
    const h3 = await act({ type: 'hint', gameId: TODAY_ID, requestId: 'req-free-0003' });
    assert.equal(h3.success, false, 'sin saldo y sin pistas gratis');

    const win = await act({ type: 'guess', word: 'playa', gameId: TODAY_ID });
    // 20 + 20 (primero) = 40, ×1.5 → +20 de rango.
    assert.equal(win.reward.rankBonus, 20);
    assert.equal(win.reward.total, 60);
    assert.equal(balance(db, 'acc-wl'), 60);
    assert.ok(notifications.some(n => n.summary === '+20 & rango'));
});

test('visita: +5 Registrado, +8 Habitual, +10 Whitelist', () => {
    const db = setupDb();
    assert.equal(grantVisitReward(db, 'reg').entry.points, 5);
    assert.equal(grantVisitReward(db, 'hab').entry.points, 8);
    assert.equal(grantVisitReward(db, 'wl').entry.points, 10);
});

test('tienda: descuento aplicado y carta Diamante VIP solo para Whitelist', () => {
    const db = setupDb();
    seed(db, 'acc-hab', 'hab', 500);
    seed(db, 'acc-wl', 'wl', 500);
    const res = unlockUserAvatarItem(db, 'hab', 'cardStyle', 'neon', 'acc-hab');
    assert.equal(res.cost, 54, '60 − 10 %');
    assert.throws(() => unlockUserAvatarItem(db, 'hab', 'cardStyle', 'diamante', 'acc-hab'), /exclusivo/);
    assert.equal(unlockUserAvatarItem(db, 'wl', 'cardStyle', 'diamante', 'acc-wl').cost, 96, '120 − 20 %');
});

test('amigos: el límite depende del rango del que pide', async () => {
    const db = setupDb();
    const extra = Array.from({ length: 51 }, (_, i) => `u${i}`);
    for (const u of extra) db.prepare('INSERT INTO users VALUES (?, ?, ?)').run(u, 'h', 'acc-' + u);
    const friends = createFriends({ db, io: { sockets: { sockets: new Map() }, emit() {} } });
    const now = new Date().toISOString();
    for (const u of extra.slice(0, 50)) {
        const [a, b] = ['acc-reg', 'acc-' + u].sort();
        db.prepare('INSERT INTO friendships VALUES (?, ?, ?)').run(a, b, now);
    }
    const full = friends.request('acc-reg', 'u50');
    assert.equal(full.success, false);
    assert.match(full.error, /límite de 50/);
    for (const u of extra.slice(0, 50)) {
        const [a, b] = ['acc-hab', 'acc-' + u].sort();
        db.prepare('INSERT INTO friendships VALUES (?, ?, ?)').run(a, b, now);
    }
    assert.equal(friends.request('acc-hab', 'u50').success, true, 'Habitual llega a 100');
});

test('progreso hacia Habitual: días activos y partidas con premio', () => {
    const db = setupDb();
    const insert = db.prepare(`INSERT INTO player_points (id, player, points, source, room, reason, createdAt, account_id)
        VALUES (?, 'reg', 5, ?, '', '', ?, 'acc-reg')`);
    const now = new Date('2026-12-12T12:00:00Z');
    for (let d = 0; d < 3; d++) insert.run('p' + d, 'juego', new Date(now.getTime() - d * 86400000).toISOString());
    const p = habitualProgress(db, 'acc-reg', now);
    assert.equal(p.activeDays, 3);
    assert.equal(p.games, 3);
    assert.equal(p.ready, false);
    assert.equal(p.goal, HABITUAL_GOAL);
});
