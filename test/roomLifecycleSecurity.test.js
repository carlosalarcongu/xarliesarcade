'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');

const Utils = require('../games/utils');
const impostor = require('../games/impostor');
const lobo = require('../games/lobo');
const tabu = require('../games/tabu');

function createMockSocket(id) {
    const emitter = new EventEmitter();
    const emitted = [];
    const joined = new Set();
    return {
        id,
        data: {},
        emitted,
        joined,
        on: emitter.on.bind(emitter),
        emit(event, payload) {
            emitted.push({ event, payload });
            return true;
        },
        trigger(event, ...args) {
            emitter.emit(event, ...args);
        },
        join(room) {
            joined.add(room);
        },
        leave(room) {
            joined.delete(room);
        },
        to() {
            return { emit() {} };
        }
    };
}

function createMockIo() {
    const broadcasts = [];
    return {
        broadcasts,
        on() {},
        to(room) {
            return {
                emit(event, payload) {
                    broadcasts.push({ room, event, payload });
                }
            };
        }
    };
}

test('Utils valida roomIds seguros y cancela timeouts de desconexión', () => {
    assert.equal(Utils.isValidRoomId('MADRID'), true);
    assert.equal(Utils.isValidRoomId('Sala_1-OK'), true);
    assert.equal(Utils.isValidRoomId('__proto__'), false);
    assert.equal(Utils.isValidRoomId('constructor'), false);
    assert.equal(Utils.isValidRoomId('prototype'), false);
    assert.equal(Utils.isValidRoomId(''), false);
    assert.equal(Utils.isValidRoomId(null), false);

    const player = Utils.createPlayer('s1', 'Carlos');
    const players = [player];
    let emptied = false;

    const changed = Utils.handleDisconnect('s1', players, () => { emptied = true; }, { graceMs: 5000 });
    assert.equal(changed, true);
    assert.equal(player.connected, false);
    assert.ok(player.timeout);

    Utils.cancelDisconnectTimeout(player);
    assert.equal(player.timeout, null);
    assert.equal(emptied, false);
});


test('getRooms devuelve playerNames/createdAt y forceCloseRoom cierra sala y expulsa sockets', () => {
    const roomId = 'TEST_ADMIN_CLOSE_' + Date.now();
    const s1 = createMockSocket('sock_admin_1');
    const s2 = createMockSocket('sock_player_2');
    s1.server = createMockIo();
    s2.server = s1.server;

    impostor.handleJoin(s1, 'xarlie', roomId, { uuid: 'uuid-1' });
    impostor.handleJoin(s2, 'invitado1', roomId, { uuid: 'uuid-2' });

    const roomsBefore = impostor.getRooms();
    const targetRoom = roomsBefore.find(r => r.id === roomId);
    assert.ok(targetRoom, 'La sala debe existir en getRooms()');
    assert.equal(targetRoom.players, 2);
    assert.deepEqual(targetRoom.playerNames, ['xarlie', 'invitado1']);
    assert.equal(typeof targetRoom.createdAt, 'number');

    let leftChannel = null;
    const mockIo = {
        to(channel) {
            return {
                emit(event, payload) {
                    mockIo.lastEmit = { channel, event, payload };
                }
            };
        },
        in(channel) {
            return {
                socketsLeave(ch) {
                    leftChannel = ch;
                }
            };
        }
    };

    const closed = impostor.forceCloseRoom(mockIo, roomId, 'Cerrada por prueba');
    assert.equal(closed, true);
    assert.equal(mockIo.lastEmit.channel, 'impostor_' + roomId);
    assert.equal(mockIo.lastEmit.event, 'roomClosedByAdmin');
    assert.equal(mockIo.lastEmit.payload.roomId, roomId);
    assert.equal(leftChannel, 'impostor_' + roomId);

    const roomsAfter = impostor.getRooms();
    assert.equal(roomsAfter.some(r => r.id === roomId), false);
});
