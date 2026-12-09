'use strict';

// PERFILIA · motor de partida. Sin red ni temporizadores: el módulo de la
// sala (games/perfilia.js) le pasa la hora y decide cuándo cerrar. Todo lo
// que importa (protagonista, tarjeta, respuestas, aciertos y movimiento) se
// decide aquí, en el servidor.

const Deck = require('./deck');
const Board = require('./board');
const { scoreRound } = require('./scoring');
const {
    RULES,
    CATEGORIES,
    isOption,
    getIntensityLevel,
    getTrackLength,
    getRedLine
} = require('./rules');

const PHASES = Object.freeze({
    ANSWERING: 'ANSWERING',
    REVEAL: 'REVEAL',
    FINISHED: 'FINISHED'
});

class PerfiliaError extends Error {
    constructor(code, message) {
        super(message);
        this.code = code;
    }
}

function fail(code, message) {
    throw new PerfiliaError(code, message);
}

function normalizeSettings(settings = {}) {
    const intensity = getIntensityLevel(settings.intensity).id;
    const track = RULES.trackOptions[settings.track] ? settings.track : RULES.defaultTrack;
    const answerSeconds = RULES.answerSecondsOptions.includes(Number(settings.answerSeconds))
        ? Number(settings.answerSeconds)
        : RULES.defaultAnswerSeconds;

    const categories = {
        casual: settings.categories?.casual !== false,
        extreme: settings.categories?.extreme !== false
    };
    if (!categories.casual && !categories.extreme) categories.casual = true;

    return {
        intensity,
        track,
        trackLength: getTrackLength(track),
        answerSeconds,
        categories
    };
}

function emptyStats() {
    return {
        timesProtagonist: 0,
        choicesMade: 0,
        predictionsMade: 0,
        correctPredictions: 0,
        soleHits: 0,
        timesReadByOthers: 0,
        unanswered: 0,
        squaresGained: 0,
        penalties: 0,
        lineMisses: 0,
        explosiveTurns: 0,
        bricksThrown: 0,
        bricksReceived: 0,
        jokersUsed: 0
    };
}

function createGame({ players, settings, random = Math.random, cards = Deck.loadCards() } = {}) {
    if (!Array.isArray(players)) fail('invalid_players', 'Faltan los jugadores.');

    const ids = players.map(player => player?.id);
    if (ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) {
        fail('invalid_players', 'Jugadores no válidos.');
    }

    if (players.length < RULES.players.min) {
        fail('too_few_players', `Hacen falta al menos ${RULES.players.min} jugadores.`);
    }
    if (players.length > RULES.players.max) {
        fail('too_many_players', `Como máximo pueden jugar ${RULES.players.max} jugadores.`);
    }

    const normalized = normalizeSettings(settings);
    if (!Deck.availableCategories(cards, normalized).length) {
        fail('empty_deck', 'No hay tarjetas para esta configuración.');
    }

    const game = {
        settings: normalized,
        phase: PHASES.REVEAL,
        round: 0,
        // El orden de turnos se sortea una vez y no cambia (tampoco al
        // reconectar).
        order: shuffleIds(ids, random),
        turnIndex: -1,
        players: {},
        deck: Deck.createDeckState(cards, normalized, random),
        current: null,
        lastResult: null,
        history: [],
        // Ladrillos lanzados en la pausa actual entre rondas.
        breakThrows: [],
        brickLog: [],
        finishReason: null,
        winnerIds: []
    };

    for (const player of players) {
        game.players[player.id] = {
            id: player.id,
            name: String(player.name || '').slice(0, 32),
            position: 0,
            connected: player.connected !== false,
            line: Board.createLineStatus(),
            bricks: RULES.brick.perPlayer,
            jokers: RULES.jokersPerPlayer,
            // { throwerId, round } mientras está en MODO EXPLOSIVO.
            explosive: null,
            stats: emptyStats()
        };
    }

    return game;
}

function shuffleIds(ids, random) {
    const copy = [...ids];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

// Siguiente protagonista: el siguiente del orden que esté conectado. Si no
// hay nadie conectado, el siguiente sin más.
function nextProtagonistIndex(game) {
    const total = game.order.length;
    for (let step = 1; step <= total; step += 1) {
        const index = (game.turnIndex + step) % total;
        if (game.players[game.order[index]].connected) return index;
    }
    return (game.turnIndex + 1) % total;
}

// Dilemas cada vez más comprometidos según avanza el protagonista.
function pickCategory(game, protagonistId, cards, random) {
    const available = Deck.availableCategories(cards, game.settings);
    if (available.length === 1) return available[0];

    const progress = game.players[protagonistId].position / game.settings.trackLength;
    const { mixedFrom, mixedExtremeChance, extremeFrom } = RULES.escalation;

    if (progress >= extremeFrom) return CATEGORIES.EXTREME;
    if (progress >= mixedFrom && random() < mixedExtremeChance) return CATEGORIES.EXTREME;
    return CATEGORIES.CASUAL;
}

function startNextRound(game, { now = Date.now(), random = Math.random, cards = Deck.loadCards(), category = null, answerMs = null } = {}) {
    if (game.phase === PHASES.FINISHED) fail('finished', 'La partida ha terminado.');
    if (game.phase === PHASES.ANSWERING) fail('round_open', 'La ronda todavía está abierta.');

    game.turnIndex = nextProtagonistIndex(game);
    const protagonistId = game.order[game.turnIndex];
    const explosive = game.players[protagonistId].explosive;
    // MODO EXPLOSIVO: dilema extremo obligatorio (si la sala no tiene
    // extremos, el mazo da un casual y el riesgo doble se mantiene).
    const wanted = explosive
        ? CATEGORIES.EXTREME
        : (category || pickCategory(game, protagonistId, cards, random));
    const card = Deck.drawCard(game.deck, wanted, cards, game.settings, random);
    if (!card) fail('empty_deck', 'No quedan tarjetas.');

    game.round += 1;
    game.phase = PHASES.ANSWERING;
    game.breakThrows = [];
    game.players[protagonistId].stats.timesProtagonist += 1;
    if (explosive) game.players[protagonistId].stats.explosiveTurns += 1;
    game.current = {
        round: game.round,
        protagonistId,
        cardId: card.id,
        category: card.category,
        startedAt: now,
        deadline: now + (answerMs || game.settings.answerSeconds * 1000),
        answerMs: answerMs || game.settings.answerSeconds * 1000,
        choice: null,
        predictions: {},
        closed: false,
        closeReason: null,
        explosive: explosive ? { throwerId: explosive.throwerId } : null,
        jokerUsed: false
    };

    return game.current;
}

// Comodín: el protagonista cambia la tarjeta antes de confirmar. Se roba otra
// de la misma categoría, se descartan las predicciones ya hechas y el
// tiempo vuelve a empezar.
function useJoker(game, playerId, { now = Date.now(), random = Math.random, cards = Deck.loadCards() } = {}) {
    const current = game.current;
    if (game.phase !== PHASES.ANSWERING || !current || current.closed) fail('closed', 'La ronda ya está cerrada.');
    if (playerId !== current.protagonistId) fail('not_protagonist', 'Solo el protagonista puede cambiar la tarjeta.');
    if (current.choice) fail('already_answered', 'Ya has confirmado tu respuesta.');
    if (now >= current.deadline) fail('closed', 'Se ha acabado el tiempo.');

    const player = game.players[playerId];
    if (player.jokers <= 0) fail('no_joker', 'Ya has usado tu comodín.');

    const card = Deck.drawCard(game.deck, current.category, cards, game.settings, random);
    if (!card || card.id === current.cardId) fail('empty_deck', 'No hay otra tarjeta disponible.');

    player.jokers -= 1;
    player.stats.jokersUsed += 1;
    current.cardId = card.id;
    current.category = card.category;
    current.predictions = {};
    current.startedAt = now;
    current.deadline = now + current.answerMs;
    current.jokerUsed = true;
    return current;
}

// Ladrillos que puede lanzar ahora un jugador (y a quién).
function getBrickTargets(game, throwerId) {
    const thrower = game.players[throwerId];
    if (!thrower || thrower.bricks <= 0) return [];
    if (game.phase !== PHASES.REVEAL || game.round + 1 < RULES.brick.firstRound) return [];

    const lastThrowers = new Set(
        game.breakThrows.filter(item => item.targetId === throwerId).map(item => item.throwerId)
    );

    return game.order.filter(id =>
        id !== throwerId &&
        !game.players[id].explosive &&
        !lastThrowers.has(id)
    );
}

// Lanza el ladrillo. Validado por completo en el servidor: si se rechaza, el
// ladrillo no se gasta.
function throwBrick(game, throwerId, targetId, now = Date.now()) {
    const thrower = game.players[throwerId];
    if (!thrower) fail('not_player', 'No juegas en esta partida.');
    if (game.phase === PHASES.FINISHED) fail('finished', 'La partida ha terminado.');
    if (game.phase !== PHASES.REVEAL) fail('not_now', 'El ladrillo se lanza entre rondas.');
    if (game.round + 1 < RULES.brick.firstRound) {
        fail('too_early', `El ladrillo se puede lanzar a partir de la ronda ${RULES.brick.firstRound}.`);
    }
    if (thrower.bricks <= 0) fail('no_brick', 'No te queda ladrillo.');

    const target = game.players[targetId];
    if (!target) fail('invalid_target', 'Ese jugador no está en la partida.');
    if (targetId === throwerId) fail('invalid_target', 'No puedes lanzarte el ladrillo a ti.');
    if (target.explosive) fail('already_explosive', 'Ya está en MODO EXPLOSIVO.');
    if (game.breakThrows.some(item => item.throwerId === targetId && item.targetId === throwerId)) {
        fail('no_return', 'No puedes devolver el ladrillo en la misma ronda.');
    }

    thrower.bricks -= 1;
    thrower.stats.bricksThrown += 1;
    target.stats.bricksReceived += 1;
    target.explosive = { throwerId, round: game.round };
    // Devolver el golpe: quien no tenía ladrillo recupera uno.
    if (target.bricks <= 0) target.bricks = Math.min(RULES.brick.maxHeld, target.bricks + 1);

    const entry = { throwerId, targetId, round: game.round, at: now };
    game.breakThrows.push(entry);
    game.brickLog.push(entry);
    return entry;
}

// Ajustes del MODO EXPLOSIVO sobre la puntuación normal de la ronda.
function applyExplosive(game, current, score, deltas, reasons, events) {
    const explosive = current.explosive;
    if (!explosive) return;

    const brick = RULES.brick;
    const targetId = current.protagonistId;
    const add = (id, amount, reason) => {
        if (!amount || !game.players[id]) return;
        deltas[id] = (deltas[id] || 0) + amount;
        (reasons[id] ||= []).push({ reason, amount });
    };

    if (!score.void && score.hits.length) {
        const base = deltas[targetId] || 0;
        const doubled = Math.min(base * brick.protagonistMultiplier, brick.protagonistMaxGain);
        add(targetId, doubled - base, 'explosive_double');
    } else {
        // Nadie le acierta, o no responde: retrocede.
        add(targetId, -brick.protagonistMissPenalty, 'explosive_miss');
        game.players[targetId].stats.penalties += 1;
    }

    const throwerId = explosive.throwerId;
    if (!score.void && game.players[throwerId] && throwerId !== targetId) {
        if (score.hits.includes(throwerId)) {
            add(throwerId, brick.throwerHitBonus, 'brick_bet_won');
        } else {
            add(throwerId, -brick.throwerMissPenalty, 'brick_bet_lost');
            game.players[throwerId].stats.penalties += 1;
        }
    }

    events.push({
        type: 'explosive_resolved',
        playerId: targetId,
        throwerId,
        read: !score.void && score.hits.length > 0
    });
    game.players[targetId].explosive = null;
}

function getCurrentCard(game, cards = Deck.loadCards()) {
    return game.current ? Deck.getCardById(game.current.cardId, cards) : null;
}

function guesserIdsOf(game) {
    if (!game.current) return [];
    return game.order.filter(id => id !== game.current.protagonistId);
}

// Una única acción de respuesta: el servidor decide si es la elección del
// protagonista o una predicción según quién la envía.
function submitAnswer(game, playerId, option, now = Date.now()) {
    const player = game.players[playerId];
    if (!player) fail('not_player', 'No juegas en esta partida.');

    const current = game.current;
    if (game.phase !== PHASES.ANSWERING || !current || current.closed) {
        fail('closed', 'La ronda ya está cerrada.');
    }
    if (now >= current.deadline) fail('closed', 'Se ha acabado el tiempo.');
    if (!isOption(option)) fail('invalid_option', 'Elige A, B, C o D.');

    if (playerId === current.protagonistId) {
        if (current.choice) fail('already_answered', 'Tu respuesta ya está confirmada.');
        current.choice = option;
        return { role: 'protagonist' };
    }

    if (Object.prototype.hasOwnProperty.call(current.predictions, playerId)) {
        fail('already_answered', 'Tu predicción ya está confirmada.');
    }
    current.predictions[playerId] = option;
    return { role: 'guesser' };
}

// La ronda está completa cuando ha respondido el protagonista y todos los
// adivinadores conectados (a los desconectados no se les espera).
function isRoundComplete(game) {
    const current = game.current;
    if (!current || current.closed || !current.choice) return false;

    return guesserIdsOf(game).every(id =>
        Object.prototype.hasOwnProperty.call(current.predictions, id) ||
        !game.players[id].connected
    );
}

// Cierra la ronda y aplica la puntuación una sola vez. Devuelve el
// resultado, o null si ya estaba cerrada.
function closeRound(game, { now = Date.now(), reason = 'complete' } = {}) {
    const current = game.current;
    if (game.phase !== PHASES.ANSWERING || !current || current.closed) return null;

    current.closed = true;
    current.closeReason = reason;

    const guesserIds = guesserIdsOf(game);
    const score = scoreRound({
        protagonistId: current.protagonistId,
        choice: current.choice,
        predictions: current.predictions,
        category: current.category,
        guesserIds
    });

    const before = {};
    for (const id of game.order) before[id] = game.players[id].position;

    for (const id of guesserIds) {
        const stats = game.players[id].stats;
        if (Object.prototype.hasOwnProperty.call(current.predictions, id)) stats.predictionsMade += 1;
        else stats.unanswered += 1;
    }
    if (!current.choice) game.players[current.protagonistId].stats.unanswered += 1;
    else game.players[current.protagonistId].stats.choicesMade += 1;

    for (const id of score.hits) game.players[id].stats.correctPredictions += 1;
    if (score.soleHit) game.players[score.hits[0]].stats.soleHits += 1;
    if (score.hits.length) game.players[current.protagonistId].stats.timesReadByOthers += 1;

    const deltas = { ...score.deltas };
    const reasons = {};
    for (const [id, list] of Object.entries(score.reasons)) reasons[id] = [...list];
    const events = [];

    applyExplosive(game, current, score, deltas, reasons, events);

    // Fallan en la línea quienes predicen mal o no responden estando
    // conectados (una ronda anulada no cuenta).
    const lineMisses = score.void
        ? []
        : score.misses.filter(id =>
            Object.prototype.hasOwnProperty.call(current.predictions, id) || game.players[id].connected
        );

    events.push(...Board.applyRoundMovement(game, {
        deltas,
        guesserHits: score.void ? [] : score.hits,
        guesserMisses: lineMisses
    }));

    const result = {
        round: current.round,
        protagonistId: current.protagonistId,
        cardId: current.cardId,
        category: current.category,
        closeReason: reason,
        closedAt: now,
        void: score.void,
        choice: score.choice,
        predictions: { ...current.predictions },
        hits: score.hits,
        misses: score.misses,
        soleHit: score.soleHit,
        reasons,
        explosive: current.explosive ? { targetId: current.protagonistId, throwerId: current.explosive.throwerId } : null,
        events,
        moves: game.order.map(id => ({
            playerId: id,
            from: before[id],
            to: game.players[id].position,
            delta: game.players[id].position - before[id]
        }))
    };

    game.lastResult = result;
    game.history.push(result);

    const finishers = game.order.filter(id => game.players[id].position >= game.settings.trackLength);
    const roundLimit = !finishers.length && game.round >= RULES.maxRounds;
    if (finishers.length || roundLimit) {
        game.phase = PHASES.FINISHED;
        game.finishReason = roundLimit ? 'round_limit' : 'finish_line';
        game.winnerIds = pickWinners(game, roundLimit ? game.order : finishers);
        // El MODO EXPLOSIVO termina con la partida.
        for (const id of game.order) game.players[id].explosive = null;
    } else {
        game.phase = PHASES.REVEAL;
    }

    return result;
}

function closeIfExpired(game, now = Date.now()) {
    if (game.phase !== PHASES.ANSWERING || !game.current || game.current.closed) return null;
    if (now < game.current.deadline) return null;
    return closeRound(game, { now, reason: 'timeout' });
}

// Desempate en meta: más lejos, después más aciertos; si siguen igual,
// comparten la victoria.
function compareStanding(game, a, b) {
    const pa = game.players[a];
    const pb = game.players[b];
    return (pb.position - pa.position) ||
        (pb.stats.correctPredictions - pa.stats.correctPredictions);
}

function pickWinners(game, candidates) {
    const sorted = [...candidates].sort((a, b) => compareStanding(game, a, b));
    return sorted.filter(id => compareStanding(game, id, sorted[0]) === 0);
}

function getStandings(game) {
    const sorted = [...game.order].sort((a, b) => compareStanding(game, a, b));
    let place = 0;
    return sorted.map((id, index) => {
        if (index === 0 || compareStanding(game, id, sorted[index - 1]) !== 0) place = index + 1;
        const player = game.players[id];
        return {
            playerId: id,
            name: player.name,
            place,
            position: Math.min(player.position, game.settings.trackLength),
            winner: game.winnerIds.includes(id),
            lineState: player.line.state,
            bricksLeft: player.bricks,
            stats: { ...player.stats }
        };
    });
}

function setConnected(game, playerId, connected) {
    if (game.players[playerId]) game.players[playerId].connected = Boolean(connected);
}

// Estado que ve un jugador. Mientras la ronda está abierta nadie ve la
// elección del protagonista ni las predicciones ajenas: solo quién ha
// respondido ya.
function getView(game, viewerId, { now = Date.now(), cards = Deck.loadCards() } = {}) {
    const current = game.current;
    const answering = game.phase === PHASES.ANSWERING && current && !current.closed;
    const card = getCurrentCard(game, cards);

    const players = game.order.map((id, index) => {
        const player = game.players[id];
        return {
            id,
            name: player.name,
            turnOrder: index,
            position: Math.min(player.position, game.settings.trackLength),
            connected: player.connected,
            lineState: player.line.state,
            lineMisses: player.line.misses,
            explosive: Boolean(player.explosive),
            explosiveBy: player.explosive ? player.explosive.throwerId : null,
            bricks: player.bricks,
            jokers: player.jokers,
            isProtagonist: Boolean(current && current.protagonistId === id),
            hasAnswered: Boolean(answering && (
                id === current.protagonistId
                    ? current.choice
                    : Object.prototype.hasOwnProperty.call(current.predictions, id)
            ))
        };
    });

    let currentView = null;
    if (current && card) {
        const isProtagonist = viewerId === current.protagonistId;
        const myAnswer = isProtagonist
            ? current.choice
            : (current.predictions[viewerId] || null);

        currentView = {
            round: current.round,
            protagonistId: current.protagonistId,
            category: current.category,
            card: {
                id: card.id,
                category: card.category,
                intensity: card.intensity,
                theme: card.theme,
                prompt: card.prompt,
                answers: { ...card.answers }
            },
            deadline: current.deadline,
            remainingMs: answering ? Math.max(0, current.deadline - now) : 0,
            closed: current.closed,
            explosive: current.explosive ? { throwerId: current.explosive.throwerId } : null,
            canUseJoker: Boolean(
                answering && viewerId === current.protagonistId && !current.choice &&
                game.players[viewerId]?.jokers > 0
            ),
            myRole: game.players[viewerId] ? (isProtagonist ? 'protagonist' : 'guesser') : 'spectator',
            myAnswer: game.players[viewerId] ? myAnswer : null
        };
    }

    return {
        phase: game.phase,
        round: game.round,
        settings: { ...game.settings, categories: { ...game.settings.categories } },
        trackLength: game.settings.trackLength,
        redLine: { name: RULES.redLine.name, ...getRedLine(game.settings.trackLength) },
        brick: {
            firstRound: RULES.brick.firstRound,
            targets: game.players[viewerId] ? getBrickTargets(game, viewerId) : [],
            thrownThisBreak: game.breakThrows.map(item => ({ ...item }))
        },
        players,
        current: currentView,
        lastResult: answering ? null : game.lastResult,
        maxRounds: RULES.maxRounds,
        finishReason: game.finishReason,
        winnerIds: [...game.winnerIds],
        standings: game.phase === PHASES.FINISHED ? getStandings(game) : null
    };
}

module.exports = {
    PHASES,
    PerfiliaError,
    normalizeSettings,
    createGame,
    startNextRound,
    getCurrentCard,
    submitAnswer,
    useJoker,
    getBrickTargets,
    throwBrick,
    isRoundComplete,
    closeRound,
    closeIfExpired,
    setConnected,
    getStandings,
    getView
};
