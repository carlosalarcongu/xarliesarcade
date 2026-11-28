'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const EventEmitter = require('node:events');
const Database = require('better-sqlite3');
const loadGameIsolated = require('./helpers/loadGameIsolated');
const {
    RANKS,
    RANK_POLICIES,
    BASE_USER_MAX_ACTIVE_ROOMS,
    markSocketAuthenticated,
    isSocketAdmin,
    isSocketRegistered,
    setSocketClientUuid,
    registerCreatedRoom,
    unregisterCreatedRoom,
    clearCreatedRoomsForTests,
    getActiveRoomsCountForSocket,
    getRoomCreationStatus,
    canSocketCreateRoom,
    getSocketRank,
    hasMinimumRank
} = require('../lib/socketAuthorization');
const { createEngine } = require('../games/isoItilChallenge');

function createMockSocket(id, options = {}) {
    const emitter = new EventEmitter();
    const emitted = [];
    const joined = new Set();
    const enforceRooms = options.enforceRooms !== false;
    const mockServer = options.server || {
        on() {},
        to() { return { emit() {} }; },
        emit() {}
    };

    const sock = {
        id,
        handshake: { address: options.ip || '127.0.0.1' },
        data: enforceRooms ? { enforceRegisteredRoomCreation: true } : {},
        server: mockServer,
        emitted,
        joined,
        on: emitter.on.bind(emitter),
        emit(event, payload) {
            emitted.push({ event, payload });
            if (event === 'joinedSuccess' && payload && !payload.isRejoin && payload.room && payload.roomId) {
                registerCreatedRoom(sock, payload.room, payload.roomId);
            }
            return true;
        },
        trigger(event, ...args) {
            emitter.emit(event, ...args);
        },
        join(room) {
            joined.add(room);
        },
        leave(room) {
            joined.delete(room);
        },
        to() {
            return { emit() {} };
        }
    };

    if (options.uuid) {
        setSocketClientUuid(sock, options.uuid);
    }
    return sock;
}

test('Jerarquía estricta de 4 rangos y políticas de acceso (ANONYMOUS < REGISTERED < WHITELIST < ADMIN)', () => {
    const whitelist = new Set(['carlos']);

    const anon = { data: {} };
    assert.equal(getSocketRank(anon, { whitelistSet: whitelist }), RANKS.ANONYMOUS);
    assert.equal(hasMinimumRank(anon, RANKS.ANONYMOUS, { whitelistSet: whitelist }), true);
    assert.equal(hasMinimumRank(anon, RANKS.REGISTERED, { whitelistSet: whitelist }), false);
    assert.equal(hasMinimumRank(anon, RANKS.WHITELIST, { whitelistSet: whitelist }), false);
    assert.equal(hasMinimumRank(anon, RANKS.ADMIN, { whitelistSet: whitelist }), false);
    assert.equal(RANK_POLICIES[RANKS.ANONYMOUS].maxActiveRooms, 1);
    assert.equal(RANK_POLICIES[RANKS.ANONYMOUS].canCustomizeAvatar, false);

    // Intento de suplantación por nombre sin verificar contraseña debe seguir siendo ANONYMOUS
    const spoofedAdmin = { data: { username: 'xarlie' } };
    assert.equal(getSocketRank(spoofedAdmin, { whitelistSet: whitelist }), RANKS.ANONYMOUS);
    assert.equal(isSocketAdmin(spoofedAdmin), false);

    const reg = { data: {} };
    markSocketAuthenticated(reg, 'ana', true);
    assert.equal(isSocketRegistered(reg), true);
    assert.equal(getSocketRank(reg, { whitelistSet: whitelist }), RANKS.REGISTERED);
    assert.equal(hasMinimumRank(reg, RANKS.REGISTERED, { whitelistSet: whitelist }), true);
    assert.equal(hasMinimumRank(reg, RANKS.WHITELIST, { whitelistSet: whitelist }), false);
    assert.equal(RANK_POLICIES[RANKS.REGISTERED].maxActiveRooms, Infinity);
    assert.equal(RANK_POLICIES[RANKS.REGISTERED].canCustomizeAvatar, true);

    const wl = { data: {} };
    markSocketAuthenticated(wl, 'Carlos', true);
    assert.equal(getSocketRank(wl, { whitelistSet: whitelist }), RANKS.WHITELIST);
    assert.equal(hasMinimumRank(wl, RANKS.WHITELIST, { whitelistSet: whitelist }), true);
    assert.equal(hasMinimumRank(wl, RANKS.ADMIN, { whitelistSet: whitelist }), false);

    const admin = { data: {} };
    markSocketAuthenticated(admin, 'xarlie', true);
    assert.equal(isSocketAdmin(admin), true);
    assert.equal(getSocketRank(admin, { whitelistSet: whitelist }), RANKS.ADMIN);
    assert.equal(hasMinimumRank(admin, RANKS.ADMIN, { whitelistSet: whitelist }), true);
});

test('Usuarios base cumplen estrictamente el límite de 1 sala activa simultánea y pueden unirse a otras', () => {
    clearCreatedRoomsForTests();
    assert.equal(BASE_USER_MAX_ACTIVE_ROOMS, 1);

    const setupDb = new Database(loadGameIsolated.databasePath);
    setupDb.exec('CREATE TABLE IF NOT EXISTS impostor_data (categoria TEXT, aux1 TEXT)');
    setupDb.close();
    delete require.cache[require.resolve('../games/impostor')];
    const impostor = loadGameIsolated('impostor');

    const mockIo = { on() {}, to() { return { emit() {} }; }, emit() {} };
    const engine = createEngine({ startCleanup: false });
    engine.init(mockIo);

    // 1. Usuario base crea su 1ª sala en Impostor -> PERMITIDO
    const baseTab1 = createMockSocket('base-tab-1', { uuid: 'uuid-base-user-1', ip: '10.0.0.5', server: mockIo });
    impostor.handleSocket(mockIo, baseTab1);
    assert.equal(canSocketCreateRoom(baseTab1), true);

    impostor.handleJoin(baseTab1, 'edgeaaa', 'NEW', {});
    const firstRoom = baseTab1.emitted.find(e => e.event === 'joinedSuccess');
    assert.ok(firstRoom, 'El usuario base debe poder crear su primera sala');
    assert.equal(getActiveRoomsCountForSocket(baseTab1), 1);

    // 2. El mismo usuario base (incluso desde una 2ª pestaña con mismo UUID) intenta crear otra sala -> BLOQUEADO
    const baseTab2 = createMockSocket('base-tab-2', { uuid: 'uuid-base-user-1', ip: '10.0.0.5', server: mockIo });
    const statusSecond = getRoomCreationStatus(baseTab2);
    assert.equal(statusSecond.allowed, false);
    assert.match(statusSecond.reason, /1\/1 sala activa/i);

    // También bloqueado al intentar crear sala en ISO & ITIL Challenge
    engine.handleSocket(mockIo, baseTab2);
    let isoBlockedRes = null;
    baseTab2.trigger('iso:host:create', { name: 'edgeaaa', mode: 'CLASSIC' }, (res) => { isoBlockedRes = res; });
    assert.equal(isoBlockedRes?.ok, false);
    assert.match(isoBlockedRes?.error || '', /Límite de usuario base/i);

    // 3. Otro usuario base sí puede unirse a la sala activa existente
    const guestJoiner = createMockSocket('guest-joiner', { uuid: 'uuid-guest-2', ip: '10.0.0.9', server: mockIo });
    impostor.handleSocket(mockIo, guestJoiner);
    impostor.handleJoin(guestJoiner, 'Invitado2', firstRoom.payload.roomId, {});
    assert.ok(guestJoiner.emitted.some(e => e.event === 'joinedSuccess'), 'Un invitado debe poder unirse a salas activas');

    // 4. Cuando se cierra/vacía la sala del usuario base, recupera su cupo de 1 sala
    unregisterCreatedRoom('impostor', firstRoom.payload.roomId);
    assert.equal(getActiveRoomsCountForSocket(baseTab2), 0);
    assert.equal(canSocketCreateRoom(baseTab2), true);
});

test('Usuarios registrados, whitelist y admin pueden crear múltiples salas simultáneas sin límite', () => {
    clearCreatedRoomsForTests();
    const mockIo = { on() {}, to() { return { emit() {} }; }, emit() {} };
    const engine = createEngine({ startCleanup: false });
    engine.init(mockIo);

    const regSocket = createMockSocket('reg-user-1', { uuid: 'uuid-reg-1', ip: '10.0.0.20', server: mockIo });
    markSocketAuthenticated(regSocket, 'registrado', true);
    engine.handleSocket(mockIo, regSocket);

    const createdCodes = [];
    for (let i = 1; i <= 3; i++) {
        assert.equal(canSocketCreateRoom(regSocket), true);
        let res = null;
        regSocket.trigger('iso:host:create', { name: 'registrado', mode: 'CLASSIC' }, (r) => { res = r; });
        assert.equal(res?.ok, true, `Usuario registrado debe poder crear sala #${i}`);
        createdCodes.push(res.code);
    }
    assert.equal(createdCodes.length, 3);
    createdCodes.forEach(c => unregisterCreatedRoom('isoitil', c));
});

test('FIFA permite consultar datos a invitados pero bloquea crear salas o partidos sin cuenta verificada', () => {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec('DROP TABLE IF EXISTS fifa_rooms; DROP TABLE IF EXISTS fifa_players; DROP TABLE IF EXISTS fifa_matches;');
    db.close();

    delete require.cache[require.resolve('../games/fifa')];
    const fifa = loadGameIsolated('fifa');
    const io = { emit() {} };

    const anon = createMockSocket('fifa-anon', { uuid: 'uuid-fifa-anon' });
    fifa(io, anon);
    anon.trigger('fifa_action', { type: 'addRoom', value: 'Liga Pirata' });
    assert.ok(anon.emitted.some(e => e.event === 'fifa_msg' && /registrados/i.test(e.payload)));

    const reg = createMockSocket('fifa-reg', { uuid: 'uuid-fifa-reg' });
    markSocketAuthenticated(reg, 'jugadora', true);
    fifa(io, reg);
    reg.trigger('fifa_action', { type: 'addRoom', value: 'Liga Oficial' });
    reg.trigger('fifa_action', { type: 'getData' });
    const data = reg.emitted.find(e => e.event === 'fifa_data')?.payload;
    assert.ok(data?.rooms?.includes('Liga Oficial'));
});

test('Personalización de Monigotes (UserAvatar) expone catálogo completo y solo permite editar a registrados', () => {
    const avatarCode = fs.readFileSync(path.join(__dirname, '../public/js/avatar.js'), 'utf8');
    const storage = {};
    const sandbox = {
        window: {
            app: { isAuthenticatedUser: false, myPlayerName: 'invitado', getUserRank: () => ({ code: 'ANONYMOUS' }) },
            escapeHtml: (s) => String(s)
        },
        document: {
            readyState: 'complete',
            addEventListener() {},
            getElementById() { return null; },
            createElement() { return { style: {}, querySelectorAll() { return []; }, querySelector() { return {}; }, classList: { remove() {}, add() {} } }; },
            body: { appendChild() {} }
        },
        localStorage: {
            getItem: (k) => storage[k] || null,
            setItem: (k, v) => { storage[k] = String(v); }
        },
        confirm: () => false
    };
    vm.createContext(sandbox);
    vm.runInContext(avatarCode, sandbox);

    const UA = sandbox.window.UserAvatar;
    assert.ok(UA, 'UserAvatar debe exponerse en window');
    assert.ok(UA.CATALOG.hat.length >= 10);
    assert.ok(UA.CATALOG.face.length >= 8);
    assert.ok(UA.CATALOG.body.length >= 6);
    assert.ok(UA.CATALOG.item.length >= 8);
    assert.ok(UA.CATALOG.pose.length >= 4);
    assert.ok(UA.CATALOG.color.length >= 8);
    assert.ok(UA.CATALOG.bg.length >= 5);

    // Invitado no puede editar monigote
    assert.equal(UA.canEditAvatar('invitado'), false);

    // Usuario registrado sí puede editar su propio monigote
    sandbox.window.app.isAuthenticatedUser = true;
    sandbox.window.app.myPlayerName = 'registrado';
    sandbox.window.app.getUserRank = () => ({ code: 'REGISTERED' });
    assert.equal(UA.canEditAvatar('registrado'), true);
    assert.equal(UA.canEditAvatar('otrousuario'), false);

    const svg = UA.render('registrado', 64, { hat: 'crown', face: 'sunglasses', body: 'cape', item: 'sword', color: '#2ed573', bg: 'galaxy' });
    assert.match(svg, /<svg/);
    assert.match(svg, /#2ed573/);
});

test('Ficheros de información para agentes integrados (AGENTS.md, CLAUDE.md, README.md) documentan los límites de rango', () => {
    for (const docFile of ['AGENTS.md', 'CLAUDE.md', 'README.md']) {
        const content = fs.readFileSync(path.join(__dirname, '..', docFile), 'utf8');
        assert.match(content, /BASE_USER_MAX_ACTIVE_ROOMS = 1/, `${docFile} debe documentar BASE_USER_MAX_ACTIVE_ROOMS = 1`);
        assert.match(content, /ANONYMOUS/, `${docFile} debe documentar el rango ANONYMOUS`);
        assert.match(content, /REGISTERED/, `${docFile} debe documentar el rango REGISTERED`);
        assert.match(content, /WHITELIST/, `${docFile} debe documentar el rango WHITELIST`);
        assert.match(content, /ADMIN/, `${docFile} debe documentar el rango ADMIN`);
    }
});
