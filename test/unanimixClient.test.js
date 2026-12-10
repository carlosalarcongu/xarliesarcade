'use strict';

// UNANIMIX · etapa 4: la vista convierte el estado en HTML sin ejecutar
// nada de lo que escriben los jugadores, y muestra solo lo que llega.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const View = require('../public/js/unanimix-view.js');
const Engine = require('../lib/unanimix/engine');

const EVIL = '<img src=x onerror=alert(1)>';

function lobbyState(overrides = {}) {
    return {
        roomId: 'MADRID',
        phase: 'LOBBY',
        me: { id: 'p1', name: 'Ana', isHost: true, canManage: true, inGame: false },
        limits: { min: 3, max: 8 },
        settings: { rounds: 8, answerSeconds: 90 },
        options: { rounds: [5, 8, 10], answerSeconds: [60, 90, 120] },
        deck: { total: 55, remaining: 55, cycle: 1 },
        gamesPlayed: 0,
        players: [
            { id: 'p1', name: 'Ana', connected: true, isHost: true },
            { id: 'p2', name: EVIL, connected: true, isHost: false }
        ],
        breakEndsAt: null,
        waiting: false,
        game: null,
        ...overrides
    };
}

// Estado real a partir del motor, como lo construye el servidor.
function gameState(viewerId, game, extra = {}) {
    const players = game.order.map(id => ({ id, name: game.players[id].name, connected: true, isHost: id === 'p1', inGame: true, ready: false, rematch: false }));
    return {
        ...lobbyState(),
        phase: game.phase === 'FINISHED' ? 'FINISHED' : 'PLAYING',
        me: { id: viewerId, name: game.players[viewerId].name, isHost: viewerId === 'p1', canManage: viewerId === 'p1', inGame: true },
        players,
        breakEndsAt: Date.now() + 30_000,
        game: Engine.getView(game, viewerId),
        ...extra
    };
}

function newGame() {
    const game = Engine.createGame({
        players: [{ id: 'p1', name: 'Ana' }, { id: 'p2', name: EVIL }, { id: 'p3', name: 'Lu' }],
        settings: { rounds: 5 }
    });
    Engine.startNextRound(game, { now: Date.now() });
    return game;
}

const words = prefix => Array.from({ length: 8 }, (_, i) => `${prefix}${'abcdefgh'[i]}`);

test('el lobby muestra nombre, explicación, jugadores, código y configuración, y escapa nombres', () => {
    const html = View.renderLobby(lobbyState());
    assert.ok(!html.includes(EVIL));
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
    assert.match(html, /conecta mejor/);
    assert.match(html, /8 palabras/);
    assert.match(html, /MADRID/);
    assert.match(html, /2\/8/);
    assert.match(html, /data-ux-action="start" disabled/, 'con 2 jugadores no se puede empezar');
    assert.match(html, /data-key="rounds" data-value="5"/);
    assert.match(html, /Esperando…/, 'hueco para el tercer jugador');
    assert.ok(html.indexOf('conecta mejor') > html.indexOf('data-ux-action="start"'), 'la explicación va debajo de la configuración');
    assert.ok(html.indexOf('ux-steps') > html.indexOf('data-key="rounds"'));
    const guest = View.renderLobby(lobbyState({ me: { id: 'p2', canManage: false } }));
    assert.ok(!guest.includes('data-ux-action="start"'));
    assert.ok(!guest.includes('data-ux-action="kick"'));
    assert.match(guest, /disabled>5 rondas/);
});

test('la ronda: tema grande, temporizador, ocho campos numerados y contador', () => {
    const game = newGame();
    const state = gameState('p1', game);
    assert.equal(View.screenOf(state), 'round');
    const html = View.renderRoundStage(state, { draft: ['Sol', '', '', '', '', '', '', ''] });
    assert.equal((html.match(/data-ux-index=/g) || []).length, 8);
    assert.match(html, /class="ux-card__theme"/);
    assert.match(html, /ux-timer/);
    assert.match(html, /data-ux-left/);
    assert.match(html, /maxlength="24"/);
    assert.match(html, /enterkeyhint="done"/);
    assert.match(html, /value="Sol"/);
});

test('un borrador hostil se pinta como texto dentro del campo', () => {
    const game = newGame();
    const html = View.renderFields(gameState('p1', game), { draft: [`"><script>alert(1)</script>`, '', '', '', '', '', '', ''] });
    assert.ok(!html.includes('<script>'));
    assert.match(html, /value="&quot;&gt;&lt;script&gt;/);
});

test('tras enviar, los campos se bloquean y muestran tus palabras', () => {
    const game = newGame();
    Engine.submitWords(game, 'p1', words('w'), Date.now());
    const html = View.renderFields(gameState('p1', game));
    assert.match(html, /Palabras enviadas/);
    assert.ok(!html.includes('data-ux-index'));
    assert.match(html, /wa/);
});

test('el estado de la ronda muestra quién ha enviado pero no sus palabras', () => {
    const game = newGame();
    Engine.submitWords(game, 'p2', words('secreto'), Date.now());
    const state = gameState('p3', game);
    const html = View.renderRoundStatus(state) + View.renderRoundStage(state);
    assert.ok(!html.includes('secretoa'));
    assert.match(html, /<strong>1<\/strong>\/3 han enviado/);
    assert.ok(!JSON.stringify(state).includes('secretoa'));
});

test('avisos locales: vacíos, repetidos (con tildes y mayúsculas) y demasiado largos', () => {
    const errors = View.localErrors(['Música', 'MUSICA', '', 'x'.repeat(30), 'a<b', 'ok', 'bien', 'sol']);
    assert.deepEqual(Object.keys(errors).map(Number), [1, 2, 3, 4]);
    assert.match(errors[1], /Repetida/);
    assert.equal(View.normalizeKey('Música!'), 'musica');
    assert.equal(View.normalizeKey('año'), 'año');
    assert.equal(View.filledCount(['a', ' ', '', 'b']), 2);
});

test('la revelación agrupa coincidencias, destaca el UNANIMIX y escapa palabras', () => {
    const game = newGame();
    Engine.submitWords(game, 'p1', ['Playa', '<b>x</b>'.replace(/[<>/]/g, '') + 'y', ...words('a').slice(2)], Date.now());
    Engine.submitWords(game, 'p2', ['playa', 'Sol', ...words('b').slice(2)], Date.now());
    Engine.submitWords(game, 'p3', ['PLAYA', 'sol', ...words('c').slice(2)], Date.now());
    Engine.closeRound(game, { reason: 'complete' });
    const state = gameState('p2', game);
    assert.equal(View.screenOf(state), 'reveal');
    const html = View.renderReveal(state);
    assert.match(html, /ux-bubble--unanimix/);
    assert.match(html, /¡UNANIMIX!/);
    assert.match(html, /×3/);
    assert.match(html, /×2/);
    assert.match(html, /Palabras solitarias/);
    assert.match(html, /Tus palabras/);
    assert.match(html, /Clasificación provisional/);
    assert.ok(!html.includes(EVIL), 'el nombre hostil va escapado');
    assert.match(html, /\+3 <small>pts<\/small>/, 'p2: playa +2 y sol +1');
    const bar = View.renderBreak(state);
    assert.match(bar, /data-ux-action="ready"/);
    assert.match(bar, /ux-countdown/);
});

test('la pantalla final: ganador, podio, clasificación, estadísticas, rondas y revancha', () => {
    const game = newGame();
    Engine.submitWords(game, 'p1', ['Playa', ...words('a').slice(1)], Date.now());
    Engine.submitWords(game, 'p2', ['playa', ...words('b').slice(1)], Date.now());
    Engine.closeRound(game, { reason: 'timeout' });
    Engine.finishGame(game, 'rounds');
    const state = gameState('p3', game);
    assert.equal(View.screenOf(state), 'final');
    const html = View.renderFinal(state);
    assert.match(html, /¡Empate!/);
    assert.ok(!html.includes(EVIL));
    assert.match(html, /ux-podium/);
    assert.match(html, /Clasificación final/);
    assert.match(html, /Estadísticas/);
    assert.match(html, /Ronda 1/);
    const rematch = View.renderRematch(state);
    assert.match(rematch, /Me apunto a la revancha/);
    const hostRematch = View.renderRematch(gameState('p1', game));
    assert.match(hostRematch, /Empezar revancha/);
});

test('reloj con la hora del servidor y duración estimada', () => {
    assert.equal(View.remainingMs(10_000, 2_000, 5_000), 3_000);
    assert.equal(View.remainingMs(1_000, 0, 5_000), 0);
    assert.equal(View.formatSeconds(1_001), '2');
    assert.ok(View.estimateMinutes({ rounds: 8, answerSeconds: 90 }) >= 15);
    assert.ok(View.estimateMinutes({ rounds: 8, answerSeconds: 90 }) <= 25);
});

test('el controlador solo pinta HTML de la vista y escapa el código de sala', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'unanimix.js'), 'utf8');
    const assignments = source.match(/innerHTML\s*=\s*[^;]+;/g) || [];
    for (const line of assignments) assert.match(line, /View\.|html;/, line);
    assert.match(source, /View\.escapeHtml\(state\.roomId\)/);
    assert.match(source, /textContent = message/);
    assert.ok(!/eval\(|new Function/.test(source));
});
