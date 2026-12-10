'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const loadGameIsolated = require('./helpers/loadGameIsolated');
const { markSocketAuthenticated } = require('../lib/socketAuthorization');

class FakeSocket {
    constructor(io, id) { this.id = id; this.data = {}; this.server = io; this.handlers = new Map(); this.sent = []; }
    on(name, handler) { this.handlers.set(name, handler); }
    emit(name, payload) { this.sent.push({ name, payload }); }
    trigger(name, payload, callback) { return this.handlers.get(name)?.(payload, callback); }
    latest(name) { return this.sent.filter(event => event.name === name).at(-1)?.payload; }
}

test('Mus ignores forged admin identities, checks the server musero tag, and binds match ownership to the socket', () => {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec(`
        CREATE TABLE mus_rooms (name TEXT PRIMARY KEY, isTournament INTEGER DEFAULT 0, tournamentState TEXT);
        CREATE TABLE mus_players (name TEXT PRIMARY KEY);
        CREATE TABLE mus_matches (id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, s1 INTEGER, s2 INTEGER, date TEXT, addedBy TEXT);
        CREATE TABLE mus_whitelist (username TEXT PRIMARY KEY);
        INSERT INTO mus_rooms (name, isTournament, tournamentState) VALUES ('Regular', 0, '{"players":[]}');
        INSERT INTO mus_rooms (name, isTournament, tournamentState) VALUES ('Amistosos', 0, '{"players":[]}');
        INSERT INTO mus_whitelist (username) VALUES ('trusted');
        CREATE TABLE IF NOT EXISTS user_tags (username TEXT NOT NULL, tag TEXT NOT NULL, granted_at TEXT, granted_by TEXT, PRIMARY KEY (username, tag));
        INSERT OR IGNORE INTO user_tags (username, tag) VALUES ('trusted', 'musero');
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
    const guest = new FakeSocket(io, 'mus-guest');
    sockets.push(guest);
    mus.handleSocket(io, guest);
    guest.trigger('mus_action', { type: 'addRoom', user: 'xarlie', value: 'forged' });
    assert.match(guest.latest('mus_msg'), /permisos/i);
    guest.trigger('mus_action', { type: 'addMatch', user: 'trusted', value: {} });
    assert.match(guest.latest('mus_msg'), /permisos/i);
    let callbackResult;
    guest.trigger('mus_deleteTournamentPDF', { user: 'xarlie', room: 'Regular' }, result => { callbackResult = result; });
    assert.deepEqual(callbackResult, { success: false, error: 'No tienes permisos' });

    const admin = new FakeSocket(io, 'mus-admin');
    sockets.push(admin);
    markSocketAuthenticated(admin, 'xarlie', true);
    mus.handleSocket(io, admin);
    admin.trigger('mus_action', { type: 'addRoom', user: 'guest', value: 'Admin room' });

    const trusted = new FakeSocket(io, 'mus-trusted');
    sockets.push(trusted);
    markSocketAuthenticated(trusted, 'trusted', true);
    mus.handleSocket(io, trusted);
    trusted.trigger('mus_action', { type: 'addMatch', user: 'xarlie', value: {
        roomId: 'Regular', p1: 'A', p2: 'B', p3: 'C', p4: 'D', s1: 2, s2: 1, addedBy: 'xarlie'
    } });
    const row = trusted.latest('mus_data').matches[0];
    assert.equal(row.addedBy, 'trusted');
    // Los datos de Mus no llegan a quien no puede verlos.
    assert.equal(guest.latest('mus_data'), undefined);

    guest.trigger('mus_action', { type: 'deleteMatch', id: row.id, user: 'trusted' });
    assert.match(guest.latest('mus_msg'), /permisos/i);
    trusted.trigger('mus_action', { type: 'deleteMatch', id: row.id, user: 'guest' });
    assert.equal(trusted.latest('mus_data').matches.length, 0);
});
