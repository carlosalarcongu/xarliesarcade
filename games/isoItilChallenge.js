const { recordPlayerRoomAccess } = require('../lib/playerRoomStats');
const { canSocketCreateRoom, getRoomCreationStatus, registerCreatedRoom, unregisterCreatedRoom } = require('../lib/socketAuthorization');
'use strict';

const crypto = require('node:crypto');
const Utils = require('./utils');
const questionBank = require('./isoItilQuestions');
const { HANGMAN_ITEMS, TABOO_CARDS, ROULETTE_PANELS } = require('./isoItilModesData');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_PREFIX = 'iso-itil:';
const MAX_PLAYERS = 80;

const VALID_MODES = new Set(['QUIZ', 'HANGMAN', 'TABOO', 'ROULETTE']);
const VALID_TEAM_MODES = new Set(['NONE', 'RANDOM', 'MANUAL']);
const TEAM_PRESETS = [
    { id: 'TEAM_1', name: 'Equipo Rojo', color: '#ff4757' },
    { id: 'TEAM_2', name: 'Equipo Azul', color: '#0095f6' },
    { id: 'TEAM_3', name: 'Equipo Verde', color: '#2ed573' },
    { id: 'TEAM_4', name: 'Equipo Dorado', color: '#ffa502' }
];
const ROULETTE_WEDGES = [100, 150, 200, 250, 300, 500, 'PIERDE TURNO', 'QUIEBRA'];
const VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);
const VOWEL_COST = 150;

function normalizeText(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim();
}

function maskLetters(text, revealedSet) {
    return Array.from(text).map((ch) => {
        if (!/[A-Z0-9]/.test(ch)) return ch;
        return revealedSet.has(ch) ? ch : '_';
    });
}

function createEngine(options = {}) {
    const matches = new Map();
    const now = options.now || Date.now;
    const schedule = options.schedule || setTimeout;
    const cancel = options.cancel || clearTimeout;
    const random = options.random || Math.random;
    let io = null;
    let cleanupTimer = null;

    const token = () => crypto.randomBytes(24).toString('hex');
    const code = () => Array.from({ length: 6 }, () => CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]).join('');
    const roomName = (game) => `${ROOM_PREFIX}${game.code}`;

    const publicPlayers = (game) => [...game.players.values()]
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'))
        .map(({ id, name, score, online, answered, teamId }) => ({
            id,
            name,
            score,
            online,
            answered: Boolean(answered),
            teamId: teamId || null
        }));

    function buildTeamLeaderboard(game) {
        if (game.teamMode === 'NONE' || !Array.isArray(game.teams) || game.teams.length === 0) return [];
        const players = [...game.players.values()];
        return game.teams
            .map((team) => {
                const members = players.filter((p) => p.teamId === team.id);
                const score = members.reduce((sum, m) => sum + m.score, 0);
                team.score = score;
                return {
                    id: team.id,
                    name: team.name,
                    color: team.color,
                    score,
                    members: members.map((m) => m.name)
                };
            })
            .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'es'));
    }

    const broadcastPlayers = (game) => {
        const players = publicPlayers(game);
        io.to(roomName(game)).emit('iso:players', players);
        io.to(roomName(game)).emit('iso:lobby:update', {
            players,
            teams: game.teams,
            teamMode: game.teamMode,
            mode: game.mode
        });
    };

    const sendError = (socket, message, callback) => {
        const result = { ok: false, error: message };
        socket.emit('iso:error', result);
        if (typeof callback === 'function') callback(result);
    };
    const ack = (callback, payload) => { if (typeof callback === 'function') callback(payload); };

    function createTeams(teamMode, teamCount = 2) {
        if (teamMode === 'NONE') return [];
        const safeCount = Math.max(2, Math.min(4, Math.round(Number(teamCount) || 2)));
        return TEAM_PRESETS.slice(0, safeCount).map((preset) => ({
            id: preset.id,
            name: preset.name,
            color: preset.color,
            score: 0
        }));
    }

    function assignRandomTeams(game) {
        if (game.teamMode === 'NONE' || game.teams.length === 0) return;
        const players = [...game.players.values()];
        for (let i = players.length - 1; i > 0; i -= 1) {
            const j = Math.floor(random() * (i + 1));
            [players[i], players[j]] = [players[j], players[i]];
        }
        players.forEach((player, idx) => {
            player.teamId = game.teams[idx % game.teams.length].id;
        });
    }

    function ensureAllPlayersHaveTeam(game) {
        if (game.teamMode === 'NONE' || game.teams.length === 0) return;
        const players = [...game.players.values()];
        for (const player of players) {
            if (!player.teamId || !game.teams.some((t) => t.id === player.teamId)) {
                const counts = game.teams.map((t) => ({
                    id: t.id,
                    count: players.filter((p) => p.teamId === t.id).length
                }));
                counts.sort((a, b) => a.count - b.count);
                player.teamId = counts[0].id;
            }
        }
    }

    function getActiveActor(game) {
        const players = [...game.players.values()];
        if (players.length === 0) return { player: null, team: null };

        if (game.teamMode !== 'NONE' && game.teams.length > 0) {
            const team = game.teams[game.turnTeamIndex % game.teams.length];
            const onlineMembers = players.filter((p) => p.teamId === team.id && p.online);
            const pool = onlineMembers.length > 0 ? onlineMembers : players.filter((p) => p.teamId === team.id);
            const player = pool.length > 0 ? pool[game.turnPlayerIndex % pool.length] : players[0];
            return { player, team };
        }

        const onlinePlayers = players.filter((p) => p.online);
        const pool = onlinePlayers.length > 0 ? onlinePlayers : players;
        const player = pool[game.turnPlayerIndex % pool.length];
        return { player, team: null };
    }

    function advanceTurnPointer(game) {
        if (game.teamMode !== 'NONE' && game.teams.length > 0) {
            game.turnTeamIndex = (game.turnTeamIndex + 1) % game.teams.length;
            if (game.turnTeamIndex === 0) game.turnPlayerIndex += 1;
        } else {
            game.turnPlayerIndex += 1;
        }
    }

    function chooseQuestions(count) {
        const categories = new Map();
        for (const item of questionBank) {
            if (!categories.has(item.category)) categories.set(item.category, []);
            categories.get(item.category).push(item);
        }
        for (const bucket of categories.values()) {
            for (let i = bucket.length - 1; i > 0; i -= 1) {
                const j = Math.floor(random() * (i + 1));
                [bucket[i], bucket[j]] = [bucket[j], bucket[i]];
            }
        }
        const result = [];
        while (result.length < count) {
            for (const bucket of categories.values()) {
                if (bucket.length && result.length < count) result.push(bucket.pop());
            }
        }
        return result;
    }

    function chooseModeItems(mode, count) {
        if (mode === 'QUIZ') return chooseQuestions(count);
        const source = mode === 'HANGMAN' ? HANGMAN_ITEMS : (mode === 'TABOO' ? TABOO_CARDS : ROULETTE_PANELS);
        const result = [];
        while (result.length < count) {
            const copy = [...source];
            for (let i = copy.length - 1; i > 0; i -= 1) {
                const j = Math.floor(random() * (i + 1));
                [copy[i], copy[j]] = [copy[j], copy[i]];
            }
            result.push(...copy);
        }
        return result.slice(0, count);
    }

    function broadcastHangmanState(game) {
        const st = game.roundState;
        const actor = getActiveActor(game);
        io.to(roomName(game)).emit('iso:hangman:state', {
            number: game.questionIndex + 1,
            total: game.questions.length,
            category: st.item.category,
            hint: st.item.hint,
            masked: maskLetters(st.cleanWord, st.guessed),
            wrongLetters: st.wrongLetters,
            livesLeft: Math.max(0, st.maxErrors - st.wrongLetters.length),
            maxErrors: st.maxErrors,
            activePlayerId: actor.player?.id || null,
            activePlayerName: actor.player?.name || '',
            activeTeamId: actor.team?.id || null,
            activeTeamName: actor.team?.name || null,
            seconds: game.seconds,
            deadlineAt: game.deadlineAt
        });
    }

    function broadcastTabooState(game) {
        const st = game.roundState;
        const basePayload = {
            number: game.questionIndex + 1,
            total: game.questions.length,
            category: st.item.category,
            isIndividual: game.teamMode === 'NONE',
            describerId: st.describerId,
            describerName: st.describerName,
            activeTeamId: st.activeTeamId,
            activeTeamName: st.activeTeamName,
            tabooFouls: st.tabooFouls,
            seconds: game.seconds,
            deadlineAt: game.deadlineAt
        };

        const hostIsPlayer = [...game.players.values()].some((p) => p.socketId === game.hostSocketId);
        if (game.hostSocketId && !hostIsPlayer) {
            io.to(game.hostSocketId).emit('iso:taboo:state', {
                ...basePayload,
                canSeeCard: true,
                card: { word: st.item.word, forbidden: st.item.forbidden }
            });
        }

        for (const player of game.players.values()) {
            if (!player.socketId || !player.online) continue;
            const isDescriber = player.id === st.describerId;
            const isOpposingTeam = game.teamMode !== 'NONE' && st.activeTeamId && player.teamId !== st.activeTeamId;
            const canSeeCard = Boolean(isDescriber || isOpposingTeam);
            io.to(player.socketId).emit('iso:taboo:state', {
                ...basePayload,
                canSeeCard,
                card: canSeeCard ? { word: st.item.word, forbidden: st.item.forbidden } : null
            });
        }
    }

    function broadcastRouletteState(game) {
        const st = game.roundState;
        const actor = getActiveActor(game);
        io.to(roomName(game)).emit('iso:roulette:state', {
            number: game.questionIndex + 1,
            total: game.questions.length,
            category: st.item.category,
            masked: maskLetters(st.cleanPhrase, st.revealed),
            usedLetters: [...st.usedLetters],
            step: st.step,
            currentWedge: st.currentWedge,
            roundPot: st.roundPot,
            vowelCost: VOWEL_COST,
            activePlayerId: actor.player?.id || null,
            activePlayerName: actor.player?.name || '',
            activeTeamId: actor.team?.id || null,
            activeTeamName: actor.team?.name || null,
            seconds: game.seconds,
            deadlineAt: game.deadlineAt
        });
    }

    function emitQuestion(game) {
        const item = game.questions[game.questionIndex];
        game.phase = 'question';
        game.questionStartedAt = now();
        game.deadlineAt = game.questionStartedAt + game.seconds * 1000;
        for (const player of game.players.values()) {
            player.answerIndex = null;
            player.answered = false;
            player.answeredAt = null;
        }
        broadcastPlayers(game);

        if (game.mode === 'QUIZ') {
            game.roundState = null;
            io.to(roomName(game)).emit('iso:question', {
                mode: 'QUIZ',
                number: game.questionIndex + 1,
                total: game.questions.length,
                id: item.id,
                category: item.category,
                difficulty: item.difficulty,
                question: item.question,
                answers: item.answers,
                seconds: game.seconds,
                deadlineAt: game.deadlineAt
            });
        } else if (game.mode === 'HANGMAN') {
            game.roundState = {
                item,
                cleanWord: normalizeText(item.word),
                guessed: new Set(),
                wrongLetters: [],
                maxErrors: 6
            };
            broadcastHangmanState(game);
        } else if (game.mode === 'TABOO') {
            const actor = getActiveActor(game);
            game.roundState = {
                item,
                describerId: actor.player?.id || null,
                describerName: actor.player?.name || 'Jugador',
                activeTeamId: actor.team?.id || null,
                activeTeamName: actor.team?.name || null,
                tabooFouls: 0
            };
            broadcastTabooState(game);
        } else if (game.mode === 'ROULETTE') {
            game.roundState = {
                item,
                cleanPhrase: normalizeText(item.phrase),
                revealed: new Set(),
                usedLetters: new Set(),
                step: 'SPIN',
                currentWedge: null,
                roundPot: 0
            };
            broadcastRouletteState(game);
        }

        if (game.timer) cancel(game.timer);
        game.timer = schedule(() => endQuestion(game, true, false), game.seconds * 1000);
    }

    function emitLeaderboard(game) {
        const players = publicPlayers(game);
        io.to(roomName(game)).emit('iso:leaderboard', players);
        return players;
    }

    function finishGame(game) {
        if (!matches.has(game.code) || game.phase !== 'result') return false;
        if (game.timer) cancel(game.timer);
        game.timer = null;
        game.phase = 'final';
        game.finishedAt = now();
        const leaderboard = publicPlayers(game);
        const teamLeaderboard = buildTeamLeaderboard(game);
        const podium = game.teamMode !== 'NONE' && teamLeaderboard.length > 0
            ? teamLeaderboard.slice(0, 3)
            : leaderboard.slice(0, 3);
        io.to(roomName(game)).emit('iso:final', {
            podium,
            leaderboard,
            teamLeaderboard,
            mode: game.mode,
            teamMode: game.teamMode,
            code: game.code
        });
        return true;
    }

    function endQuestion(game, timedOut = false, solved = false) {
        if (!matches.has(game.code) || game.phase !== 'question') return false;
        if (game.timer) cancel(game.timer);
        game.timer = null;
        game.phase = 'result';
        const item = game.questions[game.questionIndex];

        let result;
        if (game.mode === 'QUIZ') {
            const players = [...game.players.values()];
            const correctCount = players.filter((player) => player.answerIndex === item.correctIndex).length;
            const answersCount = players.filter((player) => Number.isInteger(player.answerIndex)).length;
            result = {
                mode: 'QUIZ',
                number: game.questionIndex + 1,
                total: game.questions.length,
                question: item.question,
                answers: item.answers,
                correctIndex: item.correctIndex,
                explanation: item.explanation,
                source: item.source,
                edition: item.edition,
                correctCount,
                answersCount,
                timedOut,
                leaderboard: emitLeaderboard(game),
                teamLeaderboard: buildTeamLeaderboard(game)
            };
        } else {
            const label = item.word || item.phrase || '';
            result = {
                mode: game.mode,
                solved,
                number: game.questionIndex + 1,
                total: game.questions.length,
                question: label,
                answers: [label],
                correctIndex: 0,
                explanation: item.explanation || item.hint || '',
                source: item.source || 'https://www.iso.org',
                edition: item.edition || 'ISO / ITIL',
                timedOut,
                leaderboard: emitLeaderboard(game),
                teamLeaderboard: buildTeamLeaderboard(game)
            };
            advanceTurnPointer(game);
        }

        const isLastRound = game.questionIndex === game.questions.length - 1;
        result.isLastRound = isLastRound;
        result.nextRoundAt = now() + 6500;
        io.to(roomName(game)).emit('iso:result', result);
        if (isLastRound) {
            game.timer = schedule(() => finishGame(game), 6500);
            return true;
        }
        game.timer = schedule(() => nextQuestion(game), 6500);
        return true;
    }

    function nextQuestion(game) {
        if (!matches.has(game.code) || game.phase !== 'result') return false;
        game.questionIndex += 1;
        if (game.questionIndex >= game.questions.length) {
            game.questionIndex -= 1;
            return finishGame(game);
        }
        emitQuestion(game);
        return true;
    }

    function hostSnapshot(game) {
        return {
            code: game.code,
            phase: game.phase,
            mode: game.mode,
            teamMode: game.teamMode,
            teams: game.teams,
            seconds: game.seconds,
            questionCount: game.questions.length,
            questionNumber: game.questionIndex + 1,
            players: publicPlayers(game)
        };
    }

    function playerSnapshot(game, player) {
        const state = {
            code: game.code,
            phase: game.phase,
            mode: game.mode,
            teamMode: game.teamMode,
            teams: game.teams,
            name: player.name,
            score: player.score,
            players: publicPlayers(game)
        };
        if (game.phase === 'question' && game.mode === 'QUIZ') {
            const q = game.questions[game.questionIndex];
            state.question = {
                number: game.questionIndex + 1,
                total: game.questions.length,
                category: q.category,
                difficulty: q.difficulty,
                question: q.question,
                answers: q.answers,
                seconds: game.seconds,
                deadlineAt: game.deadlineAt,
                answered: Number.isInteger(player.answerIndex)
            };
        } else if (game.phase === 'result' || game.phase === 'final') {
            const item = game.questions[game.questionIndex];
            state.result = {
                number: game.questionIndex + 1,
                total: game.questions.length,
                question: item.question || item.word || item.phrase,
                answers: item.answers || [item.word || item.phrase],
                correctIndex: item.correctIndex ?? 0,
                explanation: item.explanation || item.hint || '',
                source: item.source || 'https://www.iso.org',
                edition: item.edition || 'ISO / ITIL',
                leaderboard: publicPlayers(game),
                teamLeaderboard: buildTeamLeaderboard(game)
            };
        }
        return state;
    }

    function getAuthenticatedPlayer(socket) {
        const identity = socket.data.isoItilPlayer;
        const game = identity && matches.get(identity.code);
        const player = game && game.players.get(identity.id);
        if (!game || !player || player.token !== identity.token || player.socketId !== socket.id) return { game: null, player: null };
        return { game, player };
    }

    function register(socket) {
        if (socket.data.isoItilRegistered) return;
        socket.data.isoItilRegistered = true;

        socket.on('iso:host:create', (payload = {}, callback) => {
            const creationStatus = getRoomCreationStatus(socket);
            if (!creationStatus.allowed) return sendError(socket, creationStatus.reason, callback);
            if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
                return sendError(socket, 'Datos no válidos.', callback);
            }
            const prevHost = socket.data.isoItilHost;
            const prevGame = prevHost && matches.get(prevHost.code);
            if (prevGame && prevGame.hostToken === prevHost.token && prevGame.hostSocketId === socket.id && prevGame.phase === 'lobby') {
                const prevHostPlayer = [...prevGame.players.values()].find((p) => p.socketId === socket.id) || null;
                const existingPayload = {
                    ok: true,
                    code: prevGame.code,
                    hostToken: prevGame.hostToken,
                    playerId: prevHostPlayer ? prevHostPlayer.id : null,
                    playerToken: prevHostPlayer ? prevHostPlayer.token : null,
                    name: prevHostPlayer ? prevHostPlayer.name : null,
                    players: publicPlayers(prevGame),
                    seconds: prevGame.seconds,
                    questionCount: prevGame.questions.length,
                    mode: prevGame.mode,
                    teamMode: prevGame.teamMode,
                    teams: prevGame.teams
                };
                socket.emit('iso:host:created', existingPayload);
                ack(callback, existingPayload);
                return;
            }
            const mode = VALID_MODES.has(payload.mode) ? payload.mode : 'QUIZ';
            const teamMode = VALID_TEAM_MODES.has(payload.teamMode) ? payload.teamMode : 'NONE';
            const seconds = Math.max(10, Math.min(120, Math.round(Number(payload.seconds) || 20)));
            const count = Math.max(1, Math.min(questionBank.length, Math.round(Number(payload.questionCount) || 10)));
            const teams = createTeams(teamMode, payload.teamCount);

            let gameCode;
            const capital = Utils.getRandomCapital([...matches.keys()]);
            gameCode = capital && !matches.has(capital) ? capital : null;
            if (!gameCode) {
                for (let attempt = 0; attempt < 30; attempt += 1) {
                    gameCode = code();
                    if (!matches.has(gameCode)) break;
                    gameCode = null;
                }
            }
            if (!gameCode) return sendError(socket, 'No se pudo generar un código. Inténtalo de nuevo.', callback);
            const game = {
                code: gameCode,
                hostToken: token(),
                hostSocketId: socket.id,
                hostOnline: true,
                mode,
                teamMode,
                teams,
                players: new Map(),
                seconds,
                questions: chooseModeItems(mode, count),
                questionIndex: -1,
                turnTeamIndex: 0,
                turnPlayerIndex: 0,
                roundState: null,
                phase: 'lobby',
                timer: null,
                createdAt: now(),
                updatedAt: now(),
                finishedAt: null
            };
            const hostName = String(payload.name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
            let hostPlayer = null;
            if (hostName.length >= 2) {
                const teamId = game.teamMode === 'RANDOM' && game.teams.length > 0
                    ? game.teams[0].id
                    : null;
                hostPlayer = {
                    id: token().slice(0, 12),
                    token: token(),
                    name: hostName,
                    score: 0,
                    online: true,
                    socketId: socket.id,
                    answerIndex: null,
                    answered: false,
                    teamId
                };
                game.players.set(hostPlayer.id, hostPlayer);
                socket.data.isoItilPlayer = { code: gameCode, id: hostPlayer.id, token: hostPlayer.token };
            }

            matches.set(gameCode, game);
            socket.join(roomName(game));
            socket.data.isoItilHost = { code: gameCode, token: game.hostToken };
            const created = {
                ok: true,
                code: gameCode,
                hostToken: game.hostToken,
                playerId: hostPlayer ? hostPlayer.id : null,
                playerToken: hostPlayer ? hostPlayer.token : null,
                name: hostPlayer ? hostPlayer.name : null,
                players: publicPlayers(game),
                seconds,
                questionCount: count,
                mode,
                teamMode,
                teams
            };
            Utils.notifyHubRoomsChanged();
            try { recordPlayerRoomAccess(db, hostName, 'isoitil'); } catch (_) {}
            socket.emit('iso:host:created', created);
            ack(callback, created);
        });

        socket.on('iso:player:join', (payload = {}, callback) => {
            if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
                return sendError(socket, 'Solicitud no válida.', callback);
            }
            const gameCode = String(payload.code || '').trim().toUpperCase();
            const game = matches.get(gameCode);
            if (!game) return sendError(socket, 'Ese código no existe o la partida ya terminó.', callback);
            if (game.phase !== 'lobby') return sendError(socket, 'La partida ya ha comenzado.', callback);
            const name = String(payload.name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
            if (name.length < 2) return sendError(socket, 'El nombre debe tener entre 2 y 20 caracteres.', callback);
            if (game.players.size >= MAX_PLAYERS) return sendError(socket, 'La sala está llena.', callback);
            const existingPlayer = [...game.players.values()].find((player) => player.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'));
            if (existingPlayer) {
                if (existingPlayer.online) {
                    return sendError(socket, 'Ese nombre ya está en la sala. Elige otro.', callback);
                }
                existingPlayer.online = true;
                existingPlayer.socketId = socket.id;
                game.updatedAt = now();
                socket.join(roomName(game));
                socket.data.isoItilPlayer = { code: gameCode, id: existingPlayer.id, token: existingPlayer.token };
                const rejoined = {
                    ok: true,
                    code: gameCode,
                    playerToken: existingPlayer.token,
                    playerId: existingPlayer.id,
                    name: existingPlayer.name,
                    phase: game.phase,
                    mode: game.mode,
                    teamMode: game.teamMode,
                    teams: game.teams
                };
                socket.emit('iso:player:joined', rejoined);
                ack(callback, rejoined);
                return broadcastPlayers(game);
            }
            const teamId = game.teamMode === 'RANDOM' && game.teams.length > 0
                ? game.teams[game.players.size % game.teams.length].id
                : null;

            const player = {
                id: token().slice(0, 12),
                token: token(),
                name,
                score: 0,
                online: true,
                socketId: socket.id,
                answerIndex: null,
                answered: false,
                teamId
            };
            game.players.set(player.id, player);
            game.updatedAt = now();
            socket.join(roomName(game));
            socket.data.isoItilPlayer = { code: gameCode, id: player.id, token: player.token };
            const joined = {
                ok: true,
                code: gameCode,
                playerToken: player.token,
                playerId: player.id,
                name,
                phase: game.phase,
                mode: game.mode,
                teamMode: game.teamMode,
                teams: game.teams
            };
            Utils.notifyHubRoomsChanged();
            try { recordPlayerRoomAccess(db, playerName, 'isoitil'); } catch (_) {}
            socket.emit('iso:player:joined', joined);
            ack(callback, joined);
            broadcastPlayers(game);
        });

        socket.on('iso:team:select', (payload = {}, callback) => {
            const hostIdentity = socket.data.isoItilHost;
            const playerIdentity = socket.data.isoItilPlayer;
            const gameCode = hostIdentity?.code || playerIdentity?.code;
            const game = gameCode && matches.get(gameCode);
            if (!game || game.phase !== 'lobby' || game.teamMode !== 'MANUAL') {
                return sendError(socket, 'No se pueden cambiar equipos ahora.', callback);
            }
            const teamId = typeof payload?.teamId === 'string' ? payload.teamId : '';
            if (!game.teams.some((t) => t.id === teamId)) {
                return sendError(socket, 'Equipo no válido.', callback);
            }
            const isHost = hostIdentity && game.hostSocketId === socket.id && game.hostToken === hostIdentity.token;
            const targetId = isHost && typeof payload.playerId === 'string' ? payload.playerId : playerIdentity?.id;
            const targetPlayer = targetId && game.players.get(targetId);
            if (!targetPlayer) return sendError(socket, 'Jugador no encontrado.', callback);

            targetPlayer.teamId = teamId;
            game.updatedAt = now();
            broadcastPlayers(game);
            ack(callback, { ok: true });
        });

        socket.on('iso:team:randomize', (payload = {}, callback) => {
            const hostIdentity = socket.data.isoItilHost;
            const game = hostIdentity && matches.get(hostIdentity.code);
            if (!game || game.phase !== 'lobby' || game.teamMode === 'NONE') {
                return sendError(socket, 'Acción no permitida.', callback);
            }
            if (game.hostSocketId !== socket.id && payload?.token !== game.hostToken) {
                return sendError(socket, 'Solo el anfitrión puede mezclar equipos.', callback);
            }
            assignRandomTeams(game);
            game.updatedAt = now();
            broadcastPlayers(game);
            ack(callback, { ok: true });
        });

        socket.on('iso:resume', (payload = {}, callback) => {
            const game = matches.get(String(payload.code || '').toUpperCase());
            if (!game) return sendError(socket, 'La partida ya no está disponible.', callback);
            if (payload.role === 'host' && game.hostToken === payload.token) {
                game.hostSocketId = socket.id;
                game.hostOnline = true;
                game.updatedAt = now();
                socket.data.isoItilHost = { code: game.code, token: game.hostToken };
                const hostPlayer = payload.playerToken
                    ? [...game.players.values()].find((item) => item.token === payload.playerToken)
                    : (payload.playerId ? game.players.get(payload.playerId) : null);
                if (hostPlayer) {
                    hostPlayer.online = true;
                    hostPlayer.socketId = socket.id;
                    socket.data.isoItilPlayer = { code: game.code, id: hostPlayer.id, token: hostPlayer.token };
                }
                socket.join(roomName(game));
                const snapshot = hostSnapshot(game);
                if (hostPlayer) {
                    snapshot.playerId = hostPlayer.id;
                    snapshot.playerToken = hostPlayer.token;
                }
                const resumed = { ok: true, role: 'host', state: snapshot };
                socket.emit('iso:resumed', resumed);
                ack(callback, resumed);
                if (game.phase === 'question') {
                    if (game.mode === 'QUIZ') {
                        const q = game.questions[game.questionIndex];
                        socket.emit('iso:question', { number: game.questionIndex + 1, total: game.questions.length, id: q.id, category: q.category, difficulty: q.difficulty, question: q.question, answers: q.answers, seconds: game.seconds, deadlineAt: game.deadlineAt, answered: Boolean(hostPlayer && Number.isInteger(hostPlayer.answerIndex)) });
                    } else if (game.mode === 'HANGMAN') broadcastHangmanState(game);
                    else if (game.mode === 'TABOO') broadcastTabooState(game);
                    else if (game.mode === 'ROULETTE') broadcastRouletteState(game);
                } else if (game.phase === 'result') {
                    const item = game.questions[game.questionIndex];
                    socket.emit('iso:result', { number: game.questionIndex + 1, total: game.questions.length, question: item.question || item.word || item.phrase, answers: item.answers || [item.word || item.phrase], correctIndex: item.correctIndex ?? 0, explanation: item.explanation || item.hint || '', source: item.source, edition: item.edition, correctCount: [...game.players.values()].filter((it) => it.answerIndex === item.correctIndex).length, answersCount: [...game.players.values()].filter((it) => Number.isInteger(it.answerIndex)).length, leaderboard: publicPlayers(game), teamLeaderboard: buildTeamLeaderboard(game) });
                }
                if (game.phase === 'final') {
                    const leaderboard = publicPlayers(game);
                    const teamLeaderboard = buildTeamLeaderboard(game);
                    const podium = game.teamMode !== 'NONE' && teamLeaderboard.length > 0 ? teamLeaderboard.slice(0, 3) : leaderboard.slice(0, 3);
                    socket.emit('iso:final', { podium, leaderboard, teamLeaderboard, code: game.code });
                }
                return broadcastPlayers(game);
            }
            const player = [...game.players.values()].find((item) => item.token === payload.token);
            if (payload.role === 'player' && player) {
                player.online = true;
                player.socketId = socket.id;
                game.updatedAt = now();
                socket.data.isoItilPlayer = { code: game.code, id: player.id, token: player.token };
                socket.join(roomName(game));
                const resumed = { ok: true, role: 'player', state: playerSnapshot(game, player) };
                socket.emit('iso:resumed', resumed);
                ack(callback, resumed);
                if (game.phase === 'question') {
                    if (game.mode === 'QUIZ') {
                        const q = game.questions[game.questionIndex];
                        socket.emit('iso:question', { number: game.questionIndex + 1, total: game.questions.length, id: q.id, category: q.category, difficulty: q.difficulty, question: q.question, answers: q.answers, seconds: game.seconds, deadlineAt: game.deadlineAt, answered: Number.isInteger(player.answerIndex) });
                    } else if (game.mode === 'HANGMAN') broadcastHangmanState(game);
                    else if (game.mode === 'TABOO') broadcastTabooState(game);
                    else if (game.mode === 'ROULETTE') broadcastRouletteState(game);
                } else if (game.phase === 'result') {
                    const item = game.questions[game.questionIndex];
                    socket.emit('iso:result', { number: game.questionIndex + 1, total: game.questions.length, question: item.question || item.word || item.phrase, answers: item.answers || [item.word || item.phrase], correctIndex: item.correctIndex ?? 0, explanation: item.explanation || item.hint || '', source: item.source, edition: item.edition, correctCount: [...game.players.values()].filter((it) => it.answerIndex === item.correctIndex).length, answersCount: [...game.players.values()].filter((it) => Number.isInteger(it.answerIndex)).length, leaderboard: publicPlayers(game), teamLeaderboard: buildTeamLeaderboard(game) });
                }
                if (game.phase === 'final') {
                    const leaderboard = publicPlayers(game);
                    const teamLeaderboard = buildTeamLeaderboard(game);
                    const podium = game.teamMode !== 'NONE' && teamLeaderboard.length > 0 ? teamLeaderboard.slice(0, 3) : leaderboard.slice(0, 3);
                    socket.emit('iso:final', { podium, leaderboard, teamLeaderboard, code: game.code });
                }
                return broadcastPlayers(game);
            }
            sendError(socket, 'No se pudo recuperar esa sesión.', callback);
        });

        socket.on('iso:host:start', (payload = {}, callback) => {
            const game = matches.get(String(payload.code || '').toUpperCase());
            if (!game || game.hostToken !== payload.token || game.hostSocketId !== socket.id) return sendError(socket, 'Solo el anfitrión puede iniciar esta partida.', callback);
            if (game.phase !== 'lobby') return sendError(socket, 'La partida ya está en marcha.', callback);
            if (game.players.size < 1) return sendError(socket, 'Necesitas al menos una persona para iniciar.', callback);

            if (game.teamMode === 'RANDOM') assignRandomTeams(game);
            else if (game.teamMode === 'MANUAL') ensureAllPlayersHaveTeam(game);

            game.updatedAt = now();
            game.questionIndex = 0;
            const startedPayload = {
                code: game.code,
                total: game.questions.length,
                mode: game.mode,
                teamMode: game.teamMode,
                teams: game.teams
            };
            socket.to(roomName(game)).emit('iso:started', startedPayload);
            socket.emit('iso:started', startedPayload);
            Utils.notifyHubRoomsChanged();
            emitQuestion(game);
            ack(callback, { ok: true });
        });

        // --- MODO 1: QUIZ CLÁSICO ---
        socket.on('iso:player:answer', (payload = {}, callback) => {
            const { game, player } = getAuthenticatedPlayer(socket);
            if (!game || !player) return sendError(socket, 'Tu sesión no está vinculada a esta partida.', callback);
            if (game.mode !== 'QUIZ' || game.phase !== 'question') return sendError(socket, 'Esta pregunta ya está cerrada.', callback);
            if (now() >= game.deadlineAt) return sendError(socket, 'Se acabó el tiempo para responder.', callback);
            if (Number.isInteger(player.answerIndex)) return sendError(socket, 'Ya registramos tu respuesta.', callback);
            const answerIndex = Number(payload.answerIndex);
            if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex > 3) return sendError(socket, 'Respuesta no válida.', callback);
            player.answerIndex = answerIndex;
            player.answered = true;
            player.answeredAt = now();
            const q = game.questions[game.questionIndex];
            const correct = answerIndex === q.correctIndex;
            let points = 0;
            if (correct) {
                const remainingRatio = Math.max(0, (game.deadlineAt - player.answeredAt) / (game.seconds * 1000));
                points = 1000 + Math.floor(500 * remainingRatio);
                player.score += points;
            }
            game.updatedAt = now();
            const receipt = { ok: true, accepted: true, points, answered: true };
            socket.emit('iso:answer:received', receipt);
            ack(callback, receipt);
            broadcastPlayers(game);
        });

        // --- MODO 2: AHORCADO ---
        socket.on('iso:hangman:guess', (payload = {}, callback) => {
            const { game, player } = getAuthenticatedPlayer(socket);
            if (!game || !player || game.mode !== 'HANGMAN' || game.phase !== 'question') {
                return sendError(socket, 'No es momento de jugar.', callback);
            }
            const actor = getActiveActor(game);
            const canAct = game.teamMode === 'NONE'
                ? actor.player?.id === player.id
                : actor.team?.id === player.teamId;
            if (!canAct) return sendError(socket, 'No es tu turno.', callback);

            const letter = normalizeText(payload?.letter);
            if (!/^[A-Z0-9]$/.test(letter)) return sendError(socket, 'Introduce una sola letra válida.', callback);

            const st = game.roundState;
            if (st.guessed.has(letter) || st.wrongLetters.includes(letter)) {
                return sendError(socket, 'Esa letra ya se ha probado.', callback);
            }

            game.updatedAt = now();
            if (st.cleanWord.includes(letter)) {
                st.guessed.add(letter);
                const hits = Array.from(st.cleanWord).filter((c) => c === letter).length;
                player.score += hits * 30;
                const isComplete = Array.from(st.cleanWord).every((c) => !/[A-Z0-9]/.test(c) || st.guessed.has(c));
                if (isComplete) {
                    player.score += 100;
                    ack(callback, { ok: true, hit: true, solved: true });
                    return endQuestion(game, false, true);
                }
            } else {
                st.wrongLetters.push(letter);
                advanceTurnPointer(game);
                if (st.wrongLetters.length >= st.maxErrors) {
                    ack(callback, { ok: true, hit: false, failed: true });
                    return endQuestion(game, false, false);
                }
            }

            broadcastHangmanState(game);
            ack(callback, { ok: true });
        });

        // --- MODO 3: TABÚ ---
        socket.on('iso:taboo:action', (payload = {}, callback) => {
            const hostIdentity = socket.data.isoItilHost;
            const playerIdentity = socket.data.isoItilPlayer;
            const gameCode = hostIdentity?.code || playerIdentity?.code;
            const game = gameCode && matches.get(gameCode);
            if (!game || game.mode !== 'TABOO' || game.phase !== 'question') {
                return sendError(socket, 'Ronda no activa.', callback);
            }

            const st = game.roundState;
            const isHost = hostIdentity && game.hostSocketId === socket.id && game.hostToken === hostIdentity.token;
            const player = playerIdentity ? game.players.get(playerIdentity.id) : null;
            const isDescriber = player && player.socketId === socket.id && player.id === st.describerId;
            const isOpposingTeam = Boolean(
                player && player.socketId === socket.id && player.id !== st.describerId && (
                    game.teamMode === 'NONE' || (st.activeTeamId && player.teamId !== st.activeTeamId)
                )
            );

            const type = payload?.type;
            game.updatedAt = now();

            if (type === 'correct') {
                if (!isHost && !isDescriber) return sendError(socket, 'Solo el descriptor o el anfitrión puede validar.', callback);
                const describer = st.describerId ? game.players.get(st.describerId) : null;
                if (describer) describer.score += 150;
                ack(callback, { ok: true });
                return endQuestion(game, false, true);
            }

            if (type === 'taboo') {
                if (!isHost && !isOpposingTeam) return sendError(socket, 'Solo el equipo rival o el anfitrión puede pitar Tabú.', callback);
                st.tabooFouls += 1;
                const describer = st.describerId ? game.players.get(st.describerId) : null;
                if (describer) describer.score = Math.max(0, describer.score - 50);
                ack(callback, { ok: true });
                return endQuestion(game, false, false);
            }

            if (type === 'skip') {
                if (!isHost && !isDescriber) return sendError(socket, 'No autorizado.', callback);
                ack(callback, { ok: true });
                return endQuestion(game, false, false);
            }

            return sendError(socket, 'Acción Tabú desconocida.', callback);
        });

        // --- MODO 4: LA RULETA DE LA SUERTE ---
        socket.on('iso:roulette:action', (payload = {}, callback) => {
            const { game, player } = getAuthenticatedPlayer(socket);
            if (!game || !player || game.mode !== 'ROULETTE' || game.phase !== 'question') {
                return sendError(socket, 'No es momento de jugar.', callback);
            }

            const actor = getActiveActor(game);
            const isMyTurn = game.teamMode === 'NONE'
                ? actor.player?.id === player.id
                : actor.team?.id === player.teamId;
            if (!isMyTurn) return sendError(socket, 'Es el turno de otro jugador/equipo.', callback);

            const st = game.roundState;
            const type = payload?.type;
            game.updatedAt = now();

            if (type === 'spin') {
                if (st.step !== 'SPIN' && st.step !== 'DECIDE') {
                    return sendError(socket, 'Debes elegir una consonante primero.', callback);
                }
                const wedge = payload?.forcedWedge !== undefined && ROULETTE_WEDGES.includes(payload.forcedWedge)
                    ? payload.forcedWedge
                    : ROULETTE_WEDGES[Math.floor(random() * ROULETTE_WEDGES.length)];

                st.currentWedge = wedge;
                if (wedge === 'QUIEBRA') {
                    st.roundPot = 0;
                    player.score = 0;
                    st.step = 'SPIN';
                    advanceTurnPointer(game);
                    broadcastRouletteState(game);
                    return ack(callback, { ok: true, wedge });
                }
                if (wedge === 'PIERDE TURNO') {
                    st.step = 'SPIN';
                    advanceTurnPointer(game);
                    broadcastRouletteState(game);
                    return ack(callback, { ok: true, wedge });
                }
                st.step = 'GUESS_CONSONANT';
                broadcastRouletteState(game);
                return ack(callback, { ok: true, wedge });
            }

            if (type === 'consonant') {
                if (st.step !== 'GUESS_CONSONANT') return sendError(socket, 'Tira primero de la ruleta.', callback);
                const letter = normalizeText(payload?.letter);
                if (!/^[A-Z]$/.test(letter) || VOWELS.has(letter)) return sendError(socket, 'Elige una consonante válida.', callback);
                if (st.usedLetters.has(letter)) return sendError(socket, 'Esa letra ya está descubierta.', callback);

                st.usedLetters.add(letter);
                const matchesCount = Array.from(st.cleanPhrase).filter((c) => c === letter).length;
                if (matchesCount > 0) {
                    st.revealed.add(letter);
                    st.roundPot += matchesCount * Number(st.currentWedge || 100);
                    st.step = 'DECIDE';
                } else {
                    st.step = 'SPIN';
                    advanceTurnPointer(game);
                }
                broadcastRouletteState(game);
                return ack(callback, { ok: true, matches: matchesCount });
            }

            if (type === 'vowel') {
                if (st.step !== 'DECIDE') return sendError(socket, 'Acierta una consonante antes de comprar vocal.', callback);
                const letter = normalizeText(payload?.letter);
                if (!VOWELS.has(letter) || st.usedLetters.has(letter)) return sendError(socket, 'Vocal no válida o ya comprada.', callback);
                if (st.roundPot < VOWEL_COST) return sendError(socket, `Necesitas al menos ${VOWEL_COST} pts en el bote de ronda.`, callback);

                st.roundPot -= VOWEL_COST;
                st.usedLetters.add(letter);
                const matchesCount = Array.from(st.cleanPhrase).filter((c) => c === letter).length;
                if (matchesCount > 0) {
                    st.revealed.add(letter);
                } else {
                    st.step = 'SPIN';
                    advanceTurnPointer(game);
                }
                broadcastRouletteState(game);
                return ack(callback, { ok: true, matches: matchesCount });
            }

            if (type === 'solve') {
                const guess = normalizeText(payload?.guess);
                if (!guess) return sendError(socket, 'Escribe la solución del panel.', callback);
                if (guess === st.cleanPhrase) {
                    player.score += st.roundPot + 200;
                    ack(callback, { ok: true, solved: true });
                    return endQuestion(game, false, true);
                }
                st.step = 'SPIN';
                advanceTurnPointer(game);
                broadcastRouletteState(game);
                return ack(callback, { ok: true, solved: false });
            }

            return sendError(socket, 'Acción de Ruleta no válida.', callback);
        });

        socket.on('iso:host:next', (payload = {}, callback) => {
            const game = matches.get(String(payload.code || '').toUpperCase());
            if (!game || game.hostToken !== payload.token || game.hostSocketId !== socket.id) return sendError(socket, 'Solo el anfitrión puede avanzar la partida.', callback);
            if (game.phase === 'question') endQuestion(game, false, false);
            else if (game.phase === 'result') nextQuestion(game);
            else return sendError(socket, 'No hay una transición pendiente.', callback);
            ack(callback, { ok: true, phase: game.phase });
        });

                socket.on('iso:leave', (payload = {}, callback) => {
            const gameCode = String(payload?.code || socket.data.isoItilHost?.code || socket.data.isoItilPlayer?.code || '').trim().toUpperCase();
            const game = gameCode && matches.get(gameCode);
            if (!game) {
                socket.data.isoItilHost = null;
                socket.data.isoItilPlayer = null;
                return ack(callback, { ok: true });
            }

            if (typeof socket.leave === 'function') socket.leave(roomName(game));
            const isHost = (payload?.role === 'host' && payload?.token === game.hostToken)
                || (socket.data.isoItilHost?.code === game.code && game.hostSocketId === socket.id);

            if (isHost) {
                socket.data.isoItilHost = null;
                const hostPlayer = [...game.players.values()].find((p) => p.token === payload?.playerToken || p.id === payload?.playerId || p.socketId === socket.id);
                if (hostPlayer) {
                    game.players.delete(hostPlayer.id);
                    socket.data.isoItilPlayer = null;
                }
                game.hostOnline = false;
                game.hostSocketId = null;
                if (game.phase === 'lobby' || game.players.size === 0) {
                    if (game.timer) cancel(game.timer);
                    matches.delete(game.code);
                    Utils.notifyHubRoomsChanged();
                    io.to(roomName(game)).emit('iso:room:closed', { code: game.code });
                } else {
                    game.updatedAt = now();
                    io.to(roomName(game)).emit('iso:host:status', { online: false });
                }
                return ack(callback, { ok: true });
            }

            const playerToken = payload?.token || socket.data.isoItilPlayer?.token;
            const player = [...game.players.values()].find((p) => p.token === playerToken || p.socketId === socket.id);
            if (player) {
                game.players.delete(player.id);
                socket.data.isoItilPlayer = null;
                game.updatedAt = now();
                if (game.players.size === 0 && !game.hostOnline) {
                    if (game.timer) cancel(game.timer);
                    matches.delete(game.code);
                } else {
                    broadcastPlayers(game);
                }
            }
            ack(callback, { ok: true });
        });

        socket.on('iso:host:end', (payload = {}, callback) => {
            const game = matches.get(String(payload.code || '').toUpperCase());
            if (!game || game.hostToken !== payload.token || game.hostSocketId !== socket.id) return sendError(socket, 'Solo el anfitrión puede cerrar la partida.', callback);
            if (game.timer) cancel(game.timer);
            if (game.phase === 'lobby') {
                matches.delete(game.code);
                Utils.notifyHubRoomsChanged();
                io.to(roomName(game)).emit('iso:room:closed', { code: game.code });
                return ack(callback, { ok: true, closed: true });
            }
            game.phase = 'final';
            game.finishedAt = now();
            game.timer = null;
            const leaderboard = publicPlayers(game);
            const teamLeaderboard = buildTeamLeaderboard(game);
            const podium = game.teamMode !== 'NONE' && teamLeaderboard.length > 0
                ? teamLeaderboard.slice(0, 3)
                : leaderboard.slice(0, 3);
            io.to(roomName(game)).emit('iso:final', {
                podium,
                leaderboard,
                teamLeaderboard,
                mode: game.mode,
                teamMode: game.teamMode,
                code: game.code
            });
            ack(callback, { ok: true });
        });

        socket.on('disconnect', () => {
            const hostIdentity = socket.data.isoItilHost;
            const hostGame = hostIdentity && matches.get(hostIdentity.code);
            if (hostGame && hostGame.hostSocketId === socket.id) {
                hostGame.hostOnline = false;
                hostGame.updatedAt = now();
                io.to(roomName(hostGame)).emit('iso:host:status', { online: false });
            }
            const playerIdentity = socket.data.isoItilPlayer;
            const playerGame = playerIdentity && matches.get(playerIdentity.code);
            const player = playerGame && playerGame.players.get(playerIdentity.id);
            if (player && player.socketId === socket.id) {
                player.online = false;
                playerGame.updatedAt = now();
                broadcastPlayers(playerGame);
            }
        });
    }

    function cleanup() {
        const time = now();
        let anyClosed = false;
        for (const [gameCode, game] of matches) {
            const age = time - game.updatedAt;
            const staleLobby = game.phase === 'lobby' && age > 30 * 60 * 1000;
            const oldFinal = game.phase === 'final' && time - (game.finishedAt || game.updatedAt) > 10 * 60 * 1000;
            const stalledGame = game.phase !== 'final' && game.phase !== 'lobby' && time - game.createdAt > 6 * 60 * 60 * 1000;
            let deletedAny = false;
            if (staleLobby || oldFinal || stalledGame) {
                if (game.timer) cancel(game.timer);
                matches.delete(gameCode);
                anyClosed = true;
            }
        }
        if (anyClosed) { Utils.notifyHubRoomsChanged(); }
    }

    function init(socketServer) {
        io = socketServer;
        io.on('connection', register);
        if (options.startCleanup !== false && !cleanupTimer) {
            cleanupTimer = setInterval(cleanup, 60 * 1000);
            if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();
        }
        return engine;
    }

    function handleSocket(socketServer, socket) {
        if (!io) io = socketServer;
        register(socket);
    }

    function getRooms() {
        return [...matches.values()].map((game) => ({
            id: game.code,
            players: game.players.size,
            state: game.phase === 'lobby' ? 'LOBBY' : 'JUGANDO',
            mode: game.mode,
            teamMode: game.teamMode
        }));
    }

    const engine = { init, register, handleSocket, cleanup, matches, questionBank, endQuestion, nextQuestion, getRooms };
    return engine;
}

const defaultEngine = createEngine();
module.exports = { ...defaultEngine, createEngine, questionBank };
