'use strict';

// PERFILIA · etapa 3: mazo, turnos, predicciones y puntuación.

const test = require('node:test');
const assert = require('node:assert/strict');

const Deck = require('../lib/perfilia/deck');
const Engine = require('../lib/perfilia/engine');
const { scoreRound } = require('../lib/perfilia/scoring');
const { RULES, OPTIONS, CATEGORIES, INTENSITY_LEVELS } = require('../lib/perfilia/rules');

function seeded(seed = 1) {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

function players(count) {
    return Array.from({ length: count }, (_, index) => ({ id: `p${index + 1}`, name: `Jugador ${index + 1}` }));
}

function newGame(count = 4, settings = {}, seed = 1) {
    return Engine.createGame({ players: players(count), settings, random: seeded(seed) });
}

const T0 = 1_000_000;

// --- Mazo ----------------------------------------------------------------------

test('el mazo es válido, amplio y variado', () => {
    const cards = Deck.loadCards();
    assert.deepEqual(Deck.validateCards(cards), []);

    const casual = cards.filter(card => card.category === CATEGORIES.CASUAL);
    const extreme = cards.filter(card => card.category === CATEGORIES.EXTREME);
    assert.ok(casual.length >= 70, `casuales: ${casual.length}`);
    assert.ok(extreme.length >= 45, `extremos: ${extreme.length}`);
    assert.ok(casual.filter(card => card.intensity === 1).length >= 50, 'bastantes para el nivel suave');
    assert.ok(new Set(cards.map(card => card.theme)).size >= 15, 'muchos temas distintos');

    for (const card of cards) {
        assert.deepEqual(Object.keys(card.answers), OPTIONS, card.id);
    }
});

test('la validación del mazo detecta tarjetas mal formadas', () => {
    const good = Deck.loadCards()[0];
    const problems = Deck.validateCards([
        good,
        { ...good },
        { ...good, id: 'pc-900', prompt: 'Otra', answers: { A: 'x', B: 'x', C: 'y', D: 'z' } },
        { ...good, id: 'px-900', prompt: 'Una más', category: 'extreme', intensity: 1 },
        { ...good, id: 'pc-901', prompt: 'Tres respuestas', answers: { A: 'a', B: 'b', C: 'c' } }
    ]);

    assert.ok(problems.some(item => /id repetido/.test(item)));
    assert.ok(problems.some(item => /respuestas repetidas/.test(item)));
    assert.ok(problems.some(item => /extremo no puede ser de intensidad 1/.test(item)));
    assert.ok(problems.some(item => /exactamente las respuestas A, B, C y D/.test(item)));
});

test('los filtros de intensidad y categoría respetan la edad', () => {
    const cards = Deck.loadCards();

    const soft = Deck.filterCards(cards, { intensity: 'suave' });
    assert.ok(soft.length > 0);
    assert.ok(soft.every(card => card.intensity === 1 && card.category === CATEGORIES.CASUAL));
    assert.equal(INTENSITY_LEVELS.suave.minAge, 12);

    const spicy = Deck.filterCards(cards, { intensity: 'picante' });
    assert.ok(spicy.every(card => card.intensity <= 2));
    assert.ok(spicy.some(card => card.category === CATEGORIES.EXTREME));

    const onlyExtreme = Deck.filterCards(cards, { intensity: 'explosivo', categories: { casual: false } });
    assert.ok(onlyExtreme.length > 0 && onlyExtreme.every(card => card.category === CATEGORIES.EXTREME));
});

test('el mazo no repite tarjetas hasta agotarse y al rebarajar evita las recientes', () => {
    const cards = Deck.loadCards();
    const settings = { intensity: 'suave' };
    const deck = Deck.createDeckState(cards, settings, seeded(5));
    const total = Deck.filterCards(cards, settings).length;

    const seen = new Set();
    for (let i = 0; i < total; i += 1) {
        seen.add(Deck.drawCard(deck, CATEGORIES.CASUAL, cards, settings, seeded(i)).id);
    }
    assert.equal(seen.size, total, 'una vuelta completa sin repetir');

    const recent = new Set(deck.recent);
    const next = Deck.drawCard(deck, CATEGORIES.CASUAL, cards, settings, seeded(99));
    assert.ok(!recent.has(next.id), 'la primera tarjeta tras rebarajar no es reciente');
});

test('si la sala no permite extremos, se roba un casual', () => {
    const cards = Deck.loadCards();
    const settings = { intensity: 'suave' };
    const deck = Deck.createDeckState(cards, settings, seeded(2));
    const card = Deck.drawCard(deck, CATEGORIES.EXTREME, cards, settings, seeded(3));
    assert.equal(card.category, CATEGORIES.CASUAL);
});

// --- Partida y turnos ------------------------------------------------------------

test('se juega de 3 a 8 jugadores', () => {
    assert.throws(() => newGame(2), /al menos 3/);
    assert.throws(() => newGame(9), /máximo pueden jugar 8/);
    for (let count = 3; count <= 8; count += 1) {
        const game = newGame(count);
        assert.equal(game.order.length, count);
        assert.ok(Object.values(game.players).every(player => player.position === 0));
    }
    assert.throws(
        () => Engine.createGame({ players: [{ id: 'a' }, { id: 'a' }, { id: 'b' }] }),
        /no válidos/
    );
});

test('la configuración se normaliza a valores permitidos', () => {
    const settings = Engine.normalizeSettings({
        intensity: 'nuclear',
        track: 'infinita',
        answerSeconds: 5,
        categories: { casual: false, extreme: false }
    });

    assert.equal(settings.intensity, RULES.defaultIntensity);
    assert.equal(settings.trackLength, RULES.trackOptions.normal);
    assert.equal(settings.answerSeconds, RULES.defaultAnswerSeconds);
    assert.equal(settings.categories.casual, true, 'al menos una categoría');
});

test('los protagonistas rotan en un orden fijo y todos reciben la misma tarjeta de 4 opciones', () => {
    const game = newGame(5);
    const seen = [];

    for (let round = 0; round < 10; round += 1) {
        const current = Engine.startNextRound(game, { now: T0 + round * 100_000, random: seeded(round) });
        seen.push(current.protagonistId);

        const card = Engine.getCurrentCard(game);
        assert.deepEqual(Object.keys(card.answers), OPTIONS);

        const views = game.order.map(id => Engine.getView(game, id, { now: T0 + round * 100_000 }));
        assert.ok(views.every(view => view.current.card.id === card.id));

        Engine.closeRound(game, { now: T0 + round * 100_000 + 1, reason: 'timeout' });
    }

    assert.deepEqual(seen.slice(0, 5), game.order);
    assert.deepEqual(seen.slice(5), game.order, 'la segunda vuelta repite el orden');
});

test('un protagonista desconectado se salta sin cambiar el orden', () => {
    const game = newGame(4);
    Engine.setConnected(game, game.order[1], false);

    const first = Engine.startNextRound(game, { now: T0 }).protagonistId;
    Engine.closeRound(game, { now: T0 + 1 });
    const second = Engine.startNextRound(game, { now: T0 + 2 }).protagonistId;

    assert.equal(first, game.order[0]);
    assert.equal(second, game.order[2]);

    Engine.closeRound(game, { now: T0 + 3 });
    Engine.setConnected(game, game.order[1], true);
    const third = Engine.startNextRound(game, { now: T0 + 4 }).protagonistId;
    assert.equal(third, game.order[3], 'reconectar no altera el turno');
});

test('los dilemas se vuelven extremos al avanzar el protagonista', () => {
    const game = newGame(3, { intensity: 'explosivo' });

    const casual = Engine.startNextRound(game, { now: T0, random: () => 0 });
    assert.equal(casual.category, CATEGORIES.CASUAL, 'en el primer tercio solo casuales');
    Engine.closeRound(game, { now: T0 + 1 });

    const next = game.order[(game.turnIndex + 1) % 3];
    game.players[next].position = Math.ceil(game.settings.trackLength * 2 / 3);
    const extreme = Engine.startNextRound(game, { now: T0 + 2, random: () => 0.99 });
    assert.equal(extreme.category, CATEGORIES.EXTREME, 'en el último tercio, siempre extremos');
});

// --- Respuestas ----------------------------------------------------------------

test('el protagonista elige y los demás predicen; nadie puede cambiar su respuesta', () => {
    const game = newGame(4);
    const { protagonistId } = Engine.startNextRound(game, { now: T0 });
    const [g1, g2] = game.order.filter(id => id !== protagonistId);

    assert.deepEqual(Engine.submitAnswer(game, protagonistId, 'B', T0 + 10), { role: 'protagonist' });
    assert.throws(() => Engine.submitAnswer(game, protagonistId, 'C', T0 + 20), /ya está confirmada/);

    assert.deepEqual(Engine.submitAnswer(game, g1, 'A', T0 + 10), { role: 'guesser' });
    assert.throws(() => Engine.submitAnswer(game, g1, 'B', T0 + 20), /ya está confirmada/);

    assert.throws(() => Engine.submitAnswer(game, g2, 'E', T0), /A, B, C o D/);
    assert.throws(() => Engine.submitAnswer(game, g2, 'a', T0), /A, B, C o D/);
    assert.throws(() => Engine.submitAnswer(game, g2, { option: 'A' }, T0), /A, B, C o D/);
    assert.throws(() => Engine.submitAnswer(game, 'intruso', 'A', T0), /No juegas/);
    assert.equal(game.current.choice, 'B');
    assert.equal(game.current.predictions[g1], 'A');
});

test('las respuestas están ocultas hasta la revelación', () => {
    const game = newGame(4);
    const { protagonistId } = Engine.startNextRound(game, { now: T0 });
    const [g1, g2] = game.order.filter(id => id !== protagonistId);

    Engine.submitAnswer(game, protagonistId, 'D', T0 + 1);
    Engine.submitAnswer(game, g1, 'C', T0 + 2);

    const serialized = id => JSON.stringify(Engine.getView(game, id, { now: T0 + 3 }));

    // Un adivinador no ve la elección del protagonista ni las predicciones ajenas.
    const viewG2 = Engine.getView(game, g2, { now: T0 + 3 });
    assert.equal(viewG2.current.myAnswer, null);
    assert.equal(viewG2.lastResult, null);
    assert.ok(!/"choice"/.test(serialized(g2)));
    assert.ok(!/"predictions"/.test(serialized(g2)));

    // Cada uno ve solo lo suyo.
    assert.equal(Engine.getView(game, g1, { now: T0 + 3 }).current.myAnswer, 'C');
    assert.equal(Engine.getView(game, protagonistId, { now: T0 + 3 }).current.myAnswer, 'D');
    assert.ok(!/"predictions"/.test(serialized(protagonistId)), 'el protagonista no ve las predicciones');

    // Se sabe quién ha respondido, pero no qué.
    const answered = viewG2.players.filter(player => player.hasAnswered).map(player => player.id).sort();
    assert.deepEqual(answered, [g1, protagonistId].sort());

    // Tras cerrar, todo es público.
    Engine.closeRound(game, { now: T0 + 4, reason: 'timeout' });
    const after = Engine.getView(game, g2, { now: T0 + 5 });
    assert.equal(after.lastResult.choice, 'D');
    assert.equal(after.lastResult.predictions[g1], 'C');
});

test('la ronda se completa cuando responden todos (a los desconectados no se les espera)', () => {
    const game = newGame(4);
    const { protagonistId } = Engine.startNextRound(game, { now: T0 });
    const guessers = game.order.filter(id => id !== protagonistId);

    for (const id of guessers) Engine.submitAnswer(game, id, 'A', T0 + 1);
    assert.equal(Engine.isRoundComplete(game), false, 'falta el protagonista');

    Engine.submitAnswer(game, protagonistId, 'A', T0 + 2);
    assert.equal(Engine.isRoundComplete(game), true);

    const other = newGame(4, {}, 7);
    const round = Engine.startNextRound(other, { now: T0 });
    const [a, b, c] = other.order.filter(id => id !== round.protagonistId);
    Engine.submitAnswer(other, round.protagonistId, 'B', T0 + 1);
    Engine.submitAnswer(other, a, 'B', T0 + 1);
    Engine.submitAnswer(other, b, 'C', T0 + 1);
    assert.equal(Engine.isRoundComplete(other), false);
    Engine.setConnected(other, c, false);
    assert.equal(Engine.isRoundComplete(other), true);
});

test('cierre por tiempo: no se admiten respuestas tarde y quien no responde falla', () => {
    const game = newGame(3);
    const { protagonistId, deadline } = Engine.startNextRound(game, { now: T0 });
    const [g1, g2] = game.order.filter(id => id !== protagonistId);

    Engine.submitAnswer(game, protagonistId, 'C', T0 + 1);
    Engine.submitAnswer(game, g1, 'C', T0 + 2);

    assert.equal(Engine.closeIfExpired(game, deadline - 1), null, 'aún hay tiempo');
    assert.throws(() => Engine.submitAnswer(game, g2, 'C', deadline), /acabado el tiempo/);

    const result = Engine.closeIfExpired(game, deadline);
    assert.equal(result.closeReason, 'timeout');
    assert.deepEqual(result.hits, [g1]);
    assert.deepEqual(result.misses, [g2]);
    assert.equal(game.players[g2].stats.unanswered, 1);

    assert.throws(() => Engine.submitAnswer(game, g2, 'C', deadline + 1), /cerrada/);
});

test('si el protagonista no responde, la ronda se anula y nadie se mueve', () => {
    const game = newGame(3);
    const { protagonistId } = Engine.startNextRound(game, { now: T0 });
    const [g1] = game.order.filter(id => id !== protagonistId);
    Engine.submitAnswer(game, g1, 'A', T0 + 1);

    const result = Engine.closeRound(game, { now: T0 + 2, reason: 'timeout' });
    assert.equal(result.void, true);
    assert.ok(Object.values(game.players).every(player => player.position === 0));
    assert.equal(game.players[protagonistId].stats.unanswered, 1);
});

// --- Puntuación --------------------------------------------------------------------

test('puntuación: acierto, acierto único y lectura del protagonista', () => {
    const base = { protagonistId: 'p', guesserIds: ['a', 'b', 'c', 'd', 'e'] };

    const sole = scoreRound({ ...base, choice: 'A', category: 'casual', predictions: { a: 'A', b: 'B', c: 'C' } });
    assert.deepEqual(sole.hits, ['a']);
    assert.equal(sole.soleHit, true);
    assert.equal(sole.deltas.a, RULES.movement.guesserHit.casual + RULES.movement.soleHitBonus);
    assert.equal(sole.deltas.p, 1);
    assert.equal(sole.deltas.b, undefined);

    const many = scoreRound({ ...base, choice: 'B', category: 'casual', predictions: { a: 'B', b: 'B', c: 'B', d: 'B', e: 'B' } });
    assert.equal(many.soleHit, false);
    assert.equal(many.deltas.a, RULES.movement.guesserHit.casual, 'sin extra si coinciden varios');
    assert.equal(many.deltas.p, RULES.movement.protagonistMaxFromHits, 'el protagonista tiene tope');

    const extreme = scoreRound({ ...base, choice: 'C', category: 'extreme', predictions: { a: 'C', b: 'C' } });
    assert.equal(extreme.deltas.a, RULES.movement.guesserHit.extreme);
    assert.equal(extreme.deltas.p, 2 + RULES.movement.protagonistExtremeBonus);

    const nobody = scoreRound({ ...base, choice: 'D', category: 'extreme', predictions: { a: 'A' } });
    assert.deepEqual(nobody.deltas, {}, 'nadie acierta: nadie avanza');
});

test('ninguna ronda da más de 4 casillas a un jugador', () => {
    for (const category of ['casual', 'extreme']) {
        for (let hitters = 0; hitters <= 7; hitters += 1) {
            const guesserIds = Array.from({ length: 7 }, (_, i) => `g${i}`);
            const predictions = Object.fromEntries(guesserIds.map((id, i) => [id, i < hitters ? 'A' : 'B']));
            const score = scoreRound({ protagonistId: 'p', choice: 'A', category, predictions, guesserIds });
            for (const amount of Object.values(score.deltas)) assert.ok(amount <= 4, `${category} ${hitters}: ${amount}`);
        }
    }
});

test('las fichas se mueven según la ronda y la puntuación no se aplica dos veces', () => {
    const game = newGame(4);
    const { protagonistId } = Engine.startNextRound(game, { now: T0, category: CATEGORIES.CASUAL });
    const [g1, g2, g3] = game.order.filter(id => id !== protagonistId);

    Engine.submitAnswer(game, protagonistId, 'A', T0 + 1);
    Engine.submitAnswer(game, g1, 'A', T0 + 1);
    Engine.submitAnswer(game, g2, 'A', T0 + 1);
    Engine.submitAnswer(game, g3, 'D', T0 + 1);

    const result = Engine.closeRound(game, { now: T0 + 2 });
    assert.equal(game.players[g1].position, 2);
    assert.equal(game.players[g2].position, 2);
    assert.equal(game.players[g3].position, 0);
    assert.equal(game.players[protagonistId].position, 2);
    assert.deepEqual(result.moves.find(move => move.playerId === g1), { playerId: g1, from: 0, to: 2, delta: 2 });

    assert.equal(Engine.closeRound(game, { now: T0 + 3 }), null, 'cerrar otra vez no hace nada');
    assert.equal(Engine.closeIfExpired(game, T0 + 10_000_000), null);
    assert.equal(game.players[g1].position, 2);
    assert.equal(game.history.length, 1);
    assert.equal(game.players[g1].stats.correctPredictions, 1);
});

test('la partida termina al llegar a la meta, con desempate por distancia y aciertos', () => {
    const game = newGame(3);
    const { protagonistId } = Engine.startNextRound(game, { now: T0, category: CATEGORIES.CASUAL });
    const [g1, g2] = game.order.filter(id => id !== protagonistId);

    game.players[g1].position = game.settings.trackLength - 1;
    game.players[g2].position = game.settings.trackLength - 1;
    game.players[g2].stats.correctPredictions = 5;

    Engine.submitAnswer(game, protagonistId, 'A', T0 + 1);
    Engine.submitAnswer(game, g1, 'A', T0 + 1);
    Engine.submitAnswer(game, g2, 'A', T0 + 1);
    Engine.closeRound(game, { now: T0 + 2 });

    assert.equal(game.phase, Engine.PHASES.FINISHED);
    assert.deepEqual(game.winnerIds, [g2], 'empatan en distancia; gana quien tiene más aciertos');
    assert.throws(() => Engine.startNextRound(game, { now: T0 + 3 }), /terminado/);

    const standings = Engine.getView(game, g1, { now: T0 + 3 }).standings;
    assert.equal(standings[0].playerId, g2);
    assert.equal(standings[0].winner, true);
    assert.equal(standings[0].position, game.settings.trackLength, 'la ficha se muestra en la meta');
    assert.equal(standings[1].place, 2);
});

test('no se puede abrir una ronda con otra abierta', () => {
    const game = newGame(3);
    Engine.startNextRound(game, { now: T0 });
    assert.throws(() => Engine.startNextRound(game, { now: T0 + 1 }), /todavía está abierta/);
});
