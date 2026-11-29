'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');

const Utils = require('../games/utils');
const { createEngine } = require('../games/isoItilChallenge');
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

test('ISO & ITIL: creación idempotente por host y reingreso restaura online=true', () => {
    const io = createMockIo();
    const engine = createEngine({ startCleanup: false });
    engine.init(io);

    const hostSocket = createMockSocket('host-1');
    engine.handleSocket(io, hostSocket);

    let firstRes = null;
    hostSocket.trigger('iso:host:create', { name: 'Xarlie', mode: 'TABOO', questionCount: 2, seconds: 20 }, (res) => {
        firstRes = res;
    });
    assert.equal(firstRes?.ok, true);
    assert.equal(engine.matches.size, 1);

    // Reintento duplicado de creación desde el mismo socket en lobby
    let secondRes = null;
    hostSocket.trigger('iso:host:create', { name: 'Xarlie', mode: 'TABOO', questionCount: 2, seconds: 20 }, (res) => {
        secondRes = res;
    });
    assert.equal(secondRes?.ok, true);
    assert.equal(secondRes.code, firstRes.code);
    assert.equal(engine.matches.size, 1);

    // Jugador entra, se desconecta y vuelve a entrar con el mismo nombre
    const playerSocket1 = createMockSocket('player-1');
    engine.handleSocket(io, playerSocket1);
    let joinRes = null;
    playerSocket1.trigger('iso:player:join', { code: firstRes.code, name: 'Ana' }, (res) => {
        joinRes = res;
    });
    assert.equal(joinRes?.ok, true);

    // Mientras sigue online, no permite nombre duplicado
    const intruderSocket = createMockSocket('intruder-1');
    engine.handleSocket(io, intruderSocket);
    let dupRes = null;
    intruderSocket.trigger('iso:player:join', { code: firstRes.code, name: 'ana' }, (res) => {
        dupRes = res;
    });
    assert.equal(dupRes?.ok, false);

    // Desconexión y reentrada
    playerSocket1.trigger('disconnect');
    const game = engine.matches.get(firstRes.code);
    const ana = game.players.get(joinRes.playerId);
    assert.equal(ana.online, false);

    const playerSocket2 = createMockSocket('player-2');
    engine.handleSocket(io, playerSocket2);
    let rejoinRes = null;
    playerSocket2.trigger('iso:player:join', { code: firstRes.code, name: 'Ana' }, (res) => {
        rejoinRes = res;
    });
    assert.equal(rejoinRes?.ok, true);
    assert.equal(ana.online, true);
    assert.equal(ana.socketId, 'player-2');

    // Al iniciar partida en TABOO, Ana recibe estado porque online === true
    hostSocket.trigger('iso:host:start', { code: firstRes.code, token: firstRes.hostToken });
    const tabooStateMsg = io.broadcasts.find((m) => m.room === 'player-2' && m.event === 'iso:taboo:state');
    assert.ok(tabooStateMsg, 'El jugador reincorporado debe recibir iso:taboo:state');

    if (game.timer) clearTimeout(game.timer);
});

test('Impostor, Lobo y Tabú rechazan claves reservadas e IDs inválidos sin contaminar el prototipo', () => {
    for (const [label, mod] of [['impostor', impostor], ['lobo', lobo], ['tabu', tabu]]) {
        for (const badId of ['__proto__', 'constructor', 'prototype', '../etc', '']) {
            if (!badId) continue;
            const sBad = createMockSocket(`${label}-${badId}`);
            mod.handleJoin(sBad, 'Carlos', badId, {});
            assert.ok(sBad.emitted.some((e) => e.event === 'joinError'), `${label} debe rechazar ${badId}`);
            assert.equal(({}).players, undefined);
        }
    }
});
