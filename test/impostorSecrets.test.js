'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const loadGameIsolated = require('./helpers/loadGameIsolated');
let impostor;

class FakeSocket {
    constructor(io, id) { this.id = id; this.data = {}; this.server = io; this.handlers = new Map(); this.rooms = new Set([id]); this.sent = []; }
    on(event, callback) { this.handlers.set(event, callback); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    trigger(event, payload) { this.handlers.get(event)?.(payload); }
    latest(event) { return this.sent.filter(item => item.event === event).at(-1)?.payload; }
}

class FakeIo {
    constructor() { this.sockets = new Set(); }
    connect(id) { const socket = new FakeSocket(this, id); this.sockets.add(socket); impostor.handleSocket(this, socket); return socket; }
    to(room) { return { emit: (event, payload) => {
        for (const socket of this.sockets) if (socket.rooms.has(room)) socket.emit(event, payload);
    } }; }
}

test('Impostor public state contains only the current turn; roles and word are private per socket', () => {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec('CREATE TABLE IF NOT EXISTS impostor_data (categoria TEXT, aux1 TEXT, palabra TEXT, pista TEXT)');
    db.prepare('INSERT INTO impostor_data VALUES (?, ?, ?, ?)').run('TEST', 'Prueba', 'PalabraSecreta', 'PistaSecreta');
    db.close();
    delete require.cache[require.resolve('../games/impostor')];
    impostor = loadGameIsolated('impostor');

    const io = new FakeIo();
    const roomId = `impostor-secrets-${Date.now()}`;
    const players = ['host', 'p2', 'p3'].map(id => io.connect(`${roomId}-${id}`));
    players.forEach((socket, index) => impostor.handleJoin(socket, `Player${index}`, roomId, { uuid: `${roomId}-${index}` }));

    const pendingTimers = [];
    const originalSetTimeout = global.setTimeout;
    try {
        global.setTimeout = (callback) => { pendingTimers.push(callback); return pendingTimers.length; };
        players[0].trigger('impostor_action', { type: 'startGame' });
    } finally {
        global.setTimeout = originalSetTimeout;
    }

    for (const socket of players) {
        const state = socket.latest('updateState');
        assert.deepEqual(Object.keys(state.turnData).sort(), ['currentTurn']);
        assert.equal(JSON.stringify(state).includes('PalabraSecreta'), false);
        assert.equal(JSON.stringify(state).includes('IMPOSTOR'), false);
    }
    assert.equal(pendingTimers.length, 1);
    pendingTimers[0]();

    const privateRoles = players.map(socket => socket.latest('privateRole'));
    assert.equal(privateRoles.filter(role => role.role === 'IMPOSTOR').length, 1);
    assert.ok(privateRoles.every(role => role && role.word));
    assert.ok(players.every(socket => !socket.latest('updateState').turnData.word));

});
