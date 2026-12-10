'use strict';

// PERFILIA · UNIMÓVIL: un solo móvil (el del anfitrión) con jugadores
// locales. El móvil actúa en nombre de quien lo tiene; la elección del
// protagonista y las predicciones nunca vuelven al móvil antes de revelar.

const test = require('node:test');
const assert = require('node:assert/strict');

const { startPerfiliaServer, join, joinError, act, state } = require('./helpers/perfiliaTestServer');

let server;
test.before(async () => { server = await startPerfiliaServer(); });
test.after(async () => { await server.close(); });

async function ok(client, payload) {
    const reply = await act(client, payload);
    assert.equal(reply.ok, true, `${payload.type}: ${reply.error}`);
    return reply;
}

async function unimovilRoom(prefix, names = ['Ana', 'Beto', 'Carla']) {
    const device = await server.connect(prefix);
    const session = await join(device, prefix, 'NEW');
    await ok(device, { type: 'mode', mode: 'unimovil' });
    for (const name of names) await ok(device, { type: 'addLocal', name });
    return { device, session, room: () => server.game._rooms[session.roomId] };
}

test('UNIMÓVIL: lobby con jugadores locales, sala cerrada a otros y sin puntos', async () => {
    const { device, session } = await unimovilRoom('pfu1');
    let snapshot = await state(device);
    assert.equal(snapshot.mode, 'unimovil');
    assert.equal(snapshot.unimovil, true);
    assert.equal(snapshot.rewarded, false);
    assert.deepEqual(snapshot.localPlayers.map(p => p.name), ['Ana', 'Beto', 'Carla']);
    assert.equal((await act(device, { type: 'addLocal', name: 'ana' })).code, 'duplicate_name');
    assert.equal((await act(device, { type: 'addLocal', name: '!!!' })).code, 'invalid_name');

    const other = await server.connect('pfu1-otro');
    assert.match(await joinError(other, 'otro', session.roomId), /UNIMÓVIL/);

    await ok(device, { type: 'removeLocal', playerId: snapshot.localPlayers[2].id });
    await ok(device, { type: 'addLocal', name: 'Dani' });
    snapshot = await state(device);
    assert.deepEqual(snapshot.localPlayers.map(p => p.name), ['Ana', 'Beto', 'Dani']);
});

test('UNIMÓVIL exige que el anfitrión esté solo y pide 3 jugadores locales', async () => {
    const host = await server.connect('pfu2');
    const session = await join(host, 'pfu2', 'NEW');
    const guest = await server.connect('pfu2b');
    await join(guest, 'pfu2b', session.roomId);
    assert.equal((await act(host, { type: 'mode', mode: 'unimovil' })).code, 'unimovil_alone');
    assert.equal((await act(guest, { type: 'mode', mode: 'multi' })).code, 'not_host');

    const { device } = await unimovilRoom('pfu2c', ['Ana', 'Beto']);
    assert.equal((await act(device, { type: 'start' })).code, 'too_few_players');
});

test('UNIMÓVIL: el móvil responde por cada jugador, sin temporizador y sin filtrar respuestas', async () => {
    const { device, room } = await unimovilRoom('pfu3');
    await ok(device, { type: 'start' });
    assert.equal(room().timers.answer, null, 'no hay temporizador de respuesta');

    let snapshot = await state(device);
    const current = snapshot.game.current;
    const protagonistId = current.protagonistId;
    assert.equal(current.myRole, 'spectator', 'el móvil no es ningún jugador');
    const guessers = snapshot.game.players.map(p => p.id).filter(id => id !== protagonistId);

    // Sin decir quién tiene el móvil, o con un id ajeno, no vale.
    assert.equal((await act(device, { type: 'answer', option: 'A' })).code, 'invalid_player');
    assert.equal((await act(device, { type: 'answer', option: 'A', actorId: device.name })).code, 'invalid_player');
    // Cerrar sin la respuesta del protagonista no vale.
    assert.equal((await act(device, { type: 'close' })).code, 'no_choice');

    await ok(device, { type: 'answer', option: 'C', actorId: protagonistId });
    assert.equal((await act(device, { type: 'answer', option: 'B', actorId: protagonistId })).code, 'already_answered');
    await ok(device, { type: 'answer', option: 'D', actorId: guessers[0] });

    snapshot = await state(device);
    const text = JSON.stringify(snapshot);
    assert.equal(snapshot.game.phase, 'ANSWERING');
    assert.equal(snapshot.game.current.myAnswer, null);
    assert.doesNotMatch(text, /"choice"|"predictions"/);
    assert.deepEqual(snapshot.game.players.filter(p => p.hasAnswered).map(p => p.id).sort(), [protagonistId, guessers[0]].sort());

    // El último cierra la ronda: revelación sin cuenta atrás y sin «Listo».
    await ok(device, { type: 'answer', option: 'C', actorId: guessers[1] });
    snapshot = await state(device);
    assert.equal(snapshot.game.phase, 'REVEAL');
    assert.equal(snapshot.breakEndsAt, null);
    assert.ok(snapshot.game.lastResult, 'se revela el resultado');
    assert.equal(room().timers.reveal, null);
    assert.equal((await act(device, { type: 'ready' })).code, 'not_now');

    await ok(device, { type: 'next' });
    snapshot = await state(device);
    assert.equal(snapshot.game.phase, 'ANSWERING');
    assert.equal(snapshot.game.round, 2);
});

test('UNIMÓVIL: el anfitrión puede cerrar la ronda con las respuestas que haya', async () => {
    const { device } = await unimovilRoom('pfu4');
    await ok(device, { type: 'start' });
    const snapshot = await state(device);
    await ok(device, { type: 'answer', option: 'A', actorId: snapshot.game.current.protagonistId });
    await ok(device, { type: 'close' });
    assert.equal((await state(device)).game.phase, 'REVEAL');
});

test('UNIMÓVIL no da puntos del Arcade y multijugador no acepta actorId ajenos', async () => {
    const { device, room } = await unimovilRoom('pfu5');
    await ok(device, { type: 'start' });
    room().game.phase = 'FINISHED';
    assert.deepEqual(server.game._computeRewards(room()), []);

    // Multijugador: actorId se ignora; cada socket responde por sí mismo.
    const clients = [];
    const sessions = [];
    for (let i = 0; i < 3; i += 1) {
        const client = await server.connect(`pfm${i}`);
        sessions.push(await join(client, `pfm${i}`, i === 0 ? 'NEW' : sessions[0].roomId));
        clients.push(client);
    }
    await ok(clients[0], { type: 'start' });
    const current = (await state(clients[0])).game.current;
    const other = sessions.find(s => s.playerId !== current.protagonistId && s !== sessions[0]) || sessions[1];
    const index = sessions.indexOf(other);
    await ok(clients[index], { type: 'answer', option: 'A', actorId: current.protagonistId });
    const live = server.game._rooms[sessions[0].roomId].game.current;
    assert.equal(live.choice, other.playerId === current.protagonistId ? 'A' : null, 'no responde por el protagonista');
    assert.equal(server.game._rooms[sessions[0].roomId].timers.answer !== null, true, 'el multijugador mantiene su temporizador');
    assert.equal((await act(clients[0], { type: 'next' })).code, 'not_now');
});
