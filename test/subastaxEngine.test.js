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

test('pujas: cero, máximo, superior al saldo, decimales y puja bloqueada', () => {
    const g = game();
    assert.throws(() => Engine.submitBid(g, 'p1', 21), { code: 'over_budget' });
    assert.throws(() => Engine.submitBid(g, 'p1', -1), { code: 'invalid_bid' });
    assert.throws(() => Engine.submitBid(g, 'p1', 2.5), { code: 'invalid_bid' });
    assert.throws(() => Engine.submitBid(g, 'p1', '5'), { code: 'invalid_bid' });
    assert.throws(() => Engine.submitBid(g, 'intruso', 1), { code: 'not_player' });
    assert.equal(Engine.submitBid(g, 'p1', 20), 20);
    assert.throws(() => Engine.submitBid(g, 'p1', 3), { code: 'already_bid' });
    assert.equal(Engine.submitBid(g, 'p2', 0), 0);
});

test('las pujas son privadas hasta revelar; luego se ven todas a la vez', () => {
    const g = game();
    Engine.submitBid(g, 'p1', 7);
    const before = JSON.stringify(Engine.getView(g, 'p2'));
    assert.doesNotMatch(before, /"amount"/);
    assert.equal(Engine.getView(g, 'p2').auction.bids, null);
    assert.deepEqual(Engine.getView(g, 'p2').auction.submitted, ['p1']);
    assert.equal(Engine.getView(g, 'p1').auction.myBids.main, 7, 'cada uno ve la suya');
    assert.equal(Engine.getView(g, null).auction.myBids, null, 'vista neutra sin pujas');

    assert.throws(() => Engine.reveal(g), { code: 'missing_bids' });
    Engine.submitBid(g, 'p2', 3);
    Engine.submitBid(g, 'p3', 0);
    Engine.reveal(g);
    const after = Engine.getView(g, 'p2').auction;
    assert.deepEqual(after.bids.map(item => item.amount), [7, 3, 0]);
    assert.equal(after.outcome.type, 'win');
    assert.equal(after.outcome.winnerName, 'Jugador 1');
});

test('adjudicación: el ganador paga su puja exacta, una sola vez', () => {
    const g = game();
    Engine.submitBid(g, 'p1', 7);
    Engine.submitBid(g, 'p2', 6);
    Engine.submitBid(g, 'p3', 0);
    Engine.reveal(g);
    // Revelar no cobra.
    assert.equal(g.players[0].coins, 20);
    Engine.confirm(g);
    assert.equal(g.players[0].coins, 13);
    assert.equal(g.players[0].spent, 7);
    assert.equal(g.players[1].coins, 20, 'la puja perdedora no cuesta');
    assert.equal(g.players[0].collection.length, 1);
    assert.equal(g.players[0].collection[0].price, 7);
    assert.throws(() => Engine.confirm(g), { code: 'not_revealed' }, 'no se adjudica dos veces');
    assert.equal(g.players[0].coins, 13);
    assert.throws(() => Engine.reveal(g), { code: 'not_bidding' });
});

test('todos pasan: sin comprador y nadie pierde monedas', () => {
    const g = game();
    for (const id of ['p1', 'p2', 'p3']) Engine.submitBid(g, id, 0);
    assert.equal(Engine.reveal(g).type, 'none');
    Engine.confirm(g);
    assert.ok(g.players.every(player => player.coins === 20));
    assert.equal(g.history[0].unsold, true);
});

test('empate: desempate solo entre empatados, superando la puja y dentro del saldo', () => {
    const g = game();
    Engine.submitBid(g, 'p1', 5);
    Engine.submitBid(g, 'p2', 5);
    Engine.submitBid(g, 'p3', 2);
    assert.equal(Engine.reveal(g).type, 'tie');
    assert.throws(() => Engine.confirm(g), { code: 'tie_pending' });
    Engine.openTiebreak(g);
    assert.throws(() => Engine.openTiebreak(g), { code: 'no_tie' });
    assert.throws(() => Engine.submitBid(g, 'p3', 9), { code: 'not_in_tiebreak' });
    assert.throws(() => Engine.submitBid(g, 'p1', 5), { code: 'tiebreak_low' });
    assert.throws(() => Engine.submitBid(g, 'p1', 21), { code: 'over_budget' });
    Engine.submitBid(g, 'p1', 8);
    assert.equal(Engine.getView(g, 'p2').auction.tiebreak.bids, null, 'desempate secreto');
    Engine.submitBid(g, 'p2', 0);
    const outcome = Engine.reveal(g);
    assert.deepEqual([outcome.type, outcome.winnerId, outcome.price], ['win', 'p1', 8]);
    Engine.confirm(g);
    assert.equal(g.players[0].coins, 12);
    assert.equal(g.players[1].coins, 20);
});

test('empate repetido o sin oferta superior: el artículo queda sin adjudicar', () => {
    const g = game();
    Engine.submitBid(g, 'p1', 5);
    Engine.submitBid(g, 'p2', 5);
    Engine.submitBid(g, 'p3', 0);
    Engine.reveal(g);
    Engine.openTiebreak(g);
    Engine.submitBid(g, 'p1', 9);
    Engine.submitBid(g, 'p2', 9);
    assert.deepEqual(Engine.reveal(g), { type: 'none', reason: 'tie_again' });
    Engine.confirm(g);
    assert.ok(g.players.every(player => player.coins === 20));

    // Empate con todo el saldo: nadie puede superar.
    Engine.next(g);
    Engine.submitBid(g, 'p1', 20);
    Engine.submitBid(g, 'p2', 20);
    Engine.submitBid(g, 'p3', 0);
    assert.equal(Engine.reveal(g).type, 'none');
});

test('solo puede desempatar quien tiene saldo para superar la puja', () => {
    const g = game();
    // p2 gasta 15 antes.
    Engine.submitBid(g, 'p1', 0); Engine.submitBid(g, 'p2', 15); Engine.submitBid(g, 'p3', 0);
    Engine.reveal(g); Engine.confirm(g); Engine.next(g);
    Engine.submitBid(g, 'p1', 5); Engine.submitBid(g, 'p2', 5); Engine.submitBid(g, 'p3', 0);
    const outcome = Engine.reveal(g);
    assert.deepEqual(outcome.able, ['p1']);
    Engine.openTiebreak(g);
    assert.throws(() => Engine.submitBid(g, 'p2', 6), { code: 'already_bid' }, 'retirado de antemano');
    Engine.submitBid(g, 'p1', 6);
    assert.equal(Engine.reveal(g).winnerId, 'p1');
});

test('la partida termina tras el número de subastas, sin ganador absoluto', () => {
    const g = game();
    for (let i = 0; i < 8; i += 1) {
        Engine.submitBid(g, 'p1', i < 4 ? 2 : 0);
        Engine.submitBid(g, 'p2', i === 5 ? 9 : 0);
        Engine.submitBid(g, 'p3', 0);
        Engine.reveal(g);
        Engine.confirm(g);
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
    assert.doesNotMatch(JSON.stringify(view), /winnerOfGame|podium|ranking/i);
    assert.throws(() => Engine.next(g), { code: 'not_resolved' });
});

test('un jugador que se va cuenta como pase y no bloquea la subasta', () => {
    const g = game();
    Engine.submitBid(g, 'p1', 3);
    Engine.submitBid(g, 'p2', 1);
    Engine.removePlayer(g, 'p3');
    assert.equal(Engine.reveal(g).winnerId, 'p1');
});

test('un desconectado no bloquea: al revelar su puja cuenta como cero', () => {
    const g = game();
    Engine.submitBid(g, 'p1', 3);
    Engine.submitBid(g, 'p2', 1);
    Engine.setConnected(g, 'p3', false);
    assert.equal(Engine.reveal(g).winnerId, 'p1');
    assert.equal(g.auction.bids.p3, 0);
});
