'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadGameIsolated = require('./helpers/loadGameIsolated');
const { markSocketAuthenticated } = require('../lib/socketAuthorization');

class FakeSocket {
    constructor() { this.data = {}; this.handlers = new Map(); this.sent = []; }
    on(name, handler) { this.handlers.set(name, handler); }
    emit(name, payload) { this.sent.push({ name, payload }); }
    trigger(name, payload, callback) { this.handlers.get(name)?.(payload, callback); }
    latest(name) { return this.sent.filter(event => event.name === name).at(-1)?.payload; }
}

function connected(game) {
    const socket = new FakeSocket();
    game.handleSocket({ emit() {} }, socket);
    return socket;
}

function createTournament(socket, options = {}) {
    socket.trigger('torneos_create', {
        creator: 'forged-owner', name: 'Test tournament', description: '', participants: 'A, B, C',
        format: 'LEAGUE', icon: '🏆', layout: 'default', thirdPlace: false,
        numGroups: '2', advanceMethod: 'ORDER', playersPerGroup: '4',
        ptsWin: '3', ptsDraw: '1', ptsLoss: '0', isPublicView: false,
        viewWhitelist: '', isPublicEdit: false, editWhitelist: '', ...options
    });
}

test('Torneos enforces verified creation, private visibility, edit permissions, and deletion ownership', () => {
    const game = loadGameIsolated('torneos');
    const guest = connected(game);
    createTournament(guest);
    guest.trigger('torneos_requestData');
    assert.deepEqual(guest.latest('torneos_data'), []);

    const owner = connected(game);
    markSocketAuthenticated(owner, 'xarlie', true);
    createTournament(owner);
    owner.trigger('torneos_requestData');
    const [tournament] = owner.latest('torneos_data');
    assert.ok(tournament);
    assert.equal(owner.latest('torneos_data').length, 1);
    assert.equal(tournament.creator, 'xarlie');

    guest.trigger('torneos_requestData');
    assert.deepEqual(guest.latest('torneos_data'), []);
    guest.trigger('torneos_addResult', { tournamentId: tournament.id, p1: 'A', p2: 'B', s1: 2, s2: 0 });
    guest.trigger('torneos_delete', { id: tournament.id });
    guest.trigger('torneos_randomize', { id: tournament.id });
    guest.trigger('torneos_advanceToBracket', { id: tournament.id });
    owner.trigger('torneos_requestData');
    assert.equal(owner.latest('torneos_data').length, 1);
    assert.deepEqual(JSON.parse(owner.latest('torneos_data')[0].matches), []);

    owner.trigger('torneos_addResult', { tournamentId: tournament.id, p1: 'A', p2: 'B', s1: 2, s2: 0 });
    owner.trigger('torneos_requestData');
    assert.deepEqual(JSON.parse(owner.latest('torneos_data')[0].matches), [{ p1: 'A', p2: 'B', s1: 2, s2: 0 }]);

    owner.trigger('torneos_delete', { id: tournament.id });
    createTournament(owner, { isPublicView: true, isPublicEdit: true });
    guest.trigger('torneos_requestData');
    const [publicTournament] = guest.latest('torneos_data');
    assert.ok(publicTournament);
    guest.trigger('torneos_addResult', { tournamentId: publicTournament.id, p1: 'A', p2: 'B', s1: 0, s2: 2 });
    owner.trigger('torneos_requestData');
    assert.deepEqual(JSON.parse(owner.latest('torneos_data')[0].matches), [{ p1: 'A', p2: 'B', s1: 0, s2: 2 }]);
});
