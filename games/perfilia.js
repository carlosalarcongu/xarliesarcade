'use strict';

// PERFILIA · salas multijugador (Socket.IO).
//
// Este módulo solo gestiona salas, identidad, temporizadores y
// sincronización. Las reglas (turnos, puntuación, tablero, ladrillo) viven
// en lib/perfilia/ y el servidor es la única autoridad: el cliente envía
// intenciones (responder, lanzar el ladrillo...) y recibe su propia vista.

const crypto = require('node:crypto');
const path = require('node:path');
const Database = require('better-sqlite3');

const Utils = require('./utils');
const { canSocketCreateRoom } = require('../lib/socketAuthorization');
const activityRewards = require('../lib/activityRewards');
const Engine = require('../lib/perfilia/engine');
const Unimovil = require('../lib/unimovil');
const { RULES, INTENSITY_LEVELS } = require('../lib/perfilia/rules');

const GAME_KEY = 'perfilia';
const ROOM_PREFIX = 'perfilia_';
const MAX_NAME_LENGTH = 20;

const ARCADE_POINTS = Object.freeze({ participation: 5, winner: 10, second: 5 });

function envMs(name, fallback) {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

// Tiempos (configurables por entorno para los tests).
const timings = () => ({
    // Pausa entre rondas: revelación y lanzamiento del ladrillo. Termina
    // antes si todos los conectados pulsan «Listo».
    revealMs: envMs('PERFILIA_REVEAL_MS', 20_000),
    // Solo para tests: sustituye el tiempo de respuesta de la sala.
    answerMs: envMs('PERFILIA_ANSWER_MS', 0) || null,
    // Un anfitrión desconectado conserva el cargo este tiempo.
    hostGraceMs: envMs('PERFILIA_HOST_GRACE_MS', 60_000),
    // Sala sin nadie conectado.
    emptyLobbyMs: envMs('PERFILIA_EMPTY_LOBBY_MS', 10 * 60_000),
    emptyGameMs: envMs('PERFILIA_EMPTY_GAME_MS', 30 * 60_000)
});

const rooms = {};
// Servidor Socket.IO por defecto (init). Cada sala guarda además el suyo
// (room.io), el de los sockets que la usan.
let defaultIo = null;

function ioOf(room) {
    return room?.io || defaultIo;
}

// --- Base de datos (solo lectura de cuentas) ---------------------------------------

let db = null;
function getDb() {
    if (!db) db = new Database(path.join(__dirname, '../arcade.db'));
    return db;
}

function findAccount(username) {
    if (!username) return null;
    try {
        return getDb().prepare(`
            SELECT username, account_id
            FROM users
            WHERE LOWER(TRIM(username)) = ?
            LIMIT 1
        `).get(username) || null;
    } catch (_) {
        return null;
    }
}

// --- Identidad -----------------------------------------------------------------------

function issueResumeToken(player) {
    const token = crypto.randomBytes(32).toString('hex');
    player.resumeTokenHash = crypto.createHash('sha256').update(token).digest('hex');
    return token;
}

function hasValidResumeToken(player, token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token) || !player.resumeTokenHash) {
        return false;
    }
    const candidate = crypto.createHash('sha256').update(token).digest();
    const expected = Buffer.from(player.resumeTokenHash, 'hex');
    return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function authenticatedName(socket) {
    const value = socket?.data?.authenticatedUsername;
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function cleanName(value) {
    if (typeof value !== 'string') return '';
    return value
        .replace(/👑|👤/g, '')
        .replace(/[\u0000-\u001f\u007f<>]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function isValidName(name) {
    return name.length >= 1 && name.length <= MAX_NAME_LENGTH && /^[\p{L}\p{N} ._-]+$/u.test(name);
}

// --- Salas ---------------------------------------------------------------------------

function normalizeRoomId(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toUpperCase()
        .trim();
}

function createRoom() {
    const id = normalizeRoomId(Utils.getRandomCapital(Object.keys(rooms)));
    const room = {
        id,
        createdAt: Date.now(),
        phase: 'LOBBY',
        hostPlayerId: null,
        players: [],
        settings: Engine.normalizeSettings({}),
        // MULTIJUGADOR (cada uno en su móvil) o UNIMÓVIL (un móvil compartido).
        mode: Unimovil.MODES.MULTI,
        localPlayers: [],
        gameMode: null,
        game: null,
        gameId: null,
        rewardedGameIds: new Set(),
        ready: new Set(),
        rematch: new Set(),
        timers: { answer: null, reveal: null, empty: null, host: null }
    };
    rooms[id] = room;
    Utils.notifyHubRoomsChanged();
    return room;
}

function clearTimer(room, key) {
    if (room.timers[key]) {
        clearTimeout(room.timers[key]);
        room.timers[key] = null;
    }
}

function setTimer(room, key, ms, fn) {
    clearTimer(room, key);
    room.timers[key] = setTimeout(() => {
        room.timers[key] = null;
        if (rooms[room.id] !== room) return;
        try {
            fn();
        } catch (error) {
            console.error('[PERFILIA] Error en un temporizador:', error);
        }
    }, Math.max(0, ms));
    room.timers[key].unref?.();
}

function destroyRoom(roomId) {
    const room = rooms[roomId];
    if (!room) return;
    for (const key of Object.keys(room.timers)) clearTimer(room, key);
    delete rooms[roomId];
    try {
        require('../lib/socketAuthorization').unregisterCreatedRoom(GAME_KEY, roomId);
    } catch (_) {}
    Utils.notifyHubRoomsChanged();
}

function activePlayers(room) {
    return room.players.filter(player => !player.left);
}

function connectedPlayers(room) {
    return room.players.filter(player => !player.left && player.connected);
}

function findPlayer(room, playerId) {
    return room.players.find(player => player.id === playerId && !player.left) || null;
}

function inGame(room, playerId) {
    return Boolean(room.game && room.game.players[playerId]);
}

function isUnimovil(room) {
    return (room.phase === 'LOBBY' ? room.mode : (room.gameMode || room.mode)) === Unimovil.MODES.UNIMOVIL;
}

// ¿Está presente este jugador de la partida? Los locales de UNIMÓVIL siempre.
function isPresent(room, playerId) {
    return Unimovil.isLocalId(playerId) || Boolean(findPlayer(room, playerId)?.connected);
}

function updateEmptyTimer(room) {
    if (connectedPlayers(room).length) {
        clearTimer(room, 'empty');
        return;
    }
    const t = timings();
    setTimer(room, 'empty', room.phase === 'PLAYING' ? t.emptyGameMs : t.emptyLobbyMs, () => destroyRoom(room.id));
}

// El anfitrión pasa al siguiente jugador conectado (por orden de llegada).
function transferHost(room) {
    const next = connectedPlayers(room).find(player => player.id !== room.hostPlayerId) ||
        activePlayers(room).find(player => player.id !== room.hostPlayerId);
    room.hostPlayerId = next ? next.id : null;
}

function ensureHost(room) {
    const host = findPlayer(room, room.hostPlayerId);
    if (!host) transferHost(room);
}

// --- Estado ---------------------------------------------------------------------------

function buildState(room, viewer) {
    const now = Date.now();
    const game = room.game;

    return {
        roomId: room.id,
        phase: room.phase,
        serverNow: now,
        me: viewer ? { id: viewer.id, name: viewer.name, isHost: viewer.id === room.hostPlayerId } : null,
        hostPlayerId: room.hostPlayerId,
        settings: room.settings,
        mode: room.mode,
        gameMode: room.gameMode,
        unimovil: isUnimovil(room),
        modes: Object.values(Unimovil.MODES).map(id => ({ id, label: Unimovil.MODE_LABELS[id] })),
        localPlayers: room.localPlayers.map(player => ({ id: player.id, name: player.name })),
        // Con UNIMÓVIL no hay puntos del Arcade.
        rewarded: !isUnimovil(room),
        // UNIMÓVIL: a quién puede lanzar el ladrillo cada jugador local (no es secreto).
        brickTargets: game && isUnimovil(room) && game.phase === Engine.PHASES.REVEAL
            ? Object.fromEntries(game.order.map(id => [id, Engine.getBrickTargets(game, id)]))
            : null,
        limits: { min: RULES.players.min, max: RULES.players.max },
        options: {
            answerSeconds: RULES.answerSecondsOptions,
            tracks: RULES.trackOptions,
            intensities: Object.values(INTENSITY_LEVELS).map(level => ({
                id: level.id,
                label: level.label,
                minAge: level.minAge,
                allowsExtreme: level.allowsExtreme
            }))
        },
        players: activePlayers(room).map(player => ({
            id: player.id,
            name: player.name,
            connected: player.connected,
            isHost: player.id === room.hostPlayerId,
            inGame: inGame(room, player.id),
            ready: room.ready.has(player.id),
            rematch: room.rematch.has(player.id)
        })),
        breakEndsAt: room.breakEndsAt || null,
        waiting: Boolean(room.waiting),
        game: game ? Engine.getView(game, viewer && inGame(room, viewer.id) ? viewer.id : null, { now }) : null
    };
}

function emitState(room, player) {
    const io = ioOf(room);
    if (!io || !player.connected || !player.socketId) return;
    io.to(player.socketId).emit('perfilia:state', buildState(room, player));
}

function broadcast(room) {
    for (const player of activePlayers(room)) emitState(room, player);
}

// --- Flujo de la partida -------------------------------------------------------------

function startGame(room) {
    const unimovil = room.mode === Unimovil.MODES.UNIMOVIL;
    let participants;
    if (unimovil) participants = room.localPlayers;
    else if (room.phase === 'FINISHED') participants = connectedPlayers(room).filter(player => room.rematch.has(player.id) || player.id === room.hostPlayerId);
    else participants = connectedPlayers(room);

    if (participants.length < RULES.players.min) {
        throw new Engine.PerfiliaError('too_few_players', unimovil
            ? `Añade al menos ${RULES.players.min} jugadores a este móvil.`
            : `Hacen falta al menos ${RULES.players.min} jugadores conectados.`);
    }
    if (participants.length > RULES.players.max) {
        throw new Engine.PerfiliaError('too_many_players', `Como máximo pueden jugar ${RULES.players.max} jugadores.`);
    }

    room.game = Engine.createGame({
        players: participants.map(player => ({ id: player.id, name: player.name })),
        settings: room.settings,
        random
    });
    // Quien abandonó la partida anterior ya no ocupa plaza.
    room.players = room.players.filter(player => !player.left);
    room.gameId = crypto.randomUUID();
    room.gameMode = room.mode;
    room.phase = 'PLAYING';
    room.ready = new Set();
    room.rematch = new Set();
    Utils.notifyHubRoomsChanged();
    nextRound(room);
}

function random() {
    return crypto.randomInt(0, 2 ** 32) / 2 ** 32;
}

function nextRound(room) {
    const game = room.game;
    if (!game || game.phase === Engine.PHASES.FINISHED) return;

    clearTimer(room, 'reveal');
    room.breakEndsAt = null;
    room.ready = new Set();

    // Con menos de dos jugadores conectados no hay a quién adivinar: la
    // partida espera a que vuelva alguien.
    const connected = game.order.filter(id => isPresent(room, id));
    if (connected.length < 2) {
        room.waiting = true;
        broadcast(room);
        return;
    }
    room.waiting = false;

    // UNIMÓVIL: sin temporizador (el móvil pasa de mano en mano).
    const answerMs = isUnimovil(room) ? Unimovil.NO_DEADLINE_MS : timings().answerMs;
    const current = Engine.startNextRound(game, { now: Date.now(), random, answerMs });
    if (!isUnimovil(room)) setTimer(room, 'answer', current.deadline - Date.now(), () => closeRound(room, 'timeout'));
    broadcast(room);
}

function closeRound(room, reason) {
    const game = room.game;
    if (!game) return;
    clearTimer(room, 'answer');

    const result = Engine.closeRound(game, { now: Date.now(), reason });
    if (!result) return;

    if (game.phase === Engine.PHASES.FINISHED) {
        finishGame(room);
        return;
    }

    // UNIMÓVIL: la pausa dura lo que quiera el anfitrión.
    if (isUnimovil(room)) {
        room.breakEndsAt = null;
        broadcast(room);
        return;
    }
    const revealMs = timings().revealMs;
    room.breakEndsAt = Date.now() + revealMs;
    setTimer(room, 'reveal', revealMs, () => nextRound(room));
    broadcast(room);
}

function finishGame(room) {
    room.phase = 'FINISHED';
    room.breakEndsAt = null;
    clearTimer(room, 'reveal');
    clearTimer(room, 'answer');
    awardRewards(room);
    Utils.notifyHubRoomsChanged();
    broadcast(room);
}

// Puntos del Arcade: una sola vez por partida (activityRewards además
// descarta duplicados por partida y jugador).
function computeRewards(room) {
    const game = room.game;
    if (!game || game.phase !== Engine.PHASES.FINISHED) return [];
    if (room.gameMode === Unimovil.MODES.UNIMOVIL) return [];

    return Engine.getStandings(game)
        .filter(item => item.stats.predictionsMade + item.stats.choicesMade > 0)
        .map(item => {
            let points = ARCADE_POINTS.participation;
            const reasons = ['Participación'];
            if (item.place === 1) {
                points += ARCADE_POINTS.winner;
                reasons.push('victoria');
            } else if (item.place === 2) {
                points += ARCADE_POINTS.second;
                reasons.push('segundo puesto');
            }
            return { player: item.name, points, reason: `PERFILIA: ${reasons.join(' y ')}` };
        });
}

function awardRewards(room) {
    if (!room.gameId || room.rewardedGameIds.has(room.gameId)) return;
    room.rewardedGameIds.add(room.gameId);

    const rewards = computeRewards(room);
    if (!rewards.length) return;

    try {
        activityRewards.awardActivity(ioOf(room), {
            game: GAME_KEY,
            activityId: room.gameId,
            roomId: room.id,
            rewards
        });
    } catch (error) {
        console.error('[PERFILIA] No se pudieron dar los puntos:', error.message);
    }
}

function maybeCloseComplete(room) {
    if (room.game && Engine.isRoundComplete(room.game)) closeRound(room, 'complete');
}

function maybeEndBreak(room) {
    const game = room.game;
    if (!game || game.phase !== Engine.PHASES.REVEAL || !room.breakEndsAt) return;
    const waitingFor = game.order.filter(id => findPlayer(room, id)?.connected && !room.ready.has(id));
    if (!waitingFor.length) nextRound(room);
}

// --- Acciones ---------------------------------------------------------------------------

function actionError(code, message) {
    return new Engine.PerfiliaError(code, message);
}

function requireHost(room, player) {
    if (player.id !== room.hostPlayerId) throw actionError('not_host', 'Solo el anfitrión puede hacerlo.');
}

// Quién actúa: en UNIMÓVIL, el jugador local que tiene el móvil (lo indica el
// anfitrión con actorId); en multijugador, siempre la plaza del socket.
function actorOf(room, player, payload) {
    if (room.phase !== 'PLAYING' || !room.game) throw actionError('not_player', 'No juegas en esta partida.');
    if (isUnimovil(room)) {
        requireHost(room, player);
        const id = typeof payload.actorId === 'string' ? payload.actorId : '';
        if (!Unimovil.isLocalId(id) || !inGame(room, id)) throw actionError('invalid_player', 'Elige quién tiene el móvil.');
        return id;
    }
    if (!inGame(room, player.id)) throw actionError('not_player', 'No juegas en esta partida.');
    return player.id;
}

function requireLobbySettings(room, player) {
    requireHost(room, player);
    if (room.phase !== 'LOBBY' && room.phase !== 'FINISHED') throw actionError('not_now', 'La partida ya ha empezado.');
}

const ACTIONS = {
    settings(room, player, payload) {
        requireHost(room, player);
        if (room.phase !== 'LOBBY' && room.phase !== 'FINISHED') throw actionError('not_now', 'La partida ya ha empezado.');
        const value = payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)
            ? payload.settings
            : {};
        const merged = {
            intensity: value.intensity ?? room.settings.intensity,
            track: value.track ?? room.settings.track,
            answerSeconds: value.answerSeconds ?? room.settings.answerSeconds,
            categories: {
                casual: value.categories?.casual ?? room.settings.categories.casual,
                extreme: value.categories?.extreme ?? room.settings.categories.extreme
            }
        };
        room.settings = Engine.normalizeSettings({
            ...merged,
            categories: { casual: merged.categories.casual === true, extreme: merged.categories.extreme === true }
        });
    },

    mode(room, player, payload) {
        requireLobbySettings(room, player);
        if (!Unimovil.isMode(payload.mode)) throw actionError('invalid_mode', 'Modalidad no válida.');
        if (payload.mode === Unimovil.MODES.UNIMOVIL && activePlayers(room).some(item => item.id !== player.id)) {
            throw actionError('unimovil_alone', 'UNIMÓVIL se juega con un solo móvil: en la sala solo puede estar el anfitrión.');
        }
        room.mode = payload.mode;
        if (room.phase === 'FINISHED') {
            room.phase = 'LOBBY';
            room.game = null;
        }
    },

    addLocal(room, player, payload) {
        requireLobbySettings(room, player);
        if (room.mode !== Unimovil.MODES.UNIMOVIL) throw actionError('not_unimovil', 'Solo en UNIMÓVIL se añaden jugadores al móvil.');
        const result = Unimovil.addLocalPlayer(room.localPlayers, payload.name, { max: RULES.players.max });
        if (!result.ok) throw actionError(result.code, result.error);
        room.localPlayers = result.list;
    },

    removeLocal(room, player, payload) {
        requireLobbySettings(room, player);
        const result = Unimovil.removeLocalPlayer(room.localPlayers, payload.playerId);
        if (!result.ok) throw actionError(result.code, result.error);
        room.localPlayers = result.list;
    },

    start(room, player) {
        requireHost(room, player);
        if (room.phase === 'PLAYING') throw actionError('not_now', 'La partida ya ha empezado.');
        startGame(room);
    },

    answer(room, player, payload) {
        const actor = actorOf(room, player, payload);
        Engine.submitAnswer(room.game, actor, payload.option, Date.now());
        maybeCloseComplete(room);
    },

    joker(room, player, payload) {
        const actor = actorOf(room, player, payload);
        const current = Engine.useJoker(room.game, actor, { now: Date.now(), random });
        if (!isUnimovil(room)) setTimer(room, 'answer', current.deadline - Date.now(), () => closeRound(room, 'timeout'));
    },

    brick(room, player, payload) {
        const actor = actorOf(room, player, payload);
        if (typeof payload.targetId !== 'string') throw actionError('invalid_target', 'Elige a quién lanzar el ladrillo.');
        const entry = Engine.throwBrick(room.game, actor, payload.targetId, Date.now());
        if (ioOf(room)) {
            ioOf(room).to(ROOM_PREFIX + room.id).emit('perfilia:brick', {
                throwerId: entry.throwerId,
                targetId: entry.targetId,
                round: entry.round
            });
        }
    },

    // UNIMÓVIL: el anfitrión cierra la ronda (no hay temporizador; los que
    // no han respondido se quedan sin predicción) o pasa a la siguiente.
    close(room, player) {
        requireHost(room, player);
        if (!isUnimovil(room)) throw actionError('not_now', 'La ronda se cierra sola.');
        if (room.phase !== 'PLAYING' || room.game?.phase !== Engine.PHASES.ANSWERING) throw actionError('not_now', 'No hay ninguna ronda abierta.');
        if (!room.game.current?.choice) throw actionError('no_choice', 'Falta la respuesta del protagonista.');
        closeRound(room, 'host');
    },

    next(room, player) {
        requireHost(room, player);
        if (!isUnimovil(room)) throw actionError('not_now', 'La siguiente ronda empieza cuando todos están listos.');
        if (room.phase !== 'PLAYING' || room.game?.phase !== Engine.PHASES.REVEAL) throw actionError('not_now', 'No hay ninguna pausa en curso.');
        nextRound(room);
    },

    ready(room, player) {
        if (isUnimovil(room)) throw actionError('not_now', 'En UNIMÓVIL el anfitrión pasa de ronda.');
        if (room.phase !== 'PLAYING' || !inGame(room, player.id)) throw actionError('not_player', 'No juegas en esta partida.');
        if (room.game.phase !== Engine.PHASES.REVEAL) throw actionError('not_now', 'No hay ninguna pausa en curso.');
        room.ready.add(player.id);
        maybeEndBreak(room);
    },

    rematch(room, player, payload) {
        if (room.phase !== 'FINISHED') throw actionError('not_now', 'La revancha se acepta al terminar la partida.');
        if (payload.accept === false) room.rematch.delete(player.id);
        else room.rematch.add(player.id);
    },

    kick(room, player, payload) {
        requireHost(room, player);
        if (room.phase === 'PLAYING') throw actionError('not_now', 'No se puede expulsar durante la partida.');
        const target = findPlayer(room, payload.playerId);
        if (!target || target.id === player.id) throw actionError('invalid_target', 'Jugador no válido.');
        removePlayer(room, target, { notify: true });
    }
};

function handleAction(socket, payload, ack) {
    const reply = typeof ack === 'function' ? ack : () => {};

    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof payload.type !== 'string') {
        return reply({ ok: false, code: 'invalid', error: 'Acción no válida.' });
    }
    const handler = Object.hasOwn(ACTIONS, payload.type) ? ACTIONS[payload.type] : null;
    if (!handler) return reply({ ok: false, code: 'invalid', error: 'Acción no válida.' });

    // La sala y la plaza salen del socket, nunca del mensaje.
    const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
    const room = roomId && Object.hasOwn(rooms, roomId) ? rooms[roomId] : null;
    const player = room ? findPlayer(room, socket.data?.perfiliaPlayerId) : null;
    if (!room || !player || player.socketId !== socket.id) {
        return reply({ ok: false, code: 'no_session', error: 'No estás en ninguna sala de PERFILIA.' });
    }

    try {
        handler(room, player, payload);
    } catch (error) {
        if (error instanceof Engine.PerfiliaError) {
            emitState(room, player);
            return reply({ ok: false, code: error.code, error: error.message });
        }
        console.error('[PERFILIA] Error en una acción:', error);
        return reply({ ok: false, code: 'internal', error: 'No se pudo completar la acción.' });
    }

    if (rooms[room.id]) broadcast(room);
    return reply({ ok: true });
}

// --- Entrada, reconexión y salida -------------------------------------------------------

function attachPlayer(socket, room, player, { isRejoin }) {
    room.io ||= socket.server;
    if (player.socketId && player.socketId !== socket.id && ioOf(room)) {
        const previous = ioOf(room).sockets?.sockets?.get(player.socketId);
        if (previous) {
            previous.leave?.(ROOM_PREFIX + room.id);
            if (Utils.getSocketGameRoom(previous, GAME_KEY) === room.id) Utils.setSocketGameRoom(previous, GAME_KEY, null);
            if (previous.data?.perfiliaPlayerId === player.id) previous.data.perfiliaPlayerId = null;
            previous.emit?.('perfilia:replaced', { message: 'Tu partida se ha abierto en otra conexión.' });
        }
    }

    player.socketId = socket.id;
    player.connected = true;
    if (room.game) Engine.setConnected(room.game, player.id, true);
    if (room.hostPlayerId === player.id) clearTimer(room, 'host');

    const resumeToken = issueResumeToken(player);
    socket.join(ROOM_PREFIX + room.id);
    Utils.setSocketGameRoom(socket, GAME_KEY, room.id);
    socket.data.uuid = player.uuid;
    socket.data.perfiliaPlayerId = player.id;

    const payload = {
        playerId: player.id,
        name: player.name,
        room: GAME_KEY,
        roomId: room.id,
        resumeToken
    };
    if (isRejoin) payload.isRejoin = true;
    socket.emit('joinedSuccess', payload);

    updateEmptyTimer(room);
    // Una partida en pausa por falta de jugadores continúa.
    if (room.waiting && room.game?.phase === Engine.PHASES.REVEAL) nextRound(room);
    broadcast(room);
}

function handleJoin(socket, nameRaw, targetRoomId, data = {}) {
    if (!socket?.data || !data || typeof data !== 'object' || Array.isArray(data)) {
        return socket?.emit('joinError', 'Solicitud de entrada no válida.');
    }

    const verified = authenticatedName(socket);
    const name = verified || cleanName(nameRaw);
    if (!isValidName(name)) {
        return socket.emit('joinError', `Nombre no válido (de 1 a ${MAX_NAME_LENGTH} letras, números o espacios).`);
    }

    let account = null;
    if (verified) {
        account = findAccount(verified);
    } else if (findAccount(name.toLowerCase())) {
        return socket.emit('joinError', 'Ese nombre pertenece a una cuenta registrada. Inicia sesión.');
    }

    const wantsNew = !targetRoomId || targetRoomId === 'NEW';
    if (!wantsNew && (typeof targetRoomId !== 'string' || !Utils.isValidRoomId(targetRoomId))) {
        return socket.emit('joinError', 'Identificador de sala no válido.');
    }

    const requestedId = wantsNew ? null : normalizeRoomId(targetRoomId);
    let room = requestedId && Object.hasOwn(rooms, requestedId) ? rooms[requestedId] : null;

    if (!room) {
        if (!wantsNew) return socket.emit('joinError', 'Esa sala de PERFILIA no existe.');
        if (!canSocketCreateRoom(socket)) {
            return socket.emit('joinError', 'No tienes permiso para crear otra sala. Únete a una sala existente o registra tu cuenta.');
        }
        if (Object.keys(rooms).length >= envMs('PERFILIA_MAX_ROOMS', 6)) {
            return socket.emit('joinError', 'No caben más salas de PERFILIA ahora mismo.');
        }
        room = createRoom();
    }

    const sameName = activePlayers(room).find(player => player.name.toLowerCase() === name.toLowerCase());

    // Una cuenta verificada recupera su plaza aunque no tenga el token.
    if (sameName && account?.account_id && sameName.accountId === account.account_id) {
        return attachPlayer(socket, room, sameName, { isRejoin: true });
    }
    if (sameName) {
        return socket.emit('joinError', sameName.connected
            ? 'Ese nombre ya está jugando en esta sala.'
            : 'Ya hay una plaza con ese nombre. Recupera tu sesión anterior.');
    }

    if (isUnimovil(room) && activePlayers(room).length) {
        return socket.emit('joinError', 'Esta sala juega en UNIMÓVIL: todos juegan desde el móvil del anfitrión.');
    }
    if (room.phase === 'PLAYING') {
        return socket.emit('joinError', 'La partida ya ha empezado. Espera a la revancha.');
    }
    if (activePlayers(room).length >= RULES.players.max) {
        return socket.emit('joinError', `La sala ya tiene ${RULES.players.max} jugadores.`);
    }

    const player = {
        id: crypto.randomUUID(),
        uuid: crypto.randomUUID(),
        socketId: null,
        name,
        accountId: account?.account_id || null,
        connected: true,
        left: false,
        resumeTokenHash: null
    };
    room.players.push(player);
    if (!findPlayer(room, room.hostPlayerId)) room.hostPlayerId = player.id;

    attachPlayer(socket, room, player, { isRejoin: false });
    Utils.notifyHubRoomsChanged();
    return { success: true, roomId: room.id };
}

function emitSessionExpired(socket, reason) {
    socket?.emit('sessionExpired', { game: GAME_KEY, reason, recoverable: reason === 'ACCOUNT_MISMATCH' });
}

function handleRejoin(socket, savedId, savedRoomId, data = {}) {
    if (!socket?.data || typeof savedId !== 'string' || typeof savedRoomId !== 'string' || !data || typeof data !== 'object') {
        return emitSessionExpired(socket, 'INVALID_SESSION');
    }

    if (!Object.hasOwn(rooms, savedRoomId)) return emitSessionExpired(socket, 'ROOM_NOT_FOUND');
    const room = rooms[savedRoomId];

    // El token demuestra que la plaza es tuya: el id solo no basta.
    const player = room.players.find(item => item.id === savedId && !item.left && hasValidResumeToken(item, data.resumeToken));
    if (!player) return emitSessionExpired(socket, 'INVALID_SESSION');

    if (player.accountId) {
        const account = findAccount(authenticatedName(socket));
        if (!account || account.account_id !== player.accountId) return emitSessionExpired(socket, 'ACCOUNT_MISMATCH');
    }

    attachPlayer(socket, room, player, { isRejoin: true });
}

function removePlayer(room, player, { notify = false } = {}) {
    const io = ioOf(room);
    if (notify && io && player.connected && player.socketId) {
        io.to(player.socketId).emit('sessionExpired', { game: GAME_KEY, reason: 'KICKED', recoverable: false });
    }

    if (io && player.socketId) {
        const socket = io.sockets?.sockets?.get(player.socketId);
        if (socket) {
            socket.leave?.(ROOM_PREFIX + room.id);
            if (Utils.getSocketGameRoom(socket, GAME_KEY) === room.id) Utils.setSocketGameRoom(socket, GAME_KEY, null);
            if (socket.data?.perfiliaPlayerId === player.id) socket.data.perfiliaPlayerId = null;
        }
    }

    if (inGame(room, player.id)) {
        // En partida la ficha se queda (cuenta en la clasificación), pero la
        // plaza ya no se puede recuperar.
        player.left = true;
        player.connected = false;
        player.resumeTokenHash = null;
        Engine.setConnected(room.game, player.id, false);
    } else {
        room.players = room.players.filter(item => item.id !== player.id);
    }

    room.ready.delete(player.id);
    room.rematch.delete(player.id);
    if (room.hostPlayerId === player.id) transferHost(room);

    if (!activePlayers(room).length) {
        destroyRoom(room.id);
        return;
    }

    afterPresenceChange(room);
}

// Tras una salida o desconexión: la ronda puede quedar completa (ya no se
// espera a ese jugador) o la pausa puede terminar.
function afterPresenceChange(room) {
    updateEmptyTimer(room);
    if (room.phase === 'PLAYING') {
        maybeCloseComplete(room);
        if (rooms[room.id]) maybeEndBreak(room);
    }
    if (rooms[room.id]) {
        broadcast(room);
        Utils.notifyHubRoomsChanged();
    }
}

function handleLeave(playerId, roomId, io) {
    if (typeof roomId !== 'string' || !Object.hasOwn(rooms, roomId)) return;
    const room = rooms[roomId];
    room.io ||= io;
    const player = findPlayer(room, playerId);
    if (player) removePlayer(room, player);
}

function handleDisconnect(socket) {
    const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
    if (!roomId || !Object.hasOwn(rooms, roomId)) return;
    const room = rooms[roomId];
    const player = findPlayer(room, socket.data?.perfiliaPlayerId);
    if (!player || player.socketId !== socket.id) return;

    player.connected = false;
    if (room.game) Engine.setConnected(room.game, player.id, false);

    // En UNIMÓVIL el anfitrión es el único móvil: no se cede.
    if (room.hostPlayerId === player.id && !isUnimovil(room)) {
        setTimer(room, 'host', timings().hostGraceMs, () => {
            const host = findPlayer(room, room.hostPlayerId);
            if (host && !host.connected) {
                transferHost(room);
                broadcast(room);
            }
        });
    }

    afterPresenceChange(room);
}

function handleSocket(io, socket) {
    defaultIo ||= io;

    socket.on('perfilia:action', (payload, ack) => handleAction(socket, payload, ack));

    // Estado completo bajo demanda (al volver a la pestaña, por ejemplo).
    socket.on('perfilia:sync', ack => {
        const reply = typeof ack === 'function' ? ack : () => {};
        const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
        const room = roomId && Object.hasOwn(rooms, roomId) ? rooms[roomId] : null;
        const player = room ? findPlayer(room, socket.data?.perfiliaPlayerId) : null;
        if (!room || !player || player.socketId !== socket.id) return reply({ ok: false, code: 'no_session' });
        emitState(room, player);
        return reply({ ok: true });
    });

    socket.on('disconnect', () => handleDisconnect(socket));
}

function forceCloseRoom(io, roomId, reason = 'Un administrador ha cerrado la sala.') {
    if (typeof roomId !== 'string' || !Object.hasOwn(rooms, roomId)) return false;
    const target = io || ioOf(rooms[roomId]);
    if (target) {
        target.to(ROOM_PREFIX + roomId).emit('roomClosedByAdmin', { game: GAME_KEY, roomId, message: reason });
        target.in(ROOM_PREFIX + roomId).socketsLeave(ROOM_PREFIX + roomId);
    }
    destroyRoom(roomId);
    return true;
}

function getRooms() {
    return Object.values(rooms).map(room => {
        const connected = connectedPlayers(room);
        const names = isUnimovil(room) ? room.localPlayers.map(player => player.name) : connected.map(player => player.name);
        return {
            id: room.id,
            players: isUnimovil(room) ? Math.max(connected.length, names.length) : connected.length,
            playerNames: names,
            state: room.phase === 'PLAYING' ? 'JUGANDO' : room.phase === 'FINISHED' ? 'FINAL' : 'LOBBY',
            createdAt: room.createdAt
        };
    });
}

module.exports = {
    GAME_KEY,
    ARCADE_POINTS,
    init(io) {
        defaultIo = io;
    },
    handleSocket,
    handleJoin,
    handleRejoin,
    handleLeave,
    forceCloseRoom,
    getRooms,
    // Para tests.
    _rooms: rooms,
    _computeRewards: computeRewards
};
