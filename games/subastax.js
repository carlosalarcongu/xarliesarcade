'use strict';

// SUBASTAX · salas (Socket.IO).
//
// Juego de subastas de puja secreta: todos empiezan con 20 monedas y pujan
// por cartas de UNA única temática. Este módulo gestiona salas, identidad,
// reconexión, sincronización y Xarcoins; las reglas viven en lib/subastax/.
// El servidor es la única autoridad: el cliente envía intenciones y recibe
// su propia vista. Sin temporizadores de juego: el anfitrión avanza.
//
// Modalidades:
//  - MULTIJUGADOR: cada jugador en su dispositivo. Una puja solo vuelve a
//    su autor hasta la revelación.
//  - UNICELULAR: un solo dispositivo (el del anfitrión) que pasa de mano en
//    mano. El anfitrión ocupa la primera plaza (su propia identidad) y añade
//    jugadores locales con un nombre. Ninguna puja vuelve al dispositivo
//    antes de revelar (ni siquiera en la respuesta a la acción).
//
// Xarcoins: 5 por partida completada, iguales para todos. En UNICELULAR solo
// se puede verificar la identidad del dueño del dispositivo, así que solo
// cobra esa plaza y solo si tiene una cuenta (como el modo unicelular de
// Tabú). Los nombres locales escritos a mano no cobran nunca.

const crypto = require('node:crypto');
const path = require('node:path');
const Database = require('better-sqlite3');

const Utils = require('./utils');
const { canSocketCreateRoom } = require('../lib/socketAuthorization');
const activityRewards = require('../lib/activityRewards');
const Engine = require('../lib/subastax/engine');
const {
    RULES,
    MODES,
    MODE_LABELS,
    FREE_THEME_ID,
    DEFAULT_THEME_ID,
    isMode,
    normalizeAuctions,
    resolveTheme,
    themeOptions
} = require('../lib/subastax/rules');

const GAME_KEY = 'subastax';
const ROOM_PREFIX = 'subastax_';
const MAX_NAME_LENGTH = 20;
const LOCAL_PREFIX = 'L:';
// Cabe la lista de LIBRE (hasta 60 artículos de 40 caracteres).
const MAX_ACTION_BYTES = 8192;
const RATE = Object.freeze({ burst: envMs('SUBASTAX_RATE_BURST', 20), perSecond: 8 });

// Recompensa única e igual para todos: no hay bonificaciones.
const ARCADE_POINTS = Object.freeze({ completed: 5 });

function envMs(name, fallback) {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

const timings = () => ({
    // Un anfitrión desconectado conserva el cargo este tiempo.
    hostGraceMs: envMs('SUBASTAX_HOST_GRACE_MS', 60_000),
    // Sala sin nadie conectado.
    emptyLobbyMs: envMs('SUBASTAX_EMPTY_LOBBY_MS', 10 * 60_000),
    emptyGameMs: envMs('SUBASTAX_EMPTY_GAME_MS', 30 * 60_000)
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
        auctions: RULES.defaultAuctions,
        themeId: DEFAULT_THEME_ID,
        freeLabel: '',
        freeItems: ''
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
        // Jugadores añadidos al móvil compartido (UNICELULAR).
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
            console.error('[SUBASTAX] Error en un temporizador:', error);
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

function isUni(room) {
    return room.settings.mode === MODES.UNICELULAR;
}

// Participantes de la próxima partida. En UNICELULAR, el anfitrión (su
// identidad real) ocupa la primera plaza y después van los locales.
function lobbyParticipants(room) {
    if (isUni(room)) {
        const host = findPlayer(room, room.hostPlayerId);
        return [
            ...(host ? [{ id: host.id, name: host.name, hostSeat: true }] : []),
            ...room.localPlayers.map(player => ({ id: player.id, name: player.name }))
        ];
    }
    return connectedPlayers(room).map(player => ({ id: player.id, name: player.name }));
}

function currentTheme(room) {
    return resolveTheme(room.settings.themeId, { label: room.settings.freeLabel, items: room.settings.freeItems });
}

function buildState(room, viewer) {
    const isHost = viewer?.id === room.hostPlayerId;
    const mode = gameMode(room);
    const uni = mode === MODES.UNICELULAR;
    const game = room.game;
    const theme = currentTheme(room);
    // En UNICELULAR la vista del dispositivo es neutra (sin pujas propias).
    const viewerId = uni ? null : (viewer && inGame(room, viewer.id) ? viewer.id : null);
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
            auctions: room.settings.auctions,
            themeId: room.settings.themeId,
            freeLabel: room.settings.freeLabel,
            // La lista de LIBRE solo la necesita quien la edita.
            freeItems: isHost && room.phase !== 'PLAYING' ? room.settings.freeItems : '',
            theme: theme.theme ? { id: theme.theme.id, label: theme.theme.label, icon: theme.theme.icon, color: theme.theme.color } : null,
            themeReady: theme.ok,
            themeError: theme.error,
            freeItemCount: theme.itemCount ?? null
        },
        options: {
            modes: Object.values(MODES).map(id => ({ id, label: MODE_LABELS[id] })),
            auctions: { min: RULES.minAuctions, max: RULES.maxAuctions },
            themes: themeOptions(),
            minDeckSize: RULES.minDeckSize,
            minPlayers: RULES.minPlayers,
            maxPlayers: RULES.maxPlayers,
            startingCoins: RULES.startingCoins,
            freeLabelMaxLength: RULES.freeLabelMaxLength
        },
        players: activePlayers(room).map(player => ({
            id: player.id,
            name: player.name,
            connected: player.connected,
            isHost: player.id === room.hostPlayerId,
            inGame: inGame(room, player.id)
        })),
        localPlayers: room.localPlayers.map(player => ({ id: player.id, name: player.name })),
        participants: participants.map(item => ({ id: item.id, name: item.name, hostSeat: Boolean(item.hostSeat) })),
        rewardPoints: ARCADE_POINTS.completed,
        rewardNote: uni
            ? 'En UNICELULAR solo se puede verificar la cuenta del dueño del móvil: solo esa plaza recibe Xarcoins.'
            : 'Cada participante recibe 5 Xarcoins al completar la partida.',
        rewards: room.lastRewards,
        game: game ? Engine.getView(game, viewerId) : null
    };
}

function emitState(room, player) {
    const io = ioOf(room);
    if (!io || !player.connected || !player.socketId) return;
    io.to(player.socketId).emit('subastax:state', buildState(room, player));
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
        throw new Engine.SubastaxError('too_few_players', isUni(room)
            ? 'Añade al menos otro jugador en este móvil.'
            : `Hacen falta al menos ${RULES.minPlayers} jugadores conectados.`);
    }
    const theme = currentTheme(room);
    if (!theme.ok) throw new Engine.SubastaxError('theme_not_ready', theme.error || 'La temática no está lista.');

    room.gameId = crypto.randomUUID();
    room.game = Engine.createGame({
        id: room.gameId,
        players: participants,
        mode: room.settings.mode,
        theme: theme.theme,
        auctions: room.settings.auctions,
        random
    });
    room.game.hostSeatId = isUni(room) ? participants.find(item => item.hostSeat)?.id || null : null;
    room.players = room.players.filter(player => !player.left);
    room.lastRewards = null;
    room.phase = 'PLAYING';
    Utils.notifyHubRoomsChanged();
}

function finishGame(room, { completed }) {
    room.phase = 'FINISHED';
    if (completed) awardRewards(room);
    else room.lastRewards = [];
    Utils.notifyHubRoomsChanged();
}

// 5 Xarcoins por partida completada (todas las subastas confirmadas). La
// cantidad la fija el servidor; nunca el cliente.
function computeRewards(room) {
    const game = room.game;
    if (!game || !Engine.isComplete(game)) return [];

    if (game.mode === MODES.UNICELULAR) {
        const host = room.players.find(player => player.id === game.hostSeatId);
        const seat = game.players.find(player => player.id === game.hostSeatId && !player.left);
        if (!host || !seat || !host.accountId) return [];
        return [{ player: host.name, points: ARCADE_POINTS.completed, reason: 'SUBASTAX: partida completada' }];
    }

    // Un nombre por plaza, sin repetidos.
    const seen = new Set();
    return game.players
        .filter(player => !player.left)
        .filter(player => {
            const key = player.name.toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .map(player => ({ player: player.name, points: ARCADE_POINTS.completed, reason: 'SUBASTAX: partida completada' }));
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
        console.error('[SUBASTAX] No se pudieron dar los Xarcoins:', error.message);
    }
}

// --- Acciones ---------------------------------------------------------------------------

function actionError(code, message) {
    return new Engine.SubastaxError(code, message);
}

function requireHost(room, player) {
    if (player.id !== room.hostPlayerId) throw actionError('not_host', 'Solo el anfitrión puede hacerlo.');
}

function requireLobby(room) {
    if (room.phase === 'PLAYING') throw actionError('not_now', 'La partida ya ha empezado: la configuración y la temática están bloqueadas.');
}

function requirePlaying(room) {
    if (room.phase !== 'PLAYING' || !room.game) throw actionError('not_now', 'No hay ninguna partida en curso.');
}

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// En UNICELULAR el dispositivo del anfitrión actúa por la plaza indicada;
// en multijugador, cada socket solo por la suya (se ignora cualquier id).
function actorFor(room, player, payload) {
    if (room.game.mode === MODES.UNICELULAR) {
        requireHost(room, player);
        const id = typeof payload.playerId === 'string' ? payload.playerId : '';
        if (!room.game.players.some(item => item.id === id && !item.left)) throw actionError('invalid_player', 'Jugador no válido.');
        return id;
    }
    if (!inGame(room, player.id)) throw actionError('not_player', 'No juegas en esta partida.');
    return player.id;
}

function afterGameStep(room) {
    if (room.game.phase === Engine.PHASES.FINISHED) finishGame(room, { completed: Engine.isComplete(room.game) });
}

const ACTIONS = {
    settings(room, player, payload) {
        requireHost(room, player);
        requireLobby(room);
        const value = isPlainObject(payload.settings) ? payload.settings : {};
        const next = { ...room.settings };

        if (value.mode !== undefined) {
            if (!isMode(value.mode)) throw actionError('invalid_mode', 'Modalidad no válida.');
            if (value.mode === MODES.UNICELULAR && connectedPlayers(room).some(item => item.id !== player.id)) {
                throw actionError('uni_alone', 'UNICELULAR se juega con un solo móvil: en la sala solo puede estar el anfitrión.');
            }
            next.mode = value.mode;
        }
        if (value.auctions !== undefined) {
            const auctions = normalizeAuctions(value.auctions);
            if (!auctions) throw actionError('invalid_auctions', `Entre ${RULES.minAuctions} y ${RULES.maxAuctions} subastas.`);
            next.auctions = auctions;
        }
        if (value.themeId !== undefined) {
            if (typeof value.themeId !== 'string' || !themeOptions().some(item => item.id === value.themeId)) {
                throw actionError('invalid_theme', 'Temática desconocida.');
            }
            next.themeId = value.themeId;
        }
        if (value.freeLabel !== undefined) {
            if (typeof value.freeLabel !== 'string') throw actionError('invalid_theme', 'Nombre de temática no válido.');
            next.freeLabel = value.freeLabel.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, RULES.freeLabelMaxLength);
        }
        if (value.freeItems !== undefined) {
            if (typeof value.freeItems !== 'string') throw actionError('invalid_theme', 'Lista de artículos no válida.');
            next.freeItems = value.freeItems.slice(0, 4000);
        }
        if (next.themeId !== FREE_THEME_ID) {
            next.freeLabel = next.freeLabel || '';
        }
        room.settings = next;
    },

    addLocal(room, player, payload) {
        requireHost(room, player);
        requireLobby(room);
        if (!isUni(room)) throw actionError('not_uni', 'Solo en UNICELULAR se añaden jugadores al móvil.');
        const name = cleanName(payload.name);
        if (!isValidName(name)) throw actionError('invalid_name', `Nombre no válido (de 1 a ${MAX_NAME_LENGTH} letras o números).`);
        const taken = lobbyParticipants(room).map(item => item.name.toLowerCase());
        if (taken.includes(name.toLowerCase())) throw actionError('duplicate_name', 'Ya hay un jugador con ese nombre.');
        if (lobbyParticipants(room).length >= RULES.maxPlayers) throw actionError('too_many_players', `Como máximo ${RULES.maxPlayers} jugadores.`);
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

    // La respuesta nunca incluye la cantidad: en UNICELULAR el siguiente
    // jugador no puede recuperarla del dispositivo.
    bid(room, player, payload) {
        requirePlaying(room);
        const actor = actorFor(room, player, payload);
        Engine.submitBid(room.game, actor, payload.amount);
    },

    reveal(room, player) {
        requireHost(room, player);
        requirePlaying(room);
        Engine.reveal(room.game);
    },

    tiebreak(room, player) {
        requireHost(room, player);
        requirePlaying(room);
        Engine.openTiebreak(room.game);
    },

    confirm(room, player) {
        requireHost(room, player);
        requirePlaying(room);
        Engine.confirm(room.game);
    },

    next(room, player) {
        requireHost(room, player);
        requirePlaying(room);
        Engine.next(room.game);
        afterGameStep(room);
    },

    // Nueva partida en la misma sala: se vuelve al lobby (se puede cambiar
    // de temática) y todos empezarán de nuevo con 20 monedas.
    rematch(room, player) {
        requireHost(room, player);
        if (room.phase !== 'FINISHED') throw actionError('not_now', 'La nueva partida se prepara al terminar la actual.');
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
    const player = room ? findPlayer(room, socket.data?.subastaxPlayerId) : null;
    if (!room || !player || player.socketId !== socket.id) {
        return reply({ ok: false, code: 'no_session', error: 'No estás en ninguna sala de SUBASTAX.' });
    }
    if (!takeToken(player)) return reply({ ok: false, code: 'rate', error: 'Demasiadas acciones seguidas. Espera un momento.' });

    let data;
    try {
        data = handler(room, player, payload);
    } catch (error) {
        if (error instanceof Engine.SubastaxError) {
            emitState(room, player);
            return reply({ ok: false, code: error.code, error: error.message });
        }
        console.error('[SUBASTAX] Error en una acción:', error);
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
            if (previous.data?.subastaxPlayerId === player.id) previous.data.subastaxPlayerId = null;
            previous.emit?.('subastax:replaced', { message: 'Tu partida se ha abierto en otra conexión.' });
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
    socket.data.subastaxPlayerId = player.id;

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
        if (!wantsNew) return socket.emit('joinError', 'Esa sala de SUBASTAX no existe.');
        if (!canSocketCreateRoom(socket)) {
            return socket.emit('joinError', 'No tienes permiso para crear otra sala. Únete a una sala existente o registra tu cuenta.');
        }
        if (Object.keys(rooms).length >= envMs('SUBASTAX_MAX_ROOMS', 8)) {
            return socket.emit('joinError', 'No caben más salas de SUBASTAX ahora mismo.');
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

    if (isUni(room) && activePlayers(room).length) {
        return socket.emit('joinError', 'Esta sala juega en UNICELULAR: todos juegan desde el móvil del anfitrión.');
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
            if (socket.data?.subastaxPlayerId === player.id) socket.data.subastaxPlayerId = null;
        }
    }

    if (inGame(room, player.id) && room.phase === 'PLAYING') {
        // Abandona la partida en curso: deja de pujar (cuenta como pase).
        player.left = true;
        player.connected = false;
        player.resumeTokenHash = null;
        Engine.removePlayer(room.game, player.id);
        // Con menos de dos jugadores no hay subasta: se cierra sin Xarcoins.
        if (Engine.activeCount(room.game) < RULES.minPlayers && room.game.phase !== Engine.PHASES.FINISHED) {
            Engine.abort(room.game);
        }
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

// Una desconexión no avanza nada: la plaza, las monedas, la colección y las
// pujas confirmadas se conservan hasta que vuelva.
function handleDisconnect(socket) {
    const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
    if (!roomId || !Object.hasOwn(rooms, roomId)) return;
    const room = rooms[roomId];
    const player = findPlayer(room, socket.data?.subastaxPlayerId);
    if (!player || player.socketId !== socket.id) return;

    player.connected = false;
    if (room.game) Engine.setConnected(room.game, player.id, false);

    // En UNICELULAR el anfitrión es el único dispositivo: no se transfiere.
    if (room.hostPlayerId === player.id && gameMode(room) !== MODES.UNICELULAR) {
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

    socket.on('subastax:action', (payload, ack) => handleAction(socket, payload, ack));

    // Estado completo bajo demanda (al volver a la pestaña, por ejemplo).
    socket.on('subastax:sync', ack => {
        const reply = typeof ack === 'function' ? ack : () => {};
        const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
        const room = roomId && Object.hasOwn(rooms, roomId) ? rooms[roomId] : null;
        const player = room ? findPlayer(room, socket.data?.subastaxPlayerId) : null;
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
            players: isUni(room) ? lobbyParticipants(room).length : connected.length,
            playerNames: isUni(room) ? lobbyParticipants(room).map(player => player.name) : connected.map(player => player.name),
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
    _computeRewards: computeRewards,
    _awardRewards: awardRewards
};
