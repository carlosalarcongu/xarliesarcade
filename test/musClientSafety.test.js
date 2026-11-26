'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const escapeHtml = require('../public/js/htmlSafety');

function loadMusClient() {
    const nodes = new Map();
    const getNode = (id) => {
        if (!nodes.has(id)) nodes.set(id, { innerHTML: '', innerText: '', value: '', style: {}, classList: { add() {}, remove() {}, toggle() {} } });
        return nodes.get(id);
    };
    const app = { myPlayerName: 'guest', isAuthenticatedUser: false };
    const context = {
        app, window: { escapeHtml }, socket: { on() {}, emit() {} },
        document: { getElementById: getNode }, console, alert() {}, confirm() { return false; }, prompt() {},
        Date, Math, Number, String, Array, Object, Set, Map
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mus.js'), 'utf8'), context);
    return { app, getNode };
}

test('Mus escapes room, tournament, bracket, group, and match data in client renderers', () => {
    const { app, getNode } = loadMusClient();
    const hostile = `<img src=x onerror="alert(1)">`;
    const quoteHostile = `Pair'\"><svg onload=alert(1)>`;
    app.mus.data = { rooms: [{ name: hostile }], matches: [] };
    app.mus.renderRoomSelector();
    assert.equal(getNode('musRoomSelect').innerHTML.includes(hostile), false);

    app.mus.renderTournamentDashboard({ name: hostile, tournamentState: JSON.stringify({ phase: 'REGISTRATION', players: [hostile] }) });
    assert.equal(getNode('musTContent').innerHTML.includes(hostile), false);

    app.mus.renderTournamentDashboard({ name: hostile, tournamentState: JSON.stringify({
        phase: 'GROUP_ASSIGNMENT', config: { format: 'GROUPS', numGroups: 2 }, groupAssignments: { [quoteHostile]: '' }
    }) });
    assert.equal(getNode('musTContent').innerHTML.includes(quoteHostile), false);

    app.mus.renderTournamentDashboard({ name: hostile, tournamentState: JSON.stringify({
        phase: 'GROUPS', groups: { [hostile]: {
            standings: [{ pair: quoteHostile, pts: 1, w: 1, l: 0, diff: 2 }],
            matches: [{ id: quoteHostile, p1: hostile, p2: quoteHostile, winner: '', s1: 0, s2: 0 }]
        } }
    }) });
    assert.equal(getNode('musTContent').innerHTML.includes(hostile), false);
    assert.equal(getNode('musTContent').innerHTML.includes(quoteHostile), false);

    app.mus.currentRoom = 'R';
    app.mus.data = { matches: [{ id: 1, roomId: 'R', date: new Date().toISOString(), p1: hostile, p2: quoteHostile, p3: 'Other', p4: '-', s1: 2, s2: 1, addedBy: hostile }] };
    app.mus.renderLog(getNode('musLog'));
    assert.equal(getNode('musLog').innerHTML.includes(hostile), false);
    assert.equal(getNode('musLog').innerHTML.includes(quoteHostile), false);
});
