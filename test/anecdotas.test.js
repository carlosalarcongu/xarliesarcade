'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const anecdotas = require('../games/anecdotas');

let sequence = 0;

class FakeSocket {
    constructor(io, id) { this.id = id; this.data = {}; this.server = io; this.handlers = new Map(); this.rooms = new Set(); this.sent = []; }
    on(name, handler) { this.handlers.set(name, handler); }
    emit(name, payload) { this.sent.push({ name, payload }); }
    join(room) { this.rooms.add(room); }
    trigger(name, payload) { this.handlers.get(name)?.(payload); }
    latest(name) { return this.sent.filter(item => item.name === name).at(-1)?.payload; }
}

class FakeIo {
    constructor() { this.sockets = new Set(); }
    connect(id) { const socket = new FakeSocket(this, id); this.sockets.add(socket); anecdotas.handleSocket(this, socket); return socket; }
    to(room) { return { emit: (name, payload) => {
        for (const socket of this.sockets) if (socket.rooms.has(room)) socket.emit(name, payload);
    } }; }
}

test('Anécdotas rejects malformed actions, prevents display-name admin spoofing, and scores each reveal once', () => {
    const io = new FakeIo();
    const roomId = `anecdotas-regression-${++sequence}`;
    const host = io.connect('anecdotas-host');
    anecdotas.handleJoin(host, 'Host', roomId, { uuid: 'host-uuid' });
    const hostId = host.latest('joinedSuccess').playerId;

    const impostor = io.connect('anecdotas-name-spoof');
    anecdotas.handleJoin(impostor, 'xarlie', roomId, { uuid: 'spoof-uuid' });
    const impostorId = impostor.latest('joinedSuccess').playerId;
    assert.equal(impostor.latest('updateAnecdotasList').players.find(player => player.id === impostorId).isAdmin, false);

    assert.doesNotThrow(() => impostor.trigger('anecdotas_action', null));
    host.trigger('anecdotas_action', { type: 'saveAnecdote', text: 'Una historia original.' });
    impostor.trigger('anecdotas_action', { type: 'saveAnecdote', text: 'Otra historia.' });
    host.trigger('anecdotas_action', { type: 'start' });
    assert.equal(host.latest('updateAnecdotasList').roundStage, 'VOTING');

    const currentText = host.latest('updateAnecdotasList').roundInfo.text;
    const authorSocket = currentText === 'Una historia original.' ? host : impostor;
    const voterSocket = authorSocket === host ? impostor : host;
    const authorId = authorSocket.latest('joinedSuccess').playerId;
    voterSocket.trigger('anecdotas_action', { type: 'vote', targetId: authorId });
    host.trigger('anecdotas_action', { type: 'next' });
    assert.equal(host.latest('updateAnecdotasList').roundStage, 'REVEAL');
    const scoresAfterReveal = host.latest('updateAnecdotasList').players.map(player => player.score);
    host.trigger('anecdotas_action', { type: 'next' });
    assert.deepEqual(host.latest('updateAnecdotasList').players.map(player => player.score), scoresAfterReveal);

    host.trigger('anecdotas_action', { type: 'reset' });
    assert.equal(host.latest('updateAnecdotasList').roundStage, 'LOBBY');
    assert.equal(anecdotas.getRooms().find(room => room.id === roomId).state, 'LOBBY');
    assert.notEqual(hostId, impostorId);
});

test('Anécdotas reconnection requires a server-issued one-time token and rotates it', () => {
    const io = new FakeIo();
    const roomId = `anecdotas-resume-${++sequence}`;
    const original = io.connect('anecdotas-original');
    anecdotas.handleJoin(original, 'Jugador', roomId, { uuid: 'client-chosen-uuid' });
    const joined = original.latest('joinedSuccess');
    assert.match(joined.resumeToken, /^[a-f0-9]{64}$/);
    assert.equal(original.latest('updateAnecdotasList').players[0].resumeToken, undefined);

    const takeover = io.connect('anecdotas-takeover');
    anecdotas.handleRejoin(takeover, joined.playerId, roomId, { resumeToken: joined.resumeToken });
    assert.equal(takeover.sent.filter(item => item.name === 'sessionExpired').length, 1);
    assert.equal(takeover.latest('joinedSuccess'), undefined);

    original.trigger('disconnect');
    const attacker = io.connect('anecdotas-attacker');
    anecdotas.handleRejoin(attacker, joined.playerId, roomId, { uuid: 'client-chosen-uuid' });
    assert.equal(attacker.sent.filter(item => item.name === 'sessionExpired').length, 1);
    assert.equal(attacker.latest('joinedSuccess'), undefined);

    const resumed = io.connect('anecdotas-resumed');
    anecdotas.handleRejoin(resumed, joined.playerId, roomId, { resumeToken: joined.resumeToken });
    const rotated = resumed.latest('joinedSuccess');
    assert.equal(rotated.playerId, joined.playerId);
    assert.equal(rotated.isRejoin, true);
    assert.notEqual(rotated.resumeToken, joined.resumeToken);

    const replay = io.connect('anecdotas-replay');
    anecdotas.handleRejoin(replay, joined.playerId, roomId, { resumeToken: joined.resumeToken });
    assert.equal(replay.sent.filter(item => item.name === 'sessionExpired').length, 1);
    assert.equal(replay.latest('joinedSuccess'), undefined);
});

test('Anécdotas rejects duplicate connected names before joining the room', () => {
    const io = new FakeIo();
    const roomId = `anecdotas-duplicate-${++sequence}`;
    const host = io.connect('anecdotas-name-host');
    anecdotas.handleJoin(host, 'Jugador', roomId);
    const duplicate = io.connect('anecdotas-name-duplicate');
    anecdotas.handleJoin(duplicate, 'Jugador', roomId);
    assert.equal(duplicate.latest('joinError'), 'Nombre en uso.');
    assert.equal(duplicate.rooms.has(`anecdotas_${roomId}`), false);
    assert.equal(host.latest('updateAnecdotasList').players.length, 1);
});

test('Anécdotas rejects inherited room keys without throwing', () => {
    const io = new FakeIo();
    const socket = io.connect('anecdotas-invalid-room');
    assert.doesNotThrow(() => anecdotas.handleJoin(socket, 'Jugador', '__proto__', {}));
    assert.equal(socket.latest('joinError'), 'La sala no existe.');
    assert.doesNotThrow(() => anecdotas.handleRejoin(socket, 'x', '__proto__', { resumeToken: 'x' }));
    assert.equal(socket.sent.filter(item => item.name === 'sessionExpired').length, 1);
});
