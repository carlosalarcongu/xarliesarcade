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

// Fuente principal: tabla `wordle_words` de la base de datos (1000 palabras).
// Se llena con data/wordle/palabras1000.json. El reto N usa la palabra con id
// ((N - 1) mod total) + 1; el #1 es el del 25-11-2026. La palabra del
// 09-12-2026 (#15) es la misma que tenía ese día el reto #1 anterior.
// `wordle_meta.words_seed` guarda qué lista se cargó: si cambia la versión,
// la tabla se vuelve a llenar.
const SEED_FILE = 'palabras1000.json';
const SEED_VERSION = 'palabras1000-v1';

function ensureWordleWordsTable(db, seed = null) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS wordle_words (
            id INTEGER PRIMARY KEY,
            word TEXT NOT NULL UNIQUE,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS wordle_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
    `);
    const version = seed ? 'custom' : SEED_VERSION;
    const current = db.prepare("SELECT value FROM wordle_meta WHERE key = 'words_seed'").get()?.value;
    const { count } = db.prepare('SELECT COUNT(*) AS count FROM wordle_words').get();
    if (current === version && count > 0) return;
    const words = [...new Set((seed || readList(SEED_FILE)).map(normalizeWord).filter(isWellFormed))];
    const insert = db.prepare('INSERT INTO wordle_words (id, word, created_at) VALUES (?, ?, ?)');
    const createdAt = new Date().toISOString();
    db.transaction(() => {
        db.prepare('DELETE FROM wordle_words').run();
        words.forEach((word, index) => insert.run(index + 1, word, createdAt));
        db.prepare(`
            INSERT INTO wordle_meta (key, value) VALUES ('words_seed', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
        `).run(version);
    }).immediate();
}

function createDbWordSource({ getDb, seed = null, valid = null } = {}) {
    if (typeof getDb !== 'function') throw new Error('createDbWordSource necesita getDb.');
    let validSet = valid ? new Set(valid) : null;
    let ready = false;

    function database() {
        const db = getDb();
        if (!ready) {
            ensureWordleWordsTable(db, seed);
            ready = true;
        }
        return db;
    }

    return {
        async getAnswer(gameId) {
            const id = Number(gameId);
            if (!Number.isSafeInteger(id) || id < 1) throw new Error('Número de reto no válido.');
            const db = database();
            const words = db.prepare('SELECT word FROM wordle_words ORDER BY id ASC').all();
            if (!words.length) throw new Error('No hay palabras de Wordle en la base de datos.');
            return words[(id - 1) % words.length].word;
        },
        async isValidWord(word) {
            if (!validSet) validSet = new Set(readList('valid.json'));
            if (validSet.has(word)) return true;
            return Boolean(database().prepare('SELECT 1 FROM wordle_words WHERE word = ?').get(word));
        }
    };
}

module.exports = {
    ensureWordleWordsTable,
    createDbWordSource,
    WORD_LENGTH,
    normalizeWord,
    isWellFormed,
    createLocalWordSource
};
