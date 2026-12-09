'use strict';

// PERFILIA · mazo de dilemas: carga, validación, filtros y robo.

const path = require('node:path');
const fs = require('node:fs');

const { OPTIONS, CATEGORIES, RULES, getIntensityLevel } = require('./rules');

const DECK_PATH = path.join(__dirname, '..', '..', 'data', 'perfilia', 'cards.json');
const MAX_PROMPT_LENGTH = 320;
const MAX_ANSWER_LENGTH = 140;

// Devuelve la lista de problemas de un mazo (vacía si es válido).
function validateCards(cards) {
    const problems = [];
    const ids = new Set();
    const prompts = new Set();

    if (!Array.isArray(cards) || cards.length === 0) {
        return ['El mazo está vacío.'];
    }

    for (const card of cards) {
        const label = card?.id || '(sin id)';

        if (!card || typeof card.id !== 'string' || !/^[a-z]{2}-\d{3}$/.test(card.id)) {
            problems.push(`${label}: id no válido`);
        } else if (ids.has(card.id)) {
            problems.push(`${label}: id repetido`);
        }
        ids.add(card?.id);

        if (!Object.values(CATEGORIES).includes(card?.category)) {
            problems.push(`${label}: categoría no válida`);
        }

        if (![1, 2, 3].includes(card?.intensity)) {
            problems.push(`${label}: intensidad no válida`);
        }

        if (card?.category === CATEGORIES.EXTREME && card.intensity < 2) {
            problems.push(`${label}: un dilema extremo no puede ser de intensidad 1`);
        }

        if (typeof card?.prompt !== 'string' || !card.prompt.trim() || card.prompt.length > MAX_PROMPT_LENGTH) {
            problems.push(`${label}: enunciado vacío o demasiado largo`);
        } else if (prompts.has(card.prompt)) {
            problems.push(`${label}: enunciado repetido`);
        }
        prompts.add(card?.prompt);

        const answers = card?.answers;
        const keys = answers && typeof answers === 'object' ? Object.keys(answers) : [];

        if (keys.join() !== OPTIONS.join()) {
            problems.push(`${label}: debe tener exactamente las respuestas A, B, C y D`);
            continue;
        }

        const texts = OPTIONS.map(option => answers[option]);
        if (texts.some(text => typeof text !== 'string' || !text.trim() || text.length > MAX_ANSWER_LENGTH)) {
            problems.push(`${label}: respuesta vacía o demasiado larga`);
        }
        if (new Set(texts).size !== OPTIONS.length) {
            problems.push(`${label}: respuestas repetidas`);
        }
    }

    return problems;
}

let cachedCards = null;

function loadCards() {
    if (cachedCards) return cachedCards;

    const raw = JSON.parse(fs.readFileSync(DECK_PATH, 'utf8'));
    const problems = validateCards(raw.cards);
    if (problems.length) {
        throw new Error(`Mazo de PERFILIA no válido: ${problems.slice(0, 5).join('; ')}`);
    }

    cachedCards = Object.freeze(raw.cards.map(card => Object.freeze({
        ...card,
        answers: Object.freeze({ ...card.answers })
    })));
    return cachedCards;
}

function getCardById(id, cards = loadCards()) {
    return cards.find(card => card.id === id) || null;
}

// Tarjetas permitidas por la configuración de la sala.
function filterCards(cards, { intensity, categories } = {}) {
    const level = getIntensityLevel(intensity);
    const allowCasual = categories?.casual !== false;
    const allowExtreme = level.allowsExtreme && categories?.extreme !== false;

    return cards.filter(card =>
        card.intensity <= level.maxIntensity &&
        (card.category === CATEGORIES.CASUAL ? allowCasual : allowExtreme)
    );
}

// Categorías que la sala puede usar de verdad (con tarjetas disponibles).
function availableCategories(cards, settings) {
    const pool = filterCards(cards, settings);
    return Object.values(CATEGORIES).filter(category =>
        pool.some(card => card.category === category)
    );
}

function shuffle(list, random) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

// Estado del mazo de una partida: una pila barajada por categoría y la
// memoria de las últimas tarjetas, para no repetirlas al rebarajar.
function createDeckState(cards, settings, random = Math.random) {
    const pool = filterCards(cards, settings);
    const piles = {};

    for (const category of Object.values(CATEGORIES)) {
        piles[category] = shuffle(
            pool.filter(card => card.category === category).map(card => card.id),
            random
        );
    }

    return { piles, used: [], recent: [] };
}

// Roba una tarjeta de la categoría pedida. Si está agotada, rebaraja las
// usadas de esa categoría evitando las más recientes. Si la categoría no
// tiene tarjetas en esta sala, usa la otra.
function drawCard(deckState, category, cards, settings, random = Math.random) {
    const order = [category, ...Object.values(CATEGORIES).filter(item => item !== category)];

    for (const current of order) {
        if (!deckState.piles[current]?.length) {
            const recent = new Set(deckState.recent);
            const all = filterCards(cards, settings)
                .filter(card => card.category === current)
                .map(card => card.id);
            const fresh = all.filter(id => !recent.has(id));
            deckState.piles[current] = shuffle(fresh.length ? fresh : all, random);
        }

        const id = deckState.piles[current].pop();
        if (!id) continue;

        deckState.used.push(id);
        deckState.recent.push(id);
        if (deckState.recent.length > RULES.recentCardMemory) deckState.recent.shift();

        return getCardById(id, cards);
    }

    return null;
}

module.exports = {
    DECK_PATH,
    validateCards,
    loadCards,
    getCardById,
    filterCards,
    availableCategories,
    createDeckState,
    drawCard
};
