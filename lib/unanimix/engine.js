'use strict';

// UNANIMIX · motor de partida. Sin red ni temporizadores: games/unanimix.js
// le pasa la hora y decide cuándo cerrar. La tarjeta, las respuestas, las
// coincidencias, la puntuación y la clasificación se deciden aquí, en el
// servidor.

const Deck = require('./deck');
const Normalize = require('./normalize');
const { scoreRound } = require('./scoring');
const { RULES } = require('./rules');

const PHASES = Object.freeze({
    READY: 'READY',
    ANSWERING: 'ANSWERING',
    REVEAL: 'REVEAL',
    FINISHED: 'FINISHED'
});

class UnanimixError extends Error {
    constructor(code, message, details = null) {
        super(message);
        this.code = code;
        if (details) this.details = details;
    }
}

function fail(code, message, details) {
    throw new UnanimixError(code, message, details);
}

function normalizeSettings(settings = {}) {
    const rounds = RULES.roundOptions.includes(Number(settings.rounds)) ? Number(settings.rounds) : RULES.defaultRounds;
    const answerSeconds = RULES.answerSecondsOptions.includes(Number(settings.answerSeconds))
        ? Number(settings.answerSeconds)
        : RULES.defaultAnswerSeconds;
    return { rounds, answerSeconds };
}

function emptyStats() {
    return {
        roundsPlayed: 0,
        roundsSubmitted: 0,
        wordsCounted: 0,
        matchedWords: 0,
        soloWords: 0,
        bestGroup: 0,
        bestWord: null,
        unanimix: 0
    };
}

function createGame({ players, settings, deck = null, random = Math.random, cards = Deck.loadCards() } = {}) {
    if (!Array.isArray(players)) fail('invalid_players', 'Faltan los jugadores.');
    const ids = players.map(player => player?.id);
    if (ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) {
        fail('invalid_players', 'Jugadores no válidos.');
    }
    if (players.length < RULES.players.min) fail('too_few_players', `Hacen falta al menos ${RULES.players.min} jugadores.`);
    if (players.length > RULES.players.max) fail('too_many_players', `Como máximo pueden jugar ${RULES.players.max} jugadores.`);

    const game = {
        settings: normalizeSettings(settings),
        phase: PHASES.READY,
        round: 0,
        order: [...ids],
        players: {},
        deck: deck || Deck.createDeckState(cards, random),
        usedCardIds: [],
        current: null,
        history: [],
        finishReason: null,
        winnerIds: []
    };

    for (const player of players) {
        game.players[player.id] = {
            id: player.id,
            name: String(player.name || '').slice(0, 32),
            connected: player.connected !== false,
            left: false,
            total: 0,
            place: 1,
            previousPlace: null,
            stats: emptyStats()
        };
    }
    return game;
}

function isParticipant(game, playerId) {
    return typeof playerId === 'string' && Object.hasOwn(game.players, playerId);
}

function activeIds(game) {
    return game.order.filter(id => !game.players[id].left);
}

// --- Rondas ------------------------------------------------------------------------------

function startNextRound(game, { now = Date.now(), random = Math.random, cards = Deck.loadCards(), answerMs = null } = {}) {
    if (game.phase === PHASES.FINISHED) fail('finished', 'La partida ha terminado.');
    if (game.phase === PHASES.ANSWERING) fail('round_open', 'La ronda todavía está abierta.');
    if (game.round >= game.settings.rounds) fail('no_rounds_left', 'Ya se han jugado todas las rondas.');

    const card = Deck.drawCard(game.deck, cards, random);
    if (!card) fail('empty_deck', 'No quedan tarjetas.');

    const ms = answerMs || game.settings.answerSeconds * 1000;
    game.round += 1;
    game.phase = PHASES.ANSWERING;
    game.usedCardIds.push(card.id);
    game.current = {
        round: game.round,
        cardId: card.id,
        startedAt: now,
        answerMs: ms,
        deadline: now + ms,
        drafts: {},
        submissions: {},
        closed: false
    };
    return game.current;
}

function requireOpenRound(game, playerId, now) {
    if (!isParticipant(game, playerId)) fail('not_player', 'No juegas en esta partida.');
    if (game.players[playerId].left) fail('not_player', 'Has abandonado la partida.');
    const current = game.current;
    if (game.phase !== PHASES.ANSWERING || !current || current.closed) fail('round_closed', 'La ronda está cerrada.');
    if (now > current.deadline) fail('round_closed', 'Se ha acabado el tiempo.');
    return current;
}

// Borrador privado: se puede cambiar cuantas veces se quiera hasta enviar.
// Sirve para recuperar lo escrito al reconectar y, si se acaba el tiempo,
// para contar las palabras válidas de quien no llegó a enviar.
function saveDraft(game, playerId, list, now = Date.now()) {
    const current = requireOpenRound(game, playerId, now);
    if (current.submissions[playerId]) fail('already_submitted', 'Ya has enviado tus palabras.');
    const draft = Normalize.sanitizeDraft(list);
    if (!draft) fail('malformed', 'Borrador no válido.');
    current.drafts[playerId] = draft;
    return draft;
}

// Envío definitivo: exactamente ocho palabras válidas y distintas. Una vez
// enviado no se puede cambiar ni volver a enviar.
function submitWords(game, playerId, list, now = Date.now()) {
    const current = requireOpenRound(game, playerId, now);
    if (current.submissions[playerId]) fail('already_submitted', 'Ya has enviado tus palabras.');
    const result = Normalize.validateSubmission(list);
    if (!result.ok) fail('invalid_words', 'Revisa las palabras marcadas.', { errors: result.errors });
    current.submissions[playerId] = { words: result.words, at: now };
    current.drafts[playerId] = result.words.map(word => word.display);
    return current.submissions[playerId];
}

// La ronda se cierra sola cuando todos los que siguen en la partida (estén
// conectados o no) han enviado. Un jugador desconectado conserva su tiempo:
// la ronda le espera hasta el final del plazo.
function isRoundComplete(game) {
    if (game.phase !== PHASES.ANSWERING || !game.current) return false;
    const ids = activeIds(game);
    return ids.length > 0 && ids.every(id => game.current.submissions[id]);
}

function computePlaces(game) {
    const list = game.order.map(id => game.players[id]);
    const sorted = [...list].sort(compareStanding);
    let place = 0;
    sorted.forEach((player, index) => {
        if (index === 0 || compareStanding(sorted[index - 1], player) !== 0) place = index + 1;
        // En la primera ronda no hay puesto anterior con el que comparar.
        player.previousPlace = game.round > 1 ? player.place : null;
        player.place = place;
    });
    return sorted;
}

// Clasificación: puntos; a igualdad, más palabras coincidentes; después el
// grupo más grande en el que se ha estado. Si todo empata, comparten puesto.
function compareStanding(a, b) {
    return b.total - a.total ||
        b.stats.matchedWords - a.stats.matchedWords ||
        b.stats.bestGroup - a.stats.bestGroup;
}

function closeRound(game, { now = Date.now(), reason = 'timeout' } = {}) {
    const current = game.current;
    if (game.phase !== PHASES.ANSWERING || !current || current.closed) return null;
    current.closed = true;
    current.closedAt = now;

    const entries = [];
    const sources = {};
    for (const id of game.order) {
        const player = game.players[id];
        const submission = current.submissions[id];
        let words = [];
        let source = 'none';
        if (submission) {
            words = submission.words;
            source = 'submitted';
        } else if (!player.left && RULES.countDraftsOnTimeout) {
            words = Normalize.validWordsFromDraft(current.drafts[id]);
            source = words.length ? 'draft' : 'none';
        }
        if (player.left && !submission) continue;
        sources[id] = source;
        entries.push({ playerId: id, words });
    }

    const contributors = entries.filter(entry => entry.words.length).length;
    const scored = scoreRound(entries, { totalPlayers: contributors });

    const players = {};
    for (const entry of entries) {
        const id = entry.playerId;
        const player = game.players[id];
        const result = scored.players[id];
        player.total += result.total;
        player.stats.roundsPlayed += 1;
        if (sources[id] === 'submitted') player.stats.roundsSubmitted += 1;
        player.stats.wordsCounted += result.words.length;
        player.stats.matchedWords += result.matched;
        player.stats.soloWords += result.words.length - result.matched;
        for (const word of result.words) {
            if (word.count > player.stats.bestGroup) {
                player.stats.bestGroup = word.count;
                player.stats.bestWord = word.count > 1 ? { display: word.display, count: word.count, round: game.round } : player.stats.bestWord;
            }
        }
        player.stats.unanimix += scored.groups.filter(group => group.unanimous && group.playerIds.includes(id)).length;
        players[id] = { words: result.words, total: result.total, matched: result.matched, source: sources[id] };
    }

    computePlaces(game);
    const standings = getStandings(game);
    const entry = {
        round: game.round,
        cardId: current.cardId,
        card: Deck.publicCard(Deck.findCard(current.cardId)),
        reason,
        closedAt: now,
        contributors,
        groups: scored.groups.map(group => ({
            display: group.display,
            count: group.count,
            points: group.points,
            playerIds: [...group.playerIds],
            unanimous: group.unanimous
        })),
        players,
        standings: standings.map(item => ({ id: item.id, total: item.total, place: item.place, delta: item.delta }))
    };
    game.history.push(entry);
    game.phase = PHASES.REVEAL;
    return entry;
}

function isLastRound(game) {
    return game.round >= game.settings.rounds;
}

function finishGame(game, reason = 'rounds') {
    if (game.phase === PHASES.FINISHED) return false;
    if (game.phase === PHASES.ANSWERING) fail('round_open', 'Cierra la ronda antes de terminar.');
    game.phase = PHASES.FINISHED;
    game.finishReason = reason;
    game.current = null;
    const standings = getStandings(game);
    game.winnerIds = standings.length && standings[0].total > 0
        ? standings.filter(item => item.place === 1).map(item => item.id)
        : [];
    return true;
}

function getStandings(game) {
    return [...game.order.map(id => game.players[id])]
        .sort((a, b) => a.place - b.place || compareStanding(a, b) || game.order.indexOf(a.id) - game.order.indexOf(b.id))
        .map(player => ({
            id: player.id,
            name: player.name,
            total: player.total,
            place: player.place,
            delta: player.previousPlace === null ? null : player.previousPlace - player.place,
            left: player.left,
            stats: { ...player.stats }
        }));
}

// Estadísticas de toda la partida (pantalla final).
function getSummary(game) {
    let biggest = null;
    let matches = 0;
    let unanimix = 0;
    const pairs = new Map();
    const words = [];
    for (const round of game.history) {
        for (const group of round.groups) {
            if (group.count < 2) continue;
            matches += 1;
            if (group.unanimous) unanimix += 1;
            words.push({ display: group.display, count: group.count, round: round.round, theme: round.card?.theme || '' });
            if (!biggest || group.count > biggest.count) {
                biggest = { display: group.display, count: group.count, round: round.round, theme: round.card?.theme || '' };
            }
            const ids = [...group.playerIds].sort();
            for (let i = 0; i < ids.length; i += 1) {
                for (let j = i + 1; j < ids.length; j += 1) {
                    const key = `${ids[i]}|${ids[j]}`;
                    pairs.set(key, (pairs.get(key) || 0) + 1);
                }
            }
        }
    }
    let bestPair = null;
    for (const [key, shared] of pairs) {
        const [a, b] = key.split('|');
        if (!bestPair || shared > bestPair.shared) bestPair = { ids: [a, b], shared };
    }
    words.sort((a, b) => b.count - a.count || a.round - b.round);
    return { rounds: game.history.length, matches, unanimix, biggest, bestPair, topWords: words.slice(0, 5) };
}

// --- Presencia ---------------------------------------------------------------------------

function setConnected(game, playerId, connected) {
    if (isParticipant(game, playerId)) game.players[playerId].connected = Boolean(connected);
}

function markLeft(game, playerId) {
    if (!isParticipant(game, playerId)) return;
    game.players[playerId].left = true;
    game.players[playerId].connected = false;
}

// --- Vista por jugador -------------------------------------------------------------------

// Lo que puede ver `viewerId` (null = alguien de fuera de la partida).
// Mientras la ronda está abierta solo se ve quién ha enviado, nunca qué:
// las palabras ajenas solo aparecen en el historial, tras el cierre.
function getView(game, viewerId, { now = Date.now() } = {}) {
    const viewerIn = isParticipant(game, viewerId);
    const current = game.current;
    const answering = game.phase === PHASES.ANSWERING && current && !current.closed;
    const standings = getStandings(game);
    const placeOf = new Map(standings.map(item => [item.id, item]));

    const view = {
        phase: game.phase,
        round: game.round,
        totalRounds: game.settings.rounds,
        settings: { ...game.settings },
        wordsPerRound: RULES.wordsPerRound,
        maxWordLength: RULES.maxWordLength,
        isLastRound: isLastRound(game),
        players: game.order.map(id => {
            const player = game.players[id];
            const standing = placeOf.get(id);
            return {
                id,
                name: player.name,
                connected: player.connected,
                left: player.left,
                total: player.total,
                place: standing.place,
                delta: standing.delta,
                submitted: Boolean(answering && current.submissions[id])
            };
        }),
        current: null,
        history: game.history,
        standings,
        finishReason: game.finishReason,
        winnerIds: [...game.winnerIds],
        summary: game.phase === PHASES.FINISHED ? getSummary(game) : null
    };

    if (current && answering) {
        const mine = viewerIn ? current.submissions[viewerId] : null;
        view.current = {
            round: current.round,
            card: Deck.publicCard(Deck.findCard(current.cardId)),
            startedAt: current.startedAt,
            deadline: current.deadline,
            answerMs: current.answerMs,
            remainingMs: Math.max(0, current.deadline - now),
            submittedCount: activeIds(game).filter(id => current.submissions[id]).length,
            activeCount: activeIds(game).length,
            my: viewerIn ? {
                submitted: Boolean(mine),
                words: mine ? mine.words.map(word => word.display) : null,
                draft: current.drafts[viewerId] ? [...current.drafts[viewerId]] : null
            } : null
        };
    }
    return view;
}

module.exports = {
    PHASES,
    UnanimixError,
    normalizeSettings,
    createGame,
    startNextRound,
    saveDraft,
    submitWords,
    isRoundComplete,
    closeRound,
    isLastRound,
    finishGame,
    getStandings,
    getSummary,
    setConnected,
    markLeft,
    getView,
    isParticipant
};
