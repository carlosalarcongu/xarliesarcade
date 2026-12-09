'use strict';

// Torneos del Arcade.
//
// - Formatos: eliminatorias (BRACKET), liguilla (LEAGUE) o grupos +
//   eliminatorias (GROUPS_BRACKET). El creador puede cambiar el formato
//   mientras no haya ningún resultado.
// - Programa de juegos: cada enfrentamiento se compone de tantas pruebas
//   («iteraciones») como se quiera de los juegos elegibles.
//   · Modo MANUAL: juegos del Arcade (Mus, FIFA, Tabú...) que se juegan en sus
//     salas; los editores anotan el resultado.
//   · Modo TIMED (contrarreloj): Sudoku, Wordle y Contexto dentro del torneo
//     (lib/tournamentChallenges.js). Cada ronda tiene sus retos aleatorios,
//     iguales para todos; gana cada prueba quien la resuelve en menos tiempo
//     y el servidor anota solo los enfrentamientos.
//   Las pruebas del torneo no dan xarcoins: solo el premio.
// - Límite diario de creación por rango (lib/rankPerks.js): Registrado 1,
//   Habitual 2, Whitelist 3, Admin sin límite. Borrar no devuelve el cupo.
// - Premio: hasta 100 xarcoins que pone el servidor, para el campeón (TOP1),
//   los dos primeros (TOP2, 60/40) o los tres primeros (TOP3, 50/30/20). Solo
//   cobran cuentas registradas y se paga una vez, al cerrar el torneo.
//   Con resultados anotados a mano el organizador no puede participar y solo
//   él (y el admin) puede anotar.
// - Acta en PDF de las eliminatorias, grupos o liguilla (pdfkit).

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
const { isSocketAdmin } = require('../lib/socketAuthorization');
const { perksFor, rankForUsername } = require('../lib/rankPerks');
const { TIMED_GAMES, isTimedGame, createChallengeEngine } = require('../lib/tournamentChallenges');
const { ensurePlayerPointsTable } = require('../lib/playerPoints');
const { getAccountPointsTotal } = require('../lib/accountPoints');
const { getDefaultNotificationCenter } = require('../lib/arcadeNotifications');

const MANUAL_GAMES = Object.freeze({
    mus: 'Mus', fifa: 'FIFA', tabu: 'Tabú', impostor: 'El Impostor', lobo: 'El Lobo',
    pinturilloImp: 'El Falso Artista', cifrasyletras: 'Cifras y Letras', trivial: 'Trivial',
    orden: 'Orden', torres: 'Torres', anecdotas: 'Anécdotas', elmas: 'El MÁS...',
    darkstories: 'Dark Stories', consejo: 'Consejo de Sabios', fiesta: 'Fiesta',
    guerra7: 'Guerra 7', otro: 'Otro juego'
});
const MAX_ITERATIONS = 12;
const MAX_PRIZE = 100;
const PRIZE_SPLITS = Object.freeze({ TOP1: [1], TOP2: [0.6, 0.4], TOP3: [0.5, 0.3, 0.2] });
const LEAGUE_CLOSE_AFTER_MS = 24 * 3600 * 1000;
const FORMATS = ['LEAGUE', 'BRACKET', 'GROUPS_BRACKET'];

function madridDayKey(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(date);
    const get = type => parts.find(part => part.type === type)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
}

function shuffle(list) {
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

function parseJson(text, fallback) {
    try {
        const value = JSON.parse(text || '');
        return value === null || value === undefined ? fallback : value;
    } catch (_) {
        return fallback;
    }
}

function nameKey(name) {
    return typeof name === 'string' ? name.trim().toLowerCase() : '';
}

// --- Motor de eliminatorias (permite byes forzados) -------------------------

function generateBracket(playersArray, hasThirdPlace, forcedByes = []) {
    let players = [...playersArray];
    if (forcedByes.length === 0) players = shuffle(players);

    let nextPowerOf2 = 2;
    while (nextPowerOf2 < players.length) nextPowerOf2 *= 2;
    const numByes = nextPowerOf2 - players.length;

    let byes = [];
    let round1Players = [];

    if (forcedByes.length > 0) {
        byes = [...forcedByes];
        round1Players = shuffle(players.filter(p => !byes.includes(p)));
    } else {
        for (let i = 0; i < numByes; i++) byes.push(players.pop());
        round1Players = players;
    }

    const rounds = [];
    let currentMatchId = 1;
    const round1 = { matches: [] };

    for (let i = 0; i < round1Players.length; i += 2) {
        round1.matches.push({ id: currentMatchId++, p1: round1Players[i], p2: round1Players[i + 1], winner: null, nextMatchId: null });
    }
    rounds.push(round1);

    let allPendingFeeders = [...round1.matches.map(m => m.id), ...byes.map(b => `BYE_${b}`)];

    while (allPendingFeeders.length > 1) {
        const newRound = { matches: [] };
        const nextFeeders = [];
        const isFinal = allPendingFeeders.length === 2;

        for (let i = 0; i < allPendingFeeders.length; i += 2) {
            const f1 = allPendingFeeders[i];
            const f2 = allPendingFeeders[i + 1];
            const match = {
                id: currentMatchId++, isFinal, isSemi: allPendingFeeders.length === 4,
                p1: typeof f1 === 'string' && f1.startsWith('BYE_') ? f1.slice(4) : '???',
                p2: typeof f2 === 'string' && f2.startsWith('BYE_') ? f2.slice(4) : '???',
                winner: null, nextMatchId: null
            };
            for (const feeder of [f1, f2]) {
                if (typeof feeder === 'number') {
                    const prev = rounds.flatMap(r => r.matches).find(m => m.id === feeder);
                    if (prev) prev.nextMatchId = match.id;
                }
            }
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

function allBracketMatches(bracket) {
    const matches = (bracket?.rounds || []).flatMap(r => r.matches || []);
    if (bracket?.thirdPlaceMatch) matches.push(bracket.thirdPlaceMatch);
    return matches;
}

// Si se modifica un partido pasado, se limpia todo lo que dependía de él.
function cascadeClear(bracket, startMatchId) {
    const allMatches = allBracketMatches(bracket);
    const toClear = [startMatchId];
    while (toClear.length > 0) {
        const currId = toClear.shift();
        const m = allMatches.find(x => x.id === currId);
        if (!m) continue;
        if (m.nextMatchId) {
            const nextM = allMatches.find(x => x.id === m.nextMatchId);
            if (nextM) {
                if (nextM.p1 === m.winner) nextM.p1 = '???';
                if (nextM.p2 === m.winner) nextM.p2 = '???';
                if (nextM.winner) { nextM.winner = null; toClear.push(nextM.id); }
            }
        }
        if (m.isSemi && bracket.thirdPlaceMatch) {
            const loser = m.winner === m.p1 ? m.p2 : m.p1;
            if (bracket.thirdPlaceMatch.p1 === loser) bracket.thirdPlaceMatch.p1 = '???';
            if (bracket.thirdPlaceMatch.p2 === loser) bracket.thirdPlaceMatch.p2 = '???';
            if (bracket.thirdPlaceMatch.winner) bracket.thirdPlaceMatch.winner = null;
        }
        if (m.isFinal) bracket.champion = null;
    }
}

// Anota el ganador de un partido del cuadro y lo hace avanzar.
function applyBracketWinner(bracket, matchId, winner) {
    const targetMatch = allBracketMatches(bracket).find(x => String(x.id) === String(matchId));
    if (!targetMatch || ![targetMatch.p1, targetMatch.p2].includes(winner) || winner === '???') return false;
    if (targetMatch.winner) cascadeClear(bracket, targetMatch.id);

    targetMatch.winner = winner;
    const loser = targetMatch.p1 === winner ? targetMatch.p2 : targetMatch.p1;

    if (targetMatch.nextMatchId) {
        const nextM = allBracketMatches(bracket).find(x => x.id === targetMatch.nextMatchId);
        if (nextM) { if (nextM.p1 === '???') nextM.p1 = winner; else nextM.p2 = winner; }
    } else if (targetMatch.isFinal) {
        bracket.champion = winner;
    }

    if (targetMatch.isSemi && bracket.thirdPlaceMatch) {
        if (bracket.thirdPlaceMatch.p1 === '???') bracket.thirdPlaceMatch.p1 = loser;
        else bracket.thirdPlaceMatch.p2 = loser;
    }
    return true;
}

function bracketHasResults(bracket) {
    return allBracketMatches(bracket).some(m => m.winner);
}

function buildGroups(parts, numGroups) {
    const buckets = Array.from({ length: numGroups }, () => []);
    shuffle(parts).forEach((player, idx) => buckets[idx % numGroups].push(player));
    return buckets.map((groupPlayers, i) => {
        const matches = [];
        for (let j = 0; j < groupPlayers.length; j++) {
            for (let k = j + 1; k < groupPlayers.length; k++) {
                matches.push({ p1: groupPlayers[j], p2: groupPlayers[k], s1: 0, s2: 0, played: false });
            }
        }
        return { id: `Grupo ${String.fromCharCode(65 + i)}`, players: groupPlayers, matches };
    });
}

function initialBracketData(format, parts, settings) {
    if (format === 'BRACKET') return generateBracket(parts, settings.thirdPlace);
    if (format === 'GROUPS_BRACKET') return { phase: 'GROUPS', groups: buildGroups(parts, settings.numGroups), bracket: null };
    return {};
}

// --- Helpers de permisos -------------------------------------------------------

function listContains(serialized, username) {
    if (!username) return false;
    const list = parseJson(serialized, []);
    return Array.isArray(list) && list.some(name => typeof name === 'string' && name.trim().toLowerCase() === username);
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

// --- Programa de juegos y premio ---------------------------------------------

// [{ game, count }] -> lista validada, o null.
function parseGames(raw, mode) {
    if (raw === undefined || raw === null || (Array.isArray(raw) && raw.length === 0)) {
        return mode === 'TIMED' ? null : [];
    }
    if (!Array.isArray(raw) || raw.length > MAX_ITERATIONS) return null;
    const out = [];
    let total = 0;
    for (const item of raw) {
        if (!item || typeof item !== 'object') return null;
        const game = typeof item.game === 'string' ? item.game : '';
        const count = Number(item.count);
        if (!Number.isInteger(count) || count < 1 || count > MAX_ITERATIONS) return null;
        const allowed = mode === 'TIMED' ? isTimedGame(game) : Object.prototype.hasOwnProperty.call(MANUAL_GAMES, game);
        if (!allowed) return null;
        total += count;
        out.push({ game, count });
    }
    if (total < 1 || total > MAX_ITERATIONS) return null;
    return out;
}

function legsOf(tournament) {
    return parseJson(tournament.games, []).flatMap(item => Array(item.count).fill(item.game));
}

function gameLabel(game) {
    return TIMED_GAMES[game]?.label || MANUAL_GAMES[game] || game;
}

function prizeAmounts(total, split) {
    const shares = PRIZE_SPLITS[split] || PRIZE_SPLITS.TOP1;
    const amounts = shares.map(share => Math.floor(total * share));
    amounts[0] += total - amounts.reduce((a, b) => a + b, 0);
    return amounts;
}

function prizeOf(tournament) {
    const prize = parseJson(tournament.prize, {});
    const total = boundedInteger(prize.total, 0, 0, MAX_PRIZE);
    const split = PRIZE_SPLITS[prize.split] ? prize.split : 'TOP1';
    return { total, split, amounts: total > 0 ? prizeAmounts(total, split) : [] };
}

// --- Contrarreloj: resultados de cada enfrentamiento --------------------------

function legOutcome(results, roundKey, leg, a, b) {
    const ra = results[`${roundKey}|${leg}|${a}`];
    const rb = results[`${roundKey}|${leg}|${b}`];
    const done = r => r && r.status !== 'playing';
    if (!done(ra) || !done(rb)) return null;
    if (ra.status === 'solved' && rb.status === 'solved') return ra.ms < rb.ms ? 'a' : rb.ms < ra.ms ? 'b' : 'draw';
    if (ra.status === 'solved') return 'a';
    if (rb.status === 'solved') return 'b';
    return 'draw';
}

function playerTotals(results, roundKey, legCount, player) {
    let solved = 0;
    let ms = 0;
    for (let leg = 0; leg < legCount; leg++) {
        const run = results[`${roundKey}|${leg}|${nameKey(player)}`];
        if (run?.status === 'solved') { solved++; ms += Number(run.ms) || 0; }
    }
    return { solved, ms };
}

// Gana cada prueba quien la resuelve antes (resolver gana a no resolver).
// Empate a pruebas: más pruebas resueltas y, después, menos tiempo total.
function evaluatePair(tournament, results, roundKey, p1, p2) {
    const legs = legsOf(tournament);
    const a = nameKey(p1);
    const b = nameKey(p2);
    let w1 = 0;
    let w2 = 0;
    let pending = false;
    legs.forEach((_, leg) => {
        const outcome = legOutcome(results, roundKey, leg, a, b);
        if (outcome === null) pending = true;
        else if (outcome === 'a') w1++;
        else if (outcome === 'b') w2++;
    });
    if (pending || legs.length === 0) return { decided: false, s1: w1, s2: w2 };
    let winner = w1 > w2 ? p1 : w2 > w1 ? p2 : null;
    if (!winner) {
        const t1 = playerTotals(results, roundKey, legs.length, p1);
        const t2 = playerTotals(results, roundKey, legs.length, p2);
        if (t1.solved !== t2.solved) winner = t1.solved > t2.solved ? p1 : p2;
        else if (t1.solved > 0 && t1.ms !== t2.ms) winner = t1.ms < t2.ms ? p1 : p2;
    }
    return { decided: true, s1: w1, s2: w2, winner, tie: !winner };
}

function bracketRoundKey(bracket, match) {
    if (match.isThirdPlace) return 'B' + bracket.rounds.length;
    const index = bracket.rounds.findIndex(r => (r.matches || []).some(m => m.id === match.id));
    return 'B' + (index + 1);
}

function currentBracket(tournament, bData) {
    if (tournament.format === 'BRACKET') return bData;
    if (tournament.format === 'GROUPS_BRACKET' && bData.phase === 'BRACKET') return bData.bracket;
    return null;
}

// Anota todo lo que ya se puede decidir con los tiempos. Devuelve true si
// cambió algo.
function applyTimedResults(tournament, results) {
    if (tournament.mode !== 'TIMED' || tournament.status === 'FINISHED') return false;
    let changed = false;
    if (tournament.format === 'LEAGUE') {
        const parts = parseJson(tournament.participants, []);
        const matches = parseJson(tournament.matches, []);
        const has = (x, y) => matches.some(m => (m.p1 === x && m.p2 === y) || (m.p1 === y && m.p2 === x));
        for (let i = 0; i < parts.length; i++) {
            for (let j = i + 1; j < parts.length; j++) {
                if (has(parts[i], parts[j])) continue;
                const result = evaluatePair(tournament, results, 'L', parts[i], parts[j]);
                if (!result.decided) continue;
                matches.push({ p1: parts[i], p2: parts[j], s1: result.s1, s2: result.s2, auto: true });
                changed = true;
            }
        }
        if (changed) tournament.matches = JSON.stringify(matches);
        return changed;
    }

    const bData = parseJson(tournament.bracketData, {});
    if (tournament.format === 'GROUPS_BRACKET' && bData.phase === 'GROUPS') {
        for (const group of bData.groups || []) {
            for (const match of group.matches || []) {
                if (match.played) continue;
                const result = evaluatePair(tournament, results, 'G', match.p1, match.p2);
                if (!result.decided) continue;
                Object.assign(match, { s1: result.s1, s2: result.s2, played: true, auto: true });
                changed = true;
            }
        }
    } else {
        const bracket = currentBracket(tournament, bData);
        if (!bracket) return false;
        let progress = true;
        while (progress) {
            progress = false;
            for (const match of allBracketMatches(bracket)) {
                if (match.winner || !match.p1 || !match.p2 || match.p1 === '???' || match.p2 === '???') continue;
                const result = evaluatePair(tournament, results, bracketRoundKey(bracket, match), match.p1, match.p2);
                if (!result.decided || !result.winner) continue;
                if (applyBracketWinner(bracket, match.id, result.winner)) {
                    match.auto = true;
                    changed = progress = true;
                }
            }
        }
    }
    if (changed) tournament.bracketData = JSON.stringify(bData);
    return changed;
}

// Ronda que le toca jugar ahora a un participante (o null).
function activeRoundFor(tournament, player) {
    if (tournament.mode !== 'TIMED' || tournament.status === 'FINISHED') return null;
    const key = nameKey(player);
    const parts = parseJson(tournament.participants, []);
    if (!parts.some(p => nameKey(p) === key)) return null;
    if (tournament.format === 'LEAGUE') return { roundKey: 'L', label: 'Liguilla', opponent: null };
    const bData = parseJson(tournament.bracketData, {});
    if (tournament.format === 'GROUPS_BRACKET' && bData.phase === 'GROUPS') {
        const group = (bData.groups || []).find(g => (g.players || []).some(p => nameKey(p) === key));
        return group ? { roundKey: 'G', label: `Fase de grupos (${group.id})`, opponent: null } : null;
    }
    const bracket = currentBracket(tournament, bData);
    if (!bracket) return null;
    const match = allBracketMatches(bracket).find(m => !m.winner && m.p1 !== '???' && m.p2 !== '???' &&
        (nameKey(m.p1) === key || nameKey(m.p2) === key));
    if (!match) return null;
    const roundKey = bracketRoundKey(bracket, match);
    const label = match.isThirdPlace ? '3.er puesto' : match.isFinal ? 'Final' : `Ronda ${roundKey.slice(1)}`;
    return { roundKey, label, opponent: nameKey(match.p1) === key ? match.p2 : match.p1, matchId: match.id };
}

// --- Clasificación y podio ----------------------------------------------------

function leagueStandings(tournament, results = {}) {
    const parts = parseJson(tournament.participants, []);
    const matches = parseJson(tournament.matches, []);
    const config = parseJson(tournament.pointsConfig, {});
    const stats = new Map(parts.map(p => [p, { name: p, pts: 0, w: 0, d: 0, l: 0, pf: 0, pc: 0 }]));
    for (const m of matches) {
        const s1 = stats.get(m.p1);
        const s2 = stats.get(m.p2);
        if (!s1 || !s2) continue;
        s1.pf += m.s1; s1.pc += m.s2; s2.pf += m.s2; s2.pc += m.s1;
        if (m.s1 > m.s2) { s1.w++; s2.l++; s1.pts += config.win ?? 3; s2.pts += config.loss ?? 0; }
        else if (m.s1 < m.s2) { s2.w++; s1.l++; s2.pts += config.win ?? 3; s1.pts += config.loss ?? 0; }
        else { s1.d++; s2.d++; s1.pts += config.draw ?? 1; s2.pts += config.draw ?? 1; }
    }
    const legCount = legsOf(tournament).length;
    const list = [...stats.values()].map(s => ({
        ...s,
        ...(tournament.mode === 'TIMED' ? playerTotals(results, 'L', legCount, s.name) : { solved: 0, ms: 0 })
    }));
    list.sort((a, b) => b.pts - a.pts || (b.pf - b.pc) - (a.pf - a.pc) || b.solved - a.solved || a.ms - b.ms);
    return list;
}

function podiumOf(tournament, results = {}) {
    if (tournament.format === 'LEAGUE') return leagueStandings(tournament, results).slice(0, 3).map(s => s.name);
    const bracket = currentBracket(tournament, parseJson(tournament.bracketData, {}));
    if (!bracket?.champion) return [];
    const final = bracket.rounds[bracket.rounds.length - 1]?.matches?.[0];
    const runnerUp = final ? (final.p1 === bracket.champion ? final.p2 : final.p1) : null;
    return [bracket.champion, runnerUp, bracket.thirdPlaceMatch?.winner || null];
}

function finishCheck(tournament, results, now) {
    if (tournament.status === 'FINISHED') return { ok: false, error: 'El torneo ya está cerrado.' };
    const { split } = prizeOf(tournament);
    if (tournament.format === 'LEAGUE') {
        const matches = parseJson(tournament.matches, []);
        if (!matches.length) return { ok: false, error: 'Todavía no hay ningún resultado.' };
        if (tournament.mode === 'TIMED') {
            const n = parseJson(tournament.participants, []).length;
            const complete = matches.length >= (n * (n - 1)) / 2;
            const age = now - Date.parse(tournament.created_at || 0);
            if (!complete && !(age >= LEAGUE_CLOSE_AFTER_MS)) {
                return { ok: false, error: 'Faltan pruebas por jugar. Podrás cerrarlo cuando todos terminen o 24 h después de crearlo.' };
            }
        }
        return { ok: true };
    }
    const bracket = currentBracket(tournament, parseJson(tournament.bracketData, {}));
    if (!bracket?.champion) return { ok: false, error: 'Falta jugar la final.' };
    if (split === 'TOP3' && bracket.thirdPlaceMatch && !bracket.thirdPlaceMatch.winner) {
        return { ok: false, error: 'Falta el partido por el 3.er puesto.' };
    }
    return { ok: true };
}

function hasAnyResult(tournament, engine) {
    if (parseJson(tournament.matches, []).length) return true;
    const bData = parseJson(tournament.bracketData, {});
    if (tournament.format === 'BRACKET' && bracketHasResults(bData)) return true;
    if (tournament.format === 'GROUPS_BRACKET') {
        if (bData.phase !== 'GROUPS') return true;
        if ((bData.groups || []).some(g => (g.matches || []).some(m => m.played))) return true;
    }
    return tournament.mode === 'TIMED' && engine.hasRuns(tournament.id);
}

// --- PDF -------------------------------------------------------------------------

function pdfText(value) {
    return String(value ?? '').replace(/[^\x20-\x7E -ɏ]/gu, '').trim();
}

function formatMs(ms) {
    if (!Number.isFinite(Number(ms))) return '—';
    const total = Math.round(Number(ms) / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}:${String(s).padStart(2, '0')}`;
}

function formatLabel(format) {
    return format === 'LEAGUE' ? 'Liguilla' : format === 'GROUPS_BRACKET' ? 'Grupos + Eliminatorias' : 'Eliminatorias';
}

function buildTournamentPdf(tournament, results = {}) {
    const PDFDocument = require('pdfkit');
    const bData = parseJson(tournament.bracketData, {});
    const bracket = currentBracket(tournament, bData);
    const landscape = Boolean(bracket);
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ margin: 36, size: 'A4', layout: landscape ? 'landscape' : 'portrait' });
        const chunks = [];
        doc.on('data', chunk => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        const fontRegular = path.join(__dirname, '../public/fonts/Poppins-Regular.ttf');
        const fontBold = path.join(__dirname, '../public/fonts/Poppins-Bold.ttf');
        const hasFonts = fs.existsSync(fontRegular) && fs.existsSync(fontBold);
        const REG = hasFonts ? fontRegular : 'Helvetica';
        const BOLD = hasFonts ? fontBold : 'Helvetica-Bold';
        const width = doc.page.width - 72;

        const prize = prizeOf(tournament);
        const program = parseJson(tournament.games, []).map(g => `${gameLabel(g.game)} x${g.count}`).join(' + ');
        doc.font(BOLD).fontSize(20).fillColor('#1e1b4b').text(pdfText(tournament.name).toUpperCase() || 'TORNEO', { align: 'center' });
        if (tournament.description) doc.font(REG).fontSize(10).fillColor('#475569').text(pdfText(tournament.description), { align: 'center' });
        const info = [
            `Organiza: ${pdfText(tournament.creator)}`,
            `Formato: ${formatLabel(tournament.format)}`,
            tournament.mode === 'TIMED' ? 'Contrarreloj' : 'Resultados anotados',
            program ? `Cada enfrentamiento: ${program}` : '',
            prize.total ? `Premio: ${prize.amounts.map((a, i) => `${i + 1}.º ${a}`).join(' / ')} xarcoins` : '',
            `Generado el ${new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}`
        ].filter(Boolean).join('   ·   ');
        doc.moveDown(0.3).font(REG).fontSize(8.5).fillColor('#334155').text(info, { align: 'center' });
        doc.moveDown(0.8);

        const table = (title, headers, rows, colWidths, x = 36) => {
            let y = doc.y;
            if (title) { doc.font(BOLD).fontSize(12).fillColor('#3730a3').text(pdfText(title), x, y); y = doc.y + 4; }
            const draw = (cells, bold, fill) => {
                if (y > doc.page.height - 60) { doc.addPage(); y = 40; }
                if (fill) doc.rect(x, y - 2, colWidths.reduce((a, b) => a + b, 0), 15).fill(fill);
                let cx = x;
                cells.forEach((cell, i) => {
                    doc.font(bold ? BOLD : REG).fontSize(9).fillColor('#0f172a')
                        .text(pdfText(cell), cx + 3, y, { width: colWidths[i] - 6, ellipsis: true, lineBreak: false, align: i === 1 ? 'left' : 'center' });
                    cx += colWidths[i];
                });
                y += 15;
            };
            draw(headers, true, '#e0e7ff');
            rows.forEach((row, i) => draw(row, false, i % 2 ? '#f8fafc' : null));
            doc.x = 36;
            doc.y = y + 10;
        };

        if (tournament.format === 'LEAGUE') {
            const standings = leagueStandings(tournament, results);
            const timed = tournament.mode === 'TIMED';
            table('Clasificación', ['#', 'Participante', 'PTS', 'G', 'E', 'P', 'Dif', ...(timed ? ['Resueltas', 'Tiempo'] : [])],
                standings.map((s, i) => [i + 1, s.name, s.pts, s.w, s.d, s.l, s.pf - s.pc, ...(timed ? [s.solved, formatMs(s.ms)] : [])]),
                timed ? [28, 170, 40, 32, 32, 32, 40, 64, 70] : [28, 220, 50, 40, 40, 40, 50]);
            const matches = parseJson(tournament.matches, []);
            if (matches.length) {
                table('Resultados', ['', 'Enfrentamiento', 'Marcador'],
                    matches.map((m, i) => [i + 1, `${m.p1}  vs  ${m.p2}`, `${m.s1} - ${m.s2}`]), [28, 340, 90]);
            }
        }

        if (tournament.format === 'GROUPS_BRACKET') {
            for (const group of bData.groups || []) {
                const standings = (group.players || []).map(p => ({ name: p, pts: 0, w: 0, d: 0, l: 0 }));
                for (const m of group.matches || []) {
                    if (m.played === false) continue;
                    const a = standings.find(s => s.name === m.p1);
                    const b = standings.find(s => s.name === m.p2);
                    if (!a || !b) continue;
                    if (m.s1 > m.s2) { a.w++; a.pts += 3; b.l++; } else if (m.s1 < m.s2) { b.w++; b.pts += 3; a.l++; } else { a.d++; b.d++; a.pts++; b.pts++; }
                }
                standings.sort((a, b) => b.pts - a.pts);
                table(group.id, ['#', 'Jugador', 'PTS', 'G', 'E', 'P'],
                    standings.map((s, i) => [i + 1, s.name, s.pts, s.w, s.d, s.l]), [28, 200, 45, 35, 35, 35]);
            }
            if (bracket) doc.addPage();
        }

        if (bracket) {
            const rounds = bracket.rounds || [];
            const top = doc.y + 6;
            const bottom = doc.page.height - 50;
            const colW = Math.min(170, (width - 20) / (rounds.length + 1));
            const boxW = colW - 22;
            const positions = new Map();
            rounds.forEach((round, r) => {
                const matches = round.matches || [];
                const slot = (bottom - top - 18) / Math.max(1, matches.length);
                matches.forEach((m, i) => positions.set(m.id, { x: 36 + r * colW, cy: top + 18 + slot * (i + 0.5) }));
            });
            rounds.forEach((round, r) => {
                const matches = round.matches || [];
                const slot = (bottom - top - 18) / Math.max(1, matches.length);
                const boxH = Math.max(18, Math.min(34, slot * 0.8));
                const x = 36 + r * colW;
                doc.font(BOLD).fontSize(9).fillColor('#3730a3')
                    .text(matches[0]?.isFinal ? 'FINAL' : `RONDA ${r + 1}`, x, top, { width: boxW, align: 'center' });
                matches.forEach((m, i) => {
                    const cy = top + 18 + slot * (i + 0.5);
                    const y = cy - boxH / 2;
                    doc.lineWidth(0.8).strokeColor('#6366f1').rect(x, y, boxW, boxH).stroke();
                    doc.moveTo(x, cy).lineTo(x + boxW, cy).strokeColor('#c7d2fe').stroke();
                    const fs1 = Math.max(6, Math.min(9, boxH / 2 - 6));
                    [[m.p1, y], [m.p2, cy]].forEach(([name, py]) => {
                        const won = m.winner && m.winner === name;
                        doc.font(won ? BOLD : REG).fontSize(fs1).fillColor(won ? '#15803d' : '#0f172a')
                            .text(pdfText(name || '???'), x + 4, py + (boxH / 2 - fs1) / 2 - 1, { width: boxW - 8, ellipsis: true, lineBreak: false });
                    });
                    const next = m.nextMatchId ? positions.get(m.nextMatchId) : null;
                    if (next) {
                        const midX = x + boxW + (next.x - x - boxW) / 2;
                        doc.moveTo(x + boxW, cy).lineTo(midX, cy).lineTo(midX, next.cy).lineTo(next.x, next.cy)
                            .strokeColor('#94a3b8').stroke();
                    }
                });
            });
            const x = 36 + rounds.length * colW;
            const mid = (top + bottom) / 2;
            doc.font(BOLD).fontSize(10).fillColor('#b45309').text('CAMPEÓN', x, mid - 24, { width: colW - 10, align: 'center' });
            doc.font(BOLD).fontSize(12).fillColor('#0f172a').text(pdfText(bracket.champion || '—'), x, mid - 8, { width: colW - 10, align: 'center' });
            if (bracket.thirdPlaceMatch) {
                const t3 = bracket.thirdPlaceMatch;
                doc.font(REG).fontSize(8.5).fillColor('#475569')
                    .text(`3.er puesto: ${pdfText(t3.p1)} vs ${pdfText(t3.p2)}${t3.winner ? ` -> ${pdfText(t3.winner)}` : ''}`, x, mid + 24, { width: colW - 10, align: 'center' });
            }
        }

        const state = parseJson(tournament.prizeState, null);
        if (state?.awards?.length) {
            doc.font(BOLD).fontSize(9).fillColor('#15803d')
                .text('Premios: ' + state.awards.map(a => `${a.place}.º ${pdfText(a.name)} ${a.paid ? `+${a.points}` : '(sin cuenta)'}`).join('   '),
                    36, doc.page.height - 44, { width, align: 'center', lineBreak: false });
        }
        doc.end();
    });
}

// --- Módulo ------------------------------------------------------------------------

function createTorneos(options = {}) {
    let db = options.db || null;
    const now = options.now || (() => Date.now());
    const notificationCenter = options.notificationCenter || null;

    function getDb() {
        if (!db) {
            db = new Database(path.join(__dirname, '../arcade.db'));
            try { db.pragma('busy_timeout = 5000'); } catch (_) {}
        }
        if (!db.__torneosReady) {
            ensureSchema(db);
            db.__torneosReady = true;
        }
        return db;
    }

    const engine = createChallengeEngine({
        getDb,
        now,
        wordSource: options.wordSource,
        contextoDistance: options.contextoDistance || ((gameId, word) => require('./contexto').fetchWordDistance(gameId, word)),
        contextoMaxId: options.contextoMaxId || (() => require('./contexto').getTodayGameId(new Date(now())) - 1)
    });

    function center() {
        return notificationCenter || getDefaultNotificationCenter();
    }

    function load(id) {
        if (typeof id !== 'string' || id.length > 100) return null;
        return getDb().prepare('SELECT * FROM torneos WHERE id = ?').get(id) || null;
    }

    function save(t, fields) {
        const sets = fields.map(f => `${f} = ?`).join(', ');
        getDb().prepare(`UPDATE torneos SET ${sets} WHERE id = ?`).run(...fields.map(f => t[f]), t.id);
    }

    function hasUsersTable() {
        return Boolean(getDb().prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get());
    }

    function accountFor(name) {
        const key = nameKey(name);
        if (!key || !hasUsersTable()) return null;
        const hasAccountId = getDb().pragma('table_info("users")').some(c => c.name === 'account_id');
        return getDb().prepare(`SELECT username${hasAccountId ? ', account_id' : ''} FROM users WHERE LOWER(TRIM(username)) = ?`).get(key) || null;
    }

    function dailyQuota(socket) {
        const username = socketUsername(socket);
        if (!username) return { allowed: false, left: 0, limit: 0, rank: 'ANONYMOUS' };
        const rank = isSocketAdmin(socket) ? 'ADMIN' : rankForUsername(getDb(), username);
        const limit = perksFor(rank).tournamentsPerDay;
        if (limit === null) return { allowed: true, left: null, limit: null, rank };
        const used = Number(getDb().prepare('SELECT COUNT(*) AS n FROM tournament_create_log WHERE creator = ? AND day_key = ?')
            .get(username, madridDayKey(new Date(now())))?.n || 0);
        return { allowed: limit > 0 && used < limit, left: Math.max(0, limit - used), limit, rank };
    }

    function withResults(t) {
        const results = t.mode === 'TIMED' ? engine.results(t.id) : {};
        return { ...t, timedResults: results, prizeInfo: prizeOf(t) };
    }

    function broadcast(io) {
        io.emit('torneos_forceRefresh');
    }

    function validateCreate(p, socket) {
        if (!p || typeof p !== 'object' || Array.isArray(p)) return { error: 'Datos no válidos.' };
        if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 100 ||
            typeof p.description !== 'string' || p.description.length > 1000 ||
            typeof p.icon !== 'string' || p.icon.length > 32 || typeof p.layout !== 'string' || p.layout.length > 32 ||
            typeof p.participants !== 'string' || p.participants.length > 5000 ||
            !FORMATS.includes(p.format)) return { error: 'Revisa el nombre, el formato y los participantes.' };
        const mode = p.mode === 'TIMED' ? 'TIMED' : 'MANUAL';
        const games = parseGames(p.games, mode);
        if (!games) {
            return { error: mode === 'TIMED' ? 'Elige al menos una prueba de Sudoku, Wordle o Contexto (máximo 12).' : 'Programa de juegos no válido (máximo 12 iteraciones).' };
        }
        let parts = [...new Set(p.participants.split(',').map(x => x.trim()).filter(Boolean))];
        if (parts.length < 3 || parts.length > 64 || parts.some(part => part.length > 64)) return { error: 'Hacen falta entre 3 y 64 participantes distintos.' };
        if (new Set(parts.map(nameKey)).size !== parts.length) return { error: 'Hay participantes repetidos.' };

        const prizeTotal = boundedInteger(p.prizeTotal ?? 0, -1, 0, MAX_PRIZE);
        if (prizeTotal < 0) return { error: `El premio va de 0 a ${MAX_PRIZE} xarcoins.` };
        const split = PRIZE_SPLITS[p.prizeSplit] ? p.prizeSplit : 'TOP1';
        const creator = socketUsername(socket);

        // Contrarreloj o con premio: los participantes tienen que ser cuentas.
        if (mode === 'TIMED' || prizeTotal > 0) {
            const missing = [];
            parts = parts.map(name => {
                const account = accountFor(name);
                if (!account) missing.push(name);
                return account ? account.username : name;
            });
            if (missing.length) {
                return { error: `${mode === 'TIMED' ? 'En contrarreloj' : 'Con premio'} todos los participantes deben ser usuarios registrados. No existen: ${missing.slice(0, 5).join(', ')}.` };
            }
        }
        if (prizeTotal > 0 && mode === 'MANUAL' && parts.some(name => nameKey(name) === creator)) {
            return { error: 'Con premio y resultados anotados a mano, el organizador no puede participar.' };
        }
        if (prizeTotal > 0 && parts.length <= PRIZE_SPLITS[split].length) {
            return { error: 'Con premio debe haber más participantes que puestos premiados.' };
        }

        const groupCount = boundedInteger(p.numGroups, 2, 2, Math.min(16, parts.length));
        if (p.format === 'GROUPS_BRACKET' && groupCount * 2 > parts.length) return { error: `Para ${groupCount} grupos necesitas al menos ${groupCount * 2} participantes.` };
        const points = value => Number.isInteger(Number(value)) && Number(value) >= -100 && Number(value) <= 100 ? Number(value) : null;
        const win = points(p.ptsWin);
        const draw = points(p.ptsDraw);
        const loss = points(p.ptsLoss);
        if (win === null || draw === null || loss === null) return { error: 'Puntuación de liguilla no válida.' };

        return { mode, games, parts, prizeTotal, split, groupCount, pointsConfig: { win, draw, loss } };
    }

    function settingsFrom(p, base, groupCount, split) {
        const formatNeedsThird = split === 'TOP3';
        return {
            ...base,
            icon: typeof p.icon === 'string' && p.icon.length <= 32 ? p.icon : (base.icon || '🏆'),
            layout: typeof p.layout === 'string' && p.layout.length <= 32 ? p.layout : (base.layout || 'SINGLE'),
            thirdPlace: p.thirdPlace === true || formatNeedsThird,
            numGroups: groupCount,
            advanceMethod: ['ORDER', 'RANDOM', 'MANUAL'].includes(p.advanceMethod) ? p.advanceMethod : 'ORDER',
            playersPerGroup: boundedInteger(p.playersPerGroup, 4, 2, 16)
        };
    }

    async function payPrizes(io, t) {
        const prize = prizeOf(t);
        const results = t.mode === 'TIMED' ? engine.results(t.id) : {};
        const podium = podiumOf(t, results);
        const database = getDb();
        ensurePlayerPointsTable(database);
        const awards = [];
        const paid = [];
        const tx = database.transaction(() => {
            const claimed = database.prepare("UPDATE torneos SET status = 'FINISHED' WHERE id = ? AND COALESCE(status, 'OPEN') != 'FINISHED'").run(t.id);
            if (claimed.changes !== 1) throw new Error('El torneo ya está cerrado.');
            prize.amounts.forEach((points, i) => {
                const name = podium[i];
                if (!name || points <= 0) return;
                const account = accountFor(name);
                const excluded = t.mode !== 'TIMED' && nameKey(name) === nameKey(t.creator);
                if (!account || excluded) {
                    awards.push({ place: i + 1, name, points, paid: false });
                    return;
                }
                const entry = {
                    id: 'pts_' + Date.now() + '_' + randomUUID().slice(0, 12),
                    player: nameKey(account.username),
                    points,
                    source: 'torneos',
                    room: 'torneos',
                    reason: `Premio torneo «${String(t.name).slice(0, 80)}»: ${i + 1}.º puesto`,
                    createdAt: new Date(now()).toISOString()
                };
                database.prepare(`
                    INSERT INTO player_points (id, player, points, source, room, reason, createdAt, account_id)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `).run(entry.id, entry.player, entry.points, entry.source, entry.room, entry.reason, entry.createdAt, account.account_id || null);
                awards.push({ place: i + 1, name: account.username, points, paid: true });
                paid.push({ entry, accountId: account.account_id || null, place: i + 1 });
            });
            t.status = 'FINISHED';
            t.prizeState = JSON.stringify({ at: new Date(now()).toISOString(), podium, awards });
            database.prepare('UPDATE torneos SET prizeState = ? WHERE id = ?').run(t.prizeState, t.id);
        });
        tx.immediate();

        for (const { entry, accountId, place } of paid) {
            try {
                const total = accountId ? getAccountPointsTotal(database, accountId) : null;
                io?.emit?.('points:updated', { player: entry.player, totalPoints: total, entry });
            } catch (_) {}
            try {
                center()?.publishGeneral({
                    id: `torneos:premio:${t.id}:${place}`,
                    accountId,
                    player: entry.player,
                    type: 'reward',
                    game: 'torneos',
                    summary: `+${entry.points} & torneo`,
                    description: `Has quedado ${place}.º en el torneo «${t.name}»: +${entry.points} xarcoins de premio.`
                });
            } catch (_) {}
        }
        return { podium, awards };
    }

    function handleSocket(io, socket) {
        const ack = (callback, payload) => { if (typeof callback === 'function') callback(payload); };

        socket.on('torneos_checkPremium', (_username, callback) => {
            if (typeof callback !== 'function') return;
            const quota = dailyQuota(socket);
            callback({
                ...quota,
                rankLabel: perksFor(quota.rank).label,
                catalog: {
                    timed: Object.entries(TIMED_GAMES).map(([key, g]) => ({ key, label: g.label, icon: g.icon })),
                    manual: Object.entries(MANUAL_GAMES).map(([key, label]) => ({ key, label }))
                },
                maxIterations: MAX_ITERATIONS,
                maxPrize: MAX_PRIZE
            });
        });

        socket.on('torneos_requestData', () => {
            const all = getDb().prepare('SELECT * FROM torneos').all().filter(t => canViewTournament(socket, t)).map(withResults);
            socket.emit('torneos_data', all);
        });

        socket.on('torneos_create', (p, callback) => {
            const creator = socketUsername(socket);
            if (!creator) return ack(callback, { success: false, error: 'Inicia sesión para crear torneos.' });
            const quota = dailyQuota(socket);
            if (!quota.allowed) {
                return ack(callback, { success: false, error: quota.limit
                    ? `Con tu rango puedes crear ${quota.limit} torneo${quota.limit === 1 ? '' : 's'} al día. Mañana podrás crear más.`
                    : 'Solo los usuarios registrados pueden crear torneos.' });
            }
            const checked = validateCreate(p, socket);
            if (checked.error) return ack(callback, { success: false, error: checked.error });
            const { mode, games, parts, prizeTotal, split, groupCount, pointsConfig } = checked;

            const id = 'T_' + randomUUID();
            const manualPrize = prizeTotal > 0 && mode === 'MANUAL';
            const listOf = value => typeof value === 'string' ? value.split(',').map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 100) : [];
            const viewWhitelist = listOf(p.viewWhitelist);
            const editWhitelist = manualPrize ? [] : listOf(p.editWhitelist);
            const settings = settingsFrom(p, {}, groupCount, split);
            const bData = initialBracketData(p.format, parts, settings);
            const createdAt = new Date(now()).toISOString();

            const database = getDb();
            database.transaction(() => {
                database.prepare(`INSERT INTO torneos (id, creator, name, description, isPublicView, viewWhitelist, isPublicEdit, editWhitelist, format, pointsConfig, settings, participants, bracketData, matches,
                        mode, games, prize, prizeState, seed, created_at, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')
                `).run(id, creator, p.name.trim(), p.description.slice(0, 1000), p.isPublicView ? 1 : 0, JSON.stringify(viewWhitelist),
                    (p.isPublicEdit && !manualPrize) ? 1 : 0, JSON.stringify(editWhitelist), p.format, JSON.stringify(pointsConfig),
                    JSON.stringify(settings), JSON.stringify(parts), JSON.stringify(bData), '[]',
                    mode, JSON.stringify(games), JSON.stringify({ total: prizeTotal, split }), null, randomUUID(), createdAt);
                database.prepare('INSERT INTO tournament_create_log (creator, day_key, tournament_id, created_at) VALUES (?, ?, ?, ?)')
                    .run(creator, madridDayKey(new Date(now())), id, createdAt);
            })();

            broadcast(io);
            ack(callback, { success: true, id, left: quota.left === null ? null : quota.left - 1 });
        });

        socket.on('torneos_delete', (data) => {
            const tournament = load(data?.id);
            if (!tournament || !canManageTournament(socket, tournament)) return;
            getDb().prepare('DELETE FROM torneos WHERE id = ?').run(tournament.id);
            engine.removeTournament(tournament.id);
            broadcast(io);
        });

        // Cambio de formato (solo el creador o el admin y sin resultados).
        socket.on('torneos_setFormat', (p, callback) => {
            const t = load(p?.id);
            if (!t || !canManageTournament(socket, t)) return ack(callback, { success: false, error: 'Solo el creador puede cambiar el formato.' });
            if (t.status === 'FINISHED') return ack(callback, { success: false, error: 'El torneo ya está cerrado.' });
            if (!FORMATS.includes(p.format)) return ack(callback, { success: false, error: 'Formato no válido.' });
            if (hasAnyResult(t, engine)) return ack(callback, { success: false, error: 'Ya hay resultados: el formato no se puede cambiar.' });
            const parts = parseJson(t.participants, []);
            const groupCount = boundedInteger(p.numGroups, 2, 2, Math.min(16, parts.length));
            if (p.format === 'GROUPS_BRACKET' && groupCount * 2 > parts.length) {
                return ack(callback, { success: false, error: `Para ${groupCount} grupos necesitas al menos ${groupCount * 2} participantes.` });
            }
            const settings = settingsFrom(p, parseJson(t.settings, {}), groupCount, prizeOf(t).split);
            t.format = p.format;
            t.settings = JSON.stringify(settings);
            t.bracketData = JSON.stringify(initialBracketData(p.format, parts, settings));
            t.matches = '[]';
            save(t, ['format', 'settings', 'bracketData', 'matches']);
            broadcast(io);
            ack(callback, { success: true });
        });

        socket.on('torneos_randomize', (data) => {
            const t = load(data?.id);
            if (!t || t.status === 'FINISHED' || !canEditTournament(socket, t) || t.format !== 'BRACKET') return;
            const settings = parseJson(t.settings, {});
            if (bracketHasResults(parseJson(t.bracketData, {}))) return;
            // Contrarreloj: con tiempos ya hechos no se puede volver a sortear.
            if (t.mode === 'TIMED' && engine.hasRuns(t.id)) return;
            t.bracketData = JSON.stringify(generateBracket(parseJson(t.participants, []), settings.thirdPlace));
            save(t, ['bracketData']);
            broadcast(io);
        });

        socket.on('torneos_setByes', (data) => {
            if (!data || !Array.isArray(data.byes) || data.byes.length > 64 || data.byes.some(name => typeof name !== 'string' || name.length > 64)) return;
            const t = load(data.id);
            if (!t || t.status === 'FINISHED' || !canEditTournament(socket, t) || t.format !== 'BRACKET') return;
            const settings = parseJson(t.settings, {});
            const participants = parseJson(t.participants, []);
            let nextPower = 2;
            while (nextPower < participants.length) nextPower *= 2;
            if (new Set(data.byes).size !== data.byes.length || data.byes.length !== nextPower - participants.length ||
                data.byes.some(name => !participants.includes(name))) return;
            if (bracketHasResults(parseJson(t.bracketData, {}))) return;
            if (t.mode === 'TIMED' && engine.hasRuns(t.id)) return;
            t.bracketData = JSON.stringify(generateBracket(participants, settings.thirdPlace, data.byes));
            save(t, ['bracketData']);
            broadcast(io);
        });

        socket.on('torneos_advanceToBracket', (data) => {
            const t = load(data?.id);
            if (!t || t.status === 'FINISHED' || !canEditTournament(socket, t) || t.format !== 'GROUPS_BRACKET') return;
            const bData = parseJson(t.bracketData, {});
            if (bData.phase !== 'GROUPS') return;
            // Contrarreloj: no se cierra la fase de grupos con pruebas a medias.
            if (t.mode === 'TIMED' && (bData.groups || []).some(g => (g.matches || []).some(m => !m.played))) return;
            const settings = parseJson(t.settings, {});
            const advancingPlayers = [];

            (bData.groups || []).forEach(group => {
                const standings = (group.players || []).map(p => ({ name: p, pts: 0, pf: 0, pc: 0 }));
                (group.matches || []).forEach(m => {
                    if (m.played === false) return;
                    const p1 = standings.find(s => s.name === m.p1);
                    const p2 = standings.find(s => s.name === m.p2);
                    if (!p1 || !p2) return;
                    p1.pf += m.s1; p1.pc += m.s2; p2.pf += m.s2; p2.pc += m.s1;
                    if (m.s1 > m.s2) p1.pts += 3;
                    else if (m.s1 < m.s2) p2.pts += 3;
                    else { p1.pts += 1; p2.pts += 1; }
                });
                standings.sort((a, b) => b.pts - a.pts || (b.pf - b.pc) - (a.pf - a.pc));
                advancingPlayers.push(...standings.slice(0, 2).map(s => s.name));
            });

            let bracketPlayers;
            if (settings.advanceMethod === 'ORDER' && advancingPlayers.length === 4) {
                const [a0, a1, b0, b1] = advancingPlayers;
                bracketPlayers = [a0, b1, a1, b0];
            } else if (settings.advanceMethod === 'RANDOM') {
                bracketPlayers = shuffle(advancingPlayers);
            } else {
                bracketPlayers = advancingPlayers;
            }

            bData.phase = 'BRACKET';
            bData.bracket = generateBracket(bracketPlayers, settings.thirdPlace);
            t.bracketData = JSON.stringify(bData);
            save(t, ['bracketData']);
            broadcast(io);
        });

        socket.on('torneos_addResult', (p, callback) => {
            if (!p || typeof p !== 'object' || Array.isArray(p)) return;
            const t = load(p.tournamentId);
            if (!t || !canEditTournament(socket, t)) return;
            if (t.status === 'FINISHED') return ack(callback, { success: false, error: 'El torneo ya está cerrado.' });
            const bData = parseJson(t.bracketData, {});
            const timed = t.mode === 'TIMED';
            const validScore = () => typeof p.p1 === 'string' && p.p1.length <= 64 && typeof p.p2 === 'string' && p.p2.length <= 64 && p.p1 !== p.p2 &&
                Number.isInteger(p.s1) && Number.isInteger(p.s2) && p.s1 >= 0 && p.s2 >= 0 && p.s1 <= 999 && p.s2 <= 999;

            if (t.format === 'LEAGUE' || (t.format === 'GROUPS_BRACKET' && bData.phase === 'GROUPS')) {
                if (timed) return ack(callback, { success: false, error: 'En contrarreloj los resultados los anota el servidor con los tiempos.' });
                if (!validScore()) return;
                if (t.format === 'LEAGUE') {
                    const participants = parseJson(t.participants, []);
                    if (!participants.includes(p.p1) || !participants.includes(p.p2)) return;
                    const matches = parseJson(t.matches, []);
                    matches.push({ p1: p.p1, p2: p.p2, s1: p.s1, s2: p.s2 });
                    t.matches = JSON.stringify(matches);
                    save(t, ['matches']);
                } else {
                    for (const group of bData.groups || []) {
                        const direct = (group.matches || []).find(m => m.p1 === p.p1 && m.p2 === p.p2);
                        const reverse = (group.matches || []).find(m => m.p1 === p.p2 && m.p2 === p.p1);
                        if (direct) { Object.assign(direct, { s1: p.s1, s2: p.s2, played: true }); break; }
                        if (reverse) { Object.assign(reverse, { s1: p.s2, s2: p.s1, played: true }); break; }
                    }
                    t.bracketData = JSON.stringify(bData);
                    save(t, ['bracketData']);
                }
            } else {
                if ((typeof p.matchId !== 'string' && typeof p.matchId !== 'number') || typeof p.winner !== 'string') return;
                const bracket = currentBracket(t, bData);
                if (!bracket) return;
                const match = allBracketMatches(bracket).find(m => String(m.id) === String(p.matchId));
                if (!match) return;
                if (timed) {
                    // Contrarreloj: solo el creador o el admin, para desempates y
                    // abandonos, y nunca en un enfrentamiento propio.
                    const me = socketUsername(socket);
                    if (!canManageTournament(socket, t)) return ack(callback, { success: false, error: 'En contrarreloj solo el organizador puede resolver empates o abandonos.' });
                    if (!isSocketAdmin(socket) && [match.p1, match.p2].some(n => nameKey(n) === me)) {
                        return ack(callback, { success: false, error: 'No puedes decidir un enfrentamiento en el que juegas.' });
                    }
                }
                if (!applyBracketWinner(bracket, match.id, p.winner)) return;
                t.bracketData = JSON.stringify(bData);
                save(t, ['bracketData']);
            }
            broadcast(io);
            ack(callback, { success: true });
        });

        // --- Contrarreloj ---------------------------------------------------------

        function challengeContext(data) {
            const t = load(data?.id);
            if (!t) return { error: 'Torneo no encontrado.' };
            if (!canViewTournament(socket, t)) return { error: 'No puedes ver este torneo.' };
            const me = socketUsername(socket);
            if (!me) return { error: 'Inicia sesión para jugar el torneo.' };
            const round = activeRoundFor(t, me);
            if (!round) return { error: 'Ahora mismo no tienes ninguna prueba pendiente en este torneo.', t };
            return { t, me, round, legs: legsOf(t) };
        }

        socket.on('torneos_challengeList', (data, callback) => {
            if (typeof callback !== 'function') return;
            const ctx = challengeContext(data);
            if (ctx.error) return callback({ success: false, error: ctx.error });
            const results = engine.results(ctx.t.id);
            callback({
                success: true,
                roundKey: ctx.round.roundKey,
                roundLabel: ctx.round.label,
                opponent: ctx.round.opponent,
                legs: ctx.legs.map((game, leg) => {
                    const run = results[`${ctx.round.roundKey}|${leg}|${ctx.me}`];
                    return { leg, game, label: gameLabel(game), status: run?.status || 'new', ms: run?.ms ?? null };
                })
            });
        });

        socket.on('torneos_challengeOpen', async (data, callback) => {
            if (typeof callback !== 'function') return;
            const ctx = challengeContext(data);
            if (ctx.error) return callback({ success: false, error: ctx.error });
            const leg = Number(data.leg);
            if (!Number.isInteger(leg) || leg < 0 || leg >= ctx.legs.length) return callback({ success: false, error: 'Prueba no válida.' });
            try {
                const view = await engine.open(ctx.t, ctx.round.roundKey, leg, ctx.legs[leg], ctx.me);
                callback({ success: true, view, label: gameLabel(ctx.legs[leg]) });
            } catch (error) {
                callback({ success: false, error: error.message || 'No se pudo abrir la prueba.' });
            }
        });

        socket.on('torneos_challengeAction', async (data, callback) => {
            if (typeof callback !== 'function') return;
            const ctx = challengeContext(data);
            if (ctx.error) return callback({ success: false, error: ctx.error });
            const leg = Number(data.leg);
            if (!Number.isInteger(leg) || leg < 0 || leg >= ctx.legs.length) return callback({ success: false, error: 'Prueba no válida.' });
            const type = ['guess', 'check', 'save', 'giveUp'].includes(data.type) ? data.type : 'guess';
            try {
                const outcome = await engine.act(ctx.t, ctx.round.roundKey, leg, ctx.me, {
                    type, board: data.board, word: data.word
                });
                if (outcome.error) return callback({ success: false, error: outcome.error });
                if (outcome.finished) {
                    const fresh = load(ctx.t.id);
                    if (fresh && applyTimedResults(fresh, engine.results(fresh.id))) {
                        save(fresh, ['matches', 'bracketData']);
                    }
                    broadcast(io);
                }
                callback({ success: true, view: outcome.view, message: outcome.message || '' });
            } catch (error) {
                callback({ success: false, error: error.message || 'Error en la prueba.' });
            }
        });

        // --- Cierre, premios y PDF ------------------------------------------------

        socket.on('torneos_finish', async (data, callback) => {
            const t = load(data?.id);
            if (!t || !canManageTournament(socket, t)) return ack(callback, { success: false, error: 'Solo el organizador puede cerrar el torneo.' });
            const check = finishCheck(t, engine.results(t.id), now());
            if (!check.ok && !(isSocketAdmin(socket) && data?.force === true && t.status !== 'FINISHED')) {
                return ack(callback, { success: false, error: check.error });
            }
            try {
                const result = await payPrizes(io, t);
                broadcast(io);
                ack(callback, { success: true, ...result });
            } catch (error) {
                ack(callback, { success: false, error: error.message || 'No se pudo cerrar el torneo.' });
            }
        });

        socket.on('torneos_pdf', async (data, callback) => {
            if (typeof callback !== 'function') return;
            const t = load(data?.id);
            if (!t || !canViewTournament(socket, t)) return callback({ success: false, error: 'Torneo no encontrado.' });
            try {
                const buffer = await buildTournamentPdf(t, t.mode === 'TIMED' ? engine.results(t.id) : {});
                const safeName = pdfText(t.name).replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60) || 'torneo';
                callback({ success: true, fileName: `torneo_${safeName}.pdf`, data: buffer.toString('base64') });
            } catch (error) {
                console.error('[torneos] PDF:', error);
                callback({ success: false, error: 'No se pudo generar el PDF.' });
            }
        });
    }

    return { handleSocket, getDb };
}

function ensureColumn(db, tableName, columnName, type = 'TEXT') {
    const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
    if (!cols.find(c => c.name === columnName)) db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${type}`).run();
}

function ensureSchema(db) {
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
    for (const column of ['settings', 'mode', 'games', 'prize', 'prizeState', 'seed', 'created_at', 'status']) {
        ensureColumn(db, 'torneos', column);
    }
    db.exec(`
        CREATE TABLE IF NOT EXISTS tournament_create_log (
            creator TEXT NOT NULL,
            day_key TEXT NOT NULL,
            tournament_id TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_tournament_create_log ON tournament_create_log (creator, day_key);
    `);
}

const defaultTorneos = createTorneos();

module.exports = {
    init: () => {},
    handleSocket: defaultTorneos.handleSocket,
    createTorneos,
    generateBracket,
    applyBracketWinner,
    evaluatePair,
    applyTimedResults,
    activeRoundFor,
    leagueStandings,
    podiumOf,
    prizeAmounts,
    parseGames,
    buildTournamentPdf,
    MANUAL_GAMES,
    PRIZE_SPLITS,
    MAX_PRIZE
};
