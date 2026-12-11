'use strict';

// Juegos visibles en el hub (lib/gameVisibility.js) y puntos en todas las
// salas con jugadores identificables. SQLite en memoria: nunca arcade.db.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const { createGameVisibility, DEFAULT_DISABLED, DEFAULT_BETA, GAMES, VISIBILITY_EVENT } = require('../lib/gameVisibility');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

class FakeSocket {
    constructor(admin) {
        this.admin = admin;
        this.data = { authenticatedUsername: admin ? 'xarlie' : 'ana' };
        this.handlers = new Map();
        this.sent = [];
    }
    on(event, handler) { this.handlers.set(event, handler); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    call(event, ...args) {
        return new Promise(resolve => this.handlers.get(event)(...args, resolve));
    }
}

function setup() {
    const db = new Database(':memory:');
    const io = { events: [], emit(event, payload) { this.events.push({ event, payload }); } };
    const visibility = createGameVisibility({ db, io, isAdmin: socket => socket.admin === true });
    return { db, io, visibility };
}

test('por defecto solo se ocultan los juegos que el hub ya escondía', () => {
    const { visibility } = setup();
    assert.deepEqual(visibility.disabledGames(), [...DEFAULT_DISABLED]);
    assert.equal(visibility.isEnabled('contexto'), true);
    assert.equal(visibility.isEnabled('trivial'), false);
});

test('al conectar, cada cliente recibe la lista de juegos ocultos', () => {
    const { visibility } = setup();
    const socket = new FakeSocket(false);
    visibility.attachSocket(socket);
    assert.deepEqual(socket.sent[0], { event: VISIBILITY_EVENT, payload: { disabled: [...DEFAULT_DISABLED], beta: [...DEFAULT_BETA] } });
});

test('un admin verificado desactiva y reactiva un juego, y se avisa a todos', async () => {
    const { visibility, io } = setup();
    const admin = new FakeSocket(true);
    visibility.attachSocket(admin);

    const off = await admin.call('admin:setGameVisibility', { game: 'tabu', enabled: false });
    assert.equal(off.success, true);
    assert.ok(off.disabled.includes('tabu'));
    assert.equal(visibility.isEnabled('tabu'), false);
    assert.deepEqual(io.events.at(-1).payload.disabled, off.disabled);

    const on = await admin.call('admin:setGameVisibility', { game: 'trivial', enabled: true });
    assert.equal(on.disabled.includes('trivial'), false);

    const list = await admin.call('admin:getGameVisibility');
    assert.equal(list.games.length, GAMES.length);
});

test('sin ser admin no se puede consultar ni cambiar, y los datos raros se rechazan', async () => {
    const { visibility, io } = setup();
    const user = new FakeSocket(false);
    visibility.attachSocket(user);
    assert.equal((await user.call('admin:setGameVisibility', { game: 'tabu', enabled: false })).success, false);
    assert.equal((await user.call('admin:getGameVisibility')).success, false);
    assert.equal(visibility.isEnabled('tabu'), true);
    assert.equal(io.events.length, 0);

    const admin = new FakeSocket(true);
    visibility.attachSocket(admin);
    assert.equal((await admin.call('admin:setGameVisibility', { game: 'noexiste', enabled: false })).success, false);
    assert.equal((await admin.call('admin:setGameVisibility', { game: 'tabu', enabled: 'no' })).success, false);
});

test('el servidor bloquea entrar en juegos ocultos y el hub los esconde', () => {
    const server = read('server.js');
    assert.match(server, /gameVisibility\.attachSocket\(socket\)/);
    assert.match(server, /!gameVisibility\.canEnter\(data\.room, socket\)/);

    const hub = read('views/partials/hub.ejs');
    for (const { key } of GAMES) {
        assert.match(hub, new RegExp(`data-game="${key}"`), `tarjeta del hub para ${key}`);
    }
    assert.match(read('public/js/main.js'), /socket\.on\('games:visibility'/);
    assert.match(read('public/css/style.css'), /\.game-off \{ display: none !important; \}/);
    assert.match(read('views/partials/admin.ejs'), /id="adminGameVisibilityList"/);
});

test('todas las salas con jugadores identificables dan puntos con activityRewards', () => {
    for (const game of ['impostor', 'pinturilloImp', 'cifrasyletras', 'orden', 'tabu', 'elmas', 'anecdotas', 'torres']) {
        const source = read(`games/${game}.js`);
        assert.match(source, /beginActivitySession\(/, `${game} abre la sesión de puntos`);
        assert.match(source, /awardActivity\(/, `${game} reparte puntos`);
    }
});

test('Guerra 7 tiene su «Cómo jugar» en la pantalla de crear sala y Sudoku ya no lleva título', () => {
    assert.match(read('public/js/main.js'), /guerra7: `⚔️ GUERRA 7/);
    assert.doesNotMatch(read('views/games/sudoku.ejs'), /Sudoku del día/);
});

test('modo beta: solo Whitelist y Admin ven y entran; el resto no', async () => {
    const { visibility } = setup();
    const admin = new FakeSocket(true);
    visibility.attachSocket(admin);
    const on = await admin.call('admin:setGameBeta', { game: 'tabu', beta: true });
    assert.equal(on.success, true);
    assert.deepEqual(on.beta, ['tabu', ...DEFAULT_BETA]);
    assert.equal(visibility.isBeta('tabu'), true);
    const normal = new FakeSocket(false);
    assert.equal(visibility.canEnter('tabu', normal), false);
    assert.equal(visibility.canEnter('impostor', normal), true);
    assert.equal(visibility.canEnter('tabu', admin), true);
    // Un no admin no puede cambiar el modo beta.
    visibility.attachSocket(normal);
    assert.equal((await normal.call('admin:setGameBeta', { game: 'tabu', beta: false })).success, false);
    const off = await admin.call('admin:setGameBeta', { game: 'tabu', beta: false });
    assert.deepEqual(off.beta, [...DEFAULT_BETA]);
});

test('PERFILIA empieza en beta y lo conserva al desactivarlo y reactivarlo', async () => {
    const { visibility } = setup();
    assert.deepEqual([...DEFAULT_BETA], ['perfilia', 'unanimix', 'axf', 'subastax']);
    assert.equal(visibility.isBeta('perfilia'), true);
    const normal = new FakeSocket(false);
    assert.equal(visibility.canEnter('perfilia', normal), false);
    assert.equal(visibility.canEnter('perfilia', new FakeSocket(true)), true);

    visibility.setEnabled('perfilia', false, 'xarlie');
    assert.equal(visibility.isEnabled('perfilia'), false);
    visibility.setEnabled('perfilia', true, 'xarlie');
    assert.equal(visibility.isBeta('perfilia'), true, 'reactivarlo no lo abre a todos');

    visibility.setBeta('perfilia', false, 'xarlie');
    assert.equal(visibility.isBeta('perfilia'), false);
    assert.equal(visibility.canEnter('perfilia', normal), true);
});

test('UNANIMIX empieza en beta: solo Whitelist y Admin pueden entrar', () => {
    const { visibility } = setup();
    assert.equal(visibility.isBeta('unanimix'), true);
    assert.equal(visibility.canEnter('unanimix', new FakeSocket(false)), false);
    assert.equal(visibility.canEnter('unanimix', new FakeSocket(true)), true);
    visibility.setBeta('unanimix', false, 'xarlie');
    assert.equal(visibility.canEnter('unanimix', new FakeSocket(false)), true);
});
