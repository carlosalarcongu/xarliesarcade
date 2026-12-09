// games/elmas.js
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const db = new Database(path.join(__dirname, '../arcade.db'));
const Utils = require('./utils');
const { isSocketAdmin, canSocketCreateRoom } = require('../lib/socketAuthorization');
const activityRewards = require('../lib/activityRewards');
const crypto = require('node:crypto');
const { linkAccountGameIdentity } = require('../lib/accountGameIdentities');

const FEEDBACK_FILE = path.join(__dirname, '../feedback_log.txt');

// Almacén de salas
const rooms = {};

// Configuración por defecto
const defaultSettings = { maxRounds: 5 }; 

function createRoom(roomId) {
    rooms[roomId] = {
        id: roomId,
        players: [],
        gameInProgress: false,
        settings: { ...defaultSettings },
        questionsQueue: [],
        currentRoundIndex: 0,
        roundStage: 'LOBBY', // LOBBY, VOTING, REVEAL, PODIUM
        sessionFeedback: {}, // Almacén de feedback por sala
        createdAt: Date.now(),
        inactivityTimer: null
    };
    return rooms[roomId];
}

function destroyRoom(roomId) {
    if (rooms[roomId]) {
        delete rooms[roomId]; Utils.notifyHubRoomsChanged();
    }
}

function checkRoomInactivity(roomId) {
    const room = rooms[roomId];
    if (!room) return;
    const activePlayers = room.players.filter(p => p.connected);
    
    if (activePlayers.length === 0) {
        if (room.inactivityTimer) clearTimeout(room.inactivityTimer);
        room.inactivityTimer = setTimeout(
            () => destroyRoom(roomId),
            room.gameInProgress ? 6 * 60 * 60 * 1000 : 60 * 60 * 1000
        );
        // La limpieza de salas no debe impedir cerrar el proceso.
        room.inactivityTimer.unref?.();
    } else {
        if (room.inactivityTimer) {
            clearTimeout(room.inactivityTimer);
            room.inactivityTimer = null;
        }
    }
}

function broadcastRoom(io, roomId) {
    const room = rooms[roomId];
    if (!room) return;

    const playersPublic = room.players.map(p => {
        const votesReceivedCount = room.players.filter(voter => voter.votedFor === p.id).length;
        return {
            id: p.id,
            name: p.name,
            isAdmin: p.isAdmin,
            score: p.score,
            connected: p.connected,
            voted: !!p.votedFor, 
            votesInThisRound: (room.roundStage === 'REVEAL') ? votesReceivedCount : null 
        };
    });

    let roundInfo = null;
    if (room.gameInProgress && room.questionsQueue[room.currentRoundIndex]) {
        roundInfo = {
            text: room.questionsQueue[room.currentRoundIndex],
            current: room.currentRoundIndex + 1,
            total: room.settings.maxRounds
        };
    }

    io.to('elmas_' + roomId).emit('updateElMasList', {
        players: playersPublic,
        gameInProgress: room.gameInProgress,
        roundStage: room.roundStage,
        roundInfo,
        settings: room.settings,
        // Al terminar, el podio viaja con el estado: el cliente lo vuelve a
        // pintar aunque cambie de pantalla o se reconecte.
        podium: room.roundStage === 'PODIUM' ? podiumOf(room) : null
    });
}

// Los 3 jugadores con más puntos al final de la partida (solo nombre y
// puntos: los objetos internos llevan temporizadores que no se serializan).
function podiumOf(room) {
    return [...room.players]
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map(p => ({ name: p.name, score: p.score }));
}

function saveFeedback(room) {
    if (!room || Object.keys(room.sessionFeedback).length === 0) return;
    
    let content = `\n--- EL MAS FEEDBACK [${new Date().toISOString()}] SALA: ${room.id} ---\n`;
    for (const [q, data] of Object.entries(room.sessionFeedback)) {
        content += `"${q}": 👍${data.likes} | 👎${data.dislikes}\n`;
    }
    content += "--------------------------------------\n";

    fs.appendFile(FEEDBACK_FILE, content, (err) => {
        if (err) console.error("Error guardando feedback auto:", err);
    });
    
    room.sessionFeedback = {}; 
}

function performReset(io, roomId) {
    const room = rooms[roomId];
    if (!room) return;
    if (room.podiumResetTimer) clearTimeout(room.podiumResetTimer);
    room.podiumResetTimer = null;

    room.gameInProgress = false; Utils.notifyHubRoomsChanged();
    room.roundStage = 'LOBBY';
    saveFeedback(room); 
    room.players.forEach(p => { p.score = 0; p.votedFor = null; });
    
    io.to('elmas_' + roomId).emit('gameEnded');
    broadcastRoom(io, roomId);
}

const handleSocket = (io, socket) => {
    socket.on('elmas_action', (action) => {
        if (!action || typeof action !== 'object' || Array.isArray(action)) return;
        const roomId = Utils.getSocketGameRoom(socket, 'elmas');
        const room = rooms[roomId];
        if (!room) return socket.emit('error', 'Sala no encontrada.');

        const me = room.players.find(p => p.uuid === socket.data.uuid);
        if (!me) return;

        // FEEDBACK
        if (action.type === 'rateQuestion') {
            if (!room.gameInProgress || !room.questionsQueue[room.currentRoundIndex]) return;
            const q = room.questionsQueue[room.currentRoundIndex];
            
            if (!room.sessionFeedback[q]) room.sessionFeedback[q] = { likes: 0, dislikes: 0 };
            
            if (action.vote === 'like') room.sessionFeedback[q].likes++;
            else if (action.vote === 'dislike') room.sessionFeedback[q].dislikes++;
            return; 
        }

        // ACCIONES DE ADMIN
        if (me.isAdmin) {
            if (action.type === 'updateSettings') {
                if(action.rounds) room.settings.maxRounds = parseInt(action.rounds);
                broadcastRoom(io, roomId);
            }

            if (action.type === 'kick') {
                handleLeave(action.targetId, roomId, io, true);
            }

            if (action.type === 'start') {
                // --- EXTRACCIÓN DE PREGUNTAS DESDE LA BBDD ---
                let dbQuestions = [];
                try {
                    // Obtenemos X preguntas aleatorias (X = maxRounds)
                    const rows = db.prepare(`SELECT pregunta FROM elmas_data ORDER BY RANDOM() LIMIT ?`).all(room.settings.maxRounds);
                    dbQuestions = rows.map(r => r.pregunta);
                } catch (err) {
                    console.error("Error al leer de elmas_data:", err);
                }

                // Fallback por si la base de datos está vacía
                if (dbQuestions.length === 0) {
                    dbQuestions = ["¿Quién sobreviviría a un apocalipsis?", "¿Quién liga más?"];
                }
                
                activityRewards.beginActivitySession(room, 'elmas', roomId);
                room.questionsQueue = dbQuestions;
                
                room.currentRoundIndex = 0;
                room.gameInProgress = true; Utils.notifyHubRoomsChanged();
                room.roundStage = 'VOTING';
                room.players.forEach(p => { p.score = 0; p.votedFor = null; });
                
                room.sessionFeedback = {}; 
                broadcastRoom(io, roomId);
            }

            if (action.type === 'next' && room.gameInProgress) {
                // Calcular puntos
                room.players.forEach(voter => {
                    if (voter.votedFor) {
                        const votes = room.players.filter(p => p.votedFor === voter.votedFor).length;
                        if (votes === 1) voter.score = Math.max(0, voter.score - 1);
                        else voter.score += votes;
                    }
                });
                room.roundStage = 'REVEAL';
                broadcastRoom(io, roomId);
            }

            if (action.type === 'continue') {
                room.currentRoundIndex++;
                room.players.forEach(p => p.votedFor = null);

                if (room.currentRoundIndex >= room.questionsQueue.length) {
                    room.roundStage = 'PODIUM';
                    saveFeedback(room); 
                    
                    const sorted = podiumOf(room);

                    const firstScore = sorted[0]?.score;
                    const firstPlaces = new Set(
                        room.players.filter(p => p.score === firstScore)
                    );

                    activityRewards.awardActivity(io, {
                        game: 'elmas',
                        activityId: room.__pointsActivitySession?.id,
                        roomId,
                        rewards: room.players.map(p => {
                            const first = firstPlaces.has(p);
                            return {
                                player: p.name,
                                points: 5 + (first ? 8 : 0),
                                reason: first
                                    ? 'Participación y primer puesto'
                                    : 'Participación'
                            };
                        })
                    });
                    io.to('elmas_' + roomId).emit('showPodium', sorted);
                    broadcastRoom(io, roomId);

                    if (room.podiumResetTimer) clearTimeout(room.podiumResetTimer);
                    room.podiumResetTimer = setTimeout(() => {
                        room.podiumResetTimer = null;
                        if (rooms[roomId] === room && room.roundStage === 'PODIUM') {
                            performReset(io, roomId);
                        }
                    }, 10000);
                    room.podiumResetTimer.unref?.();

                } else {
                    room.roundStage = 'VOTING';
                    broadcastRoom(io, roomId);
                }
            }

            if (action.type === 'reset') {
                performReset(io, roomId);
            }
        }

        // ACCIONES JUGADOR
        if (action.type === 'vote' && room.gameInProgress && room.roundStage === 'VOTING') {
            me.votedFor = action.targetId;
            broadcastRoom(io, roomId);
        }
    });

    socket.on('disconnect', () => {
        const rId = Utils.getSocketGameRoom(socket, 'elmas');
        if (rId && rooms[rId]) {
            const changed = Utils.handleDisconnect(socket.id, rooms[rId].players, () => {
                checkRoomInactivity(rId);
            });
            if (changed) broadcastRoom(io, rId);
        }
    });
};

function issueResumeToken(player) {
    const token = crypto.randomBytes(32).toString('hex');
    player.resumeTokenHash = crypto.createHash('sha256').update(token).digest('hex');
    return token;
}

function hasValidResumeToken(player, token) {
    if (
        typeof token !== 'string' ||
        !/^[a-f0-9]{64}$/i.test(token) ||
        !player.resumeTokenHash
    ) return false;

    const candidate = crypto.createHash('sha256').update(token).digest();
    const expected = Buffer.from(player.resumeTokenHash, 'hex');

    return candidate.length === expected.length &&
        crypto.timingSafeEqual(candidate, expected);
}

const handleJoin = (socket, nameRaw, targetRoomId, data = {}) => {
    if (!socket || !socket.data || !data ||
        typeof data !== 'object' || Array.isArray(data)) {
        return socket?.emit('joinError', 'Solicitud de entrada no válida.');
    }

    const authenticatedUsername =
        typeof socket.data.authenticatedUsername === 'string'
            ? socket.data.authenticatedUsername.trim().toLowerCase()
            : '';

    const requestedName = typeof nameRaw === 'string'
        ? nameRaw.replace(/👑|👤/g, '').trim().toLowerCase()
        : '';

    // La identidad verificada por el servidor prevalece sobre el navegador.
    const cleanName = authenticatedUsername || requestedName;

    if (
        !cleanName ||
        cleanName.length > 32 ||
        !(cleanName === 'administrador m' || /^[a-z0-9]+$/.test(cleanName))
    ) {
        return socket.emit('joinError', 'Nombre no válido.');
    }

    let accountId = null;

    if (authenticatedUsername) {
        const account = db.prepare(`
            SELECT username, account_id
            FROM users
            WHERE LOWER(TRIM(username))=?
        `).get(authenticatedUsername);

        if (account) {
            if (!account.account_id) {
                return socket.emit('joinError', 'La cuenta todavía no tiene una identidad interna válida.');
            }
            accountId = account.account_id;
        }
    } else {
        // Un invitado no puede utilizar el nombre de una cuenta registrada.
        const registeredAccount = db.prepare(`
            SELECT 1 FROM users
            WHERE LOWER(TRIM(username))=?
            LIMIT 1
        `).get(cleanName);

        if (registeredAccount) {
            return socket.emit('joinError', 'Ese nombre pertenece a una cuenta registrada. Inicia sesión.');
        }
    }

    if (
        targetRoomId !== null &&
        targetRoomId !== undefined &&
        targetRoomId !== '' &&
        targetRoomId !== 'NEW' &&
        (typeof targetRoomId !== 'string' ||
            !/^[a-zA-Z0-9_-]{1,60}$/.test(targetRoomId) ||
            ['__proto__', 'constructor', 'prototype'].includes(targetRoomId))
    ) {
        return socket.emit('joinError', 'Identificador de sala no válido.');
    }

    let room = null;
    let newRoomId = null;

    if (!targetRoomId || targetRoomId === 'NEW') {
        if (Object.keys(rooms).length >= 4) {
            return socket.emit('joinError', 'Máximo de salas alcanzado.');
        }
        newRoomId = Utils.getRandomCapital(Object.keys(rooms));
    } else if (Object.hasOwn(rooms, targetRoomId)) {
        room = rooms[targetRoomId];
    } else {
        if (Object.keys(rooms).length >= 4) {
            return socket.emit('joinError', 'La sala no existe.');
        }
        newRoomId = targetRoomId;
    }

    if (room) {
        const existingName = room.players.find(
            player => player.name.trim().toLowerCase() === cleanName
        );

        if (existingName?.connected) {
            return socket.emit('joinError', 'Nombre en uso.');
        }

        if (existingName && !existingName.connected) {
            return socket.emit(
                'joinError',
                'Ya existe una sesión anterior con ese nombre. Recupera la sesión.'
            );
        }
    }

    // Vinculación explícita: nunca se deduce una cuenta por coincidencia de nombre.
    if (accountId) {
        try {
            linkAccountGameIdentity(db, {
                accountId,
                game: 'elmas',
                playerKey: cleanName,
                linkedBy: authenticatedUsername
            });
        } catch (error) {
            return socket.emit(
                'joinError',
                error.message || 'No se pudo vincular la identidad de la cuenta.'
            );
        }
    }

    if (newRoomId) room = createRoom(newRoomId);

    const playerUuid = crypto.randomUUID();
    const basePlayer = Utils.createPlayer(socket.id, cleanName);
    const player = {
        ...basePlayer,
        uuid: playerUuid,
        accountId,
        votedFor: null,
        score: 0
    };

    const resumeToken = issueResumeToken(player);

    if (room.players.length === 0 || isSocketAdmin(socket)) {
        player.isAdmin = true;
    }

    room.players.push(player);

    socket.join('elmas_' + room.id);
    Utils.setSocketGameRoom(socket, 'elmas', room.id);
    socket.data.uuid = playerUuid;

    socket.emit('joinedSuccess', {
        playerId: player.id,
        name: player.name,
        room: 'elmas',
        roomId: room.id,
        resumeToken
    });

    checkRoomInactivity(room.id);
    broadcastRoom(socket.server, room.id);
    Utils.notifyHubRoomsChanged();
};

const handleRejoin = (socket, savedId, savedRoomId, data = {}) => {
    if (
        !socket ||
        !socket.data ||
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        typeof savedRoomId !== 'string' ||
        !Object.hasOwn(rooms, savedRoomId)
    ) {
        return socket?.emit('sessionExpired');
    }

    const room = rooms[savedRoomId];

    const player = room.players.find(
        item => item.id === savedId &&
            !item.connected &&
            hasValidResumeToken(item, data.resumeToken)
    );

    if (!player) return socket.emit('sessionExpired');

    // Una sesión registrada solo puede recuperarla su misma cuenta.
    if (player.accountId) {
        const authenticatedUsername =
            typeof socket.data.authenticatedUsername === 'string'
                ? socket.data.authenticatedUsername.trim().toLowerCase()
                : '';

        const account = authenticatedUsername
            ? db.prepare(`
                SELECT account_id
                FROM users
                WHERE LOWER(TRIM(username))=?
            `).get(authenticatedUsername)
            : null;

        if (!account || account.account_id !== player.accountId) {
            return socket.emit('sessionExpired');
        }
    }

    if (player.timeout) clearTimeout(player.timeout);

    player.socketId = socket.id;
    player.connected = true;

    // Rotación inmediata: el token anterior deja de ser válido.
    const resumeToken = issueResumeToken(player);

    socket.join('elmas_' + room.id);
    Utils.setSocketGameRoom(socket, 'elmas', room.id);
    socket.data.uuid = player.uuid;

    socket.emit('joinedSuccess', {
        playerId: player.id,
        name: player.name,
        room: 'elmas',
        roomId: room.id,
        isRejoin: true,
        resumeToken
    });

    checkRoomInactivity(room.id);
    broadcastRoom(socket.server, room.id);
};

const handleLeave = (playerId, roomId, io, forced = false) => { 
    const room = rooms[roomId];
    if (!room) return;

    if (forced) {
        const p = room.players.find(x => x.id === playerId);
        if(p && p.socketId) io.to(p.socketId).emit('sessionExpired');
    }

    const wasAdmin = room.players.find(p => p.id === playerId)?.isAdmin;
    room.players = room.players.filter(x => x.id !== playerId);
    
    // Limpiar votos hacia él
    room.players.forEach(voter => { if(voter.votedFor === playerId) voter.votedFor = null; });

    if (wasAdmin && room.players.length > 0) room.players[0].isAdmin = true;
    
    checkRoomInactivity(roomId);

    if (room.players.length === 0) {
        performReset(io, roomId);
    } else {
        broadcastRoom(io, roomId);
    }
};


function assertCanRenameAccountPlayer(accountId, newName) {
    const accountKey = String(accountId || '').trim();
    const targetName = String(newName || '').trim().toLowerCase();

    if (!accountKey || !targetName) return true;

    for (const room of Object.values(rooms)) {
        const hasAccountPlayer = room.players.some(
            player => player.accountId === accountKey
        );

        if (!hasAccountPlayer) continue;

        const conflict = room.players.find(player =>
            player.accountId !== accountKey &&
            String(player.name || '').trim().toLowerCase() === targetName
        );

        if (conflict) {
            throw new Error(
                'Cambio cancelado: el nuevo nombre ya está ocupado en una sala activa de El MÁS.'
            );
        }
    }

    return true;
}

function renameAccountPlayer(accountId, newName, io) {
    const accountKey = String(accountId || '').trim();
    const targetName = String(newName || '').trim();

    if (!accountKey || !targetName) return { roomsUpdated: 0 };

    let roomsUpdated = 0;

    for (const room of Object.values(rooms)) {
        let changed = false;

        for (const player of room.players) {
            if (player.accountId !== accountKey || player.name === targetName) {
                continue;
            }

            player.name = targetName;
            changed = true;
        }

        if (changed) {
            roomsUpdated++;

            try {
                broadcastRoom(io, room.id);
            } catch (error) {
                console.error('[El MÁS] No se pudo difundir un cambio de nombre:', error);
            }
        }
    }

    return { roomsUpdated };
}

function forceCloseRoom(io, roomId, reason = 'Un administrador ha cerrado la sala.') {
    const room = rooms[roomId];
    if (!room) return false;
    if (room.inactivityTimer) clearTimeout(room.inactivityTimer);
    if (room.podiumResetTimer) clearTimeout(room.podiumResetTimer);
    room.podiumResetTimer = null;
    room.players.forEach(p => { if (p.timeout) clearTimeout(p.timeout); });
    if (io) {
        io.to('elmas_' + roomId).emit('roomClosedByAdmin', { game: 'elmas', roomId, message: reason });
        io.in('elmas_' + roomId).socketsLeave('elmas_' + roomId);
    }
    delete rooms[roomId];
    Utils.notifyHubRoomsChanged();
    return true;
}

module.exports = {
    init: (io) => {},
    handleSocket,
    handleJoin,
    handleRejoin,
    assertCanRenameAccountPlayer,
    renameAccountPlayer,
    handleLeave,
    forceCloseRoom,
    getRooms: () => Object.values(rooms).map(r => ({ id: r.id, players: r.players.filter(p => p && p.connected !== false).length,
        playerNames: r.players.filter(p => p && p.connected !== false).map(p => p.name), state: r.gameInProgress ? 'JUGANDO' : 'LOBBY', createdAt: r.createdAt || (r.createdAt = Date.now()) }))
};
