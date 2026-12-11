const { getAppVersion } = require('./lib/appVersion');
// server.js
require('dotenv').config();

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const {
    ADMIN_USERNAMES,
    RANKS,
    markSocketAuthenticated,
    isSocketAdmin,
    isSocketRegistered,
    getSocketRank,
    RANK_POLICIES,
    hasMinimumRank,
    setSocketClientUuid,
    bindSocketGamePlayer,
    isSocketBoundToGamePlayer,
    clearSocketGamePlayerBinding,
    registerCreatedRoom,
    unregisterCreatedRoom,
    getCreatedRoomOwnerName,
    syncActiveRoomsSnapshot,
    getRoomCreationStatus,
    canSocketCreateRoom
} = require('./lib/socketAuthorization');
const { MAX_SOCKET_PAYLOAD_BYTES, createIncomingEventGuard } = require('./lib/socketEventGuard');
const { sanitizeAvatarConfig, getAllUserAvatars, getUserAvatarUnlocks, getMissingAvatarUnlocks, unlockUserAvatarItem, AVATAR_ITEM_PRICES } = require('./lib/userAvatars');
const { linkAppUserWithMusPlayer } = require('./lib/musUserLink');
const { ensureAccountRenameSchema, getAccountRenameStatus, renameAccount, RESERVED_NAMES: RESERVED_ACCOUNT_NAMES } = require('./lib/accountRename');
const { habitualProgress, HABITUAL_GOAL } = require('./lib/rankPerks');
const UserTags = require('./lib/userTags');
const HabitualAuto = require('./lib/habitualAuto');
const { ensureAccountGameIdentitiesSchema } = require('./lib/accountGameIdentities');
const { ensureRoomAccessTable, recordPlayerRoomAccess, getPlayerRoomProfile } = require('./lib/playerRoomStats');
const {
    ensurePlayerPointsTable,
    awardPlayerPoints,
    getPlayerPointsSummary,
    getAccountPointsSummary,
    getPointsLeaderboard
} = require('./lib/playerPoints');
const { createEmailNotifications } = require('./lib/emailNotifications');
const { grantVisitReward } = require('./lib/visitReward');
const { createFriends } = require('./lib/friends');
const { grantOnlineBonus } = require('./lib/onlineBonus');
const {
    createNotificationCenter,
    setDefaultNotificationCenter,
    notifyPointsAwarded
} = require('./lib/arcadeNotifications');
const {
    verifyUserPassword,
    applyPasswordRequest,
    validStoredHash
} = require('./lib/passwordAccounts');
const {
    hashPassword,
    verifyPassword,
    isArgon2idHash
} = require('./lib/passwordSecurity');

const {
    createCombatSessionManager
} = require('./lib/guerra7/combatSessions');

const {
    createCombatRouter
} = require('./lib/guerra7/combatApi');

const {
    ensureGuerra7FeatureSettings,
    getGuerra7GameMode,
    setGuerra7GameMode,
    getGuerra7BattleSimulationEnabled,
    setGuerra7BattleSimulationEnabled
} = require('./lib/guerra7/featureSettings');


function isAuthorizedAdminSocket(socket, db, token) {
    if (isSocketAdmin(socket)) return true;
    if (typeof token === 'string' && token.length >= 8 && token.length <= 128) {
        try {
            const sess = db.prepare('SELECT username, is_authenticated FROM sessions WHERE token = ?').get(token);
            if (sess && sess.is_authenticated === 1 && typeof sess.username === 'string') {
                const cleanUser = sess.username.trim().toLowerCase();
                if (ADMIN_USERNAMES.has(cleanUser)) {
                    markSocketAuthenticated(socket, cleanUser, true);
                    return true;
                }
            }
        } catch (e) {}
    }
    return false;
}

function isHabitualUsername(username) {
    if (!username) return false;
    return Boolean(db.prepare('SELECT 1 FROM habitual_users WHERE LOWER(TRIM(username)) = ?').get(username));
}

// Habitual automático: lo da al cumplir el objetivo, salvo a quien ya tiene un
// rango superior o a quien el administrador se lo quitó a mano.
function hasRankAboveHabitual(username) {
    if (AUTH_MANAGERS.has(username)) return true;
    return Boolean(db.prepare('SELECT 1 FROM mus_whitelist WHERE LOWER(TRIM(username)) = ?').get(username));
}

function maybeAutoGrantHabitual(username) {
    const granted = HabitualAuto.maybeGrant(db, username, { skip: hasRankAboveHabitual });
    if (granted) console.log(`[rangos] ${username} recibe Habitual automáticamente`);
    return granted;
}

// Revisa cada cierto tiempo a los conectados: los puntos suben mientras juegan.
function sweepAutoHabitual() {
    const seen = new Set();
    let anyGranted = false;
    for (const s of io.sockets.sockets.values()) {
        const u = typeof s.data?.authenticatedUsername === 'string' ? s.data.authenticatedUsername.trim().toLowerCase() : '';
        if (!u || seen.has(u)) continue;
        seen.add(u);
        if (maybeAutoGrantHabitual(u)) anyGranted = true;
    }
    if (anyGranted) syncAllSocketsWhitelistState();
}

// Avisa al propio cliente de su rango Habitual (no se difunde la lista).
function emitHabitualState(socket) {
    try { socket.emit('rank:habitual', { habitual: socket.data?.isHabitual === true }); } catch (_) {}
}

function syncSocketWhitelistState(socket) {
    if (!socket || !socket.data) return false;
    const username = typeof socket.data.authenticatedUsername === 'string'
        ? socket.data.authenticatedUsername.trim().toLowerCase()
        : '';
    UserTags.syncSocketTags(db, socket);
    if (!username) {
        socket.data.isMusWhitelisted = false;
        socket.data.isHabitual = false;
        emitHabitualState(socket);
        return false;
    }
    const autoGranted = maybeAutoGrantHabitual(username);
    socket.data.isHabitual = isHabitualUsername(username);
    emitHabitualState(socket);
    if (autoGranted) setImmediate(() => emitPublicRanks());
    if (isSocketAdmin(socket)) {
        socket.data.isMusWhitelisted = true;
        return true;
    }
    const row = db.prepare('SELECT 1 FROM mus_whitelist WHERE LOWER(TRIM(username)) = ?').get(username);
    const isWhitelisted = Boolean(row);
    socket.data.isMusWhitelisted = isWhitelisted;
    return isWhitelisted;
}

// Rango público de cada cuenta registrada (para la insignia junto al nombre).
// Los invitados no figuran: el cliente los pinta en gris.
function getPublicRanks() {
    const ranks = {};
    for (const row of db.prepare('SELECT username FROM users').all()) {
        const u = String(row.username || '').trim().toLowerCase();
        if (u) ranks[u] = 'REGISTERED';
    }
    for (const row of db.prepare('SELECT username FROM habitual_users').all()) {
        const u = String(row.username || '').trim().toLowerCase();
        if (ranks[u]) ranks[u] = 'HABITUAL';
    }
    for (const row of db.prepare('SELECT username FROM mus_whitelist').all()) {
        const u = String(row.username || '').trim().toLowerCase();
        if (ranks[u]) ranks[u] = 'WHITELIST';
    }
    for (const u of ADMIN_USERNAMES) ranks[u] = 'ADMIN';
    return ranks;
}

function emitPublicRanks(target) {
    try { (target || io).emit('ranks:update', getPublicRanks()); } catch (_) {}
}

function syncAllSocketsWhitelistState() {
    const wlRows = db.prepare('SELECT username FROM mus_whitelist').all();
    const wlSet = new Set(wlRows.map(r => String(r.username || '').trim().toLowerCase()).filter(Boolean));
    for (const s of io.sockets.sockets.values()) {
        if (!s.data) continue;
        const u = typeof s.data.authenticatedUsername === 'string' ? s.data.authenticatedUsername.trim().toLowerCase() : '';
        s.data.isMusWhitelisted = Boolean(u && (isSocketAdmin(s) || wlSet.has(u)));
        const wasHabitual = s.data.isHabitual === true;
        s.data.isHabitual = Boolean(u && isHabitualUsername(u));
        if (wasHabitual !== s.data.isHabitual) emitHabitualState(s);
        const previousTags = JSON.stringify(s.data.tags || []);
        const nextTags = u ? UserTags.tagsOf(db, u) : [];
        if (previousTags !== JSON.stringify(nextTags) || s.data.tagsUser !== u) UserTags.syncSocketTags(db, s);
    }
    emitPublicRanks();
}

const AUTH_MANAGERS = new Set(['xarlie']);

async function verifyConfiguredAdminPassword(candidate, hashVariable) {
    const configuredHash = process.env[hashVariable];

    if (typeof configuredHash !== 'string' ||
        configuredHash.length === 0 ||
        !isArgon2idHash(configuredHash)) {
        return false;
    }

    return verifyPassword(candidate, configuredHash);
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: MAX_SOCKET_PAYLOAD_BYTES, pingTimeout: 60000, pingInterval: 25000 });

// Guerra 7: batallas individuales temporales, independientes de Socket.IO.
// La separación entre franjas permanece como parámetro geométrico provisional.
const guerra7CombatSessions = createCombatSessionManager();



// --- CONFIGURACIÓN DE EJS ---
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.static(path.join(__dirname, 'public'), {
    etag: true,
    lastModified: true,
    setHeaders: (res, filePath) => {
        if (/\.(woff2?|ttf|otf|png|jpe?g|webp|svg|ico)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
        } else if (/\.(css|js)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
        }
    }
}));


// API de combate individual de Guerra 7.
app.use(
    '/api/guerra7/battles',
    createCombatRouter({
        sessionManager: guerra7CombatSessions,
        laneSpacingM: 1,
        isSimulationEnabled: () => getGuerra7GameMode(db) === 'simulation',
        getGameMode: () => getGuerra7GameMode(db)
    })
);

// --- RUTA PRINCIPAL ---
app.get('/api/guerra7/scenario', (req, res) => {
    res.sendFile(path.join(__dirname, 'guerra7_scenario.json'));
});

app.get('/api/guerra7/world', (req, res) => {
    res.sendFile(path.join(__dirname, 'guerra7_world.json'));
});

app.get('/api/maps/volcanic', (req, res) => {
    res.sendFile(path.join(__dirname, 'volcanic_provinces.json'));
});

// Mapas de Guerra 7 por identificador (volcanic, iberia, mareas). Solo se sirven
// los archivos registrados en lib/guerra7/mapRegistry.js.
const guerra7MapRegistry = require('./lib/guerra7/mapRegistry');

app.get('/api/guerra7/maps', (req, res) => {
    res.json({
        defaultMapId: guerra7MapRegistry.DEFAULT_MAP_ID,
        maps: guerra7MapRegistry.listMapOptions()
    });
});

app.get('/api/guerra7/maps/:mapId/:kind', (req, res) => {
    const file = guerra7MapRegistry.getMapFilePath(req.params.mapId, req.params.kind);
    if (!file) return res.status(404).json({ error: 'Mapa no encontrado.' });
    res.sendFile(file);
});

app.get('/', (req, res) => {
    res.render('index', { appVersion: getAppVersion() }); // Renderiza views/index.ejs
});

const db = new Database(path.join(__dirname, 'arcade.db'));
ensureGuerra7FeatureSettings(db);
ensureRoomAccessTable(db);
ensurePlayerPointsTable(db);
const emailNotifications = createEmailNotifications(db);

db.prepare('CREATE TABLE IF NOT EXISTS users (username TEXT PRIMARY KEY, password TEXT, email TEXT)').run();
db.prepare('CREATE TABLE IF NOT EXISTS mus_whitelist (username TEXT PRIMARY KEY)').run();
// Rango Habitual (entre Registrado y Whitelist): lo asigna el administrador.
db.prepare('CREATE TABLE IF NOT EXISTS habitual_users (username TEXT PRIMARY KEY, granted_at TEXT)').run();
// Sellos privados (musero, fifero, tierlistero): dan acceso a Mus, FIFA y
// Tier List en lugar de la Whitelist. La primera vez, la Whitelist los recibe.
UserTags.ensureSchema(db);
UserTags.migrateFromWhitelist(db);
HabitualAuto.ensureSchema(db);
db.prepare('CREATE TABLE IF NOT EXISTS user_avatars (username TEXT PRIMARY KEY, config TEXT, updatedAt TEXT)').run();
db.prepare('CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, username TEXT, is_authenticated INTEGER, last_seen DATETIME)').run();
ensureAccountRenameSchema(db);
ensureAccountGameIdentitiesSchema(db);

// Notificaciones globales (lib/arcadeNotifications.js): las recompensas de
// cualquier juego las publican a través de este centro.
const arcadeNotifications = createNotificationCenter({ io, db });
setDefaultNotificationCenter(arcadeNotifications);
try { arcadeNotifications.purgeOld(); } catch (_) {}

// Amigos (lib/friends.js): peticiones, lista y aviso de «amigo conectado».
const FRIEND_ROOM_LABELS = Object.freeze({
    impostor: 'El Impostor', lobo: 'El Lobo', anecdotas: 'Anécdotas', elmas: 'El MÁS...',
    tabu: 'Tabú', pinturilloImp: 'El Falso Artista', mus: 'Mus', cifrasyletras: 'Cifras y Letras',
    give: 'Give', orden: 'Orden', contexto: 'Contexto', wordle: 'Wordle', sudoku: 'Sudoku',
    consejo: 'Consejo de Sabios', fiesta: 'Fiesta', trivial: 'Trivial', fifa: 'FIFA', torres: 'Torres',
    darkstories: 'Dark Stories', beber: 'Beber', tierlist: 'Tier List', feedback: 'Feedback',
    torneos: 'Torneos', guerra7: 'Guerra 7', perfilia: 'PERFILIA', unanimix: 'UNANIMIX', axf: 'A-X-F', subastax: 'SUBASTAX'
});
const friends = createFriends({
    db,
    io,
    center: arcadeNotifications,
    roomLabel: game => FRIEND_ROOM_LABELS[game] || game
});

// Juegos visibles en el hub (lib/gameVisibility.js): los decide un admin.
const { createGameVisibility } = require('./lib/gameVisibility');
const gameVisibility = createGameVisibility({
    db, io,
    isAdmin: s => isSocketAdmin(s),
    // Acceso anticipado a juegos en beta: Whitelist y Admin.
    canSeeBeta: s => isSocketAdmin(s) || s?.data?.isMusWhitelisted === true
});
// Fondo de pantalla general (lib/appBackground.js): lo elige un admin.
const { createAppBackground } = require('./lib/appBackground');
const appBackground = createAppBackground({
    file: path.join(__dirname, 'app_background.json'),
    io,
    isAdmin: s => isSocketAdmin(s)
});


if (!db.pragma('table_info("users")').some(c => c.name === 'bio')) {
    db.exec("ALTER TABLE users ADD COLUMN bio TEXT DEFAULT ''");
}

const REQ_FILE = path.join(__dirname, 'pending_requests.json');

if (!fs.existsSync(REQ_FILE)) {
    fs.writeFileSync(REQ_FILE, JSON.stringify([]), { mode: 0o600 });
}
fs.chmodSync(REQ_FILE, 0o600);

const getRequests = () => {
    const requests = JSON.parse(fs.readFileSync(REQ_FILE, 'utf8'));
    if (!Array.isArray(requests)) {
        throw new Error('El archivo de solicitudes no contiene un array.');
    }
    return requests;
};

const saveRequests = (reqs) => {
    if (!Array.isArray(reqs)) {
        throw new TypeError('Las solicitudes deben ser un array.');
    }

    const tempFile = path.join(
        path.dirname(REQ_FILE),
        `.pending_requests.${process.pid}.${require('crypto').randomUUID()}.tmp`
    );

    let fd;
    try {
        fd = fs.openSync(tempFile, 'wx', 0o600);
        fs.writeFileSync(fd, JSON.stringify(reqs, null, 2));
        fs.fsyncSync(fd);
        fs.closeSync(fd);
        fd = undefined;

        fs.renameSync(tempFile, REQ_FILE);
        fs.chmodSync(REQ_FILE, 0o600);
    } catch (err) {
        if (fd !== undefined) fs.closeSync(fd);
        try { fs.unlinkSync(tempFile); } catch (_) {}
        throw err;
    }
};

const ANNOUNCEMENTS_FILE = path.join(__dirname, 'announcements.json');
if (!fs.existsSync(ANNOUNCEMENTS_FILE)) {
    fs.writeFileSync(ANNOUNCEMENTS_FILE, JSON.stringify([]));
}

const getAnnouncements = () => JSON.parse(fs.readFileSync(ANNOUNCEMENTS_FILE));
const saveAnnouncements = (ann) => fs.writeFileSync(ANNOUNCEMENTS_FILE, JSON.stringify(ann, null, 2));

const getActiveAnnouncement = () => {
    const announcements = getAnnouncements();
    const now = Date.now();
    const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
    const active = announcements.filter(a => a.active && (now - a.createdAt) < twoDaysMs);
    return active.length > 0 ? active[active.length - 1] : null; // Most recent active
};

const gamesModules = {
    impostor: require('./games/impostor'),
    lobo: require('./games/lobo'),
    anecdotas: require('./games/anecdotas'),
    elmas: require('./games/elmas'),
    tabu: require('./games/tabu'),
    pinturilloImp: require('./games/pinturilloImp'),
    mus: require('./games/mus'),
    cifrasyletras: require('./games/cifrasyletras'),
    give: require('./games/give'),
    orden: require('./games/orden'),
    contexto: require('./games/contexto'),
    wordle: require('./games/wordle'),
    sudoku: require('./games/sudoku'),
    consejo: require('./games/consejo'),
    fiesta: require('./games/fiesta'),
    trivial: require('./games/trivial'),
    fifa: require('./games/fifa'),
    torres: require('./games/torres'),
    darkstories: require('./games/darkstories'),
    beber: require('./games/beber'),
    analytics: require('./games/analytics'),
    tierlist: require('./games/tierlist'),
    feedback: require('./games/feedback'),
    torneos: require('./games/torneos'),
    guerra7: require('./games/guerra7'),
    perfilia: require('./games/perfilia'),
    unanimix: require('./games/unanimix'),
    axf: require('./games/axf'),
    subastax: require('./games/subastax')
};

Object.keys(gamesModules).forEach(key => {
    if (gamesModules[key] && typeof gamesModules[key].init === 'function') {
        gamesModules[key].init(io);
    }
});

const collectAllActiveRooms = () => {
    const allRooms = [];
    Object.keys(gamesModules).forEach(gameKey => {
        const module = gamesModules[gameKey];
        if (module && typeof module.getRooms === 'function') {
            const rooms = module.getRooms();
            rooms.forEach(r => {
                allRooms.push({
                    game: gameKey,
                    id: r.id,
                    players: r.players,
                    playerNames: Array.isArray(r.playerNames) ? r.playerNames : [],
                    status: r.state,
                    mode: r.mode,
                    teamMode: r.teamMode,
                    createdAt: r.createdAt || null,
                    ownerName: getCreatedRoomOwnerName(gameKey, r.id)
                });
            });
        }
    });
    return allRooms;
};

const collectLiveConnectedUsers = () => {
    const users = [];
    for (const s of io.sockets.sockets.values()) {
        const d = s.data || {};
        const authUser = typeof d.authenticatedUsername === 'string' && d.authenticatedUsername ? d.authenticatedUsername : null;
        const guestUser = typeof d.liveUsername === 'string' && d.liveUsername ? d.liveUsername : null;
        const username = authUser || guestUser || 'Anónimo';
        const rankCode = getSocketRank(s);
        const rankPolicy = RANK_POLICIES[rankCode] || RANK_POLICIES[RANKS.ANONYMOUS];
        const gameRooms = (d.gameRooms && typeof d.gameRooms === 'object') ? d.gameRooms : {};
        const activeGameEntries = Object.entries(gameRooms);
        const currentEntry = activeGameEntries[activeGameEntries.length - 1] || null;
        const activeGame = currentEntry ? currentEntry[0] : null;
        const activeRoomId = currentEntry ? currentEntry[1] : null;
        users.push({
            socketId: s.id,
            username,
            isAuthenticated: Boolean(authUser),
            rank: rankCode,
            rankLabel: rankPolicy.label,
            screen: d.liveScreen || 'hubScreen',
            room: activeGame || null,
            roomId: activeRoomId || null,
            connectedAt: d.connectedAt || Date.now()
        });
    }
    return users;
};

emailNotifications.setOnlineUsersProvider(collectLiveConnectedUsers);

const emitAdminLiveStatusToAdmins = () => {
    const payload = {
        onlineCount: io.engine.clientsCount,
        users: collectLiveConnectedUsers(),
        rooms: collectAllActiveRooms(),
        updatedAt: Date.now()
    };
    for (const s of io.sockets.sockets.values()) {
        if (isSocketAdmin(s)) {
            s.emit('admin:liveStatusData', payload);
        }
    }
};

const broadcastHubRoomsAndAdminLive = () => {
    const allRooms = collectAllActiveRooms();
    try {
        const activeKeys = new Set(allRooms.map(r => `${r.game}:${r.id}`));
        syncActiveRoomsSnapshot(activeKeys);
    } catch (_) {}
    io.emit('hubRoomsUpdate', allRooms);
    emitAdminLiveStatusToAdmins();
};

const Utils = require('./games/utils');
Utils.registerHubRoomsNotifier(broadcastHubRoomsAndAdminLive);

const broadcastOnlineCount = () => {
    io.emit('onlineUsersCount', io.engine.clientsCount);
    emitAdminLiveStatusToAdmins();
};

io.on('connection', (socket) => {
    if (socket && socket.data) {
        socket.data.connectedAt = Date.now();
        socket.data.liveScreen = 'hubScreen';
    }
    if (socket && socket.data) 
    // BASE_USER_ROOM_GUARD_INSTALLED
    socket.data.enforceRegisteredRoomCreation = true;
    const handshakeUuid = socket.handshake?.auth?.uuid || socket.handshake?.query?.uuid;
    if (handshakeUuid) setSocketClientUuid(socket, String(handshakeUuid));

    broadcastOnlineCount();
    socket.on('requestOnlineCount', () => {
        socket.emit('onlineUsersCount', io.engine.clientsCount);
    });
    socket.on('disconnect', () => {
        setImmediate(broadcastOnlineCount);
        friends.onDisconnect(socket);
    });

    const ROOM_GAMES_WITH_LOBBY = new Set([
        'impostor', 'lobo', 'anecdotas', 'elmas', 'tabu',
        'pinturilloImp', 'cifrasyletras', 'orden', 'torres', 'guerra7', 'perfilia', 'unanimix', 'axf', 'subastax'
    ]);

    socket.use((packet, next) => {
        const [event, payload] = packet;
        if (payload && typeof payload === 'object' && typeof payload.uuid === 'string') {
            setSocketClientUuid(socket, payload.uuid);
        }
        if (event === 'joinRoom' && payload && typeof payload === 'object') {
            const game = typeof payload.room === 'string' ? payload.room : '';
            const targetRoomId = typeof payload.roomId === 'string' ? payload.roomId.trim() : '';
            if (ROOM_GAMES_WITH_LOBBY.has(game) && (!targetRoomId || targetRoomId === 'NEW')) {
                const status = getRoomCreationStatus(socket);
                if (!status.allowed) {
                    socket.emit('joinError', status.reason);
                    return;
                }
            }
        }
        next();
    });

    // Registrar sala creada cuando el servidor confirma joinedSuccess para una nueva sala
    const _origEmit = socket.emit.bind(socket);
    socket.emit = function(event, ...args) {
        if (event === 'joinedSuccess' && args[0] && typeof args[0] === 'object') {
            const { room, roomId, isRejoin, playerId } = args[0];
            bindSocketGamePlayer(socket, { playerId, room, roomId });
            if (room && Object.prototype.hasOwnProperty.call(gamesModules, room)) friends.recordRoom(socket, room);
            if (!isRejoin && room && roomId && ROOM_GAMES_WITH_LOBBY.has(room)) {
                registerCreatedRoom(socket, room, roomId);
            }
        }
        return _origEmit(event, ...args);
    };

    socket.on('getUserAvatars', (callback) => {
        try {
            const rows = db.prepare('SELECT username, config FROM user_avatars').all();
            const map = {};
            rows.forEach(r => {
                try { map[r.username] = JSON.parse(r.config); } catch (_) {}
            });
            if (typeof callback === 'function') callback(map);
            else socket.emit('userAvatarsSync', map);
        } catch (_) {
            if (typeof callback === 'function') callback({});
        }
    });

    socket.use(createIncomingEventGuard());
    arcadeNotifications.attachSocket(socket);
    gameVisibility.attachSocket(socket);
    appBackground.attachSocket(socket);
    friends.attachSocket(socket);
    // Juego abierto (también los diarios sin sala): última sala de los amigos.
    // La cuenta sale del socket verificado, nunca del nombre que envía el cliente.
    socket.on('registerRoomVisit', (data) => {
        const game = data && typeof data === 'object' && typeof data.room === 'string' ? data.room : '';
        if (Object.prototype.hasOwnProperty.call(gamesModules, game)) friends.recordRoom(socket, game);
    });
    socket.on('error', (error) => {
        if (!error || !['invalid_payload', 'payload_too_large', 'event_rate_limited'].includes(error.message)) {
            console.error('[Socket.IO] Error de evento entrante:', error);
        }
    });

    // =========================================================================
    // ================= GESTIÓN AVANZADA DE BASE DE DATOS =====================
    // =========================================================================
    socket.on('db_admin_action', (data) => {
        if (!isSocketAdmin(socket)) {
            return socket.emit('db_admin_result', { error: 'Acceso denegado. No tienes privilegios de Super Administrador.' });
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;

        try {
            if (data.action === 'get_tables') {
                const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
                socket.emit('db_admin_tables', tables.map(t => t.name));
            }
            else if (data.action === 'select_all') {
                const table = data.table.replace(/[^a-zA-Z0-9_]/g, ''); // Filtro Anti-Inyección
                const rows = db.prepare(`SELECT * FROM ${table} LIMIT 250`).all();
                socket.emit('db_admin_result', { table: table, data: rows });
            }
            else if (data.action === 'update_row') {
                const table = data.table.replace(/[^a-zA-Z0-9_]/g, '');
                const col = data.pkColumn.replace(/[^a-zA-Z0-9_]/g, '');
                const fields = data.fields && typeof data.fields === 'object' ? data.fields : {};
                const tableCols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
                const sets = [];
                const vals = [];
                for (const [k, v] of Object.entries(fields)) {
                    const cleanK = String(k || '').replace(/[^a-zA-Z0-9_]/g, '');
                    if (!cleanK || !tableCols.has(cleanK)) continue;
                    sets.push(`${cleanK} = ?`);
                    vals.push(v === '' ? null : v);
                }
                if (!sets.length) {
                    return socket.emit('db_admin_result', { error: 'No se indicaron campos válidos para editar.' });
                }
                vals.push(data.pkValue);
                db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE ${col} = ?`).run(...vals);
                socket.emit('db_admin_result', { message: `Fila actualizada correctamente en '${table}'.`, refresh: true, table: table });
            }
            else if (data.action === 'delete_row') {
                const table = data.table.replace(/[^a-zA-Z0-9_]/g, '');
                const col = data.pkColumn.replace(/[^a-zA-Z0-9_]/g, '');
                db.prepare(`DELETE FROM ${table} WHERE ${col} = ?`).run(data.pkValue);
                socket.emit('db_admin_result', { message: `Fila eliminada correctamente de '${table}'.`, refresh: true, table: table });
            }
            else if (data.action === 'drop_table') {
                const table = data.table.replace(/[^a-zA-Z0-9_]/g, '');
                db.prepare(`DROP TABLE IF EXISTS ${table}`).run();
                socket.emit('db_admin_result', { message: `Tabla '${table}' eliminada por completo.`, refresh: false });
                
                // Refrescar desplegable de tablas
                const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
                socket.emit('db_admin_tables', tables.map(t => t.name));
            }
            else if (data.action === 'get_columns') {
                const table = data.table.replace(/[^a-zA-Z0-9_]/g, '');
                const cols = db.prepare(`PRAGMA table_info(${table})`).all();
                socket.emit('db_admin_columns', { table: table, columns: cols.map(c => c.name) });
            }
            else if (data.action === 'insert_row') {
                const table = data.table.replace(/[^a-zA-Z0-9_]/g, '');
                const keys = Object.keys(data.data).map(k => k.replace(/[^a-zA-Z0-9_]/g, ''));
                const values = Object.values(data.data);
                const placeholders = keys.map(() => '?').join(', ');
                
                const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`;
                db.prepare(sql).run(...values);
                socket.emit('db_admin_result', { message: `Registro insertado con éxito en '${table}'.`, refresh: true, table: table });
            }
            else if (data.action === 'custom_query') {
                const sql = data.sql.trim();
                const isSelect = sql.toUpperCase().startsWith('SELECT') || sql.toUpperCase().startsWith('PRAGMA');
                
                if (isSelect) {
                    const rows = db.prepare(sql).all();
                    socket.emit('db_admin_result', { table: 'CONSULTA LIBRE', data: rows });
                } else {
                    const info = db.prepare(sql).run();
                    socket.emit('db_admin_result', { message: `Comando ejecutado con éxito. Cambios afectados: ${info.changes}` });
                    // Refrescar tablas por si se hizo un CREATE TABLE
                    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
                    socket.emit('db_admin_tables', tables.map(t => t.name));
                }
            }
        } catch (err) {
            console.error("[DB Admin Error]:", err);
            socket.emit('db_admin_result', { error: err.message });
        }
    });



    // =========================================================================
    // ================= SISTEMA DE PUNTOS DE JUGADORES (player_points) ========
    // =========================================================================
    const collectKnownPointPlayers = () => {
        const names = new Set();
        const queries = [
            "SELECT username AS n FROM users",
            "SELECT name AS n FROM mus_players",
            "SELECT name AS n FROM fifa_players",
            "SELECT DISTINCT LOWER(TRIM(player)) AS n FROM player_points"
        ];
        for (const q of queries) {
            try {
                for (const r of db.prepare(q).all()) {
                    const clean = String(r.n || "").trim().toLowerCase();
                    if (clean && clean !== "anónimo" && clean !== "anonimo") names.add(clean);
                }
            } catch (_) {}
        }
        return Array.from(names).sort((a, b) => a.localeCompare(b, "es"));
    };

    socket.on("points:getLeaderboard", (options, callback) => {
        const opts = (options && typeof options === "object" && !Array.isArray(options)) ? options : {};
        try {
            const data = getPointsLeaderboard(db, {
                limit: opts.limit || 100,
                source: opts.source || "all"
            });
            const knownPlayers = collectKnownPointPlayers();
            const res = { success: true, ...data, knownPlayers };
            if (typeof callback === "function") callback(res);
            else socket.emit("points:leaderboardData", res);
        } catch (err) {
            const res = { success: false, error: err.message || "Error al cargar el ranking de xarcoins." };
            if (typeof callback === "function") callback(res);
            else socket.emit("points:leaderboardData", res);
        }
    });

    socket.on("points:getPlayerHistory", (data, callback) => {
        const reply = (res) => {
            if (typeof callback === "function") callback(res);
            else socket.emit("points:playerHistoryData", res);
        };
        const player = typeof data === "string"
            ? data
            : (data && typeof data === "object" && typeof data.player === "string" ? data.player : "");
        const limit = (data && typeof data === "object" && data.limit) ? Number(data.limit) : 20;
        if (!player.trim()) {
            return reply({ success: false, error: "Jugador no especificado." });
        }
        try {
            const normalized = player.trim().toLowerCase();
            const account = db.prepare(`
                SELECT account_id FROM users
                WHERE LOWER(TRIM(username)) = ?
            `).get(normalized);
            const summary = account?.account_id
                ? { ...getAccountPointsSummary(db, account.account_id, limit), player: normalized }
                : getPlayerPointsSummary(db, player, limit);
            reply({ success: true, summary });
        } catch (err) {
            reply({ success: false, error: err.message || "No se pudo obtener el historial de xarcoins." });
        }
    });

    socket.on("points:award", (data, callback) => {
        const reply = (res) => {
            if (typeof callback === "function") callback(res);
            else socket.emit("points:awardResult", res);
        };
        if (!data || typeof data !== "object" || Array.isArray(data)) {
            return reply({ success: false, error: "Solicitud no válida." });
        }
        if (!isAuthorizedAdminSocket(socket, db, data.sessionToken)) {
            return reply({ success: false, error: "Acceso denegado. Solo los Super Administradores pueden asignar o ajustar xarcoins." });
        }
        try {
            const adminActor = socket.data?.authenticatedUsername || "admin";
            const rawReason = String(data.reason || "").trim();
            const reasonWithActor = rawReason ? rawReason : `Asignado por ${adminActor}`;
            const targetNorm = String(data.player || "").trim().toLowerCase();
            const targetAcc = targetNorm
                ? db.prepare("SELECT account_id FROM users WHERE LOWER(TRIM(username)) = ?").get(targetNorm)
                : null;
            const result = awardPlayerPoints(db, {
                player: data.player,
                accountId: data.accountId || targetAcc?.account_id || null,
                points: Number(data.points),
                source: data.source || "manual",
                room: data.room || "",
                reason: reasonWithActor
            });
            io.emit("points:updated", {
                player: result.entry.player,
                totalPoints: result.totalPoints,
                entry: result.entry
            });
            if (result.entry.points > 0) {
                notifyPointsAwarded(arcadeNotifications, {
                    entry: result.entry,
                    accountId: data.accountId || targetAcc?.account_id || null,
                    type: 'bonus',
                    summary: `🎁 +${result.entry.points} &`,
                    description: `Un administrador te ha concedido ${result.entry.points} xarcoins` +
                        (result.entry.reason ? `. Motivo: ${result.entry.reason}.` : '.')
                });
            }
            reply({ success: true, ...result });
        } catch (err) {
            reply({ success: false, error: err.message || "Error al registrar los xarcoins." });
        }
    });

    // Admin: +10 pts a todas las cuentas verificadas conectadas ahora mismo.
    socket.on("points:bonusOnline", (data, callback) => {
        const reply = typeof callback === "function" ? callback : () => {};
        if (!data || typeof data !== "object" || Array.isArray(data)) {
            return reply({ success: false, error: "Solicitud no válida." });
        }
        if (!isAuthorizedAdminSocket(socket, db, data.sessionToken)) {
            return reply({ success: false, error: "Acceso denegado. Solo los Super Administradores pueden dar xarcoins." });
        }
        try {
            reply(grantOnlineBonus(db, io, {
                requestId: data.requestId,
                actor: socket.data?.authenticatedUsername || "admin",
                center: arcadeNotifications
            }));
        } catch (err) {
            console.error("[Bonus conectados] Error:", err);
            reply({ success: false, error: "No se pudieron dar los xarcoins." });
        }
    });

    // =========================================================================
    // ================= MANEJADOR DE REGISTROS (STATS, SALAS, PUNTOS) =========
    // =========================================================================
    socket.on('admin_registry_action', (data) => {
        if (!isAuthorizedAdminSocket(socket, db, data && data.sessionToken)) {
            return socket.emit('admin_registry_result', { error: 'Acceso denegado. No tienes privilegios de Super Administrador.' });
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;

        const REGISTRY_SOURCES = [
            { id: 'mus_matches', label: 'Mus · Partidas', group: 'stats', game: 'mus', table: 'mus_matches', pk: 'id', playersCols: ['p1', 'p2', 'p3', 'p4'], roomCol: 'roomId', dateCol: 'date' },
            { id: 'fifa_matches', label: 'FIFA · Partidos', group: 'stats', game: 'fifa', table: 'fifa_matches', pk: 'id', playersCols: ['p1', 'p2'], roomCol: null, dateCol: 'date' },
            { id: 'beber_records', label: 'Beber · Registros', group: 'stats', game: 'beber', table: 'beber_records', pk: 'id', playersCols: ['user'], roomCol: null, dateCol: 'date' },
            { id: 'tierlist_votes', label: 'TierList · Votos', group: 'stats', game: 'tierlist', table: 'tierlist_votes', pk: 'quote_id', secondaryPk: 'user', playersCols: ['user'], roomCol: null, dateCol: null },
            { id: 'room_access_history', label: 'Accesos a Salas', group: 'rooms', game: 'salas', table: 'room_access_history', pk: 'username', secondaryPk: 'room', playersCols: ['username'], roomCol: 'room', dateCol: 'lastAccess' },
            { id: 'mus_rooms', label: 'Salas de Mus', group: 'rooms', game: 'mus', table: 'mus_rooms', pk: 'name', playersCols: [], roomCol: 'name', dateCol: null },
            { id: 'fifa_rooms', label: 'Salas de FIFA', group: 'rooms', game: 'fifa', table: 'fifa_rooms', pk: 'name', playersCols: [], roomCol: 'name', dateCol: null },
            { id: 'torneos', label: 'Torneos', group: 'rooms', game: 'torneos', table: 'torneos', pk: 'id', playersCols: [], roomCol: 'name', dateCol: null },
            { id: 'player_points', label: 'Xarcoins de Jugadores', group: 'points', game: 'puntos', table: 'player_points', pk: 'id', playersCols: ['player'], roomCol: 'room', dateCol: 'createdAt' }
        ];

        const existingTables = new Set(
            db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(t => t.name)
        );

        const buildRecords = (filters = {}) => {
            const groupFilter = String(filters.group || 'all');
            const sourceFilter = String(filters.source || 'all');
            const gameFilter = String(filters.game || 'all').toLowerCase();
            const playerFilter = String(filters.player || '').trim().toLowerCase();

            const out = [];
            for (const src of REGISTRY_SOURCES) {
                if (!existingTables.has(src.table)) continue;
                if (sourceFilter !== 'all' && src.id !== sourceFilter) continue;
                if (gameFilter !== 'all' && src.game.toLowerCase() !== gameFilter) continue;

                if (groupFilter === 'games' && src.group !== 'stats' && src.group !== 'rooms') continue;
                if (groupFilter === 'stats' && src.group !== 'stats') continue;
                if (groupFilter === 'rooms' && src.group !== 'rooms') continue;
                if (groupFilter === 'points' && src.group !== 'points') continue;

                const rows = db.prepare(`SELECT * FROM ${src.table} LIMIT 300`).all();
                for (const row of rows) {
                    const rowPlayers = src.playersCols
                        .map(c => row[c])
                        .filter(v => v !== undefined && v !== null && String(v).trim() !== '')
                        .map(v => String(v).trim());

                    if (playerFilter) {
                        const haystack = [
                            ...rowPlayers,
                            row.player, row.username, row.user, row.p1, row.p2, row.p3, row.p4, row.addedBy, row.author
                        ].filter(Boolean).join(' ').toLowerCase();
                        if (!haystack.includes(playerFilter)) continue;
                    }

                    const summaryParts = [];
                    if (src.table === 'mus_matches') {
                        summaryParts.push(`${row.p1 || '?'}, ${row.p2 || '?'} vs ${row.p3 || '?'}, ${row.p4 || '?'}`);
                        summaryParts.push(`[${row.s1 ?? 0}-${row.s2 ?? 0}]`);
                        if (row.roomId) summaryParts.push(`Sala: ${row.roomId}`);
                    } else if (src.table === 'fifa_matches') {
                        summaryParts.push(`${row.p1 || '?'} vs ${row.p2 || '?'} [${row.s1 ?? 0}-${row.s2 ?? 0}]`);
                    } else if (src.table === 'beber_records') {
                        summaryParts.push(`${row.user || '?'}: ${row.drink || ''}`);
                    } else if (src.table === 'tierlist_votes') {
                        summaryParts.push(`${row.user || '?'} -> ${row.tier || ''} (quote ${row.quote_id || ''})`);
                    } else if (src.table === 'room_access_history') {
                        summaryParts.push(`${row.username || '?'} · ${row.room || '?'} (${row.count ?? 0} accesos)`);
                    } else if (src.table === 'player_points') {
                        summaryParts.push(`${row.player || '?'}: ${row.points ?? 0} xarcoins${row.reason ? ' · ' + row.reason : ''}`);
                    } else {
                        summaryParts.push(row.name || row.id || JSON.stringify(row));
                    }

                    const dateVal = src.dateCol && row[src.dateCol] ? String(row[src.dateCol]) : '';

                    out.push({
                        sourceId: src.id,
                        sourceLabel: src.label,
                        group: src.group,
                        game: src.game,
                        table: src.table,
                        pkCol: src.pk,
                        pkVal: row[src.pk],
                        secondaryPkCol: src.secondaryPk || '',
                        secondaryPkVal: src.secondaryPk ? row[src.secondaryPk] : '',
                        players: rowPlayers.join(', '),
                        room: src.roomCol && row[src.roomCol] ? String(row[src.roomCol]) : '',
                        summary: summaryParts.join(' · '),
                        date: dateVal,
                        raw: row
                    });
                }
            }
            return out;
        };

        try {
            if (data.action === 'list') {
                const records = buildRecords(data.filters || {});
                const sources = REGISTRY_SOURCES.filter(s => existingTables.has(s.table)).map(s => ({
                    id: s.id,
                    label: s.label,
                    group: s.group,
                    game: s.game
                }));
                socket.emit('admin_registry_result', { success: true, records, sources });
            } else if (data.action === 'update') {
                const table = String(data.table || '').replace(/[^a-zA-Z0-9_]/g, '');
                const pkCol = String(data.pkCol || '').replace(/[^a-zA-Z0-9_]/g, '');
                const secondaryPkCol = String(data.secondaryPkCol || '').replace(/[^a-zA-Z0-9_]/g, '');
                const fields = data.fields && typeof data.fields === 'object' ? data.fields : {};

                if (!table || !existingTables.has(table) || !pkCol) {
                    return socket.emit('admin_registry_result', { error: 'Tabla o clave primaria no válida.' });
                }

                const tableCols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
                const assignments = [];
                const params = [];

                for (const [k, v] of Object.entries(fields)) {
                    const cleanCol = String(k || '').replace(/[^a-zA-Z0-9_]/g, '');
                    if (!cleanCol || !tableCols.has(cleanCol)) continue;
                    assignments.push(`${cleanCol} = ?`);
                    params.push(v === '' ? null : v);
                }

                if (!assignments.length) {
                    return socket.emit('admin_registry_result', { error: 'No hay campos válidos para actualizar.' });
                }

                let whereClause = `${pkCol} = ?`;
                params.push(data.pkVal);
                if (secondaryPkCol && tableCols.has(secondaryPkCol)) {
                    whereClause += ` AND ${secondaryPkCol} = ?`;
                    params.push(data.secondaryPkVal);
                }

                const sql = `UPDATE ${table} SET ${assignments.join(', ')} WHERE ${whereClause}`;
                db.prepare(sql).run(...params);

                const records = buildRecords(data.filters || {});
                socket.emit('admin_registry_result', {
                    success: true,
                    message: `Registro actualizado en '${table}'.`,
                    records
                });
            } else if (data.action === 'delete') {
                const table = String(data.table || '').replace(/[^a-zA-Z0-9_]/g, '');
                const pkCol = String(data.pkCol || '').replace(/[^a-zA-Z0-9_]/g, '');
                const secondaryPkCol = String(data.secondaryPkCol || '').replace(/[^a-zA-Z0-9_]/g, '');

                if (!table || !existingTables.has(table) || !pkCol) {
                    return socket.emit('admin_registry_result', { error: 'Tabla o clave primaria no válida.' });
                }

                const tableCols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
                let whereClause = `${pkCol} = ?`;
                const params = [data.pkVal];
                if (secondaryPkCol && tableCols.has(secondaryPkCol)) {
                    whereClause += ` AND ${secondaryPkCol} = ?`;
                    params.push(data.secondaryPkVal);
                }

                db.prepare(`DELETE FROM ${table} WHERE ${whereClause}`).run(...params);
                const records = buildRecords(data.filters || {});
                socket.emit('admin_registry_result', {
                    success: true,
                    message: `Registro eliminado de '${table}'.`,
                    records
                });
            }
        } catch (err) {
            console.error('[Admin Registry Error]:', err);
            socket.emit('admin_registry_result', { error: err.message });
        }
    });

    socket.setMaxListeners(30); 

    // +5 pts por abrir el Arcade con la sesión verificada (máx. 1 vez por hora).
    function rewardVisit(username) {
        try {
            grantVisitReward(db, username, { io, center: arcadeNotifications });
        } catch (err) {
            console.error('[Visita] Error dando la recompensa:', err.message);
        }
    }

    socket.on('initSession', (token, callback) => {
        if (typeof token !== 'string' || token.length < 8 || token.length > 128) {
            if (typeof callback === 'function') callback({ success: false });
            return;
        }
        const session = db.prepare('SELECT * FROM sessions WHERE token = ? AND is_authenticated = 1').get(token);
        if (session && typeof session.username === 'string' && session.username.trim().length > 0) {
            const cleanUser = session.username.trim().toLowerCase();
            markSocketAuthenticated(socket, cleanUser, true);
            syncSocketWhitelistState(socket);
            db.prepare('UPDATE sessions SET last_seen = CURRENT_TIMESTAMP WHERE token = ?').run(token);
            socket.data.notificationSessionToken = token;
            emailNotifications.recordAccess(
                cleanUser, socket, 'session_restore', true, token
            );
            if (typeof callback === 'function') {
                callback({ success: true, session: { username: cleanUser, is_authenticated: 1 } });
            }
            try { arcadeNotifications.replayPending(socket); } catch (_) {}
            rewardVisit(cleanUser);
            friends.onLogin(socket);
        } else {
            if (typeof callback === 'function') callback({ success: false });
        }
    });

    socket.on('logoutSession', (token) => {
        if (typeof token === 'string' && token.length >= 8 && token.length <= 128) {
            db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
        }
        markSocketAuthenticated(socket, '', false);
    });

    // --- NOVEDADES DEL HUB ---
    const activeAnnouncement = getActiveAnnouncement();
    if (activeAnnouncement) {
        socket.emit('updateHubNews', activeAnnouncement);
    }

    socket.on('adminManageAnnouncements', (data) => {
        if (!isSocketAdmin(socket)) {
            socket.emit('adminAnnouncementResult', { error: 'Acceso denegado.' });
            return;
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;

        const announcements = getAnnouncements();
        if (data.action === 'get') {
            socket.emit('adminAnnouncementList', announcements);
        } else if (data.action === 'add') {
            const newAnn = {
                id: 'ann_' + Date.now(),
                text: data.text,
                room: data.room,
                active: data.active || false,
                createdAt: Date.now()
            };
            announcements.push(newAnn);
            saveAnnouncements(announcements);
            socket.emit('adminAnnouncementResult', { message: 'Anuncio agregado correctamente.' });
            // Emitir el nuevo activo si es activo
            const active = getActiveAnnouncement();
            if (active) {
                io.emit('updateHubNews', active);
            } else {
                io.emit('hideHubNews');
            }
        } else if (data.action === 'toggle') {
            const ann = announcements.find(a => a.id === data.id);
            if (ann) {
                ann.active = !ann.active;
                saveAnnouncements(announcements);
                socket.emit('adminAnnouncementResult', { message: `Anuncio ${ann.active ? 'activado' : 'desactivado'}.` });
                const active = getActiveAnnouncement();
                if (active) {
                    io.emit('updateHubNews', active);
                } else {
                    io.emit('hideHubNews');
                }
            } else {
                socket.emit('adminAnnouncementResult', { error: 'Anuncio no encontrado.' });
            }
        } else if (data.action === 'delete') {
            const index = announcements.findIndex(a => a.id === data.id);
            if (index !== -1) {
                announcements.splice(index, 1);
                saveAnnouncements(announcements);
                socket.emit('adminAnnouncementResult', { message: 'Anuncio eliminado.' });
                const active = getActiveAnnouncement();
                if (active) {
                    io.emit('updateHubNews', active);
                } else {
                    io.emit('hideHubNews');
                }
            } else {
                socket.emit('adminAnnouncementResult', { error: 'Anuncio no encontrado.' });
            }
        }
    });

    socket.on('updateSession', (data) => {
        if (!data || typeof data !== 'object' || typeof data.token !== 'string' ||
            typeof data.username !== 'string' || !socket.data.authenticatedUsername ||
            socket.data.authenticatedUsername !== data.username.trim().toLowerCase()) return;
        db.prepare('INSERT OR REPLACE INTO sessions (token, username, is_authenticated, last_seen) VALUES (?, ?, ?, CURRENT_TIMESTAMP)')
          .run(data.token, socket.data.authenticatedUsername, 1);

        socket.data.notificationSessionToken = data.token;
        emailNotifications.recordAccess(
            socket.data.authenticatedUsername,
            socket,
            'authenticated_login',
            true,
            data.token
        );
    });


    // --- CAMBIO GLOBAL DE NOMBRE DE CUENTA ---
    socket.on('account:getRenameStatus', (_data, callback) => {
        if (typeof callback !== 'function') return;
        const username = socket.data?.authenticatedUsername;
        if (typeof username !== 'string' || !username.trim()) {
            return callback({ success: false, error: 'Debes verificar tu cuenta antes de cambiar el nombre.' });
        }
        try {
            callback(getAccountRenameStatus(db, username));
        } catch (err) {
            callback({ success: false, error: err.message || 'No se pudo consultar el cambio de nombre.' });
        }
    });

    socket.on('account:rename', (data, callback) => {
        const reply = result => {
            if (typeof callback === 'function') callback(result);
        };

        const username = socket.data?.authenticatedUsername;
        if (typeof username !== 'string' || !username.trim()) {
            return reply({ success: false, error: 'Debes verificar tu cuenta antes de cambiar el nombre.' });
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            return reply({ success: false, error: 'Solicitud no válida.' });
        }

        try {
            const account = db.prepare(`
                SELECT account_id
                FROM users
                WHERE LOWER(TRIM(username))=?
            `).get(username.trim().toLowerCase());

            if (account && account.account_id) {
                gamesModules.elmas.assertCanRenameAccountPlayer(
                    account.account_id,
                    data.newName
                );
            }

            const result = renameAccount(db, {
                username,
                newName: data.newName
            });

            // Actualizar también los jugadores de El MÁS que sigan en memoria.
            try {
                gamesModules.elmas.renameAccountPlayer(
                    result.accountId,
                    result.newName,
                    io
                );
            } catch (syncError) {
                console.error('[Account Rename] Error actualizando salas El MÁS:', syncError);
            }

            // Mantener autenticadas todas las sesiones abiertas de esta cuenta.
            for (const clientSocket of io.sockets.sockets.values()) {
                if (clientSocket.data?.authenticatedUsername === result.oldName) {
                    clientSocket.data.authenticatedUsername = result.newName;
                    syncSocketWhitelistState(clientSocket);
                    clientSocket.emit('account:nameChanged', {
                        oldName: result.oldName,
                        newName: result.newName
                    });
                }
            }

            emitPublicRanks();
            io.emit('account:identityListChanged', {
                oldName: result.oldName,
                newName: result.newName
            });

            reply(result);
        } catch (err) {
            reply({
                success: false,
                error: err.message || 'No se pudo cambiar el nombre.'
            });
        }
    });

    socket.on('checkAuthRequirement', (name, callback) => {
        if (typeof callback !== 'function') return;
        const username = typeof name === 'string' ? name.trim().toLowerCase() : '';
        if (!username) return callback({ needsPassword: false });
        if (ADMIN_USERNAMES.has(username)) {
            return callback({ needsPassword: true });
        }
        const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
        if (user && typeof user.password === 'string' && user.password.trim().length > 0) {
            return callback({ needsPassword: true });
        }
        callback({ needsPassword: false });
    });

    socket.on('verifyPassword', async (data, callback) => {
        if (!data || typeof data !== 'object' ||
            typeof data.username !== 'string' ||
            typeof data.password !== 'string') {
            markSocketAuthenticated(socket, '', false);
            if (typeof callback === 'function') callback({ success: false });
            return;
        }

        const lowerName = data.username.trim().toLowerCase();
        const password = data.password;

        if (lowerName.length > 32 ||
            !/^[a-z0-9 ]{1,32}$/i.test(lowerName)) {
            markSocketAuthenticated(socket, '', false);
            if (typeof callback === 'function') callback({ success: false });
            return;
        }

        let isValid = false;

        try {
            if (lowerName === 'musero') {
                isValid = await verifyConfiguredAdminPassword(
                    password, 'MUSERO_PASSWORD_HASH'
                );
            } else if (ADMIN_USERNAMES.has(lowerName)) {
                isValid = await verifyConfiguredAdminPassword(
                    password, 'ADMIN_PASSWORD_HASH'
                );
            }

            const isConfiguredAdmin = lowerName === 'musero' ||
                ADMIN_USERNAMES.has(lowerName);

            if (!isConfiguredAdmin) {
                isValid = await verifyUserPassword(
                    db, lowerName, password
                );
            }
        } catch (err) {
            console.error('[Auth] Error verificando contraseña:', err.message);
            isValid = false;
        }

        markSocketAuthenticated(socket, lowerName, isValid);
        syncSocketWhitelistState(socket);

        emailNotifications.recordLoginAttempt({
            username: lowerName,
            success: isValid,
            socket
        });

        if (typeof callback === 'function') callback({ success: isValid });
        if (isValid) {
            try { arcadeNotifications.replayPending(socket); } catch (_) {}
            rewardVisit(lowerName);
            friends.onLogin(socket);
        }
    });
    socket.on('checkUsernameAvailability', (name, callback) => {
        if (typeof callback !== 'function') return;
        if (typeof name !== 'string' || name.length > 32 || !/^[a-z0-9 ]+$/.test(name)) {
            return callback({ available: false });
        }
        const lowerName = name.trim().toLowerCase();
        if (RESERVED_ACCOUNT_NAMES.has(lowerName)) return callback({ available: false });
        
        const user = db.prepare('SELECT * FROM users WHERE username = ?').get(lowerName);
        if (user) return callback({ available: false });

        const reqs = getRequests();
        const pending = reqs.find(r => r.username === lowerName && r.type === 'register');
        if (pending) return callback({ available: false, pending: true });

        callback({ available: true });
    });

    socket.on('submitAuthRequest', async (data, callback) => {
        const reply = result => {
            if (typeof callback === 'function') callback(result);
        };

        if (!data || typeof data !== 'object' || Array.isArray(data) ||
            !['register', 'forgot'].includes(data.type) ||
            typeof data.username !== 'string' ||
            typeof data.password !== 'string' ||
            data.password.length < 4 || data.password.length > 256 ||
            !/^[a-z0-9 ]{1,32}$/i.test(data.username.trim()) ||
            (data.email !== undefined &&
                (typeof data.email !== 'string' || data.email.length > 254))) {
            reply({ success: false, error: 'Solicitud no válida.' });
            return;
        }

        const username = data.username.trim().toLowerCase();

        if (ADMIN_USERNAMES.has(username) || RESERVED_ACCOUNT_NAMES.has(username)) {
            reply({ success: false, error: 'Esta cuenta no admite solicitudes desde este formulario.' });
            return;
        }

        try {
            if (data.type === 'register' &&
                db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
                reply({ success: false, error: 'El nombre ya está registrado.' });
                return;
            }

            if (data.type === 'forgot' &&
                !db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
                reply({ success: false, error: 'No se puede procesar la solicitud.' });
                return;
            }

            const passwordHash = await hashPassword(data.password);

            const newReq = {
                id: require('crypto').randomUUID(),
                date: new Date().toISOString(),
                type: data.type,
                username,
                password: passwordHash,
                email: typeof data.email === 'string' ? data.email.trim() : ''
            };

            const reqs = getRequests();
            const filteredReqs = reqs.filter(
                r => !(r.username === username && r.type === data.type)
            );

            filteredReqs.push(newReq);
            saveRequests(filteredReqs);

            try {
                emailNotifications.notifyAccountRequest({
                    id: newReq.id,
                    date: newReq.date,
                    type: newReq.type,
                    username: newReq.username,
                    email: newReq.email
                });
            } catch (emailError) {
                console.error('[Auth] Error notificando solicitud:', emailError.message);
            }

            reply({ success: true });
        } catch (err) {
            console.error('[Auth] Error creando solicitud:', err.message);
            reply({ success: false, error: 'No se pudo procesar la solicitud.' });
        }
    });
    const emitAdminAuthSnapshot = (targetSocket) => {
        const requests = getRequests().map(r => ({
            id: String(r.id || ''),
            date: String(r.date || ''),
            type: r.type === 'forgot' ? 'forgot' : 'register',
            username: String(r.username || ''),
            email: typeof r.email === 'string' ? r.email : ''
        }));
        const musWhitelist = db.prepare('SELECT username FROM mus_whitelist ORDER BY username').all().map(r => r.username);
        const registeredUsers = db.prepare('SELECT username, email FROM users ORDER BY username').all();
        let musPlayers = [];
        try {
            const rows = db.prepare('SELECT name FROM mus_players ORDER BY name COLLATE NOCASE').all();
            musPlayers = rows.map(r => {
                const cnt = db.prepare('SELECT COUNT(*) AS c FROM mus_matches WHERE p1 = ? OR p2 = ? OR p3 = ? OR p4 = ?').get(r.name, r.name, r.name, r.name)?.c || 0;
                return { name: r.name, matches: cnt };
            });
        } catch (_) {}
        const rawManagers = Array.isArray(AUTH_MANAGERS)
            ? AUTH_MANAGERS
            : (AUTH_MANAGERS instanceof Set ? Array.from(AUTH_MANAGERS) : Object.keys(AUTH_MANAGERS || {}));
        const superAdmins = rawManagers
            .map(u => String(u || '').trim().toLowerCase())
            .filter(u => u && !registeredUsers.some(r => String(r.username || '').toLowerCase() === u))
            .map(username => ({ username, isSuperAdmin: true }));
        const habitualUsers = db.prepare('SELECT username FROM habitual_users ORDER BY username').all().map(r => r.username);
        const habitualRevoked = HabitualAuto.revokedList(db);
        // Progreso orientativo hacia Habitual de cada cuenta (para decidir).
        const habitualProgressByUser = {};
        for (const row of db.prepare('SELECT username, account_id FROM users').all()) {
            const p = habitualProgress(db, row.account_id);
            habitualProgressByUser[String(row.username || '').toLowerCase()] = { activeDays: p.activeDays, games: p.games, ready: p.ready };
        }
        targetSocket.emit('authRequestsList', { requests, musWhitelist, habitualUsers, habitualProgress: habitualProgressByUser, habitualGoal: HABITUAL_GOAL, habitualRevoked, registeredUsers, musPlayers, superAdmins, userTags: UserTags.allTags(db), tagCatalog: UserTags.catalog() });
    };

    socket.on('getGuerra7FeatureSettings', (callback) => {
        const reply = result => {
            if (typeof callback === 'function') callback(result);
        };

        if (!isSocketAdmin(socket, AUTH_MANAGERS)) {
            reply({ success: false, error: 'No autorizado.' });
            return;
        }

        try {
            reply({
                success: true,
                gameMode: getGuerra7GameMode(db),
                battleSimulationEnabled: getGuerra7BattleSimulationEnabled(db)
            });
        } catch (error) {
            console.error('[Guerra 7] Error consultando configuración:', error.message);
            reply({ success: false, error: 'No se pudo consultar la configuración.' });
        }
    });

    socket.on('setGuerra7BattleVisibility', (data, callback) => {
        const reply = result => {
            if (typeof callback === 'function') callback(result);
        };

        if (!isSocketAdmin(socket, AUTH_MANAGERS)) {
            reply({ success: false, error: 'No autorizado.' });
            return;
        }

        if (
            !data ||
            typeof data !== 'object' ||
            Array.isArray(data) ||
            Object.keys(data).length !== 1 ||
            typeof data.enabled !== 'boolean'
        ) {
            reply({ success: false, error: 'Configuración no válida.' });
            return;
        }

        try {
            const enabled = setGuerra7BattleSimulationEnabled(db, data.enabled);
            const mode = getGuerra7GameMode(db);

            const update = {
                success: true,
                gameMode: mode,
                battleSimulationEnabled: enabled
            };

            io.emit('guerra7FeatureSettingsUpdated', {
                gameMode: mode,
                battleSimulationEnabled: enabled
            });

            reply(update);
        } catch (error) {
            console.error('[Guerra 7] Error guardando configuración:', error.message);
            reply({ success: false, error: 'No se pudo guardar la configuración.' });
        }
    });


    socket.on('setGuerra7GameMode', (data, callback) => {
        const reply = result => {
            if (typeof callback === 'function') callback(result);
        };

        if (!isSocketAdmin(socket, AUTH_MANAGERS)) {
            reply({ success: false, error: 'No autorizado.' });
            return;
        }

        if (
            !data ||
            typeof data !== 'object' ||
            Array.isArray(data) ||
            Object.keys(data).length !== 1 ||
            !['encyclopedia', 'simulation', 'campaign'].includes(data.mode)
        ) {
            reply({ success: false, error: 'Modalidad no válida.' });
            return;
        }

        try {
            const mode = setGuerra7GameMode(db, data.mode);
            const update = {
                success: true,
                gameMode: mode,
                battleSimulationEnabled: mode === 'simulation'
            };

            io.emit('guerra7FeatureSettingsUpdated', {
                gameMode: mode,
                battleSimulationEnabled: mode === 'simulation'
            });

            reply(update);
        } catch (error) {
            console.error('[Guerra 7] Error guardando modalidad:', error.message);
            reply({
                success: false,
                error: 'No se pudo guardar la modalidad de Guerra 7.'
            });
        }
    });

    socket.on('getAuthRequests', (adminName) => {
        if (!isSocketAdmin(socket, AUTH_MANAGERS)) return;
        emitAdminAuthSnapshot(socket);
    });

    socket.on('resolveAuthRequest', async (data, callback) => {
        const reply = result => {
            if (typeof callback === 'function') callback(result);
        };

        if (!data || typeof data !== 'object' ||
            Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) {
            reply({ success: false, error: 'No autorizado.' });
            return;
        }

        const { reqId, action } = data;
        const reqs = getRequests();
        const request = reqs.find(r => r.id === reqId);

        if (!request) {
            reply({ success: false, error: 'La solicitud ya no existe.' });
            emitAdminAuthSnapshot(socket);
            return;
        }

        if (action === 'reject') {
            saveRequests(reqs.filter(r => r.id !== reqId));
            emitAdminAuthSnapshot(socket);
            emitPublicRanks();
            reply({ success: true });
            return;
        }

        if (action !== 'approve') {
            reply({ success: false, error: 'Acción no válida.' });
            return;
        }

        try {
            const username = String(request.username || '').trim().toLowerCase();

            if (!/^[a-z0-9 ]{1,32}$/i.test(username) ||
                ADMIN_USERNAMES.has(username) ||
                typeof request.password !== 'string' ||
                request.password.length === 0) {
                throw new Error('Solicitud o credencial no válida.');
            }

            if (!validStoredHash(request.password)) {
                throw new Error('Credencial Argon2id no válida.');
            }

            const result = await applyPasswordRequest(db, {
                ...request,
                username,
                password: request.password
            });

            if (!result.success) {
                const messages = {
                    account_exists: 'La cuenta ya existe. No se ha modificado.',
                    account_not_found: 'No existe esa cuenta registrada.',
                    invalid_credential: 'La credencial no es válida.',
                    invalid_request: 'La solicitud no es válida.'
                };

                reply({
                    success: false,
                    error: messages[result.error] || 'No se pudo completar la operación.'
                });
                return;
            }

            if (result.operation === 'registered') {
                io.emit('forceKickIfUnregistered', username);
            }

            if (result.operation === 'password_updated') {
                let revokedSockets = 0;

                for (const activeSocket of io.sockets.sockets.values()) {
                    if (
                        activeSocket.data &&
                        String(activeSocket.data.authenticatedUsername || '').toLowerCase() === username
                    ) {
                        markSocketAuthenticated(activeSocket, '', false);
                        delete activeSocket.data.notificationSessionToken;

                        activeSocket.emit('forceLogout', {
                            reason: 'password_updated'
                        });

                        revokedSockets++;
                    }
                }

                console.log(
                    `[Auth] Contraseña restablecida para ${username}; sockets revocados: ${revokedSockets}.`
                );
            }

            saveRequests(reqs.filter(r => r.id !== reqId));
            emitAdminAuthSnapshot(socket);
            emitPublicRanks();
            reply({ success: true });

        } catch (err) {
            console.error('[Auth] Error resolviendo solicitud:', err.message);
            reply({ success: false, error: 'No se pudo completar la operación.' });
        }
    });
    socket.on('deleteRegisteredUser', (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) return;
        if (typeof data.username !== 'string' || !data.username.trim()) return;
        const target = data.username.trim().toLowerCase();
        if (AUTH_MANAGERS.has(target)) return;
        db.prepare('DELETE FROM users WHERE username = ?').run(target);
        db.prepare('DELETE FROM mus_whitelist WHERE username = ?').run(target);
        db.prepare('DELETE FROM habitual_users WHERE username = ?').run(target);
        HabitualAuto.forget(db, target);
        UserTags.removeAllTags(db, target);
        db.prepare('DELETE FROM sessions WHERE username = ?').run(target);
        io.emit('forceKickIfUnregistered', target);
        syncAllSocketsWhitelistState();
        const musWhitelist = db.prepare('SELECT username FROM mus_whitelist ORDER BY username').all().map(r => r.username);
        io.emit('updateMusWhitelist', musWhitelist);
        emitAdminLiveStatusToAdmins();
        emitAdminAuthSnapshot(socket);
    });

    socket.on('adminLinkMusUser', (data, callback) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) {
            if (typeof callback === 'function') callback({ success: false, error: 'No autorizado.' });
            return;
        }
        try {
            const rawManagers = Array.isArray(AUTH_MANAGERS)
                ? AUTH_MANAGERS
                : (AUTH_MANAGERS instanceof Set ? Array.from(AUTH_MANAGERS) : Object.keys(AUTH_MANAGERS || {}));
            const result = linkAppUserWithMusPlayer(db, {
                appUsername: data.appUsername,
                musPlayerName: data.musPlayerName,
                dbFilePath: path.join(__dirname, 'arcade.db'),
                backupDir: path.join(__dirname, 'backups'),
                extraAppUsers: rawManagers,
                linkedBy: socket.data.authenticatedUsername || null
            });
            syncAllSocketsWhitelistState();
            const musWhitelist = db.prepare('SELECT username FROM mus_whitelist ORDER BY username').all().map(r => r.username);
            io.emit('updateMusWhitelist', musWhitelist);
            emitAdminLiveStatusToAdmins();
            io.emit('userAvatarsUpdate', getAllUserAvatars(db));
            try {
                const fullMus = {
                    rooms: db.prepare('SELECT name, isTournament, tournamentState FROM mus_rooms').all().map(r => ({
                        name: r.name,
                        isTournament: Boolean(r.isTournament),
                        tournamentState: r.tournamentState ? JSON.parse(r.tournamentState) : null
                    })),
                    players: db.prepare('SELECT name FROM mus_players ORDER BY name').all().map(p => p.name),
                    matches: db.prepare('SELECT * FROM mus_matches').all(),
                    pendingMatches: db.prepare('SELECT * FROM mus_pending_matches ORDER BY id DESC').all(),
                    situations: db.prepare('SELECT * FROM mus_situations ORDER BY id DESC LIMIT 100').all()
                };
                for (const s of io.sockets.sockets.values()) {
                    if (gamesModules.mus && typeof gamesModules.mus.canViewMusData === 'function' && gamesModules.mus.canViewMusData(s)) s.emit('mus_data', fullMus);
                }
            } catch (_) {}
            emitAdminAuthSnapshot(socket);
            if (typeof callback === 'function') callback({ success: true, result });
        } catch (err) {
            if (typeof callback === 'function') callback({ success: false, error: err.message || 'Error al enlazar usuarios.' });
        }
    });

    // Rango Habitual: solo el administrador lo da o lo quita, y solo a
    // cuentas registradas.
    // Progreso propio hacia Habitual (pasaporte).
    socket.on('rank:progress', (callback) => {
        if (typeof callback !== 'function') return;
        const user = socket.data?.authenticatedUsername;
        if (!user) return callback({ success: false });
        const account = db.prepare('SELECT account_id FROM users WHERE LOWER(TRIM(username)) = ?').get(user);
        if (maybeAutoGrantHabitual(user)) syncAllSocketsWhitelistState();
        callback({ success: true, ...habitualProgress(db, account?.account_id || null), revoked: HabitualAuto.isRevokedManually(db, user) });
    });

    socket.on('setHabitualRank', (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) return;
        if (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 64) return;
        const target = data.name.trim().toLowerCase();
        // Quitarlo a mano impide que el sistema lo vuelva a dar solo.
        if (!HabitualAuto.setManual(db, target, data.habitual === true, socket.data.authenticatedUsername)) return;
        syncAllSocketsWhitelistState();
        emitAdminAuthSnapshot(socket);
        emitAdminLiveStatusToAdmins();
    });

    // Sellos privados: solo el administrador los pone o los quita, y solo a
    // cuentas registradas. Se avisa únicamente a las sesiones de esa cuenta.
    socket.on('admin:setUserTag', (data, callback) => {
        const reply = result => { if (typeof callback === 'function') callback(result); };
        if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) {
            return reply({ success: false, error: 'No autorizado.' });
        }
        const target = typeof data.username === 'string' ? data.username.trim().toLowerCase() : '';
        if (!target || target.length > 64 || !UserTags.isTag(data.tag) || typeof data.enabled !== 'boolean') {
            return reply({ success: false, error: 'Datos no válidos.' });
        }
        if (data.enabled && !db.prepare('SELECT 1 FROM users WHERE LOWER(username) = ?').get(target) && !AUTH_MANAGERS.has(target)) {
            return reply({ success: false, error: 'Esa cuenta no existe.' });
        }
        UserTags.setTag(db, target, data.tag, data.enabled, socket.data.authenticatedUsername);
        for (const s of io.sockets.sockets.values()) {
            if (s.data?.authenticatedUsername === target) UserTags.syncSocketTags(db, s);
        }
        emitAdminAuthSnapshot(socket);
        reply({ success: true, tags: UserTags.tagsOf(db, target) });
    });

    socket.on('addMusWhitelist', (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) return;
        if (typeof data.name !== 'string' || !data.name.trim()) return;
        db.prepare('INSERT OR IGNORE INTO mus_whitelist (username) VALUES (?)').run(data.name.trim().toLowerCase());

        syncAllSocketsWhitelistState();
        const musWhitelist = db.prepare('SELECT username FROM mus_whitelist ORDER BY username').all().map(r => r.username);
        emitAdminAuthSnapshot(socket);
        io.emit('updateMusWhitelist', musWhitelist);
        emitAdminLiveStatusToAdmins();
    });

    socket.on('removeMusWhitelist', (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) return;
        if (typeof data.name !== 'string' || !data.name.trim()) return;
        db.prepare('DELETE FROM mus_whitelist WHERE username = ?').run(data.name.trim().toLowerCase());

        syncAllSocketsWhitelistState();
        const musWhitelist = db.prepare('SELECT username FROM mus_whitelist ORDER BY username').all().map(r => r.username);
        emitAdminAuthSnapshot(socket);
        io.emit('updateMusWhitelist', musWhitelist);
        emitAdminLiveStatusToAdmins();
    });

    socket.emit('userAvatarsUpdate', getAllUserAvatars(db));
    emitPublicRanks(socket);

    socket.on('getPlayerAvatarProfile', (data, callback) => {
        const reply = (res) => { if (typeof callback === 'function') callback(res); };
        if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.username !== 'string') {
            reply({ success: false, error: 'Solicitud no válida.' });
            return;
        }
        const target = data.username.trim().toLowerCase();
        if (!target || target.length > 80) {
            reply({ success: false, error: 'Usuario no válido.' });
            return;
        }
        try {
            const profile = getPlayerRoomProfile(db, {
                username: target,
                room: typeof data.room === 'string' ? data.room : 'hub',
                musRoom: typeof data.musRoom === 'string' ? data.musRoom : '',
                authManagers: AUTH_MANAGERS
            });
            reply({ success: true, profile });
        } catch (err) {
            reply({ success: false, error: 'No se pudieron cargar las estadísticas.' });
        }
    });

    socket.on('profile:updateBio', (data, callback) => {
        const reply = (res) => { if (typeof callback === 'function') callback(res); };
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            return reply({ success: false, error: 'Solicitud no válida.' });
        }
        const target = typeof data.username === 'string' ? data.username.trim().toLowerCase() : '';
        if (!target || target.length > 80) {
            return reply({ success: false, error: 'Usuario no válido.' });
        }

        let verifiedUser = typeof socket?.data?.authenticatedUsername === 'string'
            ? socket.data.authenticatedUsername.trim().toLowerCase()
            : '';
        if (!verifiedUser && typeof data.sessionToken === 'string' && data.sessionToken.length <= 512) {
            try {
                const sess = db.prepare('SELECT username FROM sessions WHERE token = ? AND is_authenticated = 1').get(data.sessionToken);
                if (sess && typeof sess.username === 'string') verifiedUser = sess.username.trim().toLowerCase();
            } catch (_) {}
        }
        const isAdmin = isAuthorizedAdminSocket(socket, db, data.sessionToken);
        if (!isAdmin && (!verifiedUser || verifiedUser !== target)) {
            return reply({ success: false, error: 'Debes iniciar sesión con tu cuenta registrada para editar tu info.' });
        }

        try {
            if (!db.pragma('table_info("users")').some(c => c.name === 'bio')) {
                db.exec("ALTER TABLE users ADD COLUMN bio TEXT DEFAULT ''");
            }
            const existing = db.prepare('SELECT username FROM users WHERE LOWER(TRIM(username)) = ?').get(target);
            if (!existing) {
                return reply({ success: false, error: 'Solo las cuentas registradas pueden tener estado en su Arcade ID.' });
            }
            const cleanBio = String(data.bio ?? '')
                .replace(/[\r\n\t]+/g, ' ')
                .replace(/\s{2,}/g, ' ')
                .trim()
                .slice(0, 120);

            db.prepare('UPDATE users SET bio = ? WHERE LOWER(TRIM(username)) = ?').run(cleanBio, target);
            io.emit('profile:bioUpdated', { username: target, bio: cleanBio });
            reply({ success: true, username: target, bio: cleanBio });
        } catch (err) {
            reply({ success: false, error: 'No se pudo actualizar la info del perfil.' });
        }
    });

    socket.on('requestUserAvatars', () => {
        socket.emit('userAvatarsUpdate', getAllUserAvatars(db));
    });

    socket.on('saveUserAvatar', (data, callback) => {
        const reply = (result) => { if (typeof callback === 'function') callback(result); };
        if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.username !== 'string' || !data.config || typeof data.config !== 'object' || Array.isArray(data.config)) {
            reply({ success: false, error: 'Datos de monigote no válidos.' }); return;
        }
        const target = data.username.trim().toLowerCase();
        if (!target || target.length > 60) { reply({ success: false, error: 'Nombre de jugador no válido.' }); return; }
        let verifiedUser = typeof socket?.data?.authenticatedUsername === 'string' ? socket.data.authenticatedUsername.trim().toLowerCase() : '';
        if (!verifiedUser && typeof data.sessionToken === 'string' && data.sessionToken.length <= 512) {
            try {
                const sess = db.prepare('SELECT username FROM sessions WHERE token = ? AND is_authenticated = 1').get(data.sessionToken);
                if (sess && typeof sess.username === 'string') verifiedUser = sess.username.trim().toLowerCase();
            } catch (_) {}
        }
        const isAdmin = isAuthorizedAdminSocket(socket, db, data.sessionToken);
        if (!isAdmin && (!verifiedUser || verifiedUser !== target)) {
            reply({ success: false, error: 'Solo puedes modificar tu propio monigote con cuenta verificada o siendo administrador.' }); return;
        }
        const cleanConfig = sanitizeAvatarConfig(data.config);
        const isPrivileged = isAdmin || socket?.data?.isMusWhitelisted === true;
        if (cleanConfig.backgroundPattern === 'palabras' && !isPrivileged) {
            reply({ success: false, error: 'El patrón de palabras personalizadas es exclusivo para usuarios Whitelist o Administradores.' }); return;
        }
        if (cleanConfig.cardStyle === 'diamante' && !isPrivileged) {
            reply({ success: false, error: 'La carta Diamante VIP es exclusiva para usuarios Whitelist.' }); return;
        }
        if (!isAdmin) {
            const targetAccount = db.prepare(
                'SELECT account_id FROM users WHERE LOWER(TRIM(username)) = ?'
            ).get(target);

            const missingUnlocks = getMissingAvatarUnlocks(
                db, target, cleanConfig, targetAccount?.account_id || null
            );
            if (missingUnlocks.length > 0) {
                const first = missingUnlocks[0];
                reply({
                    success: false,
                    error: `Tienes ${missingUnlocks.length} artículo(s) sin desbloquear (ej: ${first.label} · ${first.cost} xarcoins). Desbloquéalos con xarcoins antes de guardar.`,
                    missingUnlocks
                });
                return;
            }
        }
        db.prepare('INSERT OR REPLACE INTO user_avatars (username, config, updatedAt) VALUES (?, ?, ?)')
          .run(target, JSON.stringify(cleanConfig), new Date().toISOString());
        const allAvatars = getAllUserAvatars(db);
        io.emit('userAvatarUpdated', { username: target, config: cleanConfig });
        io.emit('userAvatarsUpdate', allAvatars);
        reply({ success: true, username: target, config: cleanConfig });
    });

    socket.on('avatar:getState', (data, callback) => {
        const reply = (res) => { if (typeof callback === 'function') callback(res); };
        const username = typeof data === 'string' ? data.trim().toLowerCase() : String(data?.username || '').trim().toLowerCase();
        if (!username) {
            return reply({ success: false, error: 'Usuario no especificado.' });
        }
        try {
            const account = db.prepare(`
                SELECT account_id FROM users
                WHERE LOWER(TRIM(username)) = ?
            `).get(username);

            const summary = account?.account_id
                ? getAccountPointsSummary(db, account.account_id, 5)
                : getPlayerPointsSummary(db, username, 5);

            const unlockedItems = getUserAvatarUnlocks(
                db, username, account?.account_id || null
            );
            reply({
                success: true,
                username,
                totalPoints: summary.totalPoints,
                unlockedItems,
                prices: AVATAR_ITEM_PRICES
            });
        } catch (err) {
            reply({ success: false, error: err.message || 'No se pudo cargar el estado del monigote.' });
        }
    });

    socket.on('avatar:unlockItem', (data, callback) => {
        const reply = (res) => { if (typeof callback === 'function') callback(res); };
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            return reply({ success: false, error: 'Solicitud no válida.' });
        }
        const target = String(data.username || '').trim().toLowerCase();
        let verifiedUser = typeof socket?.data?.authenticatedUsername === 'string' ? socket.data.authenticatedUsername.trim().toLowerCase() : '';
        if (!verifiedUser && typeof data.sessionToken === 'string' && data.sessionToken.length <= 512) {
            try {
                const sess = db.prepare('SELECT username FROM sessions WHERE token = ? AND is_authenticated = 1').get(data.sessionToken);
                if (sess && typeof sess.username === 'string') verifiedUser = sess.username.trim().toLowerCase();
            } catch (_) {}
        }
        const isAdmin = isAuthorizedAdminSocket(socket, db, data.sessionToken);
        if (!target || (!isAdmin && (!verifiedUser || verifiedUser !== target))) {
            return reply({ success: false, error: 'Debes iniciar sesión con tu cuenta registrada para canjear xarcoins.' });
        }
        try {
            const account = db.prepare(`
                SELECT account_id FROM users
                WHERE LOWER(TRIM(username)) = ?
            `).get(target);

            const res = unlockUserAvatarItem(
                db, target, data.field, data.value,
                account?.account_id || null
            );
            if (!res.alreadyUnlocked && res.entry) {
                io.emit('points:updated', {
                    player: target,
                    totalPoints: res.totalPoints,
                    entry: res.entry
                });
            }
            reply({ success: true, ...res });
        } catch (err) {
            reply({ success: false, error: err.message || 'No se pudo desbloquear el artículo.' });
        }
    });

    socket.on('requestMusWhitelist', () => {
        const musWhitelist = db.prepare('SELECT username FROM mus_whitelist ORDER BY username').all().map(r => r.username);
        socket.emit('updateMusWhitelist', musWhitelist);
    });

    Object.keys(gamesModules).forEach(key => {
        const module = gamesModules[key];
        if (module && typeof module.handleSocket === 'function') {
            module.handleSocket(io, socket, emailNotifications);
        } else if (typeof module === 'function') {
            module(io, socket);
        }
    });

    socket.on('client:presence', (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !socket.data) return;
        if (
            !socket.data.authenticatedUsername &&
            typeof data.username === 'string' &&
            data.username.trim()
        ) {
            socket.data.liveUsername = data.username.trim().slice(0, 32);
        }
        if (typeof data.screen === 'string' && data.screen.trim()) {
            socket.data.liveScreen = data.screen.trim().slice(0, 48);
        }
        // La sala y la subsala solo se obtienen de Utils.setSocketGameRoom().
        emitAdminLiveStatusToAdmins();
    });

    socket.on('admin:getLiveStatus', (data, callback) => {
        const cb = typeof data === 'function' ? data : callback;
        const payloadObj = (data && typeof data === 'object' && !Array.isArray(data)) ? data : {};
        if (!isAuthorizedAdminSocket(socket, db, payloadObj.sessionToken)) {
            if (typeof cb === 'function') cb({ success: false, error: 'Acceso denegado.' });
            return;
        }
        const payload = {
            success: true,
            onlineCount: io.engine.clientsCount,
            users: collectLiveConnectedUsers(),
            rooms: collectAllActiveRooms(),
            updatedAt: Date.now()
        };
        if (typeof cb === 'function') cb(payload);
        socket.emit('admin:liveStatusData', payload);
    });

    socket.on('admin:closeRoom', (data, callback) => {
        const reply = (res) => {
            if (typeof callback === 'function') callback(res);
            else socket.emit('admin:closeRoomResult', res);
        };
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            return reply({ success: false, error: 'Solicitud inválida.' });
        }
        if (!isAuthorizedAdminSocket(socket, db, data.sessionToken)) {
            return reply({ success: false, error: 'Acceso denegado. Solo Super Administradores.' });
        }
        const game = typeof data.game === 'string' ? data.game.trim() : '';
        const roomId = typeof data.roomId === 'string' ? data.roomId.trim() : '';
        const mod = gamesModules[game];
        if (!mod || typeof mod.forceCloseRoom !== 'function' || !roomId) {
            return reply({ success: false, error: 'Juego o sala no compatible con cierre remoto.' });
        }
        const closed = mod.forceCloseRoom(io, roomId, `La sala ${roomId} ha sido cerrada por un administrador.`);
        if (!closed) {
            return reply({ success: false, error: 'La sala ya no existe o estaba vacía.' });
        }
        // Limpiar todas las referencias de los sockets de esta sala.
        const bindingKey = `${game}\u0000${roomId}`;

        for (const activeSocket of io.sockets.sockets.values()) {
            const d = activeSocket.data || {};

            const wasInTargetRoom =
                d.gameRooms?.[game] === roomId ||
                (d.liveRoom === game && d.liveRoomId === roomId);

            const boundPlayerId = d.gamePlayerBindings?.[bindingKey];

            if (boundPlayerId) {
                clearSocketGamePlayerBinding(activeSocket, {
                    playerId: boundPlayerId,
                    room: game,
                    roomId
                });
            }

            if (d.gameRooms?.[game] === roomId) {
                Utils.setSocketGameRoom(activeSocket, game, null);
            }

            if (d.liveRoom === game && d.liveRoomId === roomId) {
                d.liveRoom = null;
                d.liveRoomId = null;
            }

            if (d.roomId === roomId) {
                delete d.roomId;
            }

            if (wasInTargetRoom) {
                d.liveScreen = 'hubScreen';
            }
        }

        try {
            unregisterCreatedRoom(game, roomId);
        } catch (_) {}

        broadcastHubRoomsAndAdminLive();
        reply({ success: true, game, roomId });
    });

    socket.on('requestHubRooms', () => {
        socket.emit('hubRoomsUpdate', collectAllActiveRooms());
    });

    socket.on('joinRoom', (data) => {
        if (
            !data || typeof data !== 'object' || Array.isArray(data) ||
            typeof data.name !== 'string' || !data.name.trim() ||
            typeof data.room !== 'string' || !data.room.trim()
        ) return;

        if (!socket.data?.authenticatedUsername) {
            socket.data.liveUsername = data.name.trim().slice(0, 32);
        }

        // Un juego desactivado por los admins no admite entradas nuevas (los
        // admins sí pueden entrar para probarlo).
        if (!gameVisibility.canEnter(data.room, socket)) {
            return socket.emit('joinError', gameVisibility.isEnabled(data.room)
                ? '🧪 Este juego está en beta: de momento solo pueden entrar los usuarios Whitelist.'
                : 'Este juego no está disponible ahora mismo.');
        }

        const module = gamesModules[data.room];
        if (module && typeof module.handleJoin === 'function') {
            module.handleJoin(socket, data.name, data.roomId, data);
        } else if (module && typeof module === 'function') {
             if (data.room === 'lobo') require('./games/lobo').handleJoin(socket, data.name);
             else if (data.room === 'anecdotas') require('./games/anecdotas').handleJoin(socket, data.name);
             else if (data.room === 'elmas') require('./games/elmas').handleJoin(socket, data.name);
             else if (data.room === 'pinturilloImp') require('./games/pinturilloImp').handleJoin(socket, data.name);
        }
    });

    socket.on('rejoin', (data) => {
        // Sin esta comprobación, emit('rejoin', null) lanzaba una excepción
        // no capturada en el listener y podía derribar el proceso.
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;
        if (!data.savedId || !data.savedRoom) return;
        const module = gamesModules[data.savedRoom];
        if (module && typeof module.handleRejoin === 'function') {
            module.handleRejoin(socket, data.savedId, data.savedRoomId, data);
        } else {
             if (data.savedRoom === 'lobo') require('./games/lobo').handleRejoin(socket, data.savedId);
             else if (data.savedRoom === 'anecdotas') require('./games/anecdotas').handleRejoin(socket, data.savedId);
             else if (data.savedRoom === 'elmas') require('./games/elmas').handleRejoin(socket, data.savedId);
             else if (data.savedRoom === 'pinturilloImp') require('./games/pinturilloImp').handleRejoin(socket, data.savedId);
        }
    });

    socket.on('leaveGame', (data = {}) => {
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;

        const { playerId, room, roomId } = data;
        if (!isSocketBoundToGamePlayer(socket, { playerId, room, roomId })) {
            socket.emit('leaveGameResult', {
                success: false,
                error: 'No tienes permiso para abandonar la sesión de otro jugador.'
            });
            return;
        }

        const module = gamesModules[room];
        let handled = false;

        if (module && typeof module.handleLeave === 'function') {
            module.handleLeave(playerId, roomId, io);
            handled = true;
        }

        if (handled) {
            clearSocketGamePlayerBinding(socket, { playerId, room, roomId });

            const socketRoomPrefixes = {
                impostor: 'impostor_',
                lobo: 'lobo_',
                anecdotas: 'anecdotas_',
                elmas: 'elmas_',
                guerra7: 'guerra7_',
                perfilia: 'perfilia_',
                unanimix: 'unanimix_',
                axf: 'axf_',
                subastax: 'subastax_',
                tabu: 'tabu_',
                pinturilloImp: 'pintu_',
                cifrasyletras: 'cyl_',
                orden: 'orden_',
                torres: 'torres_',
                trivial: 'trivial_',
                fiesta: 'fiesta_'
            };

            const prefix = socketRoomPrefixes[room];
            const socketRoom = prefix ? prefix + roomId : roomId;
            if (socket.rooms?.has(socketRoom)) socket.leave(socketRoom);
            Utils.setSocketGameRoom(socket, room, null);

            if (socket.data) {
                socket.data.liveScreen = 'hubScreen';
            }

            broadcastHubRoomsAndAdminLive();
        }
    });
});

// Habitual automático: revisa a los conectados cada 10 minutos.
const habitualSweepTimer = setInterval(() => {
    try { sweepAutoHabitual(); } catch (error) { console.error('[rangos] revisión de Habitual:', error.message); }
}, 10 * 60 * 1000);
if (typeof habitualSweepTimer.unref === 'function') habitualSweepTimer.unref();

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`✅ SERVIDOR LISTO EN PUERTO ${PORT}`);
});
