'use strict';

// A-X-F · reglas fijas: notas, rondas, modalidades y categorías.
//
// La mecánica depende solo de la categoría y de la nota (1-10); no hace
// falta un catálogo de preguntas. Todo lo que aquí se valida lo valida el
// servidor: el cliente solo propone.

const RULES = Object.freeze({
    minNote: 1,
    maxNote: 10,
    minRounds: 1,
    maxRounds: 5,
    defaultRounds: 2,
    // Con 1 participante la partida es de práctica (sin predicciones).
    minPlayers: 1,
    maxPlayers: 12,
    freeCategoryMinLength: 2,
    freeCategoryMaxLength: 40,
    localNameMaxLength: 20
});

const MODES = Object.freeze({
    MULTI: 'multi',
    UNIMOVIL: 'unimovil'
});

const MODE_LABELS = Object.freeze({
    [MODES.MULTI]: 'MULTIJUGADOR',
    [MODES.UNIMOVIL]: 'UNIMÓVIL'
});

const FREE_CATEGORY_ID = 'libre';

const CATEGORIES = Object.freeze([
    { id: 'comida', label: 'Comida', emoji: '🍽️' },
    { id: 'musica', label: 'Música', emoji: '🎵' },
    { id: 'peliculas', label: 'Películas', emoji: '🎬' },
    { id: 'animales', label: 'Animales', emoji: '🐾' },
    { id: 'deportes', label: 'Deportes', emoji: '⚽' },
    { id: 'famosos', label: 'Personajes famosos', emoji: '⭐' },
    { id: 'lugares', label: 'Lugares', emoji: '📍' },
    { id: 'vacaciones', label: 'Vacaciones', emoji: '🏖️' },
    { id: 'incomodas', label: 'Situaciones incómodas', emoji: '😬' },
    { id: 'profesiones', label: 'Profesiones', emoji: '🧑‍🔧' },
    { id: 'objetos', label: 'Objetos', emoji: '🧸' },
    { id: 'relaciones', label: 'Relaciones personales', emoji: '💞' },
    { id: 'tecnologia', label: 'Tecnología', emoji: '💻' },
    { id: 'cultura', label: 'Cultura general', emoji: '📚' },
    { id: FREE_CATEGORY_ID, label: 'Libre', emoji: '✍️' }
].map(Object.freeze));

const DEFAULT_CATEGORY_ID = 'comida';

function isNote(value) {
    return Number.isInteger(value) && value >= RULES.minNote && value <= RULES.maxNote;
}

function isMode(value) {
    return value === MODES.MULTI || value === MODES.UNIMOVIL;
}

function normalizeRounds(value) {
    const rounds = Number(value);
    return Number.isInteger(rounds) && rounds >= RULES.minRounds && rounds <= RULES.maxRounds
        ? rounds
        : null;
}

function getCategory(id) {
    return CATEGORIES.find(category => category.id === id) || null;
}

// Texto de la categoría LIBRE: 2-40 caracteres, sin etiquetas, enlaces ni
// caracteres de control. Se muestra siempre como texto (nunca como HTML).
function validateFreeCategory(raw) {
    if (typeof raw !== 'string') return { ok: false, error: 'Escribe la categoría.' };

    const text = raw
        .normalize('NFC')
        .replace(/\s+/g, ' ')
        .trim();

    if (text.length < RULES.freeCategoryMinLength) {
        return { ok: false, error: `La categoría necesita al menos ${RULES.freeCategoryMinLength} caracteres.` };
    }
    if (text.length > RULES.freeCategoryMaxLength) {
        return { ok: false, error: `La categoría admite como máximo ${RULES.freeCategoryMaxLength} caracteres.` };
    }
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\ufeff]/.test(raw)) {
        return { ok: false, error: 'La categoría tiene caracteres no permitidos.' };
    }
    if (/[<>{}\\`]/.test(text)) {
        return { ok: false, error: 'La categoría no puede llevar símbolos como < > { } \\ o `.' };
    }
    if (/(https?:\/\/|www\.|\.[a-z]{2,}\/)/i.test(text)) {
        return { ok: false, error: 'La categoría no puede ser un enlace.' };
    }
    if (!/[\p{L}\p{N}]/u.test(text)) {
        return { ok: false, error: 'La categoría tiene que tener letras o números.' };
    }
    return { ok: true, value: text };
}

// Categoría elegida en el lobby: { id, label, emoji }. LIBRE lleva el texto
// del anfitrión como etiqueta.
function resolveCategory(id, freeText) {
    const category = getCategory(id);
    if (!category) return { ok: false, error: 'Categoría desconocida.' };
    if (category.id !== FREE_CATEGORY_ID) return { ok: true, value: { ...category, free: false } };

    const checked = validateFreeCategory(freeText);
    if (!checked.ok) return checked;
    return { ok: true, value: { id: FREE_CATEGORY_ID, label: checked.value, emoji: category.emoji, free: true } };
}

module.exports = {
    RULES,
    MODES,
    MODE_LABELS,
    CATEGORIES,
    FREE_CATEGORY_ID,
    DEFAULT_CATEGORY_ID,
    isNote,
    isMode,
    normalizeRounds,
    getCategory,
    validateFreeCategory,
    resolveCategory
};
