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
