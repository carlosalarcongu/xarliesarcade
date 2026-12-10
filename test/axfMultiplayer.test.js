'use strict';

// A-X-F · etapas 4-5: salas, privacidad, control del anfitrión, UNIMÓVIL,
// práctica, reconexión, Xarcoins y revancha, con un servidor Socket.IO real
// y una SQLite temporal (nunca arcade.db).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const NativeDatabase = require('better-sqlite3');

const {
    startAxfServer,
    tick,
    join,
    joinError,
    rejoin,
    act,
    state,
    databasePath
} = require('./helpers/axfTestServer');

const rewardsDbEnabled = () => process.env.XARLIESARCADE_TEST !== '1';

let server;
test.before(async () => { server = await startAxfServer(); });
test.after(async () => { await server.close(); });

async function setupRoom(count, prefix) {
    const clients = [];
    const sessions = [];
    for (let i = 0; i < count; i += 1) {
        const client = await server.connect(`${prefix}${i}`);
        const session = await join(client, `${prefix}${i}`, i === 0 ? 'NEW' : sessions[0].roomId);
        clients.push(client);
        sessions.push(session);
    }
    return { clients, sessions, roomId: sessions[0].roomId, host: clients[0] };
}

function roomOf(setup) {
    return server.game._rooms[setup.roomId];
}

function clientOf(setup, playerId) {
    return setup.clients[setup.sessions.findIndex(session => session.playerId === playerId)];
}

async function ok(client, payload) {
    const reply = await act(client, payload);
    assert.equal(reply.ok, true, `${payload.type}: ${reply.error}`);
    return reply;
}

// Comienza el turno y devuelve { protagonistId, note } (la nota, leída del
// servidor para poder comprobar que no se filtra).
async function beginTurn(setup) {
    await ok(setup.host, { type: 'startTurn' });
    const turn = roomOf(setup).game.turns[roomOf(setup).game.index];
    return { protagonistId: turn.protagonistId, note: turn.note };
}

// --- Salas y configuración ------------------------------------------------------------

test('crear sala, configurar categoría, LIBRE validada, rondas y modalidad (solo el anfitrión)', async () => {
    const setup = await setupRoom(2, 'cfg');
    const guest = setup.clients[1];

    let snapshot = await state(setup.host);
    assert.equal(snapshot.phase, 'LOBBY');
    assert.equal(snapshot.settings.mode, 'multi');
    assert.equal(snapshot.settings.rounds, 2);
    assert.equal(snapshot.options.categories.length, 15);
    assert.equal(snapshot.rewarded, true);

    assert.equal((await act(guest, { type: 'settings', settings: { rounds: 3 } })).code, 'not_host');
    await ok(setup.host, { type: 'settings', settings: { rounds: 3, categoryId: 'musica' } });
    snapshot = await state(guest);
    assert.equal(snapshot.settings.rounds, 3);
    assert.equal(snapshot.settings.category.label, 'Música');

    for (const bad of [{ rounds: 0 }, { rounds: 6 }, { mode: 'otro' }, { categoryId: 'nada' },
        { categoryId: 'libre', freeText: '<script>' }, { categoryId: 'libre', freeText: 'x' }]) {
        assert.equal((await act(setup.host, { type: 'settings', settings: bad })).ok, false, JSON.stringify(bad));
    }
    await ok(setup.host, { type: 'settings', settings: { categoryId: 'libre', freeText: '  Series   de culto ' } });
    snapshot = await state(guest);
    assert.deepEqual(snapshot.settings.category, { id: 'libre', label: 'Series de culto', emoji: '✍️', free: true });

    // UNIMÓVIL exige que el anfitrión esté solo en la sala.
    assert.equal((await act(setup.host, { type: 'settings', settings: { mode: 'unimovil' } })).code, 'unimovil_alone');
});

test('acciones manipuladas o desconocidas se rechazan', async () => {
    const setup = await setupRoom(2, 'bad');
    for (const payload of [null, [], 'start', { type: 'nada' }, { type: '__proto__' }, { type: 'constructor' }]) {
        const reply = await act(setup.host, payload);
        assert.equal(reply.ok, false, JSON.stringify(payload));
    }
    // Un cliente sin sala no puede actuar.
    const stranger = await server.connect('extraño');
    assert.equal((await act(stranger, { type: 'start' })).code, 'no_session');
    assert.equal((await act(setup.clients[1], { type: 'start' })).code, 'not_host');
    // Mensajes enormes y ráfagas se cortan.
    assert.equal((await act(setup.host, { type: 'settings', settings: { categoryId: 'libre', freeText: 'x'.repeat(5000) } })).code, 'invalid');
    const burst = await Promise.all(Array.from({ length: 100 }, () => act(setup.clients[1], { type: 'start' })));
    assert.ok(burst.some(reply => reply.code === 'rate'));
});

// --- Multijugador: privacidad y control manual -------------------------------------------

test('multijugador: la nota solo llega al protagonista y las predicciones a nadie hasta revelar', async () => {
    const setup = await setupRoom(3, 'priv');
    await ok(setup.host, { type: 'start' });
    let snapshot = await state(setup.host);
    assert.equal(snapshot.phase, 'PLAYING');
    assert.equal(snapshot.game.phase, 'WAITING');
    assert.equal(snapshot.game.totalTurns, 6);

    // Solo el anfitrión comienza el turno.
    assert.equal((await act(setup.clients[1], { type: 'startTurn' })).code, 'not_host');
    const marks = setup.clients.map(client => client.mark());
    const { protagonistId, note } = await beginTurn(setup);
    await tick(80);

    const protagonist = clientOf(setup, protagonistId);
    const others = setup.clients.filter(client => client !== protagonist);
    const mine = await state(protagonist);
    assert.equal(mine.game.turn.note, note);
    assert.equal(mine.game.turn.isProtagonist, true);
    for (const client of others) {
        const view = await state(client);
        assert.equal(view.game.turn.note, null);
        assert.equal(view.game.turn.mustPredict, true);
    }
    // Ninguna difusión a los demás llevó la nota.
    for (const client of others) {
        const seen = client.eventsSince(marks[setup.clients.indexOf(client)], 'axf:state')
            .map(payload => payload.game?.turn?.note);
        assert.ok(seen.every(value => value === null || value === undefined), 'la nota no se filtra');
    }

    // El protagonista no predice; los demás una vez, sin poder cambiarla.
    assert.equal((await act(protagonist, { type: 'predict', value: 5 })).code, 'forbidden');
    await ok(others[0], { type: 'predict', value: note });
    assert.equal((await act(others[0], { type: 'predict', value: 1 })).code, 'duplicate');
    assert.equal((await act(others[1], { type: 'predict', value: 11 })).code, 'value');
    // Ni suplantando a otro jugador.
    await ok(others[1], { type: 'predict', value: 2, playerId: setup.sessions[0].playerId });
    assert.equal(roomOf(setup).game.turns[0].predictions.get(setup.sessions[setup.clients.indexOf(others[1])].playerId), 2);

    // Antes de revelar nadie ve las predicciones ajenas ni el anfitrión.
    const hostView = await state(setup.host);
    assert.equal(hostView.game.turn.progress.answered, 2);
    assert.equal(hostView.game.result, null);
    const otherView = JSON.stringify(await state(others[1]));
    assert.doesNotMatch(otherView, /"predictions"/);

    // Revelar no ocurre solo; lo hace el anfitrión.
    await tick(100);
    assert.equal(roomOf(setup).game.phase, 'GUESSING');
    assert.equal((await act(setup.clients.find(c => c !== setup.host), { type: 'reveal' })).code, 'not_host');
    await ok(setup.host, { type: 'reveal' });
    const revealed = await state(others[1]);
    assert.equal(revealed.game.result.note, note);
    assert.equal(revealed.game.result.predictions.length, 2);
    assert.equal(revealed.game.result.mean, (note + 2) / 2);
    assert.equal(roomOf(setup).game.phase, 'REVEAL', 'no avanza solo');
    await ok(setup.host, { type: 'next' });
    assert.equal((await state(setup.host)).game.phase, 'WAITING');
});

test('no hay temporizadores de juego en el módulo', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'games', 'axf.js'), 'utf8');
    const timerKeys = [...source.matchAll(/setTimer\(room, '(\w+)'/g)].map(match => match[1]);
    assert.deepEqual([...new Set(timerKeys)].sort(), ['empty', 'host'], 'solo limpieza de salas y cargo de anfitrión');
    const engine = fs.readFileSync(path.join(__dirname, '..', 'lib', 'axf', 'engine.js'), 'utf8');
    assert.doesNotMatch(engine, /setTimeout|setInterval|Date\.now/);
});

// --- Reconexión ---------------------------------------------------------------------------

test('reconexión: conserva plaza, turno, nota y predicción, sin revelar nada ajeno', async () => {
    const setup = await setupRoom(3, 'rec');
    await ok(setup.host, { type: 'start' });
    const { protagonistId, note } = await beginTurn(setup);
    const guesserIndex = setup.sessions.findIndex(s => s.playerId !== protagonistId && s !== setup.sessions[0]);
    const guesser = setup.clients[guesserIndex];
    await ok(guesser, { type: 'predict', value: 7 });

    // Se cae el protagonista y vuelve con su token.
    const pIndex = setup.sessions.findIndex(s => s.playerId === protagonistId);
    setup.clients[pIndex].terminate();
    await tick(80);
    assert.equal(roomOf(setup).game.phase, 'GUESSING', 'no avanza');
    const back = await server.connect('rec-back');
    const result = await rejoin(back, setup.sessions[pIndex]);
    assert.equal(result.ok, true);
    const view = await state(back);
    assert.equal(view.game.turn.note, note);
    assert.equal(view.game.turn.isProtagonist, true);

    // El que predijo vuelve y ve su predicción, no las ajenas.
    guesser.terminate();
    await tick(50);
    const guesserBack = await server.connect('rec-guess');
    assert.equal((await rejoin(guesserBack, setup.sessions[guesserIndex])).ok, true);
    const guessView = await state(guesserBack);
    assert.equal(guessView.game.turn.myPrediction, 7);
    assert.equal(guessView.game.turn.note, null);
    assert.equal(roomOf(setup).game.turns[0].predictions.size, 1);

    // Un token falso no recupera nada.
    const thief = await server.connect('rec-thief');
    const stolen = await rejoin(thief, { ...setup.sessions[guesserIndex], resumeToken: 'f'.repeat(64) });
    assert.equal(stolen.ok, false);
});

test('anfitrión: revela con los conectados y pasa al final el turno de un protagonista caído', async () => {
    const setup = await setupRoom(3, 'skip');
    await ok(setup.host, { type: 'start' });
    const room = roomOf(setup);
    // Fuerza que el primer protagonista no sea el anfitrión.
    const first = room.game.turns[0];
    if (first.protagonistId === setup.sessions[0].playerId) {
        room.game.turns.push(room.game.turns.shift());
    }
    const { protagonistId } = await beginTurn(setup);
    const pIndex = setup.sessions.findIndex(s => s.playerId === protagonistId);
    assert.equal((await act(setup.host, { type: 'postpone' })).code, 'connected');

    setup.clients[pIndex].terminate();
    await tick(80);
    await ok(setup.host, { type: 'postpone' });
    assert.equal(room.game.turns.at(-1).protagonistId, protagonistId);
    assert.notEqual(room.game.turns.at(-1).note, null, 'conserva su nota');
    assert.equal(room.game.phase, 'WAITING');

    // El siguiente turno: falta un desconectado, se revela igual.
    const next = await beginTurn(setup);
    const answering = setup.clients.filter((client, i) => setup.sessions[i].playerId !== next.protagonistId && i !== pIndex);
    for (const client of answering) await ok(client, { type: 'predict', value: 5 });
    await ok(setup.host, { type: 'reveal' });
});

// --- UNIMÓVIL y práctica ----------------------------------------------------------------------

test('UNIMÓVIL: un solo móvil, nota solo a petición, predicciones privadas y sin Xarcoins', async () => {
    const setup = await setupRoom(1, 'uni');
    const device = setup.host;
    await ok(device, { type: 'settings', settings: { mode: 'unimovil', rounds: 1 } });
    for (const name of ['Ana', 'Beto', 'Carla']) await ok(device, { type: 'addLocal', name });
    assert.equal((await act(device, { type: 'addLocal', name: 'ana' })).code, 'duplicate_name');
    assert.equal((await act(device, { type: 'addLocal', name: '!!!' })).code, 'invalid_name');

    // Nadie más puede entrar en una sala UNIMÓVIL.
    const other = await server.connect('uni-other');
    assert.match(await joinError(other, 'otro', setup.roomId), /UNIMÓVIL/);

    let snapshot = await state(device);
    assert.equal(snapshot.rewarded, false);
    assert.equal(snapshot.localPlayers.length, 3);
    await ok(device, { type: 'start' });

    const mark = device.mark();
    const { protagonistId, note } = await beginTurn(setup);
    snapshot = await state(device);
    assert.equal(snapshot.game.turn.note, null, 'el estado común nunca lleva la nota');

    const peek = await ok(device, { type: 'peekNote' });
    assert.equal(peek.note, note);
    assert.equal(peek.protagonistId, protagonistId);
    // Sin ocultar la nota no se puede predecir.
    const guessers = roomOf(setup).game.players.filter(p => p.id !== protagonistId).map(p => p.id);
    assert.equal((await act(device, { type: 'predict', playerId: guessers[0], value: 4 })).code, 'phase');

    await ok(device, { type: 'hideNote' });
    assert.equal((await act(device, { type: 'peekNote' })).code, 'note_hidden');
    await ok(device, { type: 'predict', playerId: guessers[0], value: 4 });
    assert.equal((await act(device, { type: 'predict', playerId: guessers[0], value: 6 })).code, 'duplicate');
    assert.equal((await act(device, { type: 'predict', playerId: protagonistId, value: 6 })).code, 'forbidden');
    assert.equal((await act(device, { type: 'predict', playerId: 'L:inventado', value: 6 })).code, 'invalid_player');

    // Nada de lo que recibe el móvil antes de revelar contiene la nota ni las predicciones.
    const before = device.eventsSince(mark, 'axf:state').map(payload => JSON.stringify(payload)).join('\n');
    assert.doesNotMatch(before, new RegExp(`"note":${note}\\b`));
    assert.doesNotMatch(before, /"value":4/);

    await ok(device, { type: 'predict', playerId: guessers[1], value: 8 });
    await ok(device, { type: 'reveal' });
    snapshot = await state(device);
    assert.equal(snapshot.game.result.note, note);
    assert.equal(snapshot.game.result.mean, 6);

    // Terminar la partida: UNIMÓVIL nunca da Xarcoins.
    for (let i = 0; i < 2; i++) {
        await ok(device, { type: 'next' });
        const turn = await beginTurn(setup);
        await ok(device, { type: 'hideNote' });
        for (const id of roomOf(setup).game.players.map(p => p.id).filter(id => id !== turn.protagonistId)) {
            await ok(device, { type: 'predict', playerId: id, value: 5 });
        }
        await ok(device, { type: 'reveal' });
    }
    await ok(device, { type: 'next' });
    snapshot = await state(device);
    assert.equal(snapshot.phase, 'FINISHED');
    assert.equal(snapshot.game.standings.length, 3);
    assert.deepEqual(server.game._computeRewards(roomOf(setup)), []);
    assert.deepEqual(snapshot.rewards, []);
    if (rewardsDbEnabled()) assert.equal(pointsFor(setup.roomId).length, 0);
});

test('UNIMÓVIL: el cliente no puede convertir la partida en remunerada', async () => {
    const setup = await setupRoom(1, 'uni2');
    await ok(setup.host, { type: 'settings', settings: { mode: 'unimovil', rounds: 1 } });
    await ok(setup.host, { type: 'addLocal', name: 'Uno' });
    await ok(setup.host, { type: 'addLocal', name: 'Dos' });
    await ok(setup.host, { type: 'start' });
    assert.equal((await act(setup.host, { type: 'settings', settings: { mode: 'multi' } })).code, 'not_now');
    assert.equal(roomOf(setup).game.mode, 'unimovil');
});

test('práctica individual: una persona sola ve sus notas, sin predicciones ni Xarcoins', async () => {
    const setup = await setupRoom(1, 'solo');
    await ok(setup.host, { type: 'settings', settings: { rounds: 2 } });
    let snapshot = await state(setup.host);
    assert.equal(snapshot.rewarded, false, 'se avisa de que no hay recompensa');
    await ok(setup.host, { type: 'start' });
    snapshot = await state(setup.host);
    assert.equal(snapshot.game.practice, true);

    for (let i = 0; i < 2; i++) {
        const { note } = await beginTurn(setup);
        const view = await state(setup.host);
        assert.equal(view.game.turn.note, note);
        assert.equal(view.game.turn.progress.expected, 0);
        await ok(setup.host, { type: 'reveal' });
        const shown = await state(setup.host);
        assert.deepEqual(shown.game.result.predictions, []);
        await ok(setup.host, { type: 'next' });
    }
    snapshot = await state(setup.host);
    assert.equal(snapshot.phase, 'FINISHED');
    assert.deepEqual(snapshot.rewards, []);
    if (rewardsDbEnabled()) assert.equal(pointsFor(setup.roomId).length, 0);
});

// --- Final, Xarcoins y revancha ---------------------------------------------------------------

function pointsFor(roomId) {
    const database = new NativeDatabase(databasePath, { readonly: true });
    try {
        return database.prepare('SELECT player, points FROM player_points WHERE room = ? ORDER BY player').all(roomId);
    } catch (_) {
        return [];
    } finally {
        database.close();
    }
}

async function playWholeGame(setup, valueFor = () => 5) {
    const room = roomOf(setup);
    while (room.game.phase !== 'FINISHED') {
        const { protagonistId } = await beginTurn(setup);
        for (let i = 0; i < setup.clients.length; i++) {
            if (setup.sessions[i].playerId === protagonistId) continue;
            await ok(setup.clients[i], { type: 'predict', value: valueFor(i, room) });
        }
        await ok(setup.host, { type: 'reveal' });
        await ok(setup.host, { type: 'next' });
    }
}

test('multijugador: clasificación, Xarcoins una sola vez (5 + 5 al ganador) y revancha', async () => {
    const setup = await setupRoom(3, 'fin');
    await ok(setup.host, { type: 'settings', settings: { rounds: 1 } });
    await ok(setup.host, { type: 'start' });
    // El jugador 1 siempre acierta (normalmente gana).
    await playWholeGame(setup, (i, room) => (i === 1 ? room.game.turns[room.game.index].note : 1));

    const snapshot = await state(setup.clients[2]);
    assert.equal(snapshot.phase, 'FINISHED');
    const standings = snapshot.game.standings;
    // Las notas son al azar: quien acierta siempre suele ganar, pero como
    // protagonista puede puntuar en negativo. Ganan los de mayor total.
    const best = Math.max(...standings.map(row => row.totalPoints));
    assert.equal(standings[0].totalPoints, best);
    for (const row of standings) assert.equal(row.winner, row.totalPoints === best, row.name);
    assert.ok(standings.every(row => row.protagonistTurns === 1));
    assert.ok(snapshot.game.stats.predictionCount === 6);

    // Las notas son al azar: a veces otro jugador empata en cabeza y también
    // gana. 5 por jugar a todos y 5 más a cada ganador.
    const winners = new Set(standings.filter(row => row.winner).map(row => row.name));
    assert.ok(winners.size >= 1);
    const expected = ['fin0', 'fin1', 'fin2'].map(name => [name, winners.has(name) ? 10 : 5]);
    const rewards = server.game._computeRewards(roomOf(setup));
    assert.deepEqual(rewards.map(r => [r.player, r.points]).sort(), expected);
    assert.deepEqual(snapshot.rewards.map(r => r.points).sort(), expected.map(row => row[1]).sort());
    if (rewardsDbEnabled()) {
        assert.equal(pointsFor(setup.roomId).reduce((sum, row) => sum + row.points, 0), 15 + 5 * winners.size);
    }

    // Revancha: vuelve al lobby con la misma configuración y no repite pagos.
    assert.equal((await act(setup.clients[1], { type: 'rematch' })).code, 'not_host');
    await ok(setup.host, { type: 'rematch' });
    const lobby = await state(setup.host);
    assert.equal(lobby.phase, 'LOBBY');
    assert.equal(lobby.settings.rounds, 1);
    if (rewardsDbEnabled()) assert.equal(pointsFor(setup.roomId).length, 3);
});

test('terminar antes de tiempo muestra la clasificación pero no da Xarcoins', async () => {
    const setup = await setupRoom(2, 'early');
    await ok(setup.host, { type: 'start' });
    const { protagonistId } = await beginTurn(setup);
    const guesser = setup.clients[setup.sessions.findIndex(s => s.playerId !== protagonistId)];
    await ok(guesser, { type: 'predict', value: 3 });
    await ok(setup.host, { type: 'reveal' });
    assert.equal((await act(setup.clients[1], { type: 'finish' })).code, 'not_host');
    await ok(setup.host, { type: 'finish' });
    const snapshot = await state(setup.host);
    assert.equal(snapshot.phase, 'FINISHED');
    assert.equal(snapshot.game.standings.length, 2);
    assert.deepEqual(server.game._computeRewards(roomOf(setup)), []);
    if (rewardsDbEnabled()) assert.equal(pointsFor(setup.roomId).length, 0);
});

test('no se entra en una partida empezada; abandonar quita los turnos pendientes', async () => {
    const setup = await setupRoom(3, 'left');
    await ok(setup.host, { type: 'start' });
    const late = await server.connect('tarde');
    assert.match(await joinError(late, 'tarde', setup.roomId), /ya ha empezado/);

    const leaving = setup.sessions[2];
    setup.clients[2].emit('leaveGame', { playerId: leaving.playerId, roomId: setup.roomId });
    await tick(80);
    const room = roomOf(setup);
    assert.equal(room.game.turns.length, 4);
    assert.ok(room.game.turns.every(turn => turn.protagonistId !== leaving.playerId));
});

test('dos jugadores, cada uno en su móvil: partida remunerada completa', async () => {
    const setup = await setupRoom(2, 'duo');
    await ok(setup.host, { type: 'settings', settings: { rounds: 1 } });
    await ok(setup.host, { type: 'start' });
    // El jugador 1 siempre acierta y el 0 siempre dice 1: gana el 1.
    await playWholeGame(setup, (i, room) => (i === 1 ? room.game.turns[room.game.index].note : 1));
    const snapshot = await state(setup.clients[1]);
    assert.equal(snapshot.phase, 'FINISHED');
    assert.equal(snapshot.game.standings.length, 2);
    const rewards = server.game._computeRewards(roomOf(setup));
    assert.equal(rewards.length, 2);
    const winners = snapshot.game.standings.filter(row => row.winner).length;
    assert.ok(winners >= 1);
    assert.equal(rewards.reduce((sum, row) => sum + row.points, 0), 2 * 5 + 5 * winners, '5 por jugar y 5 más por ganar');
});
