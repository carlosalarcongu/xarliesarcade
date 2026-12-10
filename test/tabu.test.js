'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGameIsolated = require('./helpers/loadGameIsolated');
const tabu = loadGameIsolated('tabu');
const { markSocketAuthenticated } = require('../lib/socketAuthorization');

let sequence = 0;

class FakeSocket {
    constructor(io, id) { this.id = id; this.data = {}; this.handlers = new Map(); this.rooms = new Set([id]); this.server = io; this.sent = []; }
    on(event, handler) { this.handlers.set(event, handler); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    trigger(event, payload) { this.handlers.get(event)?.(payload); }
    latest(event) { return this.sent.filter(item => item.event === event).at(-1)?.payload; }
}

class FakeIo {
    constructor() { this.sockets = new Set(); }
    connect(id) { const socket = new FakeSocket(this, id); this.sockets.add(socket); tabu.handleSocket(this, socket); return socket; }
    to(room) { return { emit: (event, payload) => {
        for (const socket of this.sockets) if (socket.rooms.has(room)) socket.emit(event, payload);
    } }; }
}

test('Tabú room admin cannot be claimed by choosing the name admin', () => {
    const io = new FakeIo();
    const roomId = `tabu-auth-${++sequence}`;
    const creator = io.connect('tabu-creator');
    tabu.handleJoin(creator, 'Host', roomId);
    assert.equal(creator.latest('updateTabuState').players[0].isAdmin, true);

    const impersonator = io.connect('tabu-impersonator');
    tabu.handleJoin(impersonator, 'admin', roomId);
    assert.equal(impersonator.latest('updateTabuState').players.find(player => player.name === 'admin').isAdmin, false);

    const verified = io.connect('tabu-verified');
    markSocketAuthenticated(verified, 'xarlie', true);
    tabu.handleJoin(verified, 'Verified', roomId);
    assert.equal(verified.latest('updateTabuState').players.find(player => player.name === 'Verified').isAdmin, true);
});

test('Tabú rejects malformed actions, invalid teams, and partial out-of-range settings', () => {
    const io = new FakeIo();
    const roomId = `tabu-validation-${++sequence}`;
    const host = io.connect('tabu-validation-host');
    tabu.handleJoin(host, 'Host', roomId);
    const player = io.connect('tabu-validation-player');
    tabu.handleJoin(player, 'Player', roomId);

    assert.doesNotThrow(() => player.trigger('tabu_action', null));
    player.trigger('tabu_action', { type: 'joinTeam', team: 'GREEN' });
    assert.equal(player.latest('updateTabuState').players.find(entry => entry.name === 'Player').team, null);

    host.trigger('tabu_action', { type: 'updateSettings', rounds: 5, duration: 'invalid' });
    assert.equal(host.latest('updateTabuState').settings.totalRounds, 3);
    assert.equal(host.latest('updateTabuState').settings.turnDuration, 60);

    host.trigger('tabu_action', { type: 'updateSettings', rounds: 5, duration: 120, skips: 4, pauseOn: true });
    const settings = host.latest('updateTabuState').settings;
    assert.equal(settings.totalRounds, 5);
    assert.equal(settings.turnDuration, 120);
    assert.equal(settings.skipsPerTurn, 4);
    assert.equal(settings.pauseBetweenRounds, true);
});

test('Tabú unicelular: un solo teléfono, jugadores apuntados, turnos rotando y ganador', (t) => {
    t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
    const io = new FakeIo();
    const roomId = `tabu-solo-${++sequence}`;
    const host = io.connect('tabu-solo-host');
    tabu.handleJoin(host, 'Móvil', roomId);
    const state = () => host.latest('updateTabuState');

    // Con dos unidos no se puede activar.
    const friend = io.connect('tabu-solo-friend');
    tabu.handleJoin(friend, 'Amiga', roomId);
    host.trigger('tabu_action', { type: 'setMode', mode: 'SOLO' });
    assert.equal(state().settings.mode, 'TEAMS');
    assert.match(host.latest('tabu_error'), /un solo teléfono/);
    host.trigger('tabu_action', { type: 'kick', targetId: state().players.find(p => p.name === 'Amiga').id });

    host.trigger('tabu_action', { type: 'setMode', mode: 'SOLO' });
    assert.equal(state().settings.mode, 'SOLO');
    assert.deepEqual(state().localPlayers.map(p => p.name), ['Móvil'], 'el dueño del teléfono queda apuntado');

    // Nadie más puede unirse mientras la sala es unicelular.
    const late = io.connect('tabu-solo-late');
    tabu.handleJoin(late, 'Tardón', roomId);
    assert.match(late.latest('joinError'), /unicelular/);
    assert.equal(state().players.length, 1);

    host.trigger('tabu_action', { type: 'addLocalPlayer', name: '  Bea <b> ' });
    host.trigger('tabu_action', { type: 'addLocalPlayer', name: 'bea b' });
    host.trigger('tabu_action', { type: 'addLocalPlayer', name: '' });
    assert.deepEqual(state().localPlayers.map(p => p.name), ['Móvil', 'Bea b']);
    host.trigger('tabu_action', { type: 'updateSettings', rounds: 1 });
    host.trigger('tabu_action', { type: 'start' });

    t.mock.timers.tick(5000);
    assert.equal(state().turnData.status, 'PLAYING');
    const first = state().localPlayers.find(p => p.id === state().turnData.describerId);
    assert.equal(first.name, 'Móvil');
    assert.ok(state().turnData.currentCard, 'el teléfono ve la tarjeta');
    host.trigger('tabu_action', { type: 'correct' });
    host.trigger('tabu_action', { type: 'taboo' });

    t.mock.timers.tick(5000);
    assert.equal(state().localPlayers.find(p => p.id === state().turnData.describerId).name, 'Bea b');
    host.trigger('tabu_action', { type: 'correct' });
    host.trigger('tabu_action', { type: 'correct' });
    host.trigger('tabu_action', { type: 'taboo' });

    const over = host.latest('gameOver');
    assert.equal(over.solo, true);
    assert.deepEqual(over.winners, ['Bea b']);
    assert.equal(over.finalScores.SOLO, 3);
    assert.deepEqual(over.mvp.map(p => [p.name, p.individualScore]), [['Bea b', 2], ['Móvil', 1]]);
    assert.equal(JSON.stringify(over).includes('socketId'), false);
});

test('Tabú por equipos: el final no filtra datos internos de los jugadores', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const source = fs.readFileSync(path.join(__dirname, '..', 'games', 'tabu.js'), 'utf8');
    assert.match(source, /mvp: mvpList\.map\(p => \(\{ name: p\.name, team: p\.team, individualScore/);
    const client = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tabu.js'), 'utf8');
    assert.match(client, /window\.RoomFinale\.show\(/);
});
