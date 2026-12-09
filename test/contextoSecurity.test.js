'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const contexto = require('../games/contexto');

test('Contexto escapes values before inserting an external word into HTML', () => {
    assert.equal(contexto.escapeHtml(`<img src='x'>&`), '&lt;img src=&#39;x&#39;&gt;&amp;');
});

test('Contexto ranking reset rejects a socket without an authenticated admin principal', () => {
    const handlers = new Map();
    const sent = [];
    const socket = {
        id: 'unauth-context-user',
        data: {},
        on: (event, handler) => handlers.set(event, handler),
        emit: (event, payload) => sent.push({ event, payload })
    };
    contexto.handleSocket({}, socket);
    handlers.get('contexto_action')({ type: 'resetRanking' });
    assert.equal(sent.at(-1).event, 'errorMsg');
    assert.match(sent.at(-1).payload, /permisos/);
});

test('Contexto guess handler rejects malformed words and IDs before network access', async () => {
    const handlers = new Map();
    const sent = [];
    const socket = {
        id: 'invalid-context-user',
        data: {},
        on: (event, handler) => handlers.set(event, handler),
        emit: (event, payload) => sent.push({ event, payload })
    };
    contexto.handleSocket({}, socket);
    await handlers.get('contexto_action')({ type: 'guess', word: { value: 'test' }, gameId: 10 });
    await handlers.get('contexto_action')({ type: 'guess', word: 'test', gameId: '../bad' });
    assert.equal(sent.length, 2);
    assert.ok(sent.every(item => item.event === 'errorMsg'));
});

test('Contexto ranking UI creates text nodes instead of interpolating stored names', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'contexto.js'), 'utf8');
    assert.match(source, /window\.ArcadeRankingCards\.render\(container, list,/);
    const cards = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'rankingCards.js'), 'utf8');
    // El nombre solo entra como HTML a través de UserAvatar.renderName (que lo escapa).
    assert.match(cards, /nameEl\.innerHTML = api\.renderName\(name\)/);
    assert.match(cards, /else nameEl\.textContent = name;/);
    assert.doesNotMatch(cards, /innerHTML\s*=\s*`/);
    assert.doesNotMatch(source, /contextoRankingList[\s\S]{0,250}\.innerHTML\s*=/);
});
