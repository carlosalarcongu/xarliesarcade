'use strict';

const fs = require('fs');
const path = require('path');

function readFile(rel) {
    const full = path.join(__dirname, rel);
    return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
}

function writeFile(rel, content) {
    const full = path.join(__dirname, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    console.log('✅ Actualizado:', rel);
}

// ============================================================================
// 1. lib/socketAuthorization.js — Fuente única de verdad de rangos y límites
// ============================================================================
writeFile('lib/socketAuthorization.js', `'use strict';

const ADMIN_USERNAMES = new Set([
    'administrador m', 'administrador g', 'administrador de mus',
    'xarlie', 'musero', 'japa'
]);

const RANKS = Object.freeze({
    ANONYMOUS: 'ANONYMOUS',
    REGISTERED: 'REGISTERED',
    WHITELIST: 'WHITELIST',
    ADMIN: 'ADMIN'
});

const RANK_LEVELS = Object.freeze({
    ANONYMOUS: 0,
    REGISTERED: 1,
    WHITELIST: 2,
    ADMIN: 3
});

// Límite estricto de salas activas simultáneas para usuarios base (sin cuenta verificada)
const BASE_USER_MAX_ACTIVE_ROOMS = 1;

const RANK_POLICIES = Object.freeze({
    [RANKS.ANONYMOUS]: Object.freeze({
        label: 'Usuario Base (Invitado)',
        maxActiveRooms: BASE_USER_MAX_ACTIVE_ROOMS,
        canCustomizeAvatar: false,
        canCreateTournaments: false,
        canWriteFifa: false,
        canAccessMus: false,
        canAccessTierlist: false,
        canAccessAdmin: false
    }),
    [RANKS.REGISTERED]: Object.freeze({
        label: 'Usuario Registrado',
        maxActiveRooms: Infinity,
        canCustomizeAvatar: true,
        canCreateTournaments: true,
        canWriteFifa: true,
        canAccessMus: false,
        canAccessTierlist: false,
        canAccessAdmin: false
    }),
    [RANKS.WHITELIST]: Object.freeze({
        label: 'Usuario Whitelist',
        maxActiveRooms: Infinity,
        canCustomizeAvatar: true,
        canCreateTournaments: true,
        canWriteFifa: true,
        canAccessMus: true,
        canAccessTierlist: true,
        canAccessAdmin: false
    }),
    [RANKS.ADMIN]: Object.freeze({
        label: 'Super Administrador',
        maxActiveRooms: Infinity,
        canCustomizeAvatar: true,
        canCreateTournaments: true,
        canWriteFifa: true,
        canAccessMus: true,
        canAccessTierlist: true,
        canAccessAdmin: true
    })
});

// Registro centralizado de salas activas creadas: key = "<game>:<roomId>"
const activeCreatedRooms = new Map();

function getSocketOwnerKey(socket) {
    if (!socket) return null;
    const uuid = typeof socket.data?.clientUuid === 'string' ? socket.data.clientUuid.trim() : '';
    if (uuid) return 'uuid:' + uuid;
    const ip = typeof socket.handshake?.address === 'string' ? socket.handshake.address.trim() : '';
    if (ip) return 'ip:' + ip;
    if (typeof socket.id === 'string' && socket.id.trim()) return 'sock:' + socket.id.trim();
    return null;
}

function setSocketClientUuid(socket, uuid) {
    if (!socket || !socket.data) return;
    if (typeof uuid === 'string' && uuid.trim().length > 0 && uuid.trim().length <= 128) {
        socket.data.clientUuid = uuid.trim();
    }
}

function registerCreatedRoom(socket, game, roomId) {
    if (!game || !roomId) return;
    const key = String(game) + ':' + String(roomId);
    const ownerKey = getSocketOwnerKey(socket);
    activeCreatedRooms.set(key, {
        key,
        game: String(game),
        roomId: String(roomId),
        ownerKey,
        socketId: socket?.id || null,
        isRegisteredOwner: isSocketRegistered(socket),
        createdAt: Date.now()
    });
}

function unregisterCreatedRoom(game, roomId) {
    if (!game || !roomId) return;
    activeCreatedRooms.delete(String(game) + ':' + String(roomId));
}

function syncActiveRoomsSnapshot(activeKeysSet) {
    if (!(activeKeysSet instanceof Set)) return;
    for (const key of activeCreatedRooms.keys()) {
        if (!activeKeysSet.has(key)) {
            activeCreatedRooms.delete(key);
        }
    }
}

function clearCreatedRoomsForTests() {
    activeCreatedRooms.clear();
}

function getActiveRoomsCountForSocket(socket, options = {}) {
    const ownerKey = getSocketOwnerKey(socket);
    if (!ownerKey) return 0;

    let count = 0;
    for (const [key, entry] of activeCreatedRooms.entries()) {
        if (typeof options.isRoomActive === 'function' && !options.isRoomActive(entry.game, entry.roomId)) {
            activeCreatedRooms.delete(key);
            continue;
        }
        if (entry.ownerKey === ownerKey || (socket?.id && entry.socketId === socket.id)) {
            count++;
        }
    }
    return count;
}

function markSocketAuthenticated(socket, username, authenticated) {
    if (!socket || !socket.data) return false;
    if (!authenticated || typeof username !== 'string' || !username.trim()) {
        delete socket.data.authenticatedUsername;
        socket.data.isMusWhitelisted = false;
        return false;
    }
    socket.data.authenticatedUsername = username.trim().toLowerCase();
    return true;
}

function isSocketAdmin(socket, allowedUsers = ADMIN_USERNAMES) {
    const username = socket?.data?.authenticatedUsername;
    return typeof username === 'string' && allowedUsers.has(username);
}

function isSocketRegistered(socket) {
    const username = socket?.data?.authenticatedUsername;
    return typeof username === 'string' && username.trim().length > 0;
}

function getSocketRank(socket, options = {}) {
    if (isSocketAdmin(socket, options.adminUsers || ADMIN_USERNAMES)) {
        return RANKS.ADMIN;
    }
    if (!isSocketRegistered(socket)) {
        return RANKS.ANONYMOUS;
    }
    const username = socket.data.authenticatedUsername;
    const wl = options.whitelistSet;
    if (socket?.data?.isMusWhitelisted === true || (wl && typeof wl.has === 'function' && wl.has(username))) {
        return RANKS.WHITELIST;
    }
    return RANKS.REGISTERED;
}

function hasMinimumRank(socket, minRank, options = {}) {
    const current = RANK_LEVELS[getSocketRank(socket, options)] ?? 0;
    const required = RANK_LEVELS[minRank] ?? 0;
    return current >= required;
}

function getRoomCreationStatus(socket, options = {}) {
    if (!socket) {
        return { allowed: false, rank: RANKS.ANONYMOUS, activeRooms: 0, maxRooms: 0, reason: 'Socket no válido.' };
    }
    const rank = getSocketRank(socket, options);
    const policy = RANK_POLICIES[rank] || RANK_POLICIES[RANKS.ANONYMOUS];

    // Usuarios registrados, whitelist y admin tienen creación ilimitada
    if (isSocketRegistered(socket)) {
        return { allowed: true, rank, activeRooms: getActiveRoomsCountForSocket(socket, options), maxRooms: Infinity };
    }

    // En tests unitarios aislados que no activan enforceRegisteredRoomCreation se mantiene compatibilidad
    if (!socket.data?.enforceRegisteredRoomCreation) {
        return { allowed: true, rank, activeRooms: 0, maxRooms: BASE_USER_MAX_ACTIVE_ROOMS };
    }

    const activeRooms = getActiveRoomsCountForSocket(socket, options);
    const maxRooms = Number.isFinite(options.maxBaseRooms) ? options.maxBaseRooms : BASE_USER_MAX_ACTIVE_ROOMS;

    if (activeRooms >= maxRooms) {
        return {
            allowed: false,
            rank,
            activeRooms,
            maxRooms,
            reason: \`🔒 Límite de usuario base alcanzado (\${activeRooms}/\${maxRooms} sala activa). Cierra tu sala actual o registra tu cuenta para crear salas sin límite.\`
        };
    }

    return { allowed: true, rank, activeRooms, maxRooms };
}

function canSocketCreateRoom(socket, options = {}) {
    return getRoomCreationStatus(socket, options).allowed;
}

module.exports = {
    ADMIN_USERNAMES,
    RANKS,
    RANK_LEVELS,
    RANK_POLICIES,
    BASE_USER_MAX_ACTIVE_ROOMS,
    markSocketAuthenticated,
    isSocketAdmin,
    isSocketRegistered,
    getSocketRank,
    hasMinimumRank,
    setSocketClientUuid,
    getSocketOwnerKey,
    registerCreatedRoom,
    unregisterCreatedRoom,
    syncActiveRoomsSnapshot,
    clearCreatedRoomsForTests,
    getActiveRoomsCountForSocket,
    getRoomCreationStatus,
    canSocketCreateRoom
};
`);

// ============================================================================
// 2. server.js — Enlazar UUID, límite de salas base, sincronización de salas y avatares
// ============================================================================
let serverJs = readFile('server.js');
if (serverJs) {
    // Asegurar imports de socketAuthorization en server.js
    serverJs = serverJs.replace(
        /const \{[\s\S]*?\} = require\('\.\/lib\/socketAuthorization'\);/,
        `const {
    ADMIN_USERNAMES,
    RANKS,
    markSocketAuthenticated,
    isSocketAdmin,
    isSocketRegistered,
    getSocketRank,
    hasMinimumRank,
    setSocketClientUuid,
    registerCreatedRoom,
    unregisterCreatedRoom,
    syncActiveRoomsSnapshot,
    getRoomCreationStatus,
    canSocketCreateRoom
} = require('./lib/socketAuthorization');`
    );

    // Crear tabla user_avatars si no existe
    if (!serverJs.includes('CREATE TABLE IF NOT EXISTS user_avatars')) {
        serverJs = serverJs.replace(
            /CREATE TABLE IF NOT EXISTS sessions[\s\S]*?\);/,
            (match) => `${match}
    db.exec(\`
        CREATE TABLE IF NOT EXISTS user_avatars (
            username TEXT PRIMARY KEY,
            config TEXT NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    \`);`
        );
    }

    // Inyectar middleware de validación de límite de salas base y eventos de avatares tras enforceRegisteredRoomCreation
    if (!serverJs.includes('BASE_USER_ROOM_GUARD_INSTALLED')) {
        const guardBlock = `
    // BASE_USER_ROOM_GUARD_INSTALLED
    socket.data.enforceRegisteredRoomCreation = true;
    const handshakeUuid = socket.handshake?.auth?.uuid || socket.handshake?.query?.uuid;
    if (handshakeUuid) setSocketClientUuid(socket, String(handshakeUuid));

    const ROOM_GAMES_WITH_LOBBY = new Set([
        'impostor', 'lobo', 'anecdotas', 'elmas', 'tabu',
        'pinturilloImp', 'cifrasyletras', 'orden', 'torres'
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
            const { room, roomId, isRejoin } = args[0];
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

    socket.on('saveUserAvatar', (data, callback) => {
        if (!isSocketRegistered(socket)) {
            if (typeof callback === 'function') callback({ success: false, error: 'Solo usuarios registrados pueden personalizar su monigote.' });
            return;
        }
        const username = socket.data.authenticatedUsername;
        if (!data || typeof data !== 'object' || !data.config || typeof data.config !== 'object') {
            if (typeof callback === 'function') callback({ success: false, error: 'Configuración de monigote inválida.' });
            return;
        }
        const serialized = JSON.stringify(data.config);
        if (serialized.length > 2048) {
            if (typeof callback === 'function') callback({ success: false, error: 'Configuración demasiado grande.' });
            return;
        }
        db.prepare('INSERT OR REPLACE INTO user_avatars (username, config, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)')
          .run(username, serialized);
        io.emit('userAvatarUpdated', { username, config: data.config });
        if (typeof callback === 'function') callback({ success: true });
    });
`;
        if (serverJs.includes('socket.data.enforceRegisteredRoomCreation = true;')) {
            serverJs = serverJs.replace('socket.data.enforceRegisteredRoomCreation = true;', guardBlock);
        } else {
            serverJs = serverJs.replace(/io\.on\('connection',\s*\(socket\)\s*=>\s*\{/, (m) => `${m}\n${guardBlock}`);
        }
    }

    // Sincronizar salas activas eliminadas cada vez que se refresca la lista del hub
    if (serverJs.includes('function broadcastHubRooms') || serverJs.includes('getHubRooms')) {
        serverJs = serverJs.replace(
            /(const allRooms\s*=\s*\[[\s\S]*?\];)/,
            `$1\n        syncActiveRoomsSnapshot(new Set(allRooms.map(r => r.game + ':' + r.id)));`
        );
    }

    writeFile('server.js', serverJs);
}

// ============================================================================
// 3. games/isoItilChallenge.js — Registrar/liberar salas ISO & ITIL en el límite base
// ============================================================================
let isoJs = readFile('games/isoItilChallenge.js');
if (isoJs) {
    if (!isoJs.includes('registerCreatedRoom')) {
        isoJs = isoJs.replace(
            /const \{[\s\S]*?\} = require\('\.\.\/lib\/socketAuthorization'\);/,
            `const { canSocketCreateRoom, getRoomCreationStatus, registerCreatedRoom, unregisterCreatedRoom } = require('../lib/socketAuthorization');`
        );
        isoJs = isoJs.replace(
            /if \(!canSocketCreateRoom\(socket\)\) \{[\s\S]*?return;\s*\}/,
            `const creationStatus = getRoomCreationStatus(socket);
            if (!creationStatus.allowed) {
                if (typeof ack === 'function') ack({ ok: false, error: creationStatus.reason });
                return;
            }`
        );
        isoJs = isoJs.replace(
            /(rooms\.set\(code,\s*room\);)/,
            `$1\n            registerCreatedRoom(socket, 'isoitil', code);`
        );
        isoJs = isoJs.replace(
            /(rooms\.delete\(([a-zA-Z0-9_.]+)\);)/g,
            `$1\n            unregisterCreatedRoom('isoitil', $2);`
        );
        writeFile('games/isoItilChallenge.js', isoJs);
    }
}

// ============================================================================
// 4. public/js/avatar.js — Catálogo completo de personalizaciones de Monigotes
// ============================================================================
const existingAvatarJs = readFile('public/js/avatar.js');
if (existingAvatarJs) {
    console.log('ℹ️  Detectado public/js/avatar.js previo (' + existingAvatarJs.length + ' bytes). Integrando catálogo completo...');
}

writeFile('public/js/avatar.js', `// public/js/avatar.js
// Sistema completo de Monigotes (Avatares SVG personalizables) — Exclusivo para usuarios verificados (REGISTERED+)

(function() {
    'use strict';

    const STORAGE_KEY = 'arcade_user_avatars_v2';
    const listeners = new Set();

    const CATALOG = Object.freeze({
        color: [
            { id: '#ffffff', label: 'Blanco Clásico' },
            { id: '#2ed573', label: 'Verde Neón' },
            { id: '#1e90ff', label: 'Azul Eléctrico' },
            { id: '#f1c40f', label: 'Dorado' },
            { id: '#ff4757', label: 'Rojo Fuego' },
            { id: '#a55eea', label: 'Morado' },
            { id: '#00cec9', label: 'Cian' },
            { id: '#ffa502', label: 'Naranja' },
            { id: '#ff6b81', label: 'Rosa' },
            { id: '#dfe4ea', label: 'Plata' }
        ],
        face: [
            { id: 'smile', label: '😊 Sonrisa' },
            { id: 'sunglasses', label: '😎 Gafas Sol' },
            { id: 'wink', label: '😉 Guiño' },
            { id: 'cool', label: '😏 Serio Pro' },
            { id: 'surprised', label: '😮 Sorpresa' },
            { id: 'stars', label: '🤩 Estrellas' },
            { id: 'mustache', label: '🥸 Bigote' },
            { id: 'tongue', label: '😛 Lengua' },
            { id: 'angry', label: '😠 Competitivo' },
            { id: 'visor', label: '🤖 Visor Cyber' }
        ],
        hat: [
            { id: 'none', label: 'Sin sombrero' },
            { id: 'crown', label: '👑 Corona' },
            { id: 'cap', label: '🧢 Gorra' },
            { id: 'tophat', label: '🎩 Chistera' },
            { id: 'headphones', label: '🎧 Cascos' },
            { id: 'ninja', label: '🥷 Cinta Ninja' },
            { id: 'halo', label: '😇 Aureola' },
            { id: 'horns', label: '😈 Cuernos' },
            { id: 'punk', label: '🎸 Cresta Punk' },
            { id: 'party', label: '🥳 Gorro Fiesta' },
            { id: 'cowboy', label: '🤠 Vaquero' },
            { id: 'astronaut', label: '🧑‍🚀 Casco Espacial' }
        ],
        body: [
            { id: 'classic', label: 'Clásico' },
            { id: 'tie', label: '👔 Corbata' },
            { id: 'cape', label: '🦸 Capa Héroe' },
            { id: 'hoodie', label: '🧥 Sudadera' },
            { id: 'jersey', label: '👕 Camiseta' },
            { id: 'scarf', label: '🧣 Bufanda' },
            { id: 'armor', label: '🛡️ Armadura' },
            { id: 'jetpack', label: '🚀 Jetpack' }
        ],
        item: [
            { id: 'none', label: 'Sin objeto' },
            { id: 'card', label: '🃏 Carta / As' },
            { id: 'trophy', label: '🏆 Trofeo' },
            { id: 'sword', label: '⚔️ Espada' },
            { id: 'wand', label: '🪄 Varita' },
            { id: 'ball', label: '⚽ Balón' },
            { id: 'mic', label: '🎤 Micrófono' },
            { id: 'guitar', label: '🎸 Guitarra' },
            { id: 'drink', label: '🍻 Bebida' },
            { id: 'shield', label: '🛡️ Escudo' }
        ],
        pose: [
            { id: 'stand', label: '🧍 Normal' },
            { id: 'wave', label: '👋 Saludando' },
            { id: 'celebrate', label: '🙌 Celebrando' },
            { id: 'hero', label: '💪 En jarra' },
            { id: 'dance', label: '🕺 Bailando' }
        ],
        bg: [
            { id: 'none', label: 'Transparente' },
            { id: 'neon', label: '🟢 Círculo Neón' },
            { id: 'galaxy', label: '🌌 Galaxia' },
            { id: 'gold', label: '✨ Aura Dorada' },
            { id: 'fire', label: '🔥 Fuego' },
            { id: 'sky', label: '💠 Azul Cielo' }
        ]
    });

    const DEFAULT_CONFIG = Object.freeze({
        color: '#ffffff',
        face: 'smile',
        hat: 'none',
        body: 'classic',
        item: 'none',
        pose: 'stand',
        bg: 'none'
    });

    function normalizeName(name) {
        return String(name || '').trim().toLowerCase();
    }

    function loadAll() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch (_) {
            return {};
        }
    }

    function saveAll(map) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
        } catch (_) {}
    }

    function sanitizeConfig(cfg) {
        const clean = { ...DEFAULT_CONFIG };
        if (!cfg || typeof cfg !== 'object') return clean;
        for (const key of Object.keys(CATALOG)) {
            const allowed = CATALOG[key].map(x => x.id);
            if (typeof cfg[key] === 'string' && allowed.includes(cfg[key])) {
                clean[key] = cfg[key];
            }
        }
        return clean;
    }

    function getConfig(name) {
        const key = normalizeName(name);
        const all = loadAll();
        return sanitizeConfig(all[key]);
    }

    function notifyChange(username, config) {
        listeners.forEach(fn => {
            try { fn(username, config); } catch (_) {}
        });
    }

    function renderSvg(name, size = 36, overrideCfg = null) {
        const cfg = overrideCfg ? sanitizeConfig(overrideCfg) : getConfig(name);
        const c = cfg.color;

        // Fondo
        let bgSvg = '';
        if (cfg.bg === 'neon') bgSvg = \`<circle cx="50" cy="50" r="46" fill="rgba(46,213,115,0.16)" stroke="#2ed573" stroke-width="3"/>\`;
        else if (cfg.bg === 'galaxy') bgSvg = \`<circle cx="50" cy="50" r="46" fill="#1e1b4b" stroke="#a55eea" stroke-width="3"/><circle cx="24" cy="26" r="2" fill="#fff"/><circle cx="76" cy="22" r="1.8" fill="#f1c40f"/><circle cx="78" cy="70" r="2" fill="#00cec9"/>\`;
        else if (cfg.bg === 'gold') bgSvg = \`<circle cx="50" cy="50" r="46" fill="rgba(241,196,15,0.18)" stroke="#f1c40f" stroke-width="3"/>\`;
        else if (cfg.bg === 'fire') bgSvg = \`<circle cx="50" cy="50" r="46" fill="rgba(255,71,87,0.2)" stroke="#ff4757" stroke-width="3"/>\`;
        else if (cfg.bg === 'sky') bgSvg = \`<circle cx="50" cy="50" r="46" fill="rgba(30,144,255,0.18)" stroke="#1e90ff" stroke-width="3"/>\`;

        // Capa o Jetpack detrás del cuerpo
        let backBodySvg = '';
        if (cfg.body === 'cape') {
            backBodySvg = \`<path d="M44 43 L26 78 L50 72 L74 78 L56 43 Z" fill="#e74c3c" opacity="0.88"/>\`;
        } else if (cfg.body === 'jetpack') {
            backBodySvg = \`<rect x="37" y="45" width="8" height="18" rx="3" fill="#95a5a6"/><rect x="55" y="45" width="8" height="18" rx="3" fill="#95a5a6"/><polygon points="39,63 43,63 41,72" fill="#ffa502"/><polygon points="57,63 61,63 59,72" fill="#ffa502"/>\`;
        }

        // Brazos y piernas según pose
        let armsSvg = \`<line x1="30" y1="52" x2="70" y2="52" stroke="\${c}" stroke-width="4.5" stroke-linecap="round"/>\`;
        let legsSvg = \`<line x1="50" y1="68" x2="35" y2="90" stroke="\${c}" stroke-width="4.5" stroke-linecap="round"/><line x1="50" y1="68" x2="65" y2="90" stroke="\${c}" stroke-width="4.5" stroke-linecap="round"/>\`;
        let handX = 72, handY = 52;

        if (cfg.pose === 'wave') {
            armsSvg = \`<polyline points="30,56 50,49 68,34" fill="none" stroke="\${c}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>\`;
            handX = 69; handY = 33;
        } else if (cfg.pose === 'celebrate') {
            armsSvg = \`<polyline points="28,33 50,49 72,33" fill="none" stroke="\${c}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>\`;
            handX = 73; handY = 32;
        } else if (cfg.pose === 'hero') {
            armsSvg = \`<polyline points="50,49 33,55 42,64" fill="none" stroke="\${c}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><polyline points="50,49 67,55 58,64" fill="none" stroke="\${c}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>\`;
            handX = 67; handY = 55;
        } else if (cfg.pose === 'dance') {
            armsSvg = \`<polyline points="28,40 50,50 72,60" fill="none" stroke="\${c}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>\`;
            legsSvg = \`<polyline points="50,68 34,79 38,91" fill="none" stroke="\${c}" stroke-width="4.5" stroke-linecap="round"/><polyline points="50,68 66,78 62,91" fill="none" stroke="\${c}" stroke-width="4.5" stroke-linecap="round"/>\`;
            handX = 73; handY = 60;
        }

        // Ropa / Torso
        let torsoSvg = \`<line x1="50" y1="42" x2="50" y2="68" stroke="\${c}" stroke-width="4.5" stroke-linecap="round"/>\`;
        if (cfg.body === 'tie') {
            torsoSvg += \`<polygon points="50,44 47,50 50,62 53,50" fill="#ff4757"/>\`;
        } else if (cfg.body === 'hoodie') {
            torsoSvg = \`<rect x="40" y="43" width="20" height="24" rx="6" fill="#3742fa" stroke="\${c}" stroke-width="2"/>\`;
        } else if (cfg.body === 'jersey') {
            torsoSvg = \`<rect x="41" y="43" width="18" height="23" rx="3" fill="#2ed573"/><text x="50" y="59" font-size="11" font-weight="bold" fill="#111" text-anchor="middle">10</text>\`;
        } else if (cfg.body === 'scarf') {
            torsoSvg += \`<rect x="41" y="41" width="18" height="5" rx="2" fill="#ffa502"/><rect x="52" y="44" width="5" height="13" rx="2" fill="#ffa502"/>\`;
        } else if (cfg.body === 'armor') {
            torsoSvg = \`<path d="M40 43 H60 L57 66 L50 69 L43 66 Z" fill="#ced6e0" stroke="#747d8c" stroke-width="2"/>\`;
        }

        // Cara
        let faceSvg = \`<circle cx="45" cy="27" r="2" fill="\${c}"/><circle cx="55" cy="27" r="2" fill="\${c}"/><path d="M44 33 Q50 38 56 33" fill="none" stroke="\${c}" stroke-width="2.2" stroke-linecap="round"/>\`;
        if (cfg.face === 'sunglasses') {
            faceSvg = \`<rect x="40" y="24" width="9" height="6" rx="1.5" fill="#111" stroke="#00cec9" stroke-width="1.2"/><rect x="51" y="24" width="9" height="6" rx="1.5" fill="#111" stroke="#00cec9" stroke-width="1.2"/><line x1="49" y1="26" x2="51" y2="26" stroke="#00cec9" stroke-width="1.5"/><path d="M45 34 Q50 37 55 34" fill="none" stroke="\${c}" stroke-width="2" stroke-linecap="round"/>\`;
        } else if (cfg.face === 'wink') {
            faceSvg = \`<circle cx="45" cy="27" r="2" fill="\${c}"/><line x1="53" y1="27" x2="58" y2="27" stroke="\${c}" stroke-width="2.2" stroke-linecap="round"/><path d="M44 33 Q50 38 56 33" fill="none" stroke="\${c}" stroke-width="2.2" stroke-linecap="round"/>\`;
        } else if (cfg.face === 'cool') {
            faceSvg = \`<circle cx="45" cy="27" r="2" fill="\${c}"/><circle cx="55" cy="27" r="2" fill="\${c}"/><line x1="45" y1="34" x2="56" y2="33" stroke="\${c}" stroke-width="2.2" stroke-linecap="round"/>\`;
        } else if (cfg.face === 'surprised') {
            faceSvg = \`<circle cx="45" cy="26" r="2.2" fill="\${c}"/><circle cx="55" cy="26" r="2.2" fill="\${c}"/><circle cx="50" cy="34" r="3" fill="none" stroke="\${c}" stroke-width="2"/>\`;
        } else if (cfg.face === 'stars') {
            faceSvg = \`<text x="45" y="29" font-size="7" text-anchor="middle" fill="#f1c40f">★</text><text x="55" y="29" font-size="7" text-anchor="middle" fill="#f1c40f">★</text><path d="M44 33 Q50 39 56 33" fill="none" stroke="\${c}" stroke-width="2.2" stroke-linecap="round"/>\`;
        } else if (cfg.face === 'mustache') {
            faceSvg = \`<circle cx="45" cy="26" r="2" fill="\${c}"/><circle cx="55" cy="26" r="2" fill="\${c}"/><path d="M43 33 Q47 30 50 33 Q53 30 57 33" fill="none" stroke="#8c5a2b" stroke-width="3" stroke-linecap="round"/>\`;
        } else if (cfg.face === 'tongue') {
            faceSvg = \`<circle cx="45" cy="26" r="2" fill="\${c}"/><circle cx="55" cy="26" r="2" fill="\${c}"/><line x1="44" y1="33" x2="56" y2="33" stroke="\${c}" stroke-width="2"/><path d="M48 33 V37 A2 2 0 0 0 52 37 V33" fill="#ff6b81"/>\`;
        } else if (cfg.face === 'angry') {
            faceSvg = \`<line x1="42" y1="24" x2="47" y2="26" stroke="\${c}" stroke-width="2"/><line x1="58" y1="24" x2="53" y2="26" stroke="\${c}" stroke-width="2"/><circle cx="45" cy="28" r="1.8" fill="\${c}"/><circle cx="55" cy="28" r="1.8" fill="\${c}"/><path d="M45 36 Q50 32 55 36" fill="none" stroke="\${c}" stroke-width="2.2" stroke-linecap="round"/>\`;
        } else if (cfg.face === 'visor') {
            faceSvg = \`<rect x="39" y="24" width="22" height="6" rx="3" fill="#00cec9"/><line x1="44" y1="34" x2="56" y2="34" stroke="\${c}" stroke-width="2"/>\`;
        }

        // Sombreros / Pelo
        let hatSvg = '';
        if (cfg.hat === 'crown') {
            hatSvg = \`<polygon points="39,17 42,8 47,14 50,7 53,14 58,8 61,17" fill="#f1c40f" stroke="#d4ac0d" stroke-width="1"/>\`;
        } else if (cfg.hat === 'cap') {
            hatSvg = \`<path d="M38 20 A12 10 0 0 1 62 20 Z" fill="#1e90ff"/><rect x="50" y="18" width="17" height="3.5" rx="1.5" fill="#1e90ff"/>\`;
        } else if (cfg.hat === 'tophat') {
            hatSvg = \`<rect x="36" y="16" width="28" height="3.5" rx="1.5" fill="#111"/><rect x="41" y="4" width="18" height="13" rx="1.5" fill="#111" stroke="#a55eea" stroke-width="1"/>\`;
        } else if (cfg.hat === 'headphones') {
            hatSvg = \`<path d="M36 28 A14 14 0 0 1 64 28" fill="none" stroke="#ff4757" stroke-width="3"/><rect x="33" y="23" width="5" height="10" rx="2" fill="#ff4757"/><rect x="62" y="23" width="5" height="10" rx="2" fill="#ff4757"/>\`;
        } else if (cfg.hat === 'ninja') {
            hatSvg = \`<rect x="37" y="19" width="26" height="4.5" fill="#ff4757"/><polyline points="37,21 29,17 31,24" fill="#ff4757"/>\`;
        } else if (cfg.hat === 'halo') {
            hatSvg = \`<ellipse cx="50" cy="11" rx="11" ry="3.2" fill="none" stroke="#f1c40f" stroke-width="2.5"/>\`;
        } else if (cfg.hat === 'horns') {
            hatSvg = \`<path d="M41 18 Q36 9 43 11" fill="#ff4757"/><path d="M59 18 Q64 9 57 11" fill="#ff4757"/>\`;
        } else if (cfg.hat === 'punk') {
            hatSvg = \`<polygon points="44,17 46,6 49,16 51,5 54,16 56,7 57,17" fill="#2ed573"/>\`;
        } else if (cfg.hat === 'party') {
            hatSvg = \`<polygon points="42,17 50,3 58,17" fill="#a55eea"/><circle cx="50" cy="3" r="2.5" fill="#f1c40f"/>\`;
        } else if (cfg.hat === 'cowboy') {
            hatSvg = \`<ellipse cx="50" cy="18" rx="18" ry="3.5" fill="#8c5a2b"/><path d="M41 18 L43 9 L50 12 L57 9 L59 18 Z" fill="#a06a38"/>\`;
        } else if (cfg.hat === 'astronaut') {
            hatSvg = \`<circle cx="50" cy="29" r="16.5" fill="rgba(116,185,255,0.18)" stroke="#74b9ff" stroke-width="2"/>\`;
        }

        // Objeto en mano derecha
        let itemSvg = '';
        if (cfg.item === 'card') {
            itemSvg = \`<rect x="\${handX}" y="\${handY - 12}" width="11" height="15" rx="2" fill="#fff" stroke="#ff4757" stroke-width="1.5"/><text x="\${handX + 5.5}" y="\${handY - 2}" font-size="8" font-weight="bold" fill="#ff4757" text-anchor="middle">A</text>\`;
        } else if (cfg.item === 'trophy') {
            itemSvg = \`<path d="M\${handX - 4} \${handY - 14} H\${handX + 6} L\${handX + 3} \${handY - 6} H\${handX - 1} Z" fill="#f1c40f"/><rect x="\${handX - 2}" y="\${handY - 4}" width="6" height="3" fill="#d4ac0d"/>\`;
        } else if (cfg.item === 'sword') {
            itemSvg = \`<line x1="\${handX}" y1="\${handY + 3}" x2="\${handX + 12}" y2="\${handY - 16}" stroke="#dfe6e9" stroke-width="3" stroke-linecap="round"/><line x1="\${handX - 2}" y1="\${handY - 2}" x2="\${handX + 6}" y2="\${handY + 2}" stroke="#f1c40f" stroke-width="2.5"/>\`;
        } else if (cfg.item === 'wand') {
            itemSvg = \`<line x1="\${handX}" y1="\${handY + 2}" x2="\${handX + 11}" y2="\${handY - 13}" stroke="#a55eea" stroke-width="2.5"/><text x="\${handX + 12}" y="\${handY - 12}" font-size="9" fill="#f1c40f">✦</text>\`;
        } else if (cfg.item === 'ball') {
            itemSvg = \`<circle cx="\${handX + 5}" cy="\${handY - 2}" r="6" fill="#fff" stroke="#111" stroke-width="1.5"/>\`;
        } else if (cfg.item === 'mic') {
            itemSvg = \`<line x1="\${handX}" y1="\${handY + 2}" x2="\${handX + 6}" y2="\${handY - 8}" stroke="#95a5a6" stroke-width="2.5"/><circle cx="\${handX + 7}" cy="\${handY - 10}" r="3.5" fill="#2f3542"/>\`;
        } else if (cfg.item === 'guitar') {
            itemSvg = \`<ellipse cx="\${handX - 2}" cy="\${handY + 2}" rx="6" ry="4.5" fill="#e67e22"/><line x1="\${handX + 2}" y1="\${handY}" x2="\${handX + 13}" y2="\${handY - 10}" stroke="#8c5a2b" stroke-width="2.5"/>\`;
        } else if (cfg.item === 'drink') {
            itemSvg = \`<rect x="\${handX}" y="\${handY - 10}" width="8" height="11" rx="1.5" fill="#ffa502" stroke="#fff" stroke-width="1"/>\`;
        } else if (cfg.item === 'shield') {
            itemSvg = \`<path d="M\${handX - 3} \${handY - 10} H\${handX + 9} V\${handY} L\${handX + 3} \${handY + 6} L\${handX - 3} \${handY} Z" fill="#1e90ff" stroke="#fff" stroke-width="1.5"/>\`;
        }

        return \`<svg width="\${size}" height="\${size}" viewBox="0 0 100 100" style="display:inline-block; vertical-align:middle; flex-shrink:0;" aria-hidden="true">
            \${bgSvg}
            \${backBodySvg}
            \${legsSvg}
            \${torsoSvg}
            \${armsSvg}
            <circle cx="50" cy="29" r="12.5" fill="#1e272e" stroke="\${c}" stroke-width="3.5"/>
            \${faceSvg}
            \${hatSvg}
            \${itemSvg}
        </svg>\`;
    }

    function canEditAvatar(targetName) {
        if (typeof window.app === 'undefined') return false;
        if (!window.app.isAuthenticatedUser) return false;
        const myName = normalizeName(window.app.myPlayerName);
        const target = normalizeName(targetName || myName);
        if (!myName) return false;
        const rank = typeof window.app.getUserRank === 'function' ? window.app.getUserRank() : { code: 'ANONYMOUS' };
        return myName === target || rank.code === 'ADMIN';
    }

    function openEditor(playerName) {
        const target = normalizeName(playerName || (window.app && window.app.myPlayerName));
        if (!target) return;

        if (!canEditAvatar(target)) {
            if (confirm('🔒 La personalización de Monigotes es exclusiva para usuarios registrados con cuenta verificada.\\n\\n¿Quieres registrar y proteger tu nombre ahora?')) {
                if (window.app && window.app.auth && typeof window.app.auth.openRegister === 'function') {
                    window.app.auth.openRegister();
                }
            }
            return;
        }

        let modal = document.getElementById('userAvatarEditorModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'userAvatarEditorModal';
            modal.className = 'modal-overlay';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.86); z-index:100000; display:flex; align-items:center; justify-content:center; padding:12px;';
            document.body.appendChild(modal);
        }

        let draft = getConfig(target);
        let activeTab = 'hat';

        const tabs = [
            { id: 'hat', label: '🎩 Sombrero' },
            { id: 'face', label: '😎 Cara' },
            { id: 'body', label: '🧥 Ropa' },
            { id: 'item', label: '⚔️ Objeto' },
            { id: 'pose', label: '🕺 Pose' },
            { id: 'color', label: '🎨 Color' },
            { id: 'bg', label: '✨ Fondo' }
        ];

        const renderModal = () => {
            const safeTarget = window.escapeHtml ? window.escapeHtml(target) : target;
            const previewSvg = renderSvg(target, 120, draft);

            const tabsHtml = tabs.map(t => \`
                <button type="button" data-av-tab="\${t.id}" style="width:auto; margin:0; padding:6px 10px; font-size:0.8em; border-radius:8px; border:1px solid \${activeTab === t.id ? '#a55eea' : 'rgba(255,255,255,0.15)'}; background:\${activeTab === t.id ? '#8e44ad' : 'rgba(15,23,42,0.8)'}; color:#fff; cursor:pointer;">
                    \${t.label}
                </button>
            \`).join('');

            const options = CATALOG[activeTab] || [];
            const optionsHtml = options.map(opt => {
                const selected = draft[activeTab] === opt.id;
                const swatch = activeTab === 'color'
                    ? \`<span style="display:inline-block; width:14px; height:14px; border-radius:50%; background:\${opt.id}; border:1px solid #111; vertical-align:middle; margin-right:6px;"></span>\`
                    : '';
                return \`
                    <button type="button" data-av-opt="\${opt.id}" style="width:100%; margin:0; padding:9px 10px; font-size:0.85em; text-align:left; border-radius:8px; border:2px solid \${selected ? '#2ed573' : 'rgba(255,255,255,0.12)'}; background:\${selected ? 'rgba(46,213,115,0.18)' : 'rgba(30,39,46,0.9)'}; color:#fff; cursor:pointer;">
                        \${swatch}\${opt.label}
                    </button>
                \`;
            }).join('');

            modal.innerHTML = \`
                <div class="card" style="width:100%; max-width:460px; max-height:90vh; overflow-y:auto; background:#1e272e; border:2px solid #8e44ad; text-align:center; padding:18px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                        <h3 style="margin:0; color:#a55eea;">🧑 Personalizar Monigote</h3>
                        <button type="button" id="avCloseBtn" style="width:auto; margin:0; padding:4px 10px; background:#eb4d4b; color:#fff; font-size:0.9em;">✖</button>
                    </div>
                    <div style="font-size:0.85em; color:#cbd5e1; margin-bottom:10px;">Jugador: <strong>\${safeTarget}</strong></div>

                    <div style="background:rgba(15,23,42,0.9); border:2px solid #8e44ad; border-radius:16px; padding:12px; display:inline-flex; align-items:center; justify-content:center; margin-bottom:12px;">
                        \${previewSvg}
                    </div>

                    <div style="display:flex; flex-wrap:wrap; gap:6px; justify-content:center; margin-bottom:12px;">
                        \${tabsHtml}
                    </div>

                    <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; max-height:210px; overflow-y:auto; padding:4px; margin-bottom:14px;">
                        \${optionsHtml}
                    </div>

                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        <button type="button" id="avRandomBtn" style="flex:1; margin:0; padding:10px; background:#0984e3; color:#fff; font-size:0.85em;">🎲 Aleatorio</button>
                        <button type="button" id="avResetBtn" style="flex:1; margin:0; padding:10px; background:#57606f; color:#fff; font-size:0.85em;">♻️ Reiniciar</button>
                        <button type="button" id="avSaveBtn" style="flex:1.4; margin:0; padding:10px; background:#2ed573; color:#111; font-weight:bold; font-size:0.9em;">💾 Guardar</button>
                    </div>
                </div>
            \`;

            modal.classList.remove('hidden');

            modal.querySelectorAll('[data-av-tab]').forEach(btn => {
                btn.onclick = () => {
                    activeTab = btn.dataset.avTab;
                    renderModal();
                };
            });

            modal.querySelectorAll('[data-av-opt]').forEach(btn => {
                btn.onclick = () => {
                    draft = { ...draft, [activeTab]: btn.dataset.avOpt };
                    renderModal();
                };
            });

            modal.querySelector('#avCloseBtn').onclick = () => modal.classList.add('hidden');
            modal.querySelector('#avResetBtn').onclick = () => {
                draft = { ...DEFAULT_CONFIG };
                renderModal();
            };
            modal.querySelector('#avRandomBtn').onclick = () => {
                const next = {};
                for (const key of Object.keys(CATALOG)) {
                    const list = CATALOG[key];
                    next[key] = list[Math.floor(Math.random() * list.length)].id;
                }
                draft = next;
                renderModal();
            };
            modal.querySelector('#avSaveBtn').onclick = () => {
                const clean = sanitizeConfig(draft);
                const all = loadAll();
                all[target] = clean;
                saveAll(all);
                if (window.socket && window.socket.connected) {
                    window.socket.emit('saveUserAvatar', { username: target, config: clean });
                }
                notifyChange(target, clean);
                modal.classList.add('hidden');
            };
        };

        renderModal();
    }

    function syncFromServer() {
        if (!window.socket) return;
        window.socket.emit('getUserAvatars', (serverMap) => {
            if (!serverMap || typeof serverMap !== 'object') return;
            const local = loadAll();
            let changed = false;
            for (const [user, cfg] of Object.entries(serverMap)) {
                local[normalizeName(user)] = sanitizeConfig(cfg);
                changed = true;
            }
            if (changed) {
                saveAll(local);
                notifyChange('*', null);
            }
        });

        window.socket.on('userAvatarUpdated', (payload) => {
            if (!payload || !payload.username || !payload.config) return;
            const u = normalizeName(payload.username);
            const clean = sanitizeConfig(payload.config);
            const all = loadAll();
            all[u] = clean;
            saveAll(all);
            notifyChange(u, clean);
        });
    }

    window.UserAvatar = {
        CATALOG,
        DEFAULT_CONFIG,
        getConfig,
        canEditAvatar,
        render: renderSvg,
        openEditor,
        onChange: (cb) => {
            if (typeof cb === 'function') listeners.add(cb);
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', syncFromServer);
    } else {
        syncFromServer();
    }
})();
`);

// ============================================================================
// 5. public/js/main.js — Reflejar el límite de 1 sala en el banner de usuario base
// ============================================================================
let mainJs = readFile('public/js/main.js');
if (mainJs) {
    mainJs = mainJs.replace(
        /<div style="font-size:0\.82em; color:#cbd5e1;">Registra tu nombre para protegerlo y personalizar tu monigote\.<\/div>/,
        `<div style="font-size:0.82em; color:#cbd5e1;">Límite base: <strong>1 sala activa</strong>. Registra tu nombre para salas ilimitadas y personalizar tu monigote.</div>`
    );
    mainJs = mainJs.replace(
        /<div style="font-size:0\.82em; color:#cbd5e1;">Cuenta verificada<\/div>/,
        `<div style="font-size:0.82em; color:#cbd5e1;">Cuenta verificada · Salas ilimitadas</div>`
    );
    writeFile('public/js/main.js', mainJs);
}

// ============================================================================
// 6. views/partials/scripts.ejs — Cache-busting para cargar avatar.js y main.js
// ============================================================================
let scriptsEjs = readFile('views/partials/scripts.ejs');
if (scriptsEjs) {
    scriptsEjs = scriptsEjs.replace(/\?v=[0-9]+/g, '?v=20261128');
    writeFile('views/partials/scripts.ejs', scriptsEjs);
}

// ============================================================================
// 7. Ficheros de información de la aplicación para agentes integrados
//    (AGENTS.md, CLAUDE.md y README.md)
// ============================================================================
const AGENT_HANDBOOK = `# Xarlie's Arcade — Guía de Arquitectura, Rangos y Límites para Agentes Integrados

> **AVISO CRÍTICO PARA AGENTES DE IA / DESARROLLADORES:**
> Este documento define las reglas invariantes de seguridad, jerarquía de rangos y límites de creación de salas de **Xarlie's Arcade**. **NUNCA** elimines ni relajes estos límites al realizar refactorizaciones o añadir nuevos juegos.

---

## 1. Jerarquía de Rangos de Usuario (\`lib/socketAuthorization.js\`)

La autorización en el servidor se deriva exclusivamente de la verificación de contraseña en \`server.js\` (\`verifyPassword\` / \`initSession\`), **nunca** del nombre enviado en un payload de cliente.

| Nivel | Código (\`RANKS\`) | Identidad | Límite de Salas Activas | Monigote (\`UserAvatar\`) | Torneos | FIFA (Escritura) | Mus y Tier List | Panel Admin / BD / Analytics |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | \`ANONYMOUS\` | Usuario base / invitado (sin contraseña) | **Máximo 1 sala activa simultánea** (\`BASE_USER_MAX_ACTIVE_ROOMS = 1\`) | ❌ Bloqueado | ❌ Solo ver | ❌ Solo consulta | ❌ Bloqueado | ❌ Bloqueado |
| **1** | \`REGISTERED\` | Usuario registrado con cuenta verificada | **Ilimitado** (\`Infinity\`) | ✅ Desbloqueado | ✅ Crear/editar propios | ✅ Crear salas/partidos | ❌ Bloqueado | ❌ Bloqueado |
| **2** | \`WHITELIST\` | Registrado + incluido en \`mus_whitelist\` | **Ilimitado** (\`Infinity\`) | ✅ Desbloqueado | ✅ Crear/editar propios | ✅ Crear salas/partidos | ✅ Acceso completo | ❌ Bloqueado |
| **3** | \`ADMIN\` | Super Admin (\`xarlie\`, \`musero\`, \`japa\`, \`administrador m\`, \`administrador g\`, \`administrador de mus\`) | **Ilimitado** (\`Infinity\`) | ✅ Desbloqueado | ✅ Control total | ✅ Control total | ✅ Acceso completo | ✅ Acceso total |

---

## 2. Reglas Invariantes de Creación de Salas

1. **Límite de Usuarios Base (\`ANONYMOUS\`):**
   - Un usuario base **puede crear como máximo 1 sala activa simultánea** (\`BASE_USER_MAX_ACTIVE_ROOMS = 1\`).
   - La identidad del propietario base se rastrea en servidor por \`clientUuid\` (\`arcadeUUID\`), IP de conexión y \`socket.id\` mediante \`registerCreatedRoom(socket, game, roomId)\`.
   - Mientras esa sala siga activa, cualquier intento de crear una segunda sala (en el mismo juego o en otro, incluso desde otra pestaña) debe ser rechazado por \`canSocketCreateRoom(socket)\` / \`getRoomCreationStatus(socket)\`.
   - Un usuario base **sí puede unirse** como participante a salas activas ya creadas por otros jugadores aunque tenga su cupo de creación ocupado.
   - Al vaciarse o cerrarse su sala (\`unregisterCreatedRoom(game, roomId)\` / \`syncActiveRoomsSnapshot\`), el usuario base recupera su cupo de 1 sala.
2. **Usuarios Verificados (\`REGISTERED\`, \`WHITELIST\`, \`ADMIN\`):**
   - Pueden crear salas sin límite (\`Infinity\`).
   - La sesión autenticada persiste mediante \`arcade_session_token\` en la tabla SQLite \`sessions\` (\`initSession\` / \`updateSession\`).
3. **Integración de Nuevos Juegos Multijugador:**
   - Todo juego con salas propias debe validar \`canSocketCreateRoom(socket)\` antes de instanciar una sala nueva y registrar/liberar la sala con \`registerCreatedRoom\` y \`unregisterCreatedRoom\`.

---

## 3. Personalización de Monigotes (\`public/js/avatar.js\`)

- Implementado en \`public/js/avatar.js\` (\`window.UserAvatar\`) y persistido en SQLite (\`user_avatars\`) + \`localStorage\`.
- **Control de acceso:** Solo los usuarios con rango \`REGISTERED\` o superior (\`app.isAuthenticatedUser === true\`) pueden abrir el editor (\`UserAvatar.openEditor\`) y guardar personalizaciones (\`saveUserAvatar\` en \`server.js\`).
- **Categorías disponibles:** \`hat\` (12 opciones), \`face\` (10 expresiones), \`body\` (8 prendas/capas), \`item\` (10 objetos), \`pose\` (5 poses), \`color\` (10 colores) y \`bg\` (6 fondos).

---

## 4. Estructura del Proyecto y Verificación

- **Servidor y Socket.IO:** \`server.js\`
- **Autorización y Límites:** \`lib/socketAuthorization.js\`
- **Módulos de Juegos (Backend):** \`games/*.js\` y \`games/utils.js\`
- **Vistas y Clientes:** \`views/index.ejs\`, \`views/partials/*.ejs\`, \`public/js/*.js\`
- **Suite de Tests:** Ejecutar siempre \`npm test\` y \`node --test test/ranksAndPermissions.test.js\` antes de reiniciar PM2 (\`pm2 restart xarliesarcade\`).
`;

writeFile('AGENTS.md', AGENT_HANDBOOK);
writeFile('CLAUDE.md', AGENT_HANDBOOK);

let readme = readFile('README.md') || '# Xarlie\'s Arcade\n\nPlataforma multijugador web en Node.js, Express, Socket.IO y SQLite.\n';
if (!readme.includes('Jerarquía de Rangos y Límites de Salas')) {
    readme = readme.trimEnd() + '\n\n---\n\n' + AGENT_HANDBOOK.replace('# Xarlie\'s Arcade — Guía de Arquitectura, Rangos y Límites para Agentes Integrados', '## Jerarquía de Rangos y Límites de Salas');
    writeFile('README.md', readme);
}

// ============================================================================
// 8. test/ranksAndPermissions.test.js — Suite endurecida de rangos, límites y monigotes
// ============================================================================
writeFile('test/ranksAndPermissions.test.js', `'use strict';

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
        assert.equal(res?.ok, true, \`Usuario registrado debe poder crear sala #\${i}\`);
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
        assert.match(content, /BASE_USER_MAX_ACTIVE_ROOMS = 1/, \`\${docFile} debe documentar BASE_USER_MAX_ACTIVE_ROOMS = 1\`);
        assert.match(content, /ANONYMOUS/, \`\${docFile} debe documentar el rango ANONYMOUS\`);
        assert.match(content, /REGISTERED/, \`\${docFile} debe documentar el rango REGISTERED\`);
        assert.match(content, /WHITELIST/, \`\${docFile} debe documentar el rango WHITELIST\`);
        assert.match(content, /ADMIN/, \`\${docFile} debe documentar el rango ADMIN\`);
    }
});
`);
