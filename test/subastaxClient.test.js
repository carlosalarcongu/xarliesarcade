'use strict';

// SUBASTAX · etapa 6: la vista (public/js/subastax-view.js) es pura y se
// prueba en Node con estados reales del motor: pantallas, escapado del
// texto, atriles con 20 monedas y privacidad de UNICELULAR en el HTML.

const test = require('node:test');
const assert = require('node:assert/strict');

const View = require('../public/js/subastax-view');
const Engine = require('../lib/subastax/engine');
const { resolveTheme, themeOptions, RULES } = require('../lib/subastax/rules');

const OPTIONS = {
    modes: [{ id: 'multi', label: 'MULTIJUGADOR' }, { id: 'unicelular', label: 'UNICELULAR' }],
    auctions: { min: 8, max: 20 },
    themes: themeOptions(),
    minDeckSize: 20,
    minPlayers: 2,
    maxPlayers: 6,
    startingCoins: 20,
    freeLabelMaxLength: 40
};

function seeded(seed = 5) {
    let value = seed;
    return () => {
        value = (value * 16807) % 2147483647;
        return (value - 1) / 2147483646;
    };
}

function newGame(mode = 'multi', names = ['Ana', 'Beto', '<b>Eva</b>']) {
    return Engine.createGame({
        players: names.map((name, i) => ({ id: `p${i + 1}`, name })),
        mode,
        theme: resolveTheme('coches').theme,
        auctions: 8,
        random: seeded()
    });
}

function wrap(game, viewerId, { host = true, mode = 'multi' } = {}) {
    return {
        roomId: 'LISBOA',
        phase: game ? (game.phase === 'FINISHED' ? 'FINISHED' : 'PLAYING') : 'LOBBY',
        me: { id: viewerId, name: viewerId, isHost: host },
        settings: { mode, auctions: 10, themeId: 'coches', freeLabel: '', freeItems: '', theme: { label: 'Coches', icon: '🚗', color: '#b23a3a' }, themeReady: true, themeError: null },
        options: OPTIONS,
        players: [{ id: 'p1', name: 'Ana', connected: true, isHost: true }],
        localPlayers: [],
        participants: [{ id: 'p1', name: 'Ana', hostSeat: mode === 'unicelular' }, { id: 'p2', name: 'Beto' }],
        rewardNote: 'nota',
        rewards: [],
        game: game ? Engine.getView(game, mode === 'unicelular' ? null : viewerId) : null
    };
}

test('pantallas según la fase', () => {
    assert.equal(View.screenOf(wrap(null, 'p1')), 'lobby');
    const game = newGame();
    assert.equal(View.screenOf(wrap(game, 'p1')), 'table');
    const uni = newGame('unicelular');
    assert.equal(View.screenOf(wrap(uni, null, { mode: 'unicelular' }), { actingId: 'p2' }), 'uni-bid');
    assert.equal(View.screenOf(wrap(uni, null, { mode: 'unicelular' }), { saved: true }), 'uni-saved');
});

test('lobby: todas las temáticas, LIBRE y el número de subastas', () => {
    const html = View.renderLobby(wrap(null, 'p1'));
    for (const theme of OPTIONS.themes) assert.ok(html.includes(theme.label.replace(/&/g, '&amp;')), theme.label);
    assert.match(html, /data-key="auctions" data-value="9"/);
    assert.match(html, /Empezar la subasta/);
    const libre = wrap(null, 'p1');
    libre.settings.themeId = 'libre';
    libre.settings.themeReady = false;
    libre.settings.freeItemCount = 3;
    assert.match(View.renderLobby(libre), /3 \/ 20 artículos/);
    assert.match(View.renderLobby(libre), /Empezar la subasta<\/button>/);
    assert.match(View.renderLobby(libre), /data-sx-action="start" disabled/);
});

test('mesa: carta, mazo, 20 monedas por atril, nombres escapados y puja propia', () => {
    const game = newGame();
    const html = View.renderTable(wrap(game, 'p1'), { local: { amount: 3 } });
    assert.ok(html.includes(game.auction.card.name));
    assert.match(html, /<strong>7<\/strong> en el mazo/);
    assert.equal((html.match(/class="sx-coin" style/g) || []).length, 60, '3 atriles × 20 monedas');
    assert.doesNotMatch(html, /<b>Eva<\/b>/);
    assert.match(html, /&lt;b&gt;Eva&lt;\/b&gt;/);
    assert.match(html, /Confirmar puja de 3/);

    Engine.submitBid(game, 'p1', 3);
    const after = View.renderTable(wrap(game, 'p1'));
    assert.match(after, /Tu puja: <b>3 monedas/);
    assert.doesNotMatch(View.renderTable(wrap(game, 'p2', { host: false })), /3 monedas/, 'otro jugador no la ve');
});

test('revelación, adjudicación y monedas gastadas en el atril', () => {
    const game = newGame();
    Engine.submitBid(game, 'p1', 5);
    Engine.submitBid(game, 'p2', 2);
    Engine.submitBid(game, 'p3', 0);
    Engine.reveal(game);
    let html = View.renderTable(wrap(game, 'p1'));
    assert.match(html, /Confirmar adjudicación/);
    assert.match(html, /Puja más alta:/);
    Engine.confirm(game);
    html = View.renderTable(wrap(game, 'p1'), { spentAnim: { p1: 5 } });
    assert.match(html, /is-sold/);
    assert.equal((html.match(/is-leaving/g) || []).length, 5, 'animación de 5 monedas');
    assert.match(html, /Siguiente artículo/);
});

test('UNICELULAR: el móvil nunca muestra pujas ajenas y la pantalla privada pide confirmación', () => {
    const game = newGame('unicelular');
    Engine.submitBid(game, 'p1', 9);
    const state = wrap(game, null, { mode: 'unicelular' });
    const table = View.renderTable(state);
    assert.doesNotMatch(table, /9 monedas|Tu puja/);
    assert.match(table, /Pasad el móvil/);
    assert.match(table, /data-player="p1" disabled/);
    const gate = View.renderUniBid(state, { actingId: 'p2' });
    assert.match(gate, /Turno de Beto/);
    assert.doesNotMatch(gate, /Confirmar puja/);
    const open = View.renderUniBid(state, { actingId: 'p2', confirmed: true, amount: 4 });
    assert.match(open, /Confirmar puja de 4/);
    assert.doesNotMatch(open, /\b9\b monedas/);
    assert.match(View.renderUniSaved(), /Pasa el móvil/);
});

test('final: colecciones y curiosidades sin podio ni ganador', () => {
    const game = newGame();
    for (let i = 0; i < 8; i += 1) {
        Engine.submitBid(game, 'p1', i < 2 ? 3 : 0);
        Engine.submitBid(game, 'p2', 0);
        Engine.submitBid(game, 'p3', i === 4 ? 7 : 0);
        Engine.reveal(game);
        Engine.confirm(game);
        Engine.next(game);
    }
    const state = wrap(game, 'p1');
    state.rewards = [{ player: 'Ana', points: 5 }];
    const html = View.renderFinal(state);
    assert.match(html, /Colecciones finales/);
    assert.match(html, /no hay ganador/);
    assert.match(html, /Mayor inversión/);
    assert.match(html, /Ana<\/b> \+5/);
    assert.doesNotMatch(html, /podio|primer puesto|🥇|🏆/i);
    assert.equal(RULES.startingCoins, 20);
});
