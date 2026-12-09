'use strict';

// Pruebas contrarreloj de los torneos (Sudoku, Wordle y Contexto).
//
// - Cada ronda de un torneo tiene su propio juego de pruebas, igual para todos
//   los competidores: se deriva de la semilla del torneo, la ronda y el número
//   de prueba («leg»). Los números son aleatorios pero deterministas.
// - El crono de cada jugador arranca la primera vez que abre la prueba y para
//   al resolverla. Abrirla otra vez no lo reinicia.
// - Las soluciones nunca salen del servidor mientras la prueba está en juego.
// - Estas pruebas no dan xarcoins ni cuentan para los rankings diarios: solo
//   el premio del torneo, que reparte games/torneos.js al cerrarlo.

const { createHash } = require('crypto');
const { generateSeededSudoku } = require('../games/sudoku');
const { createDbWordSource, normalizeWord, isWellFormed, WORD_LENGTH } = require('./wordle/wordSource');

const TIMED_GAMES = Object.freeze({
    sudoku: Object.freeze({ label: 'Sudoku', icon: '🔢' }),
    wordle: Object.freeze({ label: 'Wordle', icon: '🟩' }),
    contexto: Object.freeze({ label: 'Contexto', icon: '🧠' })
});
const WORDLE_MAX_ATTEMPTS = 6;
const CONTEXTO_MAX_GUESSES = 500;
const CONTEXTO_MIN_GAME_ID = 100;

function hashInt(text) {
    return parseInt(createHash('sha256').update(String(text)).digest('hex').slice(0, 12), 16);
}

function isTimedGame(game) {
    return Object.prototype.hasOwnProperty.call(TIMED_GAMES, game);
}

// Qué reto concreto toca en una prueba. contextoMaxId: último Contexto que
// se puede usar (el de ayer), para no destapar el del día.
function challengeSpec({ seed, roundKey, leg, game, contextoMaxId = 1500 }) {
    const base = `${seed}|${roundKey}|${leg}|${game}`;
    if (game === 'sudoku') return { game, seedText: `xarliesarcade-torneo-${base}`, clues: 34 + (hashInt(base) % 4) };
    if (game === 'wordle') return { game, wordIndex: 1 + (hashInt(base) % 100000) };
    if (game === 'contexto') {
        const max = Math.max(CONTEXTO_MIN_GAME_ID + 1, Number(contextoMaxId) || 0);
        return { game, gameId: CONTEXTO_MIN_GAME_ID + (hashInt(base) % (max - CONTEXTO_MIN_GAME_ID)) };
    }
    throw new Error('Juego contrarreloj no válido.');
}

function scoreWordleGuess(guess, answer) {
    const result = Array(WORD_LENGTH).fill('x');
    const remaining = {};
    for (let i = 0; i < WORD_LENGTH; i++) {
        if (guess[i] === answer[i]) result[i] = 'g';
        else remaining[answer[i]] = (remaining[answer[i]] || 0) + 1;
    }
    for (let i = 0; i < WORD_LENGTH; i++) {
        if (result[i] === 'g') continue;
        if (remaining[guess[i]] > 0) {
            result[i] = 'y';
            remaining[guess[i]]--;
        }
    }
    return result.join('');
}

function ensureRunsTable(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS tournament_runs (
            tournament_id TEXT NOT NULL,
            round_key TEXT NOT NULL,
            leg INTEGER NOT NULL,
            player TEXT NOT NULL,
            game TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'playing',
            started_at INTEGER NOT NULL,
            finished_at INTEGER,
            ms INTEGER,
            state TEXT NOT NULL DEFAULT '{}',
            PRIMARY KEY (tournament_id, round_key, leg, player)
        );
    `);
}

function createChallengeEngine(options = {}) {
    const getDb = options.getDb;
    const now = options.now || (() => Date.now());
    const contextoDistance = options.contextoDistance;
    const contextoMaxId = options.contextoMaxId || (() => 1500);
    let wordSource = options.wordSource || null;
    const sudokuCache = new Map();
    const inFlight = new Set();

    function db() {
        const database = getDb();
        if (!database.__tournamentRunsReady) {
            ensureRunsTable(database);
            database.__tournamentRunsReady = true;
        }
        return database;
    }

    function words() {
        if (!wordSource) wordSource = createDbWordSource({ getDb: () => db() });
        return wordSource;
    }

    function sudokuFor(spec) {
        if (!sudokuCache.has(spec.seedText)) {
            if (sudokuCache.size > 200) sudokuCache.clear();
            sudokuCache.set(spec.seedText, generateSeededSudoku(spec.seedText, spec.clues));
        }
        return sudokuCache.get(spec.seedText);
    }

    function getRun(tournamentId, roundKey, leg, player) {
        return db().prepare(`
            SELECT * FROM tournament_runs WHERE tournament_id = ? AND round_key = ? AND leg = ? AND player = ?
        `).get(tournamentId, roundKey, leg, player) || null;
    }

    function saveRun(run) {
        db().prepare(`
            UPDATE tournament_runs SET status = ?, finished_at = ?, ms = ?, state = ?
            WHERE tournament_id = ? AND round_key = ? AND leg = ? AND player = ?
        `).run(run.status, run.finished_at, run.ms, run.state, run.tournament_id, run.round_key, run.leg, run.player);
    }

    function finish(run, status) {
        const at = now();
        run.status = status;
        run.finished_at = at;
        run.ms = status === 'solved' ? Math.max(0, at - Number(run.started_at)) : null;
    }

    // Lo que ve el jugador de su prueba (nunca la solución mientras juega).
    async function publicView(run, spec) {
        const state = JSON.parse(run.state || '{}');
        const view = {
            game: run.game, roundKey: run.round_key, leg: run.leg, status: run.status,
            startedAt: Number(run.started_at), ms: run.ms, elapsed: Math.max(0, (run.finished_at || now()) - Number(run.started_at))
        };
        if (run.game === 'sudoku') {
            const sudoku = sudokuFor(spec);
            view.puzzle = sudoku.puzzle;
            view.board = typeof state.board === 'string' && state.board.length === 81 ? state.board : sudoku.puzzle;
            if (run.status !== 'playing') view.solution = sudoku.solution;
        } else if (run.game === 'wordle') {
            view.guesses = Array.isArray(state.guesses) ? state.guesses : [];
            view.maxAttempts = WORDLE_MAX_ATTEMPTS;
            if (run.status !== 'playing') view.answer = await words().getAnswer(spec.wordIndex);
        } else if (run.game === 'contexto') {
            view.guesses = Array.isArray(state.guesses) ? state.guesses : [];
            view.contextoId = spec.gameId;
            if (run.status === 'solved') view.answer = state.answer || null;
        }
        return view;
    }

    function specFor(tournament, roundKey, leg, game) {
        return challengeSpec({ seed: tournament.seed, roundKey, leg, game, contextoMaxId: contextoMaxId() });
    }

    // Abre (o retoma) la prueba: el crono arranca aquí la primera vez.
    async function open(tournament, roundKey, leg, game, player) {
        if (!isTimedGame(game)) throw new Error('Esta prueba no es contrarreloj.');
        let run = getRun(tournament.id, roundKey, leg, player);
        if (!run) {
            db().prepare(`
                INSERT OR IGNORE INTO tournament_runs (tournament_id, round_key, leg, player, game, status, started_at, state)
                VALUES (?, ?, ?, ?, ?, 'playing', ?, '{}')
            `).run(tournament.id, roundKey, leg, player, game, now());
            run = getRun(tournament.id, roundKey, leg, player);
        }
        return publicView(run, specFor(tournament, roundKey, leg, game));
    }

    // Jugada sobre una prueba abierta. Devuelve { view, message?, finished }.
    async function act(tournament, roundKey, leg, player, action = {}) {
        const key = `${tournament.id}|${roundKey}|${leg}|${player}`;
        if (inFlight.has(key)) return { error: 'Espera a que termine la jugada anterior.' };
        inFlight.add(key);
        try {
            const run = getRun(tournament.id, roundKey, leg, player);
            if (!run) return { error: 'Abre la prueba antes de jugar.' };
            const spec = specFor(tournament, roundKey, leg, run.game);
            if (run.status !== 'playing') return { view: await publicView(run, spec), finished: true };
            const state = JSON.parse(run.state || '{}');
            let message = '';

            if (action.type === 'giveUp') {
                finish(run, 'failed');
            } else if (run.game === 'sudoku') {
                const board = typeof action.board === 'string' ? action.board : '';
                if (!/^[0-9]{81}$/.test(board)) return { error: 'Tablero no válido.' };
                const sudoku = sudokuFor(spec);
                for (let i = 0; i < 81; i++) {
                    if (sudoku.puzzle[i] !== '0' && board[i] !== sudoku.puzzle[i]) return { error: 'No puedes cambiar las casillas fijas.' };
                }
                state.board = board;
                if (action.type === 'check') {
                    if (board === sudoku.solution) finish(run, 'solved');
                    else message = board.includes('0') ? 'Aún quedan casillas vacías.' : 'Hay algún número mal colocado.';
                }
            } else if (run.game === 'wordle') {
                const word = normalizeWord(action.word);
                if (!isWellFormed(word)) return { error: 'Escribe una palabra de 5 letras.' };
                if (!(await words().isValidWord(word))) return { error: `"${word.toUpperCase()}" no está en el diccionario.` };
                const answer = await words().getAnswer(spec.wordIndex);
                const guesses = Array.isArray(state.guesses) ? state.guesses : [];
                if (guesses.length >= WORDLE_MAX_ATTEMPTS) return { error: 'No te quedan intentos.' };
                const pattern = scoreWordleGuess(word, answer);
                guesses.push({ word, pattern });
                state.guesses = guesses;
                if (pattern === 'g'.repeat(WORD_LENGTH)) finish(run, 'solved');
                else if (guesses.length >= WORDLE_MAX_ATTEMPTS) finish(run, 'failed');
            } else if (run.game === 'contexto') {
                const word = typeof action.word === 'string' ? action.word.trim().toLowerCase() : '';
                if (!word || word.length > 40) return { error: 'Escribe una palabra.' };
                if (typeof contextoDistance !== 'function') return { error: 'Contexto no está disponible.' };
                const result = await contextoDistance(spec.gameId, word);
                if (!result || result.error) return { error: result?.message || 'Error de conexión con Contexto.' };
                if (result.unknown) return { error: `La palabra "${word}" no está en el diccionario.` };
                const lemma = String(result.lemma || word).toLowerCase().trim();
                const distance = Number(result.distance);
                const guesses = Array.isArray(state.guesses) ? state.guesses : [];
                if (!guesses.some(g => g.word === lemma)) guesses.push({ word: lemma, distance });
                state.guesses = guesses;
                if (distance === 0) {
                    state.answer = lemma;
                    finish(run, 'solved');
                } else if (guesses.length >= CONTEXTO_MAX_GUESSES) {
                    finish(run, 'failed');
                }
            } else {
                return { error: 'Prueba no válida.' };
            }

            run.state = JSON.stringify(state);
            saveRun(run);
            return { view: await publicView(run, spec), message, finished: run.status !== 'playing' };
        } finally {
            inFlight.delete(key);
        }
    }

    // Resultados de un torneo: { 'B1|0|ana': { status, ms, game } }.
    function results(tournamentId) {
        const out = {};
        for (const row of db().prepare(`
            SELECT round_key, leg, player, game, status, ms, started_at FROM tournament_runs WHERE tournament_id = ?
        `).all(tournamentId)) {
            out[`${row.round_key}|${row.leg}|${row.player}`] = {
                status: row.status, ms: row.ms, game: row.game, startedAt: Number(row.started_at)
            };
        }
        return out;
    }

    function hasRuns(tournamentId) {
        return Boolean(db().prepare('SELECT 1 FROM tournament_runs WHERE tournament_id = ? LIMIT 1').get(tournamentId));
    }

    function removeTournament(tournamentId) {
        db().prepare('DELETE FROM tournament_runs WHERE tournament_id = ?').run(tournamentId);
    }

    return { open, act, results, hasRuns, removeTournament };
}

module.exports = {
    TIMED_GAMES,
    WORDLE_MAX_ATTEMPTS,
    isTimedGame,
    challengeSpec,
    scoreWordleGuess,
    ensureRunsTable,
    createChallengeEngine
};
