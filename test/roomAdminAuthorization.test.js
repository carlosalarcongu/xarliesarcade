'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const loadGameIsolated = require('./helpers/loadGameIsolated');
const { markSocketAuthenticated } = require('../lib/socketAuthorization');

const games = [
    ['elmas', 'elmas_action', 'updateElMasList'],
    ['impostor', 'impostor_action', 'updateState'],
    ['pinturilloImp', 'pintuImp_action', 'pintuImpUpdate'],
    ['torres', 'torres_action', 'torres_updateState'],
    ['cifrasyletras', 'cyl_action', 'updateCyL'],
    ['orden', 'orden_action', 'updateOrden']
];

class FakeSocket {
    constructor(io, id) { this.id = id; this.data = {}; this.server = io; this.handlers = new Map(); this.rooms = new Set([id]); this.sent = []; }
    on(name, handler) { this.handlers.set(name, handler); }
    emit(name, payload) { this.sent.push({ name, payload }); }
    join(room) { this.rooms.add(room); }
    trigger(name, payload) { this.handlers.get(name)?.(payload); }
    latest(name) { return this.sent.filter(event => event.name === name).at(-1)?.payload; }
}

class FakeIo {
    constructor(game) { this.game = game; this.sockets = new Set(); }
    connect(id) { const socket = new FakeSocket(this, id); this.sockets.add(socket); this.game.handleSocket(this, socket); return socket; }
    to(room) { return { emit: (name, payload) => {
        for (const socket of this.sockets) if (socket.rooms.has(room)) socket.emit(name, payload);
    } }; }
}

const selectedGame = process.env.ARCADE_TEST_GAME;

test('Impostor, El MÁS, and Falso Artista do not grant moderator rights from a display name', () => {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec(`
        CREATE TABLE IF NOT EXISTS impostor_data (
            categoria TEXT,
            aux1 TEXT
        );

        CREATE TABLE IF NOT EXISTS users (
            username TEXT PRIMARY KEY,
            account_id TEXT UNIQUE
        );
    `);
    db.close();

    for (const [name, actionEvent, stateEvent] of games.filter(([name]) => !selectedGame || selectedGame === name)) {
        delete require.cache[require.resolve(`../games/${name}`)];
        const game = loadGameIsolated(name);
        const io = new FakeIo(game);
        const roomId = `R${Math.floor(Math.random() * 1000000000)}`;
        const creator = io.connect(`${name}-creator`);
        game.handleJoin(creator, 'Host', roomId, {});
        const payload = creator.latest(stateEvent);
        assert.ok(payload, `${name} should broadcast its room state`);
        assert.equal(payload.players[0].isAdmin, true, `${name} room creator remains admin`);

        const spoof = io.connect(`${name}-spoof`);
        game.handleJoin(spoof, 'xarlie', roomId, {});
        const updated = spoof.latest(stateEvent);
        const spoofPlayer = updated.players.find(player => player.name === 'xarlie');
        assert.equal(spoofPlayer.isAdmin, false, `${name} must not trust the chosen display name`);
        assert.doesNotThrow(() => spoof.trigger(actionEvent, null), `${name} should reject null actions in a joined room`);

        // Usar otra sala evita colisionar con el invitado que ha intentado
        // apropiarse del nombre xarlie.
        const verifiedRoomId = `${roomId}-verified`;
        const verifiedHost = io.connect(`${name}-verified-host`);
        game.handleJoin(verifiedHost, 'VerifiedHost', verifiedRoomId, {});

        const verified = io.connect(`${name}-verified`);
        markSocketAuthenticated(verified, 'xarlie', true);
        game.handleJoin(verified, 'Verified', verifiedRoomId, {});

        const verifiedState = verified.latest(stateEvent);
        const expectedName = name === 'elmas' ? 'xarlie' : 'Verified';

        assert.equal(
            verifiedState.players.find(player => player.name === expectedName).isAdmin,
            true,
            `${name} should honor verified administrator identity`
        );
    }
});
