const capitals = [
    "MADRID", "PARIS", "LONDRES", "ROMA", "BERLIN", "LISBOA", "ATENAS", "DUBLIN", "BRUSELAS", "AMSTERDAM",
    "VIENA", "OSLO", "ESTOCOLMO", "COPENHAGUE", "HELSINKI", "VARSOVIA", "PRAGA", "BUDAPEST", "BUCAREST",
    "SOFIA", "TOKIO", "PEKIN", "SEUL", "BANGKOK", "HANOI", "YAKARTA", "SINGAPUR", "MANILA", "CANBERRA",
    "OTTAWA", "WELLINGTON", "WASHINGTON", "BRASILIA", "MEXICO", "BUENOS AIRES", "BOGOTA", "LIMA", "SANTIAGO",
    "QUITO", "CARACAS", "LA HABANA", "EL CAIRO", "RABAT", "NAIROBI", "LUANDA", "PRETORIA", "MOSCU"
];

let hubRoomsNotifier = null;

const ROOM_ID_PATTERN = /^[A-Za-z0-9 _-]{1,40}$/;
const RESERVED_ROOM_IDS = new Set(['__proto__', 'constructor', 'prototype']);

module.exports = {
    isValidRoomId: (roomId) => {
        if (typeof roomId !== 'string') return false;
        const trimmed = roomId.trim();
        if (!trimmed || RESERVED_ROOM_IDS.has(trimmed.toLowerCase())) return false;
        return ROOM_ID_PATTERN.test(trimmed);
    },

    registerHubRoomsNotifier: (fn) => {
        hubRoomsNotifier = typeof fn === 'function' ? fn : null;
    },

    notifyHubRoomsChanged: () => {
        if (typeof hubRoomsNotifier === 'function') {
            try {
                hubRoomsNotifier();
            } catch (_) {}
        }
    },

    setSocketGameRoom: (socket, gameKey, roomId) => {
        if (!socket || !socket.data || typeof gameKey !== 'string') return;
        if (!socket.data.gameRooms || typeof socket.data.gameRooms !== 'object') {
            socket.data.gameRooms = {};
        }
        const prevRoomId = socket.data.gameRooms[gameKey];

        if (roomId === null || roomId === undefined || roomId === '') {
            delete socket.data.gameRooms[gameKey];

            if (socket.data.roomId === prevRoomId) {
                delete socket.data.roomId;
            }

            const remainingRooms = Object.entries(socket.data.gameRooms);
            const current = remainingRooms[remainingRooms.length - 1] || null;

            socket.data.liveRoom = current ? current[0] : null;
            socket.data.liveRoomId = current ? current[1] : null;
            socket.data.roomId = current ? current[1] : null;
        } else {
            socket.data.gameRooms[gameKey] = roomId;
            socket.data.roomId = roomId;
            socket.data.liveRoom = gameKey;
            socket.data.liveRoomId = roomId;
        }
    },

    getSocketGameRoom: (socket, gameKey) => {
        if (!socket || !socket.data || typeof gameKey !== 'string') return null;
        if (socket.data.gameRooms && Object.prototype.hasOwnProperty.call(socket.data.gameRooms, gameKey)) {
            return socket.data.gameRooms[gameKey];
        }
        return null;
    },

    cancelDisconnectTimeout: (player) => {
        if (player && player.timeout) {
            clearTimeout(player.timeout);
            player.timeout = null;
        }
    },

    createPlayer: (socketId, name) => {
        return {
            id: socketId + '_' + Date.now(), // ID único persistente
            socketId: socketId,              // ID del socket actual
            name: name,
            rawName: name, 
            isAdmin: false,
            connected: true,
            timeout: null
        };
    },

    getRandomCapital: (existingRoomsKeys) => {
        // Filtramos las capitales que ya se están usando como ID de sala
        // existingRoomsKeys debe ser un array de strings (las claves del objeto rooms)
        const keys = existingRoomsKeys || [];
        let available = capitals.filter(c => !keys.includes(c));
        
        // Si se acaban las capitales (raro), generamos un ID numérico
        if (available.length === 0) return "MUNDO-" + Math.floor(Math.random() * 1000);
        
        return available[Math.floor(Math.random() * available.length)];
    },

    // Gestión de desconexión genérica (mantiene sesión 6h para partidas habladas con pantalla apagada)
    handleDisconnect: (socketId, players, onEmptyCallback, options = {}) => {
        const p = players.find(x => x.socketId === socketId);
        if (p) {
            p.connected = false;
            if (p.timeout) clearTimeout(p.timeout);

            const graceMs = Number.isFinite(options.graceMs) ? options.graceMs : 6 * 60 * 60 * 1000;
            p.timeout = setTimeout(() => {
                p.timeout = null;
                const idx = players.findIndex(pl => pl.id === p.id);
                if (idx !== -1 && !players[idx].connected) {
                    players.splice(idx, 1);
                    if (players.length === 0 && onEmptyCallback) onEmptyCallback();
                }
            }, graceMs);
            // No mantener vivo Node.js únicamente por una sesión desconectada.
            p.timeout.unref?.();
            return true;
        }
        return false;
    }
};