'use strict';

// SUBASTAX · motor de subastas (puro: sin sockets ni base de datos).
//
// Fases de cada artículo:
//   BIDDING   → todos pujan en secreto (0 = pasar). Puja confirmada = bloqueada.
//   REVEAL    → el anfitrión revela: se ven todas las pujas a la vez y el
//               resultado propuesto (gana / empate / sin comprador).
//   TIEBREAK  → solo los empatados: nueva puja secreta, mayor que la anterior
//               y dentro de su saldo (0 = retirarse). Un único desempate: si
//               vuelve a haber empate o nadie supera, no se adjudica.
//   RESOLVED  → el anfitrión ha confirmado la adjudicación: se descuentan las
//               monedas y la carta pasa a la colección del ganador.
//   FINISHED  → se han subastado todos los artículos.
//
// El ganador paga exactamente su puja. Las pujas perdedoras no cuestan nada.
// No hay ganador absoluto de la partida: solo colecciones y estadísticas.

const { RULES, MODES } = require('./rules');

const PHASES = Object.freeze({
    BIDDING: 'BIDDING',
    REVEAL: 'REVEAL',
    TIEBREAK: 'TIEBREAK',
    RESOLVED: 'RESOLVED',
    FINISHED: 'FINISHED'
});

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
        bids: {},
        tiebreak: null,
        outcome: null
    };
    game.phase = PHASES.BIDDING;
}

function findPlayer(game, playerId) {
    return game.players.find(player => player.id === playerId && !player.left) || null;
}

// Quién debe pujar ahora.
function biddersNow(game) {
    if (game.phase === PHASES.BIDDING) return game.players.filter(player => !player.left).map(player => player.id);
    if (game.phase === PHASES.TIEBREAK) {
        return game.auction.tiebreak.ids.filter(id => findPlayer(game, id));
    }
    return [];
}

function currentBids(game) {
    return game.phase === PHASES.TIEBREAK ? game.auction.tiebreak.bids : game.auction.bids;
}

function pendingBidders(game, { connectedOnly = false } = {}) {
    const bids = currentBids(game);
    return biddersNow(game).filter(id => {
        if (Object.hasOwn(bids, id)) return false;
        if (!connectedOnly) return true;
        return findPlayer(game, id)?.connected;
    });
}

function submitBid(game, playerId, amount) {
    if (game.phase !== PHASES.BIDDING && game.phase !== PHASES.TIEBREAK) fail('not_bidding', 'Ahora no se puede pujar.');
    const player = findPlayer(game, playerId);
    if (!player) fail('not_player', 'No participas en esta partida.');
    if (!biddersNow(game).includes(playerId)) fail('not_in_tiebreak', 'Este desempate es solo entre los empatados.');
    const bids = currentBids(game);
    if (Object.hasOwn(bids, playerId)) fail('already_bid', 'Tu puja ya está confirmada y no se puede cambiar.');
    if (!Number.isInteger(amount) || amount < 0) fail('invalid_bid', 'La puja debe ser un número entero de monedas.');
    if (amount > player.coins) fail('over_budget', `No puedes pujar más de ${player.coins} monedas.`);
    if (game.phase === PHASES.TIEBREAK && amount !== 0) {
        const previous = game.auction.tiebreak.previous;
        if (amount <= previous) fail('tiebreak_low', `En el desempate hay que superar ${previous} monedas (o retirarse con 0).`);
    }
    bids[playerId] = amount;
    return amount;
}

function topOf(bids) {
    const entries = Object.entries(bids);
    const max = entries.reduce((best, [, value]) => Math.max(best, value), 0);
    const top = max > 0 ? entries.filter(([, value]) => value === max).map(([id]) => id) : [];
    return { max, top };
}

// El anfitrión revela. Exige las pujas de todos los conectados; quien siga
// desconectado cuenta como pase (0) o, en el desempate, como retirada.
function reveal(game) {
    if (game.phase !== PHASES.BIDDING && game.phase !== PHASES.TIEBREAK) fail('not_bidding', 'No hay pujas que revelar.');
    if (pendingBidders(game, { connectedOnly: true }).length) {
        fail('missing_bids', 'Aún faltan pujas por confirmar.');
    }
    const bids = currentBids(game);
    for (const id of pendingBidders(game)) bids[id] = 0;

    const auction = game.auction;
    const { max, top } = topOf(bids);

    if (game.phase === PHASES.TIEBREAK) {
        auction.outcome = top.length === 1
            ? { type: 'win', winnerId: top[0], price: max, viaTiebreak: true }
            : { type: 'none', reason: top.length ? 'tie_again' : 'no_higher_bid' };
    } else if (max === 0) {
        auction.outcome = { type: 'none', reason: 'all_passed' };
    } else if (top.length === 1) {
        auction.outcome = { type: 'win', winnerId: top[0], price: max, viaTiebreak: false };
    } else {
        // Solo podrán desempatar quienes tengan saldo para superar la puja.
        const able = top.filter(id => findPlayer(game, id)?.coins > max);
        auction.outcome = able.length
            ? { type: 'tie', tied: top, able, price: max }
            : { type: 'none', reason: 'no_higher_bid', tied: top, price: max };
    }
    game.phase = PHASES.REVEAL;
    return auction.outcome;
}

function openTiebreak(game) {
    if (game.phase !== PHASES.REVEAL || game.auction.outcome?.type !== 'tie') fail('no_tie', 'No hay ningún empate que resolver.');
    if (game.auction.tiebreak) fail('tiebreak_done', 'El desempate ya se ha jugado.');
    const outcome = game.auction.outcome;
    const bids = {};
    // Los que no pueden superar la puja quedan retirados de antemano.
    for (const id of outcome.tied) if (!outcome.able.includes(id)) bids[id] = 0;
    game.auction.tiebreak = { ids: [...outcome.tied], previous: outcome.price, bids };
    game.auction.outcome = null;
    game.phase = PHASES.TIEBREAK;
}

// Confirmar la adjudicación: el único punto en el que se descuentan monedas.
function confirm(game) {
    if (game.phase !== PHASES.REVEAL) fail('not_revealed', 'Primero hay que revelar las pujas.');
    const auction = game.auction;
    const outcome = auction.outcome;
    if (outcome.type === 'tie') fail('tie_pending', 'Hay un empate: abre el desempate.');

    const allBids = { ...auction.bids };
    for (const [id, value] of Object.entries(auction.tiebreak?.bids || {})) {
        allBids[id] = Math.max(allBids[id] || 0, value);
    }
    for (const player of game.players) {
        const value = allBids[player.id];
        if (value === undefined) continue;
        if (auction.bids[player.id] === 0) player.passes += 1;
        if (value > player.highestBid) player.highestBid = value;
        if (value > 0 && (!player.biggestBid || value > player.biggestBid.amount)) {
            player.biggestBid = { amount: value, cardId: auction.card.id, cardName: auction.card.name, won: false };
        }
    }

    let winnerId = null;
    let price = 0;
    if (outcome.type === 'win') {
        const winner = findPlayer(game, outcome.winnerId) || game.players.find(item => item.id === outcome.winnerId);
        if (!winner || winner.coins < outcome.price) fail('invalid_winner', 'La adjudicación no es válida.');
        winner.coins -= outcome.price;
        winner.spent += outcome.price;
        winner.wins += 1;
        winner.collection.push({ ...auction.card, price: outcome.price, auction: auction.number });
        if (winner.biggestBid?.cardId === auction.card.id) winner.biggestBid.won = true;
        winnerId = winner.id;
        price = outcome.price;
    }

    game.history.push({
        number: auction.number,
        card: auction.card,
        bids: { ...auction.bids },
        tiebreakBids: auction.tiebreak ? { ...auction.tiebreak.bids } : null,
        winnerId,
        price,
        unsold: !winnerId,
        reason: outcome.reason || null
    });
    game.phase = PHASES.RESOLVED;
    return { winnerId, price };
}

function next(game) {
    if (game.phase !== PHASES.RESOLVED) fail('not_resolved', 'Primero hay que confirmar la adjudicación.');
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

// Un jugador abandona: conserva su colección en el resumen, deja de pujar.
// Si era el único que faltaba, la subasta puede revelarse.
function removePlayer(game, playerId) {
    const player = game.players.find(item => item.id === playerId);
    if (!player || player.left) return;
    player.left = true;
    player.connected = false;
    const auction = game.auction;
    if (!auction) return;
    if (game.phase === PHASES.BIDDING && !Object.hasOwn(auction.bids, playerId)) auction.bids[playerId] = 0;
    const tiebreak = auction.tiebreak;
    if (tiebreak && tiebreak.ids.includes(playerId) && !Object.hasOwn(tiebreak.bids, playerId)) tiebreak.bids[playerId] = 0;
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
    const pick = (key, { min = false } = {}) => {
        if (!players.length) return null;
        const values = players.map(item => item[key]);
        const target = min ? Math.min(...values) : Math.max(...values);
        if (!min && target <= 0) return null;
        return { value: target, players: players.filter(item => item[key] === target).map(item => item.name) };
    };
    const sold = game.history.filter(item => !item.unsold);
    const biggest = sold.reduce((best, item) => (!best || item.price > best.price ? item : best), null);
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
            unsold: game.history.filter(item => item.unsold).length
        }
    };
}

// Vista para un jugador (o neutra con viewerId = null, como en UNICELULAR).
// Las pujas de la subasta en curso solo se ven tras revelar.
function getView(game, viewerId = null) {
    const auction = game.auction;
    const phase = game.phase;
    const bidding = phase === PHASES.BIDDING || phase === PHASES.TIEBREAK;
    const revealedMain = auction && phase !== PHASES.BIDDING;
    const tiebreak = auction?.tiebreak;
    const revealedTie = tiebreak && !(phase === PHASES.TIEBREAK);
    const nameOf = id => game.players.find(item => item.id === id)?.name || '';

    const me = viewerId ? game.players.find(item => item.id === viewerId) : null;
    const myBids = me && auction ? {
        main: Object.hasOwn(auction.bids, me.id) ? auction.bids[me.id] : null,
        tiebreak: tiebreak && Object.hasOwn(tiebreak.bids, me.id) ? tiebreak.bids[me.id] : null
    } : null;

    return {
        mode: game.mode,
        theme: game.theme,
        phase,
        totalAuctions: game.totalAuctions,
        // Cartas que quedan en el mazo (sin contar la que está en la mesa).
        remaining: auction ? game.totalAuctions - auction.number : 0,
        startingCoins: RULES.startingCoins,
        players: game.players.map(playerView),
        auction: auction ? {
            number: auction.number,
            card: publicCard(auction.card),
            bidders: biddersNow(game),
            submitted: bidding ? Object.keys(currentBids(game)).filter(id => biddersNow(game).includes(id)) : [],
            pending: bidding ? pendingBidders(game) : [],
            pendingConnected: bidding ? pendingBidders(game, { connectedOnly: true }) : [],
            bids: revealedMain ? Object.entries(auction.bids).map(([id, amount]) => ({ id, name: nameOf(id), amount })) : null,
            tiebreak: tiebreak ? {
                ids: tiebreak.ids,
                previous: tiebreak.previous,
                bids: revealedTie ? Object.entries(tiebreak.bids).map(([id, amount]) => ({ id, name: nameOf(id), amount })) : null
            } : null,
            outcome: auction.outcome && phase !== PHASES.BIDDING && phase !== PHASES.TIEBREAK ? {
                ...auction.outcome,
                winnerName: auction.outcome.winnerId ? nameOf(auction.outcome.winnerId) : null
            } : null,
            myBids
        } : null,
        history: game.history.map(item => ({
            number: item.number,
            card: publicCard(item.card),
            winnerId: item.winnerId,
            winnerName: item.winnerId ? nameOf(item.winnerId) : null,
            price: item.price,
            unsold: item.unsold,
            bids: Object.entries(item.bids).map(([id, amount]) => ({ id, name: nameOf(id), amount }))
        })),
        summary: phase === PHASES.FINISHED ? summary(game) : null
    };
}

module.exports = {
    PHASES,
    SubastaxError,
    shuffle,
    createGame,
    submitBid,
    reveal,
    openTiebreak,
    confirm,
    next,
    isComplete,
    pendingBidders,
    biddersNow,
    setConnected,
    removePlayer,
    activeCount,
    abort,
    getView,
    summary
};
