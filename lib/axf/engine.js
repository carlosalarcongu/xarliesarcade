'use strict';

// A-X-F · motor de partida. Sin red ni temporizadores: el módulo de la sala
// (games/axf.js) le pasa las acciones del anfitrión y de los jugadores. El
// servidor decide aquí protagonista, nota, predicciones, puntos y
// clasificación; el cliente nunca puede cambiarlos.
//
// Fases de la partida:
//   WAITING   turno preparado; el anfitrión lo comienza.
//   GUESSING  nota asignada; el protagonista la ve y los demás predicen.
//             En UNIMÓVIL el protagonista debe ocultar su nota
//             (confirmIntervention) antes de que se acepten predicciones.
//   REVEAL    resultados del turno publicados; el anfitrión avanza.
//   FINISHED  clasificación final.
//
// No hay temporizadores: nada avanza solo.

const { scoreTurn } = require('./scoring');
const { RULES, MODES, isNote, isMode, normalizeRounds } = require('./rules');

const PHASES = Object.freeze({
    WAITING: 'WAITING',
    GUESSING: 'GUESSING',
    REVEAL: 'REVEAL',
    FINISHED: 'FINISHED'
});

class AxfError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}

function fail(code, message) {
    throw new AxfError(code, message);
}

function emptyStats() {
    return {
        totalPoints: 0,
        guessPoints: 0,
        protagonistPoints: 0,
        predictions: 0,
        exactHits: 0,
        distanceSum: 0,
        protagonistTurns: 0
    };
}

function shuffle(items, random) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

// Nota uniforme 1-10.
function drawNote(random) {
    const span = RULES.maxNote - RULES.minNote + 1;
    const note = RULES.minNote + Math.min(span - 1, Math.floor(random() * span));
    return note;
}

// players: [{ id, name }] en el orden de la sala. El orden de los turnos se
// sortea una vez y se repite cada ronda: todos son protagonistas `rounds`
// veces.
function createGame({ players, mode = MODES.MULTI, rounds = RULES.defaultRounds, category, random = Math.random } = {}) {
    if (!Array.isArray(players) || players.length < RULES.minPlayers) fail('players', 'No hay participantes.');
    if (players.length > RULES.maxPlayers) fail('players', `Máximo ${RULES.maxPlayers} participantes.`);
    if (!isMode(mode)) fail('mode', 'Modalidad no válida.');
    const roundCount = normalizeRounds(rounds);
    if (!roundCount) fail('rounds', `Rondas entre ${RULES.minRounds} y ${RULES.maxRounds}.`);
    if (!category || typeof category.label !== 'string') fail('category', 'Falta la categoría.');

    const ids = players.map(player => player.id);
    if (new Set(ids).size !== ids.length) fail('players', 'Participantes repetidos.');

    const order = shuffle(ids, random);
    const turns = [];
    for (let round = 1; round <= roundCount; round++) {
        for (const protagonistId of order) {
            turns.push({
                id: turns.length + 1,
                round,
                protagonistId,
                note: null,
                predictions: new Map(),
                interventionDone: false,
                result: null
            });
        }
    }

    return {
        mode,
        rounds: roundCount,
        category: { ...category },
        practice: players.length === 1,
        players: players.map(player => ({
            id: player.id,
            name: player.name,
            connected: player.connected !== false,
            left: false,
            stats: emptyStats()
        })),
        order,
        turns,
        // Índice del turno en curso dentro de `turns` (los turnos pasados al
        // final de la cola se reordenan en el propio array).
        index: 0,
        playedTurns: [],
        phase: PHASES.WAITING
    };
}

function findPlayer(game, playerId) {
    return game.players.find(player => player.id === playerId) || null;
}

function currentTurn(game) {
    return game.phase === PHASES.FINISHED ? null : game.turns[game.index] || null;
}

function isActive(player) {
    return Boolean(player) && !player.left;
}

// Quienes deben predecir en el turno: todos los participantes activos menos
// el protagonista.
function guesserIds(game, turn = currentTurn(game)) {
    if (!turn) return [];
    return game.players
        .filter(player => isActive(player) && player.id !== turn.protagonistId)
        .map(player => player.id);
}

// FASE 1 · el anfitrión comienza el turno: se asigna la nota (una sola vez:
// un turno pasado al final de la cola conserva la suya).
function startTurn(game, { random = Math.random } = {}) {
    if (game.phase !== PHASES.WAITING) fail('phase', 'El turno ya ha comenzado.');
    const turn = currentTurn(game);
    if (!turn) fail('phase', 'No quedan turnos.');
    if (turn.note === null) turn.note = drawNote(random);
    if (!isNote(turn.note)) fail('note', 'Nota no válida.');
    game.phase = PHASES.GUESSING;
    return turn;
}

// UNIMÓVIL: el protagonista ha terminado su intervención y oculta la nota.
// Desde ese momento se aceptan predicciones y la nota ya no se envía.
function confirmIntervention(game, playerId) {
    const turn = currentTurn(game);
    if (game.phase !== PHASES.GUESSING || !turn) fail('phase', 'No hay ninguna intervención en curso.');
    if (playerId !== turn.protagonistId) fail('forbidden', 'Solo el protagonista termina su intervención.');
    turn.interventionDone = true;
    return turn;
}

function acceptsPredictions(game, turn = currentTurn(game)) {
    if (game.phase !== PHASES.GUESSING || !turn) return false;
    return game.mode !== MODES.UNIMOVIL || turn.interventionDone;
}

// FASE 3 · una predicción por jugador y turno; no se puede cambiar.
function submitPrediction(game, playerId, value) {
    const turn = currentTurn(game);
    if (game.phase !== PHASES.GUESSING || !turn) fail('phase', 'Ahora no se puede predecir.');
    if (!acceptsPredictions(game, turn)) fail('phase', 'Espera a que el protagonista oculte su nota.');
    const player = findPlayer(game, playerId);
    if (!isActive(player)) fail('forbidden', 'No participas en esta partida.');
    if (playerId === turn.protagonistId) fail('forbidden', 'El protagonista no predice su propia nota.');
    if (!isNote(value)) fail('value', `La predicción va del ${RULES.minNote} al ${RULES.maxNote}.`);
    if (turn.predictions.has(playerId)) fail('duplicate', 'Ya has enviado tu predicción.');
    turn.predictions.set(playerId, value);
    return turn;
}

// Progreso visible para todos (sin valores).
function getProgress(game) {
    const turn = currentTurn(game);
    const expected = guesserIds(game, turn);
    const answered = expected.filter(id => turn?.predictions.has(id));
    const pendingConnected = expected.filter(id => !turn?.predictions.has(id) && findPlayer(game, id)?.connected);
    return {
        expected: expected.length,
        answered: answered.length,
        answeredIds: answered,
        pendingConnected: pendingConnected.length
    };
}

// FASE 4 · el anfitrión revela cuando han respondido todos los conectados
// (decisión del usuario: quien falte desconectado no puntúa ni cuenta en la
// media). En práctica no hay predicciones.
function canReveal(game) {
    if (game.phase !== PHASES.GUESSING) return false;
    const turn = currentTurn(game);
    if (game.mode === MODES.UNIMOVIL && !turn.interventionDone && guesserIds(game, turn).length) return false;
    return getProgress(game).pendingConnected === 0;
}

function reveal(game) {
    if (game.phase !== PHASES.GUESSING) fail('phase', 'No hay ningún turno que revelar.');
    if (!canReveal(game)) fail('pending', 'Faltan predicciones de jugadores conectados.');

    const turn = currentTurn(game);
    const predictions = [...turn.predictions.entries()]
        .filter(([playerId]) => isActive(findPlayer(game, playerId)))
        .map(([playerId, value]) => ({ playerId, value }));
    const result = scoreTurn(turn.note, predictions);
    turn.result = result;

    // En práctica no se acumulan puntos.
    if (!game.practice) {
        for (const row of result.predictions) {
            const stats = findPlayer(game, row.playerId).stats;
            stats.guessPoints += row.points;
            stats.totalPoints += row.points;
            stats.predictions += 1;
            stats.distanceSum += row.distance;
            if (row.exact) stats.exactHits += 1;
        }
    }
    const protagonist = findPlayer(game, turn.protagonistId);
    protagonist.stats.protagonistTurns += 1;
    if (!game.practice && result.protagonistPoints !== null) {
        protagonist.stats.protagonistPoints += result.protagonistPoints;
        protagonist.stats.totalPoints += result.protagonistPoints;
    }

    game.playedTurns.push(turn);
    game.phase = PHASES.REVEAL;
    return result;
}

function remainingTurns(game) {
    return game.turns.length - game.index - (game.phase === PHASES.REVEAL ? 1 : 0);
}

function isLastTurn(game) {
    return game.index >= game.turns.length - 1;
}

// FASE 5 · el anfitrión pasa al turno siguiente (o termina la partida).
function nextTurn(game) {
    if (game.phase !== PHASES.REVEAL) fail('phase', 'Primero revela los resultados.');
    if (isLastTurn(game)) {
        game.phase = PHASES.FINISHED;
        return null;
    }
    game.index += 1;
    game.phase = PHASES.WAITING;
    return currentTurn(game);
}

// El anfitrión pasa el turno de un protagonista desconectado al final de la
// cola (decisión del usuario): no lo pierde, y si ya tenía nota y
// predicciones, las conserva.
function postponeTurn(game) {
    if (![PHASES.WAITING, PHASES.GUESSING].includes(game.phase)) fail('phase', 'Este turno ya no se puede pasar.');
    const turn = currentTurn(game);
    const protagonist = findPlayer(game, turn.protagonistId);
    if (protagonist?.connected) fail('connected', 'Solo se pasa el turno de un protagonista desconectado.');
    if (isLastTurn(game) || game.turns.slice(game.index + 1).every(item => item.protagonistId === turn.protagonistId)) {
        fail('alone', 'No queda ningún otro turno al que pasar.');
    }
    game.turns.splice(game.index, 1);
    game.turns.push(turn);
    game.phase = PHASES.WAITING;
    return currentTurn(game);
}

// El anfitrión termina la partida antes de tiempo (cuenta lo jugado).
function finish(game) {
    if (game.phase === PHASES.FINISHED) return;
    game.phase = PHASES.FINISHED;
}

function setConnected(game, playerId, connected) {
    const player = findPlayer(game, playerId);
    if (player) player.connected = Boolean(connected);
}

// Un jugador abandona la sala: se quitan sus turnos pendientes; si era el
// turno en curso sin revelar, se descarta (no puntúa) y se espera al
// siguiente. Sus predicciones sin revelar no cuentan.
function removePlayer(game, playerId) {
    const player = findPlayer(game, playerId);
    if (!player || player.left) return;
    player.left = true;
    player.connected = false;
    if (game.phase === PHASES.FINISHED) return;

    const current = currentTurn(game);
    const currentIsTheirs = current?.protagonistId === playerId && game.phase !== PHASES.REVEAL;
    const keep = game.turns.filter((turn, index) => index < game.index
        || (index === game.index && !currentIsTheirs)
        || turn.protagonistId !== playerId);
    game.turns = keep;

    if (currentIsTheirs) {
        game.phase = PHASES.WAITING;
        if (game.index >= game.turns.length) game.phase = PHASES.FINISHED;
    }
    if (game.players.filter(isActive).length < 1) game.phase = PHASES.FINISHED;
}

// --- Clasificación y estadísticas -------------------------------------------

function averageDistance(stats) {
    return stats.predictions ? stats.distanceSum / stats.predictions : null;
}

function compareStanding(a, b) {
    return b.stats.totalPoints - a.stats.totalPoints
        || b.stats.exactHits - a.stats.exactHits
        || (averageDistance(a.stats) ?? 99) - (averageDistance(b.stats) ?? 99)
        || a.name.localeCompare(b.name, 'es');
}

// Puesto compartido solo con los mismos puntos. Gana(n) el(los) de más puntos.
function getStandings(game) {
    const sorted = game.players.filter(isActive).sort(compareStanding);
    let place = 0;
    let lastPoints = null;
    return sorted.map((player, index) => {
        if (player.stats.totalPoints !== lastPoints) {
            place = index + 1;
            lastPoints = player.stats.totalPoints;
        }
        return {
            playerId: player.id,
            name: player.name,
            place,
            winner: !game.practice && place === 1 && game.playedTurns.length > 0,
            totalPoints: player.stats.totalPoints,
            guessPoints: player.stats.guessPoints,
            protagonistPoints: player.stats.protagonistPoints,
            exactHits: player.stats.exactHits,
            predictions: player.stats.predictions,
            averageDistance: averageDistance(player.stats),
            protagonistTurns: player.stats.protagonistTurns
        };
    });
}

function turnSummary(game, turn) {
    return {
        turnId: turn.id,
        round: turn.round,
        protagonistId: turn.protagonistId,
        protagonistName: findPlayer(game, turn.protagonistId)?.name || '',
        note: turn.note,
        mean: turn.result.mean,
        protagonistPoints: turn.result.protagonistPoints
    };
}

// Estadísticas de la partida.
// - Nota media asignada: media de las notas reveladas.
// - Nota media percibida: media de todas las predicciones.
// - Precisión de transmisión: diferencia media entre la media de cada turno
//   y su nota (0 = se transmitió exacto).
// - Mejor turno: más puntos del protagonista (empate: media más cercana).
// - Mayor coincidencia: el turno con predicciones más agrupadas (menor
//   diferencia entre la más alta y la más baja, con al menos 2).
function getGameStats(game) {
    const played = game.playedTurns.filter(turn => turn.result);
    const notes = played.map(turn => turn.note);
    const allPredictions = played.flatMap(turn => turn.result.predictions);
    const withPredictions = played.filter(turn => turn.result.predictions.length);
    const avg = values => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);

    const best = [...withPredictions].sort((a, b) =>
        b.result.protagonistPoints - a.result.protagonistPoints
        || a.result.meanDistance - b.result.meanDistance
        || a.id - b.id)[0] || null;

    const spread = turn => {
        const values = turn.result.predictions.map(row => row.value);
        return Math.max(...values) - Math.min(...values);
    };
    const agreement = played
        .filter(turn => turn.result.predictions.length >= 2)
        .sort((a, b) => spread(a) - spread(b)
            || b.result.predictions.length - a.result.predictions.length
            || a.id - b.id)[0] || null;

    return {
        turnsPlayed: played.length,
        averageNote: avg(notes),
        averagePrediction: avg(allPredictions.map(row => row.value)),
        transmissionError: avg(withPredictions.map(turn => turn.result.meanDistance)),
        predictionCount: allPredictions.length,
        exactPercent: allPredictions.length
            ? (allPredictions.filter(row => row.exact).length / allPredictions.length) * 100
            : null,
        bestTurn: best ? turnSummary(game, best) : null,
        greatestAgreement: agreement
            ? { ...turnSummary(game, agreement), spread: spread(agreement), values: agreement.result.predictions.map(row => row.value) }
            : null
    };
}

// --- Vistas -------------------------------------------------------------------

// Vista para un jugador. La nota solo va al protagonista (o, en UNIMÓVIL,
// al dispositivo cuando la pide explícitamente antes de ocultarla). Las
// predicciones ajenas nunca salen antes de la revelación; la propia sí.
function getView(game, viewerId, { revealNote = false } = {}) {
    const turn = currentTurn(game);
    const progress = getProgress(game);
    const viewer = findPlayer(game, viewerId);

    const view = {
        phase: game.phase,
        mode: game.mode,
        practice: game.practice,
        rounds: game.rounds,
        category: { ...game.category },
        totalTurns: game.turns.length,
        turnNumber: Math.min(game.index + 1, game.turns.length),
        remainingTurns: remainingTurns(game),
        players: game.players.filter(isActive).map(player => ({
            id: player.id,
            name: player.name,
            connected: player.connected,
            totalPoints: player.stats.totalPoints
        })),
        turn: null,
        result: null,
        canReveal: canReveal(game),
        standings: null,
        stats: null
    };

    if (turn && game.phase !== PHASES.FINISHED) {
        const isProtagonist = viewerId === turn.protagonistId;
        const noteVisible = game.phase === PHASES.REVEAL
            || (game.phase === PHASES.GUESSING && turn.note !== null && (
                game.mode === MODES.UNIMOVIL
                    ? revealNote && !turn.interventionDone
                    : isProtagonist
            ));
        view.turn = {
            id: turn.id,
            round: turn.round,
            protagonistId: turn.protagonistId,
            protagonistName: findPlayer(game, turn.protagonistId)?.name || '',
            protagonistConnected: Boolean(findPlayer(game, turn.protagonistId)?.connected),
            isProtagonist,
            note: noteVisible ? turn.note : null,
            interventionDone: turn.interventionDone,
            acceptsPredictions: acceptsPredictions(game, turn),
            progress: { expected: progress.expected, answered: progress.answered, answeredIds: progress.answeredIds },
            myPrediction: game.mode === MODES.MULTI && viewer && turn.predictions.has(viewerId)
                ? turn.predictions.get(viewerId)
                : null,
            mustPredict: game.mode === MODES.MULTI && isActive(viewer) && !isProtagonist && !turn.predictions.has(viewerId)
        };
    }

    if (game.phase === PHASES.REVEAL && turn?.result) {
        const names = new Map(game.players.map(player => [player.id, player.name]));
        view.result = {
            ...turn.result,
            protagonistId: turn.protagonistId,
            protagonistName: names.get(turn.protagonistId) || '',
            predictions: turn.result.predictions.map(row => ({ ...row, name: names.get(row.playerId) || '' }))
        };
    }

    if (game.phase === PHASES.FINISHED) {
        view.standings = getStandings(game);
        view.stats = getGameStats(game);
    }
    return view;
}

module.exports = {
    PHASES,
    AxfError,
    drawNote,
    createGame,
    currentTurn,
    guesserIds,
    startTurn,
    confirmIntervention,
    acceptsPredictions,
    submitPrediction,
    getProgress,
    canReveal,
    reveal,
    nextTurn,
    postponeTurn,
    finish,
    setConnected,
    removePlayer,
    getStandings,
    getGameStats,
    getView,
    isLastTurn
};
