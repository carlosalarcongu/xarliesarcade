'use strict';

// UNANIMIX · UNIMÓVIL: un solo móvil con jugadores locales. Cada uno escribe
// sus 8 palabras cuando tiene el móvil; nada de lo escrito vuelve al móvil
// hasta la revelación y no hay borradores en el servidor.

const test = require('node:test');
const assert = require('node:assert/strict');

const { startUnanimixServer, join, joinError, act, state } = require('./helpers/unanimixTestServer');

let server;
test.before(async () => { server = await startUnanimixServer(); });
test.after(async () => { await server.close(); });

const WORDS = {
    a: ['playa', 'sol', 'arena', 'mar', 'toalla', 'verano', 'crema', 'ola'],
    b: ['playa', 'sol', 'arena', 'barco', 'pez', 'sal', 'viento', 'roca'],
    c: ['playa', 'hielo', 'nieve', 'monte', 'esqui', 'frio', 'gorro', 'bufanda']
};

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

test('UNIMÓVIL: lobby con jugadores locales y sala cerrada a otros', async () => {
    const { device, session } = await unimovilRoom('uxu1');
    const snapshot = await state(device);
    assert.equal(snapshot.unimovil, true);
    assert.deepEqual(snapshot.localPlayers.map(p => p.name), ['Ana', 'Beto', 'Carla']);
    const other = await server.connect('uxu1-otro');
    assert.match(await joinError(other, 'otro', session.roomId), /UNIMÓVIL/);

    const host = await server.connect('uxu1b');
    const s2 = await join(host, 'uxu1b', 'NEW');
    const guest = await server.connect('uxu1c');
    await join(guest, 'uxu1c', s2.roomId);
    assert.equal((await act(host, { type: 'mode', mode: 'unimovil' })).code, 'unimovil_alone');
});

test('UNIMÓVIL: cada jugador envía sus palabras por turnos, sin temporizador ni filtraciones', async () => {
    const { device, room } = await unimovilRoom('uxu2');
    await ok(device, { type: 'settings', settings: { rounds: 5 } });
    await ok(device, { type: 'start' });
    assert.equal(room().timers.answer, null, 'no hay temporizador de respuesta');

    let snapshot = await state(device);
    const [a, b, c] = snapshot.game.players.map(p => p.id);
    assert.equal(snapshot.me.inGame, false, 'el móvil no es ningún jugador');

    assert.equal((await act(device, { type: 'submit', words: WORDS.a })).code, 'invalid_player');
    assert.equal((await act(device, { type: 'draft', words: WORDS.a, actorId: a })).code, 'not_now');
    const bad = await act(device, { type: 'submit', words: ['playa', 'playa'], actorId: a });
    assert.equal(bad.code, 'invalid_words');
    await ok(device, { type: 'submit', words: WORDS.a, actorId: a });
    assert.equal((await act(device, { type: 'submit', words: WORDS.b, actorId: a })).code, 'already_submitted');
    await ok(device, { type: 'submit', words: WORDS.b, actorId: b });

    snapshot = await state(device);
    assert.equal(snapshot.game.phase, 'ANSWERING');
    assert.doesNotMatch(JSON.stringify(snapshot), /toalla|barco/, 'las palabras no vuelven al móvil');
    assert.deepEqual(snapshot.game.players.filter(p => p.submitted).map(p => p.id).sort(), [a, b].sort());

    await ok(device, { type: 'submit', words: WORDS.c, actorId: c });
    snapshot = await state(device);
    assert.equal(snapshot.game.phase, 'REVEAL');
    assert.equal(snapshot.breakEndsAt, null);
    assert.equal(room().timers.reveal, null);
    assert.match(JSON.stringify(snapshot), /toalla/, 'tras revelar se ven las palabras');
    assert.equal((await act(device, { type: 'ready' })).code, 'not_now');
    await ok(device, { type: 'next' });
    assert.equal((await state(device)).game.round, 2);
});

test('UNIMÓVIL: el anfitrión puede cerrar la ronda y la revancha usa los mismos jugadores', async () => {
    const { device } = await unimovilRoom('uxu3');
    await ok(device, { type: 'settings', settings: { rounds: 5 } });
    await ok(device, { type: 'start' });
    const [a] = (await state(device)).game.players.map(p => p.id);
    await ok(device, { type: 'submit', words: WORDS.a, actorId: a });
    await ok(device, { type: 'close' });
    assert.equal((await state(device)).game.phase, 'REVEAL');
    await ok(device, { type: 'end' });
    let snapshot = await state(device);
    assert.equal(snapshot.phase, 'FINISHED');
    await ok(device, { type: 'start' });
    snapshot = await state(device);
    assert.equal(snapshot.phase, 'PLAYING');
    assert.deepEqual(snapshot.game.players.map(p => p.name).sort(), ['Ana', 'Beto', 'Carla']);
});
