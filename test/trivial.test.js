'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const trivial = require('../games/trivial');

let roomSequence = 0;

class FakeSocket {
    constructor(io, id) {
        this.io = io;
        this.id = id;
        this.data = {};
        this.handlers = new Map();
        this.rooms = new Set();
        this.sent = [];
    }
    on(event, handler) { this.handlers.set(event, handler); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    clientEmit(event, payload) {
        assert.ok(this.handlers.has(event), `missing handler for ${event}`);
        return this.handlers.get(event)(payload);
    }
    latest(event) { return this.sent.filter(item => item.event === event).at(-1)?.payload; }
}

class FakeIo {
    constructor() { this.sockets = new Set(); }
    connect(id) {
        const socket = new FakeSocket(this, id);
        this.sockets.add(socket);
        trivial.handleSocket(this, socket);
        return socket;
    }
    to(room) {
        return { emit: (event, payload) => {
            for (const socket of this.sockets) {
                if (socket.rooms.has(room)) socket.emit(event, payload);
            }
        } };
    }
}

function setup() {
    const io = new FakeIo();
    trivial.init(io);
    return { io, roomId: `test-trivial-${++roomSequence}` };
}

test('hub join initializes a named participant and makes the first participant admin', () => {
    const { io, roomId } = setup();
    const host = io.connect(`host-${roomId}`);
    const result = trivial.handleJoin(host, '  Ada  ', roomId);

    assert.ok(result);
    assert.equal(host.data.roomId, roomId);
    assert.ok(host.rooms.has(`trivial_${roomId}`));
    assert.equal(host.latest('trivialUpdate').players[0].name, 'Ada');
    assert.equal(host.latest('trivialUpdate').players[0].isAdmin, true);
    assert.equal(trivial.getRooms().find(room => room.id === roomId).players, 1);
});

test('rejects malformed names and bounds accepted name length', () => {
    const { io, roomId } = setup();
    const socket = io.connect(`player-${roomId}`);
    assert.equal(trivial.handleJoin(socket, '   ', roomId), false);
    assert.equal(socket.latest('trivialUpdate'), undefined);

    trivial.handleJoin(socket, 'x'.repeat(80), roomId);
    assert.equal(socket.latest('trivialUpdate').players[0].name.length, 32);
});

test('ignores malformed or out-of-order actions without creating a room or changing state', () => {
    const { io, roomId } = setup();
    const socket = io.connect(`unjoined-${roomId}`);
    assert.doesNotThrow(() => socket.clientEmit('trivial_action', null));
    assert.doesNotThrow(() => socket.clientEmit('trivial_action', { type: 'validateAnswer', correct: true }));
    assert.equal(trivial.getRooms().some(room => room.id === roomId), false);

    trivial.handleJoin(socket, 'Player', roomId);
    socket.clientEmit('trivial_action', { type: 'startGame' });
    assert.equal(socket.latest('trivialUpdate').phase, 'LOBBY');
});

test('players and updates stay isolated between simultaneous rooms', () => {
    const { io } = setup();
    const roomA = `room-a-${roomSequence}`;
    const roomB = `room-b-${roomSequence}`;
    const a = io.connect('a');
    const b = io.connect('b');
    trivial.handleJoin(a, 'Alice', roomA);
    trivial.handleJoin(b, 'Bob', roomB);

    assert.deepEqual(a.latest('trivialUpdate').players.map(player => player.name), ['Alice']);
    assert.deepEqual(b.latest('trivialUpdate').players.map(player => player.name), ['Bob']);
});

test('a participant can join a team and the host can start the room', () => {
    const { io, roomId } = setup();
    const host = io.connect(`host-${roomId}`);
    const guest = io.connect(`guest-${roomId}`);
    trivial.handleJoin(host, 'Host', roomId);
    trivial.handleJoin(guest, 'Guest', roomId);
    const teamId = host.latest('trivialUpdate').teams[0].id;

    guest.clientEmit('trivial_action', { type: 'joinTeam', teamId });
    guest.clientEmit('trivial_action', { type: 'startGame' });
    assert.equal(host.latest('trivialUpdate').phase, 'LOBBY');
    host.clientEmit('trivial_action', { type: 'startGame' });

    assert.equal(host.latest('trivialUpdate').phase, 'GAME');
    assert.deepEqual(host.latest('trivialUpdate').teams[0].members.map(member => member.name), ['Guest']);
});

test('server dice timer, movement, moderator validation, turn rotation, and phase controls work', async () => {
    const { io, roomId } = setup();
    const host = io.connect(`host-${roomId}`);
    const guest = io.connect(`guest-${roomId}`);
    trivial.handleJoin(host, 'Host', roomId);
    trivial.handleJoin(guest, 'Guest', roomId);
    const teamId = host.latest('trivialUpdate').teams[0].id;
    guest.clientEmit('trivial_action', { type: 'joinTeam', teamId });
    host.clientEmit('trivial_action', { type: 'startGame' });
    guest.clientEmit('trivial_action', { type: 'rollDice' });
    await new Promise(resolve => setTimeout(resolve, 1550));

    let state = host.latest('trivialUpdate');
    assert.equal(state.phase, 'GAME');
    assert.ok(Number.isInteger(state.board.dice));
    host.clientEmit('trivial_action', { type: 'moveToken', nodeId: state.board.possibleMoves[0] });
    state = host.latest('trivialUpdate');
    assert.ok(state.board.currentCard);
    guest.clientEmit('trivial_action', { type: 'validateAnswer', correct: true });
    assert.ok(host.latest('trivialUpdate').board.currentCard);
    host.clientEmit('trivial_action', { type: 'validateAnswer', correct: false });
    state = host.latest('trivialUpdate');
    assert.equal(state.activeTeamId, state.teams[1].id);
    assert.equal(state.board.currentCard, null);
    host.clientEmit('trivial_action', { type: 'admin_endGame' });
    assert.equal(host.latest('trivialUpdate').phase, 'PODIUM');
    host.clientEmit('trivial_action', { type: 'admin_backToLobby' });
    assert.equal(host.latest('trivialUpdate').phase, 'LOBBY');
});
