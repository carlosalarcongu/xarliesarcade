'use strict';

// A-X-F · etapa 6: la vista (public/js/axf-view.js) es pura y se prueba en
// Node con estados reales del motor: pantalla correcta, escapado del texto de
// los jugadores, abanico 1-10 y privacidad de UNIMÓVIL en el HTML.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const View = require('../public/js/axf-view');
const Engine = require('../lib/axf/engine');
const { CATEGORIES, resolveCategory } = require('../lib/axf/rules');

function seeded(seed = 11) {
    let value = seed;
    return () => {
        value = (value * 16807) % 2147483647;
        return value / 2147483647;
    };
}

const OPTIONS = {
    modes: [{ id: 'multi', label: 'MULTIJUGADOR' }, { id: 'unimovil', label: 'UNIMÓVIL' }],
    rounds: { min: 1, max: 5 },
    categories: CATEGORIES,
    freeCategoryMaxLength: 40,
    maxPlayers: 12
};

function wrap(game, viewerId, extra = {}) {
    return {
        roomId: 'LISBOA',
        phase: game ? (game.phase === 'FINISHED' ? 'FINISHED' : 'PLAYING') : 'LOBBY',
        me: { id: viewerId, name: viewerId, isHost: viewerId === 'a' },
        settings: { mode: 'multi', rounds: 2, categoryId: 'comida', freeText: '', category: resolveCategory('comida').value },
        options: OPTIONS,
        players: [],
        localPlayers: [],
        participantCount: 3,
        rewarded: true,
        rewards: [],
        game,
        ...extra
    };
}

function multiGame(names = ['Ana', 'Beto', 'Carla']) {
    const players = names.map((name, index) => ({ id: 'abcdefgh'[index], name }));
    return Engine.createGame({ players, mode: 'multi', rounds: 1, category: resolveCategory('comida').value, random: seeded() });
}

test('el abanico tiene diez varillas del 1 al 10 con colores distintos y la selección marcada', () => {
    const html = View.renderFan({ selected: 7 });
    const notes = [...html.matchAll(/data-note="(\d+)"/g)].map(match => Number(match[1]));
    assert.deepEqual(notes, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal((html.match(/is-selected/g) || []).length, 1);
    assert.match(html, /aria-label="Nota 7" aria-pressed="true"/);
    const colors = View.NOTE_COLORS.slice(1).map(color => color.bg);
    assert.equal(new Set(colors).size, 10);
    // Rojo al principio y turquesa/azul al final.
    assert.equal(colors[0], '#d7263d');
    assert.match(View.renderFan({ locked: true }), /disabled/);
});

test('cada pantalla del multijugador según quién mira', () => {
    const game = multiGame();
    assert.equal(View.screenOf(wrap(Engine.getView(game, 'a'), 'a')), 'waiting');
    Engine.startTurn(game, { random: seeded(3) });
    const turn = Engine.currentTurn(game);
    const [g1, g2] = ['a', 'b', 'c'].filter(id => id !== turn.protagonistId);

    const protagonist = wrap(Engine.getView(game, turn.protagonistId), turn.protagonistId);
    assert.equal(View.screenOf(protagonist), 'protagonist');
    // Tapada hasta que la toca.
    assert.doesNotMatch(View.renderProtagonist(protagonist, { shown: false }), new RegExp(`axf-notecard__num">${turn.note}<`));
    assert.match(View.renderProtagonist(protagonist, { shown: true }), new RegExp(`axf-notecard__num">${turn.note}<`));

    const guesser = wrap(Engine.getView(game, g1), g1);
    assert.equal(View.screenOf(guesser), 'guess');
    assert.match(View.renderGuess(guesser, { selection: null }), /data-axf-action="sendPrediction" disabled/);

    Engine.submitPrediction(game, g1, 4);
    const sent = wrap(Engine.getView(game, g1), g1);
    assert.equal(View.screenOf(sent), 'watch');
    assert.match(View.renderWatch(sent), /Enviada y bloqueada/);

    Engine.submitPrediction(game, g2, 9);
    Engine.reveal(game);
    const reveal = wrap(Engine.getView(game, g1), g1);
    assert.equal(View.screenOf(reveal), 'reveal');
    const html = View.renderReveal(reveal);
    assert.match(html, new RegExp(`axf-bignote[^>]*><strong>${turn.note}</strong>`));
    assert.equal((html.match(/class="axf-dot"/g) || []).length, 2);
});

test('los controles del anfitrión cambian con la fase y solo los ve el anfitrión', () => {
    const game = multiGame();
    assert.match(View.renderHostBar(wrap(Engine.getView(game, 'a'), 'a')), /data-axf-action="startTurn"/);
    assert.equal(View.renderHostBar(wrap(Engine.getView(game, 'b'), 'b')), '');
    Engine.startTurn(game, { random: seeded() });
    assert.match(View.renderHostBar(wrap(Engine.getView(game, 'a'), 'a')), /data-axf-action="reveal"\s+disabled/);
    for (const id of Engine.guesserIds(game)) Engine.submitPrediction(game, id, 5);
    assert.doesNotMatch(View.renderHostBar(wrap(Engine.getView(game, 'a'), 'a')), /data-axf-action="reveal"\s+disabled/);
});

test('el texto de jugadores y de la categoría LIBRE se escapa', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const game = multiGame([evil, 'Beto', 'Carla']);
    Engine.startTurn(game, { random: seeded() });
    for (const id of Engine.guesserIds(game)) Engine.submitPrediction(game, id, 5);
    Engine.reveal(game);
    Engine.nextTurn(game);
    while (game.phase !== 'FINISHED') {
        Engine.startTurn(game, { random: seeded() });
        for (const id of Engine.guesserIds(game)) Engine.submitPrediction(game, id, 5);
        Engine.reveal(game);
        Engine.nextTurn(game);
    }
    const final = wrap(Engine.getView(game, 'a'), 'a');
    const html = View.renderFinal(final) + View.renderTop(final);
    assert.doesNotMatch(html, /<img src=x/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);

    const category = { id: 'libre', label: '"><b>x</b>', emoji: '✍️', free: true };
    const lobby = wrap(null, 'a', { settings: { mode: 'multi', rounds: 2, categoryId: 'libre', freeText: category.label, category } });
    const lobbyHtml = View.renderLobby(lobby);
    assert.doesNotMatch(lobbyHtml, /<b>x<\/b>/);
    assert.match(lobbyHtml, /value="&quot;&gt;&lt;b&gt;x&lt;\/b&gt;"/);
});

test('lobby: modalidad, categorías, LIBRE, rondas y aviso de Xarcoins', () => {
    const host = View.renderLobby(wrap(null, 'a'));
    assert.equal((host.match(/data-axf-action="category"/g) || []).length, 15);
    assert.match(host, /Da Xarcoins/);
    assert.match(host, /data-axf-action="start"/);
    assert.ok(host.indexOf('axf-hero') > host.indexOf('data-axf-action="start"'), 'la explicación va debajo de la configuración');
    assert.doesNotMatch(host, /data-axf-form="free"/);
    assert.match(View.renderLobby(wrap(null, 'a'), { freeOpen: true }), /data-axf-form="free"/);

    const guest = View.renderLobby(wrap(null, 'b'));
    assert.doesNotMatch(guest, /data-axf-action="start"/);
    assert.match(guest, /data-axf-action="category" data-category="musica" aria-pressed="false" disabled/);

    const uni = View.renderLobby(wrap(null, 'a', {
        settings: { mode: 'unimovil', rounds: 2, categoryId: 'comida', freeText: '', category: resolveCategory('comida').value },
        localPlayers: [{ id: 'L:1', name: 'Ana' }],
        rewarded: false,
        participantCount: 1
    }));
    assert.match(uni, /UNIMÓVIL no da Xarcoins/);
    assert.match(uni, /data-axf-form="addLocal"/);
    assert.match(uni, /modo práctica/);
});

test('UNIMÓVIL: la nota solo aparece en su pantalla y ninguna predicción antes de revelar', () => {
    const players = [{ id: 'L:1', name: 'Ana' }, { id: 'L:2', name: 'Beto' }, { id: 'L:3', name: 'Carla' }];
    const game = Engine.createGame({ players, mode: 'unimovil', rounds: 1, category: resolveCategory('animales').value, random: seeded(5) });
    Engine.startTurn(game, { random: seeded(9) });
    const turn = Engine.currentTurn(game);
    const note = turn.note;
    const state = () => wrap(Engine.getView(game, null), 'a', { settings: { mode: 'unimovil' }, rewarded: false });
    const noteInHtml = html => new RegExp(`axf-notecard__num">${note}<`).test(html);

    assert.equal(state().game.turn.note, null, 'el estado común no lleva la nota');
    assert.equal(View.screenOf(state()), 'uni-pass');
    assert.equal(noteInHtml(View.renderUniPass(state())), false);
    assert.equal(View.screenOf(state(), { peek: { note } }), 'uni-note');
    assert.equal(noteInHtml(View.renderUniNote(state(), { note })), true);

    Engine.confirmIntervention(game, turn.protagonistId);
    // Al ocultarla, aunque el móvil la recordara, la pantalla ya no es la de la nota.
    assert.equal(View.screenOf(state(), { peek: { note } }), 'uni-pick');
    const [g1, g2] = Engine.guesserIds(game);
    assert.equal(View.screenOf(state(), { actingId: g1 }), 'uni-guess');
    const guessHtml = View.renderUniGuess(state(), { actingId: g1, selection: 6 });
    assert.equal(noteInHtml(guessHtml), false);

    Engine.submitPrediction(game, g1, 6);
    assert.equal(View.screenOf(state(), { saved: true }), 'uni-saved');
    const saved = View.renderUniSaved();
    assert.doesNotMatch(saved, /\b6\b/, 'la predicción guardada no se vuelve a mostrar');
    const pick = View.renderUniPick(state());
    assert.match(pick, /Ya han respondido/);
    assert.equal(noteInHtml(pick), false);
    // Las predicciones no llegan en el estado hasta revelar.
    assert.doesNotMatch(JSON.stringify(state()), /"value":6/);

    Engine.submitPrediction(game, g2, 2);
    Engine.reveal(game);
    assert.equal(View.screenOf(state()), 'reveal');
});

test('práctica individual: solo la nota, sin abanico ni predicciones', () => {
    const game = Engine.createGame({ players: [{ id: 'a', name: 'Ana' }], mode: 'multi', rounds: 2, category: resolveCategory('musica').value, random: seeded() });
    Engine.startTurn(game, { random: seeded() });
    const state = wrap(Engine.getView(game, 'a'), 'a', { rewarded: false });
    assert.equal(View.screenOf(state), 'practice');
    const html = View.renderPractice(state, { shown: true });
    assert.match(html, /sin Xarcoins/);
    assert.match(html, /Otra nota/);
    assert.doesNotMatch(html, /axf-fan/);
});

test('final: clasificación, ganador destacado, estadísticas y Xarcoins', () => {
    const game = multiGame();
    let index = 0;
    while (game.phase !== 'FINISHED') {
        Engine.startTurn(game, { random: seeded(20 + index++) });
        for (const id of Engine.guesserIds(game)) Engine.submitPrediction(game, id, id === 'b' ? Engine.currentTurn(game).note : 1);
        Engine.reveal(game);
        Engine.nextTurn(game);
    }
    const html = View.renderFinal(wrap(Engine.getView(game, 'a'), 'a', { rewards: [{ player: 'Beto', points: 10 }] }));
    assert.match(html, /class="is-winner"/);
    assert.match(html, /\+10 🪙/);
    for (const label of ['Nota media asignada', 'Nota media percibida', 'Error medio al transmitir', 'Predicciones exactas', 'Mejor turno']) {
        assert.match(html, new RegExp(label));
    }
    assert.match(html, /data-axf-action="rematch"/);
    assert.equal(View.formatNumber(2.5, 2), '2,50');
    assert.equal(View.formatNumber(6, 2), '6');
});

test('el controlador nunca guarda la nota en el DOM al pasar el móvil y la vista no toca la red', () => {
    const client = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'axf.js'), 'utf8');
    assert.match(client, /case 'hideNote': \{\s+axf\.peek = null;\s+wipe\(\);/);
    assert.match(client, /reply\.ok && axf\.actingId[\s\S]{0,120}axf\.selection = null;\s+wipe\(\);/);
    const view = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'axf-view.js'), 'utf8');
    assert.doesNotMatch(view, /document\.|socket|localStorage|innerHTML/);
});
