'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Database = require('better-sqlite3');

const root = require('node:path').resolve(__dirname, '..');
const source = fs.readFileSync(`${root}/server.js`, 'utf8');

const auth = require(`${root}/lib/socketAuthorization`);
const Utils = require(`${root}/games/utils`);
const loadGameIsolated = require(`${root}/test/helpers/loadGameIsolated`);

function matchingBrace(text, open) {
    let depth = 0;
    let quote = null;
    let escaped = false;
    let lineComment = false;
    let blockComment = false;

    for (let i = open; i < text.length; i++) {
        const c = text[i];
        const next = text[i + 1];

        if (lineComment) {
            if (c === '\n') lineComment = false;
            continue;
        }

        if (blockComment) {
            if (c === '*' && next === '/') {
                blockComment = false;
                i++;
            }
            continue;
        }

        if (quote) {
            if (escaped) {
                escaped = false;
                continue;
            }
            if (c === '\\') {
                escaped = true;
                continue;
            }
            if (c === quote) quote = null;
            continue;
        }

        if (c === '/' && next === '/') {
            lineComment = true;
            i++;
            continue;
        }

        if (c === '/' && next === '*') {
            blockComment = true;
            i++;
            continue;
        }

        if (c === "'" || c === '"' || c === '`') {
            quote = c;
            continue;
        }

        if (c === '{') depth++;
        if (c === '}' && --depth === 0) return i;
    }

    throw new Error('No se encontró el cierre de un bloque JavaScript');
}

function extractFunctionDeclaration(name) {
    const start = source.indexOf(`function ${name}(`);
    assert.notEqual(start, -1, `No existe ${name} en server.js`);

    const open = source.indexOf('{', start);
    const close = matchingBrace(source, open);

    return source.slice(start, close + 1);
}

function extractSocketHandler(event, signature) {
    const marker = `socket.on('${event}',`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `No existe el evento ${event}`);

    const signatureStart = source.indexOf(signature, start);
    assert.notEqual(signatureStart, -1, `No existe la firma de ${event}`);

    const arrow = source.indexOf('=>', signatureStart);
    assert.notEqual(arrow, -1, `No existe la función de ${event}`);

    const open = source.indexOf('{', arrow);
    const close = matchingBrace(source, open);

    return source.slice(signatureStart, close + 1);
}

class FakeIo {
    constructor() {
        this.events = [];
        this.leaveCalls = [];
        this.sockets = { sockets: new Map() };
        this.engine = { clientsCount: 0 };
    }

    add(socket) {
        this.sockets.sockets.set(socket.id, socket);
        this.engine.clientsCount = this.sockets.sockets.size;
    }

    emit(event, payload) {
        this.events.push({ channel: '*', event, payload });
        for (const socket of this.sockets.sockets.values()) {
            socket.emit(event, payload);
        }
    }

    to(channel) {
        return {
            emit: (event, payload) => {
                this.events.push({ channel, event, payload });
                for (const socket of this.sockets.sockets.values()) {
                    if (socket.rooms.has(channel)) socket.emit(event, payload);
                }
            }
        };
    }

    in(channel) {
        return {
            emit: (event, payload) => {
                this.to(channel).emit(event, payload);
            },
            socketsLeave: room => {
                this.leaveCalls.push({ channel, room });
                for (const socket of this.sockets.sockets.values()) {
                    socket.rooms.delete(room);
                }
            }
        };
    }
}

class FakeSocket {
    constructor(io, id) {
        this.id = id;
        this.data = {};
        this.server = io;
        this.handshake = { auth: {}, query: {} };
        this.rooms = new Set([id]);
        this.events = [];
        this.handlers = new Map();
    }

    on(event, handler) {
        this.handlers.set(event, handler);
    }

    emit(event, payload) {
        this.events.push({ event, payload });
    }

    join(room) {
        this.rooms.add(room);
    }

    leave(room) {
        this.rooms.delete(room);
    }

    to(channel) {
        return this.server.to(channel);
    }

    latest(event) {
        return this.events.filter(item => item.event === event).at(-1)?.payload;
    }
}

function createHandler(dependencies) {
    const authSource = extractFunctionDeclaration('isAuthorizedAdminSocket');

    const authorize = new Function(
        'isSocketAdmin',
        'db',
        'ADMIN_USERNAMES',
        'markSocketAuthenticated',
        `return (${authSource});`
    )(
        auth.isSocketAdmin,
        dependencies.db,
        auth.ADMIN_USERNAMES,
        auth.markSocketAuthenticated
    );

    const handlerSource = extractSocketHandler(
        'admin:closeRoom',
        '(data, callback)'
    );

    return new Function(
        'socket',
        'db',
        'io',
        'gamesModules',
        'isAuthorizedAdminSocket',
        'clearSocketGamePlayerBinding',
        'Utils',
        'unregisterCreatedRoom',
        'broadcastHubRoomsAndAdminLive',
        `return (${handlerSource});`
    )(
        dependencies.socket,
        dependencies.db,
        dependencies.io,
        dependencies.gamesModules,
        authorize,
        auth.clearSocketGamePlayerBinding,
        Utils,
        auth.unregisterCreatedRoom,
        dependencies.broadcast
    );
}

test('admin:closeRoom autoriza, cierra la sala y limpia los sockets', () => {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE sessions (
            token TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            is_authenticated INTEGER NOT NULL
        );
    `);

    const adminToken = 'test-admin-token';
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(
        adminToken, 'xarlie', 1
    );
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(
        'ordinary-user-token', 'usuario_normal', 1
    );

    auth.clearCreatedRoomsForTests();

    try {
        const game = loadGameIsolated('lobo');
        const io = new FakeIo();

        if (typeof game.init === 'function') game.init(io);

        const roomId = `LHADMIN${Date.now().toString(36).toUpperCase()}`;
        const channel = `lobo_${roomId}`;
        const bindingKey = `lobo\u0000${roomId}`;

        const first = new FakeSocket(io, 'lobo-player-1');
        const second = new FakeSocket(io, 'lobo-player-2');
        const adminSocket = new FakeSocket(io, 'admin-socket');
        const ordinarySocket = new FakeSocket(io, 'ordinary-socket');

        for (const socket of [first, second, adminSocket, ordinarySocket]) {
            io.add(socket);
        }

        game.handleJoin(first, 'JugadorA', roomId, { uuid: 'uuid-a' });
        game.handleJoin(second, 'JugadorB', roomId, { uuid: 'uuid-b' });

        first.join(channel);
        second.join(channel);

        for (const [socket, playerId] of [
            [first, 'player-a'],
            [second, 'player-b']
        ]) {
            Utils.setSocketGameRoom(socket, 'lobo', roomId);
            assert.equal(auth.bindSocketGamePlayer(socket, {
                playerId,
                room: 'lobo',
                roomId
            }), true);
        }

        auth.registerCreatedRoom(first, 'lobo', roomId);

        assert.ok(
            game.getRooms().some(room => room.id === roomId),
            'La sala de prueba debería existir'
        );

        assert.equal(
            auth.getActiveRoomsCountForSocket(first),
            1,
            'La sala debería constar en el registro de salas creadas'
        );

        let broadcastCount = 0;
        let roomsAtBroadcast = null;
        let forceCloseCalls = 0;

        const gameModule = Object.create(game);
        gameModule.forceCloseRoom = (...args) => {
            forceCloseCalls++;
            return game.forceCloseRoom(...args);
        };

        const dependencies = {
            socket: null,
            db,
            io,
            gamesModules: { lobo: gameModule },
            broadcast: () => {
                broadcastCount++;
                roomsAtBroadcast = game.getRooms();
            }
        };

        // 1. Un usuario normal no puede cerrar la sala.
        dependencies.socket = ordinarySocket;
        const ordinaryHandler = createHandler(dependencies);

        let denied = null;
        ordinaryHandler(
            { game: 'lobo', roomId },
            result => { denied = result; }
        );

        assert.equal(denied?.success, false,
            'El usuario normal debería recibir denegación');
        assert.match(denied.error, /Acceso denegado/i);
        assert.equal(forceCloseCalls, 0,
            'No debe ejecutarse forceCloseRoom sin autorización');
        assert.ok(game.getRooms().some(room => room.id === roomId),
            'La sala debe seguir abierta tras el rechazo');
        assert.equal(broadcastCount, 0,
            'No debería emitirse una actualización tras el rechazo');

        // 2. El administrador se autentica mediante una sesión real de SQLite.
        dependencies.socket = adminSocket;
        const adminHandler = createHandler(dependencies);

        let result = null;
        adminHandler(
            { game: 'lobo', roomId, sessionToken: adminToken },
            response => { result = response; }
        );

        assert.deepEqual(result, {
            success: true,
            game: 'lobo',
            roomId
        }, 'El administrador debería cerrar la sala correctamente');

        assert.equal(forceCloseCalls, 1,
            'El cierre real del módulo debería ejecutarse una vez');

        // 3. La sala desaparece y el canal queda vacío.
        assert.equal(
            game.getRooms().some(room => room.id === roomId),
            false,
            'La sala no debería seguir activa'
        );

        assert.ok(
            io.leaveCalls.some(call =>
                call.channel === channel && call.room === channel
            ),
            'Debe ejecutarse socketsLeave sobre el canal correcto'
        );

        for (const socket of [first, second]) {
            assert.equal(socket.rooms.has(channel), false,
                `${socket.id}: debe ser expulsado del canal`);

            assert.equal(
                socket.data.gamePlayerBindings?.[bindingKey],
                undefined,
                `${socket.id}: debe eliminarse su binding`
            );

            assert.equal(socket.data.gameRooms?.lobo, undefined,
                `${socket.id}: debe eliminarse gameRooms`);

            assert.equal(socket.data.liveRoom, null,
                `${socket.id}: liveRoom debe quedar a null`);

            assert.equal(socket.data.liveRoomId, null,
                `${socket.id}: liveRoomId debe quedar a null`);

            assert.equal(socket.data.roomId, null,
                `${socket.id}: roomId debe quedar a null`);

            assert.equal(socket.data.liveScreen, 'hubScreen',
                `${socket.id}: debe regresar al Hub`);

            const closeEvent = socket.latest('roomClosedByAdmin');
            assert.equal(closeEvent?.game, 'lobo');
            assert.equal(closeEvent?.roomId, roomId);
        }

        // 4. Debe desaparecer también el registro de salas creadas.
        assert.equal(
            auth.getActiveRoomsCountForSocket(first),
            0,
            'Debe eliminarse el registro de la sala cerrada'
        );

        // 5. El Hub debe recibir una actualización posterior al cierre.
        assert.equal(broadcastCount, 1,
            'Debe actualizarse el Hub exactamente una vez');

        assert.ok(
            Array.isArray(roomsAtBroadcast) &&
            !roomsAtBroadcast.some(room => room.id === roomId),
            'El Hub debe recibir la lista sin la sala cerrada'
        );

        // 6. No se debe aceptar un juego desconocido.
        let invalid = null;
        adminHandler(
            { game: 'juego_inexistente', roomId, sessionToken: adminToken },
            response => { invalid = response; }
        );

        assert.equal(invalid?.success, false);
        assert.equal(forceCloseCalls, 1,
            'Un juego desconocido no debe ejecutar forceCloseRoom');

    } finally {
        auth.clearCreatedRoomsForTests();
        db.close();
    }
});
