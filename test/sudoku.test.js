'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const Database = require('better-sqlite3');

const {
    createSudokuController,
    ensureSudokuSchema,
    generateDailySudoku,
    pickHintCell
} = require('../games/sudoku');

function createTestHarness(fixedDateStr = '2026-12-01T12:00:00Z') {
    const db = new Database(':memory:');
    ensureSudokuSchema(db);
    const controller = createSudokuController({
        getDb: () => db,
        now: () => new Date(fixedDateStr)
    });
    controller.init();

    function connectPlayer(username = 'carlos', authenticated = true) {
        const socket = new EventEmitter();
        socket.id = 'sock_' + Math.random().toString(36).slice(2, 8);
        socket.data = authenticated ? { authenticatedUsername: username } : {};
        const events = [];
        const origEmit = socket.emit.bind(socket);
        socket.emit = (event, payload) => {
            events.push({ event, payload });
            return origEmit(event, payload);
        };
        controller.handleSocket({}, socket);
        return {
            socket,
            events,
            lastEvent(name) {
                for (let i = events.length - 1; i >= 0; i--) {
                    if (events[i].event === name) return events[i].payload;
                }
                return null;
            }
        };
    }

    return { db, controller, connectPlayer };
}

test('genera sudokus diarios deterministas con solución única de 81 dígitos', () => {
    const a = generateDailySudoku(3);
    const b = generateDailySudoku(3);

    assert.equal(a.puzzle, b.puzzle);
    assert.equal(a.solution, b.solution);
    assert.equal(a.puzzle.length, 81);
    assert.equal(a.solution.length, 81);
    assert.ok(!a.solution.includes('0'));

    for (let i = 0; i < 81; i++) {
        if (a.puzzle[i] !== '0') {
            assert.equal(a.puzzle[i], a.solution[i]);
        }
    }
});

test('permite acceder a sudokus previos pero bloquea estrictamente sudokus futuros', () => {
    const { db, connectPlayer } = createTestHarness('2026-12-01T12:00:00Z');
    try {
        const player = connectPlayer('ikea');

        // Cargar hoy (Día #7: 2026-12-01)
        player.socket.emit('sudoku_action', { type: 'loadDay', playerName: 'ikea' });
        const todayState = player.lastEvent('sudoku_state');
        assert.ok(todayState);
        assert.equal(todayState.dayNumber, 7);
        assert.equal(todayState.archive.length, 7);

        // Cargar un día previo (#2)
        player.socket.emit('sudoku_action', { type: 'loadDay', dayNumber: 2, playerName: 'ikea' });
        const pastState = player.lastEvent('sudoku_state');
        assert.equal(pastState.dayNumber, 2);
        assert.equal(pastState.isToday, false);

        // Intentar acceder a un día futuro (#8)
        player.socket.emit('sudoku_action', { type: 'loadDay', dayNumber: 8, playerName: 'ikea' });
        const err = player.lastEvent('sudoku_error');
        assert.match(err, /futuros/i);
    } finally {
        db.close();
    }
});

test('la pista elige la caja 3x3 menos poblada, resuelve empates al azar y descuenta 2 puntos', () => {
    // Caja 0 (arriba izquierda) tiene 0 números; las cajas 1..8 tienen 1 número cada una
    const solution =
        '534678912' +
        '672195348' +
        '198342567' +
        '859761423' +
        '426853791' +
        '713924856' +
        '961537284' +
        '287419635' +
        '345286179';

    const board =
        '000' + '600' + '900' +
        '000' + '000' + '000' +
        '000' + '000' + '000' +
        '800' + '700' + '400' +
        '000' + '000' + '000' +
        '000' + '000' + '000' +
        '900' + '500' + '200' +
        '000' + '000' + '000' +
        '000' + '000' + '000';

    const hint = pickHintCell(board, solution, () => 0.25);
    assert.equal(hint.boxIndex, 0, 'Debe elegir la caja 3x3 #0 por ser la menos poblada');
    assert.equal(hint.value, solution[hint.index]);

    // Empate entre caja 0 y caja 1 (ambas con 0 números)
    const tieBoard =
        '000' + '000' + '900' +
        '000' + '000' + '000' +
        '000' + '000' + '000' +
        '800' + '700' + '400' +
        '000' + '000' + '000' +
        '000' + '000' + '000' +
        '900' + '500' + '200' +
        '000' + '000' + '000' +
        '000' + '000' + '000';

    const tieHintLow = pickHintCell(tieBoard, solution, () => 0.1);
    const tieHintHigh = pickHintCell(tieBoard, solution, () => 0.9);
    assert.equal(tieHintLow.boxIndex, 0);
    assert.equal(tieHintHigh.boxIndex, 1);

    // Flujo completo por socket: pista (-2 pts) y victoria (+20 pts) -> saldo neto +18 pts
    const { db, connectPlayer } = createTestHarness('2026-12-01T12:00:00Z');
    try {
        const player = connectPlayer('carlos');
        player.socket.emit('sudoku_action', { type: 'loadDay', dayNumber: 1, playerName: 'carlos' });

        player.socket.emit('sudoku_action', { type: 'useHint', dayNumber: 1, playerName: 'carlos' });
        const hintRes = player.lastEvent('sudoku_hint_result');
        assert.equal(hintRes.cost, 2);
        assert.equal(hintRes.playerPoints, -2);

        const row = db.prepare('SELECT solution FROM sudoku_puzzles WHERE day_number = 1').get();
        player.socket.emit('sudoku_action', {
            type: 'submitSolution',
            dayNumber: 1,
            boardState: row.solution,
            playerName: 'carlos'
        });

        const winRes = player.lastEvent('sudoku_complete_result');
        assert.equal(winRes.pointsAwarded, 20);
        assert.equal(winRes.playerPoints, 18);

        // Reenviar el mismo sudoku resuelto no vuelve a otorgar puntos
        player.socket.emit('sudoku_action', {
            type: 'submitSolution',
            dayNumber: 1,
            boardState: row.solution,
            playerName: 'carlos'
        });
        assert.match(player.lastEvent('sudoku_error'), /completado/i);
    } finally {
        db.close();
    }
});

test('ranking ordena jugadores por puntos y solo admin puede reiniciarlo', () => {
    const { db, connectPlayer } = createTestHarness('2026-12-01T12:00:00Z');
    try {
        const user = connectPlayer('ikea', true);
        const admin = connectPlayer('xarlie', true);
        const sol = db.prepare('SELECT solution FROM sudoku_puzzles WHERE day_number = 1').get().solution;

        user.socket.emit('sudoku_action', { type: 'submitSolution', dayNumber: 1, boardState: sol, playerName: 'ikea' });
        user.socket.emit('sudoku_action', { type: 'getRanking' });
        const ranking = user.lastEvent('sudokuRankingData');
        assert.equal(ranking[0].name, 'ikea');
        assert.equal(ranking[0].pts, 20);

        // Usuario normal no puede borrar ranking
        user.socket.emit('sudoku_action', { type: 'resetRanking' });
        assert.match(user.lastEvent('sudoku_error'), /permisos/i);

        // Admin sí puede borrar ranking
        admin.socket.emit('sudoku_action', { type: 'resetRanking' });
        assert.deepEqual(admin.lastEvent('sudokuRankingData'), []);
    } finally {
        db.close();
    }
});
