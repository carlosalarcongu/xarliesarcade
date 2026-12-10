'use strict';

// A-X-F · motor (lib/axf): reglas, puntuación, rotación, privacidad de la
// nota y clasificación. Sin red ni base de datos.

const test = require('node:test');
const assert = require('node:assert/strict');

const Rules = require('../lib/axf/rules');
const Scoring = require('../lib/axf/scoring');
const Engine = require('../lib/axf/engine');

const { MODES } = Rules;
const COMIDA = Rules.resolveCategory('comida').value;

// Generador reproducible.
function seeded(seed = 1) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Devuelve siempre los valores dados (en bucle).
function fixed(...values) {
    let i = 0;
    return () => values[i++ % values.length];
}

const players = names => names.map(name => ({ id: name, name }));

function game(names = ['ana', 'beto', 'carla'], options = {}) {
    return Engine.createGame({ players: players(names), category: COMIDA, random: seeded(7), ...options });
}

// Juega el turno actual con una nota fija y las predicciones dadas.
function playTurn(g, note, predictions) {
    Engine.startTurn(g, { random: () => (note - 1) / 10 + 0.01 });
    const turn = Engine.currentTurn(g);
    assert.equal(turn.note, note);
    if (g.mode === MODES.UNIMOVIL) Engine.confirmIntervention(g, turn.protagonistId);
    for (const [id, value] of Object.entries(predictions)) Engine.submitPrediction(g, id, value);
    return Engine.reveal(g);
}

// --- Reglas -------------------------------------------------------------------

test('categorías predefinidas y LIBRE con texto validado', () => {
    const ids = Rules.CATEGORIES.map(category => category.id);
    assert.equal(ids.length, 15);
    assert.ok(ids.includes('libre'));
    assert.equal(Rules.resolveCategory('peliculas').value.label, 'Películas');
    assert.equal(Rules.resolveCategory('nada').ok, false);

    assert.deepEqual(Rules.resolveCategory('libre', '  Series   de los 90 ').value,
        { id: 'libre', label: 'Series de los 90', emoji: '✍️', free: true });
    for (const bad of ['', 'a', 'x'.repeat(41), '<b>hola</b>', 'mira https://x.com', 'www.algo.es', '!!!', 'ho\u0000la', 42, null]) {
        assert.equal(Rules.resolveCategory('libre', bad).ok, false, String(bad));
    }
});

test('rondas entre 1 y 5; modalidades MULTIJUGADOR y UNIMÓVIL', () => {
    assert.equal(Rules.normalizeRounds(3), 3);
    for (const bad of [0, 6, 2.5, '2', null]) assert.equal(Rules.normalizeRounds(bad), bad === '2' ? 2 : null);
    assert.equal(Rules.isMode('multi'), true);
    assert.equal(Rules.isMode('unimovil'), true);
    assert.equal(Rules.isMode('otra'), false);
    assert.equal(Rules.MODE_LABELS.unimovil, 'UNIMÓVIL');
});

// --- Puntuación (aprobada el 2026-12-10) ----------------------------------------

test('quien adivina: max(0, 10 − 2 × distancia)', () => {
    assert.deepEqual([8, 7, 6, 5, 4, 3, 1, 10].map(p => Scoring.guesserPoints(p, 8)), [10, 8, 6, 4, 2, 0, 0, 6]);
});

test('protagonista: redondear(10 − 2 × |media − nota|), también negativo', () => {
    assert.equal(Scoring.protagonistPoints(8, 8), 10);
    assert.equal(Scoring.protagonistPoints(7, 8), 8);
    assert.equal(Scoring.protagonistPoints(5, 8), 4);
    assert.equal(Scoring.protagonistPoints(3, 8), 0);
    assert.equal(Scoring.protagonistPoints(1, 8), -4);
    assert.equal(Scoring.protagonistPoints(9, 1), -6);
    // La media no se redondea: 7,75 → 10 − 0,5 = 9,5 → 10.
    assert.equal(Scoring.protagonistPoints(7.75, 8), 10);
    assert.equal(Scoring.protagonistPoints(null, 8), null);
    assert.ok(!Object.is(Scoring.protagonistPoints(5.75, 1), -0));
});

test('ejemplo presentado: la ronda de 5 jugadores reparte 30/29/27/27/10', () => {
    const g = game(['ana', 'beto', 'carla', 'dani', 'eva'], { rounds: 1 });
    g.turns.forEach((turn, i) => { turn.protagonistId = ['ana', 'beto', 'carla', 'dani', 'eva'][i]; });

    const results = [
        playTurn(g, 8, { beto: 8, carla: 7, dani: 5, eva: 10 }),
        (Engine.nextTurn(g), playTurn(g, 3, { ana: 4, carla: 2, dani: 6, eva: 3 })),
        (Engine.nextTurn(g), playTurn(g, 10, { ana: 6, beto: 5, dani: 4, eva: 7 })),
        (Engine.nextTurn(g), playTurn(g, 1, { ana: 9, beto: 8, carla: 10, eva: 9 })),
        (Engine.nextTurn(g), playTurn(g, 5, { ana: 5, beto: 6, carla: 5, dani: 4 }))
    ];
    assert.deepEqual(results.map(r => r.mean), [7.5, 3.75, 5.5, 9, 5]);
    assert.deepEqual(results.map(r => r.protagonistPoints), [9, 9, 1, -6, 10]);

    Engine.nextTurn(g);
    assert.equal(g.phase, Engine.PHASES.FINISHED);
    const standings = Object.fromEntries(Engine.getStandings(g).map(s => [s.name, s.totalPoints]));
    assert.deepEqual(standings, { eva: 30, ana: 29, beto: 27, carla: 27, dani: 10 });
    const top = Engine.getStandings(g);
    assert.equal(top[0].name, 'eva');
    assert.equal(top[0].winner, true);
    // Mismos puntos, mismo puesto.
    assert.equal(top.find(s => s.name === 'beto').place, top.find(s => s.name === 'carla').place);
});

// --- Rotación y notas -----------------------------------------------------------

test('rotación justa: jugadores × rondas turnos y el mismo número para cada uno', () => {
    const g = game(['a', 'b', 'c', 'd', 'e'], { rounds: 3 });
    assert.equal(g.turns.length, 15);
    const counts = {};
    for (const turn of g.turns) counts[turn.protagonistId] = (counts[turn.protagonistId] || 0) + 1;
    assert.deepEqual(Object.values(counts), [3, 3, 3, 3, 3]);
    // Cada ronda recorre el mismo orden.
    const order = g.turns.slice(0, 5).map(t => t.protagonistId);
    assert.deepEqual(g.turns.slice(5, 10).map(t => t.protagonistId), order);
    assert.equal(new Set(order).size, 5);
});

test('notas uniformes del 1 al 10 asignadas al comenzar el turno', () => {
    const random = seeded(99);
    const counts = new Array(11).fill(0);
    for (let i = 0; i < 20000; i++) counts[Engine.drawNote(random)]++;
    assert.equal(counts[0], 0);
    for (let note = 1; note <= 10; note++) assert.ok(Math.abs(counts[note] - 2000) < 200, `nota ${note}: ${counts[note]}`);
    assert.equal(Engine.drawNote(() => 0), 1);
    assert.equal(Engine.drawNote(() => 0.999999), 10);

    const g = game();
    assert.equal(Engine.currentTurn(g).note, null, 'sin nota antes de comenzar');
    Engine.startTurn(g, { random: () => 0.55 });
    assert.equal(Engine.currentTurn(g).note, 6);
    assert.throws(() => Engine.startTurn(g), /ya ha comenzado/);
    assert.equal(Engine.currentTurn(g).note, 6, 'la nota no cambia');
});

test('la nota solo la ve el protagonista; las predicciones ajenas, nadie hasta revelar', () => {
    const g = game(['ana', 'beto', 'carla']);
    Engine.startTurn(g, { random: () => 0.35 });
    const turn = Engine.currentTurn(g);
    const [other1, other2] = ['ana', 'beto', 'carla'].filter(id => id !== turn.protagonistId);

    assert.equal(Engine.getView(g, turn.protagonistId).turn.note, 4);
    assert.equal(Engine.getView(g, other1).turn.note, null);
    // Ni pidiéndolo: revealNote solo sirve en UNIMÓVIL.
    assert.equal(Engine.getView(g, other1, { revealNote: true }).turn.note, null);
    assert.equal(Engine.getView(g, 'desconocido').turn.note, null);

    Engine.submitPrediction(g, other1, 7);
    const seenByOther = JSON.stringify(Engine.getView(g, other2));
    assert.doesNotMatch(seenByOther, /"note":4|"value"/);
    assert.equal(Engine.getView(g, other1).turn.myPrediction, 7);
    assert.equal(Engine.getView(g, other2).turn.myPrediction, null);
    assert.deepEqual(Engine.getView(g, other2).turn.progress, { expected: 2, answered: 1, answeredIds: [other1] });
    assert.equal(Engine.getView(g, other2).result, null);
});

test('una predicción por jugador, válida y no la del protagonista', () => {
    const g = game(['ana', 'beto', 'carla']);
    Engine.startTurn(g, { random: () => 0.5 });
    const turn = Engine.currentTurn(g);
    const other = g.players.find(p => p.id !== turn.protagonistId).id;

    assert.throws(() => Engine.submitPrediction(g, turn.protagonistId, 5), /protagonista/);
    for (const bad of [0, 11, 5.5, '5', null]) {
        assert.throws(() => Engine.submitPrediction(g, other, bad), /del 1 al 10/);
    }
    assert.throws(() => Engine.submitPrediction(g, 'intruso', 5), /No participas/);
    Engine.submitPrediction(g, other, 5);
    assert.throws(() => Engine.submitPrediction(g, other, 6), /Ya has enviado/);
    assert.equal(turn.predictions.get(other), 5);
});

test('control manual: revelar con todos los conectados y avanzar a mano, sin pasos automáticos', () => {
    const g = game(['ana', 'beto', 'carla']);
    assert.throws(() => Engine.reveal(g), /ningún turno/);
    assert.throws(() => Engine.nextTurn(g), /Primero revela/);
    Engine.startTurn(g, { random: () => 0.75 });
    const turn = Engine.currentTurn(g);
    const others = g.players.map(p => p.id).filter(id => id !== turn.protagonistId);

    Engine.submitPrediction(g, others[0], 8);
    assert.equal(Engine.canReveal(g), false);
    assert.throws(() => Engine.reveal(g), /Faltan/);
    Engine.submitPrediction(g, others[1], 6);
    // Todos han respondido, pero la fase no cambia sola.
    assert.equal(g.phase, Engine.PHASES.GUESSING);
    assert.equal(Engine.canReveal(g), true);

    const result = Engine.reveal(g);
    assert.equal(result.mean, 7);
    assert.equal(result.protagonistPoints, 8);
    assert.equal(g.phase, Engine.PHASES.REVEAL);
    assert.throws(() => Engine.reveal(g), /ningún turno/);
    Engine.nextTurn(g);
    assert.equal(g.phase, Engine.PHASES.WAITING);
});

test('un desconectado no bloquea la revelación: sin puntos y fuera de la media', () => {
    const g = game(['ana', 'beto', 'carla']);
    Engine.startTurn(g, { random: () => 0.15 });
    const turn = Engine.currentTurn(g);
    const [present, absent] = g.players.map(p => p.id).filter(id => id !== turn.protagonistId);
    Engine.setConnected(g, absent, false);
    Engine.submitPrediction(g, present, 2);
    assert.equal(Engine.canReveal(g), true);
    const result = Engine.reveal(g);
    assert.equal(result.predictions.length, 1);
    assert.equal(result.mean, 2);
    assert.equal(g.players.find(p => p.id === absent).stats.totalPoints, 0);
});

test('turno de un protagonista desconectado: se pasa al final sin perderlo, con su nota', () => {
    const g = game(['ana', 'beto', 'carla'], { rounds: 1 });
    const first = Engine.currentTurn(g);
    assert.throws(() => Engine.postponeTurn(g), /desconectado/);
    Engine.startTurn(g, { random: () => 0.85 });
    Engine.setConnected(g, first.protagonistId, false);
    Engine.postponeTurn(g);
    assert.equal(g.phase, Engine.PHASES.WAITING);
    assert.notEqual(Engine.currentTurn(g).protagonistId, first.protagonistId);
    assert.equal(g.turns.at(-1), first);
    assert.equal(first.note, 9, 'conserva la nota');

    // Al llegar a él, mantiene la misma nota.
    for (let i = 0; i < 2; i++) {
        const turn = Engine.currentTurn(g);
        Engine.startTurn(g, { random: () => 0.1 });
        for (const id of Engine.guesserIds(g)) if (g.players.find(p => p.id === id).connected) Engine.submitPrediction(g, id, 2);
        Engine.reveal(g);
        Engine.nextTurn(g);
        assert.ok(turn);
    }
    Engine.setConnected(g, first.protagonistId, true);
    Engine.startTurn(g, { random: () => 0.1 });
    assert.equal(Engine.currentTurn(g).note, 9);
});

test('abandonar la partida quita sus turnos pendientes y no rompe la rotación', () => {
    const g = game(['ana', 'beto', 'carla'], { rounds: 2 });
    const leaving = g.turns[1].protagonistId;
    Engine.removePlayer(g, leaving);
    assert.equal(g.turns.length, 4);
    assert.ok(g.turns.every(t => t.protagonistId !== leaving));
    assert.ok(Engine.guesserIds(g).every(id => id !== leaving));
});

// --- UNIMÓVIL y práctica -----------------------------------------------------------

test('UNIMÓVIL: la nota solo se entrega a petición y deja de enviarse al ocultarla', () => {
    const g = game(['ana', 'beto', 'carla'], { mode: MODES.UNIMOVIL });
    Engine.startTurn(g, { random: () => 0.25 });
    const turn = Engine.currentTurn(g);
    const others = Engine.guesserIds(g);

    assert.equal(Engine.getView(g, 'device').turn.note, null, 'sin pedirla no se envía');
    assert.equal(Engine.getView(g, 'device', { revealNote: true }).turn.note, 3);
    // Antes de ocultar la nota no se aceptan predicciones.
    assert.throws(() => Engine.submitPrediction(g, others[0], 3), /oculte su nota/);
    assert.equal(Engine.canReveal(g), false);
    Engine.confirmIntervention(g, turn.protagonistId);
    assert.equal(Engine.getView(g, 'device', { revealNote: true }).turn.note, null, 'una vez oculta ya no se envía');

    Engine.submitPrediction(g, others[0], 3);
    const view = Engine.getView(g, 'device');
    assert.equal(view.turn.myPrediction, null, 'en el móvil compartido no se devuelve ninguna predicción');
    assert.doesNotMatch(JSON.stringify(view), /"value"/);
    Engine.submitPrediction(g, others[1], 5);
    const result = Engine.reveal(g);
    assert.equal(result.mean, 4);
});

test('práctica individual: solo la nota, sin predicciones inventadas ni puntos', () => {
    const g = game(['solo'], { rounds: 2 });
    assert.equal(g.practice, true);
    assert.equal(g.turns.length, 2);
    Engine.startTurn(g, { random: () => 0.05 });
    assert.equal(Engine.getView(g, 'solo').turn.note, 1);
    assert.equal(Engine.getView(g, 'solo').turn.progress.expected, 0);
    assert.equal(Engine.canReveal(g), true);
    const result = Engine.reveal(g);
    assert.deepEqual(result.predictions, []);
    assert.equal(result.mean, null);
    assert.equal(result.protagonistPoints, null);
    Engine.nextTurn(g);
    Engine.startTurn(g, { random: () => 0.95 });
    Engine.reveal(g);
    Engine.nextTurn(g);
    const [only] = Engine.getStandings(g);
    assert.equal(only.totalPoints, 0);
    assert.equal(only.winner, false);
    assert.equal(only.protagonistTurns, 2);
});

// --- Final -------------------------------------------------------------------------

test('clasificación final y estadísticas de la partida', () => {
    const g = game(['ana', 'beto', 'carla'], { rounds: 1 });
    g.turns.forEach((turn, i) => { turn.protagonistId = ['ana', 'beto', 'carla'][i]; });
    playTurn(g, 6, { beto: 6, carla: 6 });
    Engine.nextTurn(g);
    playTurn(g, 2, { ana: 5, carla: 9 });
    Engine.nextTurn(g);
    playTurn(g, 9, { ana: 9, beto: 7 });
    Engine.nextTurn(g);

    const view = Engine.getView(g, 'ana');
    assert.equal(view.phase, Engine.PHASES.FINISHED);
    const ana = view.standings.find(s => s.name === 'ana');
    // Ana: protagonista 10 (media 6), adivina 5 con nota 2 (4) y 9 con nota 9 (10).
    assert.equal(ana.totalPoints, 24);
    assert.equal(ana.exactHits, 1);
    assert.equal(ana.averageDistance, 1.5);
    assert.equal(ana.protagonistTurns, 1);
    assert.equal(ana.protagonistPoints, 10);

    const stats = view.stats;
    assert.equal(stats.turnsPlayed, 3);
    assert.equal(stats.averageNote, 17 / 3);
    assert.equal(stats.predictionCount, 6);
    assert.equal(Math.round(stats.exactPercent), 50);
    assert.equal(stats.bestTurn.protagonistName, 'ana');
    assert.equal(stats.greatestAgreement.protagonistName, 'ana');
    assert.equal(stats.greatestAgreement.spread, 0);
    assert.equal(view.turn, null);
});
