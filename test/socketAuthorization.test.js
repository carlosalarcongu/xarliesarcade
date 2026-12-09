'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
    markSocketAuthenticated,
    isSocketAdmin,
    bindSocketGamePlayer,
    isSocketBoundToGamePlayer,
    clearSocketGamePlayerBinding
} = require('../lib/socketAuthorization');

test('client supplied usernames do not grant administrative access', () => {
    const socket = { data: { user: 'musero', admin: 'musero' } };
    assert.equal(isSocketAdmin(socket), false);
});

test('only a verified socket principal in the allowlist is administrative', () => {
    const socket = { data: {} };
    assert.equal(markSocketAuthenticated(socket, '  XARLIE ', true), true);
    assert.equal(socket.data.authenticatedUsername, 'xarlie');
    assert.equal(isSocketAdmin(socket), true);
    // xarlie es el único administrador de la página.
    for (const former of ['musero', 'japa', 'administrador m', 'administrador g', 'administrador de mus']) {
        assert.equal(isSocketAdmin({ data: { authenticatedUsername: former } }), false, former);
    }
    assert.equal(isSocketAdmin({ data: { authenticatedUsername: 'ordinary-user' } }), false);
});

test('failed verification clears any previous principal', () => {
    const socket = { data: { authenticatedUsername: 'xarlie' } };
    assert.equal(markSocketAuthenticated(socket, 'xarlie', false), false);
    assert.equal(isSocketAdmin(socket), false);
});

test('server derives administrative authorization from password verification and not action payload names', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(source, /socket\.on\('verifyPassword'[\s\S]*?markSocketAuthenticated\(socket, lowerName, isValid\)/);
    assert.match(source, /socket\.on\('db_admin_action',[\s\S]*?isSocketAdmin\(socket\)/);
    assert.match(source, /socket\.on\('adminManageAnnouncements',[\s\S]*?isSocketAdmin\(socket\)/);
});


test('un socket solo puede abandonar el jugador que el servidor le vinculó', () => {
    const socket = {
        id: 'socket-ana',
        data: { gameRooms: { impostor: 'MADRID' } }
    };
    const ownSession = {
        playerId: 'player-ana',
        room: 'impostor',
        roomId: 'MADRID'
    };

    assert.equal(isSocketBoundToGamePlayer(socket, ownSession), false);
    assert.equal(bindSocketGamePlayer(socket, ownSession), true);
    assert.equal(isSocketBoundToGamePlayer(socket, ownSession), true);

    assert.equal(isSocketBoundToGamePlayer(socket, {
        playerId: 'player-carlos',
        room: 'impostor',
        roomId: 'MADRID'
    }), false);

    assert.equal(isSocketBoundToGamePlayer(socket, {
        playerId: 'player-ana',
        room: 'impostor',
        roomId: 'SEVILLA'
    }), false);

    assert.equal(clearSocketGamePlayerBinding(socket, ownSession), true);
    assert.equal(isSocketBoundToGamePlayer(socket, ownSession), false);
});

test('la vinculación de jugador no admite datos malformados', () => {
    const socket = { id: 'socket-test', data: { gameRooms: {} } };

    assert.equal(bindSocketGamePlayer(socket, null), false);
    assert.equal(bindSocketGamePlayer(socket, []), false);
    assert.equal(bindSocketGamePlayer(socket, {
        playerId: '__proto__',
        room: 'impostor',
        roomId: 'MADRID'
    }), true);

    assert.equal(isSocketBoundToGamePlayer(socket, {
        playerId: '__proto__',
        room: 'impostor',
        roomId: 'MADRID'
    }), false);
});


test('leaveGame comprueba la propiedad del jugador antes de llamar a handleLeave', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const start = source.indexOf("socket.on('leaveGame'");
    assert.notEqual(start, -1);

    const end = source.indexOf("\n    });", start);
    assert.notEqual(end, -1);

    const handler = source.slice(start, end);
    assert.match(handler, /isSocketBoundToGamePlayer\(socket/);
    assert.ok(
        handler.indexOf('isSocketBoundToGamePlayer') < handler.indexOf('module.handleLeave'),
        'la autorización debe ejecutarse antes de eliminar al jugador'
    );
});

test('joining someone else\'s room does not transfer room authorship', () => {
    const auth = require('../lib/socketAuthorization');
    auth.clearCreatedRoomsForTests();

    const creator = { id: 'creator', data: { clientUuid: 'uuid-creator', enforceRegisteredRoomCreation: true } };
    const joiner = { id: 'joiner', data: { clientUuid: 'uuid-joiner', enforceRegisteredRoomCreation: true } };

    // server.js registra la sala en cada joinedSuccess que no es una reconexión,
    // incluido el del jugador que entra en una sala ya existente.
    auth.registerCreatedRoom(creator, 'guerra7', 'G7-ROOM-0001');
    auth.registerCreatedRoom(joiner, 'guerra7', 'G7-ROOM-0001');

    assert.equal(auth.getActiveRoomsCountForSocket(creator), 1);
    assert.equal(auth.getActiveRoomsCountForSocket(joiner), 0);
    assert.equal(auth.canSocketCreateRoom(joiner), true, 'an anonymous joiner can still create one room');
    assert.equal(auth.canSocketCreateRoom(creator), false, 'the anonymous creator keeps the one-room limit');

    auth.unregisterCreatedRoom('guerra7', 'G7-ROOM-0001');
    assert.equal(auth.getActiveRoomsCountForSocket(creator), 0);
    auth.clearCreatedRoomsForTests();
});
