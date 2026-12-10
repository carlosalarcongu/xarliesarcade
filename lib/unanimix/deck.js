'use strict';

// UNANIMIX · mazo de tarjetas.
//
// data/unanimix/cards.json guarda las tarjetas. Hay dos tipos:
// - text: un tema escrito (con un icono decorativo).
// - illustrated: un tema con una ilustración (escena de emojis + texto
//   alternativo para lectores de pantalla).
//
// El mazo se baraja en el servidor y no repite tarjeta hasta agotarse. El
// estado del mazo vive en la sala, así que una revancha sigue sacando
// tarjetas nuevas; solo se rebaraja al agotarlo o si el anfitrión lo pide.

const fs = require('node:fs');
const path = require('node:path');

const CARDS_PATH = path.join(__dirname, '..', '..', 'data', 'unanimix', 'cards.json');
const KINDS = new Set(['text', 'illustrated']);

let cache = null;

function validateCards(cards) {
    if (!Array.isArray(cards) || !cards.length) throw new Error('UNANIMIX: el mazo está vacío.');
    const ids = new Set();
    const themes = new Set();
    for (const card of cards) {
        if (!card || typeof card.id !== 'string' || !card.id) throw new Error('UNANIMIX: tarjeta sin id.');
        if (ids.has(card.id)) throw new Error(`UNANIMIX: id repetido ${card.id}.`);
        ids.add(card.id);
        if (typeof card.theme !== 'string' || !card.theme.trim() || card.theme.length > 40) {
            throw new Error(`UNANIMIX: tema no válido en ${card.id}.`);
        }
        const theme = card.theme.toLocaleLowerCase('es');
        if (themes.has(theme)) throw new Error(`UNANIMIX: tema repetido ${card.theme}.`);
        themes.add(theme);
        if (!KINDS.has(card.kind)) throw new Error(`UNANIMIX: tipo no válido en ${card.id}.`);
        if (card.kind === 'illustrated') {
            const scene = card.illustration?.scene;
            if (!Array.isArray(scene) || !scene.length || typeof card.illustration.alt !== 'string') {
                throw new Error(`UNANIMIX: ilustración incompleta en ${card.id}.`);
            }
        }
    }
    return cards;
}

function loadCards() {
    if (!cache) {
        const parsed = JSON.parse(fs.readFileSync(CARDS_PATH, 'utf8'));
        cache = Object.freeze(validateCards(parsed.cards).map(card => Object.freeze({ ...card })));
    }
    return cache;
}

function shuffle(list, random) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function createDeckState(cards = loadCards(), random = Math.random) {
    return { order: shuffle(cards.map(card => card.id), random), next: 0, cycle: 1, lastId: null };
}

// Saca la siguiente tarjeta. Al agotar el mazo se rebaraja (y se evita que
// la primera del mazo nuevo sea la última que salió).
function drawCard(deck, cards = loadCards(), random = Math.random) {
    if (deck.next >= deck.order.length) {
        let order = shuffle(cards.map(card => card.id), random);
        if (order.length > 1 && order[0] === deck.lastId) order = [...order.slice(1), order[0]];
        deck.order = order;
        deck.next = 0;
        deck.cycle += 1;
    }
    const id = deck.order[deck.next];
    deck.next += 1;
    deck.lastId = id;
    return cards.find(card => card.id === id) || null;
}

function remaining(deck) {
    return Math.max(0, deck.order.length - deck.next);
}

function findCard(id, cards = loadCards()) {
    return cards.find(card => card.id === id) || null;
}

// Lo que ve el cliente de una tarjeta.
function publicCard(card) {
    if (!card) return null;
    const out = { id: card.id, theme: card.theme, kind: card.kind, icon: card.icon || null, family: card.family || null };
    if (card.kind === 'illustrated') out.illustration = { scene: [...card.illustration.scene], alt: card.illustration.alt };
    return out;
}

module.exports = {
    CARDS_PATH,
    validateCards,
    loadCards,
    createDeckState,
    drawCard,
    remaining,
    findCard,
    publicCard
};
