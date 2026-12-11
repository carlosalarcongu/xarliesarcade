'use strict';

// SUBASTAX · etapa 6: la vista (public/js/subastax-view.js) es pura y se
// prueba en Node con estados reales del motor: pantallas, escapado del
// texto, atriles con 20 monedas, puja en directo y asignación de UNICELULAR.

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
    assert.equal(View.screenOf(wrap(newGame(), 'p1')), 'table');
    assert.equal(View.screenOf(wrap(newGame('unicelular'), null, { mode: 'unicelular' })), 'table');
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

test('mesa: carta, mazo, 20 monedas por atril, nombres escapados y botones de subir', () => {
    const game = newGame();
    const html = View.renderTable(wrap(game, 'p1'));
    assert.ok(html.includes(game.auction.card.name));
    assert.match(html, /<strong>7<\/strong> en el mazo/);
    assert.equal((html.match(/class="sx-coin" style/g) || []).length, 60, '3 atriles × 20 monedas');
    assert.doesNotMatch(html, /<b>Eva<\/b>/);
    assert.match(html, /&lt;b&gt;Eva&lt;\/b&gt;/);
    assert.match(html, /Sin pujas/);
    assert.match(html, /sx-raise__main" data-sx-action="raise" data-step="1" data-expected="0"/);
    for (const step of [2, 3, 4]) assert.match(html, new RegExp(`data-step="${step}" data-expected="0">\\+${step}`));
    assert.match(html, /Cerrar sin pujas/);
});

test('la puja actual se ve en directo y quien la lleva no puede subirla', () => {
    const game = newGame();
    Engine.raise(game, 'p2', 3);
    const other = View.renderTable(wrap(game, 'p1'));
    assert.match(other, /sx-live__amount">3 /);
    assert.match(other, /<strong>Beto<\/strong>/);
    assert.match(other, /Pujar 4 /);
    assert.match(other, /Adjudicar a Beto por 3/);
    const leader = View.renderTable(wrap(game, 'p2', { host: false }));
    assert.match(leader, /La llevas tú/);
    assert.match(leader, /data-step="1" data-expected="3" disabled/);
    assert.doesNotMatch(leader, /Adjudicar a/, 'solo el anfitrión cierra');
});

test('adjudicación: sello de vendido y monedas que se van del atril', () => {
    const game = newGame();
    Engine.raise(game, 'p2', 4);
    Engine.raise(game, 'p1', 1);
    Engine.close(game);
    const html = View.renderTable(wrap(game, 'p1'), { spentAnim: { p1: 5 } });
    assert.match(html, /is-sold/);
    assert.match(html, /🔨 Adjudicada/);
    assert.equal((html.match(/is-leaving/g) || []).length, 5, 'animación de 5 monedas');
    assert.match(html, /Siguiente artículo/);
});

test('UNICELULAR: sin botones de subir; el anfitrión elige ganador y precio', () => {
    const game = newGame('unicelular');
    const state = wrap(game, null, { mode: 'unicelular' });
    let html = View.renderTable(state);
    assert.doesNotMatch(html, /data-sx-action="raise"/);
    assert.match(html, /Pujad en voz alta/);
    assert.match(html, /data-sx-action="pickWinner" data-player="p2"/);
    assert.match(html, /sin adjudicar/);
    html = View.renderTable(state, { local: { assignId: 'p2', price: 6 } });
    assert.match(html, /Adjudicar a Beto por 6/);
    const guest = wrap(game, null, { mode: 'unicelular', host: false });
    assert.doesNotMatch(View.renderTable(guest), /pickWinner/);
});

test('final: colecciones y curiosidades sin podio ni ganador', () => {
    const game = newGame();
    for (let i = 0; i < 8; i += 1) {
        if (i < 2) Engine.raise(game, 'p1', 3);
        if (i === 4) { Engine.raise(game, 'p3', 4); Engine.raise(game, 'p2', 1); Engine.raise(game, 'p3', 2); }
        Engine.close(game);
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
