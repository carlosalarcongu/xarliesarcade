'use strict';

// Wordle: lógica del tablero, recompensas del reto diario, pistas de pago y
// su seguridad. SQLite en memoria y proveedor de palabras simulado: nunca
// toca arcade.db, ranking_wordle.json ni la red.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

process.env.XARLIESARCADE_TEST = '1';

const {
    createWordle,
    getTodayGameId,
    scoreGuess,
    unknownPositions,
    rankingPointsFor,
    HINT_COST
} = require('../games/wordle');
const { normalizeWord, createLocalWordSource } = require('../lib/wordle/wordSource');

const TODAY = new Date('2026-12-12T12:00:00Z');
const TODAY_ID = getTodayGameId(TODAY);

function setupDb() {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, account_id TEXT);
        INSERT INTO users VALUES
            ('ana', 'h', 'acc-ana'), ('bea', 'h', 'acc-bea'),
            ('carla', 'h', 'acc-carla');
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
    }
    on(event, handler) { this.handlers.set(event, handler); }
    emit() {}
    action(payload) {
        return new Promise(resolve => this.handlers.get('wordle_action')(payload, resolve));
    }
}

function setup() {
    const db = setupDb();
    const notifications = [];
    const rankingData = {};
    const io = { events: [], emit(event, payload) { this.events.push({ event, payload }); } };
    const wordle = createWordle({
        db,
        now: () => TODAY,
        // Reto de hoy: «playa»; cualquier otro: «campo».
        wordSource: {
            getAnswer: async gameId => (gameId === TODAY_ID ? 'playa' : 'campo'),
            isValidWord: async word => ['playa', 'campo', 'pasta', 'lapiz', 'yegua', 'arbol', 'nieve', 'perro', 'gatos', 'mundo', 'llama'].includes(word)
        },
        ranking: {
            load: () => ({ ...rankingData }),
            save: data => { for (const key of Object.keys(rankingData)) delete rankingData[key]; Object.assign(rankingData, data); },
            add: (name, points) => { rankingData[name] = (rankingData[name] || 0) + points; }
        },
        notificationCenter: { publishGeneral: item => notifications.push(item) }
    });
    const connect = (id, user) => {
        const socket = new FakeSocket(id, user);
        wordle.handleSocket(io, socket);
        return socket;
    };
    return { db, io, notifications, rankingData, connect };
}

test('scoreGuess marca verdes, amarillas y grises respetando las letras repetidas', () => {
    assert.equal(scoreGuess('playa', 'playa'), 'ggggg');
    assert.equal(scoreGuess('pasta', 'playa'), 'gyxxg');
    // Dos «l» en el intento y una en la solución: solo una cuenta.
    assert.equal(scoreGuess('llama', 'playa'), 'xggxg');
    assert.equal(scoreGuess('aaxxx', 'xxxxa'), 'yxggy');
    assert.equal(scoreGuess('nieve', 'playa'), 'xxxxx');
});

test('normalizeWord quita tildes, conserva la ñ y el diccionario local trae soluciones válidas', async () => {
    assert.equal(normalizeWord('  Árbol '), 'arbol');
    assert.equal(normalizeWord('NIÑOS'), 'niños');
    const source = createLocalWordSource();
    const first = await source.getAnswer(1);
    assert.match(first, /^[a-zñ]{5}$/);
    assert.equal(await source.isValidWord(first), true);
    assert.equal(await source.isValidWord('zzzzz'), false);
    assert.equal(await source.getAnswer(1), first, 'el mismo reto da siempre la misma palabra');
});

test('el número de reto empieza en #1 el 25-11-2026 (Madrid)', () => {
    assert.equal(getTodayGameId(new Date('2026-11-25T10:00:00Z')), 1);
    assert.equal(getTodayGameId(new Date('2026-11-26T10:00:00Z')), 2);
    assert.equal(getTodayGameId(new Date('2026-12-09T10:00:00Z')), 15);
    assert.equal(TODAY_ID, 18);
});

test('acertar el reto del día da 20 + 20 al primero y 20 + 10 al segundo, una vez y con aviso', async () => {
    const { db, notifications, rankingData, connect } = setup();
    const ana = connect('s1', 'ana');
    const bea = connect('s2', 'bea');
    const carla = connect('s3', 'carla');

    const miss = await ana.action({ type: 'guess', word: 'pasta', gameId: TODAY_ID });
    assert.equal(miss.success, true);
    assert.equal(miss.pattern, 'gyxxg');
    assert.equal(miss.answer, null, 'la solución no sale antes de terminar');

    const win = await ana.action({ type: 'guess', word: 'PLAYA', gameId: TODAY_ID });
    assert.equal(win.win, true);
    assert.equal(win.reward.total, 40);
    assert.equal(win.points, rankingPointsFor(2));
    assert.equal(rankingData.ana, 50);

    assert.equal((await bea.action({ type: 'guess', word: 'playa', gameId: TODAY_ID })).reward.total, 30);
    assert.equal((await carla.action({ type: 'guess', word: 'playa', gameId: TODAY_ID })).reward.total, 20);

    assert.equal(balance(db, 'acc-ana'), 40);
    assert.equal(balance(db, 'acc-bea'), 30);
    assert.equal(balance(db, 'acc-carla'), 20);

    // La partida ya terminó: no se puede volver a cobrar.
    const again = await ana.action({ type: 'guess', word: 'playa', gameId: TODAY_ID });
    assert.equal(again.success, false);
    assert.equal(balance(db, 'acc-ana'), 40);

    assert.ok(notifications.some(n => n.summary === '+20 & Wordle' && n.accountId === 'acc-ana'));
    assert.ok(notifications.some(n => n.summary === '🥇 1.º Wordle'));
    assert.ok(notifications.some(n => n.summary === '🥈 2.º Wordle'));
    assert.ok(notifications.every(n => n.summary.split(/\s+/).length <= 3));
});

test('acertar un reto anterior da 5 puntos una vez y los futuros no existen', async () => {
    const { db, connect } = setup();
    const ana = connect('s1', 'ana');
    const past = await ana.action({ type: 'guess', word: 'campo', gameId: TODAY_ID - 1 });
    assert.equal(past.win, true);
    assert.equal(past.reward.total, 5);
    assert.equal(past.reward.bonus, 0);
    assert.equal(past.reward.past, true);
    assert.equal(balance(db, 'acc-ana'), 5);

    // El reto pasado no ocupa posición del día: el primero de hoy sigue libre.
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM wordle_daily_solves').get().c, 0);

    const future = await ana.action({ type: 'guess', word: 'campo', gameId: TODAY_ID + 1 });
    assert.equal(future.success, false);
});

test('seis fallos terminan la partida y revelan la solución; palabras repetidas o fuera del diccionario no gastan intento', async () => {
    const { connect } = setup();
    const ana = connect('s1', 'ana');
    assert.equal((await ana.action({ type: 'guess', word: 'zzzzz', gameId: TODAY_ID })).success, false);
    assert.equal((await ana.action({ type: 'guess', word: 'abc', gameId: TODAY_ID })).success, false);

    const words = ['pasta', 'lapiz', 'yegua', 'arbol', 'nieve'];
    for (const word of words) assert.equal((await ana.action({ type: 'guess', word, gameId: TODAY_ID })).lost, false);
    assert.equal((await ana.action({ type: 'guess', word: 'pasta', gameId: TODAY_ID })).error, 'Ya has probado esa palabra.');

    const last = await ana.action({ type: 'guess', word: 'perro', gameId: TODAY_ID });
    assert.equal(last.lost, true);
    assert.equal(last.answer, 'playa');

    const progress = await ana.action({ type: 'getProgress', gameId: TODAY_ID });
    assert.equal(progress.guesses.length, 6);
    assert.equal(progress.finished, true);
    assert.equal(progress.answer, 'playa');
});

test('el progreso se guarda por cuenta y no revela la solución a medias', async () => {
    const { connect } = setup();
    await connect('s1', 'ana').action({ type: 'guess', word: 'pasta', gameId: TODAY_ID });
    const progress = await connect('s2', 'ana').action({ type: 'getProgress', gameId: TODAY_ID });
    assert.equal(progress.verified, true);
    assert.deepEqual(progress.guesses, [{ word: 'pasta', pattern: 'gyxxg' }]);
    assert.equal(progress.answer, null);
});

test('las pistas cuestan 2 puntos, descubren una letra nueva, no se cobran dos veces y nunca dan la última', async () => {
    const { db, connect } = setup();
    seedBalance(db, 'acc-ana', 'ana', 10);
    const ana = connect('s1', 'ana');

    await ana.action({ type: 'guess', word: 'pasta', gameId: TODAY_ID }); // p y a ya en su sitio
    const first = await ana.action({ type: 'hint', gameId: TODAY_ID, requestId: 'req-000001' });
    assert.equal(first.success, true);
    assert.equal(first.cost, HINT_COST);
    assert.deepEqual(first.hint, { position: 1, letter: 'l' });
    assert.equal(balance(db, 'acc-ana'), 10 - HINT_COST);

    const retry = await ana.action({ type: 'hint', gameId: TODAY_ID, requestId: 'req-000001' });
    assert.equal(retry.charged, false);
    assert.equal(balance(db, 'acc-ana'), 10 - HINT_COST);

    const second = await ana.action({ type: 'hint', gameId: TODAY_ID, requestId: 'req-000002' });
    assert.deepEqual(second.hint, { position: 2, letter: 'a' });

    const blocked = await ana.action({ type: 'hint', gameId: TODAY_ID, requestId: 'req-000003' });
    assert.equal(blocked.success, false, 'no descubre la última letra');
    assert.equal(balance(db, 'acc-ana'), 10 - 2 * HINT_COST);
    assert.deepEqual(unknownPositions([{ pattern: 'gxxxg' }], [{ position: 1 }, { position: 2 }]), [3]);
});

test('sin sesión verificada ni saldo no hay pistas, y el ranking usa el nombre verificado', async () => {
    const { db, rankingData, connect } = setup();
    const anon = connect('s1', null);
    assert.equal((await anon.action({ type: 'hint', gameId: TODAY_ID, requestId: 'req-000009' })).success, false);

    const bea = connect('s2', 'bea');
    const poor = await bea.action({ type: 'hint', gameId: TODAY_ID, requestId: 'req-000010' });
    assert.equal(poor.insufficient, true);
    assert.equal(balance(db, 'acc-bea'), 0);

    await bea.action({ type: 'guess', word: 'playa', gameId: TODAY_ID, playerName: 'ana' });
    assert.equal(rankingData.bea, 60);
    assert.equal(rankingData.ana, undefined, 'el nombre del cliente no cuenta si hay sesión');

    const anonWin = await anon.action({ type: 'guess', word: 'playa', gameId: TODAY_ID, playerName: 'invitado' });
    assert.equal(anonWin.reward, null);
    assert.match(anonWin.rewardNote, /Regístrate o inicia sesión/);
    assert.equal(rankingData.invitado, undefined, 'los invitados no entran en el ranking');
});

test('solo un admin verificado puede borrar el ranking', async () => {
    const { rankingData, connect } = setup();
    rankingData.ana = 30;
    const ana = connect('s1', 'ana');
    assert.equal((await ana.action({ type: 'resetRanking' })).success, false);
    assert.equal(rankingData.ana, 30);
    const ranking = await ana.action({ type: 'getRanking' });
    assert.deepEqual(ranking.ranking.map(r => [r.name, r.pts, r.isMe]), [['ana', 30, true]]);
});

test('Wordle está registrado como juego y su cliente escapa el texto', () => {
    const root = path.join(__dirname, '..');
    const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
    assert.match(server, /wordle: require\('\.\/games\/wordle'\)/);
    assert.match(fs.readFileSync(path.join(root, 'views/index.ejs'), 'utf8'), /include\('games\/wordle'\)/);
    assert.match(fs.readFileSync(path.join(root, 'views/partials/scripts.ejs'), 'utf8'), /\/js\/wordle\.js\?v=/);
    assert.match(fs.readFileSync(path.join(root, 'views/partials/hub.ejs'), 'utf8'), /data-game="wordle"/);
    const client = fs.readFileSync(path.join(root, 'public/js/wordle.js'), 'utf8');
    assert.doesNotMatch(client, /innerHTML/, 'el cliente pinta con textContent');
});

test('la base de datos de Wordle tiene 1000 palabras y el 09-12-2026 conserva su palabra', async () => {
    const { createDbWordSource } = require('../lib/wordle/wordSource');
    const db = new Database(':memory:');
    const source = createDbWordSource({ getDb: () => db });
    const local = createLocalWordSource();
    // Antes, el 09-12-2026 era el reto #1; ahora es el #15.
    assert.equal(await source.getAnswer(15), await local.getAnswer(1), 'el reto del 09-12 conserva su palabra');
    const rows = db.prepare('SELECT word FROM wordle_words ORDER BY id').all();
    assert.equal(rows.length, 1000);
    assert.equal(new Set(rows.map(r => r.word)).size, 1000);
    for (const { word } of rows) {
        assert.match(word, /^[a-zñ]{5}$/);
        assert.equal(await source.isValidWord(word), true);
    }
    assert.equal(await source.getAnswer(1001), await source.getAnswer(1), 'tras 1000 retos vuelve a empezar');
    assert.equal(await source.isValidWord('zzzzz'), false);
});

test('una tabla con la lista antigua de 100 palabras se vuelve a llenar con las 1000', async () => {
    const { createDbWordSource, ensureWordleWordsTable } = require('../lib/wordle/wordSource');
    const db = new Database(':memory:');
    db.exec('CREATE TABLE wordle_words (id INTEGER PRIMARY KEY, word TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL)');
    db.prepare("INSERT INTO wordle_words VALUES (1, 'cabra', 'x'), (2, 'mente', 'x')").run();
    ensureWordleWordsTable(db);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM wordle_words').get().c, 1000);
    const source = createDbWordSource({ getDb: () => db });
    assert.equal(await source.getAnswer(15), 'cabra');
});

test('los retos guardados con la numeración antigua (#1 = 09-12) pasan a la nueva (+14)', () => {
    const { ensureWordleSchema } = require('../games/wordle');
    const db = setupDb();
    db.exec(`
        CREATE TABLE wordle_player_guesses (player_key TEXT NOT NULL, game_id INTEGER NOT NULL, attempt INTEGER NOT NULL,
            word TEXT NOT NULL, pattern TEXT NOT NULL, created_at TEXT NOT NULL,
            PRIMARY KEY (player_key, game_id, attempt), UNIQUE (player_key, game_id, word));
        INSERT INTO wordle_player_guesses VALUES ('account:acc-ana', 1, 1, 'pasta', 'xxxxx', 'x');
        INSERT INTO wordle_player_guesses VALUES ('account:acc-ana', 15, 1, 'nieve', 'xxxxx', 'x');
    `);
    ensureWordleSchema(db);
    const ids = db.prepare('SELECT game_id FROM wordle_player_guesses ORDER BY game_id').all().map(r => r.game_id);
    assert.deepEqual(ids, [15, 29]);
    ensureWordleSchema(db);
    const again = db.prepare('SELECT game_id FROM wordle_player_guesses ORDER BY game_id').all().map(r => r.game_id);
    assert.deepEqual(again, [15, 29], 'la migración solo se hace una vez');
});

test('el cliente escribe directamente en las casillas, sin cuadro de texto', () => {
    const view = fs.readFileSync(path.join(__dirname, '../views/games/wordle.ejs'), 'utf8');
    const client = fs.readFileSync(path.join(__dirname, '../public/js/wordle.js'), 'utf8');
    assert.doesNotMatch(view, /id="wordleInput"/);
    assert.doesNotMatch(client, /wordleInput/);
    assert.match(client, /is-cursor/);
});

test('el teclado tacha con una cruz roja las letras que no están', () => {
    const css = fs.readFileSync(path.join(__dirname, '../public/css/wordle.css'), 'utf8');
    assert.match(css, /\.wordle-key\.is-absent::before/);
    assert.match(css, /\.wordle-key\.is-absent::after/);
    assert.match(css, /line-through/);
});
