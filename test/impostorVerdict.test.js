'use strict';

// El Impostor: veredicto único (CIVILES GANAN / IMPOSTORES GANAN) decidido
// solo por el administrador de la sala o un administrador real presente.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const loadGameIsolated = require('./helpers/loadGameIsolated');

let impostor;

class FakeSocket {
    constructor(io, id) { this.id = id; this.data = {}; this.server = io; this.handlers = new Map(); this.rooms = new Set([id]); this.sent = []; }
    on(event, callback) { this.handlers.set(event, callback); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    trigger(event, payload) { this.handlers.get(event)?.(payload); }
    all(event) { return this.sent.filter(item => item.event === event).map(item => item.payload); }
    latest(event) { return this.all(event).at(-1); }
}

class FakeIo {
    constructor() { this.sockets = new Set(); }
    connect(id) { const socket = new FakeSocket(this, id); this.sockets.add(socket); impostor.handleSocket(this, socket); return socket; }
    to(room) { return { emit: (event, payload) => {
        for (const socket of this.sockets) if (socket.rooms.has(room)) socket.emit(event, payload);
    } }; }
}

test.before(() => {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec('CREATE TABLE IF NOT EXISTS impostor_data (categoria TEXT, aux1 TEXT, palabra TEXT, pista TEXT)');
    if (!db.prepare('SELECT 1 FROM impostor_data LIMIT 1').get()) {
        db.prepare('INSERT INTO impostor_data VALUES (?, ?, ?, ?)').run('TEST', 'Prueba', 'Faro', 'Luz');
    }
    db.close();
    delete require.cache[require.resolve('../games/impostor')];
    impostor = loadGameIsolated('impostor');
});

let roomCounter = 0;
const openRooms = [];

// El juego admite cuatro salas a la vez: cada test cierra las suyas.
test.afterEach(() => {
    while (openRooms.length) impostor.forceCloseRoom(null, openRooms.pop());
});

// Sala con anfitrión (creador) y dos jugadores más, partida empezada.
function startedRoom(extra = 0) {
    const io = new FakeIo();
    const roomId = `verdict-${Date.now()}-${roomCounter++}`;
    openRooms.push(roomId);
    const names = ['Host', 'Bea', 'Carla', ...Array.from({ length: extra }, (_, i) => `Extra${i}`)];
    const players = names.map((name, index) => {
        const socket = io.connect(`${roomId}-${index}`);
        impostor.handleJoin(socket, name, roomId, { uuid: `${roomId}-uuid-${index}` });
        return socket;
    });

    const originalSetTimeout = global.setTimeout;
    const pending = [];
    try {
        global.setTimeout = callback => { pending.push(callback); return pending.length; };
        players[0].trigger('impostor_action', { type: 'startGame' });
    } finally {
        global.setTimeout = originalSetTimeout;
    }
    pending.forEach(callback => callback());
    return { io, roomId, players };
}

const state = socket => socket.latest('updateState');

// Lanza startGame ejecutando al momento los temporizadores del reparto.
function triggerStart(socket) {
    const originalSetTimeout = global.setTimeout;
    const pending = [];
    try {
        global.setTimeout = callback => { pending.push(callback); return pending.length; };
        socket.trigger('impostor_action', { type: 'startGame' });
    } finally {
        global.setTimeout = originalSetTimeout;
    }
    pending.forEach(callback => callback());
}

test('el creador de la sala puede declarar el resultado y todos lo reciben', () => {
    const { players } = startedRoom();
    players[0].trigger('impostor_action', { type: 'verdict', winner: 'CIVILS' });

    for (const socket of players) {
        const summary = socket.latest('gameSummary');
        assert.equal(summary.winner, 'CIVILS');
        assert.equal(summary.decidedBy, 'Host');
        assert.equal(summary.word, 'Faro');
        assert.equal(summary.impostorsData.length, 1);
        assert.deepEqual(state(socket).verdict, { winner: 'CIVILS', decidedBy: 'Host' });
    }
});

test('solo el anfitrión decide: un admin de la plataforma que no es anfitrión, no', () => {
    const { players } = startedRoom();
    // Bea inicia sesión como admin después de entrar: no es anfitriona.
    players[1].data.authenticatedUsername = 'xarlie';
    assert.equal(state(players[1]).players.find(p => p.name === 'Bea').isAdmin, false);

    players[1].trigger('impostor_action', { type: 'verdict', winner: 'IMPOSTORS' });
    assert.equal(players[2].latest('gameSummary'), undefined);
    assert.equal(state(players[2]).verdict, null);
    assert.match(players[1].latest('impostorVerdictError'), /anfitrión/);
});

test('con la ronda abierta el anfitrión no puede terminarla, expulsar ni reconfigurar: solo dar la victoria', () => {
    const { players } = startedRoom();
    const bea = state(players[0]).players.find(p => p.name === 'Bea');
    players[0].trigger('impostor_action', { type: 'reset' });
    players[0].trigger('impostor_action', { type: 'kick', targetId: bea.id });
    players[0].trigger('impostor_action', { type: 'changeImpostors', value: 1 });
    players[0].trigger('impostor_action', { type: 'updateSettings', value: { hints: true } });
    const before = players[1].all('privateRole').length;
    players[0].trigger('impostor_action', { type: 'startGame' });

    const now = state(players[1]);
    assert.equal(now.gameInProgress, true);
    assert.equal(now.players.length, 3);
    assert.equal(now.settings.impostors, 1);
    assert.equal(now.settings.hints, false);
    assert.equal(players[1].all('preGameCountdown').length, 1, 'no reinicia la ronda');
    assert.equal(players[1].all('privateRole').length, before);
    assert.equal(now.players[0].votesReceived, undefined, 'ya no hay votos');
});

test('tras el veredicto el anfitrión puede empezar otra ronda directamente', () => {
    const { players } = startedRoom();
    players[0].trigger('impostor_action', { type: 'verdict', winner: 'CIVILS' });
    triggerStart(players[0]);
    assert.equal(players[1].all('preGameCountdown').length, 2);
    assert.equal(state(players[1]).verdict, null);
    assert.equal(state(players[1]).gameInProgress, true);
});

test('un participante normal no puede decidir, aunque falsee el payload', () => {
    const { players } = startedRoom();
    const host = state(players[0]).players.find(p => p.name === 'Host');

    players[1].trigger('impostor_action', {
        type: 'verdict', winner: 'IMPOSTORS',
        isAdmin: true, name: 'Host', playerId: host.id, admin: 'xarlie', uuid: players[0].data.uuid
    });
    // Un nombre de administrador sin contraseña verificada tampoco sirve.
    players[2].data.liveUsername = 'xarlie';
    players[2].trigger('impostor_action', { type: 'verdict', winner: 'IMPOSTORS' });

    for (const socket of players) {
        assert.equal(socket.latest('gameSummary'), undefined);
        assert.equal(state(socket).verdict, null);
    }
    assert.match(players[1].latest('impostorVerdictError'), /anfitrión/);
});

test('suplantar el uuid del anfitrión desde otro socket no da permiso', () => {
    const { io, players, roomId } = startedRoom();
    const intruder = io.connect('intruso');
    intruder.data.uuid = players[0].data.uuid; // sin pasar por la sala
    impostor.handleSocket(io, intruder);
    intruder.trigger('impostor_action', { type: 'verdict', winner: 'IMPOSTORS' });
    assert.equal(state(players[0]).verdict, null);
    assert.ok(roomId);
});

test('solo hay un veredicto por partida', () => {
    const { players } = startedRoom();
    players[0].trigger('impostor_action', { type: 'verdict', winner: 'CIVILS' });
    players[0].trigger('impostor_action', { type: 'verdict', winner: 'IMPOSTORS' });

    assert.equal(players[1].all('gameSummary').length, 1);
    assert.equal(state(players[1]).verdict.winner, 'CIVILS');
});

test('un valor de bando inventado se ignora', () => {
    const { players } = startedRoom();
    for (const winner of ['NADIE', '', null, { toString: () => 'CIVILS' }, ['CIVILS']]) {
        players[0].trigger('impostor_action', { type: 'verdict', winner });
    }
    assert.equal(state(players[1]).verdict, null);
});

test('los votos ya no existen y volver al lobby tras el veredicto lo reinicia', () => {
    const { players } = startedRoom();
    const target = state(players[1]).players.find(p => p.name === 'Carla');

    players[0].trigger('impostor_action', { type: 'verdict', winner: 'IMPOSTORS' });
    players[1].trigger('impostor_action', { type: 'vote', targetId: target.id });
    assert.equal(state(players[1]).players.find(p => p.name === 'Bea').hasVoted, undefined);

    players[0].trigger('impostor_action', { type: 'reset' });
    assert.equal(state(players[1]).verdict, null);
    assert.equal(state(players[1]).gameInProgress, false);
});

test('las acciones antiguas de matar y mostrar resultados ya no existen', () => {
    const { players } = startedRoom();
    const bea = state(players[0]).players.find(p => p.name === 'Bea');
    players[0].trigger('impostor_action', { type: 'kill', targetId: bea.id });
    players[0].trigger('impostor_action', { type: 'revealResults' });

    assert.equal(state(players[0]).players.find(p => p.name === 'Bea').isDead, false);
    assert.equal(players[1].latest('gameSummary'), undefined);
});

test('quien vuelve a entrar ve el resultado ya decidido', () => {
    const { io, players, roomId } = startedRoom();
    players[0].trigger('impostor_action', { type: 'verdict', winner: 'CIVILS' });

    const bea = state(players[0]).players.find(p => p.name === 'Bea');
    const back = io.connect('bea-back');
    impostor.handleRejoin(back, bea.id, roomId, { uuid: players[1].data.uuid });
    assert.equal(back.latest('gameSummary').winner, 'CIVILS');
});

test('la interfaz muestra los dos botones solo al administrador y quita la calavera', () => {
    const view = fs.readFileSync(path.join(__dirname, '..', 'views', 'games', 'impostor.ejs'), 'utf8');
    const client = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'impostor.js'), 'utf8');

    assert.match(view, /CIVILES GANAN/);
    assert.match(view, /IMPOSTORES GANAN/);
    assert.doesNotMatch(view, /btnShowResults|revealResults/);
    assert.doesNotMatch(client, /type: 'kill'|revealResults|💀/);
    assert.match(client, /panel\.classList\.toggle\('hidden', !app\.impostor\.iAmAdmin \|\| Boolean\(verdict\)\)/);
    assert.match(client, /\{ type: 'verdict', winner \}/);
    assert.match(client, /div\.textContent = `😈 \$\{imp\.name\}`/);
});
