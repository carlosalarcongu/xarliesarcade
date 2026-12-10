'use strict';

// UNANIMIX · etapa 2: mazo, normalización, validación, coincidencias,
// puntuación, rondas y clasificación (sin red).

const test = require('node:test');
const assert = require('node:assert/strict');

const Engine = require('../lib/unanimix/engine');
const Deck = require('../lib/unanimix/deck');
const Normalize = require('../lib/unanimix/normalize');
const { scoreRound } = require('../lib/unanimix/scoring');
const { RULES } = require('../lib/unanimix/rules');

const ids = n => Array.from({ length: n }, (_, i) => `p${i + 1}`);
const players = n => ids(n).map(id => ({ id, name: id.toUpperCase() }));
const filler = (prefix, n = 8) => Array.from({ length: n }, (_, i) => `${prefix}${String.fromCharCode(97 + i)}`);
const words = list => list.map(display => ({ display, key: Normalize.normalizeKey(display) }));

function seeded(seed = 1) {
    let value = seed;
    return () => {
        value = (value * 1103515245 + 12345) % 2147483648;
        return value / 2147483648;
    };
}

function newGame(n = 3, settings = {}) {
    const game = Engine.createGame({ players: players(n), settings, random: seeded(7) });
    Engine.startNextRound(game, { now: 1000, random: seeded(3) });
    return game;
}

// --- Mazo -----------------------------------------------------------------------------

test('el mazo tiene 55 tarjetas originales: 45 escritas y 10 ilustradas', () => {
    const cards = Deck.loadCards();
    assert.equal(cards.length, 55);
    assert.equal(cards.filter(card => card.kind === 'illustrated').length, 10);
    assert.equal(cards.filter(card => card.kind === 'text').length, 45);
    for (const card of cards.filter(item => item.kind === 'illustrated')) {
        assert.ok(card.illustration.scene.length >= 3, card.id);
        assert.ok(card.illustration.alt.length > 10, `${card.id} tiene texto alternativo`);
    }
    assert.equal(new Set(cards.map(card => card.theme.toLowerCase())).size, 55, 'sin temas repetidos');
    for (const theme of ['Música', 'Animales', 'Playa', 'Comida', 'Deportes', 'Navidad', 'Superhéroes', 'Transporte']) {
        assert.ok(cards.some(card => card.theme === theme), theme);
    }
});

test('el validador del mazo rechaza ids o temas repetidos y tipos desconocidos', () => {
    assert.throws(() => Deck.validateCards([{ id: 'a', theme: 'X', kind: 'text' }, { id: 'a', theme: 'Y', kind: 'text' }]));
    assert.throws(() => Deck.validateCards([{ id: 'a', theme: 'X', kind: 'text' }, { id: 'b', theme: 'x', kind: 'text' }]));
    assert.throws(() => Deck.validateCards([{ id: 'a', theme: 'X', kind: 'video' }]));
    assert.throws(() => Deck.validateCards([{ id: 'a', theme: 'X', kind: 'illustrated' }]));
});

test('no se repite ninguna tarjeta hasta agotar el mazo y después se rebaraja', () => {
    const cards = Deck.loadCards();
    const deck = Deck.createDeckState(cards, seeded(11));
    const seen = new Set();
    for (let i = 0; i < cards.length; i += 1) {
        const card = Deck.drawCard(deck, cards, seeded(i));
        assert.ok(!seen.has(card.id), `repetida ${card.id}`);
        seen.add(card.id);
    }
    assert.equal(Deck.remaining(deck), 0);
    const last = deck.lastId;
    const next = Deck.drawCard(deck, cards, seeded(99));
    assert.equal(deck.cycle, 2);
    assert.notEqual(next.id, last, 'la primera del mazo nuevo no es la última que salió');
});

test('la selección de tarjeta la hace el servidor y no se repite en la partida', () => {
    const game = Engine.createGame({ players: players(3), settings: { rounds: 10 }, random: seeded(5) });
    for (let round = 1; round <= 10; round += 1) {
        Engine.startNextRound(game, { now: round * 1000, random: seeded(round) });
        Engine.closeRound(game, { now: round * 1000 + 1, reason: 'timeout' });
    }
    assert.equal(new Set(game.usedCardIds).size, 10);
    assert.throws(() => Engine.startNextRound(game, { now: 99_000 }), { code: 'no_rounds_left' });
});

test('una revancha con el mismo estado de mazo no repite las tarjetas ya jugadas', () => {
    const deck = Deck.createDeckState(Deck.loadCards(), seeded(2));
    const used = new Set();
    for (let match = 0; match < 2; match += 1) {
        const game = Engine.createGame({ players: players(3), settings: { rounds: 10 }, deck });
        for (let round = 1; round <= 10; round += 1) {
            Engine.startNextRound(game, { now: round });
            assert.ok(!used.has(game.current.cardId));
            used.add(game.current.cardId);
            Engine.closeRound(game, { now: round + 1 });
        }
    }
    assert.equal(used.size, 20);
});

// --- Normalización y validación ---------------------------------------------------------

test('normaliza mayúsculas, tildes, espacios y puntuación, pero conserva la ñ', () => {
    assert.equal(Normalize.normalizeKey('Música'), Normalize.normalizeKey('musica'));
    assert.equal(Normalize.normalizeKey('PLAYA'), Normalize.normalizeKey('playa'));
    assert.equal(Normalize.normalizeKey('  Fuegos   artificiales!! '), 'fuegos artificiales');
    assert.equal(Normalize.normalizeKey('fuegos-artificiales'), 'fuegos artificiales');
    assert.equal(Normalize.normalizeKey('¿Pingüino?'), 'pinguino');
    assert.equal(Normalize.normalizeKey('Año'), 'año');
    assert.notEqual(Normalize.normalizeKey('año'), Normalize.normalizeKey('ano'));
});

test('no une plurales ni sinónimos', () => {
    assert.notEqual(Normalize.normalizeKey('perro'), Normalize.normalizeKey('perros'));
    assert.notEqual(Normalize.normalizeKey('coche'), Normalize.normalizeKey('auto'));
});

test('exige exactamente ocho palabras válidas y distintas', () => {
    assert.equal(RULES.wordsPerRound, 8);
    assert.equal(Normalize.validateSubmission(filler('w')).ok, true);
    assert.equal(Normalize.validateSubmission(filler('w', 7)).ok, false);
    assert.equal(Normalize.validateSubmission([...filler('w'), 'extra']).ok, false);
    assert.equal(Normalize.validateSubmission('ocho palabras').ok, false);

    const empty = Normalize.validateSubmission(['', ...filler('w', 7)]);
    assert.equal(empty.ok, false);
    assert.equal(empty.errors[0].code, 'empty');

    const spaces = Normalize.validateSubmission(['    ', ...filler('w', 7)]);
    assert.equal(spaces.errors[0].code, 'empty');

    const duplicate = Normalize.validateSubmission(['Música', 'MUSICA', ...filler('w', 6)]);
    assert.equal(duplicate.ok, false);
    assert.deepEqual(duplicate.errors.map(error => [error.index, error.code]), [[1, 'duplicate']]);

    const long = Normalize.validateSubmission(['x'.repeat(RULES.maxWordLength + 1), ...filler('w', 7)]);
    assert.equal(long.errors[0].code, 'too_long');
});

test('rechaza HTML, scripts, símbolos y contenido malformado', () => {
    for (const bad of ['<script>', '<b>hola</b>', 'a{b}', 'x`y', 'back\\slash', '🐶']) {
        assert.equal(Normalize.checkWord(bad).ok, false, bad);
    }
    for (const bad of [42, null, {}, ['a'], 'a'.repeat(500)]) {
        assert.equal(Normalize.checkWord(bad).ok, false, String(bad));
    }
    assert.equal(Normalize.checkWord('...').code, 'no_letters');
    assert.equal(Normalize.checkWord('Peter Pan').ok, true);
    assert.equal(Normalize.checkWord('rock & roll').ok, true);
    assert.equal(Normalize.cleanDisplay('a\u0000b\u200bc'), 'abc');
});

// --- Puntuación --------------------------------------------------------------------------

test('ejemplo del enunciado: 3 en «playa» (+2), 2 en «piscina» (+1), «montaña» sola (0)', () => {
    const result = scoreRound([
        { playerId: 'A', words: words(['Playa']) },
        { playerId: 'B', words: words(['playa']) },
        { playerId: 'C', words: words(['PLAYA']) },
        { playerId: 'D', words: words(['Piscina', 'Montaña']) },
        { playerId: 'E', words: words(['piscina']) }
    ]);
    assert.deepEqual(result.groups.map(group => [group.count, group.points]), [[3, 2], [2, 1], [1, 0]]);
    assert.equal(result.players.A.total, 2);
    assert.equal(result.players.D.total, 1);
    assert.equal(result.players.D.words.find(word => word.key === 'montaña').points, 0);
});

test('grupos de dos, tres y ocho participantes', () => {
    for (const size of [2, 3, 8]) {
        const entries = ids(8).map((id, index) => ({
            playerId: id,
            words: words([index < size ? 'Sol' : `solo${index}`])
        }));
        const result = scoreRound(entries, { totalPlayers: 8 });
        const group = result.groups[0];
        assert.equal(group.count, size);
        assert.equal(group.points, size - 1);
        assert.equal(group.unanimous, size === 8);
        assert.equal(result.players.p1.total, size - 1);
        if (size < 8) assert.equal(result.players.p8.total, 0);
    }
});

test('respuestas únicas sin coincidencias no suman', () => {
    const result = scoreRound(ids(4).map(id => ({ playerId: id, words: words(filler(id)) })));
    assert.ok(result.groups.every(group => group.count === 1 && group.points === 0));
    assert.ok(Object.values(result.players).every(player => player.total === 0 && player.matched === 0));
});

test('la puntuación es determinista con independencia del orden', () => {
    const a = scoreRound([
        { playerId: 'x', words: words(['Mar', 'Sol']) },
        { playerId: 'y', words: words(['sol', 'MAR']) }
    ]);
    const b = scoreRound([
        { playerId: 'y', words: words(['sol', 'MAR']) },
        { playerId: 'x', words: words(['Mar', 'Sol']) }
    ]);
    assert.deepEqual(a.groups.map(group => [group.display, group.count]), b.groups.map(group => [group.display, group.count]));
});

// --- Rondas ------------------------------------------------------------------------------

test('hacen falta entre 2 y 8 jugadores', () => {
    assert.throws(() => Engine.createGame({ players: players(1) }), { code: 'too_few_players' });
    assert.ok(Engine.createGame({ players: players(2) }));
    assert.throws(() => Engine.createGame({ players: players(9) }), { code: 'too_many_players' });
    assert.ok(Engine.createGame({ players: players(3) }));
    assert.ok(Engine.createGame({ players: players(8) }));
});

test('todos reciben el mismo tema y nadie ve palabras ajenas antes del cierre', () => {
    const game = newGame(3);
    Engine.submitWords(game, 'p1', filler('uno'), 2000);
    Engine.saveDraft(game, 'p2', filler('dos'), 2000);

    const views = ids(3).map(id => Engine.getView(game, id, { now: 2000 }));
    assert.equal(new Set(views.map(view => view.current.card.id)).size, 1);

    const forP2 = JSON.stringify(Engine.getView(game, 'p2', { now: 2000 }));
    assert.ok(!forP2.includes('unoa'), 'p2 no ve las palabras de p1');
    const forP1 = JSON.stringify(Engine.getView(game, 'p1', { now: 2000 }));
    assert.ok(!forP1.includes('dosa'), 'p1 no ve el borrador de p2');
    const outsider = Engine.getView(game, null, { now: 2000 });
    assert.equal(outsider.current.my, null);
    assert.ok(!JSON.stringify(outsider).includes('unoa'));

    assert.equal(views[1].players.find(player => player.id === 'p1').submitted, true, 'sí se ve quién ha enviado');
    assert.equal(views[0].current.my.submitted, true);
    assert.deepEqual(views[0].current.my.words, filler('uno'));
});

test('cierre cuando todos envían; después no se aceptan más respuestas', () => {
    const game = newGame(3);
    Engine.submitWords(game, 'p1', filler('a'), 2000);
    Engine.submitWords(game, 'p2', filler('b'), 2000);
    assert.equal(Engine.isRoundComplete(game), false);
    Engine.submitWords(game, 'p3', filler('c'), 2000);
    assert.equal(Engine.isRoundComplete(game), true);

    const result = Engine.closeRound(game, { now: 2001, reason: 'complete' });
    assert.equal(result.reason, 'complete');
    assert.equal(Engine.closeRound(game, { now: 2002 }), null, 'cerrar dos veces no hace nada');
    assert.equal(game.history.length, 1);
    assert.throws(() => Engine.submitWords(game, 'p1', filler('z'), 2003), { code: 'round_closed' });
    assert.throws(() => Engine.saveDraft(game, 'p1', filler('z'), 2003), { code: 'round_closed' });
});

test('un envío es definitivo: no se puede reenviar ni cambiar el borrador', () => {
    const game = newGame(3);
    Engine.submitWords(game, 'p1', filler('a'), 2000);
    assert.throws(() => Engine.submitWords(game, 'p1', filler('b'), 2001), { code: 'already_submitted' });
    assert.throws(() => Engine.saveDraft(game, 'p1', filler('b'), 2001), { code: 'already_submitted' });
    assert.equal(game.current.submissions.p1.words[0].display, 'aa');
});

test('envíos inválidos se rechazan con el índice del error', () => {
    const game = newGame(3);
    try {
        Engine.submitWords(game, 'p1', ['Sol', 'sol', ...filler('w', 6)], 2000);
        assert.fail('debía fallar');
    } catch (error) {
        assert.equal(error.code, 'invalid_words');
        assert.equal(error.details.errors[0].index, 1);
    }
    assert.equal(game.current.submissions.p1, undefined);
    assert.throws(() => Engine.submitWords(game, 'intruso', filler('w'), 2000), { code: 'not_player' });
});

test('al expirar el tiempo cuentan solo las palabras válidas del borrador', () => {
    const game = newGame(3);
    Engine.submitWords(game, 'p1', ['Sol', 'Mar', ...filler('a', 6)], 2000);
    Engine.submitWords(game, 'p2', ['Sol', ...filler('b', 7)], 2000);
    Engine.saveDraft(game, 'p3', ['MAR', '', 'mar', '<x>', 'sol', '', '', ''], 2000);
    assert.throws(() => Engine.submitWords(game, 'p3', filler('c'), game.current.deadline + 1), { code: 'round_closed' });

    const result = Engine.closeRound(game, { now: game.current.deadline + 1, reason: 'timeout' });
    assert.equal(result.players.p3.source, 'draft');
    assert.deepEqual(result.players.p3.words.map(word => word.display), ['MAR', 'sol']);
    assert.equal(result.players.p3.total, 3, 'mar (+1) y sol (+2)');
    assert.equal(result.players.p1.total, 3);
    assert.equal(result.players.p2.total, 2);
});

test('quien no escribe nada recibe 0 y la ronda se cierra igual', () => {
    const game = newGame(3);
    Engine.submitWords(game, 'p1', filler('a'), 2000);
    const result = Engine.closeRound(game, { now: 99_999 });
    assert.equal(result.players.p2.total, 0);
    assert.equal(result.players.p2.source, 'none');
});

test('un jugador que abandona no bloquea el cierre', () => {
    const game = newGame(3);
    Engine.submitWords(game, 'p1', filler('a'), 2000);
    Engine.submitWords(game, 'p2', filler('b'), 2000);
    Engine.markLeft(game, 'p3');
    assert.equal(Engine.isRoundComplete(game), true);
    assert.throws(() => Engine.submitWords(game, 'p3', filler('c'), 2000), { code: 'not_player' });
});

test('un jugador desconectado (sin abandonar) sí bloquea el cierre anticipado', () => {
    const game = newGame(3);
    Engine.submitWords(game, 'p1', filler('a'), 2000);
    Engine.submitWords(game, 'p2', filler('b'), 2000);
    Engine.setConnected(game, 'p3', false);
    assert.equal(Engine.isRoundComplete(game), false);
});

// --- Clasificación y final ------------------------------------------------------------

function playRound(game, sets, now) {
    if (game.phase !== Engine.PHASES.ANSWERING) Engine.startNextRound(game, { now });
    for (const [id, list] of Object.entries(sets)) Engine.submitWords(game, id, list, now + 1);
    return Engine.closeRound(game, { now: now + 2, reason: 'complete' });
}

test('clasificación acumulada, empates y variación de puesto', () => {
    const game = Engine.createGame({ players: players(3), settings: { rounds: 5 } });
    // Ronda 1: p1 y p2 coinciden en «sol».
    let result = playRound(game, {
        p1: ['Sol', ...filler('a', 7)], p2: ['sol', ...filler('b', 7)], p3: filler('c')
    }, 1000);
    assert.deepEqual(result.standings.map(item => [item.id, item.total, item.place, item.delta]), [
        ['p1', 1, 1, null], ['p2', 1, 1, null], ['p3', 0, 3, null]
    ]);
    // Ronda 2: p2 y p3 coinciden en dos palabras.
    result = playRound(game, {
        p1: filler('d'), p2: ['luna', 'nube', ...filler('e', 6)], p3: ['Luna', 'NUBE', ...filler('f', 6)]
    }, 2000);
    const byId = Object.fromEntries(result.standings.map(item => [item.id, item]));
    assert.equal(byId.p2.total, 3);
    assert.equal(byId.p2.place, 1);
    assert.equal(byId.p3.total, 2);
    assert.equal(byId.p3.place, 2);
    assert.equal(byId.p3.delta, 1, 'p3 sube un puesto');
    assert.equal(byId.p1.place, 3);
    assert.equal(byId.p1.delta, -2);
});

test('final: ganador, empate compartido, estadísticas e historial', () => {
    const game = Engine.createGame({ players: players(3), settings: { rounds: 5 } });
    playRound(game, { p1: ['Sol', 'Mar', ...filler('a', 6)], p2: ['sol', 'mar', ...filler('b', 6)], p3: ['SOL', ...filler('c', 7)] }, 1000);
    assert.equal(Engine.isLastRound(game), false);
    Engine.finishGame(game, 'host');
    assert.equal(game.phase, Engine.PHASES.FINISHED);
    assert.deepEqual(game.winnerIds.sort(), ['p1', 'p2'], 'empate en cabeza');
    const summary = Engine.getSummary(game);
    assert.equal(summary.matches, 2);
    assert.equal(summary.unanimix, 1);
    assert.equal(summary.biggest.count, 3);
    assert.deepEqual(summary.bestPair, { ids: ['p1', 'p2'], shared: 2 });
    const view = Engine.getView(game, 'p3');
    assert.equal(view.history.length, 1);
    assert.ok(view.summary);
    assert.equal(Engine.finishGame(game), false, 'terminar dos veces no hace nada');
});

test('no se puede terminar con una ronda abierta y sin puntos no hay ganador', () => {
    const game = newGame(3);
    assert.throws(() => Engine.finishGame(game), { code: 'round_open' });
    Engine.closeRound(game, { now: 99_999 });
    Engine.finishGame(game);
    assert.deepEqual(game.winnerIds, []);
});

test('ajustes: rondas y tiempo se normalizan a las opciones permitidas', () => {
    assert.deepEqual(Engine.normalizeSettings({}), { rounds: RULES.defaultRounds, answerSeconds: RULES.defaultAnswerSeconds });
    assert.deepEqual(Engine.normalizeSettings({ rounds: 5, answerSeconds: 60 }), { rounds: 5, answerSeconds: 60 });
    assert.deepEqual(Engine.normalizeSettings({ rounds: 999, answerSeconds: -1 }), { rounds: RULES.defaultRounds, answerSeconds: RULES.defaultAnswerSeconds });
});

test('el grupo se titula con la grafía con tildes y sin gritar, sin cambiar las palabras de cada jugador', () => {
    const tie = scoreRound([
        { playerId: 'a', words: words(['MÚSICA']) },
        { playerId: 'b', words: words(['musica']) }
    ]);
    assert.equal(tie.groups[0].display, 'música');
    assert.equal(tie.groups[0].count, 2);
    assert.deepEqual(tie.players.a.words.map(word => word.display), ['MÚSICA']);

    const majority = scoreRound([
        { playerId: 'a', words: words(['cancion']) },
        { playerId: 'b', words: words(['cancion']) },
        { playerId: 'c', words: words(['Canción']) }
    ]);
    assert.equal(majority.groups[0].display, 'cancion', 'manda la escritura más repetida');

    const caps = scoreRound([
        { playerId: 'a', words: words(['PLAYA']) },
        { playerId: 'b', words: words(['Playa']) }
    ]);
    assert.equal(caps.groups[0].display, 'Playa');
});
