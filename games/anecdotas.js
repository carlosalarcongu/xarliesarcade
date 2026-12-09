const Utils = require('./utils');
const { isSocketAdmin, canSocketCreateRoom } = require('../lib/socketAuthorization');
const activityRewards = require('../lib/activityRewards');
const crypto = require('node:crypto');

const rooms = Object.create(null);

function createRoom(roomId) {
    rooms[roomId] = {
        id: roomId,
        players: [],
        gameInProgress: false,
        anecdoteQueue: [],
        currentRoundIndex: 0,
        roundStage: 'LOBBY', 
        inactivityTimer: null,
        revealTimer: null,
        podiumTimer: null
    };
    return rooms[roomId];
}

function destroyRoom(roomId) {
    if (rooms[roomId]) {
        clearRoomTimers(rooms[roomId]);
        delete rooms[roomId]; Utils.notifyHubRoomsChanged();
    }
}

function clearTransitionTimers(room) {
    if (room.revealTimer) clearTimeout(room.revealTimer);
    if (room.podiumTimer) clearTimeout(room.podiumTimer);
    room.revealTimer = null;
    room.podiumTimer = null;
}

function clearRoomTimers(room) {
    clearTransitionTimers(room);
    if (room.inactivityTimer) clearTimeout(room.inactivityTimer);
    room.inactivityTimer = null;
}

function issueResumeToken(player) {
    const token = crypto.randomBytes(32).toString('hex');
    player.resumeTokenHash = crypto.createHash('sha256').update(token).digest('hex');
    return token;
}

function hasValidResumeToken(player, token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token) || !player.resumeTokenHash) return false;
    const candidate = crypto.createHash('sha256').update(token).digest();
    const expected = Buffer.from(player.resumeTokenHash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function checkRoomInactivity(roomId) {
    const room = rooms[roomId];
    if (!room) return;
    const activePlayers = room.players.filter(p => p.connected);
    
    if (activePlayers.length === 0) {
        if (room.inactivityTimer) clearTimeout(room.inactivityTimer);
        room.inactivityTimer = setTimeout(() => destroyRoom(roomId), (room.gameInProgress ? 6 * 60 * 60 * 1000 : 60 * 60 * 1000)); 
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

    const publicPlayers = room.players.map(p => ({
        id: p.id,
        name: p.name,
        isAdmin: p.isAdmin,
        score: p.score,
        connected: p.connected,
        hasAnecdote: !!p.anecdote && p.anecdote.trim().length > 0,
        voted: !!p.votedFor
    }));

    let roundInfo = null;
    if (room.gameInProgress && room.anecdoteQueue[room.currentRoundIndex]) {
        roundInfo = {
            text: room.anecdoteQueue[room.currentRoundIndex].text,
            current: room.currentRoundIndex + 1,
            total: room.anecdoteQueue.length
        };
    }

    io.to('anecdotas_' + roomId).emit('updateAnecdotasList', {
        players: publicPlayers,
        gameInProgress: room.gameInProgress,
        roundStage: room.roundStage,
        roundInfo
    });
}

const handleSocket = (io, socket) => {
    socket.on('anecdotas_action', (action) => {
        if (!action || typeof action !== 'object' || Array.isArray(action)) return;
        const roomId = Utils.getSocketGameRoom(socket, 'anecdotas');
        const room = rooms[roomId];
        if (!room) return socket.emit('error', 'Sala no encontrada.');

        const me = room.players.find(p => p.uuid === socket.data.uuid && p.socketId === socket.id && p.connected);
        if (!me) return;

        if (action.type === 'saveAnecdote') {
            if (room.gameInProgress || typeof action.text !== 'string' || action.text.length > 2000) return;
            const text = action.text.trim();
            if (text.length > 0) {
                me.anecdote = text;
                broadcastRoom(io, roomId);
            }
        }

        if (action.type === 'kick') {
            if (!me.isAdmin) return;
            handleLeave(action.targetId, roomId, io, true);
        }

        if (action.type === 'start') {
            if (!me.isAdmin || room.gameInProgress) return;
            
            const pending = room.players.filter(p => !p.anecdote || p.anecdote.trim() === "");
            if (pending.length > 0) {
                socket.emit('errorMsg', `Faltan anécdotas de: ${pending.map(p=>p.name).join(', ')}`);
                return;
            }
            
            activityRewards.beginActivitySession(room, 'anecdotas', roomId);
            room.anecdoteQueue = room.players.map(p => ({ authorId: p.id, text: p.anecdote }));
            room.anecdoteQueue = room.anecdoteQueue.sort(() => Math.random() - 0.5);
            
            room.currentRoundIndex = 0;
            room.gameInProgress = true; Utils.notifyHubRoomsChanged();
            room.roundStage = 'VOTING';
            room.players.forEach(p => { p.score = 0; p.votedFor = null; });
            
            broadcastRoom(io, roomId);
        }

        if (action.type === 'vote') {
            if (!room.gameInProgress || room.roundStage !== 'VOTING') return;
            if (me.votedFor || typeof action.targetId !== 'string') return;
            const target = room.players.find(player => player.id === action.targetId);
            if (!target || target.id === me.id) return;
            me.votedFor = action.targetId;
            broadcastRoom(io, roomId);
        }

        if (action.type === 'next') {
            if (!me.isAdmin || !room.gameInProgress || room.roundStage !== 'VOTING') return;

            const currentAnecdote = room.anecdoteQueue[room.currentRoundIndex];
            if (!currentAnecdote) return;
            const author = room.players.find(p => p.id === currentAnecdote.authorId);
            if (!author) return;
            const correctVoters = room.players.filter(p => p.votedFor === author.id && p.id !== author.id);
            const totalVoters = room.players.filter(p => p.id !== author.id).length;

            correctVoters.forEach(p => p.score += 3);

            if (correctVoters.length === totalVoters) author.score += 1; 
            else if (correctVoters.length === 0) author.score -= 1; 
            else author.score += 2; 

            room.roundStage = 'REVEAL';
            const revealData = {
                authorName: author.name,
                correctVotersNames: correctVoters.map(p => p.name),
                scoreboard: room.players.map(p => ({ id: p.id, score: p.score }))
            };
            
            io.to('anecdotas_' + roomId).emit('roundReveal', revealData);
            broadcastRoom(io, roomId);

            room.revealTimer = setTimeout(() => {
                room.revealTimer = null;
                if (rooms[roomId] !== room || room.roundStage !== 'REVEAL') return;
                
                room.currentRoundIndex++;
                room.players.forEach(p => p.votedFor = null);

                if (room.currentRoundIndex >= room.anecdoteQueue.length) {
                    room.gameInProgress = true; Utils.notifyHubRoomsChanged(); 
                    room.roundStage = 'PODIUM';
                    
                    const sorted = [...room.players].sort((a,b) => b.score - a.score).slice(0, 3);

                    const firstScore = sorted[0]?.score;
                    const firstPlaces = new Set(
                        room.players.filter(p => p.score === firstScore)
                    );

                    activityRewards.awardActivity(io, {
                        game: 'anecdotas',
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
                    // Solo nombre y puntos: los objetos internos llevan
                    // temporizadores que no se pueden serializar.
                    io.to('anecdotas_' + roomId).emit('showPodium',
                        sorted.map(p => ({ name: p.name, score: p.score })));
                    broadcastRoom(io, roomId);

                    room.podiumTimer = setTimeout(() => {
                        room.podiumTimer = null;
                        if (rooms[roomId] !== room || room.roundStage !== 'PODIUM') return;
                        room.gameInProgress = false; Utils.notifyHubRoomsChanged();
                        room.roundStage = 'LOBBY';
                        room.players.forEach(p => { 
                            p.score = 0; 
                            p.anecdote = ""; 
                            p.votedFor = null;
                        });
                        io.to('anecdotas_' + roomId).emit('gameEnded');
                        broadcastRoom(io, roomId);
                    }, 10000);

                } else {
                    room.roundStage = 'VOTING';
                    broadcastRoom(io, roomId);
                }
            }, 5000);
        }

        if (action.type === 'reset') {
            if (!me.isAdmin) return;
            clearTransitionTimers(room);
            room.gameInProgress = false; Utils.notifyHubRoomsChanged();
            room.roundStage = 'LOBBY';
            room.currentRoundIndex = 0;
            room.players.forEach(p => { p.score = 0; p.votedFor = null; p.anecdote = ""; });
            io.to('anecdotas_' + roomId).emit('forceReset');
            broadcastRoom(io, roomId);
        }
    });

    socket.on('disconnect', () => {
        const rId = Utils.getSocketGameRoom(socket, 'anecdotas');
        if (rId && rooms[rId]) {
            const changed = Utils.handleDisconnect(socket.id, rooms[rId].players, () => {
                checkRoomInactivity(rId);
            });
            if (changed) broadcastRoom(io, rId);
        }
    });
};

const handleJoin = (socket, nameRaw, targetRoomId, data = {}) => {
    if ((!targetRoomId || targetRoomId === 'NEW' || !Object.prototype.hasOwnProperty.call(rooms, targetRoomId)) && !canSocketCreateRoom(socket)) {
        return socket.emit('joinError', '🔒 Solo los usuarios registrados con cuenta verificada pueden crear salas. Inicia sesión o únete a una sala activa.');
    }
    if (typeof nameRaw !== 'string' || !nameRaw.trim() || nameRaw.length > 64 || (targetRoomId != null && typeof targetRoomId !== 'string') || !data || typeof data !== 'object' || Array.isArray(data)) {
        return socket.emit('joinError', 'Nombre o sala no válidos.');
    }
    const cleanName = nameRaw.replace(/👑|👤/g, '').trim();
    if (!cleanName) return socket.emit('joinError', 'Nombre o sala no válidos.');
    let room;

    if (!targetRoomId || targetRoomId === 'NEW') {
        if (Object.keys(rooms).length >= 4) return socket.emit('joinError', 'Máximo de salas alcanzado.');
        const newId = Utils.getRandomCapital(Object.keys(rooms));
        room = createRoom(newId);
    } else {
        room = Object.hasOwn(rooms, targetRoomId) ? rooms[targetRoomId] : null;
        if (!room) {
             if (Object.keys(rooms).length < 4 && targetRoomId !== '__proto__' && targetRoomId !== 'constructor') room = createRoom(targetRoomId);
             else return socket.emit('joinError', 'La sala no existe.');
        }
    }

    const existingName = room.players.find(player => player.name.toLowerCase() === cleanName.toLowerCase() && player.connected);
    if (existingName) return socket.emit('joinError', 'Nombre en uso.');

    const p = Utils.createPlayer(socket.id, cleanName);
    p.uuid = crypto.randomUUID();
    p.anecdote = "";
    p.votedFor = null;
    p.score = 0;
    const resumeToken = issueResumeToken(p);

    if (room.players.length === 0 || isSocketAdmin(socket)) {
        p.isAdmin = true;
    }

    room.players.push(p);
    socket.join('anecdotas_' + room.id);
    Utils.setSocketGameRoom(socket, 'anecdotas', room.id);
    socket.data.uuid = p.uuid;

    socket.emit('joinedSuccess', { playerId: p.id, name: p.name, room: 'anecdotas', roomId: room.id, resumeToken });
    checkRoomInactivity(room.id);
    broadcastRoom(socket.server, room.id);
    Utils.notifyHubRoomsChanged();
};

const handleRejoin = (socket, savedId, savedRoomId, data = {}) => {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return socket.emit('sessionExpired');
    const room = typeof savedRoomId === 'string' && Object.hasOwn(rooms, savedRoomId) ? rooms[savedRoomId] : null;
    if (!room) return socket.emit('sessionExpired');

    const p = room.players.find(x => x.id === savedId && !x.connected && hasValidResumeToken(x, data.resumeToken));
    
    if (p) {
        if (p.timeout) clearTimeout(p.timeout);
        p.socketId = socket.id;
        p.connected = true;
        const resumeToken = issueResumeToken(p);
        
        socket.join('anecdotas_' + room.id);
        Utils.setSocketGameRoom(socket, 'anecdotas', room.id);
        socket.data.uuid = p.uuid;
        
        socket.emit('joinedSuccess', { playerId: p.id, name: p.name, room: 'anecdotas', roomId: room.id, isRejoin: true, resumeToken });
        broadcastRoom(socket.server, room.id);
    } else {
        socket.emit('sessionExpired');
    }
};

const handleLeave = (playerId, roomId, io, forced = false) => {
    const room = rooms[roomId];
    if (!room) return;

    if (forced) {
        const p = room.players.find(x => x.id === playerId);
        if(p && p.socketId) io.to(p.socketId).emit('sessionExpired');
    }

    const wasAdmin = room.players.find(p => p.id === playerId)?.isAdmin;
    room.players = room.players.filter(p => p.id !== playerId);
    
    if (wasAdmin && room.players.length > 0) room.players[0].isAdmin = true;
    
    checkRoomInactivity(roomId);
    
    if (room.players.length === 0) {
        clearTransitionTimers(room);
        room.gameInProgress = false; Utils.notifyHubRoomsChanged();
        room.currentRoundIndex = 0;
    }
    
    broadcastRoom(io, roomId);
    Utils.notifyHubRoomsChanged();
};

function forceCloseRoom(io, roomId, reason = 'Un administrador ha cerrado la sala.') {
    const room = rooms[roomId];
    if (!room) return false;
    clearRoomTimers(room);
    room.players.forEach(p => { if (p.timeout) clearTimeout(p.timeout); });
    if (io) {
        io.to('anecdotas_' + roomId).emit('roomClosedByAdmin', { game: 'anecdotas', roomId, message: reason });
        io.in('anecdotas_' + roomId).socketsLeave('anecdotas_' + roomId);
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
    handleLeave,
    forceCloseRoom,
    getRooms: () => Object.values(rooms).map(r => ({ id: r.id, players: r.players.filter(p => p && p.connected !== false).length,
        playerNames: r.players.filter(p => p && p.connected !== false).map(p => p.name), state: r.gameInProgress ? 'JUGANDO' : 'LOBBY', createdAt: r.createdAt || (r.createdAt = Date.now()) }))
};
