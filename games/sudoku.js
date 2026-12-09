'use strict';

const path = require('path');
const Database = require('better-sqlite3');
const { isSocketAdmin } = require('../lib/socketAuthorization');
const { addRankBonus, publishRankBonus } = require('../lib/rankPerks');
const {
    ensurePlayerPointsTable,
    awardPlayerPoints,
    getPlayerPointsSummary,
    getAccountPointsSummary
} = require('../lib/playerPoints');
const {
    getDefaultNotificationCenter,
    notifyPointsAwarded
} = require('../lib/arcadeNotifications');

const EPOCH_DATE_STR = '2026-11-25'; // Día #1 (permite consultar sudokus previos desde el primer día)
const COMPLETE_REWARD_POINTS = 20;
const FIRST_SOLVER_BONUS_POINTS = 20;
// Sudokus de días pasados: 5 puntos y sin bonificación de 1.º del día.
const PAST_COMPLETE_REWARD_POINTS = 5;
const HINT_COST_POINTS = 2;

let defaultDb = null;

function getMadridDateStr(date = new Date()) {
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Europe/Madrid',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(date);
        const y = parts.find(p => p.type === 'year')?.value;
        const m = parts.find(p => p.type === 'month')?.value;
        const d = parts.find(p => p.type === 'day')?.value;
        if (y && m && d) return `${y}-${m}-${d}`;
    } catch (_) {}
    return date.toISOString().slice(0, 10);
}

function parseUtcMidnight(dateStr) {
    const [y, m, d] = String(dateStr).split('-').map(Number);
    return Date.UTC(y, (m || 1) - 1, d || 1);
}

function formatUtcDate(ms) {
    return new Date(ms).toISOString().slice(0, 10);
}

function getTodayDayNumber(now = new Date()) {
    const todayStr = getMadridDateStr(now);
    const diffDays = Math.floor((parseUtcMidnight(todayStr) - parseUtcMidnight(EPOCH_DATE_STR)) / 86400000);
    return Math.max(1, diffDays + 1);
}

function getDateStrForDayNumber(dayNumber) {
    const baseMs = parseUtcMidnight(EPOCH_DATE_STR);
    return formatUtcDate(baseMs + (dayNumber - 1) * 86400000);
}

function createSeededRng(seedText) {
    let h = 2166136261 >>> 0;
    const str = String(seedText);
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return function next() {
        h += 0x6D2B79F5;
        let t = Math.imul(h ^ (h >>> 15), 1 | h);
        t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffleWithRng(arr, rng) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
    }
    return copy;
}

function isSafePlacement(grid, row, col, num) {
    for (let i = 0; i < 9; i++) {
        if (grid[row * 9 + i] === num) return false;
        if (grid[i * 9 + col] === num) return false;
    }
    const startRow = Math.floor(row / 3) * 3;
    const startCol = Math.floor(col / 3) * 3;
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            if (grid[(startRow + r) * 9 + (startCol + c)] === num) return false;
        }
    }
    return true;
}

function findBestEmptyCell(grid) {
    let bestIdx = -1;
    let bestCandidates = null;

    for (let idx = 0; idx < 81; idx++) {
        if (grid[idx] !== 0) continue;
        const row = Math.floor(idx / 9);
        const col = idx % 9;
        const candidates = [];
        for (let n = 1; n <= 9; n++) {
            if (isSafePlacement(grid, row, col, n)) candidates.push(n);
        }
        if (candidates.length === 0) return { idx, candidates };
        if (!bestCandidates || candidates.length < bestCandidates.length) {
            bestIdx = idx;
            bestCandidates = candidates;
            if (candidates.length === 1) break;
        }
    }
    return { idx: bestIdx, candidates: bestCandidates || [] };
}

function countSolutions(grid, limit = 2) {
    const { idx, candidates } = findBestEmptyCell(grid);
    if (idx === -1) return 1;
    if (candidates.length === 0) return 0;

    let total = 0;
    for (const num of candidates) {
        grid[idx] = num;
        total += countSolutions(grid, limit);
        grid[idx] = 0;
        if (total >= limit) return total;
    }
    return total;
}

function generateDailySudoku(dayNumber) {
    const generated = generateSeededSudoku(`xarliesarcade-sudoku-v1-day-${dayNumber}`, 36 + (dayNumber % 5));
    return {
        dayNumber,
        dateStr: getDateStrForDayNumber(dayNumber),
        ...generated
    };
}

// Sudoku determinista a partir de una semilla de texto (lo usan también los
// torneos contrarreloj, con semillas propias que no coinciden con el diario).
function generateSeededSudoku(seedText, targetClues = 37) {
    const rng = createSeededRng(String(seedText));
    const solutionGrid = new Array(81).fill(0);

    function fillGrid() {
        const { idx, candidates } = findBestEmptyCell(solutionGrid);
        if (idx === -1) return true;
        if (candidates.length === 0) return false;
        const ordered = shuffleWithRng(candidates, rng);
        for (const num of ordered) {
            solutionGrid[idx] = num;
            if (fillGrid()) return true;
            solutionGrid[idx] = 0;
        }
        return false;
    }

    fillGrid();

    const puzzleGrid = solutionGrid.slice();
    const indices = shuffleWithRng(Array.from({ length: 81 }, (_, i) => i), rng);
    let cluesLeft = 81;

    for (const idx of indices) {
        if (cluesLeft <= targetClues) break;
        const backup = puzzleGrid[idx];
        puzzleGrid[idx] = 0;
        const testCopy = puzzleGrid.slice();
        if (countSolutions(testCopy, 2) !== 1) {
            puzzleGrid[idx] = backup;
        } else {
            cluesLeft--;
        }
    }

    return {
        puzzle: puzzleGrid.join(''),
        solution: solutionGrid.join(''),
        difficulty: cluesLeft <= 37 ? 'media+' : 'media'
    };
}

function ensureSudokuSchema(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS sudoku_puzzles (
            day_number INTEGER PRIMARY KEY,
            date_str TEXT UNIQUE NOT NULL,
            puzzle TEXT NOT NULL,
            solution TEXT NOT NULL,
            difficulty TEXT DEFAULT 'media',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sudoku_progress (
            player_key TEXT NOT NULL,
            day_number INTEGER NOT NULL,
            board_state TEXT NOT NULL,
            hints_mask TEXT NOT NULL,
            hints_used INTEGER NOT NULL DEFAULT 0,
            completed INTEGER NOT NULL DEFAULT 0,
            completed_at TEXT,
            points_earned INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (player_key, day_number)
        );

        CREATE TABLE IF NOT EXISTS sudoku_ranking (
            player_key TEXT PRIMARY KEY,
            display_name TEXT NOT NULL,
            points INTEGER NOT NULL DEFAULT 0,
            solved_count INTEGER NOT NULL DEFAULT 0,
            hints_used INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sudoku_daily_first_solver (
            day_number INTEGER PRIMARY KEY,
            winner_player_key TEXT NOT NULL,
            winner_display_name TEXT NOT NULL,
            bonus_points INTEGER NOT NULL DEFAULT 20,
            awarded_at TEXT NOT NULL
        );
    `);
    ensurePlayerPointsTable(db);
}

function getDefaultDb() {
    if (defaultDb) return defaultDb;
    if (process.env.XARLIESARCADE_TEST === '1') {
        throw new Error('En tests debe inyectarse una instancia SQLite aislada.');
    }
    defaultDb = new Database(path.join(__dirname, '../arcade.db'));
    defaultDb.pragma('busy_timeout = 5000');
    ensureSudokuSchema(defaultDb);
    return defaultDb;
}

function resolveAccountId(db, username) {
    if (!username) return null;
    try {
        const hasUsers = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get();
        if (!hasUsers) return null;
        const row = db.prepare('SELECT account_id FROM users WHERE LOWER(TRIM(username)) = ?').get(username.toLowerCase());
        return row?.account_id ? String(row.account_id).trim() : null;
    } catch (_) {
        return null;
    }
}

function getAppPointsBalance(db, playerKey, accountId) {
    if (!playerKey || playerKey === 'anónimo' || playerKey === 'anonimo') return 0;
    if (accountId) {
        return Number(getAccountPointsSummary(db, accountId, 1)?.totalPoints || 0);
    }
    return Number(getPlayerPointsSummary(db, playerKey, 1)?.totalPoints || 0);
}

function normalizePlayer(rawName, socket) {
    const authUser = typeof socket?.data?.authenticatedUsername === 'string'
        ? socket.data.authenticatedUsername.trim()
        : '';
    const candidate = authUser || (typeof rawName === 'string' ? rawName.trim() : '');
    const displayName = candidate ? candidate.slice(0, 32) : 'Anónimo';
    const playerKey = displayName.toLowerCase();
    return {
        playerKey,
        displayName,
        isAnonymous: playerKey === 'anónimo' || playerKey === 'anonimo'
    };
}

function ensurePuzzleForDay(db, dayNumber, maxAllowedDay) {
    const day = Number(dayNumber);
    if (!Number.isSafeInteger(day) || day < 1 || day > maxAllowedDay) {
        return null;
    }
    let row = db.prepare('SELECT * FROM sudoku_puzzles WHERE day_number = ?').get(day);
    if (!row) {
        const generated = generateDailySudoku(day);
        const nowIso = new Date().toISOString();
        db.prepare(`
            INSERT OR IGNORE INTO sudoku_puzzles (day_number, date_str, puzzle, solution, difficulty, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(generated.dayNumber, generated.dateStr, generated.puzzle, generated.solution, generated.difficulty, nowIso);
        row = db.prepare('SELECT * FROM sudoku_puzzles WHERE day_number = ?').get(day);
    }
    return row;
}

function syncArchiveUpToToday(db, now = new Date()) {
    ensureSudokuSchema(db);
    const todayDay = getTodayDayNumber(now);
    const insert = db.prepare(`
        INSERT OR IGNORE INTO sudoku_puzzles (day_number, date_str, puzzle, solution, difficulty, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
    `);
    const existingRows = db.prepare('SELECT day_number FROM sudoku_puzzles WHERE day_number <= ?').all(todayDay);
    const existingSet = new Set(existingRows.map(r => r.day_number));
    const missing = [];
    for (let d = 1; d <= todayDay; d++) {
        if (!existingSet.has(d)) missing.push(d);
    }
    if (missing.length > 0) {
        const tx = db.transaction((days) => {
            const nowIso = new Date().toISOString();
            for (const d of days) {
                const g = generateDailySudoku(d);
                insert.run(g.dayNumber, g.dateStr, g.puzzle, g.solution, g.difficulty, nowIso);
            }
        });
        tx(missing);
    }
    return todayDay;
}

function sanitizeBoardString(raw, fallbackPuzzle) {
    if (typeof raw !== 'string' || raw.length !== 81) return fallbackPuzzle;
    let out = '';
    for (let i = 0; i < 81; i++) {
        const ch = raw[i];
        if (fallbackPuzzle[i] !== '0') {
            out += fallbackPuzzle[i];
        } else if (ch >= '1' && ch <= '9') {
            out += ch;
        } else {
            out += '0';
        }
    }
    return out;
}

/**
 * Selecciona una casilla vacía de la caja 3x3 menos poblada (empate al azar)
 * y devuelve su índice (0..80) y su valor correcto.
 */
function pickHintCell(boardStr, solutionStr, rng = Math.random) {
    const boxes = Array.from({ length: 9 }, (_, boxIdx) => ({
        boxIdx,
        populatedCount: 0,
        emptyIndices: [],
        incorrectIndices: []
    }));

    for (let idx = 0; idx < 81; idx++) {
        const r = Math.floor(idx / 9);
        const c = idx % 9;
        const boxIdx = Math.floor(r / 3) * 3 + Math.floor(c / 3);
        const ch = boardStr[idx];
        if (ch >= '1' && ch <= '9') {
            boxes[boxIdx].populatedCount++;
            if (ch !== solutionStr[idx]) {
                boxes[boxIdx].incorrectIndices.push(idx);
            }
        } else {
            boxes[boxIdx].emptyIndices.push(idx);
        }
    }

    const boxesWithEmpty = boxes.filter(b => b.emptyIndices.length > 0);
    if (boxesWithEmpty.length > 0) {
        const minPopulated = Math.min(...boxesWithEmpty.map(b => b.populatedCount));
        const leastPopulatedBoxes = boxesWithEmpty.filter(b => b.populatedCount === minPopulated);
        const chosenBox = leastPopulatedBoxes[Math.floor(rng() * leastPopulatedBoxes.length)];
        const chosenIdx = chosenBox.emptyIndices[Math.floor(rng() * chosenBox.emptyIndices.length)];
        return {
            index: chosenIdx,
            value: solutionStr[chosenIdx],
            boxIndex: chosenBox.boxIdx
        };
    }

    const boxesWithErrors = boxes.filter(b => b.incorrectIndices.length > 0);
    if (boxesWithErrors.length > 0) {
        const maxErrors = Math.max(...boxesWithErrors.map(b => b.incorrectIndices.length));
        const candidates = boxesWithErrors.filter(b => b.incorrectIndices.length === maxErrors);
        const chosenBox = candidates[Math.floor(rng() * candidates.length)];
        const chosenIdx = chosenBox.incorrectIndices[Math.floor(rng() * chosenBox.incorrectIndices.length)];
        return {
            index: chosenIdx,
            value: solutionStr[chosenIdx],
            boxIndex: chosenBox.boxIdx
        };
    }

    return null;
}

function upsertSudokuRanking(db, playerKey, displayName, { pointsDelta = 0, solvedDelta = 0, hintsDelta = 0 }) {
    if (!playerKey || playerKey === 'anónimo' || playerKey === 'anonimo') return 0;
    const nowIso = new Date().toISOString();
    db.prepare(`
        INSERT INTO sudoku_ranking (player_key, display_name, points, solved_count, hints_used, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(player_key) DO UPDATE SET
            display_name = excluded.display_name,
            points = sudoku_ranking.points + excluded.points,
            solved_count = sudoku_ranking.solved_count + excluded.solved_count,
            hints_used = sudoku_ranking.hints_used + excluded.hints_used,
            updated_at = excluded.updated_at
    `).run(playerKey, displayName, pointsDelta, solvedDelta, hintsDelta, nowIso);

    const row = db.prepare('SELECT points FROM sudoku_ranking WHERE player_key = ?').get(playerKey);
    return Number(row?.points || 0);
}

function getOrCreateProgress(db, playerKey, puzzleRow) {
    const existing = db.prepare('SELECT * FROM sudoku_progress WHERE player_key = ? AND day_number = ?')
        .get(playerKey, puzzleRow.day_number);
    if (existing) return existing;

    const nowIso = new Date().toISOString();
    const emptyHintsMask = '0'.repeat(81);
    db.prepare(`
        INSERT INTO sudoku_progress
            (player_key, day_number, board_state, hints_mask, hints_used, completed, completed_at, points_earned, updated_at)
        VALUES (?, ?, ?, ?, 0, 0, NULL, 0, ?)
    `).run(playerKey, puzzleRow.day_number, puzzleRow.puzzle, emptyHintsMask, nowIso);

    return db.prepare('SELECT * FROM sudoku_progress WHERE player_key = ? AND day_number = ?')
        .get(playerKey, puzzleRow.day_number);
}

function buildArchiveList(db, playerKey, todayDay) {
    const puzzles = db.prepare(`
        SELECT day_number, date_str, difficulty
        FROM sudoku_puzzles
        WHERE day_number <= ?
        ORDER BY day_number DESC
    `).all(todayDay);

    const progressRows = db.prepare(`
        SELECT day_number, completed, hints_used
        FROM sudoku_progress
        WHERE player_key = ? AND day_number <= ?
    `).all(playerKey, todayDay);

    const progMap = new Map(progressRows.map(r => [r.day_number, r]));
    return puzzles.map(p => {
        const pr = progMap.get(p.day_number);
        return {
            dayNumber: p.day_number,
            dateStr: p.date_str,
            difficulty: p.difficulty,
            isToday: p.day_number === todayDay,
            completed: Boolean(pr?.completed),
            hintsUsed: Number(pr?.hints_used || 0)
        };
    });
}

function createSudokuController(options = {}) {
    const getDatabase = options.getDb || getDefaultDb;
    const getNow = options.now || (() => new Date());
    const rng = options.rng || Math.random;

    function handleSocket(io, socket) {
        socket.on('sudoku_action', (action) => {
            if (!action || typeof action !== 'object' || Array.isArray(action)) return;
            const type = typeof action.type === 'string' ? action.type : '';
            if (!type) return;

            let db;
            try {
                db = getDatabase();
            } catch (err) {
                return socket.emit('sudoku_error', err.message || 'Base de datos no disponible.');
            }

            const todayDay = syncArchiveUpToToday(db, getNow());
            const { playerKey, displayName, isAnonymous } = normalizePlayer(action.playerName, socket);
            const accountId = isAnonymous ? null : resolveAccountId(db, playerKey);
            // Pistas, xarcoins y ranking: solo con sesión verificada.
            const isVerified = typeof socket.data?.authenticatedUsername === 'string' &&
                socket.data.authenticatedUsername.trim().length > 0;
            const GUEST_NOTE = 'Regístrate o inicia sesión para guardar tu victoria, tus xarcoins y aparecer en el ranking.';

            if (type === 'loadDay') {
                const requestedDay = action.dayNumber == null ? todayDay : Number(action.dayNumber);
                if (!Number.isSafeInteger(requestedDay) || requestedDay < 1) {
                    return socket.emit('sudoku_error', 'Número de Sudoku no válido.');
                }
                if (requestedDay > todayDay) {
                    return socket.emit('sudoku_error', 'No se puede acceder a sudokus futuros.');
                }

                const puzzleRow = ensurePuzzleForDay(db, requestedDay, todayDay);
                if (!puzzleRow) {
                    return socket.emit('sudoku_error', 'Sudoku no encontrado.');
                }

                const progress = getOrCreateProgress(db, playerKey, puzzleRow);
                const appPoints = getAppPointsBalance(db, playerKey, accountId);
                const archive = buildArchiveList(db, playerKey, todayDay);

                return socket.emit('sudoku_state', {
                    dayNumber: puzzleRow.day_number,
                    dateStr: puzzleRow.date_str,
                    todayDayNumber: todayDay,
                    isToday: puzzleRow.day_number === todayDay,
                    difficulty: puzzleRow.difficulty,
                    puzzle: puzzleRow.puzzle,
                    boardState: progress.board_state,
                    hintsMask: progress.hints_mask,
                    hintsUsed: progress.hints_used,
                    completed: Boolean(progress.completed),
                    pointsEarned: progress.points_earned,
                    playerPoints: appPoints,
                    archive
                });
            }

            if (type === 'saveProgress') {
                const dayNumber = Number(action.dayNumber);
                if (!Number.isSafeInteger(dayNumber) || dayNumber < 1 || dayNumber > todayDay) return;
                const puzzleRow = ensurePuzzleForDay(db, dayNumber, todayDay);
                if (!puzzleRow) return;
                const progress = getOrCreateProgress(db, playerKey, puzzleRow);
                if (progress.completed) return;

                const cleanBoard = sanitizeBoardString(action.boardState, puzzleRow.puzzle);
                const chars = cleanBoard.split('');
                for (let i = 0; i < 81; i++) {
                    if (progress.hints_mask[i] === '1') {
                        chars[i] = puzzleRow.solution[i];
                    }
                }
                db.prepare(`
                    UPDATE sudoku_progress
                    SET board_state = ?, updated_at = ?
                    WHERE player_key = ? AND day_number = ?
                `).run(chars.join(''), new Date().toISOString(), playerKey, dayNumber);
                return;
            }

            if (type === 'useHint') {
                const dayNumber = Number(action.dayNumber);
                if (!Number.isSafeInteger(dayNumber) || dayNumber < 1 || dayNumber > todayDay) {
                    return socket.emit('sudoku_error', 'No se puede pedir pista en un sudoku futuro o inválido.');
                }
                if (!isVerified) {
                    return socket.emit('sudoku_error', 'Regístrate o inicia sesión para usar pistas.');
                }
                if (isAnonymous) {
                    return socket.emit('sudoku_error', 'Escribe tu nombre antes de usar pistas.');
                }

                const currentAppPoints = getAppPointsBalance(db, playerKey, accountId);
                if (currentAppPoints < HINT_COST_POINTS) {
                    return socket.emit('sudoku_error', `Necesitas al menos ${HINT_COST_POINTS} xarcoins para usar una pista (tienes ${currentAppPoints}).`);
                }

                const puzzleRow = ensurePuzzleForDay(db, dayNumber, todayDay);
                if (!puzzleRow) return socket.emit('sudoku_error', 'Sudoku no encontrado.');

                const progress = getOrCreateProgress(db, playerKey, puzzleRow);
                if (progress.completed) {
                    return socket.emit('sudoku_error', 'Este Sudoku ya está completado.');
                }

                const currentBoard = sanitizeBoardString(action.boardState || progress.board_state, puzzleRow.puzzle);
                const hint = pickHintCell(currentBoard, puzzleRow.solution, rng);
                if (!hint) {
                    return socket.emit('sudoku_error', 'No quedan casillas disponibles para dar pista.');
                }

                const nextBoardChars = currentBoard.split('');
                nextBoardChars[hint.index] = hint.value;
                const nextBoard = nextBoardChars.join('');

                const nextHintsMaskChars = progress.hints_mask.split('');
                nextHintsMaskChars[hint.index] = '1';
                const nextHintsMask = nextHintsMaskChars.join('');

                const nextHintsUsed = Number(progress.hints_used || 0) + 1;
                const nowIso = new Date().toISOString();

                const tx = db.transaction(() => {
                    db.prepare(`
                        UPDATE sudoku_progress
                        SET board_state = ?, hints_mask = ?, hints_used = ?, updated_at = ?
                        WHERE player_key = ? AND day_number = ?
                    `).run(nextBoard, nextHintsMask, nextHintsUsed, nowIso, playerKey, dayNumber);

                    upsertSudokuRanking(db, playerKey, displayName, {
                        pointsDelta: -HINT_COST_POINTS,
                        hintsDelta: 1
                    });

                    return awardPlayerPoints(db, {
                        player: playerKey,
                        accountId,
                        points: -HINT_COST_POINTS,
                        source: 'tienda',
                        room: 'sudoku',
                        reason: `Pista Sudoku Diario #${dayNumber}`
                    });
                });

                const awardRes = tx();
                if (io && typeof io.emit === 'function') {
                    io.emit('points:updated', {
                        player: playerKey,
                        totalPoints: awardRes.totalPoints,
                        entry: awardRes.entry
                    });
                }

                return socket.emit('sudoku_hint_result', {
                    dayNumber,
                    index: hint.index,
                    value: hint.value,
                    boxIndex: hint.boxIndex,
                    cost: HINT_COST_POINTS,
                    boardState: nextBoard,
                    hintsMask: nextHintsMask,
                    hintsUsed: nextHintsUsed,
                    playerPoints: awardRes.totalPoints
                });
            }

            if (type === 'submitSolution') {
                const dayNumber = Number(action.dayNumber);
                if (!Number.isSafeInteger(dayNumber) || dayNumber < 1 || dayNumber > todayDay) {
                    return socket.emit('sudoku_error', 'No se puede enviar un sudoku futuro o inválido.');
                }
                if (isAnonymous || !isVerified) {
                    return socket.emit('sudoku_error', GUEST_NOTE);
                }

                const puzzleRow = ensurePuzzleForDay(db, dayNumber, todayDay);
                if (!puzzleRow) return socket.emit('sudoku_error', 'Sudoku no encontrado.');

                const progress = getOrCreateProgress(db, playerKey, puzzleRow);
                if (progress.completed) {
                    return socket.emit('sudoku_error', 'Ya habías completado este Sudoku anteriormente.');
                }

                const submitted = sanitizeBoardString(action.boardState, puzzleRow.puzzle);
                if (submitted.includes('0')) {
                    return socket.emit('sudoku_error', 'Aún quedan casillas vacías por rellenar.');
                }
                if (submitted !== puzzleRow.solution) {
                    return socket.emit('sudoku_error', 'Hay algún número incorrecto. ¡Revisa filas, columnas y cajas 3×3!');
                }

                const nowIso = new Date().toISOString();
                const isPastDay = dayNumber < todayDay;
                const tx = db.transaction(() => {
                    // Marcar como completado primero: si otra petición ya lo
                    // hizo, no se paga dos veces.
                    const marked = db.prepare(`
                        UPDATE sudoku_progress
                        SET board_state = ?, completed = 1, completed_at = ?, updated_at = ?
                        WHERE player_key = ? AND day_number = ? AND completed = 0
                    `).run(submitted, nowIso, nowIso, playerKey, dayNumber);
                    if (marked.changes === 0) return null;

                    const firstDailyBonus = !isPastDay && db.prepare(`
                        INSERT OR IGNORE INTO sudoku_daily_first_solver
                            (day_number, winner_player_key, winner_display_name, bonus_points, awarded_at)
                        VALUES (?, ?, ?, ?, ?)
                    `).run(dayNumber, playerKey, displayName, FIRST_SOLVER_BONUS_POINTS, nowIso).changes > 0;

                    const totalAwarded = isPastDay
                        ? PAST_COMPLETE_REWARD_POINTS
                        : COMPLETE_REWARD_POINTS + (firstDailyBonus ? FIRST_SOLVER_BONUS_POINTS : 0);

                    db.prepare(`
                        UPDATE sudoku_progress SET points_earned = ? WHERE player_key = ? AND day_number = ?
                    `).run(totalAwarded, playerKey, dayNumber);

                    upsertSudokuRanking(db, playerKey, displayName, {
                        pointsDelta: totalAwarded,
                        solvedDelta: 1
                    });

                    const pointsAwardRes = awardPlayerPoints(db, {
                        player: playerKey,
                        accountId,
                        points: totalAwarded,
                        source: 'juego',
                        room: 'sudoku',
                        reason: firstDailyBonus
                            ? `Sudoku Diario #${dayNumber} completado (+20 1.º del día)`
                            : isPastDay
                                ? `Sudoku Diario #${dayNumber} completado (día pasado)`
                                : `Sudoku Diario #${dayNumber} completado`
                    });

                    // Extra por rango (Habitual ×1.25, Whitelist ×1.5).
                    const rankBonus = addRankBonus(db, {
                        accountId, player: playerKey, basePoints: totalAwarded, room: 'sudoku'
                    });
                    if (rankBonus) pointsAwardRes.totalPoints += rankBonus.points;

                    return { totalAwarded, firstDailyBonus, pointsAwardRes, rankBonus };
                });

                const claimed = tx.immediate();
                if (!claimed) {
                    return socket.emit('sudoku_error', 'Ya habías completado este Sudoku anteriormente.');
                }
                const { totalAwarded, firstDailyBonus, pointsAwardRes, rankBonus } = claimed;
                if (rankBonus) publishRankBonus(getDefaultNotificationCenter(), rankBonus, { accountId, game: 'sudoku' });
                if (io && typeof io.emit === 'function') {
                    io.emit('points:updated', {
                        player: playerKey,
                        totalPoints: pointsAwardRes.totalPoints,
                        entry: pointsAwardRes.entry
                    });
                }
                try {
                    notifyPointsAwarded(getDefaultNotificationCenter(), {
                        entry: pointsAwardRes.entry,
                        accountId,
                        game: 'sudoku',
                        type: firstDailyBonus ? 'reward' : 'points',
                        summary: firstDailyBonus ? '🥇 1.º Sudoku' : '',
                        description: firstDailyBonus
                            ? `Has resuelto el Sudoku Diario #${dayNumber} antes que nadie: ${COMPLETE_REWARD_POINTS} xarcoins por completarlo + ${FIRST_SOLVER_BONUS_POINTS} de bonificación = ${totalAwarded} xarcoins.`
                            : `Has recibido ${totalAwarded} xarcoins por completar el Sudoku Diario #${dayNumber}${isPastDay ? ' (día pasado)' : ''}.`
                    });
                } catch (_) {}
                const archive = buildArchiveList(db, playerKey, todayDay);

                return socket.emit('sudoku_complete_result', {
                    dayNumber,
                    pointsAwarded: totalAwarded + (rankBonus ? rankBonus.points : 0),
                    firstDailyBonus,
                    pastDay: isPastDay,
                    playerPoints: pointsAwardRes.totalPoints,
                    archive
                });
            }

            if (type === 'getRanking') {
                const rows = db.prepare(`
                    SELECT display_name AS name, points AS pts, solved_count AS solved, hints_used AS hints
                    FROM sudoku_ranking
                    ORDER BY points DESC, solved_count DESC, display_name ASC
                    LIMIT 25
                `).all();
                return socket.emit('sudokuRankingData', rows);
            }

            if (type === 'resetRanking') {
                if (!isSocketAdmin(socket)) {
                    return socket.emit('sudoku_error', 'No tienes permisos para reiniciar el ranking de Sudoku.');
                }
                db.prepare('DELETE FROM sudoku_ranking').run();
                return socket.emit('sudokuRankingData', []);
            }
        });
    }

    function init() {
        const db = getDatabase();
        syncArchiveUpToToday(db, getNow());
    }

    return {
        init,
        handleSocket,
        ensureSudokuSchema,
        generateDailySudoku,
        pickHintCell,
        getTodayDayNumber,
        getDateStrForDayNumber,
        syncArchiveUpToToday,
        COMPLETE_REWARD_POINTS,
    PAST_COMPLETE_REWARD_POINTS,
        HINT_COST_POINTS
    };
}

const defaultController = createSudokuController();

module.exports = {
    init: defaultController.init,
    handleSocket: defaultController.handleSocket,
    createSudokuController,
    ensureSudokuSchema,
    generateDailySudoku,
    generateSeededSudoku,
    pickHintCell,
    getTodayDayNumber,
    getDateStrForDayNumber,
    COMPLETE_REWARD_POINTS,
    PAST_COMPLETE_REWARD_POINTS,
    HINT_COST_POINTS
};
