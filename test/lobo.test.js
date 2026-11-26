'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const lobo = require('../games/lobo');
const { markSocketAuthenticated } = require('../lib/socketAuthorization');

let sequence = 0;

class FakeSocket {
    constructor(io, id) { this.id = id; this.data = {}; this.handlers = new Map(); this.rooms = new Set(); this.server = io; this.sent = []; }
    on(event, handler) { this.handlers.set(event, handler); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    trigger(event, payload) { this.handlers.get(event)?.(payload); }
    latest(event) { return this.sent.filter(item => item.event === event).at(-1)?.payload; }
}

class FakeIo {
    constructor() { this.sockets = new Set(); }
    connect(id) { const socket = new FakeSocket(this, id); this.sockets.add(socket); lobo.handleSocket(this, socket); return socket; }
    to(room) { return { emit: (event, payload) => {
        for (const socket of this.sockets) if (socket.rooms.has(room)) socket.emit(event, payload);
    } }; }
}

test('Lobo grants room admin to its creator or an authenticated platform admin, not a name', () => {
    const io = new FakeIo();
    const roomId = `lobo-auth-${++sequence}`;
    const creator = io.connect('lobo-creator');
    lobo.handleJoin(creator, 'Host', roomId);
    assert.equal(creator.latest('updateLoboList').players[0].isAdmin, true);

    const impersonator = io.connect('lobo-impersonator');
    lobo.handleJoin(impersonator, 'admin', roomId);
    assert.equal(impersonator.latest('updateLoboList').players.find(player => player.name === 'admin').isAdmin, false);

    const verified = io.connect('lobo-verified');
    markSocketAuthenticated(verified, 'xarlie', true);
    lobo.handleJoin(verified, 'Verified', roomId);
    assert.equal(verified.latest('updateLoboList').players.find(player => player.name === 'Verified').isAdmin, true);
});

test('Lobo validates live-room actions and rejects arbitrary settings keys', () => {
    const io = new FakeIo();
    const roomId = `lobo-setting-check-${++sequence}`;
    const host = io.connect('lobo-setting-host');
    lobo.handleJoin(host, 'Host', roomId);
    const player = io.connect('lobo-setting-player');
    lobo.handleJoin(player, 'Player', roomId);

    assert.doesNotThrow(() => player.trigger('lobo_action', null));
    host.trigger('lobo_action', { type: 'updateSetting', key: '__proto__', value: { polluted: true } });
    host.trigger('lobo_action', { type: 'updateSetting', key: 'hasSeer', value: false });
    const settings = host.latest('updateLoboList').settings;
    assert.equal(settings.hasSeer, false);
    assert.equal(Object.prototype.polluted, undefined);
    assert.equal(settings.polluted, undefined);
});
