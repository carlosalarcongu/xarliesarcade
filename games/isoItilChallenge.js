'use strict';

const crypto = require('crypto');
const questionBank = require('./isoItilQuestions');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_PREFIX = 'iso-itil:';
const MAX_PLAYERS = 80;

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
        .map(({ id, name, score, online, answered }) => ({ id, name, score, online, answered: Boolean(answered) }));
    const broadcastPlayers = (game) => io.to(roomName(game)).emit('iso:players', publicPlayers(game));
    const sendError = (socket, message, callback) => {
        const result = { ok: false, error: message };
        socket.emit('iso:error', result);
        if (typeof callback === 'function') callback(result);
    };
    const ack = (callback, payload) => { if (typeof callback === 'function') callback(payload); };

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

    function emitQuestion(game) {
        const q = game.questions[game.questionIndex];
        game.phase = 'question';
        game.questionStartedAt = now();
        game.deadlineAt = game.questionStartedAt + game.seconds * 1000;
        for (const player of game.players.values()) {
            player.answerIndex = null;
            player.answered = false;
            player.answeredAt = null;
        }
        broadcastPlayers(game);
        io.to(roomName(game)).emit('iso:question', {
            number: game.questionIndex + 1,
            total: game.questions.length,
            id: q.id,
            category: q.category,
            difficulty: q.difficulty,
            question: q.question,
            answers: q.answers,
            seconds: game.seconds,
            deadlineAt: game.deadlineAt
        });
        if (game.timer) cancel(game.timer);
        game.timer = schedule(() => endQuestion(game, true), game.seconds * 1000);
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
        io.to(roomName(game)).emit('iso:final', { podium: leaderboard.slice(0, 3), leaderboard, code: game.code });
        return true;
    }

    function endQuestion(game, timedOut = false) {
        if (!matches.has(game.code) || game.phase !== 'question') return false;
        if (game.timer) cancel(game.timer);
        game.timer = null;
        game.phase = 'result';
        const q = game.questions[game.questionIndex];
        const players = [...game.players.values()];
        const correctCount = players.filter(player => player.answerIndex === q.correctIndex).length;
        const answersCount = players.filter(player => Number.isInteger(player.answerIndex)).length;
        const result = {
            number: game.questionIndex + 1,
            total: game.questions.length,
            question: q.question,
            answers: q.answers,
            correctIndex: q.correctIndex,
            explanation: q.explanation,
            source: q.source,
            edition: q.edition,
            correctCount,
            answersCount,
            timedOut,
            leaderboard: emitLeaderboard(game)
        };
        io.to(roomName(game)).emit('iso:result', result);
        if (game.questionIndex === game.questions.length - 1) {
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
            seconds: game.seconds,
            questionCount: game.questions.length,
            questionNumber: game.questionIndex + 1,
            players: publicPlayers(game)
        };
    }

    function playerSnapshot(game, player) {
        const state = { code: game.code, phase: game.phase, name: player.name, score: player.score, players: publicPlayers(game) };
        if (game.phase === 'question') {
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
            const q = game.questions[game.questionIndex];
            state.result = {
                number: game.questionIndex + 1,
                total: game.questions.length,
                question: q.question,
                answers: q.answers,
                correctIndex: q.correctIndex,
                explanation: q.explanation,
                source: q.source,
                edition: q.edition,
                leaderboard: publicPlayers(game)
            };
        }
        return state;
    }

    function register(socket) {
        socket.on('iso:host:create', (payload = {}, callback) => {
            const seconds = Math.max(10, Math.min(60, Math.round(Number(payload.seconds) || 20)));
            const count = Math.max(5, Math.min(questionBank.length, Math.round(Number(payload.questionCount) || 10)));
            let gameCode;
            for (let attempt = 0; attempt < 30; attempt += 1) {
                gameCode = code();
                if (!matches.has(gameCode)) break;
                gameCode = null;
            }
            if (!gameCode) return sendError(socket, 'No se pudo generar un código. Inténtalo de nuevo.', callback);
            const game = {
                code: gameCode,
                hostToken: token(),
                hostSocketId: socket.id,
                hostOnline: true,
                players: new Map(),
                seconds,
                questions: chooseQuestions(count),
                questionIndex: -1,
                phase: 'lobby',
                timer: null,
                createdAt: now(),
                updatedAt: now(),
                finishedAt: null
            };
            matches.set(gameCode, game);
            socket.join(roomName(game));
            socket.data.isoItilHost = { code: gameCode, token: game.hostToken };
            const created = { ok: true, code: gameCode, hostToken: game.hostToken, seconds, questionCount: count };
            socket.emit('iso:host:created', created);
            ack(callback, created);
        });

        socket.on('iso:player:join', (payload = {}, callback) => {
            const gameCode = String(payload.code || '').trim().toUpperCase();
            const game = matches.get(gameCode);
            if (!game) return sendError(socket, 'Ese código no existe o la partida ya terminó.', callback);
            if (game.phase !== 'lobby') return sendError(socket, 'La partida ya ha comenzado.', callback);
            const name = String(payload.name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
            if (name.length < 2) return sendError(socket, 'El nombre debe tener entre 2 y 20 caracteres.', callback);
            if (game.players.size >= MAX_PLAYERS) return sendError(socket, 'La sala está llena.', callback);
            if ([...game.players.values()].some(player => player.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es'))) {
                return sendError(socket, 'Ese nombre ya está en la sala. Elige otro.', callback);
            }
            const player = { id: token().slice(0, 12), token: token(), name, score: 0, online: true, socketId: socket.id, answerIndex: null, answered: false };
            game.players.set(player.id, player);
            game.updatedAt = now();
            socket.join(roomName(game));
            socket.data.isoItilPlayer = { code: gameCode, id: player.id, token: player.token };
            const joined = { ok: true, code: gameCode, playerToken: player.token, playerId: player.id, name, phase: game.phase };
            socket.emit('iso:player:joined', joined);
            ack(callback, joined);
            broadcastPlayers(game);
        });

        socket.on('iso:resume', (payload = {}, callback) => {
            const game = matches.get(String(payload.code || '').toUpperCase());
            if (!game) return sendError(socket, 'La partida ya no está disponible.', callback);
            if (payload.role === 'host' && game.hostToken === payload.token) {
                game.hostSocketId = socket.id;
                game.hostOnline = true;
                game.updatedAt = now();
                socket.data.isoItilHost = { code: game.code, token: game.hostToken };
                socket.join(roomName(game));
                const resumed = { ok: true, role: 'host', state: hostSnapshot(game) };
                socket.emit('iso:resumed', resumed);
                ack(callback, resumed);
                if (game.phase === 'question') {
                    const q = game.questions[game.questionIndex];
                    socket.emit('iso:question', { number: game.questionIndex + 1, total: game.questions.length, id: q.id, category: q.category, difficulty: q.difficulty, question: q.question, answers: q.answers, seconds: game.seconds, deadlineAt: game.deadlineAt });
                } else if (game.phase === 'result') {
                    const q = game.questions[game.questionIndex];
                    socket.emit('iso:result', { number: game.questionIndex + 1, total: game.questions.length, question: q.question, answers: q.answers, correctIndex: q.correctIndex, explanation: q.explanation, source: q.source, edition: q.edition, correctCount: [...game.players.values()].filter(item => item.answerIndex === q.correctIndex).length, answersCount: [...game.players.values()].filter(item => Number.isInteger(item.answerIndex)).length, leaderboard: publicPlayers(game) });
                }
                if (game.phase === 'final') socket.emit('iso:final', { podium: publicPlayers(game).slice(0, 3), leaderboard: publicPlayers(game), code: game.code });
                return broadcastPlayers(game);
            }
            const player = [...game.players.values()].find(item => item.token === payload.token);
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
                    const q = game.questions[game.questionIndex];
                    socket.emit('iso:question', { number: game.questionIndex + 1, total: game.questions.length, id: q.id, category: q.category, difficulty: q.difficulty, question: q.question, answers: q.answers, seconds: game.seconds, deadlineAt: game.deadlineAt, answered: Number.isInteger(player.answerIndex) });
                } else if (game.phase === 'result') {
                    const q = game.questions[game.questionIndex];
                    socket.emit('iso:result', { number: game.questionIndex + 1, total: game.questions.length, question: q.question, answers: q.answers, correctIndex: q.correctIndex, explanation: q.explanation, source: q.source, edition: q.edition, correctCount: [...game.players.values()].filter(item => item.answerIndex === q.correctIndex).length, answersCount: [...game.players.values()].filter(item => Number.isInteger(item.answerIndex)).length, leaderboard: publicPlayers(game) });
                }
                if (game.phase === 'final') socket.emit('iso:final', { podium: publicPlayers(game).slice(0, 3), leaderboard: publicPlayers(game), code: game.code });
                return broadcastPlayers(game);
            }
            sendError(socket, 'No se pudo recuperar esa sesión.', callback);
        });

        socket.on('iso:host:start', (payload = {}, callback) => {
            const game = matches.get(String(payload.code || '').toUpperCase());
            if (!game || game.hostToken !== payload.token || game.hostSocketId !== socket.id) return sendError(socket, 'Solo el anfitrión puede iniciar esta partida.', callback);
            if (game.phase !== 'lobby') return sendError(socket, 'La partida ya está en marcha.', callback);
            if (game.players.size < 1) return sendError(socket, 'Necesitas al menos una persona para iniciar.', callback);
            game.updatedAt = now();
            game.questionIndex = 0;
            socket.to(roomName(game)).emit('iso:started', { code: game.code, total: game.questions.length });
            socket.emit('iso:started', { code: game.code, total: game.questions.length });
            emitQuestion(game);
            ack(callback, { ok: true });
        });

        socket.on('iso:player:answer', (payload = {}, callback) => {
            const identity = socket.data.isoItilPlayer;
            const game = identity && matches.get(identity.code);
            const player = game && game.players.get(identity.id);
            if (!game || !player || player.token !== identity.token || player.socketId !== socket.id) return sendError(socket, 'Tu sesión no está vinculada a esta partida.', callback);
            if (game.phase !== 'question') return sendError(socket, 'Esta pregunta ya está cerrada.', callback);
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

        socket.on('iso:host:next', (payload = {}, callback) => {
            const game = matches.get(String(payload.code || '').toUpperCase());
            if (!game || game.hostToken !== payload.token || game.hostSocketId !== socket.id) return sendError(socket, 'Solo el anfitrión puede avanzar la partida.', callback);
            if (game.phase === 'question') endQuestion(game, false);
            else if (game.phase === 'result') nextQuestion(game);
            else return sendError(socket, 'No hay una transición pendiente.', callback);
            ack(callback, { ok: true, phase: game.phase });
        });

        socket.on('iso:host:end', (payload = {}, callback) => {
            const game = matches.get(String(payload.code || '').toUpperCase());
            if (!game || game.hostToken !== payload.token || game.hostSocketId !== socket.id) return sendError(socket, 'Solo el anfitrión puede cerrar la partida.', callback);
            if (game.timer) cancel(game.timer);
            game.phase = 'final';
            game.finishedAt = now();
            game.timer = null;
            const leaderboard = publicPlayers(game);
            io.to(roomName(game)).emit('iso:final', { podium: leaderboard.slice(0, 3), leaderboard, code: game.code });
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
        for (const [gameCode, game] of matches) {
            const age = time - game.updatedAt;
            const staleLobby = game.phase === 'lobby' && age > 30 * 60 * 1000;
            const oldFinal = game.phase === 'final' && time - (game.finishedAt || game.updatedAt) > 10 * 60 * 1000;
            const stalledGame = game.phase !== 'final' && game.phase !== 'lobby' && time - game.createdAt > 90 * 60 * 1000;
            if (staleLobby || oldFinal || stalledGame) {
                if (game.timer) cancel(game.timer);
                matches.delete(gameCode);
            }
        }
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

    const engine = { init, register, cleanup, matches, questionBank, endQuestion, nextQuestion };
    return engine;
}

const defaultEngine = createEngine();
module.exports = { ...defaultEngine, createEngine, questionBank };
