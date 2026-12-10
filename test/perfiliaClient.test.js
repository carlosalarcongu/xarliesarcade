'use strict';

// PERFILIA · etapa 6: interfaz. Las funciones de vista se prueban con
// estados reales del servidor (mismo contrato que en producción) y el
// controlador del cliente en un DOM simulado.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const View = require('../public/js/perfilia-view');
const {
    startPerfiliaServer,
    tick,
    join,
    act,
    state
} = require('./helpers/perfiliaTestServer');

const EVIL = '<img src=x onerror=alert(1)>';

// --- Funciones puras --------------------------------------------------------------------

test('el tablero va en zigzag de la salida a la meta y marca la Línea Roja', () => {
    const layout = View.boardLayout(24, { start: 14, last: 16, end: 17 }, 7);
    assert.equal(layout.cells.length, 25);
    assert.equal(layout.rows, 4);
    assert.deepEqual(layout.cells[0], { index: 0, row: 0, col: 0, kind: 'start' });
    assert.deepEqual(layout.cells[6], { index: 6, row: 0, col: 6, kind: 'normal' });
    assert.deepEqual(layout.cells[7], { index: 7, row: 1, col: 6, kind: 'normal' }, 'la segunda fila vuelve');
    assert.equal(layout.cells[24].kind, 'finish');
    assert.deepEqual(layout.cells.filter(cell => cell.kind === 'line').map(cell => cell.index), [14, 15, 16]);

    const positions = new Set(layout.cells.map(cell => `${cell.row}:${cell.col}`));
    assert.equal(positions.size, layout.cells.length, 'ninguna casilla se solapa');
});

test('el tiempo restante usa el reloj del servidor', () => {
    assert.equal(View.remainingMs(10_000, 0, 4_000), 6_000);
    assert.equal(View.remainingMs(10_000, 2_000, 4_000), 4_000, 'el servidor va 2 s por delante');
    assert.equal(View.remainingMs(10_000, 0, 20_000), 0);
    assert.equal(View.formatSeconds(4_001), '5');
    assert.equal(View.initials('ana maría'), 'AM');
    assert.equal(View.playerColor(8), View.playerColor(0));
});

// --- Con estados reales del servidor ---------------------------------------------------

let server;
test.before(async () => { server = await startPerfiliaServer(); });
test.after(async () => { await server.close(); });

async function room(count, prefix) {
    const clients = [];
    const sessions = [];
    for (let i = 0; i < count; i += 1) {
        const client = await server.connect(`${prefix}${i}`);
        sessions.push(await join(client, `${prefix}${i}`, i === 0 ? 'NEW' : sessions[0].roomId));
        clients.push(client);
    }
    return { clients, sessions, roomId: sessions[0].roomId };
}

test('cada fase se pinta con el estado real y el texto de jugadores y tarjetas va escapado', async () => {
    const setup = await room(3, 'vista');
    const live = server.game._rooms[setup.roomId];
    // Nombres y tarjeta maliciosos (como si llegaran de otro sitio).
    live.players[1].name = EVIL;

    const lobby = await state(setup.clients[0]);
    assert.equal(View.screenOf(lobby), 'lobby');
    const lobbyHtml = View.renderLobby(lobby, { avatar: () => '' });
    assert.ok(!lobbyHtml.includes(EVIL));
    assert.match(lobbyHtml, /&lt;img src=x/);
    assert.match(lobbyHtml, /data-pf-action="start"/, 'el anfitrión ve el botón de empezar');
    assert.match(lobbyHtml, /\+18/, 'los niveles muestran la edad');
    assert.ok(lobbyHtml.indexOf('pf-intro') > lobbyHtml.indexOf('data-pf-action="start"'), 'la explicación va debajo de la configuración');
    assert.ok(!View.renderLobby(await state(setup.clients[1])).includes('data-pf-action="start"'));

    await act(setup.clients[0], { type: 'start' });
    live.game.players[setup.sessions[1].playerId].name = EVIL;

    const round = await state(setup.clients[0]);
    assert.equal(View.screenOf(round), 'round');
    const protagonistId = round.game.current.protagonistId;
    const byId = id => setup.clients[setup.sessions.findIndex(s => s.playerId === id)];

    const protagonistView = await state(byId(protagonistId));
    assert.match(View.renderRound(protagonistView), /de verdad/);
    const guesserId = setup.sessions.find(s => s.playerId !== protagonistId).playerId;
    const guesserHtml = View.renderRound(await state(byId(guesserId)), { pendingOption: 'C' });
    assert.match(guesserHtml, /¿Qué elegirá/);
    assert.match(guesserHtml, /Confirmar C/);
    assert.equal((guesserHtml.match(/data-pf-action="pick"/g) || []).length, 4, 'cuatro respuestas A–D');

    for (const html of [View.renderBoard(round), View.renderPlayers(round), View.renderRound(round)]) {
        assert.ok(!html.includes(EVIL));
    }

    // Revelación.
    for (const client of setup.clients) await act(client, { type: 'answer', option: 'B' });
    await tick(30);
    const reveal = await state(setup.clients[0]);
    assert.equal(View.screenOf(reveal), 'reveal');
    const revealHtml = View.renderReveal(reveal, { stepMs: 500 });
    assert.ok(!revealHtml.includes(EVIL));
    assert.match(revealHtml, /eligió/);
    assert.match(revealHtml, /animation-delay:0ms/, 'primero la respuesta del protagonista');
    assert.match(revealHtml, /animation-delay:1000ms/, 'después las predicciones, una a una');
    assert.equal((revealHtml.match(/pf-prediction is-hit/g) || []).length, 2);
    assert.match(View.renderBreak(reveal), /data-pf-action="ready"/);

    // Final con revancha.
    const g = live.game;
    const nextGuessers = g.order.filter(id => id !== g.order[(g.turnIndex + 1) % g.order.length]);
    g.players[nextGuessers[0]].position = g.settings.trackLength - 1;
    for (const client of setup.clients) await act(client, { type: 'ready' });
    await tick(30);
    for (const client of setup.clients) await act(client, { type: 'answer', option: 'A' });
    await tick(30);

    const final = await state(setup.clients[1]);
    assert.equal(View.screenOf(final), 'final');
    const finalHtml = View.renderFinal(final, { avatar: () => '' });
    assert.ok(!finalHtml.includes(EVIL));
    assert.match(finalHtml, /Ha llegado a la meta/);
    assert.match(finalHtml, /data-pf-action="rematch"/);
    assert.ok(!finalHtml.includes('Empezar revancha'), 'solo el anfitrión empieza la revancha');
    assert.match(View.renderFinal(await state(setup.clients[0])), /Empezar revancha/);
});

test('ladrillo: los destinatarios se ofrecen como botones con el id del servidor', () => {
    const stateWithBrick = {
        me: { id: 'p1' },
        waiting: false,
        breakEndsAt: 1,
        players: [
            { id: 'p1', name: 'uno', inGame: true, connected: true, ready: false },
            { id: 'p2', name: EVIL, inGame: true, connected: true, ready: true }
        ],
        game: {
            phase: 'REVEAL',
            round: 3,
            brick: { firstRound: 3, targets: ['p2'] },
            players: [
                { id: 'p1', name: 'uno', bricks: 1 },
                { id: 'p2', name: EVIL, bricks: 1 }
            ]
        }
    };
    const html = View.renderBreak(stateWithBrick);
    assert.match(html, /data-pf-action="brick" data-target="p2"/);
    assert.match(html, /Listo \(1\/2\)/);
    assert.ok(!html.includes(EVIL));

    stateWithBrick.game.brick.targets = [];
    assert.ok(!View.renderBreak(stateWithBrick).includes('data-pf-action="brick"'));

    stateWithBrick.waiting = true;
    assert.match(View.renderBreak(stateWithBrick), /Faltan jugadores/);
});

test('una ronda anulada se explica en la revelación', () => {
    const html = View.renderReveal({
        me: { id: 'a' },
        game: {
            redLine: { name: 'LA LÍNEA ROJA', start: 14, last: 16, end: 17 },
            players: [{ id: 'a', name: 'ana' }, { id: 'b', name: 'beto' }],
            current: { card: { intensity: 1, prompt: 'x', answers: { A: '1', B: '2', C: '3', D: '4' } } },
            lastResult: {
                void: true, protagonistId: 'a', category: 'casual', choice: null, predictions: {},
                hits: [], misses: ['b'], reasons: { a: [{ reason: 'explosive_miss', amount: -2 }] },
                moves: [{ playerId: 'a', from: 5, to: 3, delta: -2 }, { playerId: 'b', from: 0, to: 0, delta: 0 }],
                events: [{ type: 'explosive_resolved', playerId: 'a', read: false }]
            }
        }
    });
    assert.match(html, /ronda anulada/);
    assert.match(html, /Explosivo: nadie te acertó -2/);
    assert.match(html, /nadie ha leído a ana/);
});

// --- Controlador en un DOM simulado ----------------------------------------------------------

function fakeDom() {
    const nodes = new Map();
    const node = id => {
        if (!nodes.has(id)) {
            nodes.set(id, {
                id,
                innerHTML: '',
                textContent: '',
                dataset: {},
                style: {},
                children: [],
                classList: { add() {}, remove() {}, toggle() {} },
                contains: () => true,
                appendChild(child) { this.children.push(child); },
                querySelector: () => null
            });
        }
        return nodes.get(id);
    };
    const listeners = {};
    const document = {
        getElementById: node,
        querySelectorAll: () => [],
        createElement: () => ({ className: '', textContent: '', remove() {} }),
        addEventListener: (type, fn) => { listeners[type] = fn; }
    };
    return { node, listeners, document };
}

test('el controlador pinta el estado recibido y solo envía intenciones al servidor', async () => {
    const dom = fakeDom();
    const handlers = {};
    const emitted = [];
    const socket = {
        on: (event, fn) => { handlers[event] = fn; },
        emit: (event, payload, ack) => {
            emitted.push({ event, payload });
            if (typeof ack === 'function') ack({ ok: true });
        }
    };
    const app = { currentRoom: 'perfilia', showScreen() {} };
    const window = {
        app,
        PerfiliaView: View,
        addEventListener() {},
        matchMedia: () => ({ matches: false })
    };
    const context = {
        window, app, socket, document: dom.document,
        localStorage: { getItem: () => null, setItem() {} },
        navigator: {},
        confirm: () => true,
        alert() {},
        setTimeout: () => 0,
        setInterval: () => 0,
        Date, Math, Number, String, Map, Set, Promise, JSON, Object, Array
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'perfilia.js'), 'utf8'), context);
    assert.equal(typeof app.perfilia.init, 'function');

    const answers = { A: 'a', B: 'b', C: 'c', D: EVIL };
    handlers['perfilia:state']({
        roomId: 'SALA',
        phase: 'PLAYING',
        serverNow: Date.now(),
        me: { id: 'p2', name: 'dos', isHost: false },
        players: [],
        settings: { answerSeconds: 45 },
        game: {
            phase: 'ANSWERING',
            round: 1,
            maxRounds: 30,
            trackLength: 24,
            redLine: { name: 'LA LÍNEA ROJA', start: 14, last: 16, end: 17 },
            settings: { answerSeconds: 45 },
            players: [
                { id: 'p1', name: EVIL, position: 0, turnOrder: 0, connected: true, isProtagonist: true, hasAnswered: false },
                { id: 'p2', name: 'dos', position: 0, turnOrder: 1, connected: true, isProtagonist: false, hasAnswered: false }
            ],
            current: {
                protagonistId: 'p1', category: 'casual', deadline: Date.now() + 30_000, myRole: 'guesser', myAnswer: null,
                canUseJoker: false, card: { id: 'pc-001', intensity: 1, prompt: EVIL, answers }
            }
        }
    });

    const main = dom.node('pfMain').innerHTML;
    assert.match(main, /¿Qué elegirá/);
    assert.ok(!main.includes(EVIL), 'nada sin escapar en el DOM');
    assert.ok(!dom.node('pfPlayersWrap').innerHTML.includes(EVIL));

    const click = async dataset => {
        const button = { dataset, disabled: false };
        await dom.listeners.click({ target: { closest: () => button } });
        return button;
    };

    await click({ pfAction: 'pick', option: 'B' });
    assert.equal(emitted.filter(item => item.event === 'perfilia:action').length, 0, 'elegir no envía nada todavía');
    assert.match(dom.node('pfMain').innerHTML, /Confirmar B/);

    await click({ pfAction: 'confirm' });
    const sent = emitted.filter(item => item.event === 'perfilia:action');
    assert.deepEqual(JSON.parse(JSON.stringify(sent[0].payload)), { option: 'B', type: 'answer' });

    await click({ pfAction: 'brick', target: 'p1' });
    assert.deepEqual(JSON.parse(JSON.stringify(emitted.at(-1).payload)), { targetId: 'p1', type: 'brick' });

    // Otra sala activa: el cliente ignora los estados de PERFILIA.
    app.currentRoom = 'torres';
    const before = dom.node('pfMain').innerHTML;
    handlers['perfilia:state']({ phase: 'LOBBY', players: [], settings: {}, limits: { min: 3, max: 8 }, me: {} });
    assert.equal(dom.node('pfMain').innerHTML, before);
});
