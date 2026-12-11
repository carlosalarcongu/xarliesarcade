'use strict';

// SUBASTAX · motor de subastas (puro: sin sockets ni base de datos).
//
// Subasta abierta: todos ven en tiempo real la puja ganadora y quién la
// lleva. Cada carta pasa por:
//   BIDDING   → la carta está en la mesa.
//               · MULTIJUGADOR: cada jugador sube la puja actual en 1, 2, 3
//                 o 4 monedas (sin pasarse de su saldo ni superarse a sí
//                 mismo). El anfitrión la cierra cuando nadie sube más.
//               · UNICELULAR: se puja hablando; el anfitrión asigna la carta
//                 a un jugador por el precio acordado (o sin adjudicar).
//   RESOLVED  → adjudicada (o sin comprador). Solo aquí se cobran monedas.
//   FINISHED  → se han subastado todos los artículos.
//
// El ganador paga exactamente la puja ganadora. Nadie más paga nada.
// No hay ganador absoluto de la partida: solo colecciones y estadísticas.

const { RULES, MODES } = require('./rules');

const PHASES = Object.freeze({
    BIDDING: 'BIDDING',
    RESOLVED: 'RESOLVED',
    FINISHED: 'FINISHED'
});

// Subidas permitidas sobre la puja actual.
const RAISE_STEPS = Object.freeze([1, 2, 3, 4]);

class SubastaxError extends Error {
    constructor(code, message) {
        super(message);
        this.name = 'SubastaxError';
        this.code = code;
    }
}

const fail = (code, message) => {
    throw new SubastaxError(code, message);
};

function shuffle(list, random = Math.random) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function createGame({ players, mode = MODES.MULTI, theme, auctions = RULES.defaultAuctions, random = Math.random, id = null }) {
    if (!Array.isArray(players) || players.length < RULES.minPlayers) {
        fail('too_few_players', `Hacen falta al menos ${RULES.minPlayers} jugadores.`);
    }
    if (players.length > RULES.maxPlayers) fail('too_many_players', `Como máximo ${RULES.maxPlayers} jugadores.`);
    const ids = new Set(players.map(player => player.id));
    if (ids.size !== players.length) fail('duplicate_player', 'Hay participantes repetidos.');
    if (!theme || !Array.isArray(theme.cards)) fail('invalid_theme', 'Temática no válida.');
    if (!Number.isInteger(auctions) || auctions < RULES.minAuctions || auctions > RULES.maxAuctions) {
        fail('invalid_auctions', `Entre ${RULES.minAuctions} y ${RULES.maxAuctions} subastas.`);
    }

    // Solo cartas de la temática elegida, sin repetidos.
    const seen = new Set();
    const cards = theme.cards.filter(card => {
        if (card.categoryId !== theme.id || seen.has(card.id)) return false;
        seen.add(card.id);
        return true;
    });
    if (cards.length !== theme.cards.length) fail('invalid_deck', 'El mazo contiene cartas ajenas a la temática.');
    if (cards.length < RULES.minDeckSize) fail('deck_too_small', `El mazo necesita al menos ${RULES.minDeckSize} artículos.`);
    if (cards.length < auctions) fail('deck_too_small', 'No hay artículos suficientes para tantas subastas.');

    const game = {
        id,
        mode,
        theme: Object.freeze({ id: theme.id, label: theme.label, icon: theme.icon, color: theme.color, custom: Boolean(theme.custom) }),
        totalAuctions: auctions,
        // El orden se decide al empezar y no cambia (ni con reconexiones).
        drawPile: Object.freeze(shuffle(cards, random).slice(0, auctions).map(card => Object.freeze({ ...card }))),
        players: players.map(player => ({
            id: player.id,
            name: player.name,
            coins: RULES.startingCoins,
            spent: 0,
            collection: [],
            wins: 0,
            highestBid: 0,
            passes: 0,
            biggestBid: null,
            connected: true,
            left: false
        })),
        phase: PHASES.BIDDING,
        auction: null,
        history: []
    };
    openAuction(game, 0);
    return game;
}

function openAuction(game, index) {
    game.auction = {
        index,
        number: index + 1,
        card: game.drawPile[index],
        highBid: 0,
        leaderId: null,
        // Todas las subidas, en orden: [{ playerId, amount }].
        log: [],
        outcome: null
    };
    game.phase = PHASES.BIDDING;
}

function findPlayer(game, playerId) {
    return game.players.find(player => player.id === playerId && !player.left) || null;
}

function requireBidding(game) {
    if (game.phase !== PHASES.BIDDING) fail('not_bidding', 'Ahora no se puede pujar.');
}

// MULTIJUGADOR: subir la puja actual. `expected` (opcional) es la puja que
// veía el jugador: si ya ha cambiado, se rechaza para no subir de más sin
// querer cuando dos pulsan a la vez.
function raise(game, playerId, step, { expected } = {}) {
    requireBidding(game);
    if (game.mode !== MODES.MULTI) fail('not_multi', 'En UNICELULAR las cartas las asigna el anfitrión.');
    const player = findPlayer(game, playerId);
    if (!player) fail('not_player', 'No participas en esta partida.');
    if (!RAISE_STEPS.includes(step)) fail('invalid_step', 'Solo se puede subir 1, 2, 3 o 4 monedas.');
    const auction = game.auction;
    if (expected !== undefined && expected !== auction.highBid) {
        fail('stale_bid', `La puja ya va por ${auction.highBid}. Vuelve a intentarlo.`);
    }
    if (auction.leaderId === playerId) fail('already_leading', 'Ya vas ganando esta puja.');
    const amount = auction.highBid + step;
    if (amount > player.coins) fail('over_budget', `No tienes monedas para pujar ${amount} (te quedan ${player.coins}).`);
    auction.highBid = amount;
    auction.leaderId = playerId;
    auction.log.push({ playerId, amount });
    return amount;
}

// Aplica la adjudicación (común a cerrar y asignar).
function settle(game, winnerId, price) {
    const auction = game.auction;
    const bidders = new Set(auction.log.map(item => item.playerId));
    if (winnerId) bidders.add(winnerId);

    for (const player of game.players) {
        if (player.left) continue;
        const mine = auction.log.filter(item => item.playerId === player.id).map(item => item.amount);
        if (player.id === winnerId) mine.push(price);
        if (!mine.length) {
            player.passes += 1;
            continue;
        }
        const top = Math.max(...mine);
        if (top > player.highestBid) player.highestBid = top;
        if (!player.biggestBid || top > player.biggestBid.amount) {
            player.biggestBid = { amount: top, cardId: auction.card.id, cardName: auction.card.name, won: false };
        }
    }

    if (winnerId) {
        const winner = findPlayer(game, winnerId);
        if (!winner || price < 1 || price > winner.coins) fail('invalid_winner', 'La adjudicación no es válida.');
        winner.coins -= price;
        winner.spent += price;
        winner.wins += 1;
        winner.collection.push({ ...auction.card, price, auction: auction.number });
        if (winner.biggestBid?.cardId === auction.card.id) winner.biggestBid.won = true;
    }

    auction.outcome = winnerId
        ? { type: 'win', winnerId, price }
        : { type: 'none', reason: auction.log.length ? 'leader_left' : 'no_bids' };
    game.history.push({
        number: auction.number,
        card: auction.card,
        log: [...auction.log],
        winnerId: winnerId || null,
        price: winnerId ? price : 0,
        unsold: !winnerId
    });
    game.phase = PHASES.RESOLVED;
    return auction.outcome;
}

// MULTIJUGADOR: el anfitrión cierra la puja. Gana quien la lleva, por su
// puja. Sin pujas, la carta queda sin adjudicar.
function close(game) {
    requireBidding(game);
    if (game.mode !== MODES.MULTI) fail('not_multi', 'En UNICELULAR la carta se asigna directamente.');
    const auction = game.auction;
    const leader = auction.leaderId ? findPlayer(game, auction.leaderId) : null;
    return leader ? settle(game, leader.id, auction.highBid) : settle(game, null, 0);
}

// UNICELULAR: se puja hablando y el anfitrión asigna la carta a un jugador
// por el precio acordado (1..saldo), o la deja sin adjudicar (null).
function assign(game, playerId, price) {
    requireBidding(game);
    if (game.mode !== MODES.UNICELULAR) fail('not_uni', 'En multijugador la carta se gana pujando.');
    if (playerId === null || playerId === undefined || playerId === '') return settle(game, null, 0);
    const player = findPlayer(game, playerId);
    if (!player) fail('invalid_player', 'Jugador no válido.');
    if (!Number.isInteger(price) || price < 1) fail('invalid_price', 'El precio debe ser de al menos 1 moneda.');
    if (price > player.coins) fail('over_budget', `${player.name} solo tiene ${player.coins} monedas.`);
    return settle(game, player.id, price);
}

function next(game) {
    if (game.phase !== PHASES.RESOLVED) fail('not_resolved', 'Primero hay que adjudicar la carta.');
    const index = game.auction.index + 1;
    if (index >= game.totalAuctions) {
        game.phase = PHASES.FINISHED;
        return { finished: true };
    }
    openAuction(game, index);
    return { finished: false };
}

function isComplete(game) {
    return game.phase === PHASES.FINISHED && game.history.length === game.totalAuctions;
}

function setConnected(game, playerId, connected) {
    const player = game.players.find(item => item.id === playerId);
    if (player) player.connected = Boolean(connected);
}

// Un jugador abandona. Si llevaba la puja, la puja vuelve a la mejor oferta
// de quien siga en la partida (nadie paga por quien se ha ido).
function removePlayer(game, playerId) {
    const player = game.players.find(item => item.id === playerId);
    if (!player || player.left) return;
    player.left = true;
    player.connected = false;
    const auction = game.auction;
    if (!auction || game.phase !== PHASES.BIDDING || auction.leaderId !== playerId) return;
    auction.log = auction.log.filter(item => item.playerId !== playerId);
    const best = auction.log.reduce((top, item) => (!top || item.amount > top.amount ? item : top), null);
    auction.highBid = best ? best.amount : 0;
    auction.leaderId = best ? best.playerId : null;
}

function activeCount(game) {
    return game.players.filter(player => !player.left).length;
}

// Cierre anticipado (se quedan menos de dos jugadores): sin recompensa.
function abort(game) {
    game.phase = PHASES.FINISHED;
}

// --- Vistas ---------------------------------------------------------------------------

function publicCard(card) {
    return card ? { id: card.id, name: card.name, icon: card.icon, text: card.text || '' } : null;
}

function playerView(player) {
    return {
        id: player.id,
        name: player.name,
        coins: player.coins,
        spent: player.spent,
        wins: player.wins,
        connected: player.connected,
        left: player.left,
        collection: player.collection.map(item => ({ ...publicCard(item), price: item.price, auction: item.auction }))
    };
}

function summary(game) {
    const players = game.players.map(player => ({
        id: player.id,
        name: player.name,
        coins: player.coins,
        spent: player.spent,
        items: player.collection.length,
        highestBid: player.highestBid,
        passes: player.passes,
        favourite: player.biggestBid ? { ...player.biggestBid } : null
    }));
    const pick = key => {
        if (!players.length) return null;
        const target = Math.max(...players.map(item => item[key]));
        if (target <= 0) return null;
        return { value: target, players: players.filter(item => item[key] === target).map(item => item.name) };
    };
    const sold = game.history.filter(item => !item.unsold);
    const biggest = sold.reduce((best, item) => (!best || item.price > best.price ? item : best), null);
    const hottest = game.history.reduce((best, item) => (!best || item.log.length > best.log.length ? item : best), null);
    return {
        players,
        curiosities: {
            mostItems: pick('items'),
            highestBid: pick('highestBid'),
            mostCoinsKept: pick('coins'),
            mostPasses: pick('passes'),
            biggestPurchase: biggest ? {
                value: biggest.price,
                card: biggest.card.name,
                player: game.players.find(item => item.id === biggest.winnerId)?.name || ''
            } : null,
            // La carta más disputada (más subidas).
            hottest: hottest && hottest.log.length > 1 ? { card: hottest.card.name, raises: hottest.log.length } : null,
            unsold: game.history.filter(item => item.unsold).length
        }
    };
}

// La subasta es abierta: la vista es igual para todos (viewerId solo marca
// qué puede hacer cada uno).
function getView(game, viewerId = null) {
    const auction = game.auction;
    const nameOf = id => game.players.find(item => item.id === id)?.name || '';
    const me = viewerId ? findPlayer(game, viewerId) : null;

    let canRaise = null;
    if (me && game.mode === MODES.MULTI && game.phase === PHASES.BIDDING) {
        canRaise = RAISE_STEPS.map(step => ({
            step,
            amount: auction.highBid + step,
            ok: auction.leaderId !== me.id && auction.highBid + step <= me.coins
        }));
    }

    return {
        mode: game.mode,
        theme: game.theme,
        phase: game.phase,
        totalAuctions: game.totalAuctions,
        // Cartas que quedan en el mazo (sin contar la que está en la mesa).
        remaining: auction ? game.totalAuctions - auction.number : 0,
        startingCoins: RULES.startingCoins,
        raiseSteps: RAISE_STEPS,
        players: game.players.map(playerView),
        auction: auction ? {
            number: auction.number,
            card: publicCard(auction.card),
            highBid: auction.highBid,
            leaderId: auction.leaderId,
            leaderName: auction.leaderId ? nameOf(auction.leaderId) : null,
            raises: auction.log.length,
            log: auction.log.slice(-8).map(item => ({ id: item.playerId, name: nameOf(item.playerId), amount: item.amount })),
            outcome: auction.outcome ? {
                ...auction.outcome,
                winnerName: auction.outcome.winnerId ? nameOf(auction.outcome.winnerId) : null
            } : null,
            canRaise
        } : null,
        history: game.history.map(item => ({
            number: item.number,
            card: publicCard(item.card),
            winnerId: item.winnerId,
            winnerName: item.winnerId ? nameOf(item.winnerId) : null,
            price: item.price,
            unsold: item.unsold,
            raises: item.log.length
        })),
        summary: game.phase === PHASES.FINISHED ? summary(game) : null
    };
}

module.exports = {
    PHASES,
    RAISE_STEPS,
    SubastaxError,
    shuffle,
    createGame,
    raise,
    close,
    assign,
    next,
    isComplete,
    setConnected,
    removePlayer,
    activeCount,
    abort,
    getView,
    summary
};
