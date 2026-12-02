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
    owner.trigger('torneos_delete', { id: publicTournament.id });
});

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const escapeHtml = require('../public/js/htmlSafety');

test('Torneos client template includes every DOM element expected by public/js/torneos.js and renders GROUPS_BRACKET safely', () => {
    const ejs = fs.readFileSync(path.join(__dirname, '..', 'views', 'games', 'torneos.ejs'), 'utf8');
    const clientCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'torneos.js'), 'utf8');
    const referencedIds = [...new Set([...clientCode.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map(m => m[1]))];
    for (const id of referencedIds) {
        assert.match(ejs, new RegExp(`id=["']${id}["']`), `Missing element #${id} in views/games/torneos.ejs`);
    }

    const game = loadGameIsolated('torneos');
    const owner = connected(game);
    markSocketAuthenticated(owner, 'xarlie', true);
    createTournament(owner, {
        name: '<img src=x onerror=alert(1)>',
        format: 'GROUPS_BRACKET',
        layout: 'DOUBLE',
        numGroups: '2',
        participants: 'Alice, Bob, <script>evil()</script>, Dave'
    });
    owner.trigger('torneos_requestData');
    const groupTournament = owner.latest('torneos_data').find(t => t.name === '<img src=x onerror=alert(1)>');
    assert.ok(groupTournament);
    assert.equal(groupTournament.format, 'GROUPS_BRACKET');

    owner.trigger('torneos_addResult', { tournamentId: groupTournament.id, p1: 'Alice', p2: 'Bob', s1: 2, s2: 1 });
    owner.trigger('torneos_advanceToBracket', { id: groupTournament.id });
    owner.trigger('torneos_requestData');
    const advanced = owner.latest('torneos_data').find(t => t.id === groupTournament.id);

    const nodes = new Map();
    const getNode = (id) => {
        if (!nodes.has(id)) nodes.set(id, { innerHTML: '', innerText: '', dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, querySelectorAll() { return []; } });
        return nodes.get(id);
    };
    const context = {
        app: { myPlayerName: 'xarlie', showScreen() {} },
        window: { escapeHtml },
        socket: { on() {}, emit() {} },
        document: { getElementById: getNode, querySelectorAll() { return []; } },
        alert() {}, confirm() { return true; }
    };
    context.window.app = context.app;
    vm.runInNewContext(clientCode, context);
    context.app.torneos.data = [advanced];
    context.app.torneos.openTournament(advanced.id);
    const rendered = getNode('tvContentArea').innerHTML;
    assert.equal(rendered.includes('Bracket rendering here'), false);
    assert.equal(rendered.includes('<script>'), false);
    owner.trigger('torneos_delete', { id: groupTournament.id });

    // Verificar también que todos los getElementById de darkstories.js existen en views/games/darkstories.ejs
    const dsEjs = fs.readFileSync(path.join(__dirname, '..', 'views', 'games', 'darkstories.ejs'), 'utf8');
    const dsClient = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'darkstories.js'), 'utf8');
    const dsIds = [...new Set([...dsClient.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map(m => m[1]))];
    for (const id of dsIds) {
        assert.match(dsEjs, new RegExp(`id=["']${id}["']`), `Missing element #${id} in views/games/darkstories.ejs`);
    }
});
