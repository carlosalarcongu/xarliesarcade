'use strict';

// PERFILIA · etapa 5: salas, Socket.IO, sincronización, reconexión,
// revancha y puntos del Arcade, con un servidor Socket.IO real y una base
// SQLite temporal.

const test = require('node:test');
const assert = require('node:assert/strict');
const NativeDatabase = require('better-sqlite3');

const {
    startPerfiliaServer,
    tick,
    join,
    joinError,
    rejoin,
    act,
    state,
    waitState,
    databasePath
} = require('./helpers/perfiliaTestServer');
const Engine = require('../lib/perfilia/engine');
const { RULES } = require('../lib/perfilia/rules');

const rewardsDbEnabled = () => process.env.XARLIESARCADE_TEST !== '1';

let server;
test.before(async () => { server = await startPerfiliaServer(); });
test.after(async () => { await server.close(); });

// Crea una sala con `count` jugadores conectados. Devuelve clientes y
// sesiones, con el anfitrión primero.
async function setupRoom(count, prefix) {
    const clients = [];
    const sessions = [];
    for (let i = 0; i < count; i += 1) {
        const client = await server.connect(`${prefix}${i}`);
        const session = await join(client, `${prefix}${i}`, i === 0 ? 'NEW' : sessions[0].roomId);
        clients.push(client);
        sessions.push(session);
    }
    return { clients, sessions, roomId: sessions[0].roomId };
}

function byPlayer(setup, playerId) {
    const index = setup.sessions.findIndex(session => session.playerId === playerId);
    return { client: setup.clients[index], session: setup.sessions[index] };
}

async function startedRoom(count, prefix) {
    const setup = await setupRoom(count, prefix);
    const ack = await act(setup.clients[0], { type: 'start' });
    assert.deepEqual(ack, { ok: true });
    const snapshot = await state(setup.clients[0]);
    setup.protagonistId = snapshot.game.current.protagonistId;
    return setup;
}

function roomOf(setup) {
    return server.game._rooms[setup.roomId];
}

// --- Salas y permisos -------------------------------------------------------------------

test('el primero que entra es el anfitrión y solo él inicia; hacen falta 2 jugadores', async () => {
    const setup = await setupRoom(1, 'ana');
    const [host] = setup.clients;
    assert.equal((await act(host, { type: 'start' })).code, 'too_few_players');

    const guest = await server.connect('ana1');
    await join(guest, 'ana1', setup.roomId);
    let snapshot = await state(guest);
    assert.equal(snapshot.phase, 'LOBBY');
    assert.equal(snapshot.hostPlayerId, setup.sessions[0].playerId);
    assert.equal(snapshot.me.isHost, false);

    assert.equal((await act(guest, { type: 'start' })).code, 'not_host');
    assert.deepEqual(await act(host, { type: 'start' }), { ok: true });

    snapshot = await state(guest);
    assert.equal(snapshot.phase, 'PLAYING');
    assert.equal(snapshot.game.players.length, 2);
    assert.equal(snapshot.game.current.card.answers && Object.keys(snapshot.game.current.card.answers).length, 4);
});

test('una sala admite hasta 8 jugadores y no deja entrar con la partida empezada', async () => {
    const setup = await setupRoom(8, 'bea');
    const extra = await server.connect('bea8');
    assert.match(await joinError(extra, 'bea8', setup.roomId), /8 jugadores/);

    assert.deepEqual(await act(setup.clients[0], { type: 'start' }), { ok: true });
    const snapshot = await state(setup.clients[7]);
    assert.equal(snapshot.game.players.length, 8);

    // Ya en partida: tampoco entra aunque quede sitio tras una salida.
    setup.clients[7].emit('leaveGame', { playerId: setup.sessions[7].playerId, roomId: setup.roomId });
    await tick();
    assert.match(await joinError(extra, 'bea8', setup.roomId), /ya ha empezado/);
});

test('el anfitrión configura la sala con valores permitidos; los demás no', async () => {
    const setup = await setupRoom(3, 'cris');
    const [host, guest] = setup.clients;

    assert.equal((await act(guest, { type: 'settings', settings: { track: 'larga' } })).code, 'not_host');
    assert.deepEqual(await act(host, {
        type: 'settings',
        settings: { track: 'larga', intensity: 'suave', answerSeconds: 999, categories: { extreme: false } }
    }), { ok: true });

    const snapshot = await state(guest);
    assert.equal(snapshot.settings.track, 'larga');
    assert.equal(snapshot.settings.trackLength, 30);
    assert.equal(snapshot.settings.intensity, 'suave');
    assert.equal(snapshot.settings.answerSeconds, RULES.defaultAnswerSeconds, 'un tiempo no permitido se ignora');
    assert.equal(snapshot.settings.categories.extreme, false);
});

test('nombres: no se puede usar el de una cuenta registrada sin iniciar sesión; la cuenta recupera su plaza', async () => {
    const intruder = await server.connect('intruso');
    assert.match(await joinError(intruder, 'Alicia'), /cuenta registrada/);

    const setup = await setupRoom(1, 'dani');
    const alicia = await server.connect('alicia');
    alicia.emit('testLogin', 'alicia');
    await tick();
    const first = await join(alicia, 'loquesea', setup.roomId);
    assert.equal(first.name, 'alicia', 'el nombre sale de la cuenta, no del cliente');

    // Otro dispositivo sin token: la cuenta verificada recupera la misma plaza.
    const otherDevice = await server.connect('alicia-movil');
    otherDevice.emit('testLogin', 'alicia');
    await tick();
    const second = await join(otherDevice, 'alicia', setup.roomId);
    assert.equal(second.playerId, first.playerId);
    assert.equal(second.isRejoin, true);
    await alicia.waitFor('perfilia:replaced');
});

// --- Turnos, ocultación y cierre ---------------------------------------------------------

test('las respuestas están ocultas hasta la revelación y la ronda se cierra al responder todos', async () => {
    const setup = await startedRoom(4, 'eva');
    const protagonist = byPlayer(setup, setup.protagonistId);
    const guessers = setup.sessions.filter(session => session.playerId !== setup.protagonistId).map(session => byPlayer(setup, session.playerId));

    assert.deepEqual(await act(protagonist.client, { type: 'answer', option: 'C' }), { ok: true });
    assert.deepEqual(await act(guessers[0].client, { type: 'answer', option: 'C' }), { ok: true });

    // Lo que recibe otro adivinador no contiene la elección ni las predicciones.
    const seen = await state(guessers[1].client);
    assert.equal(seen.game.current.myAnswer, null);
    assert.equal(seen.game.lastResult, null);
    const raw = JSON.stringify(seen);
    assert.ok(!raw.includes('"choice"'), 'la elección no viaja al cliente');
    assert.ok(!raw.includes('"predictions"'), 'las predicciones no viajan al cliente');
    assert.equal(seen.game.players.find(p => p.id === setup.protagonistId).hasAnswered, true, 'solo se sabe quién ha respondido');

    // Respuestas repetidas o inválidas.
    assert.equal((await act(protagonist.client, { type: 'answer', option: 'D' })).code, 'already_answered');
    assert.equal((await act(guessers[1].client, { type: 'answer', option: 'E' })).code, 'invalid_option');

    const since = guessers[1].client.mark();
    await act(guessers[1].client, { type: 'answer', option: 'A' });
    await act(guessers[2].client, { type: 'answer', option: 'C' });

    const revealed = await waitState(guessers[1].client, s => s.game?.phase === Engine.PHASES.REVEAL, since);
    const result = revealed.game.lastResult;
    assert.equal(result.closeReason, 'complete');
    assert.equal(result.choice, 'C');
    assert.deepEqual(new Set(result.hits), new Set([guessers[0].session.playerId, guessers[2].session.playerId]));
    assert.ok(revealed.breakEndsAt > revealed.serverNow);
});

test('la pausa termina cuando todos pulsan «Listo» y el protagonista rota', async () => {
    const setup = await startedRoom(3, 'fran');
    for (const client of setup.clients) await act(client, { type: 'answer', option: 'B' });
    const snapshot = await state(setup.clients[0]);
    assert.equal(snapshot.game.phase, Engine.PHASES.REVEAL);

    assert.equal((await act(setup.clients[0], { type: 'answer', option: 'A' })).code, 'closed');

    const since = setup.clients[1].mark();
    for (const client of setup.clients) await act(client, { type: 'ready' });
    const next = await waitState(setup.clients[1], s => s.game?.round === 2, since);
    assert.equal(next.game.phase, Engine.PHASES.ANSWERING);
    assert.notEqual(next.game.current.protagonistId, setup.protagonistId);
    assert.equal((await act(setup.clients[1], { type: 'ready' })).code, 'not_now');
});

test('la ronda se cierra por tiempo y quien no responde falla', async () => {
    process.env.PERFILIA_ANSWER_MS = '400';
    try {
        const setup = await startedRoom(3, 'gema');
        const protagonist = byPlayer(setup, setup.protagonistId);
        await act(protagonist.client, { type: 'answer', option: 'A' });

        const snapshot = await state(setup.clients[0]);
        assert.ok(snapshot.game.current.remainingMs <= 400);

        const revealed = await waitState(setup.clients[0], s => s.game?.lastResult?.closeReason === 'timeout', 0, 3000);
        assert.equal(revealed.game.lastResult.hits.length, 0);
        assert.equal(revealed.game.lastResult.misses.length, 2);
    } finally {
        delete process.env.PERFILIA_ANSWER_MS;
    }
});

test('no se espera a un adivinador desconectado para cerrar la ronda', async () => {
    const setup = await startedRoom(4, 'hugo');
    const guessers = setup.sessions.filter(s => s.playerId !== setup.protagonistId).map(s => byPlayer(setup, s.playerId));

    guessers[2].client.terminate();
    await tick(100);

    const watcher = guessers[0].client;
    const since = watcher.mark();
    await act(byPlayer(setup, setup.protagonistId).client, { type: 'answer', option: 'A' });
    await act(guessers[0].client, { type: 'answer', option: 'A' });
    await act(guessers[1].client, { type: 'answer', option: 'B' });

    const revealed = await waitState(watcher, s => s.game?.phase === Engine.PHASES.REVEAL, since);
    assert.equal(revealed.game.lastResult.closeReason, 'complete');
});

// --- Reconexión ---------------------------------------------------------------------------

test('al reconectar se recupera la plaza, la respuesta enviada y el tiempo real; el protagonista no cambia', async () => {
    const setup = await startedRoom(3, 'ines');
    const guesser = setup.sessions.find(s => s.playerId !== setup.protagonistId);
    const { client } = byPlayer(setup, guesser.playerId);

    await act(client, { type: 'answer', option: 'D' });
    const before = await state(client);
    client.terminate();
    await tick(100);

    const offline = await state(setup.clients.find(c => c !== client));
    assert.equal(offline.game.players.find(p => p.id === guesser.playerId).connected, false);

    const fresh = await server.connect('ines-vuelve');
    const back = await rejoin(fresh, guesser);
    assert.equal(back.ok, true);
    assert.equal(back.payload.playerId, guesser.playerId);
    assert.match(back.payload.resumeToken, /^[a-f0-9]{64}$/);

    const after = await state(fresh);
    assert.equal(after.game.current.protagonistId, setup.protagonistId);
    assert.equal(after.game.current.myAnswer, 'D');
    assert.equal(after.game.current.deadline, before.game.current.deadline);
    assert.ok(after.game.current.remainingMs <= before.game.current.remainingMs);
    assert.equal(after.game.players.find(p => p.id === guesser.playerId).connected, true);
    assert.equal((await act(fresh, { type: 'answer', option: 'A' })).code, 'already_answered', 'sin predicciones duplicadas');

    // El token anterior ya no sirve.
    const thief = await server.connect('ladron');
    const stolen = await rejoin(thief, guesser);
    assert.equal(stolen.ok, false);
    assert.equal(stolen.payload.reason, 'INVALID_SESSION');
});

test('una reconexión sin token válido se rechaza', async () => {
    const setup = await setupRoom(1, 'jon');
    const other = await server.connect('jon-falso');
    const result = await rejoin(other, { ...setup.sessions[0], resumeToken: 'a'.repeat(64) });
    assert.equal(result.ok, false);
    assert.equal((await rejoin(other, { ...setup.sessions[0], roomId: 'NO-EXISTE' })).payload.reason, 'ROOM_NOT_FOUND');
});

test('si el anfitrión no vuelve, el cargo pasa a otro jugador conectado', async () => {
    const setup = await setupRoom(3, 'kike');
    setup.clients[0].terminate();
    const since = setup.clients[1].mark();
    const snapshot = await waitState(setup.clients[1], s => s.hostPlayerId === setup.sessions[1].playerId, since, 3000);
    assert.equal(snapshot.me.isHost, true);
});

// --- Manipulación ----------------------------------------------------------------------------

test('acciones manipuladas se rechazan sin tocar el estado', async () => {
    const setup = await startedRoom(3, 'lola');
    // Un adivinador que no es el anfitrión.
    const guesser = setup.sessions.find((s, index) => index > 0 && s.playerId !== setup.protagonistId);
    const { client } = byPlayer(setup, guesser.playerId);

    const outsider = await server.connect('fuera');
    assert.equal((await act(outsider, { type: 'answer', option: 'A' })).code, 'no_session');

    for (const payload of [null, [], 'answer', { type: '__proto__' }, { type: 'constructor' }, { type: 'toString' }, { type: 'setPosition', position: 99 }]) {
        assert.equal((await act(client, payload)).ok, false, JSON.stringify(payload));
    }

    // El id de jugador del mensaje se ignora: responde por sí mismo.
    await act(client, { type: 'answer', option: 'B', playerId: setup.protagonistId });
    const room = roomOf(setup);
    assert.equal(room.game.current.choice, null, 'no puede responder por el protagonista');
    assert.equal(room.game.current.predictions[guesser.playerId], 'B');

    assert.equal((await act(client, { type: 'brick', targetId: setup.protagonistId })).code, 'not_now');
    assert.equal((await act(client, { type: 'kick', playerId: setup.protagonistId })).code, 'not_host');
    assert.equal((await act(client, { type: 'joker' })).code, 'not_protagonist');
    assert.equal((await act(client, { type: 'settings', settings: { track: 'rapida' } })).code, 'not_host');
    assert.ok(Object.values(room.game.players).every(player => player.position === 0));
});

// --- Ladrillo por sockets ------------------------------------------------------------------

test('el ladrillo se lanza por socket entre rondas y avisa a la sala', async () => {
    const setup = await startedRoom(3, 'mar');
    const room = roomOf(setup);

    // Dos rondas rápidas.
    for (let round = 1; round <= 2; round += 1) {
        for (const client of setup.clients) await act(client, { type: 'answer', option: 'A' });
        if (round === 1) for (const client of setup.clients) await act(client, { type: 'ready' });
    }
    assert.equal(room.game.round, 2);
    assert.equal(room.game.phase, Engine.PHASES.REVEAL);

    const [a, b] = setup.sessions;
    const since = setup.clients[2].mark();
    assert.deepEqual(await act(setup.clients[0], { type: 'brick', targetId: b.playerId }), { ok: true });
    const notice = await setup.clients[2].waitFor('perfilia:brick', () => true, { since });
    assert.deepEqual(notice, { throwerId: a.playerId, targetId: b.playerId, round: 2 });

    assert.equal((await act(setup.clients[1], { type: 'brick', targetId: a.playerId })).code, 'no_return');
    assert.equal((await act(setup.clients[0], { type: 'brick', targetId: setup.sessions[2].playerId })).code, 'no_brick');

    const snapshot = await state(setup.clients[2]);
    assert.equal(snapshot.game.players.find(p => p.id === b.playerId).explosive, true);
});

// --- Final, puntos y revancha ----------------------------------------------------------------

function pointsFor(roomId) {
    const database = new NativeDatabase(databasePath, { readonly: true });
    try {
        return database.prepare(`
            SELECT player, points FROM player_points
            WHERE room = ? ORDER BY player
        `).all(roomId);
    } catch (_) {
        return [];
    } finally {
        database.close();
    }
}

test('al terminar se muestra la clasificación, se dan los puntos una vez y se juega la revancha', async () => {
    const setup = await startedRoom(4, 'nora');
    const room = roomOf(setup);
    const guessers = setup.sessions.filter(s => s.playerId !== setup.protagonistId);
    const winner = guessers[0];
    const second = guessers[1];

    room.game.players[winner.playerId].position = room.game.settings.trackLength - 1;
    room.game.players[second.playerId].position = 10;

    await act(byPlayer(setup, setup.protagonistId).client, { type: 'answer', option: 'A' });
    await act(byPlayer(setup, winner.playerId).client, { type: 'answer', option: 'A' });
    await act(byPlayer(setup, second.playerId).client, { type: 'answer', option: 'B' });
    const since = setup.clients[0].mark();
    await act(byPlayer(setup, guessers[2].playerId).client, { type: 'answer', option: 'C' });

    const final = await waitState(setup.clients[0], s => s.phase === 'FINISHED', since);
    assert.equal(final.game.finishReason, 'finish_line');
    assert.deepEqual(final.game.winnerIds, [winner.playerId]);
    assert.equal(final.game.standings.length, 4);
    assert.equal(final.game.standings[0].playerId, winner.playerId);
    assert.ok('correctPredictions' in final.game.standings[0].stats);
    assert.ok('penalties' in final.game.standings[0].stats);
    assert.ok('bricksThrown' in final.game.standings[0].stats);

    const rewards = server.game._computeRewards(room);
    assert.equal(rewards.find(r => r.player === winner.name).points, 15);
    assert.equal(rewards.find(r => r.player === second.name).points, 10);
    assert.equal(rewards.length, 4);

    if (rewardsDbEnabled()) {
        const rows = pointsFor(setup.roomId);
        assert.equal(rows.length, 4, 'una fila por jugador');
        assert.equal(rows.reduce((sum, row) => sum + row.points, 0), 4 * 5 + 10 + 5);
    }

    // Revancha: solo juegan quienes aceptan (el anfitrión inicia).
    assert.equal((await act(setup.clients[1], { type: 'start' })).code, 'not_host');
    await act(setup.clients[1], { type: 'rematch', accept: false });
    await act(setup.clients[2], { type: 'rematch', accept: false });
    assert.equal((await act(setup.clients[0], { type: 'start' })).code, 'too_few_players');
    await act(setup.clients[1], { type: 'rematch' });
    await act(setup.clients[2], { type: 'rematch' });
    const firstGameId = room.gameId;
    assert.deepEqual(await act(setup.clients[0], { type: 'start' }), { ok: true });

    assert.equal(room.phase, 'PLAYING');
    assert.notEqual(room.gameId, firstGameId);
    assert.equal(room.game.order.length, 3);
    assert.ok(Object.values(room.game.players).every(player => player.position === 0));

    const spectator = await state(setup.clients[3]);
    assert.equal(spectator.game.current.myRole, 'spectator');
    assert.equal(spectator.players.find(p => p.id === setup.sessions[3].playerId).inGame, false);

    if (rewardsDbEnabled()) {
        assert.equal(pointsFor(setup.roomId).length, 4, 'la revancha no repite los puntos de la partida anterior');
    }
});

test('salir en partida deja la ficha en la clasificación pero libera la plaza', async () => {
    const setup = await startedRoom(3, 'olga');
    const leaver = setup.sessions[2];
    setup.clients[2].emit('leaveGame', { playerId: leaver.playerId, roomId: setup.roomId });
    await tick(100);

    const room = roomOf(setup);
    assert.ok(room.game.players[leaver.playerId], 'la ficha sigue en la partida');
    assert.equal(room.game.players[leaver.playerId].connected, false);

    const back = await rejoin(await server.connect('olga-vuelve'), leaver);
    assert.equal(back.ok, false, 'una plaza abandonada no se recupera');

    const snapshot = await state(setup.clients[0]);
    assert.ok(!snapshot.players.some(p => p.id === leaver.playerId));
});

test('la sala aparece en el listado del hub y un administrador puede cerrarla', async () => {
    const setup = await setupRoom(3, 'pau');
    const listed = server.game.getRooms().find(room => room.id === setup.roomId);
    assert.equal(listed.players, 3);
    assert.equal(listed.state, 'LOBBY');

    const since = setup.clients[1].mark();
    assert.equal(server.game.forceCloseRoom(server.io, setup.roomId), true);
    await setup.clients[1].waitFor('roomClosedByAdmin', () => true, { since });
    assert.ok(!server.game.getRooms().some(room => room.id === setup.roomId));
});

test('con menos de 2 conectados la partida espera y sigue cuando vuelve alguien', async () => {
    const setup = await startedRoom(3, 'quim');
    for (const client of setup.clients) await act(client, { type: 'answer', option: 'A' });

    setup.clients[1].terminate();
    setup.clients[2].terminate();
    await tick(100);

    await act(setup.clients[0], { type: 'ready' });
    const paused = await state(setup.clients[0]);
    assert.equal(paused.waiting, true);
    assert.equal(paused.game.round, 1, 'no se abre otra ronda');

    const since = setup.clients[0].mark();
    const back = await rejoin(await server.connect('quim1-vuelve'), setup.sessions[1]);
    assert.equal(back.ok, true);
    const resumed = await waitState(setup.clients[0], s => s.game?.round === 2, since);
    assert.equal(resumed.waiting, false);
    assert.equal(resumed.game.phase, Engine.PHASES.ANSWERING);
});

test('dos jugadores, cada uno en su móvil: partida completa con ladrillo hasta la meta', async () => {
    const setup = await startedRoom(2, 'duo');
    const room = roomOf(setup);
    let brickThrown = false;
    for (let guard = 0; room.phase === 'PLAYING' && guard < 200; guard += 1) {
        const game = room.game;
        if (game.phase === 'ANSWERING') {
            const protagonistId = game.current.protagonistId;
            const guesser = setup.sessions.find(session => session.playerId !== protagonistId);
            await act(byPlayer(setup, protagonistId).client, { type: 'answer', option: 'A' });
            assert.deepEqual(await act(byPlayer(setup, guesser.playerId).client, { type: 'answer', option: 'A' }), { ok: true });
            continue;
        }
        if (game.phase === 'REVEAL') {
            const snapshot = await state(setup.clients[0]);
            if (!brickThrown && snapshot.game.brick?.targets?.length) {
                assert.deepEqual(snapshot.game.brick.targets, [setup.sessions[1].playerId], 'con dos, el ladrillo va al otro');
                assert.deepEqual(await act(setup.clients[0], { type: 'brick', targetId: setup.sessions[1].playerId }), { ok: true });
                brickThrown = true;
            }
            for (const client of setup.clients) await act(client, { type: 'ready' });
            continue;
        }
        break;
    }
    assert.ok(brickThrown, 'se ha podido lanzar el ladrillo');
    assert.equal(room.phase, 'FINISHED');
    const final = await state(setup.clients[1]);
    assert.equal(final.game.players.length, 2);
    assert.ok(room.game.winnerIds.length >= 1, 'hay ganador');
    assert.ok(room.game.order.some(id => room.game.players[id].position >= room.game.settings.trackLength), 'alguien cruza la meta');
});
