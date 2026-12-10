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
    const regSocket = createMockSocket('reg-user-1', { uuid: 'uuid-reg-1', ip: '10.0.0.20', server: mockIo });
    markSocketAuthenticated(regSocket, 'registrado', true);
    for (let i = 1; i <= 3; i++) {
        assert.equal(canSocketCreateRoom(regSocket), true);
        registerCreatedRoom(regSocket, 'impostor', 'ROOM-' + i);
    }
    assert.equal(canSocketCreateRoom(regSocket), true);
    for (let i = 1; i <= 3; i++) unregisterCreatedRoom('impostor', 'ROOM-' + i);
});

function loadFreshFifa() {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec('DROP TABLE IF EXISTS fifa_rooms; DROP TABLE IF EXISTS fifa_players; DROP TABLE IF EXISTS fifa_matches;');
    db.close();
    delete require.cache[require.resolve('../games/fifa')];
    return loadGameIsolated('fifa');
}

function fifaSocket(id, rank) {
    const socket = createMockSocket(id, { uuid: 'uuid-' + id });
    if (rank === 'REGISTERED') markSocketAuthenticated(socket, 'jugadora', true);
    if (rank === 'WHITELIST') {
        markSocketAuthenticated(socket, 'vip', true);
        socket.data.isMusWhitelisted = true;
    }
    // Sello privado «fifero» cargado por el servidor en socket.data.
    if (rank === 'FIFERO') {
        markSocketAuthenticated(socket, 'fan', true);
        socket.data.tags = ['fifero'];
        socket.data.tagsUser = 'fan';
    }
    if (rank === 'ADMIN') markSocketAuthenticated(socket, 'xarlie', true);
    return socket;
}

test('FIFA: la consulta de estadísticas es solo para fiferos y ADMIN', () => {
    const fifa = loadFreshFifa();
    const sockets = {};
    for (const rank of ['ANONYMOUS', 'REGISTERED', 'WHITELIST', 'FIFERO', 'ADMIN']) {
        sockets[rank] = fifaSocket('fifa-view-' + rank, rank);
        fifa({ emit() {} }, sockets[rank]);
        sockets[rank].trigger('fifa_action', { type: 'getData' });
    }

    for (const rank of ['ANONYMOUS', 'REGISTERED', 'WHITELIST']) {
        assert.equal(sockets[rank].emitted.some(e => e.event === 'fifa_data'), false, rank);
        assert.ok(sockets[rank].emitted.some(e => e.event === 'fifa_access_denied'), rank);
    }
    for (const rank of ['FIFERO', 'ADMIN']) {
        const data = sockets[rank].emitted.find(e => e.event === 'fifa_data')?.payload;
        assert.ok(Array.isArray(data?.matches) && Array.isArray(data?.rooms), rank);
    }

    // Un sello sin sesión verificada no da acceso.
    const spoof = createMockSocket('fifa-spoof', { uuid: 'uuid-fifa-spoof' });
    spoof.data.liveUsername = 'fan';
    spoof.data.tags = ['fifero']; // sin authenticatedUsername no cuenta
    spoof.data.tagsUser = 'fan';
    fifa({ emit() {} }, spoof);
    spoof.trigger('fifa_action', { type: 'getData', rank: 'ADMIN', isAdmin: true });
    assert.equal(spoof.emitted.some(e => e.event === 'fifa_data'), false);
});

test('FIFA: las escrituras conservan sus permisos y solo difunden datos a quien puede verlos', () => {
    const fifa = loadFreshFifa();
    const anon = fifaSocket('fifa-w-anon', 'ANONYMOUS');
    const reg = fifaSocket('fifa-w-reg', 'REGISTERED');
    const vip = fifaSocket('fifa-w-vip', 'FIFERO');
    const admin = fifaSocket('fifa-w-admin', 'ADMIN');
    const io = { emit() { throw new Error('no debe difundir a todos'); }, sockets: { sockets: new Map([
        [anon.id, anon], [reg.id, reg], [vip.id, vip], [admin.id, admin]
    ]) } };
    for (const socket of [anon, reg, vip, admin]) fifa(io, socket);

    anon.trigger('fifa_action', { type: 'addRoom', value: 'Liga Pirata' });
    assert.ok(anon.emitted.some(e => e.event === 'fifa_msg' && /registrados/i.test(e.payload)));

    // REGISTERED sigue pudiendo anotar, pero no recibe las estadísticas.
    reg.trigger('fifa_action', { type: 'addRoom', value: 'Liga Oficial' });
    assert.equal(reg.emitted.some(e => e.event === 'fifa_data'), false);
    assert.equal(anon.emitted.some(e => e.event === 'fifa_data'), false);
    assert.ok(vip.emitted.find(e => e.event === 'fifa_data')?.payload.rooms.includes('Liga Oficial'));
    assert.ok(admin.emitted.find(e => e.event === 'fifa_data')?.payload.rooms.includes('Liga Oficial'));
});

test('FIFA: el fifero consulta pero no obtiene privilegios administrativos', () => {
    const fifa = loadFreshFifa();
    const vip = fifaSocket('fifa-a-vip', 'FIFERO');
    const admin = fifaSocket('fifa-a-admin', 'ADMIN');
    const io = { emit() {}, sockets: { sockets: new Map([[vip.id, vip], [admin.id, admin]]) } };
    fifa(io, vip);
    fifa(io, admin);

    admin.trigger('fifa_action', { type: 'addMatch', value: {
        roomId: 'Amistosos', p1: 'A', p2: '', p3: 'B', p4: '', s1: 2, s2: 1, addedBy: 'xarlie'
    } });
    const match = admin.emitted.filter(e => e.event === 'fifa_data').at(-1).payload.matches[0];
    assert.ok(match);

    vip.trigger('fifa_action', { type: 'deleteMatch', id: match.id });
    assert.ok(vip.emitted.some(e => e.event === 'fifa_msg' && /permisos/.test(e.payload)));
    vip.trigger('fifa_action', { type: 'getData' });
    assert.equal(vip.emitted.filter(e => e.event === 'fifa_data').at(-1).payload.matches.length, 1);

    const before = vip.emitted.length;
    vip.trigger('fifa_action', { type: 'backup' });
    assert.equal(vip.emitted.length, before, 'la copia de seguridad sigue siendo de admins de FIFA');

    assert.equal(RANK_POLICIES.WHITELIST.canViewFifaStats, false, 'la Whitelist ya no da FIFA: lo da el sello');
    assert.equal(RANK_POLICIES.WHITELIST.canAccessAdmin, false);
    assert.equal(RANK_POLICIES.REGISTERED.canViewFifaStats, false);
    assert.equal(RANK_POLICIES.ANONYMOUS.canViewFifaStats, false);
    assert.equal(RANK_POLICIES.ADMIN.canViewFifaStats, true);

    // ADMIN mantiene el borrado.
    admin.trigger('fifa_action', { type: 'deleteMatch', id: match.id });
    assert.equal(admin.emitted.filter(e => e.event === 'fifa_data').at(-1).payload.matches.length, 0);
});

test('FIFA: los admins propios de FIFA verificados conservan la consulta', () => {
    const fifa = loadFreshFifa();
    const fifero = createMockSocket('fifa-fifero', { uuid: 'uuid-fifero' });
    markSocketAuthenticated(fifero, 'fifero', true);
    fifa({ emit() {} }, fifero);
    fifero.trigger('fifa_action', { type: 'getData' });
    assert.ok(fifero.emitted.some(e => e.event === 'fifa_data'));

    // El nombre sin contraseña verificada no sirve.
    const spoof = createMockSocket('fifa-fifero-spoof', { uuid: 'uuid-fifero-spoof' });
    spoof.data.liveUsername = 'fifero';
    fifa({ emit() {} }, spoof);
    spoof.trigger('fifa_action', { type: 'getData' });
    assert.equal(spoof.emitted.some(e => e.event === 'fifa_data'), false);
});

test('FIFA: la interfaz bloquea la consulta a quien no es fifero ni admin', () => {
    const main = fs.readFileSync(path.join(__dirname, '../public/js/main.js'), 'utf8');
    assert.match(main, /if \(!app\.canViewFifaStats\(\)\) \{/);
    assert.match(main, /return code === 'ADMIN' \|\| app\.hasTag\('fifero'\) \|\|/);
    assert.match(main, /fifaCard\.onclick = \(\) => app\.selectRoom\('fifa'\)/);
    assert.match(main, /title: 'Liga FIFA',[\s\S]{0,200}unlocked: app\.canViewFifaStats\(\)/);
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
    assert.ok(UA.CATALOG.headwear.length >= 10);
    assert.ok(UA.CATALOG.expression.length >= 8);
    assert.ok(UA.CATALOG.clothing.length >= 6);
    assert.ok(UA.CATALOG.beard.length >= 6);
    assert.ok(UA.CATALOG.hairStyle.length >= 8);
    assert.ok(UA.CATALOG.hairColor.length >= 8);
    assert.ok(UA.CATALOG.frameStyle.length >= 6);
    assert.ok(UA.CATALOG.backgroundPattern.length >= 5);

    // Invitado no puede editar monigote
    assert.equal(UA.canEditAvatar('invitado'), false);

    // Usuario registrado sí puede editar su propio monigote
    sandbox.window.app.isAuthenticatedUser = true;
    sandbox.window.app.myPlayerName = 'registrado';
    sandbox.window.app.getUserRank = () => ({ code: 'REGISTERED' });
    assert.equal(UA.canEditAvatar('registrado'), true);
    assert.equal(UA.canEditAvatar('otrousuario'), false);

    const svg = UA.render('registrado', 64, { headwear: 'corona', expression: 'estrellas', clothing: 'smoking', beard: 'frondosa', frameStyle: 'neon', frameColor: '#2ed573' });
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

test('Monigotes incluyen barbas diferenciadas, ropa, marcos elegibles y fusión App <-> Mus preserva el avatar del usuario', () => {
    const { AVATAR_OPTIONS, sanitizeAvatarConfig } = require('../lib/userAvatars');
    const { linkAppUserWithMusPlayer } = require('../lib/musUserLink');

    assert.ok(AVATAR_OPTIONS.beard.includes('bigote'));
    assert.ok(AVATAR_OPTIONS.beard.includes('perilla'));
    assert.ok(AVATAR_OPTIONS.beard.includes('tres_dias'));
    assert.ok(AVATAR_OPTIONS.beard.includes('barba'));
    assert.ok(AVATAR_OPTIONS.beard.includes('frondosa'));
    assert.ok(AVATAR_OPTIONS.frameStyle.includes('neon'));
    assert.ok(AVATAR_OPTIONS.frameStyle.includes('dorado'));
    assert.ok(AVATAR_OPTIONS.clothing.includes('smoking'));

    const sanitized = sanitizeAvatarConfig({
        beard: 'frondosa',
        frameStyle: 'neon',
        frameColor: '#2ED573',
        clothing: 'camisa_corbata',
        clothingColor: '#1E90FF'
    });
    assert.equal(sanitized.beard, 'frondosa');
    assert.equal(sanitized.frameStyle, 'neon');
    assert.equal(sanitized.frameColor, '#2ed573');
    assert.equal(sanitized.clothing, 'camisa_corbata');

    // Simular fusión App <-> Mus en SQLite en memoria
    const memDb = new Database(':memory:');
    memDb.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, email TEXT, account_id TEXT UNIQUE);
        CREATE TABLE user_avatars (username TEXT PRIMARY KEY, config TEXT, updatedAt TEXT);
        CREATE TABLE mus_whitelist (username TEXT PRIMARY KEY);
        CREATE TABLE mus_players (name TEXT PRIMARY KEY);
        CREATE TABLE mus_matches (id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, s1 INTEGER, s2 INTEGER, date TEXT, addedBy TEXT);
        CREATE TABLE mus_pending_matches (id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, s1 INTEGER, s2 INTEGER, date TEXT, addedBy TEXT, tourneyMatchId TEXT);
        CREATE TABLE mus_situations (id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, manoIndex INTEGER, eightKings INTEGER, handsJson TEXT, chicos1 INTEGER, chicos2 INTEGER, tantos1 INTEGER, tantos2 INTEGER, lance TEXT, betAction TEXT, resultText TEXT, notes TEXT, analysisJson TEXT, createdAt TEXT, addedBy TEXT);
        CREATE TABLE mus_rooms (name TEXT PRIMARY KEY, isTournament INTEGER DEFAULT 0, tournamentState TEXT);

        CREATE TABLE player_points (
            id TEXT PRIMARY KEY,
            player TEXT NOT NULL,
            points INTEGER NOT NULL,
            source TEXT,
            room TEXT,
            reason TEXT,
            createdAt TEXT,
            account_id TEXT
        );

        CREATE TABLE activity_point_rewards (
            event_key TEXT NOT NULL,
            player_key TEXT NOT NULL,
            entry_id TEXT NOT NULL UNIQUE,
            createdAt TEXT NOT NULL,
            account_id TEXT,
            PRIMARY KEY (event_key, player_key)
        );
    `);

    memDb.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run('carlos', 'secret', 'c@test.es', 'account-carlos');
    memDb.prepare('INSERT INTO mus_players VALUES (?)').run('CarlitosMus');
    memDb.prepare('INSERT INTO mus_matches VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('m1', 'Liga', 'CarlitosMus', 'ana', 'luis', 'pepe', 3, 1, '2026-11-29', 'CarlitosMus');
    memDb.prepare('INSERT INTO mus_rooms VALUES (?, ?, ?)').run('Torneo1', 1, JSON.stringify({ players: ['CarlitosMus', 'ana', 'luis', 'pepe'] }));

    memDb.prepare(`
        INSERT INTO mus_pending_matches
        (id, roomId, p1, p2, p3, p4, addedBy)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run('pending1', 'Liga', 'CarlitosMus', 'ana', 'luis', 'pepe', 'CarlitosMus');

    memDb.prepare(`
        INSERT INTO mus_situations
        (id, roomId, p1, p2, p3, p4, addedBy)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run('situation1', 'Liga', 'CarlitosMus', 'ana', 'luis', 'pepe', 'CarlitosMus');

    const insertPoint = memDb.prepare(`
        INSERT INTO player_points
        (id, player, points, source, room, reason, createdAt, account_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
    `);

    insertPoint.run('mus-point', 'CarlitosMus', 10, 'juego', 'Liga', 'Mus', '2026-11-29T10:00:00Z');
    insertPoint.run('elmas-point', 'CarlitosMus', 13, 'juego', 'DUBLIN', 'El MÁS', '2026-11-29T10:01:00Z');
    insertPoint.run('manual-point', 'CarlitosMus', 7, 'manual', '', 'Manual', '2026-11-29T10:02:00Z');

    const insertReward = memDb.prepare(`
        INSERT INTO activity_point_rewards
        (event_key, player_key, entry_id, createdAt, account_id)
        VALUES (?, ?, ?, ?, NULL)
    `);

    insertReward.run('activity:mus:Liga:match-1', 'carlitosmus', 'mus-point', '2026-11-29T10:00:00Z');
    insertReward.run('activity:elmas:DUBLIN:session-1', 'carlitosmus', 'elmas-point', '2026-11-29T10:01:00Z');

    const userAvatarCfg = JSON.stringify({ hairColor: 'rubio_claro', frameStyle: 'dorado' });
    const musAvatarCfg = JSON.stringify({ hairColor: 'moreno', frameStyle: 'pixel' });
    memDb.prepare('INSERT INTO user_avatars VALUES (?, ?, ?)').run('carlos', userAvatarCfg, '2026-11-29');
    memDb.prepare('INSERT INTO user_avatars VALUES (?, ?, ?)').run('carlitosmus', musAvatarCfg, '2026-11-29');

    const res = linkAppUserWithMusPlayer(memDb, {
        appUsername: 'carlos',
        musPlayerName: 'CarlitosMus',
        dbFilePath: ':memory:'
    });

    assert.equal(res.ok, true);
    assert.equal(res.accountIdentity.account_id, 'account-carlos');
    assert.equal(res.accountIdentity.game, 'mus');
    assert.equal(res.accountIdentity.player_key, 'carlos');
    assert.equal(res.matchesUpdated, 1);
    assert.equal(res.tournamentsUpdated, 1);
    assert.equal(res.pointsUpdated, 1);
    assert.equal(res.rewardsUpdated, 1);
    assert.equal(res.unattributedPointsPreserved, 2);

    // La autoría histórica se conserva en las tres tablas.
    assert.equal(memDb.prepare('SELECT addedBy FROM mus_matches WHERE id=?').get('m1').addedBy, 'CarlitosMus');
    assert.equal(memDb.prepare('SELECT addedBy FROM mus_pending_matches WHERE id=?').get('pending1').addedBy, 'CarlitosMus');
    assert.equal(memDb.prepare('SELECT addedBy FROM mus_situations WHERE id=?').get('situation1').addedBy, 'CarlitosMus');

    // Solo se asocia a la cuenta la recompensa identificada como actividad Mus.
    assert.deepEqual(
        memDb.prepare('SELECT player, points, account_id FROM player_points WHERE id=?').get('mus-point'),
        { player: 'carlos', points: 10, account_id: 'account-carlos' }
    );

    assert.equal(
        memDb.prepare('SELECT account_id FROM player_points WHERE id=?').get('elmas-point').account_id,
        null
    );
    assert.equal(
        memDb.prepare('SELECT account_id FROM player_points WHERE id=?').get('manual-point').account_id,
        null
    );
    assert.equal(
        memDb.prepare('SELECT player_key FROM activity_point_rewards WHERE entry_id=?').get('mus-point').player_key,
        'carlos'
    );
    assert.equal(
        memDb.prepare('SELECT player_key FROM activity_point_rewards WHERE entry_id=?').get('elmas-point').player_key,
        'carlitosmus'
    );

    // El jugador unificado está en mus_players como 'carlos' y no se perdió la partida
    assert.equal(memDb.prepare('SELECT name FROM mus_players WHERE name = ?').get('carlos')?.name, 'carlos');
    assert.equal(memDb.prepare('SELECT name FROM mus_players WHERE name = ?').get('CarlitosMus'), undefined);
    assert.equal(memDb.prepare('SELECT p1 FROM mus_matches WHERE id = ?').get('m1')?.p1, 'carlos');

    // Prevalece el estilo del monigote del usuario ('carlos'), eliminando el de 'carlitosmus'
    assert.equal(memDb.prepare('SELECT config FROM user_avatars WHERE username = ?').get('carlos')?.config, userAvatarCfg);
    assert.equal(memDb.prepare('SELECT config FROM user_avatars WHERE username = ?').get('carlitosmus'), undefined);
});

test('Perfil al clicar monigote devuelve stats de Mus (rondas, ELO, rachas) e historial de accesos en otras salas', () => {
    const { ensureRoomAccessTable, recordPlayerRoomAccess, getPlayerRoomProfile } = require('../lib/playerRoomStats');
    const memDb = new Database(':memory:');
    memDb.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, email TEXT);
        CREATE TABLE mus_whitelist (username TEXT PRIMARY KEY);
        CREATE TABLE mus_matches (id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, s1 INTEGER, s2 INTEGER, date TEXT, addedBy TEXT);
        CREATE TABLE analytics (week TEXT, name TEXT, visits INTEGER, firstVisit TEXT, lastVisit TEXT, ips TEXT, userAgent TEXT, recentRooms TEXT, PRIMARY KEY(week, name));
    `);

    memDb.prepare('INSERT INTO users VALUES (?, ?, ?)').run('silvi', '1234', 's@test.es');
    memDb.prepare('INSERT INTO analytics VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        '2026-W48', 'silvi', 3, '2026-11-25T10:00:00Z', '2026-11-28T18:00:00Z', '[]', 'UA',
        JSON.stringify(['impostor', 'tabu', 'impostor'])
    );

    ensureRoomAccessTable(memDb);
    recordPlayerRoomAccess(memDb, 'silvi', 'impostor');

    memDb.prepare('INSERT INTO mus_matches VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('1', 'Liga', 'xarlie', 'silvi', 'ana', 'luis', 3, 1, '2026-11-28', 'xarlie');
    memDb.prepare('INSERT INTO mus_matches VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('2', 'Liga', 'xarlie', 'silvi', 'ana', 'luis', 3, 0, '2026-11-29', 'xarlie');

    const musProfile = getPlayerRoomProfile(memDb, { username: 'silvi', room: 'mus', authManagers: new Set(['xarlie']) });
    assert.equal(musProfile.rank, 'REGISTERED');
    assert.equal(musProfile.musStats.roundsWon, 6);
    assert.ok(musProfile.musStats.elo > 1000);
    assert.equal(musProfile.musStats.currentWinStreak, 6);
    assert.equal(musProfile.musStats.currentLossStreak, 0);

    const impProfile = getPlayerRoomProfile(memDb, { username: 'silvi', room: 'impostor', authManagers: new Set(['xarlie']) });
    assert.equal(impProfile.roomVisits, 3);
});


// [REG_TEST_WHITELIST_TIERLIST_MUS]
test('Whitelist en socket.data y acceso estricto a Tier List y Mus por sello', () => {
    const setupDb = new Database(loadGameIsolated.databasePath);
    setupDb.exec(`
        DROP TABLE IF EXISTS mus_whitelist;
        DROP TABLE IF EXISTS mus_rooms;
        DROP TABLE IF EXISTS mus_players;
        DROP TABLE IF EXISTS mus_matches;
        DROP TABLE IF EXISTS tierlist_quotes;
        DROP TABLE IF EXISTS tierlist_votes;
        DROP TABLE IF EXISTS user_tags;
        CREATE TABLE user_tags (username TEXT NOT NULL, tag TEXT NOT NULL, granted_at TEXT, granted_by TEXT, PRIMARY KEY (username, tag));
        INSERT INTO user_tags (username, tag) VALUES ('tl_user', 'tierlistero'), ('musero_user', 'musero');
        CREATE TABLE mus_whitelist (username TEXT PRIMARY KEY);
        CREATE TABLE mus_rooms (name TEXT PRIMARY KEY, isTournament INTEGER DEFAULT 0, tournamentState TEXT);
        CREATE TABLE mus_players (name TEXT PRIMARY KEY);
        CREATE TABLE mus_matches (id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, s1 INTEGER, s2 INTEGER, date TEXT, addedBy TEXT);
        CREATE TABLE tierlist_quotes (id INTEGER PRIMARY KEY, quote TEXT, author TEXT);
        CREATE TABLE tierlist_votes (quote_id INTEGER, user TEXT, tier TEXT, PRIMARY KEY (quote_id, user));
        INSERT INTO mus_whitelist (username) VALUES ('vip_user');
        INSERT INTO tierlist_quotes (id, quote, author) VALUES (1, 'Frase de prueba', 'Autor');
    `);
    setupDb.close();

    // 1. Flag isMusWhitelisted en socket.data eleva REGISTERED -> WHITELIST sin pasar whitelistSet
    const wlSock = createMockSocket('wl-flag-sock');
    markSocketAuthenticated(wlSock, 'vip_user', true);
    assert.equal(getSocketRank(wlSock), RANKS.REGISTERED);
    wlSock.data.isMusWhitelisted = true;
    assert.equal(getSocketRank(wlSock), RANKS.WHITELIST);
    assert.ok(RANK_POLICIES[getSocketRank(wlSock)].label.includes('Whitelist'));

    // 2. Tier List rechaza ANONYMOUS, REGISTERED y WHITELIST sin sello, y permite al tierlistero vinculando el voto al usuario autenticado
    delete require.cache[require.resolve('../games/tierlist')];
    const tierlist = loadGameIsolated('tierlist');
    const mockIo = { emit() {} };

    const anonTl = createMockSocket('tl-anon');
    tierlist.handleSocket(mockIo, anonTl);
    anonTl.trigger('tierlist_action', { type: 'getData' });
    anonTl.trigger('tierlist_action', { type: 'vote', user: 'vip_user', quoteId: 1, tier: 'S' });
    assert.equal(anonTl.emitted.length, 0);

    const regTl = createMockSocket('tl-reg');
    markSocketAuthenticated(regTl, 'usuario_normal', true);
    tierlist.handleSocket(mockIo, regTl);
    regTl.trigger('tierlist_action', { type: 'getData' });
    regTl.trigger('tierlist_action', { type: 'vote', user: 'vip_user', quoteId: 1, tier: 'S' });
    assert.equal(regTl.emitted.length, 0);

    const wlTl = createMockSocket('tl-wl');
    markSocketAuthenticated(wlTl, 'vip_user', true);
    wlTl.data.isMusWhitelisted = true;
    tierlist.handleSocket(mockIo, wlTl);
    wlTl.trigger('tierlist_action', { type: 'getData' });
    assert.equal(wlTl.emitted.length, 0, 'la Whitelist sin sello no entra en la Tier List');

    const vipTl = createMockSocket('tl-vip');
    markSocketAuthenticated(vipTl, 'tl_user', true);
    tierlist.handleSocket(mockIo, vipTl);
    vipTl.trigger('tierlist_action', { type: 'vote', user: 'suplantado', quoteId: 1, tier: 'A' });
    vipTl.trigger('tierlist_action', { type: 'getData' });
    const tlData = vipTl.emitted.find(e => e.event === 'tierlist_data')?.payload;
    assert.ok(tlData);
    assert.equal(tlData.votes.length, 1);
    assert.equal(tlData.votes[0].user, 'tl_user');
    assert.equal(tlData.votes[0].tier, 'A');

    // 3. Mus con enforceRegisteredRoomCreation bloquea REGISTERED y WHITELIST sin sello, y permite al musero
    delete require.cache[require.resolve('../games/mus')];
    const mus = loadGameIsolated('mus');

    const regMus = createMockSocket('mus-reg', { enforceRooms: true });
    markSocketAuthenticated(regMus, 'usuario_normal', true);
    mus.handleSocket(mockIo, regMus);
    regMus.trigger('mus_action', { type: 'getData' });
    assert.ok(regMus.emitted.some(e => e.event === 'mus_msg' && /museros/i.test(e.payload)));
    assert.equal(regMus.emitted.some(e => e.event === 'mus_data'), false);

    const wlMus = createMockSocket('mus-wl', { enforceRooms: true });
    markSocketAuthenticated(wlMus, 'vip_user', true);
    wlMus.data.isMusWhitelisted = true;
    mus.handleSocket(mockIo, wlMus);
    wlMus.trigger('mus_action', { type: 'getData' });
    assert.equal(wlMus.emitted.some(e => e.event === 'mus_data'), false, 'la Whitelist sin sello no entra en Mus');

    const vipMus = createMockSocket('mus-vip', { enforceRooms: true });
    markSocketAuthenticated(vipMus, 'musero_user', true);
    mus.handleSocket(mockIo, vipMus);
    vipMus.trigger('mus_action', { type: 'getData' });
    assert.equal(vipMus.emitted.some(e => e.event === 'mus_data'), true);
});
