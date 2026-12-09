'use strict';

// Contexto: progreso guardado de cada reto. Solo las palabras verdes
// (#0 a #300) del jugador verificado. SQLite en memoria y API simulada.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

process.env.XARLIESARCADE_TEST = '1';

const { createContexto, getTodayGameId, GREEN_MAX_DISTANCE } = require('../games/contexto');

const TODAY = new Date('2026-12-08T12:00:00Z');
const TODAY_ID = getTodayGameId(TODAY);
const WORDS = { mar: 0, ola: 4, barco: 150, frontera: 300, pez: 420, azul: 2600, mesa: 9000 };

function setup() {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, account_id TEXT);
        INSERT INTO users VALUES ('ana', 'h', 'acc-ana'), ('bea', 'h', 'acc-bea');
        CREATE TABLE player_points (id TEXT PRIMARY KEY, player TEXT NOT NULL, points INTEGER NOT NULL,
            source TEXT, room TEXT, reason TEXT, createdAt TEXT, account_id TEXT);
    `);
    const rankingPoints = [];
    const contexto = createContexto({
        db,
        now: () => TODAY,
        addRankingPoints: (player, points) => rankingPoints.push([player, points]),
        notificationCenter: { publishGeneral: input => input },
        fetchDistance: async (gameId, word) => {
            const key = word.toLowerCase();
            return Object.hasOwn(WORDS, key) ? { lemma: key, distance: WORDS[key] } : { unknown: true };
        },
        fetchTip: async () => null
    });
    const io = { emit() {} };
    const connect = (id, username, extra = {}) => {
        const handlers = new Map();
        const sent = [];
        const socket = {
            id,
            data: username ? { authenticatedUsername: username } : {},
            on: (event, handler) => handlers.set(event, handler),
            emit: (event, payload) => sent.push({ event, payload }),
            action: payload => new Promise(resolve => {
                const maybe = handlers.get('contexto_action')({ ...payload, ...extra }, resolve);
                if (payload.type === 'guess') Promise.resolve(maybe).then(() => resolve(sent.filter(s => s.event === 'contexto_result').at(-1)?.payload));
            }),
            disconnect: () => handlers.get('disconnect')()
        };
        contexto.handleSocket(io, socket);
        return socket;
    };
    return { connect, rankingPoints };
}

const progress = (socket, gameId = TODAY_ID) => socket.action({ type: 'getProgress', gameId });

test('al volver, el jugador recupera solo sus palabras verdes del reto', async () => {
    const { connect } = setup();
    const first = connect('s1', 'ana');
    for (const word of ['mesa', 'barco', 'pez', 'ola', 'frontera', 'azul']) await first.action({ type: 'guess', word, gameId: TODAY_ID });
    first.disconnect();

    const again = connect('s2', 'ana');
    const res = await progress(again);
    assert.equal(res.success, true);
    assert.equal(res.verified, true);
    assert.equal(GREEN_MAX_DISTANCE, 300);
    assert.deepEqual(res.words.map(w => [w.word, w.distance]), [['ola', 4], ['barco', 150], ['frontera', 300]]);

    // Otro reto no comparte progreso.
    assert.deepEqual((await progress(again, TODAY_ID - 1)).words, []);
});

test('el progreso es de cada cuenta y la identidad sale de la sesión, no del cliente', async () => {
    const { connect } = setup();
    await connect('s1', 'ana').action({ type: 'guess', word: 'ola', gameId: TODAY_ID });

    const bea = connect('s2', 'bea', { playerName: 'ana', player: 'ana', accountId: 'acc-ana' });
    assert.deepEqual((await progress(bea)).words, []);

    const anonymous = connect('s3', null, { playerName: 'ana' });
    const res = await progress(anonymous);
    assert.equal(res.verified, false);
    assert.deepEqual(res.words, []);
});

test('no se pide progreso de retos futuros ni números no válidos', async () => {
    const { connect } = setup();
    const ana = connect('s1', 'ana');
    for (const gameId of [TODAY_ID + 1, 0, -3, 'x', 1.5]) {
        assert.equal((await progress(ana, gameId)).success, false, String(gameId));
    }
});

test('una palabra ya hecha en otra visita no vuelve a sumar en el ranking semanal', async () => {
    const { connect, rankingPoints } = setup();
    const first = connect('s1', 'ana');
    await first.action({ type: 'guess', word: 'barco', gameId: TODAY_ID });
    first.disconnect();
    assert.deepEqual(rankingPoints, [['ana', 20]]);

    const again = connect('s2', 'ana');
    const res = await again.action({ type: 'guess', word: 'barco', gameId: TODAY_ID });
    assert.equal(res.points, 0);
    await again.action({ type: 'guess', word: 'ola', gameId: TODAY_ID });
    assert.deepEqual(rankingPoints, [['ana', 20], ['ana', 20]]);
});

test('el cliente pide el progreso al entrar y al cambiar de reto, y guarda solo verdes', () => {
    const js = fs.readFileSync(path.join(__dirname, '..', 'public/js/contexto.js'), 'utf8');
    assert.match(js, /app\.contexto\.setWallet\(\);\s*app\.contexto\.loadProgress\(\);/);
    assert.match(js, /app\.contexto\.resetBoard\(\);\s*app\.contexto\.loadProgress\(\);/);
    assert.match(js, /if \(app\.contexto\.progressVerified \|\| !\(entry\.distance <= app\.contexto\.GREEN_MAX\)\) return;/);
    assert.match(js, /if \(gameId !== app\.contexto\.currentGameId \|\| !words\.length\) return;/, 'ignora respuestas de otro reto');
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'views/partials/scripts.ejs'), 'utf8'), /contexto\.js\?v=20261209-rangos1/);
});
