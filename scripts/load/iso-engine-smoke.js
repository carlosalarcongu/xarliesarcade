'use strict';

const assert = require('node:assert/strict');
const { createEngine } = require('../../games/isoItilChallenge');

class FakeSocket {
    constructor(io, id) { this.io = io; this.id = id; this.data = {}; this.rooms = new Set(); this.handlers = new Map(); }
    on(event, handler) { this.handlers.set(event, handler); }
    emit() {}
    join(room) { this.rooms.add(room); }
    clientEmit(event, payload) {
        let response;
        this.handlers.get(event)(payload, value => { response = value; });
        return response;
    }
}

class FakeIo {
    constructor() { this.handlers = new Map(); this.sockets = []; }
    on(event, handler) { this.handlers.set(event, handler); }
    connect(id) {
        const socket = new FakeSocket(this, id);
        this.sockets.push(socket);
        this.handlers.get('connection')(socket);
        return socket;
    }
    to(room) { return { emit: () => {
        // Room delivery is intentionally a no-op: this measures engine state transitions,
        // not Socket.IO serialization, transport, or network throughput.
        void room;
    } }; }
}

const roomCount = 80;
const playersPerRoom = 10;
const engine = createEngine({ startCleanup: false });
const io = new FakeIo();
engine.init(io);
const memoryBefore = process.memoryUsage().heapUsed;
const started = process.hrtime.bigint();

for (let roomIndex = 0; roomIndex < roomCount; roomIndex += 1) {
    const host = io.connect(`host-${roomIndex}`);
    const created = host.clientEmit('iso:host:create', { seconds: 20, questionCount: 5 });
    assert.equal(created.ok, true);
    for (let playerIndex = 0; playerIndex < playersPerRoom; playerIndex += 1) {
        const player = io.connect(`player-${roomIndex}-${playerIndex}`);
        assert.equal(player.clientEmit('iso:player:join', {
            code: created.code,
            name: `P${roomIndex}-${playerIndex}`
        }).ok, true);
    }
}

const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
const memoryAfter = process.memoryUsage().heapUsed;
assert.equal(engine.matches.size, roomCount);
assert.equal(engine.matches.size * playersPerRoom, 800);
console.log(JSON.stringify({
    rooms: engine.matches.size,
    players: roomCount * playersPerRoom,
    engineElapsedMs: Number(elapsedMs.toFixed(2)),
    heapDeltaBytes: memoryAfter - memoryBefore,
    scope: 'in-process engine state only; no HTTP or Socket.IO transport'
}, null, 2));
