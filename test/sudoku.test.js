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
const { awardPlayerPoints } = require('../lib/playerPoints');

function createTestHarness(fixedDateStr = '2026-12-01T12:00:00Z') {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (
            username TEXT PRIMARY KEY,
            account_id TEXT UNIQUE
        );
        INSERT INTO users VALUES ('carlos', 'acc-carlos');
        INSERT INTO users VALUES ('ikea', 'acc-ikea');
        INSERT INTO users VALUES ('xarlie', 'acc-xarlie');
    `);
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

        player.socket.emit('sudoku_action', { type: 'loadDay', playerName: 'ikea' });
        const todayState = player.lastEvent('sudoku_state');
        assert.ok(todayState);
        assert.equal(todayState.dayNumber, 7);
        assert.equal(todayState.archive.length, 7);

        player.socket.emit('sudoku_action', { type: 'loadDay', dayNumber: 2, playerName: 'ikea' });
        const pastState = player.lastEvent('sudoku_state');
        assert.equal(pastState.dayNumber, 2);
        assert.equal(pastState.isToday, false);

        player.socket.emit('sudoku_action', { type: 'loadDay', dayNumber: 8, playerName: 'ikea' });
        const err = player.lastEvent('sudoku_error');
        assert.match(err, /futuros/i);
    } finally {
        db.close();
    }
});

test('pistas usan puntos reales de la aplicación (-2 pts), eligen caja 3x3 menos poblada y completar hoy suma +20 pts y un día pasado +5', () => {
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
    assert.equal(hint.boxIndex, 0);
    assert.equal(hint.value, solution[hint.index]);

    const { db, connectPlayer } = createTestHarness('2026-12-01T12:00:00Z');
    try {
        const player = connectPlayer('carlos');

        // Sin puntos en la aplicación no deja gastar 2 puntos en pista
        player.socket.emit('sudoku_action', { type: 'loadDay', dayNumber: 7, playerName: 'carlos' });
        player.socket.emit('sudoku_action', { type: 'useHint', dayNumber: 7, playerName: 'carlos' });
        assert.match(player.lastEvent('sudoku_error'), /al menos 2 xarcoins/i);

        // Con 10 puntos en player_points de la cuenta
        awardPlayerPoints(db, { player: 'carlos', accountId: 'acc-carlos', points: 10, source: 'juego' });

        player.socket.emit('sudoku_action', { type: 'useHint', dayNumber: 7, playerName: 'carlos' });
        const hintRes = player.lastEvent('sudoku_hint_result');
        assert.equal(hintRes.cost, 2);
        assert.equal(hintRes.playerPoints, 8);

        const row = db.prepare('SELECT solution FROM sudoku_puzzles WHERE day_number = 7').get();
        player.socket.emit('sudoku_action', {
            type: 'submitSolution',
            dayNumber: 7,
            boardState: row.solution,
            playerName: 'carlos'
        });

        const winRes = player.lastEvent('sudoku_complete_result');
        assert.equal(winRes.pointsAwarded, 40);
        assert.equal(winRes.firstDailyBonus, true);
        assert.equal(winRes.playerPoints, 48);

        // Verificar que los movimientos están en player_points vinculados a acc-carlos
        const appSum = db.prepare("SELECT SUM(points) AS total FROM player_points WHERE account_id = 'acc-carlos'").get().total;
        assert.equal(appSum, 48);

        // Un segundo jugador en el mismo día recibe solo los 20 pts base (sin bonus de 1.º del día)
        const secondPlayer = connectPlayer('ana');
        secondPlayer.socket.emit('sudoku_action', { type: 'loadDay', dayNumber: 7, playerName: 'ana' });
        secondPlayer.socket.emit('sudoku_action', {
            type: 'submitSolution',
            dayNumber: 7,
            boardState: row.solution,
            playerName: 'ana'
        });
        const secondWin = secondPlayer.lastEvent('sudoku_complete_result');
        assert.equal(secondWin.pointsAwarded, 20);
        assert.equal(secondWin.firstDailyBonus, false);

        // Un día pasado da 5 puntos y nunca la bonificación de 1.º del día.
        const pastSol = db.prepare('SELECT solution FROM sudoku_puzzles WHERE day_number = 1').get().solution;
        secondPlayer.socket.emit('sudoku_action', { type: 'loadDay', dayNumber: 1, playerName: 'ana' });
        secondPlayer.socket.emit('sudoku_action', { type: 'submitSolution', dayNumber: 1, boardState: pastSol, playerName: 'ana' });
        const pastWin = secondPlayer.lastEvent('sudoku_complete_result');
        assert.equal(pastWin.dayNumber, 1);
        assert.equal(pastWin.pointsAwarded, 5);
        assert.equal(pastWin.firstDailyBonus, false);
        assert.equal(pastWin.pastDay, true);

        // Repetirlo no vuelve a pagar.
        secondPlayer.socket.emit('sudoku_action', { type: 'submitSolution', dayNumber: 1, boardState: pastSol, playerName: 'ana' });
        assert.match(secondPlayer.lastEvent('sudoku_error'), /Ya habías completado/);
    } finally {
        db.close();
    }
});

test('ranking ordena jugadores por puntos y solo admin puede reiniciarlo', () => {
    const { db, connectPlayer } = createTestHarness('2026-12-01T12:00:00Z');
    try {
        const user = connectPlayer('ikea', true);
        const admin = connectPlayer('xarlie', true);
        const sol = db.prepare('SELECT solution FROM sudoku_puzzles WHERE day_number = 7').get().solution;

        user.socket.emit('sudoku_action', { type: 'submitSolution', dayNumber: 7, boardState: sol, playerName: 'ikea' });
        user.socket.emit('sudoku_action', { type: 'getRanking' });
        const ranking = user.lastEvent('sudokuRankingData');
        assert.equal(ranking[0].name, 'ikea');
        assert.equal(ranking[0].pts, 40);

        user.socket.emit('sudoku_action', { type: 'resetRanking' });
        assert.match(user.lastEvent('sudoku_error'), /permisos/i);

        admin.socket.emit('sudoku_action', { type: 'resetRanking' });
        assert.deepEqual(admin.lastEvent('sudokuRankingData'), []);
    } finally {
        db.close();
    }
});
