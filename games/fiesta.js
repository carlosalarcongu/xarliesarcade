const Utils = require('./utils');
const DATA = require('./fiesta_data');

const rooms = {};
let ioServer = null;

// Helper: Asegurar sala
function ensureRoomAndPlayer(socket, targetRoomId = null) {
    let rId = targetRoomId || Utils.getSocketGameRoom(socket, 'fiesta') || 'FIESTA-MAIN';
    Utils.setSocketGameRoom(socket, 'fiesta', rId);

    if (!rooms[rId]) {
        rooms[rId] = {
            id: rId,
            players: [],
            currentGame: 'MENU',
            gameState: {},
            createdAt: Date.now(),
            inactivityTimer: null
        };
    }

    socket.join('fiesta_' + rId);

    const room = rooms[rId];
    // Limpiar timeout de destrucción si alguien entra
    if (room.destroyTimer) {
        clearTimeout(room.destroyTimer);
        room.destroyTimer = null;
    }

    const playerExists = room.players.find(p => p.socketId === socket.id);
    if (!playerExists) {
        const pName = "Fiestero"; 
        const newP = Utils.createPlayer(socket.id, pName);
        room.players.push(newP);
    }
    return room;
}

function broadcast(io, roomId) {
    const room = rooms[roomId];
    if (!room) return;
    
    io.to('fiesta_' + roomId).emit('fiestaUpdate', {
        players: room.players,
        currentGame: room.currentGame,
        gameState: room.gameState
    });
}

const handleSocket = (io, socket) => {
    socket.on('fiesta_action', (action) => {
        if (!action || typeof action !== 'object' || Array.isArray(action)) return;
        const room = ensureRoomAndPlayer(socket); 
        const roomId = room.id;

        if (action.type === 'requestState') {
            broadcast(io, roomId);
            return;
        }

        if (action.type === 'changeGame') {
            room.currentGame = action.game; 
            room.gameState = {}; 
            broadcast(io, roomId);
        }

        // --- ORACULO ---
        if (action.type === 'oraculo_spin') {
            const template = DATA.ORACULO[Math.floor(Math.random() * DATA.ORACULO.length)];
            const target = room.players[Math.floor(Math.random() * room.players.length)];
            const player = room.players.find(p => p.socketId === socket.id) || room.players[0];
            let text = template.replace('{target}', `<strong>${target.name}</strong>`);
            text = text.replace('{player}', `<strong>${player.name}</strong>`);
            room.gameState = { text: text, type: 'RESULT' };
            broadcast(io, roomId);
        }

        // --- RONDA ---
        if (action.type === 'ronda_spin') {
            const cat = DATA.RONDA_5S[Math.floor(Math.random() * DATA.RONDA_5S.length)];
            const victim = room.players[Math.floor(Math.random() * room.players.length)];
            room.gameState = { category: cat, victim: victim.name, timer: 5, active: true };
            broadcast(io, roomId);

            let count = 5;
            if (room.turnInterval) clearInterval(room.turnInterval);
            room.turnInterval = setInterval(() => {
                count--;
                room.gameState.timer = count;
                io.to('fiesta_' + roomId).emit('fiestaTimer', count);
                if (count <= 0) {
                    clearInterval(room.turnInterval);
                    room.gameState.active = false;
                    io.to('fiesta_' + roomId).emit('playSound', 'timeout');
                    broadcast(io, roomId);
                }
            }, 1000);
        }

        // --- PUERTA ---
        if (action.type === 'puerta_open') {
            const q = DATA.LA_PUERTA[Math.floor(Math.random() * DATA.LA_PUERTA.length)];
            const v = room.players[Math.floor(Math.random() * room.players.length)];
            room.gameState = { question: q, victim: v.name, votes: { fake:0, honest:0, brutal:0 } };
            broadcast(io, roomId);
        }
        if (action.type === 'puerta_vote') {
            if (room.gameState.votes) {
                room.gameState.votes[action.vote]++;
                broadcast(io, roomId);
            }
        }

        // --- ACUSADO ---
        if (action.type === 'acusado_spin') {
            const t = DATA.ACUSADO.actions[Math.floor(Math.random() * DATA.ACUSADO.actions.length)];
            const v = room.players[Math.floor(Math.random() * room.players.length)];
            room.gameState = { task: t, victim: v.name };
            broadcast(io, roomId);
        }

        // --- CONEXION ---
        if (action.type === 'conexion_start') {
            if (room.players.length < 2) return;
            const p1 = room.players[Math.floor(Math.random() * room.players.length)];
            let p2 = room.players[Math.floor(Math.random() * room.players.length)];
            while (p1.id === p2.id) p2 = room.players[Math.floor(Math.random() * room.players.length)];
            room.gameState = { p1: p1.name, p2: p2.name, timer: 7, status: 'GAZING' };
            broadcast(io, roomId);

            let count = 7;
            if (room.turnInterval) clearInterval(room.turnInterval);
            room.turnInterval = setInterval(() => {
                count--;
                io.to('fiesta_' + roomId).emit('fiestaTimer', count);
                if (count <= 0) {
                    clearInterval(room.turnInterval);
                    room.gameState.status = 'VOTING';
                    room.gameState.votes = { tension: 0, nada: 0 };
                    broadcast(io, roomId);
                }
            }, 1000);
        }
        if (action.type === 'conexion_vote') {
            if (room.gameState.status === 'VOTING') {
                room.gameState.votes[action.vote]++;
                broadcast(io, roomId);
            }
        }

        // --- CADENA ---
        if (action.type === 'cadena_start') {
            const words = ["Amor", "Coche", "Playa", "Dinero", "Fiesta", "Cama", "Fuego", "Cielo", "Muerte", "Pizza"];
            const startWord = words[Math.floor(Math.random() * words.length)];
            room.gameState = { word: startWord, status: 'PLAYING' };
            broadcast(io, roomId);
        }
        if (action.type === 'cadena_fail') {
            room.gameState.status = 'FAILED';
            io.to('fiesta_' + roomId).emit('playSound', 'wrong');
            broadcast(io, roomId);
        }
    });

    socket.on('disconnect', () => {
        const rId = Utils.getSocketGameRoom(socket, 'fiesta');
        if (rId && rooms[rId]) {
            // Usamos handleDisconnect con un callback para limpiar si queda vacía
            Utils.handleDisconnect(socket.id, rooms[rId].players, () => {
                // Si la sala se queda sin jugadores CONECTADOS, programar destrucción rápida
                const anyConnected = rooms[rId].players.some(p => p.connected);
                if (!anyConnected) {
                    delete rooms[rId]; Utils.notifyHubRoomsChanged();
                    console.log(`[FIESTA] Sala ${rId} eliminada por desconexión total.`);
                }
            });
            broadcast(io, rId);
        }
    });
};

const handleJoin = (socket, name, targetRoomId) => {
    const roomId = targetRoomId === 'NEW' ? 'FIESTA-MAIN' : targetRoomId;
    const room = ensureRoomAndPlayer(socket, roomId);
    
    // Actualizar nombre
    const p = room.players.find(pl => pl.socketId === socket.id);
    if(p && name) p.name = name;
    
    socket.emit('joinedSuccess', { playerId: p.id, name: p.name, room: 'fiesta', roomId: roomId });
    ioServer.to(socket.id).emit('fiestaUpdate', {
        players: room.players,
        currentGame: room.currentGame,
        gameState: room.gameState
    });
    broadcast(ioServer, roomId);
};

const handleRejoin = (socket, savedId, savedRoomId) => { handleJoin(socket, "Fiestero", savedRoomId); };

// --- CORRECCIÓN CLAVE: Función handleLeave IMPLEMENTADA ---
const handleLeave = (playerId, roomId, io) => {
    const room = rooms[roomId];
    if (!room) return;

    console.log(`[FIESTA] Jugador ${playerId} abandona sala ${roomId}`);

    // 1. Eliminar al jugador de la lista
    const idx = room.players.findIndex(p => p.id === playerId);
    if (idx !== -1) {
        room.players.splice(idx, 1);
    }

    // 2. Comprobar si la sala está vacía
    if (room.players.length === 0) {
        // Si no queda nadie, borrar la sala de memoria
        delete rooms[roomId]; Utils.notifyHubRoomsChanged();
        console.log(`[FIESTA] Sala ${roomId} eliminada (Vacía).`);
    } else {
        // Si quedan, avisarles
        io.to('fiesta_' + roomId).emit('fiestaUpdate', {
            players: room.players,
            currentGame: room.currentGame,
            gameState: room.gameState
        });
    }
};

function forceCloseRoom(io, roomId, reason = 'Un administrador ha cerrado la sala.') {
    const room = rooms[roomId];
    if (!room) return false;
    if (room.destroyTimer) clearTimeout(room.destroyTimer);
    if (room.inactivityTimer) clearTimeout(room.inactivityTimer);
    if (room.turnInterval) clearInterval(room.turnInterval);
    room.turnInterval = null;

    for (const player of room.players || []) {
        if (player.timeout) {
            clearTimeout(player.timeout);
            clearInterval(player.timeout);
            player.timeout = null;
        }
    }

    const targetIo = io || ioServer;
    if (targetIo) {
        targetIo.to('fiesta_' + roomId).emit('roomClosedByAdmin', { game: 'fiesta', roomId, message: reason });
        targetIo.in('fiesta_' + roomId).socketsLeave('fiesta_' + roomId);
    }
    delete rooms[roomId];
    Utils.notifyHubRoomsChanged();
    return true;
}

const getRooms = () => Object.values(rooms).map(r => ({
    id: r.id,
    players: r.players.filter(p => p && p.connected !== false).length,
        playerNames: r.players.filter(p => p && p.connected !== false).map(p => p.name),
    state: r.currentGame && r.currentGame !== 'MENU' ? `JUGANDO (${r.currentGame})` : 'LOBBY',
    createdAt: r.createdAt || (r.createdAt = Date.now())
}));

module.exports = { init: (io) => { ioServer = io; }, handleSocket, handleJoin, handleRejoin, handleLeave, forceCloseRoom, getRooms };
