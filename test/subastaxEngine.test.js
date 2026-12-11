'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { THEMES } = require('../lib/subastax/catalog');
const { RULES, resolveTheme, parseFreeItems, FREE_THEME_ID, normalizeAuctions } = require('../lib/subastax/rules');
const Engine = require('../lib/subastax/engine');

const P = n => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Jugador ${i + 1}` }));
const theme = id => resolveTheme(id).theme;

function seeded(seed = 1) {
    let value = seed;
    return () => {
        value = (value * 16807) % 2147483647;
        return (value - 1) / 2147483646;
    };
}

function game(options = {}) {
    return Engine.createGame({ players: P(3), theme: theme('coches'), auctions: 8, random: seeded(7), ...options });
}

// --- Catálogo --------------------------------------------------------------------------

test('hay al menos 15 temáticas y cada una tiene 20 artículos únicos o más', () => {
    const required = ['mus', 'goles', 'coches', 'asignaturas', 'animales', 'comidas', 'bebidas', 'deportes',
        'peliculas', 'instrumentos', 'profesiones', 'destinos', 'objetos', 'famosos', 'videojuegos'];
    assert.deepEqual(THEMES.map(item => item.id).sort(), [...required].sort());
    for (const item of THEMES) {
        assert.ok(item.cards.length >= RULES.minDeckSize, `${item.id}: ${item.cards.length}`);
        assert.equal(new Set(item.cards.map(card => card.id)).size, item.cards.length, `${item.id}: ids repetidos`);
        assert.equal(new Set(item.cards.map(card => card.name.toLowerCase())).size, item.cards.length, `${item.id}: nombres repetidos`);
        for (const card of item.cards) {
            assert.equal(card.categoryId, item.id);
            assert.ok(card.id.startsWith(`${item.id}:`));
            assert.ok(card.name && card.icon);
        }
    }
});

test('el mazo de la partida sale solo de la temática elegida y en orden aleatorio', () => {
    for (const item of THEMES) {
        const g = Engine.createGame({ players: P(2), theme: theme(item.id), auctions: 20, random: seeded(3) });
        assert.equal(g.drawPile.length, 20);
        assert.ok(g.drawPile.every(card => card.categoryId === item.id), item.id);
        assert.equal(new Set(g.drawPile.map(card => card.id)).size, 20, 'sin repeticiones');
    }
    const a = game({ random: seeded(1) }).drawPile.map(card => card.id).join();
    const b = game({ random: seeded(2) }).drawPile.map(card => card.id).join();
    assert.notEqual(a, b, 'el barajado cambia el orden');
});

test('una carta ajena a la temática impide crear la partida', () => {
    const coches = theme('coches');
    const intruso = { ...coches, cards: [...coches.cards, theme('animales').cards[0]] };
    assert.throws(() => game({ theme: intruso }), { code: 'invalid_deck' });
});

test('LIBRE: una sola temática con al menos 20 artículos escritos por el anfitrión', () => {
    const items = Array.from({ length: 19 }, (_, i) => `Artículo ${i + 1}`);
    let resolved = resolveTheme(FREE_THEME_ID, { label: 'Quesos', items: items.join('\n') });
    assert.equal(resolved.ok, false);
    assert.match(resolved.error, /19/);

    resolved = resolveTheme(FREE_THEME_ID, { label: 'Quesos', items: [...items, 'Artículo 1', 'artículo 1'].join('\n') });
    assert.equal(resolved.ok, false, 'los repetidos no cuentan');

    resolved = resolveTheme(FREE_THEME_ID, { label: 'Quesos', items: [...items, 'Manchego'].join('\n') });
    assert.equal(resolved.ok, true);
    assert.equal(resolved.theme.label, 'Quesos');
    assert.ok(resolved.theme.cards.every(card => card.categoryId === FREE_THEME_ID));

    assert.equal(resolveTheme(FREE_THEME_ID, { label: 'Q', items: [...items, 'X'].join('\n') }).ok, false, 'nombre corto');
    assert.deepEqual(parseFreeItems('a, b , ,c').items, ['a', 'b', 'c']);

    const g = Engine.createGame({ players: P(2), theme: resolved.theme, auctions: 20, random: seeded(4) });
    assert.equal(g.drawPile.length, 20);
    assert.equal(g.theme.custom, true);
});

test('número de subastas entre 8 y 20 (10 por defecto)', () => {
    assert.equal(RULES.defaultAuctions, 10);
    assert.equal(normalizeAuctions(7), null);
    assert.equal(normalizeAuctions(21), null);
    assert.equal(normalizeAuctions(8), 8);
    assert.equal(normalizeAuctions('20'), 20);
    assert.throws(() => game({ auctions: 21 }), { code: 'invalid_auctions' });
});

// --- Jugadores y presupuesto ----------------------------------------------------------

test('mínimo 2 y máximo 6 jugadores, sin repetidos', () => {
    assert.throws(() => game({ players: P(1) }), { code: 'too_few_players' });
    assert.throws(() => game({ players: P(7) }), { code: 'too_many_players' });
    assert.throws(() => game({ players: [P(1)[0], P(1)[0]] }), { code: 'duplicate_player' });
    assert.equal(game({ players: P(6) }).players.length, 6);
});

test('todos empiezan con 20 monedas y la primera carta ya está en la mesa', () => {
    const g = game();
    assert.ok(g.players.every(player => player.coins === 20 && player.spent === 0 && player.collection.length === 0));
    assert.equal(g.phase, 'BIDDING');
    assert.equal(g.auction.number, 1);
});

const uniGame = (options = {}) => game({ mode: 'unicelular', ...options });

test('subir la puja: +1 a +4 sobre la actual, sin pasarse del saldo ni superarse a sí mismo', () => {
    const g = game();
    assert.throws(() => Engine.raise(g, 'p1', 5), { code: 'invalid_step' });
    assert.throws(() => Engine.raise(g, 'p1', 0), { code: 'invalid_step' });
    assert.throws(() => Engine.raise(g, 'p1', '1'), { code: 'invalid_step' });
    assert.throws(() => Engine.raise(g, 'intruso', 1), { code: 'not_player' });
    assert.equal(Engine.raise(g, 'p1', 1), 1);
    assert.throws(() => Engine.raise(g, 'p1', 1), { code: 'already_leading' });
    assert.equal(Engine.raise(g, 'p2', 4), 5);
    assert.equal(Engine.raise(g, 'p3', 2), 7);
    assert.equal(g.auction.leaderId, 'p3');
    // Nadie paga mientras se puja.
    assert.ok(g.players.every(player => player.coins === 20));
});

test('la puja que veía el jugador debe seguir vigente (dos pulsaciones a la vez)', () => {
    const g = game();
    Engine.raise(g, 'p1', 1, { expected: 0 });
    assert.throws(() => Engine.raise(g, 'p2', 1, { expected: 0 }), { code: 'stale_bid' });
    assert.equal(Engine.raise(g, 'p2', 1, { expected: 1 }), 2);
});

test('no se puede pujar más que el saldo', () => {
    const g = game();
    Engine.raise(g, 'p1', 4); Engine.raise(g, 'p2', 4); Engine.raise(g, 'p1', 4);
    Engine.raise(g, 'p2', 4); Engine.raise(g, 'p1', 4); // 20
    assert.throws(() => Engine.raise(g, 'p2', 1), { code: 'over_budget' });
    Engine.close(g);
    assert.equal(g.players[0].coins, 0);
    Engine.next(g);
    assert.throws(() => Engine.raise(g, 'p1', 1), { code: 'over_budget' }, 'sin monedas no se puja');
});

test('la puja es pública: todos ven la puja actual, quién la lleva y las últimas subidas', () => {
    const g = game();
    Engine.raise(g, 'p1', 2);
    Engine.raise(g, 'p2', 1);
    for (const viewer of ['p1', 'p3', null]) {
        const view = Engine.getView(g, viewer).auction;
        assert.equal(view.highBid, 3);
        assert.equal(view.leaderName, 'Jugador 2');
        assert.deepEqual(view.log.map(item => item.amount), [2, 3]);
    }
    const mine = Engine.getView(g, 'p2').auction.canRaise;
    assert.ok(mine.every(item => !item.ok), 'quien lleva la puja no puede subirla');
    assert.deepEqual(Engine.getView(g, 'p1').auction.canRaise.map(item => item.amount), [4, 5, 6, 7]);
});

test('cerrar la puja: el que la lleva paga su puja exacta, una sola vez', () => {
    const g = game();
    Engine.raise(g, 'p1', 3);
    Engine.raise(g, 'p2', 4);
    const outcome = Engine.close(g);
    assert.deepEqual([outcome.type, outcome.winnerId, outcome.price], ['win', 'p2', 7]);
    assert.equal(g.players[1].coins, 13);
    assert.equal(g.players[1].spent, 7);
    assert.equal(g.players[0].coins, 20, 'el que pierde no paga');
    assert.equal(g.players[1].collection[0].price, 7);
    assert.throws(() => Engine.close(g), { code: 'not_bidding' }, 'no se adjudica dos veces');
    assert.throws(() => Engine.raise(g, 'p1', 1), { code: 'not_bidding' });
    assert.equal(g.players[1].coins, 13);
});

test('sin pujas: sin comprador y nadie pierde monedas', () => {
    const g = game();
    assert.equal(Engine.close(g).type, 'none');
    assert.ok(g.players.every(player => player.coins === 20));
    assert.equal(g.history[0].unsold, true);
});

test('si se va quien lleva la puja, vuelve a la mejor oferta de los que siguen', () => {
    const g = game();
    Engine.raise(g, 'p1', 2);
    Engine.raise(g, 'p2', 3);
    Engine.removePlayer(g, 'p2');
    assert.equal(g.auction.highBid, 2);
    assert.equal(g.auction.leaderId, 'p1');
    Engine.close(g);
    assert.equal(g.players[0].coins, 18);
});

test('UNICELULAR: no se sube pulsando; el anfitrión asigna por el precio acordado', () => {
    const g = uniGame();
    assert.throws(() => Engine.raise(g, 'p1', 1), { code: 'not_multi' });
    assert.throws(() => Engine.close(g), { code: 'not_multi' });
    assert.throws(() => Engine.assign(g, 'p2', 0), { code: 'invalid_price' });
    assert.throws(() => Engine.assign(g, 'p2', 21), { code: 'over_budget' });
    assert.throws(() => Engine.assign(g, 'p2', 2.5), { code: 'invalid_price' });
    assert.throws(() => Engine.assign(g, 'nadie', 3), { code: 'invalid_player' });
    Engine.assign(g, 'p2', 6);
    assert.deepEqual(g.players.map(player => player.coins), [20, 14, 20]);
    assert.throws(() => Engine.assign(g, 'p1', 1), { code: 'not_bidding' });
    Engine.next(g);
    assert.equal(Engine.assign(g, null).type, 'none');
    assert.throws(() => game().phase && Engine.assign(game(), 'p1', 1), { code: 'not_uni' });
});

test('la partida termina tras el número de subastas, sin ganador absoluto', () => {
    const g = game();
    for (let i = 0; i < 8; i += 1) {
        if (i < 4) Engine.raise(g, 'p1', 2);
        if (i === 5) { Engine.raise(g, 'p2', 4); Engine.raise(g, 'p3', 4); Engine.raise(g, 'p2', 1); }
        Engine.close(g);
        Engine.next(g);
    }
    assert.equal(g.phase, 'FINISHED');
    assert.equal(Engine.isComplete(g), true);
    const view = Engine.getView(g, null);
    const sum = view.summary;
    assert.equal(sum.players.find(item => item.id === 'p1').items, 4);
    assert.equal(sum.players.find(item => item.id === 'p1').coins, 12);
    assert.equal(sum.curiosities.highestBid.value, 9);
    assert.equal(sum.curiosities.unsold, 3);
    assert.equal(sum.curiosities.biggestPurchase.player, 'Jugador 2');
    assert.equal(sum.curiosities.hottest.raises, 3);
    assert.equal(sum.players.find(item => item.id === 'p3').favourite.won, false);
    assert.doesNotMatch(JSON.stringify(view), /winnerOfGame|podium|ranking/i);
    assert.throws(() => Engine.next(g), { code: 'not_resolved' });
});
