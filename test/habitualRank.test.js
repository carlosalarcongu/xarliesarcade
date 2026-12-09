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

test('Habitual ve las stats de Mus pero no la Tier List ni FIFA', () => {
    const p = RANK_POLICIES[RANKS.HABITUAL];
    assert.equal(p.canViewMusStats, true);
    assert.equal(p.canAccessMus, false);
    assert.equal(p.canAccessTierlist, false);
    assert.equal(p.canViewFifaStats, false);
    assert.equal(p.canAccessAdmin, false);
    assert.equal(RANK_POLICIES.REGISTERED.canViewMusStats, false);
    assert.equal(RANK_POLICIES.WHITELIST.canViewMusStats, true);
    assert.equal(RANK_POLICIES.WHITELIST.canAccessMus, true);
});

class FakeSocket {
    constructor(id) { this.id = id; this.data = { enforceRegisteredRoomCreation: true }; this.handlers = new Map(); this.sent = []; }
    on(name, handler) { this.handlers.set(name, handler); }
    emit(name, payload) { this.sent.push({ name, payload }); }
    trigger(name, payload, callback) { return this.handlers.get(name)?.(payload, callback); }
    latest(name) { return this.sent.filter(e => e.name === name).at(-1)?.payload; }
}

test('Mus: Habitual consulta (getData) pero no escribe; Registrado no entra', () => {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec(`
        CREATE TABLE IF NOT EXISTS mus_rooms (name TEXT PRIMARY KEY, isTournament INTEGER DEFAULT 0, tournamentState TEXT);
        CREATE TABLE IF NOT EXISTS mus_players (name TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS mus_matches (id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, s1 INTEGER, s2 INTEGER, date TEXT, addedBy TEXT);
        CREATE TABLE IF NOT EXISTS mus_whitelist (username TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS habitual_users (username TEXT PRIMARY KEY, granted_at TEXT);
        INSERT OR IGNORE INTO mus_rooms (name, isTournament, tournamentState) VALUES ('Regular', 0, '{"players":[]}');
        INSERT OR IGNORE INTO habitual_users (username) VALUES ('lucia');
    `);
    db.close();

    delete require.cache[require.resolve('../games/mus')];
    const mus = loadGameIsolated('mus');
    const io = { emit() {}, to() { return { emit() {} }; } };

    const hab = new FakeSocket('mus-hab');
    markSocketAuthenticated(hab, 'lucia', true);
    mus.handleSocket(io, hab);
    hab.trigger('mus_action', { type: 'getData' });
    assert.ok(hab.latest('mus_data'), 'Habitual recibe los datos de Mus');

    let reply;
    hab.trigger('mus_action', { type: 'addRoom', value: 'Nueva' }, r => { reply = r; });
    assert.equal(reply.success, false);
    assert.match(reply.error, /Habitual/);
    hab.trigger('mus_action', { type: 'addMatch', value: { roomId: 'Regular', p1: 'A', p2: 'B', p3: 'C', p4: 'D', s1: 2, s2: 1 } });
    assert.match(hab.latest('mus_msg'), /solo|no modificarlas/i);

    const reg = new FakeSocket('mus-reg');
    markSocketAuthenticated(reg, 'pepe', true);
    mus.handleSocket(io, reg);
    reg.trigger('mus_action', { type: 'getData' });
    assert.equal(reg.latest('mus_data'), undefined);
    assert.match(reg.latest('mus_msg'), /Habitual/);
});

test('Interfaz: Whitelist sin referencias a Mus y gestión de Habitual en el panel', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'main.js'), 'utf8');
    assert.doesNotMatch(main, /VIP Mus|PASAPORTE VIP · MUS|MUS OFICIAL|Permisos de Mus/);
    assert.match(main, /socket\.emit\('setHabitualRank'/);
    assert.match(main, /code: 'HABITUAL'/);
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(server, /socket\.on\('setHabitualRank'[\s\S]{0,200}isSocketAdmin\(socket, AUTH_MANAGERS\)/);
});
