'use strict';

// Proveedor de palabras de Wordle.
//
// Funciona como la API de Contexto: el juego le pregunta por el reto (número)
// y por las palabras, y nunca guarda la solución en el cliente. Hoy las
// palabras salen de listas locales (data/wordle/), porque no hay una API
// pública fiable de Wordle en español; para cambiar de fuente basta con pasar
// otro proveedor a createWordle({ wordSource }) con la misma interfaz:
//
//   getAnswer(gameId) -> Promise<string>   palabra de 5 letras normalizada
//   isValidWord(word) -> Promise<boolean>  palabra admitida como intento
//
// Diccionario: paquete «an-array-of-spanish-words» (MIT, ver LICENSE en
// data/wordle/). Soluciones: lista propia de palabras comunes, barajada con
// una semilla fija para que cada número de reto tenga siempre la misma.

const fs = require('fs');
const path = require('path');

const WORD_LENGTH = 5;
const DATA_DIR = path.join(__dirname, '../../data/wordle');

// Minúsculas, sin tildes ni diéresis; la ñ se conserva.
function normalizeWord(raw) {
    return String(raw ?? '')
        .trim()
        .toLowerCase()
        .replace(/ñ/g, '\u0000')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/\u0000/g, 'ñ');
}

function isWellFormed(word) {
    return typeof word === 'string' && /^[a-zñ]{5}$/.test(word);
}

function readList(file) {
    const list = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
    return list.map(normalizeWord).filter(isWellFormed);
}

function createLocalWordSource({ answers, valid } = {}) {
    let answerList = answers || null;
    let validSet = valid ? new Set(valid) : null;

    function load() {
        if (!answerList) answerList = readList('answers.json');
        if (!validSet) validSet = new Set([...readList('valid.json'), ...answerList]);
    }

    return {
        async getAnswer(gameId) {
            load();
            const id = Number(gameId);
            if (!Number.isSafeInteger(id) || id < 1) throw new Error('Número de reto no válido.');
            return answerList[(id - 1) % answerList.length];
        },
        async isValidWord(word) {
            load();
            return validSet.has(word);
        }
    };
}

module.exports = {
    WORD_LENGTH,
    normalizeWord,
    isWellFormed,
    createLocalWordSource
};
