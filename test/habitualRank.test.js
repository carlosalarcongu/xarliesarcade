'use strict';

// Rango Habitual: entre Registrado y Whitelist, asignado a mano por el
// administrador. Consulta las estadísticas de Mus (solo lectura), sin Tier
// List ni estadísticas de FIFA.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const loadGameIsolated = require('./helpers/loadGameIsolated');
const {
    RANKS, RANK_LEVELS, RANK_POLICIES, getSocketRank, hasMinimumRank, markSocketAuthenticated
} = require('../lib/socketAuthorization');

test('Habitual queda entre Registrado y Whitelist', () => {
    assert.ok(RANK_LEVELS.REGISTERED < RANK_LEVELS.HABITUAL);
    assert.ok(RANK_LEVELS.HABITUAL < RANK_LEVELS.WHITELIST);
    assert.ok(RANK_LEVELS.WHITELIST < RANK_LEVELS.ADMIN);

    const hab = { data: {} };
    markSocketAuthenticated(hab, 'lucia', true);
    hab.data.isHabitual = true;
    assert.equal(getSocketRank(hab), RANKS.HABITUAL);
    assert.equal(hasMinimumRank(hab, RANKS.REGISTERED), true);
    assert.equal(hasMinimumRank(hab, RANKS.WHITELIST), false);

    // Con lista explícita también funciona, y Whitelist manda sobre Habitual.
    const reg = { data: {} };
    markSocketAuthenticated(reg, 'pepe', true);
    assert.equal(getSocketRank(reg, { habitualSet: new Set(['pepe']) }), RANKS.HABITUAL);
    assert.equal(getSocketRank(reg, { habitualSet: new Set(['pepe']), whitelistSet: new Set(['pepe']) }), RANKS.WHITELIST);

    // Un invitado no puede ser Habitual aunque traiga la marca.
    const guest = { data: { isHabitual: true } };
    assert.equal(getSocketRank(guest), RANKS.ANONYMOUS);

    // Al fallar la verificación se pierde la marca.
    markSocketAuthenticated(hab, 'lucia', false);
    assert.equal(hab.data.isHabitual, false);
});

test('Ningún rango por debajo de Admin da Mus, Tier List ni FIFA: lo dan los sellos', () => {
    for (const rank of [RANKS.ANONYMOUS, RANKS.REGISTERED, RANKS.HABITUAL, RANKS.WHITELIST]) {
        const p = RANK_POLICIES[rank];
        assert.equal(p.canViewMusStats, false, rank);
        assert.equal(p.canAccessMus, false, rank);
        assert.equal(p.canAccessTierlist, false, rank);
        assert.equal(p.canViewFifaStats, false, rank);
        assert.equal(p.canAccessAdmin, false, rank);
    }
    assert.equal(RANK_POLICIES.ADMIN.canAccessMus, true);
});

class FakeSocket {
    constructor(id) { this.id = id; this.data = { enforceRegisteredRoomCreation: true }; this.handlers = new Map(); this.sent = []; }
    on(name, handler) { this.handlers.set(name, handler); }
    emit(name, payload) { this.sent.push({ name, payload }); }
    trigger(name, payload, callback) { return this.handlers.get(name)?.(payload, callback); }
    latest(name) { return this.sent.filter(e => e.name === name).at(-1)?.payload; }
}

test('Mus: solo entra el musero; Habitual y Whitelist sin sello no entran', () => {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec(`
        CREATE TABLE IF NOT EXISTS mus_rooms (name TEXT PRIMARY KEY, isTournament INTEGER DEFAULT 0, tournamentState TEXT);
        CREATE TABLE IF NOT EXISTS mus_players (name TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS mus_matches (id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, s1 INTEGER, s2 INTEGER, date TEXT, addedBy TEXT);
        CREATE TABLE IF NOT EXISTS mus_whitelist (username TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS habitual_users (username TEXT PRIMARY KEY, granted_at TEXT);
        CREATE TABLE IF NOT EXISTS user_tags (username TEXT NOT NULL, tag TEXT NOT NULL, granted_at TEXT, granted_by TEXT, PRIMARY KEY (username, tag));
        INSERT OR IGNORE INTO mus_rooms (name, isTournament, tournamentState) VALUES ('Regular', 0, '{"players":[]}');
        INSERT OR IGNORE INTO habitual_users (username) VALUES ('lucia');
        INSERT OR IGNORE INTO mus_whitelist (username) VALUES ('vera');
        INSERT OR IGNORE INTO user_tags (username, tag) VALUES ('marcos', 'musero');
    `);
    db.close();

    delete require.cache[require.resolve('../games/mus')];
    const mus = loadGameIsolated('mus');
    const io = { emit() {}, to() { return { emit() {} }; } };

    for (const name of ['lucia', 'vera', 'pepe']) {
        const socket = new FakeSocket('mus-' + name);
        markSocketAuthenticated(socket, name, true);
        if (name === 'vera') socket.data.isMusWhitelisted = true;
        if (name === 'lucia') socket.data.isHabitual = true;
        mus.handleSocket(io, socket);
        socket.trigger('mus_action', { type: 'getData' });
        assert.equal(socket.latest('mus_data'), undefined, `${name} no recibe datos de Mus`);
        assert.match(socket.latest('mus_msg'), /museros/);
        assert.equal(mus.canViewMusData(socket), false);
    }

    const musero = new FakeSocket('mus-musero');
    markSocketAuthenticated(musero, 'marcos', true);
    mus.handleSocket(io, musero);
    musero.trigger('mus_action', { type: 'getData' });
    assert.ok(musero.latest('mus_data'), 'el musero recibe los datos');
    assert.equal(mus.canViewMusData(musero), true);
    let reply;
    musero.trigger('mus_action', { type: 'addRoom', value: 'Nueva' }, r => { reply = r; });
    assert.equal(reply.success, true, 'el musero puede crear salas');
});

test('Interfaz: Whitelist sin referencias a Mus y gestión de Habitual en el panel', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'main.js'), 'utf8');
    assert.doesNotMatch(main, /VIP Mus|PASAPORTE VIP · MUS|MUS OFICIAL|Permisos de Mus/);
    assert.match(main, /socket\.emit\('setHabitualRank'/);
    assert.match(main, /code: 'HABITUAL'/);
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(server, /socket\.on\('setHabitualRank'[\s\S]{0,200}isSocketAdmin\(socket, AUTH_MANAGERS\)/);
});
