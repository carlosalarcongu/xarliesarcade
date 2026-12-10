'use strict';

// UNANIMIX · limpieza, validación y normalización de respuestas.
//
// Dos formas de cada palabra:
// - «display»: lo que escribió el jugador, limpio (sin controles, espacios
//   colapsados). Es lo que se muestra.
// - «key»: la forma de comparación. Ignora mayúsculas, tildes, espacios y
//   signos de puntuación, pero NO une plurales, sinónimos ni conceptos
//   parecidos: «perro» y «perros» son respuestas distintas.
//
// La «ñ» se conserva: «año» y «ano» no son la misma palabra.

const { RULES } = require('./rules');

// Letras, marcas, números, espacios y signos de puntuación habituales. Todo
// lo demás (< > { } \ ` emojis, símbolos...) se rechaza.
const ALLOWED = /^[\p{L}\p{M}\p{N} .,;:!?¡¿'’"\-()/&]+$/u;
const PUNCTUATION = /[.,;:!?¡¿'’"()/&]/g;
// Límite duro antes de limpiar: protege del texto enorme o malformado.
const RAW_LIMIT = 200;

const ERRORS = Object.freeze({
    empty: 'Escribe una palabra.',
    too_long: `Máximo ${RULES.maxWordLength} caracteres.`,
    invalid_chars: 'Usa solo letras, números y signos de puntuación normales.',
    no_letters: 'Tiene que tener alguna letra o número.',
    duplicate: 'Ya has escrito esa palabra.',
    malformed: 'Respuesta no válida.'
});

function cleanDisplay(value) {
    if (typeof value !== 'string' || value.length > RAW_LIMIT) return null;
    return value
        .normalize('NFC')
        .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeKey(display) {
    return String(display || '')
        .toLocaleLowerCase('es')
        .replace(/ñ/g, '\u0001')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/\u0001/g, 'ñ')
        .replace(/-/g, ' ')
        .replace(PUNCTUATION, '')
        .replace(/\s+/g, ' ')
        .trim();
}

// Valida una respuesta suelta. Devuelve { ok, display, key } o { ok: false, code }.
function checkWord(value) {
    const display = cleanDisplay(value);
    if (display === null) return { ok: false, code: 'malformed' };
    if (!display) return { ok: false, code: 'empty' };
    if (display.length > RULES.maxWordLength) return { ok: false, code: 'too_long' };
    if (!ALLOWED.test(display)) return { ok: false, code: 'invalid_chars' };
    const key = normalizeKey(display);
    if (!key || !/[\p{L}\p{N}]/u.test(key)) return { ok: false, code: 'no_letters' };
    return { ok: true, display, key };
}

// Envío definitivo: exactamente `wordsPerRound` respuestas válidas y sin
// repetir (comparando su forma normalizada).
function validateSubmission(list) {
    const total = RULES.wordsPerRound;
    if (!Array.isArray(list) || list.length !== total) {
        return { ok: false, errors: [{ index: -1, code: 'malformed', message: `Hacen falta ${total} palabras.` }] };
    }

    const errors = [];
    const words = [];
    const seen = new Map();
    list.forEach((value, index) => {
        const result = checkWord(value);
        if (!result.ok) {
            errors.push({ index, code: result.code, message: ERRORS[result.code] });
            return;
        }
        if (seen.has(result.key)) {
            errors.push({ index, code: 'duplicate', message: ERRORS.duplicate, duplicateOf: seen.get(result.key) });
            return;
        }
        seen.set(result.key, index);
        words.push({ display: result.display, key: result.key });
    });

    if (errors.length) return { ok: false, errors };
    return { ok: true, words };
}

// Borrador: se guarda tal cual (limpio y recortado) para poder recuperarlo
// al reconectar. Devuelve null si el mensaje no tiene la forma esperada.
function sanitizeDraft(list) {
    if (!Array.isArray(list) || list.length !== RULES.wordsPerRound) return null;
    const out = [];
    for (const value of list) {
        if (value === null || value === undefined) {
            out.push('');
            continue;
        }
        const display = cleanDisplay(value);
        if (display === null) return null;
        out.push(display.slice(0, RULES.maxWordLength));
    }
    return out;
}

// Palabras que cuentan de un borrador al acabar el tiempo: solo las
// válidas, en orden, sin repetidas.
function validWordsFromDraft(draft) {
    const words = [];
    const seen = new Set();
    for (const value of Array.isArray(draft) ? draft : []) {
        const result = checkWord(value);
        if (!result.ok || seen.has(result.key)) continue;
        seen.add(result.key);
        words.push({ display: result.display, key: result.key });
        if (words.length >= RULES.wordsPerRound) break;
    }
    return words;
}

module.exports = {
    ERRORS,
    cleanDisplay,
    normalizeKey,
    checkWord,
    validateSubmission,
    sanitizeDraft,
    validWordsFromDraft
};
