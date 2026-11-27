'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const loadGameIsolated = require('./helpers/loadGameIsolated');

const db = new Database(loadGameIsolated.databasePath);
db.exec(`CREATE TABLE IF NOT EXISTS impostor_data (
    categoria TEXT, aux1 TEXT, palabra TEXT, pista TEXT
)`);
db.close();

delete require.cache[require.resolve('../games/pinturilloImp')];
const game = loadGameIsolated('pinturilloImp');

class FakeSocket {
    constructor(io, id) {
        this.id = id;
        this.data = {};
        this.server = io;
        this.handlers = new Map();
        this.rooms = new Set([id]);
        this.sent = [];
        this.broadcast = { to: (room) => ({ emit: (event, payload) => io.emitTo(room, event, payload, id) }) };
    }
    on(event, handler) { this.handlers.set(event, handler); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    trigger(event, payload) { this.handlers.get(event)?.(payload); }
    latest(event) { return this.sent.filter(item => item.event === event).at(-1)?.payload; }
    clear() { this.sent.length = 0; }
}

class FakeIo {
    constructor() { this.sockets = new Set(); }
    connect(id) {
        const socket = new FakeSocket(this, id);
        this.sockets.add(socket);
        game.handleSocket(this, socket);
        return socket;
    }
    emitTo(room, event, payload, exceptId) {
        for (const socket of this.sockets) {
            if (socket.id !== exceptId && socket.rooms.has(room)) socket.emit(event, payload);
        }
    }
    to(room) { return { emit: (event, payload) => this.emitTo(room, event, payload) }; }
}

function startMatch() {
    const io = new FakeIo();
    const roomId = `TEST-${Math.random().toString(36).slice(2)}`;
    const host = io.connect(`${roomId}-host`);
    const guest = io.connect(`${roomId}-guest`);
    game.handleJoin(host, 'Host', roomId, {});
    game.handleJoin(guest, 'Guest', roomId, {});
    host.trigger('pintuImp_action', { type: 'start', value: { rounds: 1, category: 'MIX', hints: false } });
    const state = host.latest('pintuImpUpdate');
    const players = [host, guest];
    const drawer = players.find(socket => socket.latest('joinedSuccess').playerId === state.turn.currentDrawer);
    assert.ok(drawer, 'one joined player must be the current drawer');
    return { io, roomId, host, guest, drawer, players };
}

function action(socket, type, value) {
    socket.trigger('pintuImp_action', { type, value });
}

test('Falso Artista validates drawing points and caps each stored stroke', () => {
    const match = startMatch();
    const { drawer, io, roomId } = match;
    const observer = match.players.find(socket => socket !== drawer);
    const observerIdentity = observer.latest('joinedSuccess');
    const observerUuid = observer.data.uuid;
    const playerIds = match.players.map(socket => socket.latest('joinedSuccess').playerId);

    action(drawer, 'draw_start', { x: -1, y: 20 });
    action(drawer, 'draw_start', { x: '10', y: 20 });
    action(drawer, 'draw_move', { x: 10, y: 20 });
    assert.equal(observer.sent.filter(item => item.event === 'pintuImpDrawOp').length, 0);

    action(drawer, 'draw_start', { x: 10, y: 20 });
    for (let index = 0; index < 2005; index++) {
        action(drawer, 'draw_move', { x: index % 301, y: 30 });
    }
    action(drawer, 'draw_end');
    assert.equal(observer.sent.filter(item => item.event === 'pintuImpDrawOp').length, 2000);

    const rejoined = io.connect(`${roomId}-rejoined`);
    game.handleRejoin(rejoined, observer.latest('joinedSuccess').playerId, roomId, { uuid: observer.data.uuid });
    const history = rejoined.latest('pintuImpCanvasHistory');
    assert.equal(history.length, 1);
    assert.equal(history[0].length, 2000);
    assert.ok(history[0].every(point => Number.isFinite(point.x) && Number.isFinite(point.y)));

    for (const socket of match.players) {
        const playerId = socket.latest('joinedSuccess').playerId;
        game.handleLeave(playerId, roomId, io);
    }
});

test('Falso Artista bounds total room history and keeps non-string chat harmless', () => {
    const match = startMatch();
    const { drawer, io, roomId } = match;
    const observer = match.players.find(socket => socket !== drawer);
    const observerIdentity = observer.latest('joinedSuccess');
    const observerUuid = observer.data.uuid;
    const playerIds = match.players.map(socket => socket.latest('joinedSuccess').playerId);

    assert.doesNotThrow(() => action(drawer, 'chat', { text: 'malformed' }));
    assert.doesNotThrow(() => action(drawer, 'chat', 123));

    for (let strokeIndex = 0; strokeIndex < 10; strokeIndex++) {
        action(drawer, 'draw_start', { x: 1, y: 1 });
        for (let pointIndex = 1; pointIndex < 2000; pointIndex++) {
            action(drawer, 'draw_move', { x: pointIndex % 301, y: strokeIndex });
        }
        action(drawer, 'draw_end');
        observer.clear();
    }

    action(drawer, 'draw_start', { x: 2, y: 2 });
    assert.equal(observer.sent.filter(item => item.event === 'pintuImpDrawOp').length, 0);
    const rejoined = io.connect(`${roomId}-rejoined`);
    game.handleRejoin(rejoined, observerIdentity.playerId, roomId, { uuid: observerUuid });
    const history = rejoined.latest('pintuImpCanvasHistory');
    assert.equal(history.length, 10);
    assert.equal(history.reduce((total, stroke) => total + stroke.length, 0), 20000);

    action(drawer, 'undo');
    action(drawer, 'draw_start', { x: 3, y: 3 });
    action(drawer, 'draw_move', { x: 4, y: 4 });
    action(drawer, 'draw_end');
    const afterUndo = io.connect(`${roomId}-after-undo`);
    game.handleRejoin(afterUndo, observerIdentity.playerId, roomId, { uuid: observerUuid });
    const updatedHistory = afterUndo.latest('pintuImpCanvasHistory');
    assert.equal(updatedHistory.length, 10);
    assert.equal(updatedHistory.reduce((total, stroke) => total + stroke.length, 0), 18002);

    for (const playerId of playerIds) {
        game.handleLeave(playerId, roomId, io);
    }
});
