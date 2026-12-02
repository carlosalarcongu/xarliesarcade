const Database = require('better-sqlite3');
const path = require('path');
const { randomUUID } = require('crypto');
const { isSocketAdmin } = require('../lib/socketAuthorization');

const db = new Database(path.join(__dirname, '../arcade.db'));

function ensureColumn(tableName, columnName, type = 'TEXT') {
    try {
        const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
        if (!cols.find(c => c.name === columnName)) {
            db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${type}`).run();
        }
    } catch(e){}
}

db.prepare(`
    CREATE TABLE IF NOT EXISTS torneos (
        id TEXT PRIMARY KEY,
        creator TEXT, name TEXT, description TEXT,
        isPublicView INTEGER, viewWhitelist TEXT,
        isPublicEdit INTEGER, editWhitelist TEXT,
        format TEXT, pointsConfig TEXT, settings TEXT,
        participants TEXT, bracketData TEXT, matches TEXT
    )
`).run();
ensureColumn('torneos', 'settings', 'TEXT');

// MOTOR DE ELIMINATORIAS (Permite Byes Forzados)
function generateBracket(playersArray, hasThirdPlace, forcedByes = []) {
    let players = [...playersArray];
    if (forcedByes.length === 0) players.sort(() => Math.random() - 0.5); 
    
    let nextPowerOf2 = 2;
    while (nextPowerOf2 < players.length) nextPowerOf2 *= 2;
    const numByes = nextPowerOf2 - players.length;

    let byes = [];
    let round1Players = [];

    if (forcedByes.length > 0) {
        byes = [...forcedByes];
        round1Players = players.filter(p => !byes.includes(p));
        round1Players.sort(() => Math.random() - 0.5);
    } else {
        for(let i=0; i<numByes; i++) byes.push(players.pop());
        round1Players = players;
    }

    let rounds = [];
    let currentMatchId = 1;
    let round1 = { matches: [] };
    
    for (let i = 0; i < round1Players.length; i+=2) {
        round1.matches.push({ id: currentMatchId++, p1: round1Players[i], p2: round1Players[i+1], winner: null, nextMatchId: null });
    }
    rounds.push(round1);

    let previousRoundMatches = [...round1.matches];
    let allPendingFeeders = [...previousRoundMatches.map(m => m.id), ...byes.map(b => `BYE_${b}`)];
    
    while (allPendingFeeders.length > 1) {
        let newRound = { matches: [] };
        let nextFeeders = [];
        const isFinal = allPendingFeeders.length === 2;
        
        for (let i = 0; i < allPendingFeeders.length; i += 2) {
            const f1 = allPendingFeeders[i]; const f2 = allPendingFeeders[i+1];
            const match = {
                id: currentMatchId++, isFinal, isSemi: allPendingFeeders.length === 4,
                p1: typeof f1 === 'string' && f1.startsWith('BYE_') ? f1.split('_')[1] : '???',
                p2: typeof f2 === 'string' && f2.startsWith('BYE_') ? f2.split('_')[1] : '???',
                winner: null, nextMatchId: null
            };

            if (typeof f1 === 'number') { const prev = rounds.flatMap(r=>r.matches).find(m=>m.id===f1); if(prev) prev.nextMatchId = match.id; }
            if (typeof f2 === 'number') { const prev = rounds.flatMap(r=>r.matches).find(m=>m.id===f2); if(prev) prev.nextMatchId = match.id; }

            newRound.matches.push(match);
            nextFeeders.push(match.id);
        }
        rounds.push(newRound);
        allPendingFeeders = nextFeeders;
    }

    let thirdPlaceMatch = null;
    if (hasThirdPlace && rounds.length > 1) {
        thirdPlaceMatch = { id: currentMatchId++, isThirdPlace: true, p1: '???', p2: '???', winner: null };
    }

    return { rounds, champion: null, thirdPlaceMatch };
}

// LÓGICA DE REESCRITURA EN CASCADA SI SE MODIFICA UN PARTIDO PASADO
function cascadeClear(bracket, startMatchId) {
    const allMatches = [...bracket.rounds.flatMap(r=>r.matches)];
    if(bracket.thirdPlaceMatch) allMatches.push(bracket.thirdPlaceMatch);

    let toClear = [startMatchId];
    while(toClear.length > 0) {
        const currId = toClear.shift();
        const m = allMatches.find(x => x.id === currId);
        if (m) {
            if (m.nextMatchId) {
                const nextM = allMatches.find(x => x.id === m.nextMatchId);
                if(nextM) {
                    if (nextM.p1 === m.winner) nextM.p1 = '???';
                    if (nextM.p2 === m.winner) nextM.p2 = '???';
                    if (nextM.winner) { nextM.winner = null; toClear.push(nextM.id); }
                }
            }
            if (m.isSemi && bracket.thirdPlaceMatch) {
                const loser = m.winner === m.p1 ? m.p2 : m.p1;
                if (bracket.thirdPlaceMatch.p1 === loser) bracket.thirdPlaceMatch.p1 = '???';
                if (bracket.thirdPlaceMatch.p2 === loser) bracket.thirdPlaceMatch.p2 = '???';
                if (bracket.thirdPlaceMatch.winner) { bracket.thirdPlaceMatch.winner = null; }
            }
            if (m.isFinal) bracket.champion = null;
        }
    }
}

function listContains(serialized, username) {
    if (!username) return false;
    try {
        const list = JSON.parse(serialized || '[]');
        return Array.isArray(list) && list.some(name => typeof name === 'string' && name.trim().toLowerCase() === username);
    } catch (_) { return false; }
}

function boundedInteger(value, fallback, min, max) {
    return Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max ? Number(value) : fallback;
}

function socketUsername(socket) {
    const username = socket?.data?.authenticatedUsername;
    return typeof username === 'string' ? username.toLowerCase() : '';
}

function canViewTournament(socket, tournament) {
    const username = socketUsername(socket);
    return isSocketAdmin(socket) || Boolean(tournament.isPublicView) ||
        Boolean(username && tournament.creator?.toLowerCase() === username) ||
        listContains(tournament.viewWhitelist, username);
}

function canEditTournament(socket, tournament) {
    const username = socketUsername(socket);
    return isSocketAdmin(socket) || Boolean(tournament.isPublicEdit) ||
        Boolean(username && tournament.creator?.toLowerCase() === username) ||
        listContains(tournament.editWhitelist, username);
}

function canManageTournament(socket, tournament) {
    const username = socketUsername(socket);
    return isSocketAdmin(socket) || Boolean(username && tournament.creator?.toLowerCase() === username);
}

module.exports = {
    init: (io) => {},
    handleSocket: (io, socket) => {
        
        socket.on('torneos_checkPremium', (_username, callback) => {
            if (typeof callback !== 'function') return;
            const username = socketUsername(socket);
            if (!username) return callback(false);
            if (isSocketAdmin(socket)) return callback(true);
            const user = db.prepare('SELECT username FROM users WHERE username = ?').get(username);
            callback(Boolean(user));
        });

        socket.on('torneos_requestData', () => {
            const all = db.prepare('SELECT * FROM torneos').all().filter(t => canViewTournament(socket, t));
            socket.emit('torneos_data', all);
        });

        socket.on('torneos_create', (p) => {
            if (!p || typeof p !== 'object' || Array.isArray(p)) return;
            const creator = socketUsername(socket);
            if (!creator || (!isSocketAdmin(socket) && !db.prepare('SELECT username FROM users WHERE username = ?').get(creator))) return;
            if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 100 ||
                typeof p.description !== 'string' || p.description.length > 1000 ||
                typeof p.icon !== 'string' || p.icon.length > 32 || typeof p.layout !== 'string' || p.layout.length > 32 ||
                typeof p.participants !== 'string' || p.participants.length > 5000 ||
                !['LEAGUE', 'BRACKET', 'GROUPS_BRACKET'].includes(p.format)) return;
            const parts = [...new Set(p.participants.split(',').map(x=>x.trim()).filter(Boolean))];
            if (parts.length < 3 || parts.length > 64 || parts.some(part => part.length > 64)) return;
            const groupCount = boundedInteger(p.numGroups, 2, 2, Math.min(16, parts.length));
            const playersPerGroup = boundedInteger(p.playersPerGroup, 4, 2, 16);
            if (p.format === 'GROUPS_BRACKET' && (groupCount < 2 || groupCount > parts.length || groupCount * 2 > parts.length)) return;
            const id = 'T_' + randomUUID();
            const viewWhitelist = typeof p.viewWhitelist === 'string' ? p.viewWhitelist.split(',').map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 100) : [];
            const editWhitelist = typeof p.editWhitelist === 'string' ? p.editWhitelist.split(',').map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 100) : [];
            const setts = JSON.stringify({ icon: p.icon, layout: p.layout, thirdPlace: p.thirdPlace === true, numGroups: groupCount, advanceMethod: ['ORDER', 'RANDOM', 'MANUAL'].includes(p.advanceMethod) ? p.advanceMethod : 'ORDER', playersPerGroup });
            
            let bData = "{}";
            if (p.format === 'BRACKET') bData = JSON.stringify(generateBracket(parts, p.thirdPlace));
            if (p.format === 'GROUPS_BRACKET') {
                // For groups, create groups data
                const numGroups = groupCount;
                const groups = [];
                const shuffled = [...parts].sort(() => Math.random() - 0.5);
                const buckets = Array.from({ length: numGroups }, () => []);
                shuffled.forEach((player, idx) => {
                    buckets[idx % numGroups].push(player);
                });
                for (let i = 0; i < numGroups; i++) {
                    const groupPlayers = buckets[i];
                    const matches = [];
                    for (let j = 0; j < groupPlayers.length; j++) {
                        for (let k = j + 1; k < groupPlayers.length; k++) {
                            matches.push({ p1: groupPlayers[j], p2: groupPlayers[k], s1: 0, s2: 0, played: false });
                        }
                    }
                    groups.push({ id: `Grupo ${String.fromCharCode(65 + i)}`, players: groupPlayers, matches: matches });
                }
                bData = JSON.stringify({ phase: 'GROUPS', groups: groups, bracket: null });
            }

            const points = value => Number.isInteger(Number(value)) && Number(value) >= -100 && Number(value) <= 100 ? Number(value) : null;
            const win = points(p.ptsWin), draw = points(p.ptsDraw), loss = points(p.ptsLoss);
            if (win === null || draw === null || loss === null) return;
            const pts = JSON.stringify({ win, draw, loss });

            db.prepare(`INSERT INTO torneos (id, creator, name, description, isPublicView, viewWhitelist, isPublicEdit, editWhitelist, format, pointsConfig, settings, participants, bracketData, matches)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(id, creator, p.name.trim(), p.description.slice(0, 1000), p.isPublicView?1:0, JSON.stringify(viewWhitelist), p.isPublicEdit?1:0, JSON.stringify(editWhitelist), p.format, pts, setts, JSON.stringify(parts), bData, "[]");

            io.emit('torneos_forceRefresh');
        });

        socket.on('torneos_delete', (data) => {
            if (!data || typeof data.id !== 'string' || data.id.length > 100) return;
            const tournament = db.prepare('SELECT * FROM torneos WHERE id = ?').get(data.id);
            if (!tournament || !canManageTournament(socket, tournament)) return;
            db.prepare('DELETE FROM torneos WHERE id = ?').run(data.id);
            io.emit('torneos_forceRefresh');
        });

        socket.on('torneos_randomize', (data) => {
            if (!data || typeof data.id !== 'string' || data.id.length > 100) return;
            const t = db.prepare('SELECT * FROM torneos WHERE id = ?').get(data.id);
            if(t && canEditTournament(socket, t) && t.format === 'BRACKET') {
                const setts = JSON.parse(t.settings);
                const current = JSON.parse(t.bracketData);
                if (current.rounds.some(round => round.matches.some(match => match.winner))) return;
                const bData = JSON.stringify(generateBracket(JSON.parse(t.participants), setts.thirdPlace));
                db.prepare('UPDATE torneos SET bracketData = ? WHERE id = ?').run(bData, t.id);
                io.emit('torneos_forceRefresh');
            }
        });

        socket.on('torneos_setByes', (data) => {
            if (!data || typeof data.id !== 'string' || data.id.length > 100 || !Array.isArray(data.byes) || data.byes.length > 64 || data.byes.some(name => typeof name !== 'string' || name.length > 64)) return;
            const t = db.prepare('SELECT * FROM torneos WHERE id = ?').get(data.id);
            if(t && canEditTournament(socket, t) && t.format === 'BRACKET') {
                const setts = JSON.parse(t.settings);
                const participants = JSON.parse(t.participants);
                const uniqueByes = new Set(data.byes);
                let nextPower = 2;
                while (nextPower < participants.length) nextPower *= 2;
                if (uniqueByes.size !== data.byes.length || data.byes.length !== nextPower - participants.length || data.byes.some(name => !participants.includes(name))) return;
                const current = JSON.parse(t.bracketData);
                if (current.rounds.some(round => round.matches.some(match => match.winner))) return;
                const bData = JSON.stringify(generateBracket(participants, setts.thirdPlace, data.byes));
                db.prepare('UPDATE torneos SET bracketData = ? WHERE id = ?').run(bData, t.id);
                io.emit('torneos_forceRefresh');
            }
        });

        socket.on('torneos_advanceToBracket', (data) => {
            if (!data || typeof data.id !== 'string' || data.id.length > 100) return;
            const t = db.prepare('SELECT * FROM torneos WHERE id = ?').get(data.id);
            if(t && canEditTournament(socket, t) && t.format === 'GROUPS_BRACKET') {
                const bData = JSON.parse(t.bracketData);
                if (bData.phase !== 'GROUPS') return;
                
                const settings = JSON.parse(t.settings);
                const advanceMethod = settings.advanceMethod;
                
                // Calculate standings for each group
                const groups = bData.groups;
                const advancingPlayers = [];
                
                groups.forEach(group => {
                    const players = group.players;
                    const matches = group.matches || [];
                    const standings = players.map(p => ({ name: p, pts: 0, w: 0, d: 0, l: 0, pf: 0, pc: 0 }));
                    
                    matches.forEach(m => {
                        if (m.played === false) return;
                        const p1 = standings.find(s => s.name === m.p1);
                        const p2 = standings.find(s => s.name === m.p2);
                        if (p1 && p2) {
                            p1.pf += m.s1; p1.pc += m.s2;
                            p2.pf += m.s2; p2.pc += m.s1;
                            if (m.s1 > m.s2) { p1.w++; p1.pts += 3; p2.l++; }
                            else if (m.s1 < m.s2) { p2.w++; p2.pts += 3; p1.l++; }
                            else { p1.d++; p2.d++; p1.pts += 1; p2.pts += 1; }
                        }
                    });
                    
                    standings.sort((a, b) => b.pts - a.pts || (b.pf - b.pc) - (a.pf - a.pc));
                    advancingPlayers.push(...standings.slice(0, 2).map(s => s.name)); // Top 2
                });
                
                // Now, based on advanceMethod, order them
                let bracketPlayers = [];
                if (advanceMethod === 'ORDER' && advancingPlayers.length === 4) {
                    const a = advancingPlayers.slice(0, 2);
                    const b = advancingPlayers.slice(2, 4);
                    bracketPlayers = [a[0], b[1], a[1], b[0]];
                } else if (advanceMethod === 'RANDOM') {
                    bracketPlayers = advancingPlayers.sort(() => Math.random() - 0.5);
                } else {
                    // MANUAL: for now, assume order
                    bracketPlayers = advancingPlayers;
                }
                
                const bracket = generateBracket(bracketPlayers, settings.thirdPlace);
                bData.phase = 'BRACKET';
                bData.bracket = bracket;
                db.prepare('UPDATE torneos SET bracketData = ? WHERE id = ?').run(JSON.stringify(bData), t.id);
                io.emit('torneos_forceRefresh');
            }
        });

        socket.on('torneos_addResult', (p) => {
            if (!p || typeof p !== 'object' || Array.isArray(p) || typeof p.tournamentId !== 'string' || p.tournamentId.length > 100) return;
            const t = db.prepare('SELECT * FROM torneos WHERE id = ?').get(p.tournamentId);
            if (!t || !canEditTournament(socket, t)) return;

            if (t.format === 'LEAGUE') {
                if (typeof p.p1 !== 'string' || p.p1.length > 64 || typeof p.p2 !== 'string' || p.p2.length > 64 || p.p1 === p.p2 ||
                    !Number.isInteger(p.s1) || !Number.isInteger(p.s2) || p.s1 < 0 || p.s2 < 0 || p.s1 > 999 || p.s2 > 999) return;
                const participants = JSON.parse(t.participants || '[]');
                if (!participants.includes(p.p1) || !participants.includes(p.p2)) return;
                let matches = JSON.parse(t.matches || "[]");
                matches.push({ p1: p.p1, p2: p.p2, s1: p.s1, s2: p.s2 });
                db.prepare('UPDATE torneos SET matches = ? WHERE id = ?').run(JSON.stringify(matches), t.id);
            } else if (t.format === 'GROUPS_BRACKET') {
                let bData = JSON.parse(t.bracketData);
                if (bData.phase === 'GROUPS') {
                    if (typeof p.p1 !== 'string' || typeof p.p2 !== 'string' || p.p1 === p.p2 ||
                        !Number.isInteger(p.s1) || !Number.isInteger(p.s2) || p.s1 < 0 || p.s2 < 0 || p.s1 > 999 || p.s2 > 999) return;
                    for (let group of bData.groups) {
                        const directMatch = group.matches.find(m => m.p1 === p.p1 && m.p2 === p.p2);
                        if (directMatch) {
                            directMatch.s1 = p.s1;
                            directMatch.s2 = p.s2;
                            directMatch.played = true;
                            break;
                        }
                        const reverseMatch = group.matches.find(m => m.p1 === p.p2 && m.p2 === p.p1);
                        if (reverseMatch) {
                            reverseMatch.s1 = p.s2;
                            reverseMatch.s2 = p.s1;
                            reverseMatch.played = true;
                            break;
                        }
                    }
                } else {
                    if ((typeof p.matchId !== 'string' && typeof p.matchId !== 'number') || typeof p.winner !== 'string') return;
                    // Bracket phase, similar to BRACKET
                    let bracket = bData.bracket;
                    let targetMatch = null;
                    
                    bracket.rounds.forEach(r => { const m = r.matches.find(x => String(x.id) === String(p.matchId)); if(m) targetMatch = m; });
                    if (bracket.thirdPlaceMatch && String(bracket.thirdPlaceMatch.id) === String(p.matchId)) targetMatch = bracket.thirdPlaceMatch;

                    if (targetMatch) {
                        if (![targetMatch.p1, targetMatch.p2].includes(p.winner)) return;
                        if (targetMatch.winner) cascadeClear(bracket, targetMatch.id);
                        
                        targetMatch.winner = p.winner;
                        const loser = targetMatch.p1 === p.winner ? targetMatch.p2 : targetMatch.p1;
                        
                        if (targetMatch.nextMatchId) {
                            bracket.rounds.forEach(r => {
                                const nextM = r.matches.find(x => x.id === targetMatch.nextMatchId);
                                if (nextM) { if (nextM.p1 === '???') nextM.p1 = p.winner; else nextM.p2 = p.winner; }
                            });
                        } else if (targetMatch.isFinal) bracket.champion = p.winner;
                        
                        if (targetMatch.isSemi && bracket.thirdPlaceMatch) {
                            if (bracket.thirdPlaceMatch.p1 === '???') bracket.thirdPlaceMatch.p1 = loser;
                            else bracket.thirdPlaceMatch.p2 = loser;
                        }
                    }
                }
                db.prepare('UPDATE torneos SET bracketData = ? WHERE id = ?').run(JSON.stringify(bData), t.id);
            } else {
                if ((typeof p.matchId !== 'string' && typeof p.matchId !== 'number') || typeof p.winner !== 'string') return;
                let bracket = JSON.parse(t.bracketData);
                let targetMatch = null;
                
                bracket.rounds.forEach(r => { const m = r.matches.find(x => String(x.id) === String(p.matchId)); if(m) targetMatch = m; });
                if (bracket.thirdPlaceMatch && String(bracket.thirdPlaceMatch.id) === String(p.matchId)) targetMatch = bracket.thirdPlaceMatch;

                if (targetMatch) {
                    if (![targetMatch.p1, targetMatch.p2].includes(p.winner)) return;
                    if (targetMatch.winner) cascadeClear(bracket, targetMatch.id); // Si edita un pasado, limpiar adelante
                    
                    targetMatch.winner = p.winner;
                    const loser = targetMatch.p1 === p.winner ? targetMatch.p2 : targetMatch.p1;
                    
                    if (targetMatch.nextMatchId) {
                        bracket.rounds.forEach(r => {
                            const nextM = r.matches.find(x => x.id === targetMatch.nextMatchId);
                            if (nextM) { if (nextM.p1 === '???') nextM.p1 = p.winner; else nextM.p2 = p.winner; }
                        });
                    } else if (targetMatch.isFinal) bracket.champion = p.winner;
                    
                    if (targetMatch.isSemi && bracket.thirdPlaceMatch) {
                        if (bracket.thirdPlaceMatch.p1 === '???') bracket.thirdPlaceMatch.p1 = loser;
                        else bracket.thirdPlaceMatch.p2 = loser;
                    }
                    db.prepare('UPDATE torneos SET bracketData = ? WHERE id = ?').run(JSON.stringify(bracket), t.id);
                }
            }
            io.emit('torneos_forceRefresh');
        });
    }
};
