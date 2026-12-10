'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Database = require('better-sqlite3');
const loadGameIsolated = require('./helpers/loadGameIsolated');
const { markSocketAuthenticated } = require('../lib/socketAuthorization');
const escapeHtml = require('../public/js/htmlSafety');

class FakeSocket {
    constructor(io, id) {
        this.id = id;
        this.data = {};
        this.server = io;
        this.handlers = new Map();
        this.sent = [];
    }
    on(name, handler) { this.handlers.set(name, handler); }
    emit(name, payload) { this.sent.push({ name, payload }); }
    trigger(name, payload, callback) { return this.handlers.get(name)?.(payload, callback); }
    latest(name) { return this.sent.filter(event => event.name === name).at(-1)?.payload; }
}

function loadMusClientForTest({ playerName = 'guest', whitelist = [] } = {}) {
    const nodes = new Map();
    const emitted = [];
    const alerts = [];
    const getNode = (id) => {
        if (!nodes.has(id)) {
            nodes.set(id, {
                id,
                innerHTML: '',
                innerText: '',
                value: '',
                dataset: {},
                style: {},
                options: [],
                setAttribute() {},
                getAttribute() { return null; },
                classList: {
                    _set: new Set(),
                    add(...cls) { cls.forEach(c => this._set.add(c)); },
                    remove(...cls) { cls.forEach(c => this._set.delete(c)); },
                    toggle(c, force) {
                        if (force === undefined) {
                            if (this._set.has(c)) this._set.delete(c);
                            else this._set.add(c);
                        } else if (force) {
                            this._set.add(c);
                        } else {
                            this._set.delete(c);
                        }
                    },
                    contains(c) { return this._set.has(c); }
                }
            });
        }
        return nodes.get(id);
    };
    const app = {
        myPlayerName: playerName,
        isAuthenticatedUser: false,
        musWhitelist: whitelist,
        myTags: [],
        hasTag(tag) { return this.isAuthenticatedUser === true && this.myTags.includes(tag); }
    };
    const context = {
        app,
        window: { escapeHtml, scrollTo() {} },
        socket: {
            on() {},
            emit(event, payload) { emitted.push({ event, payload }); }
        },
        document: { getElementById: getNode, querySelector() { return null; }, querySelectorAll() { return []; } },
        console,
        alert(msg) { alerts.push(msg); },
        confirm() { return true; },
        prompt() {},
        Date, Math, Number, String, Array, Object, Set, Map
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mus.js'), 'utf8'), context);
    return { app, getNode, emitted, alerts };
}

test('Mus queues non-permitted matches as pending until confirmed by an authorized user', () => {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec(`
        DROP TABLE IF EXISTS mus_pending_matches;
        DROP TABLE IF EXISTS mus_situations;
        DROP TABLE IF EXISTS mus_rooms;
        DROP TABLE IF EXISTS mus_players;
        DROP TABLE IF EXISTS mus_matches;
        DROP TABLE IF EXISTS mus_whitelist;
        CREATE TABLE mus_rooms (name TEXT PRIMARY KEY, isTournament INTEGER DEFAULT 0, tournamentState TEXT);
        CREATE TABLE mus_players (name TEXT PRIMARY KEY);
        CREATE TABLE mus_matches (id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, s1 INTEGER, s2 INTEGER, date TEXT, addedBy TEXT);
        CREATE TABLE mus_whitelist (username TEXT PRIMARY KEY);
        INSERT INTO mus_rooms (name, isTournament, tournamentState) VALUES ('Regular', 0, '{"players":[]}');
        INSERT INTO mus_whitelist (username) VALUES ('trusted');
        INSERT INTO mus_whitelist (username) VALUES ('observer');
        CREATE TABLE IF NOT EXISTS user_tags (username TEXT NOT NULL, tag TEXT NOT NULL, granted_at TEXT, granted_by TEXT, PRIMARY KEY (username, tag));
        INSERT OR IGNORE INTO user_tags (username, tag) VALUES ('trusted', 'musero'), ('observer', 'musero');
    `);
    db.close();

    delete require.cache[require.resolve('../games/mus')];
    const mus = loadGameIsolated('mus');
    const sockets = [];
    const io = {
        emit(name, payload) { for (const socket of sockets) socket.emit(name, payload); },
        to() { return { emit() {} }; },
        sockets: { sockets: { values: () => sockets.values() } }
    };

    // Los datos de Mus solo llegan a quien puede verlos: un observador con el
    // sello de musero comprueba el estado.
    const observer = new FakeSocket(io, 'mus-observer');
    sockets.push(observer);
    markSocketAuthenticated(observer, 'observer', true);
    mus.handleSocket(io, observer);

    const regularUser = new FakeSocket(io, 'mus-regular');
    sockets.push(regularUser);
    markSocketAuthenticated(regularUser, 'pepe', true);
    mus.handleSocket(io, regularUser);

    regularUser.trigger('mus_action', {
        type: 'addMatch',
        user: 'pepe',
        value: { roomId: 'Regular', p1: 'Ana', p2: 'Luis', p3: 'Carlos', p4: 'Mario', s1: 3, s2: 1, addedBy: 'pepe' }
    });

    assert.match(regularUser.latest('mus_msg'), /pendiente|revisión|confirmarla/i);
    let data = observer.latest('mus_data');
    assert.equal(data.matches.length, 0);
    assert.equal(data.pendingMatches.length, 1);
    assert.equal(data.pendingMatches[0].addedBy, 'pepe');

    const pendingId = data.pendingMatches[0].id;
    regularUser.trigger('mus_action', { type: 'confirmPendingMatch', id: pendingId, user: 'pepe' });
    assert.match(regularUser.latest('mus_msg'), /permisos/i);
    assert.equal(observer.latest('mus_data').matches.length, 0);

    const spoofer = new FakeSocket(io, 'mus-spoofer');
    sockets.push(spoofer);
    mus.handleSocket(io, spoofer);
    spoofer.trigger('mus_action', {
        type: 'addMatch',
        user: 'trusted',
        value: { roomId: 'Regular', p1: 'Ana', p2: 'Luis', p3: 'Carlos', p4: 'Mario', s1: 3, s2: 0, addedBy: 'trusted' }
    });
    assert.match(spoofer.latest('mus_msg'), /permisos/i);
    assert.equal(observer.latest('mus_data').pendingMatches.length, 1);

    const trusted = new FakeSocket(io, 'mus-trusted');
    sockets.push(trusted);
    markSocketAuthenticated(trusted, 'trusted', true);
    mus.handleSocket(io, trusted);

    trusted.trigger('mus_action', { type: 'confirmPendingMatch', id: pendingId, user: 'trusted' });
    assert.match(trusted.latest('mus_msg'), /confirmada/i);
    data = trusted.latest('mus_data');
    assert.equal(data.pendingMatches.length, 0);
    assert.equal(data.matches.length, 1);
    assert.equal(data.matches[0].p1, 'Ana');
    assert.equal(data.matches[0].s1, 3);
    assert.equal(data.matches[0].addedBy, 'pepe');

    const guest = new FakeSocket(io, 'mus-guest');
    sockets.push(guest);
    mus.handleSocket(io, guest);
    guest.trigger('mus_action', {
        type: 'addMatch',
        user: 'invitado_bar',
        value: { roomId: 'Regular', p1: 'Ana', p2: 'Luis', p3: 'Carlos', p4: 'Mario', s1: 2, s2: 3, addedBy: 'invitado_bar' }
    });
    // El invitado no recibe los datos de Mus; el observador sí.
    assert.equal(guest.latest('mus_data'), undefined);
    data = observer.latest('mus_data');
    assert.equal(data.pendingMatches.length, 1);
    const secondPendingId = data.pendingMatches[0].id;

    trusted.trigger('mus_action', { type: 'rejectPendingMatch', id: secondPendingId, user: 'trusted' });
    data = trusted.latest('mus_data');
    assert.equal(data.pendingMatches.length, 0);
    assert.equal(data.matches.length, 1);

    const cleanupDb = new Database(loadGameIsolated.databasePath);
    cleanupDb.exec(`
        DROP TABLE IF EXISTS mus_pending_matches;
        DROP TABLE IF EXISTS mus_situations;
        DROP TABLE IF EXISTS mus_rooms;
        DROP TABLE IF EXISTS mus_players;
        DROP TABLE IF EXISTS mus_matches;
        DROP TABLE IF EXISTS mus_whitelist;
    `);
    cleanupDb.close();
});

test('Mus client prevents selecting duplicate players in Situation Descriptor while keeping validation and pending match UI', () => {
    const { app, getNode, alerts } = loadMusClientForTest({ playerName: 'pepe', whitelist: ['trusted'] });
    app.mus.currentRoom = 'Mofas';
    app.mus.data = {
        rooms: [{ name: 'Mofas', isTournament: 0, state: { players: ['Acebo', 'Tito', 'Carlos', 'Luis'] } }],
        players: ['Acebo', 'Tito', 'Carlos', 'Luis'],
        matches: [],
        pendingMatches: [
            { id: 'p1', roomId: 'Mofas', p1: 'Acebo', p2: 'Tito', p3: 'Carlos', p4: 'Luis', s1: 3, s2: 2, date: new Date().toISOString(), addedBy: 'pepe' }
        ]
    };

    app.mus.showAddMatchModal();
    assert.equal(getNode('musAddMatchModal').classList.contains('hidden'), false);
    assert.equal(getNode('musPendingMatchNotice').classList.contains('hidden'), false);

    app.mus.renderPendingMatches();
    assert.match(getNode('musPendingMatchesContainer').innerHTML, /pendiente/i);
    assert.equal(getNode('musPendingMatchesContainer').innerHTML.includes('confirmPendingMatch'), false);

    app.myPlayerName = 'trusted';
    app.isAuthenticatedUser = true;
    app.mus.renderPendingMatches();
    assert.equal(getNode('musPendingMatchesContainer').innerHTML.includes('confirmPendingMatch'), false, 'sin sello de musero no confirma');
    app.myTags = ['musero'];
    app.mus.renderPendingMatches();
    assert.equal(getNode('musPendingMatchesContainer').innerHTML.includes('confirmPendingMatch'), true);
    assert.equal(getNode('musPendingMatchesContainer').innerHTML.includes('rejectPendingMatch'), true);

    app.mus.situationDraft.players = ['Acebo', 'Tito', '', ''];
    const container = getNode('musStatsContainer');
    app.mus.renderSituationDescriptor(container);
    const html = container.innerHTML;
    const selectMatches = html.match(/<select onchange="app\.mus\.setSituationPlayer\(2, this\.value\)"[\s\S]*?<\/select>/);
    assert.ok(selectMatches);
    assert.equal(selectMatches[0].includes('value="Acebo"'), false);
    assert.equal(selectMatches[0].includes('value="Tito"'), false);
    assert.equal(selectMatches[0].includes('value="Carlos"'), true);
    assert.equal(selectMatches[0].includes('value="Luis"'), true);

    app.mus.setSituationPlayer(2, 'Tito');
    assert.equal(app.mus.situationDraft.players[2], '');
    assert.ok(alerts.some(a => /ya está seleccionado/i.test(a)));

    app.mus.situationDraft.players = ['Acebo', 'Tito', 'Tito', 'Luis'];
    app.mus.saveCurrentSituation();
    assert.ok(alerts.some(a => /4 jugadores de la mesa deben ser distintos/i.test(a)));
});
