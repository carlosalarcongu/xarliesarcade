'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const consejo = require('../games/consejo');

let sequence = 0;

class FakeSocket {
    constructor(io, id) { this.io = io; this.id = id; this.data = {}; this.handlers = new Map(); this.rooms = new Set(); this.sent = []; }
    on(event, callback) { this.handlers.set(event, callback); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    clientEmit(event, payload) { assert.ok(this.handlers.has(event)); return this.handlers.get(event)(payload); }
    latest(event) { return this.sent.filter(item => item.event === event).at(-1)?.payload; }
}

class FakeIo {
    constructor() { this.sockets = new Set(); }
    connect(id) {
        const socket = new FakeSocket(this, id);
        this.sockets.add(socket);
        consejo.handleSocket(this, socket);
        return socket;
    }
    to(target) { return { emit: (event, payload) => {
        for (const socket of this.sockets) if (socket.id === target || socket.rooms.has(target)) socket.emit(event, payload);
    } }; }
}

function join(io, roomId = `consejo-test-${++sequence}`) {
    const socket = io.connect(`socket-${roomId}`);
    consejo.handleJoin(socket, 'Participante', roomId);
    return socket;
}

test('validates room entry and initializes topics and name list', () => {
    const io = new FakeIo();
    const invalid = io.connect('invalid');
    consejo.handleJoin(invalid, '', 'valid-room');
    assert.equal(invalid.latest('joinError'), 'Introduce un nombre válido.');
    consejo.handleJoin(invalid, 'Name', '__proto__');
    assert.equal(invalid.latest('joinError'), 'Código de sala no válido.');

    const socket = join(io);
    assert.ok(socket.latest('consejoTopics').some(topic => topic.id === 'DEEP'));
    assert.deepEqual(socket.latest('consejoUpdateNames'), []);
});

test('ignores malformed values and bounds participant name list input', () => {
    const io = new FakeIo();
    const socket = join(io);
    assert.doesNotThrow(() => socket.clientEmit('consejo_action', null));
    assert.doesNotThrow(() => socket.clientEmit('consejo_action', { type: 'addName', value: { toString: 'bad' } }));
    socket.clientEmit('consejo_action', { type: 'addName', value: '<img src=x onerror=alert(1)>' });
    socket.clientEmit('consejo_action', { type: 'addName', value: 'x'.repeat(100) });

    const names = socket.latest('consejoUpdateNames');
    assert.equal(names[0], '<img src=x onerror=alert(1)>');
    assert.equal(names[1].length, 32);
    assert.equal(names.length, 2);
});

test('renders participant names through textContent, without building active HTML', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'consejo.js'), 'utf8');
    assert.match(source, /label\.textContent\s*=\s*name/);
    assert.doesNotMatch(source, /container\.innerHTML\s*=\s*list\.map/);
});
