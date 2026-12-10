// games/tabu.js
const path = require('path');
const Database = require('better-sqlite3');
const db = new Database(path.join(__dirname, '../arcade.db'));
const Utils = require('./utils');
const { isSocketAdmin, canSocketCreateRoom } = require('../lib/socketAuthorization');
const activityRewards = require('../lib/activityRewards');

const rooms = {};

const defaultSettings = { 
    totalRounds: 3, 
    turnDuration: 60, 
    skipsPerTurn: 3, 
    pauseBetweenRounds: false,
    // TEAMS: equipos azul/rojo con un móvil por jugador.
    // SOLO («unicelular»): un único teléfono unido a la sala; se apuntan los
    // jugadores en él y se lo van pasando. Cada uno describe en su turno.
    mode: 'TEAMS'
};

const MODES = new Set(['TEAMS', 'SOLO']);
const MAX_LOCAL_PLAYERS = 16;
const MIN_LOCAL_PLAYERS = 2;

function isSolo(room) {
    return room && room.settings.mode === 'SOLO';
}

function cleanLocalName(value) {
    if (typeof value !== 'string') return '';
    return value.replace(/[<>\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
}

function createRoom(roomId) {
    rooms[roomId] = {
        id: roomId,
        players: [],
        gameInProgress: false,
        isPaused: false,
        settings: { ...defaultSettings },
        turnData: {
            currentTeam: 'BLUE', 
            roundNumber: 1,
            describerId: null, 
            currentCard: null, 
            timer: 60, 
            skipsRemaining: 3,
            teamIndex: { BLUE: 0, RED: 0 }, 
            score: { BLUE: 0, RED: 0 },
            status: 'LOBBY'
        },
        turnInterval: null,
        createdAt: Date.now(),
        inactivityTimer: null,
        localPlayers: [],
        localSeq: 0
    };
    return rooms[roomId];
}

function destroyRoom(roomId) {
    if (rooms[roomId]) {
        if (rooms[roomId].turnInterval) clearInterval(rooms[roomId].turnInterval);
        delete rooms[roomId]; Utils.notifyHubRoomsChanged();
    }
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
        team: p.team,
        individualScore: p.individualScore
    }));

    const localPlayers = (room.localPlayers || []).map(p => ({ id: p.id, name: p.name, individualScore: p.individualScore }));
    const { currentCard, ...sharedTurnData } = room.turnData;
    room.players.forEach(player => {
        if (!player.socketId || !player.connected) return;
        // En unicelular el único teléfono es el de quien describe.
        const maySeeCard = isSolo(room) || player.id === room.turnData.describerId || player.team !== room.turnData.currentTeam;
        io.to(player.socketId).emit('updateTabuState', {
            players: publicPlayers,
            localPlayers,
            gameInProgress: room.gameInProgress,
            isPaused: room.isPaused,
            turnData: { ...sharedTurnData, currentCard: maySeeCard ? currentCard : null },
            settings: room.settings
        });
    });
}

function performReset(io, roomId) {
    const room = rooms[roomId];
    if (!room) return;

    room.gameInProgress = false; Utils.notifyHubRoomsChanged();
    room.isPaused = false;
    if (room.turnInterval) clearInterval(room.turnInterval);
    
    room.turnData = { 
        currentTeam: isSolo(room) ? 'SOLO' : 'BLUE', 
        roundNumber: 1, 
        score: { BLUE: 0, RED: 0, SOLO: 0 }, 
        teamIndex: { BLUE: 0, RED: 0 },
        localIndex: -1,
        status: 'LOBBY',
        timer: room.settings.turnDuration
    };
    (room.localPlayers || []).forEach(p => { p.individualScore = 0; });
    broadcastRoom(io, roomId);
}

function nextTurn(io, roomId) {
    const room = rooms[roomId];
    if (!room) return;

    if (room.turnInterval) clearInterval(room.turnInterval);

    // Unicelular: el teléfono pasa al siguiente jugador apuntado; cuando
    // todos han descrito, empieza otra ronda.
    if (isSolo(room)) {
        room.turnData.localIndex = (Number(room.turnData.localIndex) || 0) + 1;
        if (room.turnData.localIndex >= room.localPlayers.length) {
            room.turnData.localIndex = 0;
            room.turnData.roundNumber++;
            if (room.turnData.roundNumber > room.settings.totalRounds) {
                endGame(io, roomId);
                return;
            }
            if (room.settings.pauseBetweenRounds) {
                room.isPaused = true;
                room.turnData.status = 'PAUSED';
                broadcastRoom(io, roomId);
                return;
            }
        }
        startPreTurn(io, roomId);
        return;
    }

    if (room.turnData.currentTeam === 'BLUE') {
        room.turnData.currentTeam = 'RED';
    } else {
        room.turnData.currentTeam = 'BLUE';
        room.turnData.roundNumber++;
        
        if (room.turnData.roundNumber > room.settings.totalRounds) {
            endGame(io, roomId);
            return;
        }
        
        if (room.settings.pauseBetweenRounds) {
            room.isPaused = true;
            room.turnData.status = 'PAUSED';
            broadcastRoom(io, roomId);
            return;
        }
    }
    startPreTurn(io, roomId);
}

function startPreTurn(io, roomId) {
    const room = rooms[roomId];
    if (!room) return;

    if (isSolo(room)) {
        const local = room.localPlayers[room.turnData.localIndex];
        if (!local) return endGame(io, roomId);
        room.turnData.describerId = local.id;
    } else {
        const teamMembers = room.players.filter(p => p.team === room.turnData.currentTeam);
        if (teamMembers.length === 0) return nextTurn(io, roomId); 

        let idx = room.turnData.teamIndex[room.turnData.currentTeam] % teamMembers.length;
        room.turnData.describerId = teamMembers[idx].id;
        room.turnData.teamIndex[room.turnData.currentTeam]++;
    }

    room.turnData.status = 'PRE_TURN';
    room.turnData.timer = 5;
    room.turnData.currentCard = null;
    room.turnData.skipsRemaining = room.settings.skipsPerTurn;
    
    broadcastRoom(io, roomId);

    if (room.prepInterval) clearInterval(room.prepInterval);
    let prepCounter = 5;
    room.prepInterval = setInterval(() => {
        if (rooms[roomId] !== room || !room.gameInProgress ||
            room.isPaused || room.turnData.status === 'ENDED') {
            clearInterval(room.prepInterval);
            room.prepInterval = null;
            return;
        }

        prepCounter--;
        room.turnData.timer = prepCounter;
        io.to('tabu_' + roomId).emit('timerTick', prepCounter);

        if (prepCounter <= 0) {
            clearInterval(room.prepInterval);
            room.prepInterval = null;
            startPlayingPhase(io, roomId);
        }
    }, 1000);
}

function startPlayingPhase(io, roomId) {
    const room = rooms[roomId];
    if (!room) return;

    room.turnData.status = 'PLAYING';
    room.turnData.timer = room.settings.turnDuration;
    pickNewCard(room);
    broadcastRoom(io, roomId);

    if (room.turnInterval) clearInterval(room.turnInterval);

    room.turnInterval = setInterval(() => {
        if (!room.gameInProgress || room.isPaused || room.turnData.status === 'ENDED') { 
            clearInterval(room.turnInterval); return; 
        }

        room.turnData.timer--;
        
        if (room.turnData.timer <= 0) {
            clearInterval(room.turnInterval);
            io.to('tabu_' + roomId).emit('playSound', 'timeout');
            nextTurn(io, roomId);
        } else {
            io.to('tabu_' + roomId).emit('timerTick', room.turnData.timer);
        }
    }, 1000);
}

function pickNewCard(room) {
    let row;
    try {
        row = db.prepare(`SELECT * FROM tabu_data ORDER BY RANDOM() LIMIT 1`).get();
    } catch(err) {
        console.error("Error al obtener carta de Tabú:", err);
    }
    
    if (!row) {
        room.turnData.currentCard = { word: "ERROR DB", forbidden: ["FALTA", "BASE", "DE", "DATOS"] };
    } else {
        const f = [];
        if (row.prohibida1) f.push(row.prohibida1);
        if (row.prohibida2) f.push(row.prohibida2);
        if (row.prohibida3) f.push(row.prohibida3);
        if (row.prohibida4) f.push(row.prohibida4);
        
        room.turnData.currentCard = {
            word: row.palabra,
            forbidden: f.length > 0 ? f : ["SIN", "PALABRAS", "TABÚ"]
        };
    }
}

function endGame(io, roomId) {
    const room = rooms[roomId];
    if (!room) return;

    if (room.turnInterval) clearInterval(room.turnInterval);
    
    room.turnData.status = 'ENDED'; 

    if (isSolo(room)) return endSoloGame(io, roomId, room);
    
    let winner = 'DRAW';
    if (room.turnData.score.BLUE > room.turnData.score.RED) winner = 'BLUE';
    if (room.turnData.score.RED > room.turnData.score.BLUE) winner = 'RED';

    const winningTeamPlayers = winner === 'DRAW' ? room.players : room.players.filter(p => p.team === winner);
    const mvpList = winningTeamPlayers.sort((a,b) => b.individualScore - a.individualScore).slice(0, 5);

    activityRewards.awardActivity(io, {
        game: 'tabu',
        activityId: room.__pointsActivitySession?.id,
        roomId,
        rewards: room.players.map(p => {
            const won = winner !== 'DRAW' && p.team === winner;
            const mvp = mvpList[0] === p;

            return {
                player: p.name,
                points: 5 + (won ? 5 : 0) + (mvp ? 3 : 0),
                reason: 'Participación' +
                    (won ? ' y victoria' : '') +
                    (mvp ? ' y MVP' : '')
            };
        })
    });

    // Solo lo necesario para la pantalla final (nunca ids de socket ni uuid).
    io.to('tabu_' + roomId).emit('gameOver', { 
        winner, 
        finalScores: { BLUE: room.turnData.score.BLUE, RED: room.turnData.score.RED },
        winners: winner === 'DRAW' ? [] : room.players.filter(p => p.team === winner).map(p => p.name),
        mvp: mvpList.map(p => ({ name: p.name, team: p.team, individualScore: Number(p.individualScore) || 0 }))
    });
    
    broadcastRoom(io, roomId); 
    scheduleAutoReset(io, roomId, room);
}

// Final unicelular: gana quien más tarjetas haya hecho adivinar. Del Arcade
// solo recibe puntos quien lleva el teléfono (el único unido a la sala): 5.
function endSoloGame(io, roomId, room) {
    const ranking = room.localPlayers
        .map(p => ({ name: p.name, individualScore: Number(p.individualScore) || 0 }))
        .sort((a, b) => b.individualScore - a.individualScore);
    const best = ranking.length ? ranking[0].individualScore : 0;
    const winners = best > 0 ? ranking.filter(p => p.individualScore === best).map(p => p.name) : [];

    activityRewards.awardActivity(io, {
        game: 'tabu',
        activityId: room.__pointsActivitySession?.id,
        roomId,
        rewards: room.players.map(p => ({ player: p.name, points: 5, reason: 'Partida unicelular de Tabú' }))
    });

    io.to('tabu_' + roomId).emit('gameOver', {
        solo: true,
        winner: winners.length === 1 ? 'SOLO' : 'DRAW',
        finalScores: { SOLO: Number(room.turnData.score.SOLO) || 0 },
        winners,
        mvp: ranking
    });
    broadcastRoom(io, roomId);
    scheduleAutoReset(io, roomId, room);
}

function scheduleAutoReset(io, roomId, room) {
    if (room.resetTimer) clearTimeout(room.resetTimer);
    room.resetTimer = setTimeout(() => {
        room.resetTimer = null;
        if (rooms[roomId] === room && room.turnData.status === 'ENDED') {
            performReset(io, roomId);
        }
    }, 10000);
}

const handleSocket = (io, socket) => {
    socket.on('tabu_action', (action) => {
        if (!action || typeof action !== 'object' || Array.isArray(action)) return;
        const roomId = Utils.getSocketGameRoom(socket, 'tabu');
        const room = rooms[roomId];
        if (!room) return socket.emit('tabu_error', 'Sala no encontrada.');

        const me = room.players.find(p => p.socketId === socket.id);
        if (!me) return;

        if (action.type === 'joinTeam') {
            if (isSolo(room)) return;
            if (room.gameInProgress && room.turnData.status !== 'ENDED') return;
            if (!['BLUE', 'RED'].includes(action.team)) return;
            me.team = action.team; 
            broadcastRoom(io, roomId);
        }

        if (me.isAdmin) {
            if (action.type === 'updateSettings') {
                const updates = {};
                if (action.rounds !== undefined) {
                    const rounds = Number(action.rounds);
                    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 20) return;
                    updates.totalRounds = rounds;
                }
                if (action.duration !== undefined) {
                    const duration = Number(action.duration);
                    if (!Number.isInteger(duration) || duration < 15 || duration > 300) return;
                    updates.turnDuration = duration;
                }
                if (action.skips !== undefined) {
                    const skips = Number(action.skips);
                    if (!Number.isInteger(skips) || skips < 0 || skips > 10) return;
                    updates.skipsPerTurn = skips;
                }
                if (action.pauseOn !== undefined) {
                    if (typeof action.pauseOn !== 'boolean') return;
                    updates.pauseBetweenRounds = action.pauseOn;
                }
                Object.assign(room.settings, updates);
                broadcastRoom(io, roomId);
            }

            // Modo de juego: solo en el lobby. Unicelular exige que el anfitrión
            // sea el único unido a la sala (el teléfono que se irá pasando).
            if (action.type === 'setMode') {
                if (room.gameInProgress || !MODES.has(action.mode)) return;
                if (action.mode === 'SOLO' && room.players.length !== 1) {
                    return socket.emit('tabu_error', '📱 El modo unicelular se juega con un solo teléfono: tiene que ser el único unido a la sala.');
                }
                room.settings.mode = action.mode;
                room.turnData.currentTeam = action.mode === 'SOLO' ? 'SOLO' : 'BLUE';
                if (action.mode === 'SOLO' && room.localPlayers.length === 0) {
                    room.localPlayers.push({ id: 'L' + (++room.localSeq), name: me.name.slice(0, 20), individualScore: 0 });
                }
                broadcastRoom(io, roomId);
                Utils.notifyHubRoomsChanged();
                return;
            }

            if (action.type === 'addLocalPlayer') {
                if (!isSolo(room) || room.gameInProgress) return;
                const name = cleanLocalName(action.name);
                if (!name) return socket.emit('tabu_error', 'Escribe un nombre.');
                if (room.localPlayers.length >= MAX_LOCAL_PLAYERS) return socket.emit('tabu_error', `Como mucho ${MAX_LOCAL_PLAYERS} jugadores.`);
                if (room.localPlayers.some(p => p.name.toLowerCase() === name.toLowerCase())) return socket.emit('tabu_error', 'Ese nombre ya está apuntado.');
                room.localPlayers.push({ id: 'L' + (++room.localSeq), name, individualScore: 0 });
                broadcastRoom(io, roomId);
                return;
            }

            if (action.type === 'removeLocalPlayer') {
                if (!isSolo(room) || room.gameInProgress) return;
                room.localPlayers = room.localPlayers.filter(p => p.id !== action.id);
                broadcastRoom(io, roomId);
                return;
            }

            if (action.type === 'randomizeTeams') {
                if (room.gameInProgress || isSolo(room)) return;
                const shuffled = room.players.sort(() => Math.random() - 0.5);
                shuffled.forEach((p, index) => {
                    p.team = (index % 2 === 0) ? 'BLUE' : 'RED';
                });
                broadcastRoom(io, roomId);
            }

            if (action.type === 'kick') {
                handleLeave(action.targetId, roomId, io, true);
            }

            if (action.type === 'start' && isSolo(room)) {
                if (room.isPaused) {
                    room.isPaused = false;
                    startPreTurn(io, roomId);
                    return;
                }
                if (room.gameInProgress) return;
                if (room.localPlayers.length < MIN_LOCAL_PLAYERS) {
                    return socket.emit('tabu_error', `📱 Apunta al menos ${MIN_LOCAL_PLAYERS} jugadores en el teléfono.`);
                }
                activityRewards.beginActivitySession(room, 'tabu', roomId);
                room.turnData.score = { BLUE: 0, RED: 0, SOLO: 0 };
                room.turnData.roundNumber = 1;
                room.turnData.currentTeam = 'SOLO';
                room.turnData.localIndex = -1;
                room.localPlayers.forEach(p => { p.individualScore = 0; });
                room.gameInProgress = true; Utils.notifyHubRoomsChanged();
                room.isPaused = false;
                nextTurn(io, roomId);
                return;
            }

            if (action.type === 'start') {
                const blues = room.players.filter(p => p.team === 'BLUE').length;
                const reds = room.players.filter(p => p.team === 'RED').length;
                if (blues === 0 || reds === 0) {
                    return socket.emit('tabu_error', '⚠ Faltan jugadores.\nDebe haber al menos 1 persona en cada equipo.');
                }

                if (room.isPaused) {
                    room.isPaused = false;
                    room.turnData.status = 'PRE_TURN'; 
                    startPreTurn(io, roomId);
                    broadcastRoom(io, roomId);
                    return;
                }

                activityRewards.beginActivitySession(room, 'tabu', roomId);
                room.turnData.score = { BLUE: 0, RED: 0 };
                room.turnData.roundNumber = 0; 
                room.turnData.currentTeam = 'RED'; 
                room.turnData.teamIndex = { BLUE: 0, RED: 0 };
                room.players.forEach(p => p.individualScore = 0);

                room.gameInProgress = true; Utils.notifyHubRoomsChanged();
                room.isPaused = false;
                nextTurn(io, roomId);
            }

            if (action.type === 'pause') {
                if (!room.gameInProgress) return;
                room.isPaused = !room.isPaused;
                if(!room.isPaused && room.turnData.status === 'PAUSED') {
                    nextTurn(io, roomId);
                }
                broadcastRoom(io, roomId);
            }

            if (action.type === 'reset') {
                performReset(io, roomId);
            }
        }

        // Unicelular: el teléfono (el anfitrión, único unido) marca por quien describe.
        const holdsTurn = isSolo(room) ? me.isAdmin === true : me.id === room.turnData.describerId;
        if (room.gameInProgress && !room.isPaused && room.turnData.status === 'PLAYING' && holdsTurn) {
            if (action.type === 'correct') {
                room.turnData.score[room.turnData.currentTeam]++;
                const scorer = isSolo(room) ? room.localPlayers.find(p => p.id === room.turnData.describerId) : me;
                if (scorer) scorer.individualScore++;
                io.to('tabu_' + roomId).emit('playSound', 'correct');
                pickNewCard(room);
                broadcastRoom(io, roomId);
            }
            if (action.type === 'skip') {
                if (room.turnData.skipsRemaining > 0) {
                    room.turnData.skipsRemaining--;
                    io.to('tabu_' + roomId).emit('playSound', 'skip');
                    pickNewCard(room);
                    broadcastRoom(io, roomId);
                }
            }
            if (action.type === 'taboo') {
                io.to('tabu_' + roomId).emit('playSound', 'wrong');
                nextTurn(io, roomId); 
            }
        }
    });

    socket.on('disconnect', () => {
        const rId = Utils.getSocketGameRoom(socket, 'tabu');
        if (rId && rooms[rId]) {
            const changed = Utils.handleDisconnect(socket.id, rooms[rId].players, () => {
                checkRoomInactivity(rId);
            });
            if (changed) broadcastRoom(io, rId);
        }
    });
};

const handleJoin = (socket, nameRaw, targetRoomId) => {
    if ((!targetRoomId || targetRoomId === 'NEW' || !Object.prototype.hasOwnProperty.call(rooms, targetRoomId)) && !canSocketCreateRoom(socket)) {
        return socket.emit('joinError', '🔒 Solo los usuarios registrados con cuenta verificada pueden crear salas. Inicia sesión o únete a una sala activa.');
    }
    const cleanName = nameRaw.replace(/👑|👤/g, '').trim();
    let room;

    if (!targetRoomId || targetRoomId === 'NEW') {
        if (Object.keys(rooms).length >= 4) return socket.emit('joinError', 'Máximo de salas alcanzado.');
        const newId = Utils.getRandomCapital(Object.keys(rooms));
        room = createRoom(newId);
    } else {
        if (!Utils.isValidRoomId(targetRoomId)) return socket.emit('joinError', 'Código de sala no válido.');
        room = Object.prototype.hasOwnProperty.call(rooms, targetRoomId) ? rooms[targetRoomId] : null;
        if (!room) {
            if (Object.keys(rooms).length < 4) room = createRoom(targetRoomId);
            else return socket.emit('joinError', 'Máximo de salas alcanzado.');
        }
    }

    socket.join('tabu_' + room.id);
    Utils.setSocketGameRoom(socket, 'tabu', room.id);

    const existing = room.players.find(p => p.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) {
        if (!existing.connected) return handleRejoin(socket, existing.id, room.id);
        return socket.emit('joinError', 'Nombre en uso en esta sala.');
    }
    if (isSolo(room)) {
        if (typeof socket.leave === 'function') socket.leave('tabu_' + room.id);
        Utils.setSocketGameRoom(socket, 'tabu', null);
        return socket.emit('joinError', '📱 Esta sala de Tabú es unicelular: se juega con un solo teléfono. Pide que te apunten en él.');
    }

    const basePlayer = Utils.createPlayer(socket.id, cleanName);
    const newPlayer = { ...basePlayer, team: null, individualScore: 0 };
    
    if(room.players.length === 0 || isSocketAdmin(socket)) newPlayer.isAdmin = true;
    
    room.players.push(newPlayer);
    
    socket.emit('joinedSuccess', { playerId: newPlayer.id, name: newPlayer.name, room: 'tabu', roomId: room.id });
    
    checkRoomInactivity(room.id);
    broadcastRoom(socket.server, room.id);
    Utils.notifyHubRoomsChanged();
};

const handleRejoin = (socket, savedId, savedRoomId) => {
    const room = rooms[savedRoomId];
    if (!room) return socket.emit('sessionExpired');

    const p = room.players.find(x => x.id === savedId);
    if (p) {
        if(p.timeout) clearTimeout(p.timeout);
        p.socketId = socket.id;
        p.connected = true;
        
        socket.join('tabu_' + room.id);
        Utils.setSocketGameRoom(socket, 'tabu', room.id);
        
        socket.emit('joinedSuccess', { playerId: savedId, name: p.name, room: 'tabu', roomId: room.id, isRejoin: true });
        
        checkRoomInactivity(room.id);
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
    room.players = room.players.filter(x => x.id !== playerId);
    
    if (wasAdmin && room.players.length > 0) room.players[0].isAdmin = true;
    
    checkRoomInactivity(roomId);

    if (room.players.length === 0) {
        performReset(io, roomId);
    } else {
        broadcastRoom(io, roomId);
    }
};

function forceCloseRoom(io, roomId, reason = 'Un administrador ha cerrado la sala.') {
    const room = rooms[roomId];
    if (!room) return false;
    if (room.turnInterval) clearInterval(room.turnInterval);
    if (room.prepInterval) clearInterval(room.prepInterval);
    if (room.resetTimer) clearTimeout(room.resetTimer);
    room.turnInterval = null;
    room.prepInterval = null;
    room.resetTimer = null;
    if (room.inactivityTimer) clearTimeout(room.inactivityTimer);
    room.players.forEach(p => { if (p.timeout) clearTimeout(p.timeout); });
    if (io) {
        io.to('tabu_' + roomId).emit('roomClosedByAdmin', { game: 'tabu', roomId, message: reason });
        io.in('tabu_' + roomId).socketsLeave('tabu_' + roomId);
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
