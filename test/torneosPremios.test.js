'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { markSocketAuthenticated } = require('../lib/socketAuthorization');
const { createLocalWordSource } = require('../lib/wordle/wordSource');
const { ensurePlayerPointsTable } = require('../lib/playerPoints');
const torneos = require('../games/torneos');

class FakeSocket {
    constructor(username) {
        this.data = {};
        this.handlers = new Map();
        this.sent = [];
        if (username) markSocketAuthenticated(this, username, true);
    }
    on(name, handler) { this.handlers.set(name, handler); }
    emit(name, payload) { this.sent.push({ name, payload }); }
    call(name, payload) {
        return new Promise(resolve => {
            const result = this.handlers.get(name)(payload, resolve);
            if (result && typeof result.then === 'function') result.then(() => {});
        });
    }
    latest(name) { return this.sent.filter(e => e.name === name).at(-1)?.payload; }
}

function setup({ users = ['ana', 'bea', 'carla', 'dani', 'eva'], habitual = [], whitelist = [] } = {}) {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, account_id TEXT);
        CREATE TABLE habitual_users (username TEXT PRIMARY KEY);
        CREATE TABLE mus_whitelist (username TEXT PRIMARY KEY);
    `);
    for (const name of users) db.prepare('INSERT INTO users VALUES (?, ?)').run(name, 'acc-' + name);
    for (const name of habitual) db.prepare('INSERT INTO habitual_users VALUES (?)').run(name);
    for (const name of whitelist) db.prepare('INSERT INTO mus_whitelist VALUES (?)').run(name);
    ensurePlayerPointsTable(db);
    let clock = Date.parse('2026-12-09T10:00:00Z');
    const notices = [];
    const io = { events: [], emit(name, payload) { this.events.push({ name, payload }); } };
    const game = torneos.createTorneos({
        db,
        now: () => clock,
        wordSource: createLocalWordSource({ answers: ['gatos'], valid: ['gatos', 'perro', 'casas'] }),
        contextoDistance: async (_id, word) => (word === 'mar' ? { lemma: 'mar', distance: 0 } : { lemma: word, distance: 50 }),
        contextoMaxId: () => 1200,
        notificationCenter: { publishGeneral: n => { notices.push(n); return n; } }
    });
    const connect = name => {
        const socket = new FakeSocket(name);
        game.handleSocket(io, socket);
        return socket;
    };
    return { db, game, io, notices, connect, advance: ms => { clock += ms; }, balance: name =>
        Number(db.prepare('SELECT COALESCE(SUM(points), 0) AS n FROM player_points WHERE player = ?').get(name).n) };
}

function basePayload(extra = {}) {
    return {
        name: 'Copa', description: '', icon: '🏆', layout: 'SINGLE', format: 'BRACKET',
        participants: 'ana, bea, carla, dani', thirdPlace: false, numGroups: '2', advanceMethod: 'ORDER',
        playersPerGroup: '4', ptsWin: '3', ptsDraw: '1', ptsLoss: '0', isPublicView: true, viewWhitelist: '',
        isPublicEdit: false, editWhitelist: '', ...extra
    };
}

async function tournamentsOf(socket) {
    socket.handlers.get('torneos_requestData')();
    return socket.latest('torneos_data');
}

test('el cupo diario de torneos depende del rango (1, 2, 3; admin sin límite)', async () => {
    const env = setup({ users: ['reg', 'hab', 'wl', 'ana', 'bea', 'carla'], habitual: ['hab'], whitelist: ['wl'] });
    const payload = basePayload({ participants: 'ana, bea, carla' });
    for (const [name, limit] of [['reg', 1], ['hab', 2], ['wl', 3]]) {
        const socket = env.connect(name);
        const quota = await socket.call('torneos_checkPremium', null);
        assert.equal(quota.limit, limit);
        for (let i = 0; i < limit; i++) assert.equal((await socket.call('torneos_create', payload)).success, true);
        const extra = await socket.call('torneos_create', payload);
        assert.equal(extra.success, false);
        assert.match(extra.error, /al día/);
    }
    // Borrar no devuelve el cupo.
    const reg = env.connect('reg');
    const mine = (await tournamentsOf(reg)).find(t => t.creator === 'reg');
    reg.handlers.get('torneos_delete')({ id: mine.id });
    assert.equal((await reg.call('torneos_create', payload)).success, false);
    // Al día siguiente vuelve a poder.
    env.advance(24 * 3600 * 1000);
    assert.equal((await reg.call('torneos_create', payload)).success, true);

    const admin = env.connect('xarlie');
    for (let i = 0; i < 5; i++) assert.equal((await admin.call('torneos_create', payload)).success, true);
    const guest = env.connect(null);
    assert.equal((await guest.call('torneos_create', payload)).success, false);
});

test('validaciones de premio y contrarreloj', async () => {
    const env = setup();
    const ana = env.connect('ana');
    let r = await ana.call('torneos_create', basePayload({ mode: 'TIMED', games: [{ game: 'mus', count: 1 }] }));
    assert.match(r.error, /Sudoku, Wordle o Contexto/);
    r = await ana.call('torneos_create', basePayload({ mode: 'TIMED', games: [{ game: 'sudoku', count: 1 }], participants: 'ana, bea, fantasma' }));
    assert.match(r.error, /usuarios registrados/);
    r = await ana.call('torneos_create', basePayload({ prizeTotal: 101, prizeSplit: 'TOP1' }));
    assert.match(r.error, /0 a 100/);
    r = await ana.call('torneos_create', basePayload({ prizeTotal: 50, prizeSplit: 'TOP1', participants: 'ana, bea, carla' }));
    assert.match(r.error, /organizador no puede participar/);
    r = await ana.call('torneos_create', basePayload({ prizeTotal: 50, prizeSplit: 'TOP3', participants: 'bea, carla, dani' }));
    assert.match(r.error, /más participantes que puestos/);
    assert.deepEqual(torneos.prizeAmounts(100, 'TOP3'), [50, 30, 20]);
    assert.deepEqual(torneos.prizeAmounts(25, 'TOP2'), [15, 10]);
});

test('contrarreloj en eliminatorias: mismo reto para ambos, gana el más rápido y se paga el premio una vez', async () => {
    const env = setup();
    const ana = env.connect('ana');
    const created = await ana.call('torneos_create', basePayload({
        mode: 'TIMED', games: [{ game: 'wordle', count: 1 }, { game: 'contexto', count: 1 }],
        prizeTotal: 100, prizeSplit: 'TOP2', isPublicEdit: true
    }));
    assert.equal(created.success, true, created.error);
    const [t] = await tournamentsOf(ana);
    assert.equal(t.mode, 'TIMED');
    assert.equal(t.isPublicEdit, 1);

    const sockets = Object.fromEntries(['ana', 'bea', 'carla', 'dani'].map(n => [n, n === 'ana' ? ana : env.connect(n)]));
    const bracket = JSON.parse(t.bracketData);
    const [m1, m2] = bracket.rounds[0].matches;

    const play = async (name, { slow = 0, failWordle = false } = {}) => {
        const s = sockets[name];
        const list = await s.call('torneos_challengeList', { id: t.id });
        assert.equal(list.success, true, list.error);
        assert.equal(list.legs.length, 2);
        const w = await s.call('torneos_challengeOpen', { id: t.id, leg: 0 });
        assert.equal(w.view.answer, undefined, 'la solución no sale antes de acabar');
        env.advance(slow);
        if (failWordle) {
            for (let i = 0; i < 6; i++) await s.call('torneos_challengeAction', { id: t.id, leg: 0, word: 'perro' });
        } else {
            const done = await s.call('torneos_challengeAction', { id: t.id, leg: 0, word: 'gatos' });
            assert.equal(done.view.status, 'solved');
        }
        await s.call('torneos_challengeOpen', { id: t.id, leg: 1 });
        env.advance(slow);
        const c = await s.call('torneos_challengeAction', { id: t.id, leg: 1, word: 'mar' });
        assert.equal(c.view.status, 'solved');
    };

    await play(m1.p1, { slow: 1000 });
    await play(m1.p2, { slow: 5000 });
    await play(m2.p1, { failWordle: true });
    await play(m2.p2, { slow: 9000 });

    let [now] = await tournamentsOf(ana);
    let b = JSON.parse(now.bracketData);
    assert.equal(b.rounds[0].matches[0].winner, m1.p1);
    assert.equal(b.rounds[0].matches[1].winner, m2.p2);

    // La final usa retos nuevos (otra ronda) y se decide sola.
    await play(m1.p1, { slow: 20000 });
    await play(m2.p2, { slow: 1000 });
    [now] = await tournamentsOf(ana);
    b = JSON.parse(now.bracketData);
    assert.equal(b.champion, m2.p2);

    // Un participante no puede anotar a mano en contrarreloj.
    const outsider = sockets.bea === ana ? sockets.carla : sockets.bea;
    const manual = await outsider.call('torneos_addResult', { tournamentId: t.id, matchId: b.rounds[1].matches[0].id, winner: m1.p1 });
    assert.equal(manual.success, false);

    const finish = await ana.call('torneos_finish', { id: t.id });
    assert.equal(finish.success, true, finish.error);
    assert.equal(env.balance(m2.p2), 60);
    assert.equal(env.balance(m1.p1), 40);
    assert.equal(env.notices.length, 2);
    assert.match(env.notices[0].summary, /^\+60 & torneo$/);
    const again = await ana.call('torneos_finish', { id: t.id });
    assert.equal(again.success, false);
    assert.equal(env.balance(m2.p2), 60);

    // Las pruebas del torneo no apuntan nada más en el libro de xarcoins.
    const entries = env.db.prepare('SELECT source FROM player_points').all();
    assert.deepEqual([...new Set(entries.map(e => e.source))], ['torneos']);

    const pdf = await ana.call('torneos_pdf', { id: t.id });
    assert.equal(pdf.success, true);
    assert.equal(Buffer.from(pdf.data, 'base64').subarray(0, 4).toString(), '%PDF');
});

test('contrarreloj en liguilla con Sudoku: clasificación por pruebas y tiempos; cierre a las 24 h si falta alguien', async () => {
    const env = setup();
    const bea = env.connect('bea');
    const created = await bea.call('torneos_create', basePayload({
        format: 'LEAGUE', mode: 'TIMED', games: [{ game: 'sudoku', count: 1 }], participants: 'ana, bea, carla',
        prizeTotal: 30, prizeSplit: 'TOP1'
    }));
    assert.equal(created.success, true, created.error);
    const [t] = await tournamentsOf(bea);
    const solveSudoku = async (name, wait) => {
        const s = name === 'bea' ? bea : env.connect(name);
        const opened = await s.call('torneos_challengeOpen', { id: t.id, leg: 0 });
        assert.equal(opened.success, true, opened.error);
        assert.equal(opened.view.solution, undefined);
        const wrong = await s.call('torneos_challengeAction', { id: t.id, leg: 0, type: 'check', board: opened.view.puzzle });
        assert.match(wrong.message, /vacías/);
        env.advance(wait);
        // Resolver con la solución de la semilla (la conoce el test, no el cliente).
        const { challengeSpec } = require('../lib/tournamentChallenges');
        const { generateSeededSudoku } = require('../games/sudoku');
        const fresh = env.db.prepare('SELECT seed FROM torneos WHERE id = ?').get(t.id);
        const spec = challengeSpec({ seed: fresh.seed, roundKey: 'L', leg: 0, game: 'sudoku' });
        const { solution } = generateSeededSudoku(spec.seedText, spec.clues);
        const ok = await s.call('torneos_challengeAction', { id: t.id, leg: 0, type: 'check', board: solution });
        assert.equal(ok.view.status, 'solved');
    };
    await solveSudoku('ana', 3000);
    await solveSudoku('bea', 1000);

    let early = await bea.call('torneos_finish', { id: t.id });
    assert.equal(early.success, false);
    assert.match(early.error, /24 h/);

    env.advance(24 * 3600 * 1000);
    const [now] = await tournamentsOf(bea);
    assert.equal(JSON.parse(now.matches).length, 1);
    const standings = torneos.leagueStandings(now, now.timedResults);
    assert.equal(standings[0].name, 'bea');
    const done = await bea.call('torneos_finish', { id: t.id });
    assert.equal(done.success, true, done.error);
    assert.equal(env.balance('bea'), 30);
});

test('el creador puede cambiar el formato mientras no haya resultados', async () => {
    const env = setup();
    const ana = env.connect('ana');
    await ana.call('torneos_create', basePayload({ participants: 'ana, bea, carla, dani' }));
    let [t] = await tournamentsOf(ana);
    const bea = env.connect('bea');
    assert.equal((await bea.call('torneos_setFormat', { id: t.id, format: 'LEAGUE' })).success, false);
    assert.equal((await ana.call('torneos_setFormat', { id: t.id, format: 'LEAGUE' })).success, true);
    [t] = await tournamentsOf(ana);
    assert.equal(t.format, 'LEAGUE');
    assert.equal((await ana.call('torneos_setFormat', { id: t.id, format: 'GROUPS_BRACKET', numGroups: 2 })).success, true);
    [t] = await tournamentsOf(ana);
    assert.equal(JSON.parse(t.bracketData).groups.length, 2);
    await ana.call('torneos_addResult', { tournamentId: t.id, p1: JSON.parse(t.bracketData).groups[0].players[0], p2: JSON.parse(t.bracketData).groups[0].players[1], s1: 1, s2: 0 });
    const locked = await ana.call('torneos_setFormat', { id: t.id, format: 'BRACKET' });
    assert.equal(locked.success, false);
    assert.match(locked.error, /Ya hay resultados/);

    const pdf = await ana.call('torneos_pdf', { id: t.id });
    assert.equal(pdf.success, true);
});

test('con premio y resultados manuales solo anota el organizador y el premio va al podio', async () => {
    const env = setup();
    const eva = env.connect('eva');
    const created = await eva.call('torneos_create', basePayload({
        format: 'LEAGUE', participants: 'ana, bea, carla, dani', prizeTotal: 100, prizeSplit: 'TOP3',
        isPublicEdit: true, editWhitelist: 'ana', games: [{ game: 'mus', count: 3 }]
    }));
    assert.equal(created.success, true, created.error);
    const [t] = await tournamentsOf(eva);
    assert.equal(t.isPublicEdit, 0);
    assert.deepEqual(JSON.parse(t.editWhitelist), []);
    const ana = env.connect('ana');
    ana.handlers.get('torneos_addResult')({ tournamentId: t.id, p1: 'ana', p2: 'bea', s1: 3, s2: 0 });
    let [now] = await tournamentsOf(eva);
    assert.deepEqual(JSON.parse(now.matches), []);
    await eva.call('torneos_addResult', { tournamentId: t.id, p1: 'carla', p2: 'bea', s1: 2, s2: 1 });
    await eva.call('torneos_addResult', { tournamentId: t.id, p1: 'carla', p2: 'ana', s1: 2, s2: 1 });
    await eva.call('torneos_addResult', { tournamentId: t.id, p1: 'ana', p2: 'bea', s1: 3, s2: 0 });
    await eva.call('torneos_addResult', { tournamentId: t.id, p1: 'bea', p2: 'dani', s1: 3, s2: 0 });
    const done = await eva.call('torneos_finish', { id: t.id });
    assert.equal(done.success, true, done.error);
    assert.deepEqual(done.podium, ['carla', 'ana', 'bea']);
    assert.equal(env.balance('carla'), 50);
    assert.equal(env.balance('ana'), 30);
    assert.equal(env.balance('bea'), 20);
    assert.equal(env.balance('eva'), 0);
    assert.equal(env.balance('dani'), 0);
});

test('el cliente pinta la tabla de tiempos y el premio escapando los nombres', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const vm = require('node:vm');
    const escapeHtml = require('../public/js/htmlSafety');
    const clientCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'torneos.js'), 'utf8');
    const ejs = fs.readFileSync(path.join(__dirname, '..', 'views', 'games', 'torneos.ejs'), 'utf8');
    for (const id of ['torneosChallengeModal', 'tchBody', 'tchTimer', 'torneosFormatModal', 'tvTimedPanel', 'btnTorneoPdf', 'btnTorneoFinish']) {
        assert.match(ejs, new RegExp(`id="${id}"`));
    }
    const nodes = new Map();
    const node = id => {
        if (!nodes.has(id)) nodes.set(id, { innerHTML: '', innerText: '', dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, querySelectorAll() { return []; }, insertAdjacentHTML(_, html) { this.innerHTML += html; } });
        return nodes.get(id);
    };
    const context = {
        app: { myPlayerName: 'ana', showScreen() {} },
        window: { escapeHtml },
        socket: { on() {}, emit() {} },
        document: { getElementById: node, querySelectorAll() { return []; } },
        alert() {}, confirm() { return true; }
    };
    context.window.app = context.app;
    vm.runInNewContext(clientCode, context);
    const evil = '<img src=x onerror=alert(1)>';
    const t = {
        id: 'T1', name: 'Copa', creator: 'ana', format: 'LEAGUE', mode: 'TIMED', status: 'FINISHED',
        participants: JSON.stringify(['ana', evil, 'bea']), matches: '[]', pointsConfig: '{}', settings: '{}', bracketData: '{}',
        games: JSON.stringify([{ game: 'sudoku', count: 2 }]),
        timedResults: { [`L|0|${evil}`]: { status: 'solved', ms: 65000 }, 'L|1|ana': { status: 'failed', ms: null } },
        prizeInfo: { total: 50, split: 'TOP1', amounts: [50] },
        prizeState: JSON.stringify({ podium: [evil], awards: [{ place: 1, name: evil, points: 50, paid: true }] })
    };
    context.app.torneos.data = [t];
    context.app.torneos.openTournament('T1');
    const body = node('tvContentArea').innerHTML;
    assert.match(body, /Tiempos por prueba/);
    assert.match(body, /1:05/);
    assert.equal(body.includes('<img'), false);
    assert.equal(node('tvPrizeResult').innerHTML.includes('<img'), false);
    assert.match(node('tvPrizeResult').innerHTML, /\+50/);
    assert.match(node('tvProgram').innerText, /Sudoku ×2/);
});
