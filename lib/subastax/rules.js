'use strict';

// SUBASTAX · reglas fijas, modalidades y temáticas.
//
// Regla fundamental: UNA temática por partida. La temática se guarda en la
// configuración de la sala, se copia (congelada) a la partida al empezar y
// el mazo sale exclusivamente de ella. LIBRE es también una sola temática:
// el anfitrión escribe su nombre y la lista de artículos (al menos 20).

const { THEMES, getTheme, slug } = require('./catalog');

const RULES = Object.freeze({
    startingCoins: 20,
    minPlayers: 2,
    maxPlayers: 6,
    minAuctions: 8,
    maxAuctions: 20,
    defaultAuctions: 10,
    minDeckSize: 20,
    // LIBRE
    freeLabelMinLength: 2,
    freeLabelMaxLength: 40,
    freeItemMaxLength: 40,
    freeMaxItems: 60,
    nameMaxLength: 20
});

const MODES = Object.freeze({ MULTI: 'multi', UNICELULAR: 'unicelular' });
const MODE_LABELS = Object.freeze({ multi: 'MULTIJUGADOR', unicelular: 'UNICELULAR' });

const FREE_THEME_ID = 'libre';
const DEFAULT_THEME_ID = 'coches';

function isMode(value) {
    return value === MODES.MULTI || value === MODES.UNICELULAR;
}

function normalizeAuctions(value) {
    const number = Number(value);
    if (!Number.isInteger(number) || number < RULES.minAuctions || number > RULES.maxAuctions) return null;
    return number;
}

function cleanText(value, max) {
    if (typeof value !== 'string') return '';
    return value
        .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max + 1);
}

// Lista escrita por el anfitrión: un artículo por línea (o separados por
// comas si es una sola línea). Sin vacíos ni repetidos (sin distinguir
// mayúsculas ni tildes). El servidor no inventa ni completa artículos.
function parseFreeItems(raw) {
    if (Array.isArray(raw)) raw = raw.join('\n');
    if (typeof raw !== 'string') return { ok: false, error: 'Escribe la lista de artículos.' };
    const parts = raw.includes('\n') ? raw.split('\n') : raw.split(',');
    const items = [];
    const seen = new Set();
    for (const part of parts) {
        const name = cleanText(part, RULES.freeItemMaxLength);
        if (!name) continue;
        if (name.length > RULES.freeItemMaxLength) {
            return { ok: false, error: `«${name.slice(0, 20)}…» es demasiado largo (máximo ${RULES.freeItemMaxLength} caracteres).` };
        }
        const key = slug(name);
        if (!key) continue;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(name);
    }
    if (items.length > RULES.freeMaxItems) {
        return { ok: false, error: `Como máximo ${RULES.freeMaxItems} artículos.` };
    }
    return { ok: true, items };
}

function validateFreeLabel(raw) {
    const label = cleanText(raw, RULES.freeLabelMaxLength);
    if (label.length < RULES.freeLabelMinLength || label.length > RULES.freeLabelMaxLength) {
        return { ok: false, error: `El nombre de la temática debe tener entre ${RULES.freeLabelMinLength} y ${RULES.freeLabelMaxLength} caracteres.` };
    }
    return { ok: true, label };
}

// Temática lista para jugar: { id, label, icon, color, custom, cards }.
// Para LIBRE exige nombre y al menos minDeckSize artículos distintos.
function resolveTheme(themeId, free = {}) {
    if (themeId === FREE_THEME_ID) {
        const label = validateFreeLabel(free.label);
        const parsed = parseFreeItems(free.items ?? '');
        const items = parsed.ok ? parsed.items : [];
        const problems = [];
        if (!label.ok) problems.push(label.error);
        if (!parsed.ok) problems.push(parsed.error);
        else if (items.length < RULES.minDeckSize) {
            problems.push(`Faltan artículos: hay ${items.length} y se necesitan al menos ${RULES.minDeckSize}.`);
        }
        const name = label.ok ? label.label : cleanText(free.label, RULES.freeLabelMaxLength);
        return {
            ok: problems.length === 0,
            error: problems[0] || null,
            theme: {
                id: FREE_THEME_ID,
                label: name || 'Libre',
                icon: '✍️',
                color: '#6b5b95',
                custom: true,
                cards: items.map(item => Object.freeze({
                    id: `${FREE_THEME_ID}:${slug(item)}`,
                    name: item,
                    categoryId: FREE_THEME_ID,
                    icon: '✍️',
                    text: ''
                }))
            },
            itemCount: items.length
        };
    }
    const theme = getTheme(themeId);
    if (!theme) return { ok: false, error: 'Temática desconocida.', theme: null };
    if (theme.cards.length < RULES.minDeckSize) return { ok: false, error: 'Mazo incompleto.', theme };
    return { ok: true, error: null, theme: { ...theme, custom: false } };
}

function themeOptions() {
    return [
        ...THEMES.map(theme => ({ id: theme.id, label: theme.label, icon: theme.icon, color: theme.color, size: theme.cards.length })),
        { id: FREE_THEME_ID, label: 'Libre', icon: '✍️', color: '#6b5b95', size: null }
    ];
}

module.exports = {
    RULES,
    MODES,
    MODE_LABELS,
    FREE_THEME_ID,
    DEFAULT_THEME_ID,
    THEMES,
    isMode,
    normalizeAuctions,
    parseFreeItems,
    resolveTheme,
    themeOptions
};
