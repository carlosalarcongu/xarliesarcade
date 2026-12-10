const Utils = require('./utils');
const DATA = require('./trivial_data');
const activityRewards = require('../lib/activityRewards');

const rooms = {};
let io;

// --- MODELO DE TABLERO "RUEDA DE CARRO" ---
// Total 42 casillas.
// 0 = Centro (Hub)
// 1-36 = Círculo Exterior (6 secciones de 6 casillas)
// Para simplificar la lógica de movimiento en esta versión, mantenemos un grafo circular
// pero visualmente lo pintaremos distinto.
const BOARD_SIZE = 42;
const CAT_ORDER = ['GEO', 'ENT', 'HIS', 'ART', 'CIE', 'DEP'];

function getCategoryForNode(nodeId) {
    if (nodeId % 7 === 0) return 'HUB'; // Casillas de quesito
    // Mapeo cíclico de colores
    return CAT_ORDER[(nodeId % 6)];
}

function calculateMoves(currentPos, steps) {
    // Lógica circular simple (Adelante/Atrás)
    let forward = (currentPos + steps) % BOARD_SIZE;
    let backward = (currentPos - steps);
    if (backward < 0) backward = BOARD_SIZE + backward;
    return [...new Set([forward, backward])];
}

function ensureRoom(socket, roomId) {
    if (!rooms[roomId]) {
        rooms[roomId] = {
            id: roomId,
            phase: 'LOBBY', 
            players: [],
            teams: [], 
            activeTeamIndex: 0,
            usedQuestions: [],
            createdAt: Date.now(),
            gameLog: [], // <--- NUEVO: Historial de la partida
            boardState: {
                dice: null,
                possibleMoves: [],
                currentCard: null,
                failures: 0
            },
            config: { maxErrors: 1 },
            timer: null,
            rollTimer: null
        };
        addTeamToRoom(rooms[roomId], '#e84118', 'Equipo Rojo');
        addTeamToRoom(rooms[roomId], '#00a8ff', 'Equipo Azul');
    }
    
    socket.join('trivial_' + roomId);
    let p = rooms[roomId].players.find(x => x.socketId === socket.id);
    if (!p) {
        p = Utils.createPlayer(socket.id, socket.data.playerName || "Jugador");
        p.isAdmin = rooms[roomId].players.length === 0;
        rooms[roomId].players.push(p);
    } else {
        p.connected = true;
        if (p.timeout) clearTimeout(p.timeout);
        p.timeout = null;
        if (socket.data.playerName) p.name = socket.data.playerName;
    }
    return rooms[roomId];
}

function handleJoin(socket, name, roomId) {
    const safeName = typeof name === 'string' ? name.trim().slice(0, 32) : '';
    if (!safeName) return false;
    const safeRoomId = typeof roomId === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(roomId)
        ? roomId
        : 'TRIVIAL-MAIN';
    Utils.setSocketGameRoom(socket, 'trivial', safeRoomId);
    socket.data.playerName = safeName;
    const room = ensureRoom(socket, safeRoomId);
    broadcast(safeRoomId);
    return room;
}

function addTeamToRoom(room, color, name) {
    const id = 'T' + Date.now() + Math.floor(Math.random()*100);
    room.teams.push({
        id: id, name: name || `Equipo ${room.teams.length + 1}`, color: color,
        members: [], pos: 0, cheeses: [], turn: false
    });
}

function addLog(room, text, type = 'info') {
    const time = new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute:'2-digit' });
    room.gameLog.unshift({ time, text, type }); // Añadir al principio
    if (room.gameLog.length > 50) room.gameLog.pop(); // Limitar historial
}

function broadcast(roomId) {
    const r = rooms[roomId];
    if(!r || !io) return;
    io.to('trivial_' + roomId).emit('trivialUpdate', {
        phase: r.phase,
        teams: r.teams,
        players: r.players,
        board: r.boardState,
        activeTeamId: r.teams[r.activeTeamIndex]?.id,
        result: r.result || null,
        gameLog: r.gameLog, // Enviamos el log
        categories: DATA.CATEGORIES 
    });
}

// --- SOCKET HANDLER ---
const handleSocket = (ioInstance, socket) => {
    if (!io) io = ioInstance;

    socket.on('trivial_action', (action) => {
        if (!action || typeof action !== 'object' || Array.isArray(action)) return;
        const roomId = Utils.getSocketGameRoom(socket, 'trivial');
        const room = rooms[roomId];
        if (!room) return;
        const player = room.players.find(p => p.socketId === socket.id);
        if(!player) return;
        const isAdmin = room.players[0].socketId === socket.id || player.isAdmin;

        // ... (LOBBY ACTIONS: joinTeam, addTeam... IGUAL QUE ANTES) ...
        if (action.type === 'joinTeam' && room.phase === 'LOBBY' && typeof action.teamId === 'string') {
            room.teams.forEach(t => t.members = t.members.filter(m => m.id !== player.id));
            if (action.teamId !== 'SPECTATOR') {
                const target = room.teams.find(t => t.id === action.teamId);
                if (target) target.members.push({ id: player.id, name: player.name });
            }
            broadcast(roomId);
        }
        if (action.type === 'addTeam' && isAdmin) {
            if (room.teams.length >= 6) return;
            const colors = ['#4cd137', '#fbc531', '#9c88ff', '#7f8fa6'];
            addTeamToRoom(room, colors[room.teams.length % colors.length]);
            broadcast(roomId);
        }
        if (action.type === 'startGame' && isAdmin && room.phase === 'LOBBY') {
            if(room.teams.some(t => t.members.length > 0)) {
                activityRewards.beginActivitySession(room, 'trivial', roomId);
                room.result = null;
                room.phase = 'GAME';
                room.activeTeamIndex = 0;
                room.teams[0].turn = true;
                addLog(room, "¡La partida ha comenzado!", "system");
                broadcast(roomId);
            }
        }

        // ... (GAME ACTIONS) ...

        if (action.type === 'rollDice' && room.phase === 'GAME') {
            const activeTeam = room.teams[room.activeTeamIndex];
            const isMember = activeTeam.members.some(m => m.id === player.id);
            if (!isMember && !isAdmin) return;
            if (room.boardState.dice !== null || room.boardState.currentCard !== null) return;

            const result = Math.floor(Math.random() * 6) + 1;
            // Animación
            io.to('trivial_' + roomId).emit('trivialAnim', { type: 'dice', value: result });
            
            if (room.rollTimer) clearTimeout(room.rollTimer);
            room.rollTimer = setTimeout(() => {
                room.rollTimer = null;
                if (rooms[roomId] !== room || room.phase !== 'GAME' || room.boardState.dice !== null) return;
                room.boardState.dice = result;
                room.boardState.possibleMoves = calculateMoves(activeTeam.pos, result);
                broadcast(roomId);
            }, 1500); // Un poco más de tiempo para el shake
        }

        if (action.type === 'moveToken' && room.phase === 'GAME' && room.boardState.currentCard === null) {
            const activeTeam = room.teams[room.activeTeamIndex];
            if (!activeTeam || !Number.isInteger(action.nodeId) || !room.boardState.possibleMoves.includes(action.nodeId)) return;
            
            activeTeam.pos = action.nodeId;
            room.boardState.dice = null;
            room.boardState.possibleMoves = [];
            
            // Selección de categoría
            const catKey = getCategoryForNode(action.nodeId);
            let targetCat = catKey;
            
            // Si es HUB (Quesito), elige una que le falte
            if (catKey === 'HUB') {
                const missing = Object.keys(DATA.CATEGORIES).filter(k => k !== 'HUB' && !activeTeam.cheeses.includes(k));
                targetCat = missing.length > 0 ? missing[Math.floor(Math.random() * missing.length)] : CAT_ORDER[Math.floor(Math.random() * CAT_ORDER.length)];
            }

            // Pregunta
            let pool = DATA.QUESTIONS.filter(q => q.c === targetCat && !room.usedQuestions.includes(q.id));
            if (pool.length === 0) pool = DATA.QUESTIONS.filter(q => q.c === targetCat);
            
            const question = pool[Math.floor(Math.random() * pool.length)];
            if(question) { 
                room.usedQuestions.push(question.id);
                room.boardState.currentCard = {
                    q: question.q,
                    a: question.a,
                    cat: targetCat,
                    isCheese: catKey === 'HUB'
                };
            }
            broadcast(roomId);
        }

        if (action.type === 'validateAnswer' && isAdmin && room.phase === 'GAME' &&
            room.boardState.currentCard && typeof action.correct === 'boolean') {
            const success = action.correct;
            const activeTeam = room.teams[room.activeTeamIndex];
            const card = room.boardState.currentCard;
            const catInfo = DATA.CATEGORIES[card.cat];

            if (success) {
                io.to('trivial_' + roomId).emit('playSound', 'correct');
                room.boardState.failures = 0;
                
                let logMsg = `${activeTeam.name} acertó en ${catInfo.name}.`;
                let type = 'success';

                // Quesito
                if (card.isCheese && !activeTeam.cheeses.includes(card.cat)) {
                    activeTeam.cheeses.push(card.cat);
                    io.to('trivial_' + roomId).emit('playSound', 'cheese_get');
                    logMsg += ` ¡Y consiguió el quesito! 🧀`;
                    type = 'cheese';
                }
                addLog(room, logMsg, type);

                if (activeTeam.cheeses.length >= 6) {
                    const winningIds = new Set(
                        (activeTeam.members || []).map(m => String(m.id))
                    );
                    const allMembers = room.teams.flatMap(t => t.members || []);

                    activityRewards.awardActivity(io, {
                        game: 'trivial',
                        activityId: room.__pointsActivitySession?.id,
                        roomId,
                        rewards: allMembers.map(m => {
                            const won = winningIds.has(String(m.id));
                            return {
                                player: m.name,
                                points: 5 + (won ? 5 : 0),
                                reason: won
                                    ? 'Participación y victoria'
                                    : 'Participación'
                            };
                        })
                    });

                    room.phase = 'PODIUM';
                    room.result = { winnerTeamId: activeTeam.id, reason: 'six' };
                    addLog(room, `🏆 ${activeTeam.name} HA GANADO LA PARTIDA 🏆`, 'gold');
                    broadcast(roomId);
                    room.timer = setTimeout(() => {
                        room.phase = 'LOBBY';
                        room.teams.forEach(t => { t.cheeses = []; t.pos = 0; });
                        broadcast(roomId);
                    }, 30000);
                    return;
                }
                room.boardState.currentCard = null;
            } else {
                io.to('trivial_' + roomId).emit('playSound', 'wrong');
                addLog(room, `${activeTeam.name} falló en ${catInfo.name}.`, 'error');
                room.boardState.failures++;
                
                if (room.boardState.failures >= room.config.maxErrors) {
                    addLog(room, `Cambio de turno.`, 'info');
                    nextTurn(room);
                } else {
                    room.boardState.currentCard = null;
                }
            }
            room.boardState.currentCard = null;
            broadcast(roomId);
        }

        if (action.type === 'admin_nextTurn' && isAdmin && room.phase === 'GAME') {
            addLog(room, "Admin forzó el cambio de turno.", "info");
            nextTurn(room);
            broadcast(roomId);
        }
        
        // El anfitrión acaba antes de tiempo: gana el equipo con más quesitos
        // (si hay empate en cabeza, no hay ganador).
        if (action.type === 'admin_endGame' && isAdmin && room.phase === 'GAME') {
            if (room.rollTimer) clearTimeout(room.rollTimer);
            room.rollTimer = null;
            const playing = room.teams.filter(t => (t.members || []).length > 0);
            const best = Math.max(0, ...playing.map(t => (t.cheeses || []).length));
            const leaders = playing.filter(t => (t.cheeses || []).length === best);
            room.result = { winnerTeamId: leaders.length === 1 && best > 0 ? leaders[0].id : null, reason: 'host' };
            addLog(room, room.result.winnerTeamId ? `🏁 Partida terminada por el anfitrión: gana ${leaders[0].name}.` : '🏁 Partida terminada por el anfitrión: empate.', 'gold');
            room.phase = 'PODIUM';
            broadcast(roomId);
        }
        if (action.type === 'admin_backToLobby' && isAdmin) {
            room.result = null;
            if (room.rollTimer) clearTimeout(room.rollTimer);
            if (room.timer) clearTimeout(room.timer);
            room.rollTimer = null;
            room.timer = null;
            room.phase = 'LOBBY';
            broadcast(roomId);
        }
    });

    socket.on('disconnect', () => {
        const rId = Utils.getSocketGameRoom(socket, 'trivial');
        if (rooms[rId]) {
            Utils.handleDisconnect(socket.id, rooms[rId].players, () => {
                if(rooms[rId].players.length === 0) { delete rooms[rId]; Utils.notifyHubRoomsChanged(); }
            });
            broadcast(rId);
        }
    });
};

function nextTurn(room) {
    if (room.rollTimer) clearTimeout(room.rollTimer);
    room.rollTimer = null;
    room.teams[room.activeTeamIndex].turn = false;
    room.activeTeamIndex = (room.activeTeamIndex + 1) % room.teams.length;
    const nextTeam = room.teams[room.activeTeamIndex];
    nextTeam.turn = true;
    room.boardState.dice = null;
    room.boardState.currentCard = null;
    room.boardState.possibleMoves = [];
    room.boardState.failures = 0;
}

function forceCloseRoom(ioArg, roomId, reason = 'Un administrador ha cerrado la sala.') {
    const room = rooms[roomId];
    if (!room) return false;
    if (room.rollTimer) clearTimeout(room.rollTimer);
    if (room.timer) clearTimeout(room.timer);
    const targetIo = ioArg || io;
    if (targetIo) {
        targetIo.to('trivial_' + roomId).emit('roomClosedByAdmin', { game: 'trivial', roomId, message: reason });
        targetIo.in('trivial_' + roomId).socketsLeave('trivial_' + roomId);
    }
    delete rooms[roomId];
    Utils.notifyHubRoomsChanged();
    return true;
}

function getRooms() {
    return Object.values(rooms).map(room => {
        const connected = room.players.filter(player => player && player.connected !== false);
        return {
            id: room.id,
            state: room.phase,
            players: connected.length,
            playerNames: connected.map(p => p.name),
            createdAt: room.createdAt || (room.createdAt = Date.now())
        };
    });
}

module.exports = { init: (i) => { io = i; }, handleSocket, handleJoin, forceCloseRoom, getRooms };
