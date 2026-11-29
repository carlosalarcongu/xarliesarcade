'use strict';

const { test, after } = require('node:test');
after(() => process.exit(0));
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Utils = require('../games/utils');
const lobo = require('../games/lobo');
const torres = require('../games/torres');
const { createEngine } = require('../games/isoItilChallenge');

class MockSocket {
    constructor(id, server) {
        this.id = id;
        this.server = server;
        this.data = {};
        this.handlers = new Map();
        this.emitted = [];
        this.rooms = new Set();
    }
    on(event, fn) { this.handlers.set(event, fn); }
    emit(event, payload) { this.emitted.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    leave(room) { this.rooms.delete(room); }
    to(room) { return { emit: (event, payload) => this.server.emitRoom(room, event, payload, this.id) }; }
    trigger(event, ...args) {
        const fn = this.handlers.get(event);
        if (fn) return fn(...args);
    }
    last(event) { return this.emitted.filter(e => e.event === event).at(-1)?.payload; }
}

class MockIo {
    constructor() {
        this.sockets = new Map();
        this.connectionHandlers = [];
    }
    on(event, fn) {
        if (event === 'connection') this.connectionHandlers.push(fn);
    }
    connect(id, registerFn) {
        const s = new MockSocket(id, this);
        s.server = this;
        this.sockets.set(id, s);
        if (registerFn) registerFn(this, s);
        for (const h of this.connectionHandlers) h(s);
        return s;
    }
    to(target) {
        if (this.sockets.has(target)) {
            return { emit: (event, payload) => this.sockets.get(target).emit(event, payload) };
        }
        return { emit: (event, payload) => this.emitRoom(target, event, payload) };
    }
    emitRoom(room, event, payload, exceptId) {
        for (const s of this.sockets.values()) {
            if (s.id !== exceptId && s.rooms.has(room)) s.emit(event, payload);
        }
    }
}

test('Utils.handleDisconnect conserva al jugador durante 25+ minutos y no lo expulsa si ya reconectó', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const players = [
        Utils.createPlayer('sock-1', 'Carlos'),
        Utils.createPlayer('sock-2', 'Laura')
    ];
    let emptied = false;

    assert.equal(Utils.handleDisconnect('sock-1', players, () => { emptied = true; }), true);
    assert.equal(players[0].connected, false);

    // Simular 25 minutos con el teléfono bloqueado
    t.mock.timers.tick(25 * 60 * 1000);
    assert.equal(players.length, 2, 'El jugador sigue en la sala tras 25 minutos');
    assert.equal(emptied, false);

    // El jugador desbloquea el móvil y reconecta con un nuevo socket
    players[0].connected = true;
    players[0].socketId = 'sock-1-new';

    // Avanzar más allá de las 6 horas: como ya reconectó, el timer antiguo no debe expulsarlo
    t.mock.timers.tick(6 * 60 * 60 * 1000);
    assert.equal(players.length, 2, 'Un jugador reconectado nunca debe ser eliminado por un timer antiguo');

    // Si vuelve a desconectarse y pasan 6 horas sin volver, entonces sí se limpia
    Utils.handleDisconnect('sock-1-new', players, () => { emptied = true; });
    Utils.handleDisconnect('sock-2', players, () => { emptied = true; });
    t.mock.timers.tick(6 * 60 * 60 * 1000 + 100);
    assert.equal(players.length, 0);
    assert.equal(emptied, true);
});

test('Lobo mantiene la partida y los roles intactos cuando todos apagan el móvil 25 minutos y vuelven', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = new MockIo();
    const names = ['Ana', 'Beto', 'Clara', 'Diego'];
    const sockets = names.map((n, i) => io.connect(`lobo-s-${i}`, lobo.handleSocket));

    lobo.handleJoin(sockets[0], 'Ana', 'LOBO-TEST', { uuid: 'u0' });
    const joinedHost = sockets[0].last('joinedSuccess');
    assert.ok(joinedHost);
    const roomId = joinedHost.roomId;

    const savedPlayers = [{ id: joinedHost.playerId, name: 'Ana', uuid: 'u0', resumeToken: joinedHost.resumeToken }];
    for (let i = 1; i < names.length; i += 1) {
        lobo.handleJoin(sockets[i], names[i], roomId, { uuid: `u${i}` });
        const j = sockets[i].last('joinedSuccess');
        savedPlayers.push({ id: j.playerId, name: names[i], uuid: `u${i}`, resumeToken: j.resumeToken });
    }

    // Iniciar partida
    sockets[0].trigger('loboAction', { roomId, playerId: joinedHost.playerId, action: { type: 'startGame' } });

    // Todos los jugadores bloquean el teléfono (desconexión de todos los sockets)
    for (const s of sockets) s.trigger('disconnect');

    // Transcurren 25 minutos hablando en persona con las pantallas apagadas
    t.mock.timers.tick(25 * 60 * 1000);

    // Un jugador desbloquea el móvil y emite rejoin con un nuevo socket
    const reconnected = io.connect('lobo-reconnected', lobo.handleSocket);
    lobo.handleRejoin(reconnected, savedPlayers[1].id, roomId, {
        uuid: savedPlayers[1].uuid,
        resumeToken: savedPlayers[1].resumeToken
    });

    const rejoinRes = reconnected.last('joinedSuccess');
    assert.ok(rejoinRes, 'La sala sigue activa y acepta rejoin tras 25 minutos');
    assert.equal(rejoinRes.isRejoin, true);
    assert.equal(reconnected.last('sessionExpired'), undefined);

    // Limpiar sala de prueba
    for (const p of savedPlayers) lobo.handleLeave(p.id, roomId, io, true);
});

test('Torres mantiene la palabra oculta y la sala activa tras 25 minutos de pantallas apagadas', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const io = new MockIo();
    const s1 = io.connect('torres-s1', torres.handleSocket);
    const s2 = io.connect('torres-s2', torres.handleSocket);

    torres.handleJoin(s1, 'Mario', 'TORRES-TEST', { uuid: 'tu1' });
    const j1 = s1.last('joinedSuccess');
    assert.ok(j1);
    const roomId = j1.roomId;

    torres.handleJoin(s2, 'Elena', roomId, { uuid: 'tu2' });
    const j2 = s2.last('joinedSuccess');
    assert.ok(j2);

    s1.trigger('torresAction', { roomId, playerId: j1.playerId, action: { type: 'startGame' } });

    // Ambos apagan el móvil durante 25 minutos
    s1.trigger('disconnect');
    s2.trigger('disconnect');
    t.mock.timers.tick(25 * 60 * 1000);

    const s2Back = io.connect('torres-s2-back', torres.handleSocket);
    torres.handleRejoin(s2Back, j2.playerId, roomId, { uuid: 'tu2', resumeToken: j2.resumeToken });
    assert.equal(s2Back.last('joinedSuccess')?.isRejoin, true);
    assert.equal(s2Back.last('sessionExpired'), undefined);

    torres.handleLeave(j1.playerId, roomId, io, true);
    torres.handleLeave(j2.playerId, roomId, io, true);
});

test('ISO & ITIL Challenge conserva partida en curso durante 2 horas sin actividad y permite iso:resume', () => {
    let nowMs = 1_000_000;
    const io = new MockIo();
    const engine = createEngine({ now: () => nowMs, startCleanup: false });
    engine.init(io);

    const host = io.connect('iso-host');
    const player = io.connect('iso-player');
    let created;
    host.trigger('iso:host:create', { questionCount: 5, seconds: 30 }, (res) => { created = res; });
    let joined;
    player.trigger('iso:player:join', { code: created.code, name: 'Nora' }, (res) => { joined = res; });
    host.trigger('iso:host:start', { code: created.code, token: created.hostToken });

    host.trigger('disconnect');
    player.trigger('disconnect');

    // Avanzar 2 horas (120 min) en partida activa
    nowMs += 2 * 60 * 60 * 1000;
    engine.cleanup();
    assert.equal(engine.matches.has(created.code), true, 'La partida activa sigue disponible tras 2 horas');

    const playerBack = io.connect('iso-player-back');
    let resumed;
    playerBack.trigger('iso:resume', { role: 'player', code: created.code, token: joined.playerToken }, (res) => { resumed = res; });
    assert.equal(resumed.ok, true);
    assert.equal(resumed.state.name, 'Nora');
});

test('El cliente registra hooks de reconexión automática en visibilitychange y connect', () => {
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'main.js'), 'utf8');
    const isoSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'isoitil.js'), 'utf8');

    assert.ok(mainSrc.includes("document.addEventListener('visibilitychange'") && mainSrc.includes('resumeActiveRoom'));
    assert.ok(mainSrc.includes("socket.on('connect'") && mainSrc.includes('resumeActiveRoom'));
    assert.ok(isoSrc.includes('resumeSession: () =>'));
});

test('ISO & ITIL Challenge permite salir de sala (iso:leave) y cerrar lobby limpiando salas activas', () => {
    const io = new MockIo();
    const engine = createEngine({ startCleanup: false });
    engine.init(io);

    const host = io.connect('iso-leave-host');
    const p1 = io.connect('iso-leave-p1');
    const p2 = io.connect('iso-leave-p2');

    let created;
    host.trigger('iso:host:create', { questionCount: 5, seconds: 30 }, (res) => { created = res; });
    assert.equal(engine.getRooms().length, 1);

    let joined1;
    p1.trigger('iso:player:join', { code: created.code, name: 'Carlos' }, (res) => { joined1 = res; });
    p2.trigger('iso:player:join', { code: created.code, name: 'Lucia' }, () => {});
    assert.equal(engine.getRooms()[0].players, 2);

    // Un jugador pulsa Salir -> baja el contador de jugadores
    p1.trigger('iso:leave', { role: 'player', code: created.code, token: joined1.playerToken });
    assert.equal(engine.getRooms()[0].players, 1);

    // El anfitrión pulsa Salir / Cerrar en el lobby -> la sala desaparece del listado activo
    host.trigger('iso:leave', { role: 'host', code: created.code, token: created.hostToken });
    assert.equal(engine.getRooms().length, 0);
});

test('ISO & ITIL Challenge incluye al creador de la sala como jugador activo con puntuación propia', () => {
    const io = new MockIo();
    const engine = createEngine({ startCleanup: false });
    engine.init(io);

    const host = io.connect('iso-creator-host');
    const p2 = io.connect('iso-creator-p2');

    let created;
    host.trigger('iso:host:create', { name: 'Xarlie', questionCount: 5, seconds: 30 }, (res) => { created = res; });
    assert.equal(created.ok, true);
    assert.ok(created.playerId);
    assert.equal(created.players.length, 1);
    assert.equal(created.players[0].name, 'Xarlie');
    assert.equal(engine.getRooms()[0].players, 1);

    p2.trigger('iso:player:join', { code: created.code, name: 'Ana' }, () => {});
    assert.equal(engine.getRooms()[0].players, 2);

    host.trigger('iso:host:start', { code: created.code, token: created.hostToken }, () => {});
    let answerRes;
    host.trigger('iso:player:answer', { answerIndex: 0 }, (res) => { answerRes = res; });
    assert.equal(answerRes.ok, true);
    assert.equal(answerRes.answered, true);
});

test('ISO & ITIL Challenge no duplica salas cuando init y handleSocket se ejecutan en el mismo socket', () => {
    const io = new MockIo();
    const engine = createEngine({ startCleanup: false });
    engine.init(io);

    const host = io.connect('iso-dedup-host');
    engine.handleSocket(io, host);

    let createdCount = 0;
    host.trigger('iso:host:create', { name: 'Xarlie', questionCount: 5, seconds: 20 }, (res) => {
        if (res?.ok) createdCount += 1;
    });

    assert.equal(createdCount, 1);
    assert.equal(engine.getRooms().length, 1);
});
