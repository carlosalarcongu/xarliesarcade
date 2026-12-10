'use strict';

// UNANIMIX · salas multijugador (Socket.IO).
//
// Este módulo solo gestiona salas, identidad, permisos, temporizadores y
// sincronización. Las reglas (tarjetas, respuestas, coincidencias,
// puntuación y clasificación) viven en lib/unanimix/ y el servidor es la
// única autoridad: el cliente envía intenciones (guardar borrador, enviar
// palabras, «Listo»...) y recibe solo lo que puede ver.
//
// Sin puntos del Arcade: la puntuación es interna de la partida.

const crypto = require('node:crypto');
const path = require('node:path');
const Database = require('better-sqlite3');

const Utils = require('./utils');
const { canSocketCreateRoom, isSocketAdmin } = require('../lib/socketAuthorization');
const Engine = require('../lib/unanimix/engine');
const Unimovil = require('../lib/unimovil');
const Deck = require('../lib/unanimix/deck');
const { RULES } = require('../lib/unanimix/rules');

const GAME_KEY = 'unanimix';
const ROOM_PREFIX = 'unanimix_';
const MAX_NAME_LENGTH = 20;
// Tamaño máximo de una acción (8 palabras de 24 caracteres caben de sobra).
const MAX_ACTION_BYTES = 4096;
// Límite de acciones por jugador: ráfaga de 20 y 8 por segundo.
const RATE = Object.freeze({ burst: 20, perSecond: 8 });
// Intervalo mínimo entre borradores del mismo jugador.
const DRAFT_MIN_INTERVAL_MS = 200;

function envMs(name, fallback) {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

// Tiempos (configurables por entorno para los tests).
const timings = () => ({
    // Pausa de revelación. Termina antes si todos los conectados pulsan
    // «Listo» o si el anfitrión pasa a la siguiente ronda.
    revealMs: envMs('UNANIMIX_REVEAL_MS', 45_000),
    // Solo para tests: sustituye el tiempo de respuesta de la sala.
    answerMs: envMs('UNANIMIX_ANSWER_MS', 0) || null,
    // Un anfitrión desconectado conserva el cargo este tiempo.
    hostGraceMs: envMs('UNANIMIX_HOST_GRACE_MS', 60_000),
    emptyLobbyMs: envMs('UNANIMIX_EMPTY_LOBBY_MS', 10 * 60_000),
    emptyGameMs: envMs('UNANIMIX_EMPTY_GAME_MS', 30 * 60_000)
});

const rooms = {};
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
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token) || !player.resumeTokenHash) return false;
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
        .replace(/[\u0300-\u036f]/g, '')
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
        // El mazo es de la sala: las revanchas siguen sin repetir tarjetas.
        deck: Deck.createDeckState(Deck.loadCards(), random),
        game: null,
        gameId: null,
        gamesPlayed: 0,
        ready: new Set(),
        rematch: new Set(),
        waiting: false,
        breakEndsAt: null,
        timers: { answer: null, reveal: null, empty: null, host: null }
    };
    rooms[id] = room;
    Utils.notifyHubRoomsChanged();
    return room;
}

function random() {
    return crypto.randomInt(0, 2 ** 32) / 2 ** 32;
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
            console.error('[UNANIMIX] Error en un temporizador:', error);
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
    return Boolean(room.game && Engine.isParticipant(room.game, playerId));
}

function isUnimovil(room) {
    return (room.phase === 'LOBBY' ? room.mode : (room.gameMode || room.mode)) === Unimovil.MODES.UNIMOVIL;
}

// Gestiona la sala el anfitrión (quien la creó o quien heredó el cargo) o
// un administrador de la plataforma que esté en ella. Ambos se derivan del
// servidor (plaza del socket y cuenta verificada), nunca del mensaje.
function canManage(room, player) {
    return player.id === room.hostPlayerId || player.platformAdmin === true;
}

function updateEmptyTimer(room) {
    if (connectedPlayers(room).length) {
        clearTimer(room, 'empty');
        return;
    }
    const t = timings();
    setTimer(room, 'empty', room.phase === 'PLAYING' ? t.emptyGameMs : t.emptyLobbyMs, () => destroyRoom(room.id));
}

function transferHost(room) {
    const next = connectedPlayers(room).find(player => player.id !== room.hostPlayerId) ||
        activePlayers(room).find(player => player.id !== room.hostPlayerId);
    room.hostPlayerId = next ? next.id : null;
}

// --- Estado ---------------------------------------------------------------------------

function buildState(room, viewer) {
    const now = Date.now();
    const game = room.game;
    return {
        roomId: room.id,
        phase: room.phase,
        serverNow: now,
        me: viewer ? {
            id: viewer.id,
            name: viewer.name,
            isHost: viewer.id === room.hostPlayerId,
            canManage: canManage(room, viewer),
            inGame: inGame(room, viewer.id)
        } : null,
        hostPlayerId: room.hostPlayerId,
        settings: room.settings,
        mode: room.mode,
        gameMode: room.gameMode,
        unimovil: isUnimovil(room),
        modes: Object.values(Unimovil.MODES).map(id => ({ id, label: Unimovil.MODE_LABELS[id] })),
        localPlayers: room.localPlayers.map(player => ({ id: player.id, name: player.name })),
        limits: { min: RULES.players.min, max: RULES.players.max },
        options: {
            rounds: RULES.roundOptions,
            answerSeconds: RULES.answerSecondsOptions
        },
        deck: { total: Deck.loadCards().length, remaining: Deck.remaining(room.deck), cycle: room.deck.cycle },
        gamesPlayed: room.gamesPlayed,
        players: activePlayers(room).map(player => ({
            id: player.id,
            name: player.name,
            connected: player.connected,
            isHost: player.id === room.hostPlayerId,
            inGame: inGame(room, player.id),
            ready: room.ready.has(player.id),
            rematch: room.rematch.has(player.id)
        })),
        breakEndsAt: room.breakEndsAt,
        waiting: room.waiting,
        game: game ? Engine.getView(game, viewer && inGame(room, viewer.id) ? viewer.id : null, { now }) : null
    };
}

function emitState(room, player) {
    const io = ioOf(room);
    if (!io || !player.connected || !player.socketId) return;
    io.to(player.socketId).emit('unanimix:state', buildState(room, player));
}

function broadcast(room) {
    for (const player of activePlayers(room)) emitState(room, player);
}

// --- Flujo de la partida -------------------------------------------------------------

// En la revancha juegan quienes la aceptan, el anfitrión y quien la inicia.
function startGame(room, starter) {
    const unimovil = room.mode === Unimovil.MODES.UNIMOVIL;
    let participants;
    if (unimovil) participants = room.localPlayers;
    else if (room.phase === 'FINISHED') participants = connectedPlayers(room).filter(player => room.rematch.has(player.id) || player.id === room.hostPlayerId || player.id === starter?.id);
    else participants = connectedPlayers(room);

    if (participants.length < RULES.players.min) {
        throw new Engine.UnanimixError('too_few_players', unimovil
            ? `Añade al menos ${RULES.players.min} jugadores a este móvil.`
            : `Hacen falta al menos ${RULES.players.min} jugadores conectados${room.phase === 'FINISHED' ? ' que acepten la revancha' : ''}.`);
    }
    if (participants.length > RULES.players.max) {
        throw new Engine.UnanimixError('too_many_players', `Como máximo pueden jugar ${RULES.players.max} jugadores.`);
    }

    room.game = Engine.createGame({
        players: participants.map(player => ({ id: player.id, name: player.name })),
        settings: room.settings,
        deck: room.deck,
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

function nextRound(room) {
    const game = room.game;
    if (!game || game.phase === Engine.PHASES.FINISHED || game.phase === Engine.PHASES.ANSWERING) return;

    clearTimer(room, 'reveal');
    room.breakEndsAt = null;
    room.ready = new Set();

    if (Engine.isLastRound(game)) {
        finishGame(room, 'rounds');
        return;
    }

    // Sin nadie conectado, la partida espera en vez de quemar rondas.
    if (!isUnimovil(room) && !game.order.some(id => findPlayer(room, id)?.connected)) {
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

    room.ready = new Set();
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

function finishGame(room, reason) {
    const game = room.game;
    if (!game) return;
    clearTimer(room, 'answer');
    clearTimer(room, 'reveal');
    if (game.phase === Engine.PHASES.ANSWERING) Engine.closeRound(game, { now: Date.now(), reason: 'ended' });
    Engine.finishGame(game, reason);
    room.phase = 'FINISHED';
    room.breakEndsAt = null;
    room.waiting = false;
    room.gamesPlayed += 1;
    room.ready = new Set();
    room.rematch = new Set();
    Utils.notifyHubRoomsChanged();
    broadcast(room);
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

function actionError(code, message, details) {
    return new Engine.UnanimixError(code, message, details);
}

function requireManager(room, player) {
    if (!canManage(room, player)) throw actionError('not_host', 'Solo el anfitrión puede hacerlo.');
}

function requirePlaying(room, player) {
    if (room.phase !== 'PLAYING' || !inGame(room, player.id)) throw actionError('not_player', 'No juegas en esta partida.');
}

// Quién escribe: en UNIMÓVIL, el jugador local que tiene el móvil (lo indica
// el anfitrión con actorId); en multijugador, siempre la plaza del socket.
function actorOf(room, player, payload) {
    if (isUnimovil(room)) {
        requireManager(room, player);
        if (room.phase !== 'PLAYING' || !room.game) throw actionError('not_player', 'No hay ninguna partida en curso.');
        const id = typeof payload.actorId === 'string' ? payload.actorId : '';
        if (!Unimovil.isLocalId(id) || !inGame(room, id)) throw actionError('invalid_player', 'Elige quién tiene el móvil.');
        return id;
    }
    requirePlaying(room, player);
    return player.id;
}

function requireLobbySettings(room, player) {
    requireManager(room, player);
    if (room.phase === 'PLAYING') throw actionError('not_now', 'La partida ya ha empezado.');
}

// Cada acción devuelve false si no hace falta difundir el estado.
const ACTIONS = {
    settings(room, player, payload) {
        requireManager(room, player);
        if (room.phase === 'PLAYING') throw actionError('not_now', 'La partida ya ha empezado.');
        const value = payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)
            ? payload.settings
            : {};
        room.settings = Engine.normalizeSettings({
            rounds: value.rounds ?? room.settings.rounds,
            answerSeconds: value.answerSeconds ?? room.settings.answerSeconds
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

    resetDeck(room, player) {
        requireManager(room, player);
        if (room.phase === 'PLAYING') throw actionError('not_now', 'No se puede barajar durante la partida.');
        room.deck = Deck.createDeckState(Deck.loadCards(), random);
    },

    start(room, player) {
        requireManager(room, player);
        if (room.phase === 'PLAYING') throw actionError('not_now', 'La partida ya ha empezado.');
        startGame(room, player);
    },

    // UNIMÓVIL no guarda borradores: lo escrito no sale del móvil hasta enviar.
    draft(room, player, payload) {
        if (isUnimovil(room)) throw actionError('not_now', 'En UNIMÓVIL no se guardan borradores.');
        requirePlaying(room, player);
        const now = Date.now();
        if (now - (player.lastDraftAt || 0) < DRAFT_MIN_INTERVAL_MS) throw actionError('too_fast', 'Demasiado rápido.');
        player.lastDraftAt = now;
        Engine.saveDraft(room.game, player.id, payload.words, now);
        return false;
    },

    submit(room, player, payload) {
        const actor = actorOf(room, player, payload);
        Engine.submitWords(room.game, actor, payload.words, Date.now());
        maybeCloseComplete(room);
    },

    ready(room, player) {
        if (isUnimovil(room)) throw actionError('not_now', 'En UNIMÓVIL el anfitrión pasa de ronda.');
        requirePlaying(room, player);
        if (room.game.phase !== Engine.PHASES.REVEAL) throw actionError('not_now', 'No hay ninguna pausa en curso.');
        room.ready.add(player.id);
        maybeEndBreak(room);
    },

    // Anfitrión: cerrar la ronda ya (cuentan los borradores válidos).
    close(room, player) {
        requireManager(room, player);
        if (room.phase !== 'PLAYING' || room.game?.phase !== Engine.PHASES.ANSWERING) throw actionError('not_now', 'No hay ninguna ronda abierta.');
        closeRound(room, 'host');
    },

    // Anfitrión: saltar la pausa de revelación.
    next(room, player) {
        requireManager(room, player);
        if (room.phase !== 'PLAYING' || room.game?.phase !== Engine.PHASES.REVEAL) throw actionError('not_now', 'No hay ninguna pausa en curso.');
        nextRound(room);
    },

    // Anfitrión: terminar la partida ahora (la ronda abierta se puntúa).
    end(room, player) {
        requireManager(room, player);
        if (room.phase !== 'PLAYING') throw actionError('not_now', 'No hay ninguna partida en curso.');
        finishGame(room, 'host');
    },

    rematch(room, player, payload) {
        if (room.phase !== 'FINISHED') throw actionError('not_now', 'La revancha se acepta al terminar la partida.');
        if (payload.accept === false) room.rematch.delete(player.id);
        else room.rematch.add(player.id);
    },

    kick(room, player, payload) {
        requireManager(room, player);
        if (room.phase === 'PLAYING') throw actionError('not_now', 'No se puede expulsar durante la partida.');
        const target = typeof payload.playerId === 'string' ? findPlayer(room, payload.playerId) : null;
        if (!target || target.id === player.id) throw actionError('invalid_target', 'Jugador no válido.');
        removePlayer(room, target, { notify: true });
    }
};

function takeToken(player) {
    const now = Date.now();
    const bucket = player.rate || { tokens: RATE.burst, at: now };
    bucket.tokens = Math.min(RATE.burst, bucket.tokens + ((now - bucket.at) / 1000) * RATE.perSecond);
    bucket.at = now;
    player.rate = bucket;
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
}

function payloadTooLarge(payload) {
    try {
        return Buffer.byteLength(JSON.stringify(payload), 'utf8') > MAX_ACTION_BYTES;
    } catch (_) {
        return true;
    }
}

function handleAction(socket, payload, ack) {
    const reply = typeof ack === 'function' ? ack : () => {};

    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof payload.type !== 'string') {
        return reply({ ok: false, code: 'invalid', error: 'Acción no válida.' });
    }
    if (payloadTooLarge(payload)) return reply({ ok: false, code: 'too_large', error: 'Mensaje demasiado grande.' });
    const handler = Object.hasOwn(ACTIONS, payload.type) ? ACTIONS[payload.type] : null;
    if (!handler) return reply({ ok: false, code: 'invalid', error: 'Acción no válida.' });

    // La sala y la plaza salen del socket, nunca del mensaje.
    const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
    const room = roomId && Object.hasOwn(rooms, roomId) ? rooms[roomId] : null;
    const player = room ? findPlayer(room, socket.data?.unanimixPlayerId) : null;
    if (!room || !player || player.socketId !== socket.id) {
        return reply({ ok: false, code: 'no_session', error: 'No estás en ninguna sala de UNANIMIX.' });
    }
    if (!takeToken(player)) return reply({ ok: false, code: 'rate_limited', error: 'Vas demasiado rápido.' });

    let changed;
    try {
        changed = handler(room, player, payload);
    } catch (error) {
        if (error instanceof Engine.UnanimixError) {
            if (error.code !== 'too_fast') emitState(room, player);
            const response = { ok: false, code: error.code, error: error.message };
            if (error.details?.errors) response.errors = error.details.errors;
            return reply(response);
        }
        console.error('[UNANIMIX] Error en una acción:', error);
        return reply({ ok: false, code: 'internal', error: 'No se pudo completar la acción.' });
    }

    if (changed !== false && rooms[room.id]) broadcast(room);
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
            if (previous.data?.unanimixPlayerId === player.id) previous.data.unanimixPlayerId = null;
            previous.emit?.('unanimix:replaced', { message: 'Tu partida se ha abierto en otra conexión.' });
        }
    }

    player.socketId = socket.id;
    player.connected = true;
    player.platformAdmin = isSocketAdmin(socket);
    if (room.game) Engine.setConnected(room.game, player.id, true);
    if (room.hostPlayerId === player.id) clearTimer(room, 'host');

    const resumeToken = issueResumeToken(player);
    socket.join(ROOM_PREFIX + room.id);
    Utils.setSocketGameRoom(socket, GAME_KEY, room.id);
    socket.data.uuid = player.uuid;
    socket.data.unanimixPlayerId = player.id;

    const payload = { playerId: player.id, name: player.name, room: GAME_KEY, roomId: room.id, resumeToken };
    if (isRejoin) payload.isRejoin = true;
    socket.emit('joinedSuccess', payload);

    updateEmptyTimer(room);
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
        if (!wantsNew) return socket.emit('joinError', 'Esa sala de UNANIMIX no existe.');
        if (!canSocketCreateRoom(socket)) {
            return socket.emit('joinError', 'No tienes permiso para crear otra sala. Únete a una sala existente o registra tu cuenta.');
        }
        if (Object.keys(rooms).length >= envMs('UNANIMIX_MAX_ROOMS', 10)) {
            return socket.emit('joinError', 'No caben más salas de UNANIMIX ahora mismo.');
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

    // A mitad de partida no entra nadie nuevo: no vería nada que no le
    // corresponda ni alteraría las coincidencias.
    if (isUnimovil(room) && activePlayers(room).length) {
        return socket.emit('joinError', 'Esta sala juega en UNIMÓVIL: todos juegan desde el móvil del anfitrión.');
    }
    if (room.phase === 'PLAYING') return socket.emit('joinError', 'La partida ya ha empezado. Espera a la revancha.');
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
        platformAdmin: false,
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
            if (socket.data?.unanimixPlayerId === player.id) socket.data.unanimixPlayerId = null;
        }
    }

    if (inGame(room, player.id)) {
        // En partida su marcador se queda en la clasificación, pero la plaza
        // ya no se puede recuperar y la ronda deja de esperarle.
        player.left = true;
        player.connected = false;
        player.resumeTokenHash = null;
        Engine.markLeft(room.game, player.id);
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
// espera a quien abandonó) o la pausa puede terminar.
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
    const player = findPlayer(room, socket.data?.unanimixPlayerId);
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

    socket.on('unanimix:action', (payload, ack) => handleAction(socket, payload, ack));

    // Estado completo bajo demanda (al volver a la pestaña, por ejemplo).
    socket.on('unanimix:sync', ack => {
        const reply = typeof ack === 'function' ? ack : () => {};
        const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
        const room = roomId && Object.hasOwn(rooms, roomId) ? rooms[roomId] : null;
        const player = room ? findPlayer(room, socket.data?.unanimixPlayerId) : null;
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
    _rooms: rooms
};
