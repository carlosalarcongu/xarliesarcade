'use strict';

// PERFILIA · etapa 4: tablero, LA LÍNEA ROJA, ladrillo, MODO EXPLOSIVO y
// comodín.

const test = require('node:test');
const assert = require('node:assert/strict');

const Engine = require('../lib/perfilia/engine');
const { LINE_STATES } = require('../lib/perfilia/board');
const { RULES, CATEGORIES, OPTIONS, getRedLine } = require('../lib/perfilia/rules');

function seeded(seed = 1) {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

function newGame(count = 4, settings = {}, seed = 1) {
    const players = Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `Jugador ${i + 1}` }));
    return Engine.createGame({ players, settings, random: seeded(seed) });
}

const T0 = 1_000_000;
let clock = T0;

// Juega una ronda completa. answers: { protagonist: 'A', <id>: 'B', ... }
// (los adivinadores sin entrada no responden).
function playRound(game, answers = {}, { category = CATEGORIES.CASUAL } = {}) {
    clock += 100_000;
    const current = Engine.startNextRound(game, { now: clock, category, random: seeded(clock) });
    const protagonistId = current.protagonistId;
    if (answers.protagonist) Engine.submitAnswer(game, protagonistId, answers.protagonist, clock + 1);
    for (const [id, option] of Object.entries(answers)) {
        if (id !== 'protagonist' && id !== protagonistId) Engine.submitAnswer(game, id, option, clock + 1);
    }
    return Engine.closeRound(game, { now: clock + 2, reason: 'complete' });
}

// Protagonista del siguiente turno (sin abrirlo).
function nextProtagonist(game) {
    for (let step = 1; step <= game.order.length; step += 1) {
        const id = game.order[(game.turnIndex + step) % game.order.length];
        if (game.players[id].connected) return id;
    }
    return null;
}

function guessersOf(game, protagonistId) {
    return game.order.filter(id => id !== protagonistId);
}

// Deja la partida en la pausa tras la ronda 2 (ya se puede lanzar el ladrillo).
function readyForBricks(game) {
    playRound(game, {});
    playRound(game, {});
    assert.equal(game.phase, Engine.PHASES.REVEAL);
    assert.equal(game.round, 2);
}

// --- Línea Roja ------------------------------------------------------------------

test('la Línea Roja ocupa 3 casillas hacia el 60 % de cada pista', () => {
    assert.equal(RULES.redLine.name, 'LA LÍNEA ROJA');
    assert.deepEqual(getRedLine(18), { start: 11, last: 13, end: 14 });
    assert.deepEqual(getRedLine(24), { start: 14, last: 16, end: 17 });
    assert.deepEqual(getRedLine(30), { start: 18, last: 20, end: 21 });

    for (const track of Object.values(RULES.trackOptions)) {
        const line = getRedLine(track);
        assert.ok(line.start > 0 && line.end < track, `la línea cabe en la pista de ${track}`);
    }

    const view = Engine.getView(newGame(3), 'p1', { now: T0 });
    assert.equal(view.redLine.start, 14);
    assert.equal(view.redLine.name, 'LA LÍNEA ROJA');
});

test('la línea no se puede saltar: la ficha se detiene al llegar', () => {
    const game = newGame(4);
    const line = getRedLine(game.settings.trackLength);
    const protagonistId = nextProtagonist(game);
    const [g1, g2] = guessersOf(game, protagonistId);
    game.players[g1].position = line.start - 1;

    const result = playRound(game, { protagonist: 'A', [g1]: 'A', [g2]: 'B' });

    assert.equal(game.players[g1].position, line.start, 'ganaba 3 y se queda en la línea');
    assert.equal(game.players[g1].line.state, LINE_STATES.STOPPED);
    assert.ok(result.events.some(event => event.type === 'line_stopped' && event.playerId === g1));
    assert.equal(result.moves.find(move => move.playerId === g1).delta, 1);
});

test('acertar una predicción en la línea lleva al otro lado', () => {
    const game = newGame(4);
    const line = getRedLine(game.settings.trackLength);
    const protagonistId = nextProtagonist(game);
    const [g1] = guessersOf(game, protagonistId);
    game.players[g1].position = line.start;
    game.players[g1].line.state = LINE_STATES.STOPPED;

    const result = playRound(game, { protagonist: 'C', [g1]: 'C' });

    assert.equal(game.players[g1].position, line.end);
    assert.equal(game.players[g1].line.state, LINE_STATES.CLEARED);
    assert.ok(result.events.some(event => event.type === 'line_crossed' && event.playerId === g1));
});

test('cada fallo en la línea resta 1 casilla y al segundo se cruza igualmente', () => {
    const game = newGame(3);
    const line = getRedLine(game.settings.trackLength);
    const target = 'p1';
    game.players[target].position = line.start;
    game.players[target].line.state = LINE_STATES.STOPPED;

    const missRound = () => {
        // Rondas en las que p1 adivina y falla (si es protagonista no cuenta).
        while (nextProtagonist(game) === target) playRound(game, {});
        return playRound(game, { protagonist: 'A', [target]: 'B' });
    };

    const first = missRound();
    assert.equal(game.players[target].position, line.start - 1);
    assert.equal(game.players[target].line.misses, 1);
    assert.equal(game.players[target].line.state, LINE_STATES.STOPPED);
    assert.ok(first.events.some(event => event.type === 'line_miss'));

    const second = missRound();
    assert.equal(game.players[target].position, line.start - 2);
    assert.equal(game.players[target].line.state, LINE_STATES.CLEARED, 'la línea queda pagada');
    assert.ok(second.events.some(event => event.type === 'line_forced'));
    assert.equal(game.players[target].stats.penalties, 2);
    assert.equal(game.players[target].stats.lineMisses, 2);

    // Ya pagada, la ficha avanza sin detenerse.
    while (nextProtagonist(game) === target) playRound(game, {});
    playRound(game, { protagonist: 'D', [target]: 'D' }, { category: CATEGORIES.EXTREME });
    assert.ok(game.players[target].position > line.start, 'avanza dentro de la zona sin pararse');
});

test('el avance como protagonista no cruza la línea', () => {
    const game = newGame(4);
    const line = getRedLine(game.settings.trackLength);
    const protagonistId = nextProtagonist(game);
    const guessers = guessersOf(game, protagonistId);
    game.players[protagonistId].position = line.start;
    game.players[protagonistId].line.state = LINE_STATES.STOPPED;

    playRound(game, { protagonist: 'A', [guessers[0]]: 'A', [guessers[1]]: 'A', [guessers[2]]: 'A' });

    assert.equal(game.players[protagonistId].position, line.start);
    assert.equal(game.players[protagonistId].line.state, LINE_STATES.STOPPED);
    assert.equal(game.players[protagonistId].line.misses, 0, 'ser protagonista no es un intento');
});

test('en la línea: un desconectado no suma fallo, uno conectado que no responde sí; una ronda anulada no cuenta', () => {
    const game = newGame(4);
    const line = getRedLine(game.settings.trackLength);
    const protagonistId = nextProtagonist(game);
    const [away, silent] = guessersOf(game, protagonistId);

    for (const id of [away, silent]) {
        game.players[id].position = line.start;
        game.players[id].line.state = LINE_STATES.STOPPED;
    }
    Engine.setConnected(game, away, false);

    playRound(game, { protagonist: 'B' });
    assert.equal(game.players[away].line.misses, 0);
    assert.equal(game.players[away].position, line.start);
    assert.equal(game.players[silent].line.misses, 1);
    assert.equal(game.players[silent].position, line.start - 1);

    playRound(game, {});
    assert.equal(game.players[silent].line.misses, 1, 'ronda anulada: no hay intento');
});

// --- Ladrillo -------------------------------------------------------------------------

test('el ladrillo solo se lanza entre rondas y a partir de la ronda 3', () => {
    const game = newGame(4);
    assert.throws(() => Engine.throwBrick(game, 'p1', 'p2'), /a partir de la ronda 3/);

    playRound(game, {});
    assert.throws(() => Engine.throwBrick(game, 'p1', 'p2'), /a partir de la ronda 3/);
    playRound(game, {});

    Engine.startNextRound(game, { now: clock + 50_000 });
    assert.throws(() => Engine.throwBrick(game, 'p1', 'p2'), /entre rondas/);
    assert.deepEqual(Engine.getBrickTargets(game, 'p1'), []);
});

test('lanzamientos inválidos se rechazan sin gastar el ladrillo', () => {
    const game = newGame(4);
    readyForBricks(game);

    assert.throws(() => Engine.throwBrick(game, 'p1', 'p1'), /a ti/);
    assert.throws(() => Engine.throwBrick(game, 'p1', 'nadie'), /no está en la partida/);
    assert.throws(() => Engine.throwBrick(game, 'intruso', 'p2'), /No juegas/);
    assert.equal(game.players.p1.bricks, 1);

    Engine.throwBrick(game, 'p1', 'p2');
    assert.equal(game.players.p1.bricks, 0);
    assert.ok(game.players.p2.explosive);

    assert.throws(() => Engine.throwBrick(game, 'p3', 'p2'), /MODO EXPLOSIVO/);
    assert.equal(game.players.p3.bricks, 1, 'rechazado: no se gasta');
    assert.throws(() => Engine.throwBrick(game, 'p1', 'p3'), /No te queda ladrillo/);
    assert.deepEqual(new Set(Engine.getBrickTargets(game, 'p3')), new Set(['p1', 'p4']));
});

test('no se puede devolver el ladrillo en la misma pausa; quien no tenía recupera uno', () => {
    const game = newGame(4);
    readyForBricks(game);

    Engine.throwBrick(game, 'p1', 'p2');
    assert.equal(game.players.p2.bricks, 1, 'p2 conserva el suyo (máximo 1)');
    assert.throws(() => Engine.throwBrick(game, 'p2', 'p1'), /devolver/);
    assert.ok(!Engine.getBrickTargets(game, 'p2').includes('p1'));

    Engine.throwBrick(game, 'p2', 'p3');
    assert.equal(game.players.p2.bricks, 0);

    // p1 (sin ladrillo) recibe uno de p4 y recupera ladrillo.
    Engine.throwBrick(game, 'p4', 'p1');
    assert.equal(game.players.p1.bricks, 1);
    assert.equal(game.players.p1.stats.bricksReceived, 1);
    assert.equal(game.players.p4.stats.bricksThrown, 1);
});

test('MODO EXPLOSIVO: dilema extremo obligatorio, doble de casillas con tope y apuesta ganada', () => {
    const game = newGame(5, { intensity: 'explosivo' });
    readyForBricks(game);

    const target = nextProtagonist(game);
    const thrower = guessersOf(game, target)[0];
    Engine.throwBrick(game, thrower, target);

    const others = guessersOf(game, target);
    const before = Object.fromEntries(game.order.map(id => [id, game.players[id].position]));
    clock += 100_000;
    const current = Engine.startNextRound(game, { now: clock, category: CATEGORIES.CASUAL });
    assert.equal(current.protagonistId, target);
    assert.equal(current.category, CATEGORIES.EXTREME, 'obligatorio aunque se pida casual');
    assert.equal(Engine.getView(game, target, { now: clock }).current.explosive.throwerId, thrower);

    Engine.submitAnswer(game, target, 'B', clock + 1);
    for (const id of others) Engine.submitAnswer(game, id, 'B', clock + 1);
    const result = Engine.closeRound(game, { now: clock + 2 });

    // Normal: +3 (tope por aciertos) +1 (extremo) = 4; doble = 8 -> tope 6.
    assert.equal(game.players[target].position - before[target], RULES.brick.protagonistMaxGain);
    // Lanzador: +3 por acertar un extremo +2 de la apuesta.
    assert.equal(game.players[thrower].position - before[thrower], RULES.movement.guesserHit.extreme + RULES.brick.throwerHitBonus);
    assert.equal(game.players[target].explosive, null, 'termina al resolverse');
    assert.equal(game.players[target].stats.explosiveTurns, 1);
    assert.ok(result.events.some(event => event.type === 'explosive_resolved' && event.read));
    assert.deepEqual(result.explosive, { targetId: target, throwerId: thrower });
});

test('MODO EXPLOSIVO: si nadie acierta retrocede el afectado y pierde la apuesta el lanzador', () => {
    const game = newGame(4, { intensity: 'explosivo' });
    readyForBricks(game);

    const target = nextProtagonist(game);
    const [thrower, other] = guessersOf(game, target);
    Engine.throwBrick(game, thrower, target);
    for (const id of game.order) game.players[id].position = 5;

    playRound(game, { protagonist: 'A', [thrower]: 'C', [other]: 'D' });

    assert.equal(game.players[target].position, 5 - RULES.brick.protagonistMissPenalty);
    assert.equal(game.players[thrower].position, 5 - RULES.brick.throwerMissPenalty);
    assert.equal(game.players[other].position, 5);
    assert.equal(game.players[target].stats.penalties, 1);
    assert.equal(game.players[thrower].stats.penalties, 1);
});

test('MODO EXPLOSIVO: si el afectado no responde retrocede, pero el lanzador no se juega nada', () => {
    const game = newGame(4, { intensity: 'explosivo' });
    readyForBricks(game);

    const target = nextProtagonist(game);
    const [thrower] = guessersOf(game, target);
    Engine.throwBrick(game, thrower, target);
    for (const id of game.order) game.players[id].position = 5;

    const result = playRound(game, { [thrower]: 'A' });
    assert.equal(result.void, true);
    assert.equal(game.players[target].position, 5 - RULES.brick.protagonistMissPenalty);
    assert.equal(game.players[thrower].position, 5);
    assert.equal(game.players[target].explosive, null);
});

test('un afectado desconectado conserva el MODO EXPLOSIVO hasta su turno', () => {
    const game = newGame(4);
    readyForBricks(game);

    const target = nextProtagonist(game);
    Engine.throwBrick(game, guessersOf(game, target)[0], target);
    Engine.setConnected(game, target, false);

    playRound(game, {});
    assert.notEqual(game.lastResult.protagonistId, target, 'se salta su turno');
    assert.ok(game.players[target].explosive, 'el estado sigue pendiente');
});

test('el MODO EXPLOSIVO termina con la partida', () => {
    const game = newGame(3);
    readyForBricks(game);

    const protagonist = nextProtagonist(game);
    const [g1, g2] = guessersOf(game, protagonist);
    Engine.throwBrick(game, protagonist, g2);
    game.players[g1].position = game.settings.trackLength - 1;

    playRound(game, { protagonist: 'A', [g1]: 'A' });
    assert.equal(game.phase, Engine.PHASES.FINISHED);
    assert.equal(game.players[g2].explosive, null);
    assert.throws(() => Engine.throwBrick(game, g1, protagonist), /terminado/);
});

test('ninguna ronda da más de 6 casillas, ni siquiera con el ladrillo', () => {
    for (let seed = 1; seed <= 60; seed += 1) {
        const random = seeded(seed);
        const game = newGame(3 + (seed % 6), { intensity: 'explosivo', track: 'larga' }, seed);
        while (game.phase !== Engine.PHASES.FINISHED) {
            if (game.phase === Engine.PHASES.REVEAL) {
                for (const id of game.order) {
                    const targets = Engine.getBrickTargets(game, id);
                    if (targets.length && random() < 0.3) {
                        Engine.throwBrick(game, id, targets[Math.floor(random() * targets.length)]);
                    }
                }
            }
            clock += 100_000;
            const current = Engine.startNextRound(game, { now: clock, random });
            for (const id of game.order) {
                if (random() < 0.9) {
                    Engine.submitAnswer(game, id, OPTIONS[Math.floor(random() * 4)], clock + 1);
                }
            }
            const result = Engine.closeRound(game, { now: clock + 2 });
            for (const move of result.moves) {
                assert.ok(move.delta <= 6, `semilla ${seed}: ${move.delta}`);
                assert.ok(move.to >= 0);
            }
        }
        // Todas terminan, como mucho en el límite de rondas.
        assert.ok(game.round <= RULES.maxRounds, `la partida ${seed} termina a tiempo`);
    }
});

// --- Comodín ----------------------------------------------------------------------------

test('comodín: solo el protagonista, una vez, antes de responder; reinicia la ronda', () => {
    const game = newGame(4);
    clock += 100_000;
    const current = Engine.startNextRound(game, { now: clock, category: CATEGORIES.CASUAL });
    const protagonistId = current.protagonistId;
    const [g1] = guessersOf(game, protagonistId);
    const firstCard = current.cardId;

    Engine.submitAnswer(game, g1, 'A', clock + 1);
    assert.throws(() => Engine.useJoker(game, g1, { now: clock + 2 }), /Solo el protagonista/);
    assert.equal(Engine.getView(game, protagonistId, { now: clock + 2 }).current.canUseJoker, true);

    Engine.useJoker(game, protagonistId, { now: clock + 5000 });
    assert.notEqual(game.current.cardId, firstCard);
    assert.equal(game.current.category, CATEGORIES.CASUAL);
    assert.deepEqual(game.current.predictions, {}, 'las predicciones de la otra tarjeta se descartan');
    assert.equal(game.current.deadline, clock + 5000 + game.settings.answerSeconds * 1000);
    assert.equal(game.players[protagonistId].stats.jokersUsed, 1);

    assert.throws(() => Engine.useJoker(game, protagonistId, { now: clock + 6000 }), /Ya has usado/);
    Engine.submitAnswer(game, protagonistId, 'B', clock + 7000);
    assert.equal(Engine.getView(game, protagonistId, { now: clock + 7000 }).current.canUseJoker, false);
});

test('el comodín no se puede usar tras confirmar la respuesta', () => {
    const game = newGame(3);
    clock += 100_000;
    const { protagonistId } = Engine.startNextRound(game, { now: clock });
    Engine.submitAnswer(game, protagonistId, 'A', clock + 1);
    assert.throws(() => Engine.useJoker(game, protagonistId, { now: clock + 2 }), /Ya has confirmado/);
    assert.equal(game.players[protagonistId].jokers, 1);
});

// --- Vista ---------------------------------------------------------------------------------

test('la vista muestra la línea, el modo explosivo, los ladrillos y a quién se puede lanzar', () => {
    const game = newGame(4);
    readyForBricks(game);
    Engine.throwBrick(game, 'p1', 'p2');

    const view = Engine.getView(game, 'p3', { now: clock });
    const p2 = view.players.find(player => player.id === 'p2');
    assert.equal(p2.explosive, true);
    assert.equal(p2.explosiveBy, 'p1');
    assert.equal(view.players.find(player => player.id === 'p1').bricks, 0);
    assert.equal(p2.lineState, LINE_STATES.BEFORE);
    assert.ok(!view.brick.targets.includes('p2'));
    assert.ok(!view.brick.targets.includes('p3'));
    assert.deepEqual(view.brick.thrownThisBreak.map(item => [item.throwerId, item.targetId]), [['p1', 'p2']]);

    assert.deepEqual(Engine.getView(game, 'espectador', { now: clock }).brick.targets, []);
});

// --- Límite de rondas -------------------------------------------------------------------

test('si nadie llega a la meta en 30 rondas, gana quien vaya primero', () => {
    assert.equal(RULES.maxRounds, 30);
    const game = newGame(3);

    for (let round = 1; round < RULES.maxRounds; round += 1) playRound(game, {});
    assert.equal(game.phase, Engine.PHASES.REVEAL, 'la ronda 29 no termina la partida');

    game.players.p1.position = 9;
    game.players.p2.position = 9;
    game.players.p3.position = 4;
    game.players.p2.stats.correctPredictions = 3;

    playRound(game, {});
    assert.equal(game.round, RULES.maxRounds);
    assert.equal(game.phase, Engine.PHASES.FINISHED);
    assert.equal(game.finishReason, 'round_limit');
    assert.deepEqual(game.winnerIds, ['p2'], 'empate en casillas: desempatan los aciertos');

    const view = Engine.getView(game, 'p1', { now: clock });
    assert.equal(view.finishReason, 'round_limit');
    assert.equal(view.standings[0].playerId, 'p2');
});

test('llegar a la meta termina la partida por la meta', () => {
    const game = newGame(3);
    const protagonistId = nextProtagonist(game);
    const [g1] = guessersOf(game, protagonistId);
    game.players[g1].position = game.settings.trackLength - 1;
    playRound(game, { protagonist: 'A', [g1]: 'A' });
    assert.equal(game.finishReason, 'finish_line');
});
