'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const loadGameIsolated = require('./helpers/loadGameIsolated');
const game = loadGameIsolated('elmas');

const db = new Database(loadGameIsolated.databasePath);
const { ensureAccountGameIdentitiesSchema } =
    require('../lib/accountGameIdentities');

db.exec(`
    CREATE TABLE IF NOT EXISTS users (
        username TEXT PRIMARY KEY,
        account_id TEXT UNIQUE
    );

    INSERT OR IGNORE INTO users (username, account_id)
    VALUES ('ikea', 'account-ikea');
`);

ensureAccountGameIdentitiesSchema(db);

let sequence = 0;

class FakeSocket {
    constructor(io, id, authenticatedUsername = null) {
        this.id = id;
        this.data = authenticatedUsername
            ? { authenticatedUsername }
            : {};
        this.server = io;
        this.handlers = new Map();
        this.rooms = new Set();
        this.sent = [];
    }

    on(name, handler) {
        this.handlers.set(name, handler);
    }

    emit(name, payload) {
        this.sent.push({ name, payload });
    }

    join(room) {
        this.rooms.add(room);
    }

    trigger(name, payload) {
        this.handlers.get(name)?.(payload);
    }

    latest(name) {
        return this.sent.filter(item => item.name === name).at(-1)?.payload;
    }
}

class FakeIo {
    constructor() {
        this.sockets = new Set();
    }

    connect(id, username = null) {
        const socket = new FakeSocket(this, id, username);
        this.sockets.add(socket);
        game.handleSocket(this, socket);
        return socket;
    }

    to(room) {
        return {
            emit: (name, payload) => {
                for (const socket of this.sockets) {
                    if (socket.rooms.has(room)) socket.emit(name, payload);
                }
            }
        };
    }
}

test('El MÁS utiliza la identidad autenticada y no el nombre enviado por el cliente', () => {
    const io = new FakeIo();
    const socket = io.connect('elmas-account', 'ikea');
    const roomId = `ELMAS-ACCOUNT-${++sequence}`;

    game.handleJoin(socket, 'nombre-falso', roomId, {
        uuid: 'uuid-controlado-por-cliente'
    });

    const joined = socket.latest('joinedSuccess');

    assert.ok(joined);
    assert.equal(joined.name, 'ikea');
    assert.notEqual(socket.data.uuid, 'uuid-controlado-por-cliente');

    const identity = db.prepare(`
        SELECT account_id, game, player_key
        FROM account_game_identities
        WHERE account_id='account-ikea' AND game='elmas'
    `).get();

    assert.deepEqual(identity, {
        account_id: 'account-ikea',
        game: 'elmas',
        player_key: 'ikea'
    });
});

test('El MÁS impide que un invitado utilice el nombre de una cuenta registrada', () => {
    const io = new FakeIo();
    const socket = io.connect('elmas-guest');
    const roomId = `ELMAS-GUEST-${++sequence}`;

    game.handleJoin(socket, 'ikea', roomId);

    assert.equal(socket.latest('joinedSuccess'), undefined);
    assert.match(socket.latest('joinError'), /cuenta registrada/i);
    assert.equal(socket.rooms.has(`elmas_${roomId}`), false);
});

test('El MÁS exige token de un solo uso y lo rota al reconectar', () => {
    const io = new FakeIo();
    const roomId = `ELMAS-RESUME-${++sequence}`;

    const original = io.connect('elmas-original');
    game.handleJoin(original, 'invitadoseguro', roomId, {
        uuid: 'uuid-falso'
    });

    const joined = original.latest('joinedSuccess');

    assert.match(joined.resumeToken, /^[a-f0-9]{64}$/);

    const takeover = io.connect('elmas-takeover');
    game.handleRejoin(takeover, joined.playerId, roomId, {
        resumeToken: joined.resumeToken
    });

    assert.equal(takeover.latest('joinedSuccess'), undefined);
    assert.ok(takeover.sent.some(item => item.name === 'sessionExpired'));

    original.trigger('disconnect');

    const attacker = io.connect('elmas-attacker');
    game.handleRejoin(attacker, joined.playerId, roomId, {
        uuid: 'uuid-falso'
    });

    assert.equal(attacker.latest('joinedSuccess'), undefined);
    assert.ok(attacker.sent.some(item => item.name === 'sessionExpired'));

    const resumed = io.connect('elmas-resumed');
    game.handleRejoin(resumed, joined.playerId, roomId, {
        resumeToken: joined.resumeToken
    });

    const rotated = resumed.latest('joinedSuccess');

    assert.ok(rotated);
    assert.equal(rotated.playerId, joined.playerId);
    assert.equal(rotated.isRejoin, true);
    assert.notEqual(rotated.resumeToken, joined.resumeToken);

    resumed.trigger('disconnect');

    const replay = io.connect('elmas-replay');
    game.handleRejoin(replay, joined.playerId, roomId, {
        resumeToken: joined.resumeToken
    });

    assert.equal(replay.latest('joinedSuccess'), undefined);
    assert.ok(replay.sent.some(item => item.name === 'sessionExpired'));
});

test('El MÁS no permite recuperar una sesión de cuenta desde otra cuenta', () => {
    const io = new FakeIo();
    const roomId = `ELMAS-ACCOUNT-RESUME-${++sequence}`;

    const original = io.connect('elmas-registered-original', 'ikea');
    game.handleJoin(original, 'ikea', roomId);
    const joined = original.latest('joinedSuccess');

    original.trigger('disconnect');

    const otherAccount = io.connect('elmas-registered-other');
    otherAccount.data.authenticatedUsername = 'otra-cuenta';

    game.handleRejoin(otherAccount, joined.playerId, roomId, {
        resumeToken: joined.resumeToken
    });

    assert.equal(otherAccount.latest('joinedSuccess'), undefined);
    assert.ok(otherAccount.sent.some(item => item.name === 'sessionExpired'));
});


test('El MÁS renombra al jugador desconectado sin modificar otras cuentas de la sala', () => {
    const io = new FakeIo();
    const roomId = `ELMAS-RENAME-${++sequence}`;

    const accountId = 'account-rename-test';

    db.prepare(`
        INSERT OR IGNORE INTO users (username, account_id)
        VALUES ('renombratest', ?)
    `).run(accountId);

    db.prepare(`
        INSERT OR IGNORE INTO users (username, account_id)
        VALUES ('otro', 'account-otro')
    `).run();

    const accountSocket = io.connect('rename-account', 'renombratest');
    const otherSocket = io.connect('rename-other', 'otro');

    game.handleJoin(accountSocket, 'nombre-falso', roomId);
    game.handleJoin(otherSocket, 'nombre-falso', roomId);

    const accountJoined = accountSocket.latest('joinedSuccess');
    const otherJoined = otherSocket.latest('joinedSuccess');

    assert.ok(accountJoined);
    assert.ok(otherJoined);

    // Simular desconexión durante el periodo de recuperación.
    accountSocket.trigger('disconnect');

    assert.equal(
        game.assertCanRenameAccountPlayer(accountId, 'nuevojugador'),
        true
    );

    // Una colisión con otro jugador de la misma sala debe bloquearse.
    assert.throws(
        () => game.assertCanRenameAccountPlayer(accountId, 'otro'),
        /ocupado/
    );

    const result = game.renameAccountPlayer(
        accountId,
        'nuevojugador',
        io
    );

    assert.deepEqual(result, { roomsUpdated: 1 });

    const update = otherSocket.latest('updateElMasList');
    assert.ok(update);

    const renamed = update.players.find(
        player => player.id === accountJoined.playerId
    );

    const untouched = update.players.find(
        player => player.id === otherJoined.playerId
    );

    assert.ok(renamed);
    assert.ok(untouched);

    assert.equal(renamed.name, 'nuevojugador');
    assert.equal(renamed.connected, false);
    assert.equal(untouched.name, 'otro');
    assert.equal(untouched.connected, true);
    assert.equal(renamed.id, accountJoined.playerId);
});
