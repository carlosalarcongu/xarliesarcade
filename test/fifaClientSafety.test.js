'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const escapeHtml = require('../public/js/htmlSafety');

function loadFifaClient() {
    const nodes = new Map();
    const getNode = (id) => {
        if (!nodes.has(id)) nodes.set(id, {
            innerHTML: '', value: '', style: {}, classList: { add() {}, remove() {}, toggle() {} }
        });
        return nodes.get(id);
    };
    const app = { myPlayerName: 'guest', showScreen() {} };
    const context = {
        app,
        window: { escapeHtml },
        socket: { on() {}, emit() {} },
        document: { getElementById: getNode },
        alert() {},
        confirm() { return false; },
        prompt() { return null; },
        Date,
        Math,
        Number,
        Set,
        Object
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'fifa.js'), 'utf8'), context);
    return { app, getNode };
}

test('FIFA escapes database-backed room, player, and match names in generated HTML', () => {
    const { app, getNode } = loadFifaClient();
    const hostile = '<img src=x onerror="alert(1)">';
    app.fifa.data = {
        rooms: [hostile],
        players: [hostile],
        matches: [{ id: 12, roomId: hostile, date: new Date().toISOString(), p1: hostile, p2: '-', p3: hostile, p4: '-', s1: 1, s2: 0 }]
    };

    app.fifa.renderRoomSelector();
    assert.match(getNode('fifaRoomSelect').innerHTML, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
    app.fifa.renderPlayerSelects();
    assert.match(getNode('fifaP1').innerHTML, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);

    app.fifa.currentRoom = 'ABSOLUTA';
    app.fifa.renderRanking(getNode('ranking'), 'ranking_player');
    assert.match(getNode('ranking').innerHTML, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
    const matchHtml = app.fifa.renderMatchListHTML(app.fifa.data.matches);
    assert.equal(matchHtml.includes(hostile), false);
    assert.equal((matchHtml.match(/&lt;img/g) || []).length, 2);
});

test('FIFA escapes names in its improvement table', () => {
    const { app, getNode } = loadFifaClient();
    const hostile = '<svg onload=alert(1)>';
    const now = Date.now();
    const match = (date, s1) => ({ date: new Date(date).toISOString(), p1: hostile, p2: '-', p3: 'Other', p4: '-', s1, s2: 3 - s1 });
    app.fifa.data = { rooms: [], players: [], matches: [match(now - 30 * 86400000, 0), match(now, 3), match(now, 3), match(now, 3)] };
    app.fifa.currentRoom = 'ABSOLUTA';
    app.fifa.renderImprovement(getNode('improvement'));
    assert.equal(getNode('improvement').innerHTML.includes(hostile), false);
    assert.match(getNode('improvement').innerHTML, /&lt;svg onload=alert\(1\)&gt;/);
});
