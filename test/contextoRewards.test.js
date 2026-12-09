'use strict';

// Contexto: pistas de pago, recompensas del reto diario y su seguridad.
// SQLite en memoria y API de contexto.me simulada: nunca toca arcade.db ni
// la red.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

process.env.XARLIESARCADE_TEST = '1';

const {
    createContexto,
    getTodayGameId,
    hintTargetDistance,
    HINT_COST,
    PAST_SOLVE_REWARD
} = require('../games/contexto');

const TODAY = new Date('2026-12-08T12:00:00Z');
const TODAY_ID = getTodayGameId(TODAY);

// Palabras del reto simulado: «mar» es la solución.
const WORDS = {
    mar: 0, ola: 4, playa: 12, arena: 40, barco: 150, pez: 420, azul: 2600, mesa: 9000, coche: 14000
};

function setupDb() {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, account_id TEXT);
        INSERT INTO users VALUES
            ('ana', 'h', 'acc-ana'), ('bea', 'h', 'acc-bea'),
            ('carla', 'h', 'acc-carla'), ('dani', 'h', 'acc-dani');
        CREATE TABLE player_points (id TEXT PRIMARY KEY, player TEXT NOT NULL, points INTEGER NOT NULL,
            source TEXT, room TEXT, reason TEXT, createdAt TEXT, account_id TEXT);
    `);
    return db;
}

function seedBalance(db, accountId, player, points) {
    db.prepare(`INSERT INTO player_points VALUES (?, ?, ?, 'manual', '', 'saldo inicial', ?, ?)`)
        .run('seed_' + accountId + '_' + Math.random(), player, points, new Date().toISOString(), accountId);
}

function balance(db, accountId) {
    return db.prepare('SELECT COALESCE(SUM(points),0) AS t FROM player_points WHERE account_id = ?').get(accountId).t;
}

class FakeSocket {
    constructor(id, username) {
        this.id = id;
        this.data = username ? { authenticatedUsername: username } : {};
        this.handlers = new Map();
        this.sent = [];
    }
    on(event, handler) { this.handlers.set(event, handler); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    action(payload) {
        return new Promise(resolve => {
            const maybe = this.handlers.get('contexto_action')(payload, resolve);
            // Las acciones sin callback (guess) terminan con su promesa.
            if (payload.type === 'guess') Promise.resolve(maybe).then(() => resolve(this.last('contexto_result')));
        });
    }
    last(event) { return this.sent.filter(item => item.event === event).at(-1)?.payload; }
}

function setup(options = {}) {
    const db = setupDb();
    const notifications = [];
    const tipCalls = [];
    const io = { events: [], emit(event, payload) { this.events.push({ event, payload }); } };

    const contexto = createContexto({
        db,
        now: () => options.now || TODAY,
        addRankingPoints: () => {},
        notificationCenter: { publishGeneral: input => { notifications.push(input); return input; } },
        fetchDistance: options.fetchDistance || (async (gameId, word) => {
            const key = word.toLowerCase();
            return Object.hasOwn(WORDS, key) ? { lemma: key, distance: WORDS[key] } : { unknown: true };
        }),
        fetchTip: options.fetchTip || (async (gameId, distance) => {
            tipCalls.push(distance);
            return { lemma: 'tip' + distance, distance };
        })
    });

    const connect = (id, username) => {
        const socket = new FakeSocket(id, username);
        contexto.handleSocket(io, socket);
        return socket;
    };

    return { db, io, contexto, connect, notifications, tipCalls };
}

const guess = (socket, word, gameId = TODAY_ID) => socket.action({ type: 'guess', word, gameId });
const hint = (socket, requestId, gameId = TODAY_ID, extra = {}) =>
    socket.action({ type: 'hint', gameId, requestId, ...extra });

// --- Día de referencia -------------------------------------------------------

test('el número del reto se calcula con el día de Madrid', () => {
    assert.equal(getTodayGameId(new Date('2026-02-11T12:00:00Z')), 992);
    // 23:30 UTC del 11 ya es día 12 en Madrid.
    assert.equal(getTodayGameId(new Date('2026-02-11T23:30:00Z')), 993);
    assert.equal(getTodayGameId(new Date('2026-12-08T12:00:00Z')), 992 + 300);
});

test('la pista apunta a la mitad de la mejor distancia, como Contexto', () => {
    assert.equal(hintTargetDistance([]), 300);
    assert.equal(hintTargetDistance([9000, 420]), 210);
    assert.equal(hintTargetDistance([3]), 1);
    assert.equal(hintTargetDistance([1, 2, 3]), 4);
});

// --- Pistas --------------------------------------------------------------------

test('una pista cuesta exactamente 2 puntos y actualiza el saldo', async () => {
    const { db, io, connect } = setup();
    seedBalance(db, 'acc-ana', 'ana', 10);
    const ana = connect('s1', 'ana');

    await guess(ana, 'mesa');
    const res = await hint(ana, 'request-0001');

    assert.equal(res.success, true);
    assert.equal(res.charged, true);
    assert.equal(res.cost, HINT_COST);
    assert.equal(res.balance, 8);
    assert.equal(balance(db, 'acc-ana'), 8);
    assert.ok(res.hint.distance > 0 && res.hint.distance < 9000);

    const charge = db.prepare("SELECT points, source, room FROM player_points WHERE points < 0").get();
    assert.deepEqual({ ...charge }, { points: -2, source: 'tienda', room: 'contexto' });
    assert.ok(io.events.some(e => e.event === 'points:updated' && e.payload.totalPoints === 8));
});

test('la pista usa palabras reales ya conocidas y nunca revela la solución', async () => {
    const { db, connect, tipCalls } = setup();
    seedBalance(db, 'acc-ana', 'ana', 10);
    seedBalance(db, 'acc-bea', 'bea', 10);
    const ana = connect('s1', 'ana');
    const bea = connect('s2', 'bea');

    // Bea ya ha encontrado la solución y otras palabras cercanas.
    for (const word of ['mar', 'ola', 'playa', 'barco']) await guess(bea, word);

    await guess(ana, 'pez'); // mejor distancia de Ana: 420 → objetivo 210
    const first = await hint(ana, 'request-0002');
    assert.equal(first.hint.word, 'barco');
    assert.equal(first.hint.distance, 150);

    const second = await hint(ana, 'request-0003'); // objetivo 75
    assert.equal(second.hint.word, 'playa');
    const third = await hint(ana, 'request-0004');
    assert.equal(third.hint.word, 'ola');

    // Ya no quedan palabras conocidas más cercanas salvo la solución: se
    // recurre a la pista de Contexto (posición > 0), nunca a la #0.
    const fourth = await hint(ana, 'request-0005');
    assert.ok(fourth.hint.distance > 0);
    assert.notEqual(fourth.hint.word, 'mar');
    assert.deepEqual(tipCalls, [2]);
});

test('sin cuenta verificada no hay pistas ni cargos', async () => {
    const { db, connect } = setup();
    const guest = connect('s1', null);
    guest.data.liveUsername = 'ana'; // conocer el nombre no basta
    const res = await hint(guest, 'request-0006');
    assert.equal(res.success, false);
    assert.match(res.error, /Inicia sesión/);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM player_points').get().c, 0);
});

test('con saldo insuficiente no se cobra nada', async () => {
    const { db, connect, tipCalls } = setup();
    seedBalance(db, 'acc-ana', 'ana', 1);
    const ana = connect('s1', 'ana');
    const res = await hint(ana, 'request-0007');
    assert.equal(res.success, false);
    assert.equal(res.insufficient, true);
    assert.equal(balance(db, 'acc-ana'), 1);
    assert.equal(tipCalls.length, 0, 'ni siquiera se consulta la pista');
});

test('una solicitud repetida devuelve la misma pista sin volver a cobrar', async () => {
    const { db, connect } = setup();
    seedBalance(db, 'acc-ana', 'ana', 10);
    const ana = connect('s1', 'ana');

    const first = await hint(ana, 'request-0008');
    const again = await hint(ana, 'request-0008');
    assert.equal(first.charged, true);
    assert.equal(again.success, true);
    assert.equal(again.charged, false);
    assert.deepEqual(again.hint, first.hint);
    assert.equal(balance(db, 'acc-ana'), 8);

    // También desde otra pestaña de la misma cuenta.
    const otherTab = connect('s2', 'ana');
    assert.equal((await hint(otherTab, 'request-0008')).charged, false);
    assert.equal(balance(db, 'acc-ana'), 8);
});

test('dos pulsaciones simultáneas solo producen un cargo', async () => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const { db, connect } = setup({
        fetchTip: async (gameId, distance) => { await gate; return { lemma: 'lenta', distance }; }
    });
    seedBalance(db, 'acc-ana', 'ana', 10);
    const ana = connect('s1', 'ana');
    const tab = connect('s2', 'ana');

    const first = hint(ana, 'request-0009');
    const second = await hint(tab, 'request-0010');
    assert.equal(second.success, false);
    assert.equal(second.busy, true);

    release();
    assert.equal((await first).charged, true);
    assert.equal(balance(db, 'acc-ana'), 8);
});

test('si no hay pista disponible o la consulta falla, no se cobra', async () => {
    const { db, connect } = setup({ fetchTip: async () => null });
    seedBalance(db, 'acc-ana', 'ana', 10);
    const ana = connect('s1', 'ana');
    const res = await hint(ana, 'request-0011');
    assert.equal(res.success, false);
    assert.match(res.error, /No se te ha cobrado/);
    assert.equal(balance(db, 'acc-ana'), 10);
});

test('si el registro de la pista falla, el cargo se deshace', async () => {
    const { db, connect } = setup();
    seedBalance(db, 'acc-ana', 'ana', 10);
    const ana = connect('s1', 'ana');
    await hint(ana, 'request-0012'); // crea las tablas

    const originalPrepare = db.prepare.bind(db);
    db.prepare = sql => {
        if (/INSERT INTO contexto_hints/.test(sql)) throw new Error('disco lleno');
        return originalPrepare(sql);
    };
    const originalError = console.error;
    console.error = () => {};
    try {
        const res = await hint(ana, 'request-0013');
        assert.equal(res.success, false);
        assert.match(res.error, /No se te ha cobrado/);
    } finally {
        console.error = originalError;
        db.prepare = originalPrepare;
    }
    assert.equal(balance(db, 'acc-ana'), 8, 'solo cuenta la primera pista');
});

test('el cliente no puede fijar el coste ni el número de reto futuro', async () => {
    const { db, connect } = setup();
    seedBalance(db, 'acc-ana', 'ana', 10);
    const ana = connect('s1', 'ana');

    const res = await hint(ana, 'request-0014', TODAY_ID, { cost: -100, points: 500, balance: 9999 });
    assert.equal(res.cost, 2);
    assert.equal(balance(db, 'acc-ana'), 8);

    const future = await hint(ana, 'request-0015', TODAY_ID + 1);
    assert.equal(future.success, false);
    const badId = await hint(ana, '<script>');
    assert.equal(badId.success, false);
    assert.equal(balance(db, 'acc-ana'), 8);
});

test('tras acertar ya no se venden pistas de ese reto', async () => {
    const { db, connect } = setup();
    seedBalance(db, 'acc-ana', 'ana', 10);
    const ana = connect('s1', 'ana');
    await guess(ana, 'mar');
    const before = balance(db, 'acc-ana');
    const res = await hint(ana, 'request-0016');
    assert.equal(res.success, false);
    assert.equal(balance(db, 'acc-ana'), before);
});

// --- Recompensas ---------------------------------------------------------------

test('primer acertante 40, segundo 30 y el resto 20', async () => {
    const { db, connect, notifications } = setup();
    const ana = connect('s1', 'ana');
    const bea = connect('s2', 'bea');
    const carla = connect('s3', 'carla');

    const a = await guess(ana, 'mar');
    const b = await guess(bea, 'mar');
    const c = await guess(carla, 'mar');

    assert.deepEqual([a.reward.total, b.reward.total, c.reward.total], [40, 30, 20]);
    assert.deepEqual([a.reward.position, b.reward.position, c.reward.position], [1, 2, 3]);
    assert.equal(balance(db, 'acc-ana'), 40);
    assert.equal(balance(db, 'acc-bea'), 30);
    assert.equal(balance(db, 'acc-carla'), 20);

    const summaries = notifications.map(n => n.summary);
    assert.deepEqual(summaries, [
        '+20 & Contexto', '🥇 1.º Contexto',
        '+20 & Contexto', '🥈 2.º Contexto',
        '+20 & Contexto'
    ]);
    assert.match(notifications[1].description, /20 por acertar \+ 20/);
    assert.ok(notifications.every(n => n.accountId));

    const ledger = db.prepare("SELECT points, source FROM player_points WHERE account_id = 'acc-ana' ORDER BY points").all();
    assert.deepEqual(ledger.map(row => [row.points, row.source]), [[20, 'juego'], [20, 'bonus']]);
});

test('los aciertos simultáneos reciben posiciones distintas', async () => {
    const { db, connect } = setup();
    const players = ['ana', 'bea', 'carla', 'dani'].map((name, i) => connect('s' + i, name));
    const results = await Promise.all(players.map(socket => guess(socket, 'mar')));

    const positions = results.map(r => r.reward.position).sort();
    assert.deepEqual(positions, [1, 2, 3, 4]);
    const total = db.prepare("SELECT SUM(points) AS t FROM player_points").get().t;
    assert.equal(total, 40 + 30 + 20 + 20);
});

test('repetir, reconectar o abrir otra pestaña no vuelve a premiar', async () => {
    const { db, connect, notifications } = setup();
    const ana = connect('s1', 'ana');
    const tab = connect('s2', 'ana');

    const [one, two] = await Promise.all([guess(ana, 'mar'), guess(tab, 'mar')]);
    assert.equal([one, two].filter(r => r.reward).length, 1, 'una sola posición por cuenta');

    const reconnected = connect('s3', 'ana');
    const again = await guess(reconnected, 'mar');
    assert.equal(again.reward, null);
    assert.match(again.rewardNote, /Ya recibiste/);
    assert.equal(balance(db, 'acc-ana'), 40);
    assert.equal(notifications.length, 2);

    // El siguiente acertante es el segundo, no el tercero.
    const bea = connect('s4', 'bea');
    assert.equal((await guess(bea, 'mar')).reward.position, 2);
});

test('los invitados no dan puntos y los retos pasados dan 5 una sola vez', async () => {
    const { db, connect } = setup();
    const guest = connect('s1', null);
    const res = await guess(guest, 'mar');
    assert.equal(res.win, true);
    assert.equal(res.reward, null);
    assert.match(res.rewardNote, /Regístrate o inicia sesión/);

    const ana = connect('s2', 'ana');
    const past = await guess(ana, 'mar', TODAY_ID - 1);
    assert.equal(past.reward.total, PAST_SOLVE_REWARD);
    assert.equal(past.reward.bonus, 0);
    assert.equal(past.reward.past, true);
    assert.equal(balance(db, 'acc-ana'), 5);

    // Repetir el mismo reto pasado no vuelve a pagar.
    const again = await guess(connect('s3', 'ana'), 'mar', TODAY_ID - 1);
    assert.equal(again.reward, null);
    assert.match(again.rewardNote, /Ya recibiste/);

    // Los retos históricos de contexto.me también pagan.
    const old = await guess(ana, 'mar', 5);
    assert.equal(old.reward.total, PAST_SOLVE_REWARD);
    assert.equal(balance(db, 'acc-ana'), 10);

    // El invitado y el reto pasado no ocupan posición: Ana es la primera de hoy.
    assert.equal((await guess(ana, 'mar')).reward.position, 1);
});

test('el estado informa del reto del día y del saldo de la cuenta verificada', async () => {
    const { db, connect } = setup();
    seedBalance(db, 'acc-ana', 'ana', 7);
    const state = await connect('s1', 'ana').action({ type: 'getState' });
    assert.equal(state.todayGameId, TODAY_ID);
    assert.equal(state.balance, 7);
    assert.equal(state.hintCost, 2);
    assert.equal((await connect('s2', null).action({ type: 'getState' })).balance, null);
});

// --- Interfaz --------------------------------------------------------------------

test('la vista sigue la composición de la referencia', () => {
    const view = fs.readFileSync(path.join(__dirname, '..', 'views', 'games', 'contexto.ejs'), 'utf8');
    for (const fragment of [
        'Contexto: Cómo jugar', 'Contexto: Ranking', 'id="ctxGameId"', 'id="contextoHintBtn"',
        'placeholder="Escribe una palabra..."', 'id="contextoSendBtn"', 'id="contextoLatestGuess"',
        'Palabras más cercanas', 'id="contextoList"'
    ]) {
        assert.ok(view.includes(fragment), fragment);
    }
    // Orden de la fila superior: ayuda, selector, ranking.
    const order = ['ctx-help-btn', 'ctx-day-picker', 'ctx-ranking-btn'].map(name => view.indexOf(name));
    assert.deepEqual([...order].sort((a, b) => a - b), order);

    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'contexto.css'), 'utf8');
    assert.match(css, /@media \(min-width: 640px\)/);
    assert.match(css, /@media \(max-width: 360px\)/);
    assert.match(css, /border-left: 7px solid var\(--ctx-accent\)/, 'franja lateral de color');
});

test('el cliente pinta las palabras con textContent y no calcula puntos', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'contexto.js'), 'utf8');
    assert.doesNotMatch(source, /innerHTML/);
    assert.match(source, /word\.textContent = String\(g\.word/);
    assert.doesNotMatch(source, /cost\s*:/, 'el cliente no envía el coste de la pista');
});
