'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const orden = require('../games/orden');

let sequence = 0;

class FakeSocket {
    constructor(io, id) { this.io = io; this.id = id; this.data = {}; this.handlers = new Map(); this.rooms = new Set(); this.sent = []; this.server = io; }
    on(event, callback) { this.handlers.set(event, callback); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    clientEmit(event, payload) { assert.ok(this.handlers.has(event)); return this.handlers.get(event)(payload); }
    latest(event) { return this.sent.filter(item => item.event === event).at(-1)?.payload; }
}

class FakeIo {
    constructor() { this.sockets = new Map(); }
    connect(id) {
        const socket = new FakeSocket(this, id);
        this.sockets.set(id, socket);
        orden.handleSocket(this, socket);
        return socket;
    }
    to(target) {
        return { emit: (event, payload) => {
            const matches = this.sockets.has(target)
                ? [this.sockets.get(target)]
                : [...this.sockets.values()].filter(socket => socket.rooms.has(target));
            for (const socket of matches) socket.emit(event, payload);
        } };
    }
}

function setup(roomId = `orden-test-${++sequence}`) {
    const io = new FakeIo();
    return { io, roomId };
}

test('invalid room keys and empty names are rejected without throwing', () => {
    const { io } = setup();
    const socket = io.connect('invalid');
    assert.doesNotThrow(() => orden.handleJoin(socket, '', 'safe-room'));
    assert.equal(socket.latest('joinError'), 'Introduce un nombre válido.');
    assert.doesNotThrow(() => orden.handleJoin(socket, 'Name', '__proto__'));
    assert.equal(socket.latest('joinError'), 'Código de sala no válido.');
});

test('invalid settings and malformed actions cannot break a normal game start', () => {
    const { io, roomId } = setup();
    const host = io.connect(`host-${roomId}`);
    const guest = io.connect(`guest-${roomId}`);
    orden.handleJoin(host, 'Host', roomId, { uuid: `${roomId}-host` });
    orden.handleJoin(guest, 'Guest', roomId, { uuid: `${roomId}-guest` });

    assert.doesNotThrow(() => host.clientEmit('orden_action', null));
    host.clientEmit('orden_action', { type: 'updateSettings', category: 'UNTRUSTED', difficulty: 'IMPOSSIBLE' });
    host.clientEmit('orden_action', { type: 'start' });

    const state = host.latest('updateOrden');
    assert.equal(state.state.phase, 'PLAYING');
    assert.equal(state.settings.category, 'NUMEROS');
    assert.equal(state.settings.difficulty, 'EASY');
    assert.equal(state.players.length, 2);
});

test('suggestions accept only up/down, and only configured players are exposed', () => {
    const { io, roomId } = setup();
    const host = io.connect(`host-${roomId}`);
    const guest = io.connect(`guest-${roomId}`);
    orden.handleJoin(host, 'Host', roomId, { uuid: `${roomId}-host` });
    orden.handleJoin(guest, 'Guest', roomId, { uuid: `${roomId}-guest` });
    host.clientEmit('orden_action', { type: 'start' });
    const target = host.latest('updateOrden').orderedList[0].id;
    guest.clientEmit('orden_action', { type: 'suggest', targetId: target, dir: 'sideways' });

    assert.deepEqual(host.latest('updateOrden').orderedList[0].suggestions, { up: 0, down: 0 });
    guest.clientEmit('orden_action', { type: 'suggest', targetId: target, dir: 'up' });
    assert.equal(host.latest('updateOrden').orderedList.find(player => player.id === target).suggestions.up, 1);
});

test('room membership is capped at twelve participants', () => {
    const { io, roomId } = setup();
    for (let i = 0; i < 13; i++) {
        const socket = io.connect(`player-${roomId}-${i}`);
        orden.handleJoin(socket, `Player ${i}`, roomId, { uuid: `${roomId}-${i}` });
        if (i === 12) assert.match(socket.latest('joinError'), /Máximo 12/);
    }
    assert.equal(orden.getRooms().find(room => room.id === roomId).players, 12);
});
