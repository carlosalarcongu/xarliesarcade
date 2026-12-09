// games/mus.js
const path = require('path');
const Database = require('better-sqlite3');
const db = new Database(path.join(__dirname, '../arcade.db'));
let musIo = null;
const { ADMIN_USERNAMES, isSocketAdmin } = require('../lib/socketAuthorization');
const activityRewards = require('../lib/activityRewards');
db.prepare('CREATE TABLE IF NOT EXISTS habitual_users (username TEXT PRIMARY KEY, granted_at TEXT)').run();

// Los datos de Mus solo van a quien puede verlos (Admin, Whitelist o
// Habitual), nunca a todos los conectados.
function canViewMusData(socket) {
    if (!socket?.data) return false;
    if (isSocketAdmin(socket) || socket.data.isMusWhitelisted === true || socket.data.isHabitual === true) return true;
    const user = typeof socket.data.authenticatedUsername === 'string' ? socket.data.authenticatedUsername : '';
    if (!user) return false;
    try {
        return Boolean(
            db.prepare('SELECT 1 FROM mus_whitelist WHERE LOWER(TRIM(username)) = ?').get(user) ||
            db.prepare('SELECT 1 FROM habitual_users WHERE LOWER(TRIM(username)) = ?').get(user)
        );
    } catch (_) {
        return false;
    }
}

function emitMusData(io, data) {
    const sockets = io?.sockets?.sockets;
    if (!sockets || typeof sockets.values !== 'function') return;
    for (const s of sockets.values()) {
        if (canViewMusData(s)) s.emit('mus_data', data);
    }
}

// Asegurar que la tabla tiene las columnas de torneo
try {
    const cols = db.prepare(`PRAGMA table_info(mus_rooms)`).all();
    if (!cols.find(c => c.name === 'isTournament')) db.prepare(`ALTER TABLE mus_rooms ADD COLUMN isTournament INTEGER DEFAULT 0`).run();
    if (!cols.find(c => c.name === 'tournamentState')) db.prepare(`ALTER TABLE mus_rooms ADD COLUMN tournamentState TEXT`).run();
} catch (e) {}

try {
    db.prepare(
        "CREATE TABLE IF NOT EXISTS mus_situations (" +
        "id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, " +
        "manoIndex INTEGER DEFAULT 0, eightKings INTEGER DEFAULT 1, handsJson TEXT, " +
        "chicos1 INTEGER DEFAULT 0, chicos2 INTEGER DEFAULT 0, tantos1 INTEGER DEFAULT 0, tantos2 INTEGER DEFAULT 0, " +
        "lance TEXT, betAction TEXT, resultText TEXT, notes TEXT, analysisJson TEXT, createdAt TEXT, addedBy TEXT)"
    ).run();
} catch (e) {}

try {
    db.prepare(
        "CREATE TABLE IF NOT EXISTS mus_pending_matches (" +
        "id TEXT PRIMARY KEY, roomId TEXT, p1 TEXT, p2 TEXT, p3 TEXT, p4 TEXT, " +
        "s1 INTEGER, s2 INTEGER, date TEXT, addedBy TEXT, tourneyMatchId TEXT)"
    ).run();
} catch (e) {}

const getFullMusData = () => {
    const rooms = db.prepare('SELECT name, isTournament, tournamentState FROM mus_rooms').all();
    // Parseamos el JSON para que el Frontend lo reciba como un objeto y pueda leer la lista de "players"
    const parsedRooms = rooms.map(r => ({
        name: r.name,
        isTournament: r.isTournament,
        state: r.tournamentState ? JSON.parse(r.tournamentState) : { players: [] } 
    }));

    return {
        rooms: parsedRooms,
        players: db.prepare('SELECT name FROM mus_players ORDER BY name').all().map(p => p.name),
        matches: db.prepare('SELECT * FROM mus_matches').all(),
        pendingMatches: (() => {
            try { return db.prepare('SELECT * FROM mus_pending_matches ORDER BY id DESC').all(); }
            catch (e) { return []; }
        })(),
        situations: (() => {
            try { return db.prepare('SELECT * FROM mus_situations ORDER BY id DESC LIMIT 100').all(); }
            catch (e) { return []; }
        })()
    };
};

// Generador de Grupos (Algoritmo Round Robin)
function generateGroups(pairs, numGroups, matchesPerRival) {
    let groups = {};
    for(let i=0; i<numGroups; i++) groups[`${i+1}`] = { pairs: [], matches: [], standings: [] };
    
    // Repartir parejas
    pairs.forEach((p, i) => {
        const gName = `${(i % numGroups) + 1}`;
        groups[gName].pairs.push(p);
        groups[gName].standings.push({ pair: p, pts: 0, w: 0, l: 0, diff: 0 });
    });

    let currentMatchId = 1;
    Object.keys(groups).forEach(gName => {
        const gPairs = groups[gName].pairs;
        // Si es impar, añadimos BYE para facilitar el round robin
        const workPairs = gPairs.length % 2 !== 0 ? [...gPairs, 'BYE'] : [...gPairs];
        const n = workPairs.length;
        
        for (let round = 0; round < (n - 1); round++) {
            for (let i = 0; i < n / 2; i++) {
                const p1 = workPairs[i];
                const p2 = workPairs[n - 1 - i];
                if (p1 !== 'BYE' && p2 !== 'BYE') {
                    for(let k=0; k<matchesPerRival; k++) {
                        groups[gName].matches.push({ id: `G${gName}_${currentMatchId++}`, round: round+1, p1, p2, s1: 0, s2: 0, winner: null });
                    }
                }
            }
            workPairs.splice(1, 0, workPairs.pop()); // Rotación Round Robin
        }
    });
    return groups;
}

// Generador de Grupos desde Asignación Manual
function generateGroupsFromAssignment(pairsPerGroup, matchesPerRival) {
    let groups = {};
    Object.keys(pairsPerGroup).forEach(gName => {
        const pairs = pairsPerGroup[gName];
        groups[gName] = { pairs: [], matches: [], standings: [] };
        
        pairs.forEach(p => {
            groups[gName].pairs.push(p);
            groups[gName].standings.push({ pair: p, pts: 0, w: 0, l: 0, diff: 0 });
        });
    });

    let currentMatchId = 1;
    Object.keys(groups).forEach(gName => {
        const gPairs = groups[gName].pairs;
        const workPairs = gPairs.length % 2 !== 0 ? [...gPairs, 'BYE'] : [...gPairs];
        const n = workPairs.length;
        
        for (let round = 0; round < (n - 1); round++) {
            for (let i = 0; i < n / 2; i++) {
                const p1 = workPairs[i];
                const p2 = workPairs[n - 1 - i];
                if (p1 !== 'BYE' && p2 !== 'BYE') {
                    for(let k=0; k<matchesPerRival; k++) {
                        groups[gName].matches.push({ id: `G${gName}_${currentMatchId++}`, round: round+1, p1, p2, s1: 0, s2: 0, winner: null });
                    }
                }
            }
            workPairs.splice(1, 0, workPairs.pop());
        }
    });
    return groups;
}

// Generador de Eliminatorias con Repesca Automática (Potencia de 2)
function generateBracket(pairs, randomize) {
    let players = [...pairs];
    if (randomize) players.sort(() => Math.random() - 0.5); 
    
    let nextP2 = 2; while (nextP2 < players.length) nextP2 *= 2;
    const numByes = nextP2 - players.length;

    let byes = [];
    for(let i=0; i<numByes; i++) byes.push(players.pop());

    let rounds = []; let matchId = 1;
    let round1 = { matches: [] };
    
    for (let i = 0; i < players.length; i+=2) {
        round1.matches.push({ id: `B_${matchId++}`, p1: players[i], p2: players[i+1], winner: null, nextMatchId: null });
    }
    rounds.push(round1);

    let allPending = [...round1.matches.map(m => m.id), ...byes.map(b => `BYE_${b}`)];
    
    while (allPending.length > 1) {
        let newRound = { matches: [] };
        let nextFeeders = [];
        const isFinal = allPending.length === 2;
        const isSemi = allPending.length === 4;

        for (let i = 0; i < allPending.length; i += 2) {
            const f1 = allPending[i]; const f2 = allPending[i+1];
            const match = {
                id: `B_${matchId++}`, isFinal, isSemi,
                p1: typeof f1 === 'string' && f1.startsWith('BYE_') ? f1.split('_')[1] : '???',
                p2: typeof f2 === 'string' && f2.startsWith('BYE_') ? f2.split('_')[1] : '???',
                winner: null, nextMatchId: null
            };

            if (typeof f1 === 'string' && !f1.startsWith('BYE_')) { const prev = rounds.flatMap(r=>r.matches).find(m=>m.id===f1); if(prev) prev.nextMatchId = match.id; }
            if (typeof f2 === 'string' && !f2.startsWith('BYE_')) { const prev = rounds.flatMap(r=>r.matches).find(m=>m.id===f2); if(prev) prev.nextMatchId = match.id; }

            newRound.matches.push(match);
            nextFeeders.push(match.id);
        }
        rounds.push(newRound);
        allPending = nextFeeders;
    }

    return { rounds, champion: null };
}

function recalculateBracketFromResults(bracket) {
    if (!bracket || !bracket.rounds) return;
    const allMatches = bracket.rounds.flatMap(r => r.matches || []);
    const matchById = new Map(allMatches.map(m => [m.id, m]));

    // Preparar la relación padres -> hijo
    const childFeeds = {};
    allMatches.forEach(match => {
        if (match.nextMatchId) {
            childFeeds[match.nextMatchId] = childFeeds[match.nextMatchId] || [];
            childFeeds[match.nextMatchId].push(match.id);
        }
    });

    // Ronda 1: recalculamos ganador según puntuaciones (quedan igual participantes)
    if (bracket.rounds[0] && bracket.rounds[0].matches) {
        bracket.rounds[0].matches.forEach(match => {
            if (match.p1 && match.p2 && match.p1 !== '???' && match.p2 !== '???' && Number.isFinite(match.s1) && Number.isFinite(match.s2) && match.s1 !== match.s2) {
                match.winner = match.s1 > match.s2 ? match.p1 : match.p2;
            } else {
                match.winner = null;
            }
        });
    }

    // Rondas siguientes: establecer participantes en función de ganadores previos
    for (let ri = 1; ri < bracket.rounds.length; ri++) {
        const round = bracket.rounds[ri];
        round.matches.forEach(match => {
            const parents = childFeeds[match.id] || [];
            const parent1 = matchById.get(parents[0]);
            const parent2 = matchById.get(parents[1]);

            const expectedP1 = parent1 && parent1.winner ? parent1.winner : '???';
            const expectedP2 = parent2 && parent2.winner ? parent2.winner : '???';

            const participantsChanged = match.p1 !== expectedP1 || match.p2 !== expectedP2;
            match.p1 = expectedP1;
            match.p2 = expectedP2;

            if (participantsChanged) {
                match.s1 = 0;
                match.s2 = 0;
                match.winner = null;
            }

            if (match.p1 !== '???' && match.p2 !== '???' && Number.isFinite(match.s1) && Number.isFinite(match.s2) && match.s1 !== match.s2) {
                match.winner = match.s1 > match.s2 ? match.p1 : match.p2;
            } else {
                match.winner = null;
            }
        });
    }

    const finalRound = bracket.rounds[bracket.rounds.length - 1];
    if (finalRound && finalRound.matches) {
        const finalMatch = finalRound.matches.find(m => m.winner);
        bracket.champion = finalMatch ? finalMatch.winner : null;
    } else {
        bracket.champion = null;
    }
}

function insertConfirmedMusMatch(m) {
    const id = String(m.id || Date.now());
    const dateStr = m.date || new Date().toISOString();
    const s1 = Number(m.s1);
    const s2 = Number(m.s2);
    const winnerPair = s1 > s2 ? [m.p1, m.p2].sort().join(' y ') : [m.p3, m.p4].sort().join(' y ');

    db.prepare('INSERT INTO mus_matches (id, roomId, p1, p2, p3, p4, s1, s2, date, addedBy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, m.roomId, m.p1, m.p2, m.p3, m.p4, s1, s2, dateStr, m.addedBy || '');

    const musWinners = s1 === s2
        ? []
        : (s1 > s2 ? [m.p1, m.p2] : [m.p3, m.p4]);

    const winnerSet = new Set(
        musWinners.map(player => String(player).trim().toLowerCase())
    );

    activityRewards.awardActivity(musIo, {
        game: 'mus',
        roomId: m.roomId,
        activityId: 'match:' + id,
        rewards: [m.p1, m.p2, m.p3, m.p4].map(player => {
            const won = winnerSet.has(String(player).trim().toLowerCase());
            return {
                player,
                points: 5 + (won ? 5 : 0),
                reason: won
                    ? 'Participación y victoria en Mus'
                    : 'Participación en Mus'
            };
        })
    });

    if (m.tourneyMatchId) {
        const rData = db.prepare('SELECT tournamentState FROM mus_rooms WHERE name = ? AND isTournament = 1').get(m.roomId);
        if (rData) {
            let state = JSON.parse(rData.tournamentState);
            let updated = false;

            if (state.phase === 'GROUPS') {
                Object.values(state.groups).forEach(g => {
                    const tMatch = g.matches.find(x => x.id === m.tourneyMatchId);
                    if (tMatch && !tMatch.winner) {
                        tMatch.s1 = s1; tMatch.s2 = s2; tMatch.winner = winnerPair;
                        const stW = g.standings.find(x => x.pair === winnerPair);
                        const stL = g.standings.find(x => x.pair === (winnerPair === tMatch.p1 ? tMatch.p2 : tMatch.p1));
                        if (stW) { stW.pts += 3; stW.w++; stW.diff += Math.abs(s1 - s2); }
                        if (stL) { stL.l++; stL.diff -= Math.abs(s1 - s2); }
                        updated = true;
                    }
                });
            } else if (state.phase === 'BRACKET') {
                state.bracket.rounds.forEach(r => {
                    const tMatch = r.matches.find(x => x.id === m.tourneyMatchId);
                    if (tMatch && !tMatch.winner) {
                        tMatch.winner = winnerPair;
                        tMatch.s1 = s1;
                        tMatch.s2 = s2;

                        if (tMatch.nextMatchId) {
                            state.bracket.rounds.forEach(r2 => {
                                const nextM = r2.matches.find(x => x.id === tMatch.nextMatchId);
                                if (nextM) { if (nextM.p1 === '???') nextM.p1 = winnerPair; else nextM.p2 = winnerPair; }
                            });
                        } else if (tMatch.isFinal) {
                            state.bracket.champion = winnerPair;
                        }
                        updated = true;
                    }
                });
            }

            if (updated) db.prepare('UPDATE mus_rooms SET tournamentState = ? WHERE name = ?').run(JSON.stringify(state), m.roomId);
        }
    }

    [m.p1, m.p2, m.p3, m.p4].forEach(p => {
        db.prepare('INSERT OR IGNORE INTO mus_players (name) VALUES (?)').run(p);

        const roomData = db.prepare('SELECT tournamentState FROM mus_rooms WHERE name = ?').get(m.roomId);
        if (roomData) {
            let state = roomData.tournamentState ? JSON.parse(roomData.tournamentState) : { players: [] };
            if (!state.players) state.players = [];
            if (!state.players.includes(p)) {
                state.players.push(p);
                db.prepare('UPDATE mus_rooms SET tournamentState = ? WHERE name = ?').run(JSON.stringify(state), m.roomId);
            }
        }
    });
}

module.exports = {
    canViewMusData,
    init: (io) => {},
    handleSocket: (io, socket) => {
        musIo = io;
        socket.on('mus_action', (action, callback) => {
            if (!action || typeof action !== 'object' || Array.isArray(action)) return;
            const authenticatedUser = socket.data?.authenticatedUsername || '';
            const reqUser = typeof action.user === 'string' ? action.user.trim().toLowerCase() : '';
            const isAdmin = isSocketAdmin(socket);
            const isWhitelistedMusUser = Boolean(
                isAdmin ||
                socket.data?.isMusWhitelisted === true ||
                (authenticatedUser && db.prepare('SELECT 1 FROM mus_whitelist WHERE LOWER(TRIM(username)) = ?').get(authenticatedUser))
            );

            // Habitual: solo consulta (getData); escribir requiere Whitelist.
            const isHabitualViewer = Boolean(
                authenticatedUser && (socket.data?.isHabitual === true ||
                    db.prepare('SELECT 1 FROM habitual_users WHERE LOWER(TRIM(username)) = ?').get(authenticatedUser))
            );
            const canReadOnly = isHabitualViewer && action.type === 'getData';
            if (socket?.data?.enforceRegisteredRoomCreation && !isAdmin && !isWhitelistedMusUser && !canReadOnly) {
                const deniedMsg = isHabitualViewer
                    ? '🔒 Con el rango Habitual puedes consultar las estadísticas de Mus, pero no modificarlas.'
                    : '🔒 Acceso restringido: necesitas rango Habitual (consulta) o Whitelist para usar Mus.';
                if (typeof callback === 'function') callback({ success: false, error: deniedMsg });
                else socket.emit('mus_msg', deniedMsg);
                return;
            }

            if (action.type === 'getData') {
                socket.emit('mus_data', getFullMusData());
            }

            if (action.type === 'addRoom') {
                const reply = (result) => {
                    if (typeof callback === 'function') callback(result);
                    else if (!result.success) socket.emit('mus_msg', result.error);
                };

                if (!isAdmin && !isWhitelistedMusUser) {
                    return reply({
                        success: false,
                        error: 'No tienes permisos para crear salas de Mus. Comprueba que tu sesión está autenticada y tu usuario figura en la whitelist.'
                    });
                }

                if (typeof action.value !== 'string') {
                    return reply({ success: false, error: 'El nombre de la sala no es válido.' });
                }

                const r = action.value.trim();
                if (!r || r.length > 100) {
                    return reply({ success: false, error: 'El nombre debe tener entre 1 y 100 caracteres.' });
                }

                try {
                    const existing = db.prepare(
                        'SELECT name FROM mus_rooms WHERE name = ? COLLATE NOCASE'
                    ).get(r);

                    if (existing) {
                        return reply({
                            success: false,
                            error: 'Ya existe una sala con ese nombre: ' + existing.name
                        });
                    }

                    const isT = action.isTournament ? 1 : 0;
                    const state = JSON.stringify({
                        config: action.config || {},
                        description: typeof action.description === 'string' ? action.description.slice(0, 1000) : '',
                        players: [],
                        pairs: [],
                        phase: 'REGISTRATION',
                        groups: {},
                        bracket: {},
                        groupAssignments: {}
                    });

                    const inserted = db.prepare(
                        'INSERT INTO mus_rooms (name, isTournament, tournamentState) VALUES (?, ?, ?)'
                    ).run(r, isT, state);

                    if (inserted.changes !== 1) {
                        return reply({ success: false, error: 'La base de datos no confirmó la creación de la sala.' });
                    }

                    const fullData = getFullMusData();
                    emitMusData(io, fullData);

                    console.log(`[Mus] Sala creada: ${r} por ${authenticatedUser}`);
                    reply({ success: true, name: r });
                } catch (error) {
                    console.error('[Mus] Error creando sala:', error);
                    reply({
                        success: false,
                        error: error.code === 'SQLITE_CONSTRAINT_UNIQUE'
                            ? 'Ya existe una sala con ese nombre.'
                            : 'Error de base de datos al crear la sala: ' + (error.message || 'error desconocido')
                    });
                }
            }

            if (action.type === 'addPlayerToRoom') {
                // Función global (no solo para torneos) para inscribir un usuario en una sala
                const roomName = action.room;
                const playerName = action.value;
                const roomData = db.prepare('SELECT tournamentState FROM mus_rooms WHERE name = ?').get(roomName);
                
                if (roomData) {
                    let state = roomData.tournamentState ? JSON.parse(roomData.tournamentState) : { players: [] };
                    if (!state.players) state.players = [];
                    if (!state.players.includes(playerName)) {
                        state.players.push(playerName);
                        db.prepare('UPDATE mus_rooms SET tournamentState = ? WHERE name = ?').run(JSON.stringify(state), roomName);
                        // También lo guardamos en la tabla global histórica
                        db.prepare('INSERT OR IGNORE INTO mus_players (name) VALUES (?)').run(playerName);
                        emitMusData(io, getFullMusData());
                    }
                }
            }

            // Alta explícita de jugadores existentes o nuevos en una sala.
            if (action.type === 'addExistingPlayerToRoom' ||
                action.type === 'createPlayerAndAddToRoom') {
                const reply = result => {
                    if (typeof callback === 'function') callback(result);
                    else if (!result.success) socket.emit('mus_msg', result.error);
                };

                const roomName = typeof action.room === 'string' ? action.room.trim() : '';
                const rawName = typeof action.value === 'string' ? action.value.trim() : '';
                const normalized = value => String(value || '')
                    .trim().toLowerCase()
                    .normalize('NFD')
                    .replace(/[\\u0300-\\u036f]/g, '')
                    .replace(/\\s+/g, ' ');

                if (!roomName || !rawName || rawName.length > 80) {
                    return reply({ success: false, error: 'Sala o nombre de jugador no válido.' });
                }

                try {
                    const roomData = db.prepare(
                        'SELECT tournamentState FROM mus_rooms WHERE name = ?'
                    ).get(roomName);

                    if (!roomData) {
                        return reply({ success: false, error: 'La sala seleccionada ya no existe.' });
                    }

                    const allPlayers = db.prepare(
                        'SELECT name FROM mus_players ORDER BY name COLLATE NOCASE'
                    ).all().map(row => row.name);

                    const matchingPlayer = allPlayers.find(
                        player => normalized(player) === normalized(rawName)
                    );

                    let canonicalName;

                    if (action.type === 'addExistingPlayerToRoom') {
                        if (!matchingPlayer) {
                            return reply({
                                success: false,
                                error: 'Ese jugador ya no está en el catálogo. Actualiza la lista o créalo como nuevo.'
                            });
                        }
                        canonicalName = matchingPlayer;
                    } else {
                        if (matchingPlayer) {
                            return reply({
                                success: false,
                                error: 'Ya existe el jugador "' + matchingPlayer + '". Utiliza "Añadir existente".'
                            });
                        }

                        canonicalName = rawName.replace(/\\s+/g, ' ');
                    }

                    let state;
                    try {
                        state = roomData.tournamentState
                            ? JSON.parse(roomData.tournamentState)
                            : { players: [] };
                    } catch (_) {
                        return reply({ success: false, error: 'El estado de la sala no se puede interpretar.' });
                    }

                    if (!state || typeof state !== 'object' || Array.isArray(state)) state = {};
                    if (!Array.isArray(state.players)) state.players = [];

                    if (state.players.some(player => normalized(player) === normalized(canonicalName))) {
                        return reply({
                            success: false,
                            error: '"' + canonicalName + '" ya está inscrito en esta sala.'
                        });
                    }

                    const addPlayer = db.transaction(() => {
                        if (action.type === 'createPlayerAndAddToRoom') {
                            db.prepare('INSERT INTO mus_players (name) VALUES (?)').run(canonicalName);
                        }

                        state.players.push(canonicalName);
                        db.prepare(
                            'UPDATE mus_rooms SET tournamentState = ? WHERE name = ?'
                        ).run(JSON.stringify(state), roomName);
                    });

                    addPlayer();

                    emitMusData(io, getFullMusData());
                    console.log(
                        `[Mus] Jugador ${action.type === 'createPlayerAndAddToRoom' ? 'creado' : 'añadido'}: ${canonicalName} en ${roomName}`
                    );
                    reply({ success: true, name: canonicalName, room: roomName });
                } catch (error) {
                    console.error('[Mus] Error gestionando jugador:', error);
                    reply({
                        success: false,
                        error: error.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
                               error.code === 'SQLITE_CONSTRAINT_UNIQUE'
                            ? 'Ese jugador ya existe. Selecciónalo en la pestaña de jugadores existentes.'
                            : 'No se pudo guardar el jugador: ' + (error.message || 'error desconocido')
                    });
                }
            }

            // ACCIONES ESPECÍFICAS DEL TORNEO
            if (action.type === 'tourneyAction') {
                if (!isAdmin) return socket.emit('mus_msg', `${reqUser}  Solo un administrador puede controlar el torneo.`);
                const roomData = db.prepare('SELECT tournamentState FROM mus_rooms WHERE name = ? AND isTournament = 1').get(action.room);
                if (!roomData) return;
                
                let state = JSON.parse(roomData.tournamentState);

                if (action.actionType === 'addPlayer') {
                    if (action.value && !state.players.includes(action.value)) state.players.push(action.value);
                } 
                else if (action.actionType === 'addPlayers') {
                    if (Array.isArray(action.value)) {
                        action.value.forEach(p => {
                            if (p && !state.players.includes(p)) {
                                state.players.push(p);
                            }
                        });
                    }
                }
                else if (action.actionType === 'removePlayer') {
                    state.players = state.players.filter(p => p !== action.value);
                }
                else if (action.actionType === 'start') {
                    if (state.players.length < 4) return socket.emit('mus_msg', 'Se necesitan al menos 4 jugadores (2 parejas).');

                    // Emparejamiento
                    let players = [...state.players];
                    if (state.config.randomizePairs) players.sort(() => Math.random() - 0.5);

                    state.pairs = [];
                    for(let i=0; i<players.length; i+=2) {
                        if(players[i+1]) state.pairs.push([players[i], players[i+1]].sort().join(' y '));
                    }

                    if (state.config.randomizePairs) {
                        // No se pueden editar parejas cuando son aleatorias
                        if (state.config.format === 'GROUPS') {
                        if (state.config.randomizeBracket) {
                            // Grupos automáticos aleatorios (reparto mitad/mitad si hay numGroups)
                            const numGroups = Math.max(2, parseInt(state.config.numGroups) || 2);
                            const shuffledPairs = [...state.pairs].sort(() => Math.random() - 0.5);
                            const groupsSetup = {};
                            for (let i = 0; i < numGroups; i++) groupsSetup[String(i + 1)] = [];
                            shuffledPairs.forEach((pair, idx) => {
                                const g = String((idx % numGroups) + 1);
                                groupsSetup[g].push(pair);
                            });
                            state.groups = generateGroupsFromAssignment(groupsSetup, state.config.matchesPerRival || 1);
                            state.phase = 'GROUPS';
                        } else {
                            state.phase = 'GROUP_ASSIGNMENT';
                            state.groupAssignments = {};
                            state.pairs.forEach(p => { state.groupAssignments[p] = null; });
                        }
                    } else {
                        // Eliminatorias directas
                        state.bracket = generateBracket(state.pairs, state.config.randomizeBracket);
                        state.phase = 'BRACKET';
                    }
                    } else {
                        // Manual: se ajustan las parejas en PAIR_ASSIGNMENT
                        state.phase = 'PAIR_ASSIGNMENT';
                    }
                }
                else if (action.actionType === 'advanceToBracket') {
                    // Coger a los 2 mejores de cada grupo para hacer el Bracket Final
                    let advancingPairs = [];
                    Object.values(state.groups).forEach(g => {
                        const sorted = [...g.standings].sort((a,b) => b.pts !== a.pts ? b.pts - a.pts : b.diff - a.diff);
                        if(sorted[0]) advancingPairs.push(sorted[0].pair);
                        if(sorted[1]) advancingPairs.push(sorted[1].pair);
                    });
                    
                    // Aplicar método de avance
                    const method = state.config.advanceMethod || 'ORDER';
                    if (method === 'RANDOM') {
                        advancingPairs.sort(() => Math.random() - 0.5);
                    } else if (method === 'ORDER') {
                        // Ya está ordenado por grupos, pero para 2 grupos: A1 vs B2, A2 vs B1
                        if (Object.keys(state.groups).length === 2) {
                            const groups = Object.values(state.groups);
                            const a = groups[0].standings.slice(0, 2).map(s => s.pair);
                            const b = groups[1].standings.slice(0, 2).map(s => s.pair);
                            advancingPairs = [a[0], b[1], a[1], b[0]];
                        }
                    } // MANUAL: dejar como está, admin puede modificar después
                    
                    state.phase = 'BRACKET';
                    state.bracket = generateBracket(advancingPairs, state.config.randomizeBracket);
                }
                else if (action.actionType === 'setDescription') {
                    state.description = action.value || '';
                }
                else if (action.actionType === 'updatePairs') {
                    state.pairs = action.pairs || [];
                    // re-generate groups
                    const matchesPerRival = state.config.matchesPerRival || 1;
                    state.groups = generateGroups(state.pairs, state.config.numGroups, matchesPerRival);
                    // reset subsequent
                    state.groupAssignments = {};
                    state.bracket = {};
                    state.phase = 'GROUPS';
                }
                else if (action.actionType === 'proceedToGroupAssignment') {
                    if (state.config.format === 'GROUPS') {
                        if (state.config.randomizeBracket) {
                            const numGroups = Math.max(2, parseInt(state.config.numGroups) || 2);
                            const shuffledPairs = [...state.pairs].sort(() => Math.random() - 0.5);
                            const groupsSetup = {};
                            for (let i = 0; i < numGroups; i++) groupsSetup[String(i + 1)] = [];
                            shuffledPairs.forEach((pair, idx) => {
                                const g = String((idx % numGroups) + 1);
                                groupsSetup[g].push(pair);
                            });
                            state.groups = generateGroupsFromAssignment(groupsSetup, state.config.matchesPerRival || 1);
                            state.phase = 'GROUPS';
                        } else {
                            state.phase = 'GROUP_ASSIGNMENT';
                            state.groupAssignments = {};
                            state.pairs.forEach(p => { state.groupAssignments[p] = null; });
                        }
                    } else {
                        state.phase = 'BRACKET';
                        state.bracket = generateBracket(state.pairs, state.config.randomizeBracket);
                    }
                }
                else if (action.actionType === 'assignPairToGroup') {
                    state.groupAssignments[action.pair] = action.group;
                }
                else if (action.actionType === 'updateGroupAssignments') {
                    state.groupAssignments = action.value || {};
                    // generate groups from assignment
                    let newPairsPerGroup = {};
                    Object.keys(state.groupAssignments).forEach(pair => {
                        const g = state.groupAssignments[pair];
                        if (!newPairsPerGroup[g]) newPairsPerGroup[g] = [];
                        newPairsPerGroup[g].push(pair);
                    });
                    state.groups = generateGroupsFromAssignment(newPairsPerGroup, state.config.matchesPerRival || 1);
                    state.phase = 'GROUPS';
                }
                else if (action.actionType === 'updateBracketMatchup') {
                    const { matchId, p1, p2 } = action.value || {};
                    if (state.bracket && state.bracket.rounds) {
                        let found = false;
                        state.bracket.rounds.forEach(r => {
                            r.matches.forEach(m => {
                                if (m.id === matchId) {
                                    found = true;
                                    m.p1 = p1 || m.p1;
                                    m.p2 = p2 || m.p2;
                                    m.s1 = 0;
                                    m.s2 = 0;
                                    m.winner = null;
                                }
                            });
                        });

                        if (found) {
                            // Si se actualiza un partido, invalidamos los descendientes
                            const clearDescendants = (id) => {
                                let changed = true;
                                while (changed) {
                                    changed = false;
                                    state.bracket.rounds.forEach(r => {
                                        r.matches.forEach(m => {
                                            if ((m.p1 === id || m.p2 === id) && m.id !== id) {
                                                m.p1 = m.p1 === id ? '???' : m.p1;
                                                m.p2 = m.p2 === id ? '???' : m.p2;
                                                m.s1 = 0; m.s2 = 0; m.winner = null;
                                                changed = true;
                                            }
                                        });
                                    });
                                }
                            };
                            clearDescendants(matchId);
                        }
                    }
                }
                else if (action.actionType === 'finalizeGroupAssignment') {
                    if (state.config.format === 'GROUPS') {
                        let newPairsPerGroup = {};
                        Object.keys(state.groupAssignments).forEach(pair => {
                            const g = state.groupAssignments[pair];
                            if (!newPairsPerGroup[g]) newPairsPerGroup[g] = [];
                            newPairsPerGroup[g].push(pair);
                        });
                        state.phase = 'GROUPS';
                        state.groups = generateGroupsFromAssignment(newPairsPerGroup, state.config.matchesPerRival);
                    } else {
                        state.phase = 'BRACKET';
                    }
                }
                else if (action.actionType === 'updateMatchResult') {
                    console.log('[tourneyAction updateMatchResult]', action.room, action.value.matchId, action.value.s1, action.value.s2, 'phase', state.phase);
                    // update the match in db if exists, otherwise create quick entry for bracket/game state
                    const existing = db.prepare('SELECT id FROM mus_matches WHERE id = ?').get(action.value.matchId);
                    if (existing) {
                        db.prepare('UPDATE mus_matches SET s1 = ?, s2 = ? WHERE id = ?').run(action.value.s1, action.value.s2, action.value.matchId);
                    } else {
                        let mData = null;
                        if (state.phase === 'GROUPS' && state.groups) {
                            Object.values(state.groups).forEach(g => {
                                const mm = (g.matches || []).find(x => x.id === action.value.matchId);
                                if (mm) mData = mm;
                            });
                        } else if (state.phase === 'BRACKET' && state.bracket && state.bracket.rounds) {
                            state.bracket.rounds.forEach(r => {
                                const mm = (r.matches || []).find(x => x.id === action.value.matchId);
                                if (mm) mData = mm;
                            });
                        }
                        if (mData) {
                            db.prepare('INSERT OR REPLACE INTO mus_matches (id, roomId, p1, p2, p3, p4, s1, s2, date, addedBy) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                                .run(mData.id, action.room, mData.p1 || '', mData.p2 || '', mData.p3 || '', mData.p4 || '', action.value.s1, action.value.s2, new Date().toISOString(), 'admin');
                        }
                    }

                    // update in state: siempre tratar grupos y bracket, cualquiera que exista, para evitar fase inconsistencias.
                    let groupUpdated = false;
                    Object.keys(state.groups || {}).forEach(gName => {
                        state.groups[gName].matches.forEach(m => {
                            if (m.id === action.value.matchId) {
                                m.s1 = parseInt(action.value.s1);
                                m.s2 = parseInt(action.value.s2);
                                m.winner = (m.s1 !== m.s2) ? (m.s1 > m.s2 ? m.p1 : m.p2) : null;
                                groupUpdated = true;
                            }
                        });

                        if (groupUpdated) {
                            let standings = state.groups[gName].standings;
                            standings.forEach(s => { s.pts = 0; s.w = 0; s.l = 0; s.diff = 0; });
                            state.groups[gName].matches.forEach(mt => {
                                if (mt.winner) {
                                    const winnerPair = mt.winner;
                                    const loserPair = mt.p1 === winnerPair ? mt.p2 : mt.p1;
                                    const winnerStanding = standings.find(s => s.pair === winnerPair);
                                    const loserStanding = standings.find(s => s.pair === loserPair);
                                    if (winnerStanding) { winnerStanding.pts += 3; winnerStanding.w += 1; winnerStanding.diff += (mt.s1 - mt.s2); }
                                    if (loserStanding) { loserStanding.l += 1; loserStanding.diff += (mt.s2 - mt.s1); }
                                }
                            });
                            standings.sort((a,b) => b.pts - a.pts || b.diff - a.diff);
                        }
                    });

                    let bracketUpdated = false;
                    if (state.bracket && state.bracket.rounds) {
                        state.bracket.rounds.forEach(r => {
                            r.matches.forEach(m => {
                                if (m.id === action.value.matchId) {
                                    m.s1 = parseInt(action.value.s1);
                                    m.s2 = parseInt(action.value.s2);
                                    m.winner = (m.s1 !== m.s2) ? (m.s1 > m.s2 ? m.p1 : m.p2) : null;
                                    bracketUpdated = true;
                                }
                            });
                        });
                    }

                    if (bracketUpdated) {
                        recalculateBracketFromResults(state.bracket);
                    }
                }

                db.prepare('UPDATE mus_rooms SET tournamentState = ? WHERE name = ?').run(JSON.stringify(state), action.room);
                emitMusData(io, getFullMusData());
            }

            // --- ACCIÓN: ELIMINAR TORNEO (SOLO BBDD) ---
            if (action.type === 'deleteTournament') {
                if (!isAdmin) return socket.emit('mus_msg', 'No tienes permisos para eliminar el torneo.');
                
                const roomName = action.room;
                if (!roomName) return;

                try {
                    // Eliminamos la sala de la tabla mus_rooms
                    // Nota: Esto NO borra los mus_matches históricos, solo la instancia del torneo
                    db.prepare('DELETE FROM mus_rooms WHERE name = ? AND isTournament = 1').run(roomName);
                    
                    // Notificamos a todos los clientes para que refresquen la lista de salas
                    emitMusData(io, getFullMusData());
                    
                    // Enviamos un mensaje de confirmación opcional al administrador
                    socket.emit('mus_msg', `Torneo "${roomName}" eliminado correctamente.`);
                } catch (error) {
                    console.error('Error al eliminar torneo:', error);
                    socket.emit('mus_msg', 'Error interno al eliminar el torneo.');
                }
            }

            if (action.type === 'addMatch') {
                const claimedAuthor = typeof action.value?.addedBy === 'string' ? action.value.addedBy.trim().toLowerCase() : '';
                if (!authenticatedUser) {
                    const spoofedName = reqUser || claimedAuthor;
                    if (spoofedName) {
                        const spoofedIsAuthorized = ADMIN_USERNAMES.has(spoofedName) ||
                            Boolean(db.prepare('SELECT 1 FROM mus_whitelist WHERE LOWER(username) = ?').get(spoofedName));
                        if (spoofedIsAuthorized) {
                            return socket.emit('mus_msg', 'No tienes permisos para usar la identidad de un usuario autorizado.');
                        }
                    }
                }
                if (!action.value || typeof action.value !== 'object' || Array.isArray(action.value)) {
                    return socket.emit('mus_msg', 'No tienes permisos o los datos de la partida no son válidos.');
                }
                const m = action.value;
                if (![m.roomId, m.p1, m.p2, m.p3, m.p4].every(value => typeof value === 'string' && value.trim().length > 0 && value.length <= 100) ||
                    ![m.s1, m.s2].every(value => Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 99)) {
                    return socket.emit('mus_msg', 'No tienes permisos o los datos de la partida no son válidos.');
                }
                const cleanPlayers = [m.p1.trim(), m.p2.trim(), m.p3.trim(), m.p4.trim()];
                if (new Set(cleanPlayers.map(p => p.toLowerCase())).size !== 4) {
                    return socket.emit('mus_msg', 'Los 4 jugadores de la partida deben ser distintos.');
                }
                const roomExists = db.prepare('SELECT name FROM mus_rooms WHERE name = ?').get(m.roomId);
                if (!roomExists) return;

                const id = String(Date.now());
                const nowIso = new Date().toISOString();
                const tourneyMatchId = typeof m.tourneyMatchId === 'string' ? m.tourneyMatchId.slice(0, 100) : null;

                if (isAdmin || isWhitelistedMusUser) {
                    insertConfirmedMusMatch({
                        id,
                        roomId: m.roomId,
                        p1: cleanPlayers[0],
                        p2: cleanPlayers[1],
                        p3: cleanPlayers[2],
                        p4: cleanPlayers[3],
                        s1: Number(m.s1),
                        s2: Number(m.s2),
                        date: nowIso,
                        addedBy: authenticatedUser,
                        tourneyMatchId
                    });
                    emitMusData(io, getFullMusData());
                } else {
                    const submitter = authenticatedUser || reqUser || (typeof m.addedBy === 'string' && m.addedBy.trim() ? m.addedBy.trim().slice(0, 60) : 'Invitado');
                    db.prepare(
                        'INSERT INTO mus_pending_matches (id, roomId, p1, p2, p3, p4, s1, s2, date, addedBy, tourneyMatchId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                    ).run(
                        id, m.roomId, cleanPlayers[0], cleanPlayers[1], cleanPlayers[2], cleanPlayers[3],
                        Number(m.s1), Number(m.s2), nowIso, submitter, tourneyMatchId
                    );
                    socket.emit('mus_msg', '⏳ Partida enviada a revisión. Un usuario autorizado debe confirmarla para que se tenga en cuenta.');
                    emitMusData(io, getFullMusData());
                }
            }

            if (action.type === 'confirmPendingMatch') {
                if (!isAdmin && !isWhitelistedMusUser) {
                    return socket.emit('mus_msg', 'No tienes permisos para confirmar partidas.');
                }
                const pendingId = String(action.id || '');
                const pending = db.prepare('SELECT * FROM mus_pending_matches WHERE id = ?').get(pendingId);
                if (!pending) return socket.emit('mus_msg', 'La partida pendiente ya no existe.');

                const roomExists = db.prepare('SELECT name FROM mus_rooms WHERE name = ?').get(pending.roomId);
                if (!roomExists) return socket.emit('mus_msg', 'La sala de la partida ya no existe.');

                insertConfirmedMusMatch(pending);
                db.prepare('DELETE FROM mus_pending_matches WHERE id = ?').run(pendingId);
                emitMusData(io, getFullMusData());
                socket.emit('mus_msg', '✅ Partida confirmada y añadida a las estadísticas.');
            }

            if (action.type === 'rejectPendingMatch') {
                if (!isAdmin && !isWhitelistedMusUser) {
                    return socket.emit('mus_msg', 'No tienes permisos para rechazar partidas.');
                }
                const pendingId = String(action.id || '');
                db.prepare('DELETE FROM mus_pending_matches WHERE id = ?').run(pendingId);
                emitMusData(io, getFullMusData());
                socket.emit('mus_msg', '🗑️ Partida pendiente rechazada.');
            }

            
            if (action.type === 'saveSituation') {
                if (!isAdmin && !isWhitelistedMusUser && !authenticatedUser) {
                    return socket.emit('mus_msg', 'Identifícate para guardar situaciones de Mus.');
                }
                if (!action.value || typeof action.value !== 'object' || Array.isArray(action.value)) return;
                const s = action.value;
                const players = [s.p1, s.p2, s.p3, s.p4].map(x => typeof x === 'string' ? x.trim().slice(0, 80) : '');
                if (players.some(p => !p)) return socket.emit('mus_msg', 'Faltan jugadores en la mesa.');
                if (new Set(players.map(p => p.toLowerCase())).size !== 4) return socket.emit('mus_msg', 'Los 4 jugadores de la mesa deben ser distintos.');
                const id = String(Date.now());
                const roomId = typeof s.roomId === 'string' ? s.roomId.slice(0, 100) : 'ABSOLUTA';
                const manoIndex = Math.min(3, Math.max(0, parseInt(s.manoIndex, 10) || 0));
                const eightKings = s.eightKings ? 1 : 0;
                const handsJson = typeof s.handsJson === 'string' ? s.handsJson.slice(0, 2000) : '[]';
                const chicos1 = Math.min(10, Math.max(0, parseInt(s.chicos1, 10) || 0));
                const chicos2 = Math.min(10, Math.max(0, parseInt(s.chicos2, 10) || 0));
                const tantos1 = Math.min(60, Math.max(0, parseInt(s.tantos1, 10) || 0));
                const tantos2 = Math.min(60, Math.max(0, parseInt(s.tantos2, 10) || 0));
                const lance = typeof s.lance === 'string' ? s.lance.slice(0, 60) : 'grande';
                const betAction = typeof s.betAction === 'string' ? s.betAction.slice(0, 100) : '';
                const resultText = typeof s.resultText === 'string' ? s.resultText.slice(0, 300) : '';
                const notes = typeof s.notes === 'string' ? s.notes.slice(0, 1000) : '';
                const analysisJson = typeof s.analysisJson === 'string' ? s.analysisJson.slice(0, 4000) : '{}';
                const author = authenticatedUser || reqUser || 'Anónimo';

                db.prepare(
                    'INSERT INTO mus_situations ' +
                    '(id, roomId, p1, p2, p3, p4, manoIndex, eightKings, handsJson, chicos1, chicos2, tantos1, tantos2, lance, betAction, resultText, notes, analysisJson, createdAt, addedBy) ' +
                    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
                ).run(
                    id, roomId, players[0], players[1], players[2], players[3],
                    manoIndex, eightKings, handsJson, chicos1, chicos2, tantos1, tantos2,
                    lance, betAction, resultText, notes, analysisJson, new Date().toISOString(), author
                );

                emitMusData(io, getFullMusData());
            }

            if (action.type === 'deleteSituation') {
                const sit = db.prepare('SELECT addedBy FROM mus_situations WHERE id = ?').get(String(action.id || ''));
                if (sit) {
                    if (isAdmin || (authenticatedUser && authenticatedUser === (sit.addedBy || '').toLowerCase())) {
                        db.prepare('DELETE FROM mus_situations WHERE id = ?').run(String(action.id));
                        emitMusData(io, getFullMusData());
                    } else {
                        socket.emit('mus_msg', 'No tienes permisos para eliminar esta situación.');
                    }
                }
            }

            if (action.type === 'deleteMatch') {
                const match = db.prepare('SELECT addedBy FROM mus_matches WHERE id = ?').get(String(action.id));
                if (match) {
                    if (isAdmin || (authenticatedUser && authenticatedUser === (match.addedBy || "").toLowerCase())) {
                        db.prepare('DELETE FROM mus_matches WHERE id = ?').run(String(action.id));
                        emitMusData(io, getFullMusData());
                    } else {
                        socket.emit('mus_msg', 'No tienes permisos.');
                    }
                }
            }

            if (action.type === 'adminEditPlayer') {
                if (!isAdmin) return;
                const { oldName, newName } = action.value;
                
                db.prepare('UPDATE OR IGNORE mus_players SET name = ? WHERE name = ?').run(newName, oldName);
                db.prepare('UPDATE mus_matches SET p1 = ? WHERE p1 = ?').run(newName, oldName);
                db.prepare('UPDATE mus_matches SET p2 = ? WHERE p2 = ?').run(newName, oldName);
                db.prepare('UPDATE mus_matches SET p3 = ? WHERE p3 = ?').run(newName, oldName);
                db.prepare('UPDATE mus_matches SET p4 = ? WHERE p4 = ?').run(newName, oldName);
                
                emitMusData(io, getFullMusData());
            }

            if (action.type === 'adminDeletePlayer') {
                if (!isAdmin) return;
                db.prepare('DELETE FROM mus_players WHERE name = ?').run(action.value);
                emitMusData(io, getFullMusData());
            }

            if (action.type === 'adminEditMatch') {
                if (!isAdmin) return;
                const v = action.value;
                db.prepare('UPDATE mus_matches SET p1=?, p2=?, p3=?, p4=?, s1=?, s2=? WHERE id=?')
                  .run(v.p1, v.p2, v.p3, v.p4, parseInt(v.s1), parseInt(v.s2), String(v.id));
                emitMusData(io, getFullMusData());
            }

            // --- NUEVA ACCIÓN: NORMALIZAR NOMBRES ---
            if (action.type === 'adminNormalizeNames') {
                if (!isAdmin) return;

                const normalize = (str) => {
                    if (!str) return str;
                    const clean = str.trim();
                    return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
                };

                // 1. Obtener todos los jugadores
                const players = db.prepare('SELECT name FROM mus_players').all();

                for (let p of players) {
                    const oldName = p.name;
                    const newName = normalize(oldName);

                    if (oldName !== newName) {
                        // Actualizar tabla de jugadores
                        db.prepare('UPDATE OR IGNORE mus_players SET name = ? WHERE name = ?').run(newName, oldName);
                        // Actualizar todas las menciones en las partidas
                        db.prepare('UPDATE mus_matches SET p1 = ? WHERE p1 = ?').run(newName, oldName);
                        db.prepare('UPDATE mus_matches SET p2 = ? WHERE p2 = ?').run(newName, oldName);
                        db.prepare('UPDATE mus_matches SET p3 = ? WHERE p3 = ?').run(newName, oldName);
                        db.prepare('UPDATE mus_matches SET p4 = ? WHERE p4 = ?').run(newName, oldName);
                        db.prepare('UPDATE mus_matches SET addedBy = ? WHERE addedBy = ?').run(newName, oldName);
                    }
                }

                // 2. Limpiar duplicados que hayan podido quedar tras la normalización
                // (Por ejemplo, si existía "carlos" y "Carlos", ahora ambos son "Carlos")
                db.prepare(`
                    DELETE FROM mus_players 
                    WHERE rowid NOT IN (SELECT MIN(rowid) FROM mus_players GROUP BY name)
                `).run();

                emitMusData(io, getFullMusData());
                socket.emit('mus_msg', 'Nombres normalizados y duplicados eliminados.');
            }
        });

        // =========================================================================
        // ================== GENERADOR DE PDF EXTREMO COMPACTO ====================
        socket.on('mus_deleteTournamentPDF', (data, callback) => {
            if (typeof callback !== 'function') return;
            const isAdmin = isSocketAdmin(socket);
            if (!isAdmin) return callback({ success: false, error: 'No tienes permisos' });
            if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.room !== 'string' || data.room.length > 100) {
                return callback({ success: false, error: 'Solicitud no válida' });
            }

            const roomName = data.room;
            const roomData = db.prepare('SELECT tournamentState FROM mus_rooms WHERE name = ? AND isTournament = 1').get(roomName);
            if (!roomData) return callback({ success: false, error: 'Torneo no encontrado' });

            const state = JSON.parse(roomData.tournamentState);
            const PDFDocument = require('pdfkit');
            const fs = require('fs');
            
            const downloadsDir = path.join(__dirname, '../public/downloads');
            if (!fs.existsSync(downloadsDir)) fs.mkdirSync(downloadsDir, { recursive: true });

            const fileName = `torneo_${roomName.replace(/\s+/g, '_')}_${Date.now()}.pdf`;
            const filePath = path.join(downloadsDir, fileName);
            
            const dbMatches = db.prepare('SELECT * FROM mus_matches WHERE roomId = ?').all(roomName);
            
            const generatePDF = () => {
                return new Promise((resolve, reject) => {
                    const doc = new PDFDocument({ margin: 40, size: 'A4' });
                    const writeStream = fs.createWriteStream(filePath);
                    const imagePath = path.join(__dirname, '../public/css/image.png');
                    const fontRegular = path.join(__dirname, '../public/fonts/Poppins-Regular.ttf');
                    const fontBold = path.join(__dirname, '../public/fonts/Poppins-Bold.ttf');
                    
                    if (fs.existsSync(fontRegular) && fs.existsSync(fontBold)) {
                        doc.registerFont('MainFont', fontRegular);
                        doc.registerFont('MainFont-Bold', fontBold);
                    } else {
                        doc.registerFont('MainFont', 'Helvetica');
                        doc.registerFont('MainFont-Bold', 'Helvetica-Bold');
                    }

                    doc.pipe(writeStream);

                    const drawBackground = () => {
                        try {
                            if (fs.existsSync(imagePath)) {
                                doc.image(imagePath, 0, 0, { width: 595, height: 842, opacity: 0.2 });
                            }
                        } catch (e) {}
                        
                        doc.rect(0, 0, 595, 842).fillColor('#e8f5e9').fillOpacity(0.88).fill();
                        doc.fillOpacity(1).fillColor('#000000');
                    };

                    doc.on('pageAdded', drawBackground);
                    const originalAddPage = doc.addPage.bind(doc);
                    doc.addPage = (...args) => { return doc; };
                    drawBackground();

                    // === CABECERA ===
                    doc.font('MainFont-Bold').fontSize(26).fillColor('#1b5e20').text(roomName.toUpperCase(), { align: 'center' });
                    if (state.description) {
                        doc.font('MainFont').fontSize(12).fillColor('#424242').text(state.description, { align: 'center' });
                    }
                    doc.moveDown(2);

                    // === FASE DE GRUPOS ===
                    if (state.groups && Object.keys(state.groups).length > 0) {

                        const groupNames = Object.keys(state.groups).sort().slice(0, 2);
                        const colWidth = 250;
                        const startX = 40;
                        const groupBaseY = doc.y;
                        let maxY = groupBaseY;

                        groupNames.forEach((gName, idx) => {
                            const g = state.groups[gName];
                            const x = startX + idx * (colWidth + 20);
                            let y = groupBaseY;

                            doc.font('MainFont-Bold').fontSize(13).fillColor('#2e7d32').text(`Grupo ${gName}`, x, y, {width: colWidth});
                            y += 18;

                            doc.font('MainFont-Bold').fontSize(9).fillColor('#000');
                            doc.text('Pareja', x, y, {width: 150});
                            doc.text('Pts', x + 155, y, {width: 45, align:'center'});
                            doc.text('Dif', x + 205, y, {width: 45, align:'center'});
                            y += 13;

                            g.standings.forEach((s, sIdx) => {
                                if (y > 740) return;
                                if (sIdx % 2 === 0) {
                                    doc.rect(x, y - 2, colWidth, 14).fill('#f1f8e9').fillOpacity(1);
                                }

                                doc.font('MainFont').fontSize(9).fillColor('#000');
                                doc.text(s.pair, x, y, {width: 150, ellipsis: true});
                                doc.text(String(s.pts), x + 155, y, {width: 45, align:'center'});
                                const diff = s.diff > 0 ? `+${s.diff}` : `${s.diff}`;
                                doc.text(diff, x + 205, y, {width: 45, align:'center'});
                                y += 14;
                            });

                            if (g.matches && g.matches.length > 0) {
                                y += 8;
                                doc.font('MainFont-Bold').fontSize(10).fillColor('#1b5e20').text('Resultados', x, y, {width: colWidth});
                                y += 12;

                                g.matches.forEach(m => {
                                    if (y > 760) return;
                                    let score = 'vs';
                                    let dbM = dbMatches.find(x => x.tourneyMatchId === m.id);
                                    if (dbM) score = `${dbM.s1} - ${dbM.s2}`;
                                    else if (m.s1 != null && m.s2 != null) score = `${m.s1} - ${m.s2}`;
                                    let text = `${m.p1} ${score} ${m.p2}`;
                                    if ((m.p1 || '').includes('BYE') || (m.p2 || '').includes('BYE')) {
                                        const byeName = (m.p1 || '').includes('BYE') ? m.p2 : m.p1;
                                        text = `${byeName} pasa de ronda (BYE)`;
                                    }
                                    doc.font('MainFont').fontSize(8).fillColor('#000').text(text, x, y, {width: colWidth, ellipsis: true});
                                    y += 11;
                                });
                            }

                            maxY = Math.max(maxY, y);
                        });

                        doc.y = Math.min(maxY + 16, 760);
                    }

                    // === ELIMINATORIAS (BRACKETS) ===
                    if (state.bracket && state.bracket.rounds && state.bracket.rounds.length > 0) {

                        const rounds = state.bracket.rounds;
                        const colWidth = 130;  
                        const boxW = 110;      
                        const boxH = 35;       
                        const spacing = 25;    
                        let baseY = doc.y;

                        let feeders = {};
                        rounds.forEach(r => r.matches.forEach(m => {
                            if (m.nextMatchId) {
                                if (!feeders[m.nextMatchId]) feeders[m.nextMatchId] = [];
                                feeders[m.nextMatchId].push(m);
                            }
                        }));

                        let coords = {};

                        rounds.forEach((r, rIdx) => {
                            doc.font('MainFont-Bold').fontSize(10).fillColor('#2e7d32').text(`Ronda ${rIdx+1}`, 40 + rIdx * colWidth, baseY - 15);

                            r.matches.forEach((m, mIdx) => {
                                let x = 40 + rIdx * colWidth;
                                let y;
                                
                                if (rIdx === 0) {
                                    y = baseY + mIdx * (boxH + spacing); 
                                } else {
                                    let myFeeders = feeders[m.id];
                                    if (myFeeders && myFeeders.length === 2 && coords[myFeeders[0].id] && coords[myFeeders[1].id]) {
                                        y = (coords[myFeeders[0].id].y + coords[myFeeders[1].id].y) / 2;
                                    } else if (myFeeders && myFeeders.length === 1 && coords[myFeeders[0].id]) {
                                        y = coords[myFeeders[0].id].y;
                                    } else {
                                        y = baseY + mIdx * (boxH + spacing);
                                    }
                                }
                                coords[m.id] = {x, y};

                                const isFinalMatch = m.isFinal || (rIdx === rounds.length - 1 && mIdx === 0);
                                if (isFinalMatch && m.winner) {
                                    doc.font('MainFont-Bold').fontSize(14).fillColor('#f9a825').text('👑', x + boxW / 2 - 8, y - 14);
                                }

                                doc.lineWidth(1.5).strokeColor('#4caf50').rect(x, y, boxW, boxH).fillAndStroke('#ffffff', '#4caf50');

                                doc.fillColor('#000').font(m.winner === m.p1 ? 'MainFont-Bold' : 'MainFont').fontSize(8);
                                const p1Display = isFinalMatch && m.winner === m.p1 ? `👑 ${m.p1}` : m.p1;
                                doc.text(p1Display.substring(0, 20), x + 5, y + 6, {width: boxW - 10, ellipsis: true});

                                doc.moveTo(x, y + 17).lineTo(x + boxW, y + 17).lineWidth(0.5).strokeColor('#e0e0e0').stroke();

                                doc.font(m.winner === m.p2 ? 'MainFont-Bold' : 'MainFont');
                                const p2Display = isFinalMatch && m.winner === m.p2 ? `👑 ${m.p2}` : m.p2;
                                doc.text(p2Display.substring(0, 20), x + 5, y + 21, {width: boxW - 10, ellipsis: true});

                                let dbM = dbMatches.find(x => x.tourneyMatchId === m.id);
                                let scoreT = '-';
                                if (dbM) scoreT = `${dbM.s1} - ${dbM.s2}`;
                                else if (m.s1 != null && m.s2 != null) scoreT = `${m.s1} - ${m.s2}`;
                                doc.fillColor('#d32f2f').font('MainFont-Bold').fontSize(7);
                                doc.text(scoreT, x, y + boxH + 2, {width: boxW, align: 'center'});
                            });
                        });

                        rounds.forEach((r, rIdx) => {
                            if (rIdx === 0) return; 
                            r.matches.forEach(m => {
                                let myFeeders = feeders[m.id];
                                if (myFeeders) {
                                    let myC = coords[m.id];
                                    myFeeders.forEach(feeder => {
                                        let fC = coords[feeder.id];
                                        if (myC && fC) {
                                            doc.lineWidth(1.5).strokeColor('#2e7d32');
                                            doc.moveTo(fC.x + boxW, fC.y + boxH/2)
                                               .lineTo(fC.x + boxW + 10, fC.y + boxH/2)
                                               .lineTo(fC.x + boxW + 10, myC.y + boxH/2)
                                               .lineTo(myC.x, myC.y + boxH/2)
                                               .stroke();
                                        }
                                    });
                                }
                            });
                        });
                        
                        if (state.bracket.champion) {
                            doc.moveDown(2);
                            doc.font('MainFont-Bold').fontSize(24).fillColor('#f57f17').text('🏆 CAMPEÓN 🏆', { align: 'center', width: 215 });
                            doc.moveDown(0.5);
                            doc.font('MainFont-Bold').fontSize(20).fillColor('#1b5e20').text(state.bracket.champion.toUpperCase(), { align: 'center', width: 215 });
                        }
                    }

                    // === PIE DE PÁGINA ===
                    doc.fontSize(7).font('MainFont').fillColor('#777777').text(`Generado: ${new Date().toLocaleDateString('es-ES')} - Xarlie's Arcade`, 20, 810, { align: 'center', width: 555 });

                    doc.end();
                    
                    writeStream.on('finish', () => {
                        resolve(fileName);
                    });
                    
                    writeStream.on('error', reject);
                    doc.on('error', reject);
                });
            };

            generatePDF()
                .then(fileName => {
                    db.prepare('DELETE FROM mus_rooms WHERE name = ? AND isTournament = 1').run(roomName);
                    emitMusData(io, getFullMusData());
                    socket.emit('tournament_deleted', { room: roomName });
                    callback({ success: true, fileName });
                })
                .catch(err => {
                    console.error('Error generando PDF:', err);
                    callback({ success: false, error: err.message });
                });
        });

    },
    
    getRooms: () => []
};
