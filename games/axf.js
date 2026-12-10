'use strict';

// A-X-F · salas (Socket.IO).
//
// Este módulo gestiona salas, identidad, reconexión y sincronización. Las
// reglas (protagonista, nota, predicciones, puntos) viven en lib/axf/ y el
// servidor es la única autoridad: el cliente envía intenciones y recibe su
// propia vista. No hay temporizadores de juego: el anfitrión lo avanza todo.
//
// Modalidades:
//  - MULTIJUGADOR: cada jugador en su dispositivo. La nota solo viaja al
//    protagonista; las predicciones no salen de aquí hasta la revelación.
//  - UNIMÓVIL: un solo dispositivo (el del anfitrión) con jugadores locales.
//    La nota solo se entrega en la respuesta a «peekNote» mientras el
//    protagonista no la haya ocultado; las predicciones nunca vuelven al
//    dispositivo antes de revelar. No da Xarcoins.
//  - Con un solo participante, la partida es de práctica: sin predicciones
//    ni Xarcoins.

const crypto = require('node:crypto');
const path = require('node:path');
const Database = require('better-sqlite3');

const Utils = require('./utils');
const { canSocketCreateRoom } = require('../lib/socketAuthorization');
const activityRewards = require('../lib/activityRewards');
const Engine = require('../lib/axf/engine');
const {
    RULES,
    MODES,
    MODE_LABELS,
    CATEGORIES,
    DEFAULT_CATEGORY_ID,
    FREE_CATEGORY_ID,
    isMode,
    normalizeRounds,
    resolveCategory,
    getCategory
} = require('../lib/axf/rules');

const GAME_KEY = 'axf';
const ROOM_PREFIX = 'axf_';
const MAX_NAME_LENGTH = 20;
const LOCAL_PREFIX = 'L:';
// Además del guardia global de sockets: acciones pequeñas y sin ráfagas.
const MAX_ACTION_BYTES = 4096;
const RATE = Object.freeze({ burst: envMs('AXF_RATE_BURST', 20), perSecond: 8 });

// Sistema habitual del Arcade: 5 por participar y 5 más al ganador (o a
// todos los empatados en cabeza). Solo MULTIJUGADOR y partida completa.
const ARCADE_POINTS = Object.freeze({ participation: 5, winner: 5 });

function envMs(name, fallback) {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

const timings = () => ({
    // Un anfitrión desconectado conserva el cargo este tiempo.
    hostGraceMs: envMs('AXF_HOST_GRACE_MS', 60_000),
    // Sala sin nadie conectado.
    emptyLobbyMs: envMs('AXF_EMPTY_LOBBY_MS', 10 * 60_000),
    emptyGameMs: envMs('AXF_EMPTY_GAME_MS', 30 * 60_000)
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
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim();
}

function defaultSettings() {
    return {
        mode: MODES.MULTI,
        rounds: RULES.defaultRounds,
        categoryId: DEFAULT_CATEGORY_ID,
        freeText: '',
        category: resolveCategory(DEFAULT_CATEGORY_ID).value
    };
}

function createRoom() {
    const id = normalizeRoomId(Utils.getRandomCapital(Object.keys(rooms)));
    const room = {
        id,
        createdAt: Date.now(),
        phase: 'LOBBY',
        hostPlayerId: null,
        players: [],
        // Jugadores del móvil compartido (UNIMÓVIL).
        localPlayers: [],
        settings: defaultSettings(),
        game: null,
        gameId: null,
        rewardedGameIds: new Set(),
        lastRewards: null,
        timers: { empty: null, host: null }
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
            console.error('[A-X-F] Error en un temporizador:', error);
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

function isUnimovil(room) {
    return room.settings.mode === MODES.UNIMOVIL;
}

function gameMode(room) {
    return room.game?.mode || room.settings.mode;
}

function inGame(room, playerId) {
    return Boolean(room.game?.players.some(item => item.id === playerId && !item.left));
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

// Participantes de la próxima partida (lobby).
function lobbyParticipants(room) {
    if (isUnimovil(room)) return room.localPlayers.map(player => ({ id: player.id, name: player.name }));
    return connectedPlayers(room).map(player => ({ id: player.id, name: player.name }));
}

function buildState(room, viewer) {
    const isHost = viewer?.id === room.hostPlayerId;
    const mode = gameMode(room);
    const unimovil = mode === MODES.UNIMOVIL;
    const game = room.game;

    // En UNIMÓVIL la vista del dispositivo es neutra (sin nota ni
    // predicción propia); en multijugador, la del jugador.
    const viewerId = unimovil ? null : (viewer && inGame(room, viewer.id) ? viewer.id : null);
    const participants = lobbyParticipants(room);

    return {
        roomId: room.id,
        phase: room.phase,
        serverNow: Date.now(),
        me: viewer ? { id: viewer.id, name: viewer.name, isHost } : null,
        hostPlayerId: room.hostPlayerId,
        settings: {
            mode: room.settings.mode,
            modeLabel: MODE_LABELS[room.settings.mode],
            rounds: room.settings.rounds,
            categoryId: room.settings.categoryId,
            freeText: room.settings.freeText,
            category: room.settings.category
        },
        options: {
            modes: Object.values(MODES).map(id => ({ id, label: MODE_LABELS[id] })),
            rounds: { min: RULES.minRounds, max: RULES.maxRounds },
            categories: CATEGORIES.map(category => ({ ...category })),
            freeCategoryMaxLength: RULES.freeCategoryMaxLength,
            maxPlayers: RULES.maxPlayers
        },
        players: activePlayers(room).map(player => ({
            id: player.id,
            name: player.name,
            connected: player.connected,
            isHost: player.id === room.hostPlayerId,
            inGame: inGame(room, player.id)
        })),
        localPlayers: room.localPlayers.map(player => ({ id: player.id, name: player.name })),
        participantCount: participants.length,
        // ¿Dará Xarcoins la próxima partida o la actual?
        rewarded: rewardsEnabled(room, game ? game.players.length : participants.length, mode),
        rewards: room.lastRewards,
        game: game ? Engine.getView(game, viewerId) : null
    };
}

function rewardsEnabled(room, participantCount, mode = gameMode(room)) {
    return mode === MODES.MULTI && participantCount >= 2;
}

function emitState(room, player) {
    const io = ioOf(room);
    if (!io || !player.connected || !player.socketId) return;
    io.to(player.socketId).emit('axf:state', buildState(room, player));
}

function broadcast(room) {
    for (const player of activePlayers(room)) emitState(room, player);
}

// --- Flujo de la partida -------------------------------------------------------------

function random() {
    return crypto.randomInt(0, 2 ** 32) / 2 ** 32;
}

function startGame(room) {
    const participants = lobbyParticipants(room);
    if (participants.length < RULES.minPlayers) {
        throw new Engine.AxfError('too_few_players', isUnimovil(room)
            ? 'Añade al menos un jugador en este móvil.'
            : 'No hay participantes conectados.');
    }
    if (participants.length > RULES.maxPlayers) {
        throw new Engine.AxfError('too_many_players', `Como máximo pueden jugar ${RULES.maxPlayers}.`);
    }

    room.game = Engine.createGame({
        players: participants,
        mode: room.settings.mode,
        rounds: room.settings.rounds,
        category: room.settings.category,
        random
    });
    room.players = room.players.filter(player => !player.left);
    room.gameId = crypto.randomUUID();
    room.lastRewards = null;
    room.phase = 'PLAYING';
    Utils.notifyHubRoomsChanged();
}

function finishGame(room, { completed }) {
    room.phase = 'FINISHED';
    if (completed) awardRewards(room);
    Utils.notifyHubRoomsChanged();
}

// Xarcoins: una sola vez por partida (activityRewards además descarta
// duplicados por partida y jugador). Solo MULTIJUGADOR, con al menos dos
// participantes y la partida terminada entera (terminarla antes no paga).
function computeRewards(room) {
    const game = room.game;
    if (!game || game.phase !== Engine.PHASES.FINISHED) return [];
    if (game.mode !== MODES.MULTI || game.practice) return [];
    if (game.playedTurns.length !== game.turns.length) return [];

    return Engine.getStandings(game)
        .filter(item => item.predictions + item.protagonistTurns > 0)
        .map(item => {
            let points = ARCADE_POINTS.participation;
            const reasons = ['Participación'];
            if (item.winner) {
                points += ARCADE_POINTS.winner;
                reasons.push('victoria');
            }
            return { player: item.name, points, reason: `A-X-F: ${reasons.join(' y ')}` };
        });
}

function awardRewards(room) {
    if (!room.gameId || room.rewardedGameIds.has(room.gameId)) return;
    room.rewardedGameIds.add(room.gameId);

    const rewards = computeRewards(room);
    room.lastRewards = rewards.map(item => ({ player: item.player, points: item.points }));
    if (!rewards.length) return;

    try {
        activityRewards.awardActivity(ioOf(room), {
            game: GAME_KEY,
            activityId: room.gameId,
            roomId: room.id,
            rewards
        });
    } catch (error) {
        console.error('[A-X-F] No se pudieron dar los Xarcoins:', error.message);
    }
}

// --- Acciones ---------------------------------------------------------------------------

function actionError(code, message) {
    return new Engine.AxfError(code, message);
}

function requireHost(room, player) {
    if (player.id !== room.hostPlayerId) throw actionError('not_host', 'Solo el anfitrión puede hacerlo.');
}

function requireLobby(room) {
    if (room.phase === 'PLAYING') throw actionError('not_now', 'La partida ya ha empezado.');
}

function requirePlaying(room) {
    if (room.phase !== 'PLAYING' || !room.game) throw actionError('not_now', 'No hay ninguna partida en curso.');
}

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// En UNIMÓVIL el dispositivo actúa por un jugador local; en multijugador,
// cada socket solo por su propia plaza.
function actorFor(room, player, payload) {
    if (gameMode(room) === MODES.UNIMOVIL) {
        requireHost(room, player);
        const id = typeof payload.playerId === 'string' ? payload.playerId : '';
        if (!room.game.players.some(item => item.id === id)) throw actionError('invalid_player', 'Jugador no válido.');
        return id;
    }
    if (!inGame(room, player.id)) throw actionError('not_player', 'No juegas en esta partida.');
    return player.id;
}

const ACTIONS = {
    settings(room, player, payload) {
        requireHost(room, player);
        requireLobby(room);
        const value = isPlainObject(payload.settings) ? payload.settings : {};
        const next = { ...room.settings };

        if (value.mode !== undefined) {
            if (!isMode(value.mode)) throw actionError('invalid_mode', 'Modalidad no válida.');
            if (value.mode === MODES.UNIMOVIL && connectedPlayers(room).some(item => item.id !== player.id)) {
                throw actionError('unimovil_alone', 'UNIMÓVIL se juega con un solo móvil: en la sala solo puede estar el anfitrión.');
            }
            next.mode = value.mode;
        }
        if (value.rounds !== undefined) {
            const rounds = normalizeRounds(value.rounds);
            if (!rounds) throw actionError('invalid_rounds', `Rondas entre ${RULES.minRounds} y ${RULES.maxRounds}.`);
            next.rounds = rounds;
        }
        if (value.categoryId !== undefined || value.freeText !== undefined) {
            const categoryId = value.categoryId ?? next.categoryId;
            if (typeof categoryId !== 'string' || !getCategory(categoryId)) throw actionError('invalid_category', 'Categoría desconocida.');
            const freeText = value.freeText ?? (categoryId === FREE_CATEGORY_ID ? next.freeText : '');
            if (categoryId === FREE_CATEGORY_ID) {
                const resolved = resolveCategory(categoryId, freeText);
                if (!resolved.ok) throw actionError('invalid_category', resolved.error);
                next.freeText = resolved.value.label;
                next.category = resolved.value;
            } else {
                next.freeText = '';
                next.category = resolveCategory(categoryId).value;
            }
            next.categoryId = categoryId;
        }
        room.settings = next;
    },

    addLocal(room, player, payload) {
        requireHost(room, player);
        requireLobby(room);
        if (!isUnimovil(room)) throw actionError('not_unimovil', 'Solo en UNIMÓVIL se añaden jugadores al móvil.');
        const name = cleanName(payload.name);
        if (!isValidName(name)) throw actionError('invalid_name', `Nombre no válido (de 1 a ${MAX_NAME_LENGTH} letras o números).`);
        if (room.localPlayers.some(item => item.name.toLowerCase() === name.toLowerCase())) {
            throw actionError('duplicate_name', 'Ya hay un jugador con ese nombre.');
        }
        if (room.localPlayers.length >= RULES.maxPlayers) throw actionError('too_many_players', `Como máximo ${RULES.maxPlayers} jugadores.`);
        room.localPlayers.push({ id: LOCAL_PREFIX + crypto.randomUUID(), name });
    },

    removeLocal(room, player, payload) {
        requireHost(room, player);
        requireLobby(room);
        const before = room.localPlayers.length;
        room.localPlayers = room.localPlayers.filter(item => item.id !== payload.playerId);
        if (room.localPlayers.length === before) throw actionError('invalid_player', 'Jugador no válido.');
    },

    start(room, player) {
        requireHost(room, player);
        requireLobby(room);
        startGame(room);
    },

    // FASE 1: el anfitrión comienza el turno y el servidor sortea la nota.
    startTurn(room, player) {
        requireHost(room, player);
        requirePlaying(room);
        Engine.startTurn(room.game, { random });
    },

    // UNIMÓVIL: el protagonista ve su nota. Va solo en la respuesta (nunca en
    // el estado común) y solo mientras no la haya ocultado.
    peekNote(room, player) {
        requireHost(room, player);
        requirePlaying(room);
        if (room.game.mode !== MODES.UNIMOVIL) throw actionError('not_unimovil', 'Tu nota llega en tu propia vista.');
        const view = Engine.getView(room.game, null, { revealNote: true });
        if (view.turn?.note === null || view.turn?.note === undefined) {
            throw actionError('note_hidden', 'La nota ya no se puede consultar.');
        }
        return { note: view.turn.note, protagonistId: view.turn.protagonistId };
    },

    // UNIMÓVIL: el protagonista oculta su nota y empieza la ronda de
    // predicciones. En multijugador también se puede usar como aviso.
    hideNote(room, player) {
        requirePlaying(room);
        let actor = player.id;
        if (room.game.mode === MODES.UNIMOVIL) {
            requireHost(room, player);
            actor = Engine.currentTurn(room.game)?.protagonistId;
        }
        Engine.confirmIntervention(room.game, actor);
    },

    predict(room, player, payload) {
        requirePlaying(room);
        const actor = actorFor(room, player, payload);
        Engine.submitPrediction(room.game, actor, payload.value);
    },

    reveal(room, player) {
        requireHost(room, player);
        requirePlaying(room);
        Engine.reveal(room.game);
    },

    next(room, player) {
        requireHost(room, player);
        requirePlaying(room);
        Engine.nextTurn(room.game);
        if (room.game.phase === Engine.PHASES.FINISHED) finishGame(room, { completed: true });
    },

    // Protagonista desconectado: su turno pasa al final de la cola.
    postpone(room, player) {
        requireHost(room, player);
        requirePlaying(room);
        Engine.postponeTurn(room.game);
    },

    // Terminar antes de tiempo: se ve la clasificación, sin Xarcoins.
    finish(room, player) {
        requireHost(room, player);
        requirePlaying(room);
        Engine.finish(room.game);
        finishGame(room, { completed: false });
    },

    // Otra partida en la misma sala, con la misma configuración.
    rematch(room, player) {
        requireHost(room, player);
        if (room.phase !== 'FINISHED') throw actionError('not_now', 'La revancha se prepara al terminar la partida.');
        room.game = null;
        room.phase = 'LOBBY';
    },

    kick(room, player, payload) {
        requireHost(room, player);
        requireLobby(room);
        const target = findPlayer(room, payload.playerId);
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

    if (!isPlainObject(payload) || typeof payload.type !== 'string' || payloadTooLarge(payload)) {
        return reply({ ok: false, code: 'invalid', error: 'Acción no válida.' });
    }
    const handler = Object.hasOwn(ACTIONS, payload.type) ? ACTIONS[payload.type] : null;
    if (!handler) return reply({ ok: false, code: 'invalid', error: 'Acción no válida.' });

    // La sala y la plaza salen del socket, nunca del mensaje.
    const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
    const room = roomId && Object.hasOwn(rooms, roomId) ? rooms[roomId] : null;
    const player = room ? findPlayer(room, socket.data?.axfPlayerId) : null;
    if (!room || !player || player.socketId !== socket.id) {
        return reply({ ok: false, code: 'no_session', error: 'No estás en ninguna sala de A-X-F.' });
    }
    if (!takeToken(player)) return reply({ ok: false, code: 'rate', error: 'Demasiadas acciones seguidas. Espera un momento.' });

    let data;
    try {
        data = handler(room, player, payload);
    } catch (error) {
        if (error instanceof Engine.AxfError) {
            emitState(room, player);
            return reply({ ok: false, code: error.code, error: error.message });
        }
        console.error('[A-X-F] Error en una acción:', error);
        return reply({ ok: false, code: 'internal', error: 'No se pudo completar la acción.' });
    }

    if (rooms[room.id]) broadcast(room);
    return reply(data ? { ok: true, ...data } : { ok: true });
}

// --- Entrada, reconexión y salida -------------------------------------------------------

function attachPlayer(socket, room, player, { isRejoin }) {
    room.io ||= socket.server;
    if (player.socketId && player.socketId !== socket.id && ioOf(room)) {
        const previous = ioOf(room).sockets?.sockets?.get(player.socketId);
        if (previous) {
            previous.leave?.(ROOM_PREFIX + room.id);
            if (Utils.getSocketGameRoom(previous, GAME_KEY) === room.id) Utils.setSocketGameRoom(previous, GAME_KEY, null);
            if (previous.data?.axfPlayerId === player.id) previous.data.axfPlayerId = null;
            previous.emit?.('axf:replaced', { message: 'Tu partida se ha abierto en otra conexión.' });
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
    socket.data.axfPlayerId = player.id;

    const payload = { playerId: player.id, name: player.name, room: GAME_KEY, roomId: room.id, resumeToken };
    if (isRejoin) payload.isRejoin = true;
    socket.emit('joinedSuccess', payload);

    updateEmptyTimer(room);
    broadcast(room);
}

function handleJoin(socket, nameRaw, targetRoomId, data = {}) {
    if (!socket?.data || !isPlainObject(data)) {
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
        if (!wantsNew) return socket.emit('joinError', 'Esa sala de A-X-F no existe.');
        if (!canSocketCreateRoom(socket)) {
            return socket.emit('joinError', 'No tienes permiso para crear otra sala. Únete a una sala existente o registra tu cuenta.');
        }
        if (Object.keys(rooms).length >= envMs('AXF_MAX_ROOMS', 8)) {
            return socket.emit('joinError', 'No caben más salas de A-X-F ahora mismo.');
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
        return socket.emit('joinError', 'La partida ya ha empezado. Espera a la siguiente.');
    }
    if (activePlayers(room).length >= RULES.maxPlayers) {
        return socket.emit('joinError', `La sala ya tiene ${RULES.maxPlayers} jugadores.`);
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
    if (!socket?.data || typeof savedId !== 'string' || typeof savedRoomId !== 'string' || !isPlainObject(data)) {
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
            if (socket.data?.axfPlayerId === player.id) socket.data.axfPlayerId = null;
        }
    }

    if (inGame(room, player.id) && room.phase === 'PLAYING') {
        // Abandona la partida en curso: sus turnos pendientes desaparecen.
        player.left = true;
        player.connected = false;
        player.resumeTokenHash = null;
        Engine.removePlayer(room.game, player.id);
    } else {
        room.players = room.players.filter(item => item.id !== player.id);
    }

    if (room.hostPlayerId === player.id) transferHost(room);

    if (!activePlayers(room).length) {
        destroyRoom(room.id);
        return;
    }

    if (room.phase === 'PLAYING' && room.game?.phase === Engine.PHASES.FINISHED) {
        finishGame(room, { completed: false });
    }
    afterPresenceChange(room);
}

function afterPresenceChange(room) {
    updateEmptyTimer(room);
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

// Una desconexión no avanza nada: la plaza, el turno, la nota y las
// predicciones se conservan hasta que vuelva.
function handleDisconnect(socket) {
    const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
    if (!roomId || !Object.hasOwn(rooms, roomId)) return;
    const room = rooms[roomId];
    const player = findPlayer(room, socket.data?.axfPlayerId);
    if (!player || player.socketId !== socket.id) return;

    player.connected = false;
    if (room.game) Engine.setConnected(room.game, player.id, false);

    // En UNIMÓVIL el anfitrión es el único dispositivo: no se transfiere.
    if (room.hostPlayerId === player.id && gameMode(room) !== MODES.UNIMOVIL) {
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

    socket.on('axf:action', (payload, ack) => handleAction(socket, payload, ack));

    // Estado completo bajo demanda (al volver a la pestaña, por ejemplo).
    socket.on('axf:sync', ack => {
        const reply = typeof ack === 'function' ? ack : () => {};
        const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
        const room = roomId && Object.hasOwn(rooms, roomId) ? rooms[roomId] : null;
        const player = room ? findPlayer(room, socket.data?.axfPlayerId) : null;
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
        return {
            id: room.id,
            players: isUnimovil(room) ? Math.max(connected.length, room.localPlayers.length) : connected.length,
            playerNames: isUnimovil(room) ? room.localPlayers.map(player => player.name) : connected.map(player => player.name),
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
