'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const escapeHtml = require('../public/js/htmlSafety');

function loadMainClient() {
    const nodes = new Map();
    const getNode = (id) => {
        if (!nodes.has(id)) nodes.set(id, { innerHTML: '', innerText: '', value: '', style: {}, classList: { add() {}, remove() {}, toggle() {} } });
        return nodes.get(id);
    };
    const listeners = new Map();
    const socket = { on(event, callback) { listeners.set(event, callback); }, emit() {} };
    const window = { addEventListener() {}, scrollTo() {}, location: { href: 'http://localhost/' }, escapeHtml };
    const context = {
        window, document: { getElementById: getNode, querySelectorAll() { return []; } },
        localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
        io() { return socket; }, socket, history: { pushState() {} },
        alert() {}, confirm() { return false; }, prompt() { return null; },
        setTimeout, clearTimeout, Date, Math, Object, Array, Set, Map, Number, String,
        URLSearchParams, console
    };
    Object.defineProperty(context, 'app', { get() { return window.app; }, set(value) { window.app = value; } });
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'main.js'), 'utf8'), context);
    return { listeners, getNode };
}

test('admin, database, announcement, and hub renderers escape untrusted values', () => {
    const { listeners, getNode } = loadMainClient();
    const hostile = `<img src=x onerror="alert(1)">`;

    listeners.get('authRequestsList')({
        requests: [{ type: 'register', username: hostile, password: hostile, email: hostile, id: `x'\"><svg>` }],
        musWhitelist: [hostile]
    });
    assert.equal(getNode('authAdminList').innerHTML.includes(hostile), false);
    assert.match(getNode('authAdminList').innerHTML, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);

    listeners.get('hubRoomsUpdate')([{ game: hostile, id: hostile, players: 3, status: hostile }]);
    assert.equal(getNode('activeRoomsList').innerHTML.includes(hostile), false);
    assert.equal(getNode('activeRoomsList').innerHTML.includes("onclick=\"app.selectActiveRoom('"), false);

    listeners.get('db_admin_tables')([hostile]);
    assert.equal(getNode('dbTableSelect').innerHTML.includes(hostile), false);
    listeners.get('db_admin_result')({ table: hostile, data: [{ [hostile]: hostile }] });
    assert.equal(getNode('dbResultTable').innerHTML.includes(hostile), false);

    listeners.get('adminAnnouncementList')([{ id: hostile, text: hostile, room: hostile, active: true, createdAt: Date.now() }]);
    assert.equal(getNode('announcementsList').innerHTML.includes(hostile), false);
});
