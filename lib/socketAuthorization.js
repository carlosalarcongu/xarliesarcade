'use strict';

// Único administrador de la página (9 dic 2026).
const ADMIN_USERNAMES = new Set(['xarlie']);

const RANKS = Object.freeze({
    ANONYMOUS: 'ANONYMOUS',
    REGISTERED: 'REGISTERED',
    HABITUAL: 'HABITUAL',
    WHITELIST: 'WHITELIST',
    ADMIN: 'ADMIN'
});

const RANK_LEVELS = Object.freeze({
    ANONYMOUS: 0,
    REGISTERED: 1,
    HABITUAL: 2,
    WHITELIST: 3,
    ADMIN: 4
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
        canViewFifaStats: false,
        canViewMusStats: false,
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
        canViewFifaStats: false,
        canViewMusStats: false,
        canAccessMus: false,
        canAccessTierlist: false,
        canAccessAdmin: false
    }),
    // Se otorga al cumplir HABITUAL_GOAL (lib/rankPerks.js) o a mano por el
    // administrador (tabla habitual_users).
    [RANKS.HABITUAL]: Object.freeze({
        label: 'Usuario Habitual',
        maxActiveRooms: Infinity,
        canCustomizeAvatar: true,
        canCreateTournaments: true,
        canWriteFifa: true,
        canViewFifaStats: false,
        canViewMusStats: false,
        canAccessMus: false,
        canAccessTierlist: false,
        canAccessAdmin: false
    }),
    // Mus, FIFA y Tier List ya no dependen del rango: los dan los sellos
    // privados musero, fifero y tierlistero (lib/userTags.js).
    [RANKS.WHITELIST]: Object.freeze({
        label: 'Usuario Whitelist',
        maxActiveRooms: Infinity,
        canCustomizeAvatar: true,
        canCreateTournaments: true,
        canWriteFifa: true,
        canViewFifaStats: false,
        canViewMusStats: false,
        canAccessMus: false,
        canAccessTierlist: false,
        canAccessAdmin: false
    }),
    [RANKS.ADMIN]: Object.freeze({
        label: 'Super Administrador',
        maxActiveRooms: Infinity,
        canCustomizeAvatar: true,
        canCreateTournaments: true,
        canWriteFifa: true,
        canViewFifaStats: true,
        canViewMusStats: true,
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


function gamePlayerBindingKey(room, roomId) {
    return `${room}\u0000${roomId}`;
}

function bindSocketGamePlayer(socket, data) {
    if (!socket?.data || !data || typeof data !== 'object') return false;

    const { playerId, room, roomId } = data;
    if (
        typeof playerId !== 'string' || !playerId.trim() || playerId.length > 128 ||
        typeof room !== 'string' || !room.trim() || room.length > 64 ||
        typeof roomId !== 'string' || !roomId.trim() || roomId.length > 128
    ) return false;

    if (!socket.data.gamePlayerBindings || typeof socket.data.gamePlayerBindings !== 'object') {
        socket.data.gamePlayerBindings = Object.create(null);
    }

    socket.data.gamePlayerBindings[gamePlayerBindingKey(room, roomId)] = playerId;
    return true;
}

function isSocketBoundToGamePlayer(socket, data) {
    if (!socket?.data || !data || typeof data !== 'object') return false;

    const { playerId, room, roomId } = data;
    if (
        typeof playerId !== 'string' ||
        typeof room !== 'string' ||
        typeof roomId !== 'string'
    ) return false;

    const bindings = socket.data.gamePlayerBindings;
    if (!bindings || typeof bindings !== 'object') return false;

    const key = gamePlayerBindingKey(room, roomId);
    return bindings[key] === playerId &&
        socket.data.gameRooms?.[room] === roomId;
}

function clearSocketGamePlayerBinding(socket, data) {
    if (!socket?.data || !data || typeof data !== 'object') return false;

    const { playerId, room, roomId } = data;
    if (
        typeof playerId !== 'string' ||
        typeof room !== 'string' ||
        typeof roomId !== 'string'
    ) return false;

    const bindings = socket.data.gamePlayerBindings;
    const key = gamePlayerBindingKey(room, roomId);

    if (!bindings || bindings[key] !== playerId) return false;

    delete bindings[key];
    return true;
}

function registerCreatedRoom(socket, game, roomId) {
    if (!game || !roomId) return;
    const key = String(game) + ':' + String(roomId);
    // El primer registro identifica al creador. server.js llama a esta
    // función en cada joinedSuccess que no es una reconexión, incluidas
    // las entradas a salas ajenas: no deben transferir la autoría.
    if (activeCreatedRooms.has(key)) return;
    const ownerKey = getSocketOwnerKey(socket);
    activeCreatedRooms.set(key, {
        key,
        game: String(game),
        roomId: String(roomId),
        ownerKey,
        socketId: socket?.id || null,
        isRegisteredOwner: isSocketRegistered(socket),
        ownerName: isSocketRegistered(socket) ? socket.data.authenticatedUsername : null,
        createdAt: Date.now()
    });
}

// Nombre de la cuenta verificada que creó la sala (null si fue un invitado).
function getCreatedRoomOwnerName(game, roomId) {
    const entry = activeCreatedRooms.get(String(game) + ':' + String(roomId));
    return entry && entry.ownerName ? entry.ownerName : null;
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
        socket.data.isHabitual = false;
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
    const hs = options.habitualSet;
    if (socket?.data?.isHabitual === true || (hs && typeof hs.has === 'function' && hs.has(username))) {
        return RANKS.HABITUAL;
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
            reason: `🔒 Límite de usuario base alcanzado (${activeRooms}/${maxRooms} sala activa). Cierra tu sala actual o registra tu cuenta para crear salas sin límite.`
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
    bindSocketGamePlayer,
    isSocketBoundToGamePlayer,
    clearSocketGamePlayerBinding,
    getSocketOwnerKey,
    registerCreatedRoom,
    unregisterCreatedRoom,
    getCreatedRoomOwnerName,
    syncActiveRoomsSnapshot,
    clearCreatedRoomsForTests,
    getActiveRoomsCountForSocket,
    getRoomCreationStatus,
    canSocketCreateRoom
};
