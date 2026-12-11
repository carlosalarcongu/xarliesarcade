'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const Database = require('better-sqlite3');
const Utils = require('./utils');
const {
    CLANS,
    RULES,
    getInitialUnitIdsForClan,
    AI_DIFFICULTY_IDS,
    getAiDifficulty
} = require('../lib/guerra7/combatConfig');
const CampaignBattles = require('../lib/guerra7/campaignBattleManager');
const CampaignStandings = require('../lib/guerra7/campaignStandings');
const CampaignOutcome = require('../lib/guerra7/campaignOutcome');
const activityRewards = require('../lib/activityRewards');
const { isSocketAdmin, canSocketCreateRoom } = require('../lib/socketAuthorization');

const db = new Database(path.join(__dirname, '../arcade.db'));
const rooms = Object.create(null);

const GAME_KEY = 'guerra7';
const ROOM_PREFIX = 'guerra7_';

const DEFAULT_CAMPAIGN_DURATION_MS = 10 * 60 * 1000;

// 7, 10, 13 ... 40 minutos.
const CAMPAIGN_DURATION_OPTIONS = (() => {
    const options = [];
    for (
        let minutes = RULES.campaign.durationMinMinutes;
        minutes <= RULES.campaign.durationMaxMinutes;
        minutes += RULES.campaign.durationStepMinutes
    ) {
        options.push(minutes);
    }
    return Object.freeze(options);
})();

// Duración de la guerra de una sala: la elige el anfitrión (7-40 minutos de
// 3 en 3; 10 por defecto). GUERRA7_CAMPAIGN_MS la sustituye solo en los
// tests de integración.
function getCampaignDurationMs(room = null) {
    const configured = Number(process.env.GUERRA7_CAMPAIGN_MS);
    if (configured > 0) return configured;

    const minutes = Number(room?.campaignDurationMinutes);
    return CAMPAIGN_DURATION_OPTIONS.includes(minutes)
        ? minutes * 60 * 1000
        : DEFAULT_CAMPAIGN_DURATION_MS;
}

// Provincia donde se muestra el nombre del jugador de cada país: su
// capital si la conserva; si no, la que lleva más tiempo en su poder.
function getBannerProvinceId(room, team) {
    const owned = room.provinces.filter(province => province.ownerCountryId === team.zoneId);
    if (!owned.length) return null;

    const capital = owned.find(province => province.id === team.capitalProvinceId);
    if (capital) return capital.id;

    return owned
        .map(province => ({
            province,
            since: Number(province.lastConqueredAt) || 0,
            initial: province.initialControllerCountryId === team.zoneId ? 0 : 1
        }))
        .sort((a, b) =>
            a.since - b.since ||
            a.initial - b.initial ||
            a.province.id.localeCompare(b.province.id)
        )[0].province.id;
}

// Clan para una IA: uno que no tenga nadie mientras queden libres.
function pickAiClanId(usedClanIds) {
    const all = Object.keys(CLANS);
    const free = RULES.clans.uniquePerRoom
        ? all.filter(id => !usedClanIds.has(id))
        : all;
    const pool = free.length ? free : all;
    const clanId = pool[crypto.randomInt(pool.length)];
    usedClanIds.add(clanId);
    return clanId;
}
// Configurable solo para acelerar los tests de integración.
const ALLOCATION_DURATION_MS = Number(process.env.GUERRA7_ALLOCATION_MS) > 0
    ? Number(process.env.GUERRA7_ALLOCATION_MS)
    : 5000;
const EMPTY_ROOM_GRACE_MS = 120 * 1000;
const LOBBY_DISCONNECT_GRACE_MS = Number(process.env.GUERRA7_LOBBY_GRACE_MS) > 0
    ? Number(process.env.GUERRA7_LOBBY_GRACE_MS)
    : 60 * 1000;
const CAMPAIGN_BATTLE_TICK_MS = 50;
// Desconexión en plena batalla: tras este margen (cortes breves de red),
// las batallas que dirigía el jugador pasan a la IA y puede retomarlas.
const BATTLE_DISCONNECT_GRACE_MS = Number(process.env.GUERRA7_BATTLE_GRACE_MS) > 0
    ? Number(process.env.GUERRA7_BATTLE_GRACE_MS)
    : 15 * 1000;

// Xarcoins al terminar una campaña (una vez por jugador y campaña): según
// la dificultad de la IA (RULES.aiDifficulty.levels.*.arcadePoints).
// Normal: 20 por participar, +15 al ganador y +8 al segundo.
const PLACE_NAMES = Object.freeze(['victoria', 'segundo puesto', 'tercer puesto']);

// Opciones de dificultad para el lobby (con su recompensa).
const AI_DIFFICULTY_OPTIONS = Object.freeze(AI_DIFFICULTY_IDS.map(id => {
    const level = getAiDifficulty(id);
    return Object.freeze({
        id,
        name: level.name,
        placements: Object.freeze([...level.arcadePoints.placements]),
        others: level.arcadePoints.others,
        attackTimeVictoryPercent: level.attackTimeVictoryPercent
    });
}));
const CAMPAIGN_BATTLE_BROADCAST_MS = 100;
const { BATTLE_PACE } = require('../lib/guerra7/combatSimulator');

// Mapas disponibles (volcánico por defecto, España y Archipiélago). Cada sala guarda
// su room.mapId; los datos se validan al cargar lib/guerra7/mapRegistry.
const MapRegistry = require('../lib/guerra7/mapRegistry');

// Las salas se nombran con las capitales del mapa predeterminado.
const DEFAULT_MAP = MapRegistry.getMap(MapRegistry.DEFAULT_MAP_ID);

function roomMap(room) {
    return MapRegistry.getRoomMap(room);
}


function issueResumeToken(player) {
    const token = crypto.randomBytes(32).toString('hex');
    player.resumeTokenHash = crypto
        .createHash('sha256')
        .update(token)
        .digest('hex');
    return token;
}

function hasValidResumeToken(player, token) {
    if (
        typeof token !== 'string' ||
        !/^[a-f0-9]{64}$/i.test(token) ||
        !player.resumeTokenHash
    ) {
        return false;
    }

    const candidate = crypto.createHash('sha256').update(token).digest();
    const expected = Buffer.from(player.resumeTokenHash, 'hex');

    return candidate.length === expected.length &&
        crypto.timingSafeEqual(candidate, expected);
}

function cleanName(value) {
    if (typeof value !== 'string') return '';

    return value
        .replace(/👑|👤/g, '')
        .trim()
        .toLowerCase();
}

function normalizeCapitalRoomId(value) {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '');
}

function getCapitalRoomOptions() {
    return DEFAULT_MAP.nations.map(nation => {
        const province = DEFAULT_MAP.provinces.find(
            item => item.id === nation.capitalProvinceId
        );

        if (!province || typeof province.name !== 'string') {
            return null;
        }

        return {
            id: normalizeCapitalRoomId(province.name),
            name: province.name
        };
    }).filter(item => item && item.id);
}

function getCapitalIdFromRoomId(roomId) {
    const match = String(roomId || '').match(
        /^G7-([A-Z0-9]+)-[A-F0-9]{4}$/i
    );

    return match
        ? match[1].toUpperCase()
        : normalizeCapitalRoomId(roomId);
}

function getCapitalRoomName(roomId) {
    const capitalId = getCapitalIdFromRoomId(roomId);

    return getCapitalRoomOptions().find(
        item => item.id === capitalId
    )?.name || roomId;
}

function createRoomId(preferredCapitalId = null) {
    const occupiedCapitalIds = new Set(
        Object.values(rooms).map(room =>
            getCapitalIdFromRoomId(room.id)
        )
    );

    const available = getCapitalRoomOptions().filter(
        item => !occupiedCapitalIds.has(item.id)
    );

    if (available.length === 0) {
        throw new Error('No quedan capitales disponibles para crear una sala.');
    }

    const preferred = preferredCapitalId
        ? available.find(
            item => item.id === normalizeCapitalRoomId(preferredCapitalId)
        )
        : null;

    const selected = preferred ||
        available[crypto.randomInt(available.length)];

    let roomId;

    do {
        const suffix = crypto.randomBytes(2)
            .toString('hex')
            .toUpperCase();

        roomId = `G7-${selected.id}-${suffix}`;
    } while (Object.hasOwn(rooms, roomId));

    return roomId;
}

function clearRoomTimer(room, key) {
    if (room && room.timers && room.timers[key]) {
        clearTimeout(room.timers[key]);
        room.timers[key] = null;
    }
}

function createInitialProvinces(map = DEFAULT_MAP) {
    return map.provinces.map(province => ({
        ...province,
        ownerCountryId: province.initialControllerCountryId,
        previousOwnerCountryId: null,
        protectedAgainstCountryId: null,
        protectionUntil: 0,
        lastConqueredAt: null,
        conquestCount: 0
    }));
}

function createRoom(roomId) {
    const room = {
        id: roomId,
        roomName: getCapitalRoomName(roomId),
        game: GAME_KEY,
        players: [],
        hostPlayerId: null,
        createdAt: Date.now(),
        phase: 'LOBBY',
        mapId: MapRegistry.DEFAULT_MAP_ID,
        campaignDurationMinutes: RULES.campaign.defaultDurationMinutes,
        aiDifficulty: RULES.aiDifficulty.defaultLevel,
        selectionMode: 'manual',
        // Clanes: cada jugador elige el suyo ('manual') o se reparten al
        // azar al empezar la guerra ('random'), sin repetir mientras queden.
        clanSelectionMode: 'manual',
        selectionOrder: [],
        teams: [],
        activeBattles: [],
        lastBattleTickAt: null,
        provinces: createInitialProvinces(),
        campaignStartedAt: null,
        campaignEndsAt: null,
        timers: {
            allocation: null,
            campaign: null,
            empty: null,
            battles: null
        }
    };

    rooms[roomId] = room;
    return room;
}

function destroyRoom(roomId) {
    const room = rooms[roomId];
    if (!room) return;

    for (const key of Object.keys(room.timers)) {
        clearRoomTimer(room, key);
    }

    delete rooms[roomId];

    try {
        require('../lib/socketAuthorization')
            .unregisterCreatedRoom(GAME_KEY, roomId);
    } catch (error) {
        console.error('[Guerra 7] No se pudo desregistrar la sala:', error);
    }

    Utils.notifyHubRoomsChanged();
}

function getConnectedPlayers(room) {
    return room.players.filter(player => player.connected && !player.abandoned);
}

function scheduleEmptyRoomClose(room) {
    if (!room || getConnectedPlayers(room).length > 0) return;

    clearRoomTimer(room, 'empty');

    room.timers.empty = setTimeout(() => {
        const current = rooms[room.id];
        if (!current) return;

        if (getConnectedPlayers(current).length === 0) {
            destroyRoom(current.id);
        }
    }, EMPTY_ROOM_GRACE_MS);

    room.timers.empty.unref?.();
}

function cancelEmptyRoomClose(room) {
    clearRoomTimer(room, 'empty');
}

function lobbyReleaseTimerKey(player) {
    return `lobbyRelease:${player.id}`;
}

function cancelLobbyRelease(room, player) {
    if (!room || !player) return;

    const key = lobbyReleaseTimerKey(player);
    clearRoomTimer(room, key);
    delete room.timers[key];
}

function reassignHostIfNeeded(room) {
    const host = room.players.find(item => item.id === room.hostPlayerId);

    if (host && !host.abandoned && host.connected) return;

    room.hostPlayerId =
        getConnectedPlayers(room)[0]?.id ||
        room.players.find(item => !item.abandoned)?.id ||
        null;
}

// Elimina del lobby una plaza desconectada. Solo tiene efecto en LOBBY:
// en cualquier otra fase la plaza se conserva para poder reconectar.
function removeLobbyPlayer(room, player) {
    if (!room || !player || room.phase !== 'LOBBY' || player.connected) {
        return false;
    }

    cancelLobbyRelease(room, player);

    const index = room.players.indexOf(player);
    if (index === -1) return false;

    room.players.splice(index, 1);
    reassignHostIfNeeded(room);
    return true;
}

// Una plaza desconectada en el lobby se reserva durante
// LOBBY_DISCONNECT_GRACE_MS; después se libera para que no bloquee
// el inicio de la guerra ni ocupe sitio indefinidamente.
function scheduleLobbyRelease(io, room, player) {
    if (!room || !player || room.phase !== 'LOBBY') return;

    cancelLobbyRelease(room, player);

    const key = lobbyReleaseTimerKey(player);

    room.timers[key] = setTimeout(() => {
        const current = rooms[room.id];
        if (!current) return;

        delete current.timers[key];

        if (!removeLobbyPlayer(current, player)) return;

        if (current.players.length === 0) {
            destroyRoom(current.id);
            return;
        }

        notifyRoomChanged(io, current);
    }, LOBBY_DISCONNECT_GRACE_MS);

    room.timers[key].unref?.();
}

function scheduleBattleRelease(io, room, player) {
    if (!room || !player || room.phase !== 'ACTIVE') return;
    if (!CampaignBattles.isPlayerBusy(room, player.id)) return;

    const key = `battleRelease:${player.id}`;
    if (room.timers[key]) clearTimeout(room.timers[key]);

    room.timers[key] = setTimeout(() => {
        const current = rooms[room.id];
        if (!current) return;

        delete current.timers[key];

        const latest = current.players.find(item => item.id === player.id);
        if (!latest || latest.connected || current.phase !== 'ACTIVE') return;

        if (!CampaignBattles.releasePlayerBattles(current, player.id).length) return;

        broadcastBattleState(io, current, { forceSnapshots: true });
        notifyRoomChanged(io, current);
    }, BATTLE_DISCONNECT_GRACE_MS);

    room.timers[key].unref?.();
}

// Marca una plaza como desconectada sin eliminarla.
function markPlayerDisconnected(io, room, player) {
    player.connected = false;

    reassignHostIfNeeded(room);

    if (room.phase === 'LOBBY') {
        scheduleLobbyRelease(io, room, player);
    }

    scheduleBattleRelease(io, room, player);

    if (getConnectedPlayers(room).length === 0) {
        scheduleEmptyRoomClose(room);
    }
}


function getPublicState(room, viewerId = null) {
    const map = roomMap(room);
    const players = room.players.map(player => ({
        id: player.id,
        name: player.name,
        connected: player.connected,
        abandoned: Boolean(player.abandoned),
        isHost: player.id === room.hostPlayerId,
        isMe: player.id === viewerId,
        nationId: player.nationId || null,
        clanId: player.clanId || null,
        isBot: false
    }));

    const activeBattles = (room.activeBattles || []).filter(record =>
        record.status === 'ACTIVE' &&
        record.engineBattle?.status === 'active'
    );

    const teams = room.teams.map(team => {
        const provinceCount = room.provinces.filter(
            province => province.ownerCountryId === team.zoneId
        ).length;

        const attacking = activeBattles.some(
            battle => battle.attackerNationId === team.nationId
        );

        const defending = activeBattles.some(
            battle => battle.defenderNationId === team.nationId
        );

        const activity = attacking && defending
            ? 'BOTH'
            : attacking
                ? 'ATTACKING'
                : defending
                    ? 'DEFENDING'
                    : 'IDLE';

        return {
            nationId: team.nationId,
            nationName: team.nationName,
            zoneId: team.zoneId,
            capitalProvinceId: team.capitalProvinceId,
            playerId: team.playerId || null,
            playerName: team.playerName,
            clanId: team.clanId || null,
            bannerProvinceId: ['ACTIVE', 'FINISHED'].includes(room.phase)
                ? getBannerProvinceId(room, team)
                : null,
            isBot: Boolean(team.isBot),
            isNeutral: Boolean(team.isNeutral),
            botRole: team.botRole || null,

            // Datos estratégicos calculados por el servidor.
            provinceCount,
            crowns: Number.isSafeInteger(team.crowns) ? team.crowns : 0,
            activity,
            eliminated: Boolean(team.eliminatedAt),
            eliminationOrder: team.eliminationOrder || null,

            // Composición del ejército disponible.
            selectedUnitIds: Array.isArray(team.selectedUnitIds)
                ? [...team.selectedUnitIds]
                : [],
            unlockedUnitIds: Array.isArray(team.unlockedUnitIds)
                ? [...team.unlockedUnitIds]
                : []
        };
    });

    const standings = CampaignStandings.buildCampaignStandings(room);

    // Puesto en directo de quien mira (mismas reglas que la clasificación
    // final), para la franja de estado durante la guerra.
    let viewerPosition = null;
    if (viewerId && room.phase === 'ACTIVE') {
        const row = CampaignOutcome.buildStandings(room)
            .find(item => item.playerId === viewerId);
        viewerPosition = row ? row.position : null;
    }

    return {
        roomId: room.id,
        roomName: room.roomName,
        phase: room.phase,
        hostPlayerId: room.hostPlayerId,
        selectionMode: room.selectionMode,
        clanSelectionMode: room.clanSelectionMode || 'manual',
        selectionOrder: room.selectionOrder,
        players,
        teams,
        standings,
        viewerPosition,
        finalResult: room.finalResult
            ? {
                reason: room.finalResult.reason,
                finishedAt: room.finalResult.finishedAt,
                winner: room.finalResult.winner,
                rewards: room.finalResult.rewards,
                aiDifficulty: room.finalResult.aiDifficulty || null
            }
            : null,
        finishReason: room.finishReason || null,
        mapId: map.id,
        mapName: map.name,
        mapOptions: MapRegistry.listMapOptions(),
        nations: map.nations,
        provinces: room.provinces,
        countryConnections: map.countryConnections,
        playableNationIds: Array.from(map.playableNationIds),
        maxHumanPlayers: map.maxHumanPlayers,
        campaignDurationMs: room.phase === 'LOBBY'
            ? getCampaignDurationMs(room)
            : room.campaignDurationMs || getCampaignDurationMs(room),
        campaignDurationMinutes: room.campaignDurationMinutes || RULES.campaign.defaultDurationMinutes,
        campaignDurationOptions: CAMPAIGN_DURATION_OPTIONS,
        aiDifficulty: getAiDifficulty(room.aiDifficulty).id,
        aiDifficultyOptions: AI_DIFFICULTY_OPTIONS,
        clanUniquePerRoom: RULES.clans.uniquePerRoom === true,
        allocationDurationMs: ALLOCATION_DURATION_MS,
        campaignStartedAt: room.campaignStartedAt,
        campaignEndsAt: room.campaignEndsAt,
        initialCapitalProtectionMs: RULES.territory.initialCapitalProtectionMs,
        serverTime: Date.now(),
        viewerId
    };
}


const { toSocketPayload } = require('../lib/guerra7/socketPayload');

function broadcastRoom(io, room, eventName = 'guerra7CampaignState') {
    if (!room || !rooms[room.id]) return;

    // Cada participante recibe su propia vista del estado.
    // Es imprescindible para que getPublicState marque correctamente
    // isMe y viewerId en las selecciones del lobby.
    for (const player of getConnectedPlayers(room)) {
        const recipientSocket = player.socketId
            ? io?.sockets?.sockets?.get(player.socketId)
            : null;

        if (!recipientSocket) continue;

        const publicState = toSocketPayload(
            getPublicState(room, player.id)
        );

        recipientSocket.emit(eventName, publicState);
    }
}

function notifyRoomChanged(io, room) {
    broadcastRoom(io, room);
    Utils.notifyHubRoomsChanged();
}

// Envía el estado de las batallas de campaña.
//
// options.includeProvinces: añade las provincias (solo cuando cambian de
//   propietario o en una sincronización; el cliente conserva las últimas).
// options.onlySocketId: limita el envío a un destinatario.
// options.forceSnapshots: reenvía los snapshots finales ya entregados.
function broadcastBattleState(io, room, options = {}) {
    if (!room || !rooms[room.id] || !io?.sockets?.sockets) return;

    const recipients = [];

    for (const player of getConnectedPlayers(room)) {
        if (options.onlySocketId && player.socketId !== options.onlySocketId) continue;

        const socket = player.socketId
            ? io.sockets.sockets.get(player.socketId)
            : null;

        if (socket) recipients.push({ player, socket });
    }

    if (recipients.length === 0) return;

    const now = Date.now();
    const statesBySocket = CampaignBattles.buildViewerBattleStates(
        room,
        recipients.map(({ player, socket }) => ({
            playerId: player.id,
            socketId: socket.id
        })),
        { now, forceSnapshots: options.forceSnapshots === true }
    );

    const provinces = options.includeProvinces
        ? toSocketPayload(room.provinces)
        : undefined;

    for (const { socket } of recipients) {
        const payload = toSocketPayload({
            battles: statesBySocket.get(socket.id) || [],
            serverTime: now
        });

        if (provinces) payload.provinces = provinces;

        socket.emit('guerra7CampaignBattleState', payload);
    }
}

function tickCampaignBattles(io, roomId) {
    const room = rooms[roomId];
    if (!room) return;

    if (!['ACTIVE', 'FINISHED'].includes(room.phase)) return;

    const now = Date.now();
    const previousTick = room.lastBattleTickAt || now;

    // Evita recuperar de golpe varios segundos si el event loop se bloquea.
    const deltaMs = Math.min(
        250,
        Math.max(0, now - previousTick)
    );

    room.lastBattleTickAt = now;

    if (deltaMs > 0) {
        // Ritmo base de la batalla (RULES.speed.battlePace, algo más lenta).
        const result = CampaignBattles.advanceRoom(room, deltaMs * BATTLE_PACE, now);

        if (result.changed) {
            const lastBroadcast = room.lastBattleBroadcastAt || 0;
            const shouldBroadcast =
                result.finished.length > 0 ||
                now - lastBroadcast >= CAMPAIGN_BATTLE_BROADCAST_MS;

            if (shouldBroadcast) {
                room.lastBattleBroadcastAt = now;
                broadcastBattleState(io, room, {
                    includeProvinces: result.finished.length > 0
                });
            }

            if (result.finished.length > 0) {
                notifyCapitalRewards(io, room, result.finished);
                resolveCampaignProgress(io, room, now);
                notifyRoomChanged(io, room);
            }
        }

        if (
            room.phase === 'FINISHED' &&
            !room.activeBattles.some(battle => battle.status === 'ACTIVE')
        ) {
            clearRoomTimer(room, 'battles');
            room.timers.battles = null;
            room.lastBattleTickAt = null;
        }
    }

    // Al finalizar la campaña, el reloj de las batallas existentes
    // continúa únicamente hasta resolver el último enfrentamiento.
    if (
        room.phase === 'FINISHED' &&
        !room.activeBattles.some(battle => battle.status === 'ACTIVE')
    ) {
        clearRoomTimer(room, 'battles');
        room.timers.battles = null;
        room.lastBattleTickAt = null;
        finalizeCampaign(io, room);
    }
}

// Tropa de capital ganada (ametrallador o instructor de palomas): aviso
// privado al jugador del país vencedor.
function notifyCapitalRewards(io, room, finished) {
    for (const item of finished) {
        const reward = item.result?.capitalReward;
        if (!reward) continue;

        const record = room.activeBattles.find(battle => battle.id === item.battleId);
        const team = record ? room.teams.find(other => other.zoneId === record.attackerZoneId) : null;
        const player = team?.playerId ? room.players.find(other => other.id === team.playerId) : null;
        const socket = player?.socketId ? getSocketById(io, player.socketId) : null;

        socket?.emit('guerra7CapitalReward', {
            provinceName: item.result.provinceName,
            unitId: reward.unitId,
            unitName: reward.unitName,
            crowns: reward.crowns,
            autoSelected: reward.autoSelected
        });
    }

    // Tropa aleatoria ganada (atacando o defendiendo).
    for (const item of finished) {
        const reward = item.result?.randomReward;
        if (!reward) continue;

        const team = room.teams.find(other => other.zoneId === reward.zoneId);
        const player = team?.playerId ? room.players.find(other => other.id === team.playerId) : null;
        const socket = player?.socketId ? getSocketById(io, player.socketId) : null;

        socket?.emit('guerra7CapitalReward', {
            provinceName: item.result.provinceName,
            unitId: reward.unitId,
            unitName: reward.unitName,
            crowns: 0,
            autoSelected: reward.autoSelected,
            random: true
        });
    }
}

// Tras cada batalla resuelta: eliminaciones y fin anticipado
// (dominación o todos los jugadores eliminados).
function resolveCampaignProgress(io, room, now = Date.now()) {
    if (room.phase !== 'ACTIVE') return;

    const eliminated = CampaignOutcome.updateEliminations(room, now);

    for (const item of eliminated) {
        if (!item.playerId) continue;

        const player = room.players.find(other => other.id === item.playerId);
        const socket = player?.socketId ? getSocketById(io, player.socketId) : null;

        socket?.emit('guerra7CampaignEliminated', {
            nationId: item.nationId,
            nationName: item.nationName,
            order: item.order
        });
    }

    const early = CampaignOutcome.checkEarlyFinish(room);
    if (early) finishCampaign(io, room, early);
}

// Cierra la fase activa. Las batallas en curso se resuelven antes de
// publicar el resultado final (finalizeCampaign).
function finishCampaign(io, room, { reason, winnerNationId = null }) {
    if (!room || room.phase !== 'ACTIVE') return;

    room.phase = 'FINISHED';
    room.finishReason = reason;
    room.finishWinnerNationId = winnerNationId;
    room.campaignFinishedAt = Date.now();

    clearRoomTimer(room, 'campaign');
    room.timers.campaign = null;

    // guerra7CampaignFinished ya lleva el estado completo.
    broadcastRoom(io, room, 'guerra7CampaignFinished');
    Utils.notifyHubRoomsChanged();

    if (!room.activeBattles.some(battle => battle.status === 'ACTIVE')) {
        clearRoomTimer(room, 'battles');
        room.timers.battles = null;
        room.lastBattleTickAt = null;
        finalizeCampaign(io, room);
    }
}

// Congela el resultado y concede los puntos del arcade una sola vez.
function finalizeCampaign(io, room) {
    if (!room || room.phase !== 'FINISHED' || room.finalResult) return;
    if (room.activeBattles.some(battle => battle.status === 'ACTIVE')) return;

    const result = CampaignOutcome.buildFinalResult(room, {
        reason: room.finishReason || CampaignOutcome.REASONS.TIME,
        winnerNationId: room.finishWinnerNationId,
        finishedAt: room.campaignFinishedAt || Date.now()
    });

    result.aiDifficulty = getAiDifficulty(room.aiDifficulty).id;
    result.rewards = computeCampaignRewards(result, room.aiDifficulty);
    room.finalResult = result;

    awardCampaignRewards(io, room, result.rewards);
    notifyRoomChanged(io, room);
}

// Puestos: el ganador primero y después la clasificación. Sin ganador
// (todos eliminados), nadie cobra premio de puesto: todos reciben lo del
// resto. Quien se queda en 0 no aparece en la lista.
function computeCampaignRewards(result, aiDifficulty) {
    const level = getAiDifficulty(aiDifficulty);
    const { placements, others } = level.arcadePoints;
    const winnerPlayerId = result.winner?.playerId || null;

    const ordered = winnerPlayerId
        ? [
            ...result.standings.filter(row => row.playerId === winnerPlayerId),
            ...result.standings.filter(row => row.playerId !== winnerPlayerId)
        ]
        : [];
    const placeOf = new Map(ordered.map((row, index) => [row.playerId, index]));

    return result.standings
        .map(row => {
            const place = placeOf.has(row.playerId) ? placeOf.get(row.playerId) : -1;
            const placed = place >= 0 && place < placements.length;
            const points = placed ? placements[place] : others;
            const reason = placed
                ? (level.id === 'medium' && place < 2
                    ? 'Participación y ' + PLACE_NAMES[place]
                    : PLACE_NAMES[place].charAt(0).toUpperCase() + PLACE_NAMES[place].slice(1))
                : 'Participación';

            return {
                playerId: row.playerId,
                name: row.name,
                points,
                reason: `${reason} (${level.name})`
            };
        })
        .filter(item => item.points > 0);
}

// La clave del evento (juego + sala + campaña + jugador) impide cobrar dos
// veces la misma campaña aunque se llame de nuevo.
function awardCampaignRewards(io, room, rewards) {
    if (!room.campaignId || !rewards.length) return;

    activityRewards.awardActivity(io, {
        game: GAME_KEY,
        roomId: room.id,
        activityId: room.campaignId,
        rewards: rewards.map(item => ({
            player: item.name,
            points: item.points,
            reason: 'Guerra 7 · ' + item.reason
        }))
    });
}

// Revancha: la sala vuelve al lobby con los mismos jugadores, que
// conservan clan y nación elegidos y pueden cambiarlos.
function resetRoomForRematch(io, room) {
    for (const key of Object.keys(room.timers)) {
        if (key === 'empty' || key.startsWith('lobbyRelease:')) continue;
        clearRoomTimer(room, key);
        room.timers[key] = null;
    }

    room.players = room.players.filter(player => !player.abandoned);

    room.phase = 'LOBBY';
    room.teams = [];
    room.activeBattles = [];
    room.selectionOrder = [];
    room.lastBattleTickAt = null;
    room.lastBattleBroadcastAt = null;
    room.campaignStartedAt = null;
    room.campaignEndsAt = null;
    room.campaignFinishedAt = null;
    room.campaignId = null;
    room.finalResult = null;
    room.finishReason = null;
    room.finishWinnerNationId = null;
    room.eliminationSequence = 0;
    room.provinces = createInitialProvinces(roomMap(room));

    if (room.selectionMode === 'random') {
        room.players.forEach(player => { player.nationId = null; });
    }

    if (room.clanSelectionMode === 'random') {
        room.players.forEach(player => { player.clanId = null; });
    }

    for (const player of room.players) {
        if (!player.connected) scheduleLobbyRelease(io, room, player);
    }

    reassignHostIfNeeded(room);
}

function getPlayerForSocket(room, socket) {
    if (!room || !socket) return null;

    return room.players.find(player =>
        player.socketId === socket.id &&
        player.connected &&
        !player.abandoned
    ) || null;
}

function getAuthenticatedAccount(socket, username) {
    if (!username) return null;

    const account = db.prepare(`
        SELECT username, account_id
        FROM users
        WHERE LOWER(TRIM(username))=?
        LIMIT 1
    `).get(username);

    if (account && !account.account_id) {
        throw new Error('La cuenta no tiene una identidad interna válida.');
    }

    return account || null;
}

function handleJoin(socket, nameRaw, targetRoomId, data = {}) {
    if (
        !socket ||
        !socket.data ||
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data)
    ) {
        return socket?.emit('joinError', 'Solicitud de entrada no válida.');
    }

    const authenticatedUsername =
        typeof socket.data.authenticatedUsername === 'string'
            ? socket.data.authenticatedUsername.trim().toLowerCase()
            : '';

    const name = authenticatedUsername || cleanName(nameRaw);

    if (
        !name ||
        name.length > 32 ||
        !(name === 'administrador m' || /^[a-z0-9]+$/.test(name))
    ) {
        return socket.emit('joinError', 'Nombre no válido.');
    }

    let account = null;

    try {
        account = getAuthenticatedAccount(socket, authenticatedUsername);
    } catch (error) {
        return socket.emit('joinError', error.message);
    }

    if (!authenticatedUsername) {
        const registered = db.prepare(`
            SELECT 1
            FROM users
            WHERE LOWER(TRIM(username))=?
            LIMIT 1
        `).get(name);

        if (registered) {
            return socket.emit(
                'joinError',
                'Ese nombre pertenece a una cuenta registrada. Inicia sesión.'
            );
        }
    }

    if (
        targetRoomId !== null &&
        targetRoomId !== undefined &&
        targetRoomId !== '' &&
        targetRoomId !== 'NEW' &&
        (
            typeof targetRoomId !== 'string' ||
            !/^[A-Za-z0-9 _-]{1,40}$/.test(targetRoomId) ||
            ['__proto__', 'constructor', 'prototype'].includes(targetRoomId)
        )
    ) {
        return socket.emit('joinError', 'Identificador de sala no válido.');
    }

    let resolvedTargetRoomId = targetRoomId;
    let requestedCapitalId = null;
    let invalidCapitalRequest = false;

    const exactExistingRoom =
        typeof targetRoomId === 'string' &&
        Object.hasOwn(rooms, targetRoomId);

    if (
        typeof targetRoomId === 'string' &&
        targetRoomId !== '' &&
        targetRoomId !== 'NEW' &&
        !exactExistingRoom
    ) {
        const internalMatch = targetRoomId.match(
            /^G7-([A-Za-z0-9]+)-[A-F0-9]{4}$/i
        );

        const capitalInput = internalMatch
            ? internalMatch[1]
            : targetRoomId;

        const capitalId = normalizeCapitalRoomId(capitalInput);

        const requestedCapital = getCapitalRoomOptions().find(
            item => item.id === capitalId
        );

        if (requestedCapital) {
            requestedCapitalId = requestedCapital.id;

            const roomByCapital = Object.values(rooms).find(
                room =>
                    getCapitalIdFromRoomId(room.id) === requestedCapital.id
            );

            if (roomByCapital) {
                resolvedTargetRoomId = roomByCapital.id;
            }
        } else {
            invalidCapitalRequest = true;
        }
    }

    const existingRoom =
        typeof resolvedTargetRoomId === 'string' &&
        resolvedTargetRoomId !== '' &&
        resolvedTargetRoomId !== 'NEW' &&
        Object.hasOwn(rooms, resolvedTargetRoomId);

    const requiresCreation = !existingRoom;

    if (requiresCreation && !canSocketCreateRoom(socket)) {
        return socket.emit(
            'joinError',
            'No tienes permiso para crear otra sala. Únete a una sala existente o registra tu cuenta.'
        );
    }

    if (invalidCapitalRequest) {
        return socket.emit(
            'joinError',
            'No existe una capital con ese nombre. Las salas utilizan nombres de capitales.'
        );
    }

    if (requiresCreation && Object.keys(rooms).length >= 4) {
        return socket.emit('joinError', 'Máximo de cuatro salas de Guerra 7 alcanzado.');
    }

    let room = null;
    let newRoom = false;

    if (!existingRoom) {
        const requestedId = createRoomId(requestedCapitalId);

        room = createRoom(requestedId);
        newRoom = true;
    } else {
        room = rooms[resolvedTargetRoomId];
    }

    if (!['LOBBY', 'ALLOCATING', 'ACTIVE'].includes(room.phase)) {
        if (newRoom) destroyRoom(room.id);
        return socket.emit('joinError', 'Esta guerra ya ha finalizado.');
    }

    const duplicate = room.players.find(player =>
        !player.abandoned &&
        player.name.toLowerCase() === name.toLowerCase()
    );

    // Una cuenta verificada recupera su propia plaza aunque haya perdido
    // el token (otro dispositivo, almacenamiento borrado...). Los nombres
    // sin cuenta solo se recuperan con el token de reanudación.
    if (
        duplicate &&
        !newRoom &&
        account?.account_id &&
        duplicate.accountId === account.account_id
    ) {
        attachPlayerToSocket(socket, room, duplicate);
        return { success: true, roomId: room.id, roomName: room.roomName, created: false, recovered: true };
    }

    const maxHumanPlayers = roomMap(room).maxHumanPlayers;

    if (
        room.players.filter(player => !player.abandoned).length
        >= maxHumanPlayers
    ) {
        if (newRoom) destroyRoom(room.id);
        return socket.emit(
            'joinError',
            maxHumanPlayers === 4
                ? 'La sala ya tiene cuatro participantes.'
                : `La sala ya tiene ${maxHumanPlayers} participantes.`
        );
    }

    if (duplicate) {
        if (newRoom) destroyRoom(room.id);
        return socket.emit(
            'joinError',
            duplicate.connected
                ? 'Ese nombre ya está participando en esta sala.'
                : 'Ya existe una sesión con ese nombre. Recupera la sesión anterior.'
        );
    }

    const playerId = crypto.randomUUID();
    const player = {
        id: playerId,
        uuid: crypto.randomUUID(),
        socketId: socket.id,
        name,
        accountId: account?.account_id || null,
        connected: true,
        abandoned: false,
        isAdmin: room.players.length === 0 || isSocketAdmin(socket),
        nationId: null,
        clanId: null,
        resumeTokenHash: null
    };

    const resumeToken = issueResumeToken(player);

    room.players.push(player);

    if (
        !room.hostPlayerId ||
        !room.players.some(item =>
            item.id === room.hostPlayerId &&
            !item.abandoned
        )
    ) {
        room.hostPlayerId = player.id;
    }

    socket.join(ROOM_PREFIX + room.id);
    Utils.setSocketGameRoom(socket, GAME_KEY, room.id);

    socket.data.uuid = player.uuid;
    socket.data.guerra7PlayerId = player.id;

    socket.emit('joinedSuccess', {
        playerId: player.id,
        name: player.name,
        room: GAME_KEY,
        roomId: room.id,
        roomName: room.roomName,
        resumeToken
    });

    cancelEmptyRoomClose(room);
    notifyRoomChanged(socket.server, room);

    return { success: true, roomId: room.id, roomName: room.roomName, created: newRoom };
}

// Motivos de sessionExpired. El cliente solo descarta sus credenciales
// guardadas cuando el motivo indica que la plaza es irrecuperable.
const SESSION_EXPIRED_REASONS = Object.freeze({
    ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
    INVALID_SESSION: 'INVALID_SESSION',
    ACCOUNT_MISMATCH: 'ACCOUNT_MISMATCH'
});

function emitSessionExpired(socket, reason) {
    return socket?.emit('sessionExpired', {
        game: GAME_KEY,
        reason,
        recoverable: reason === SESSION_EXPIRED_REASONS.ACCOUNT_MISMATCH
    });
}

function getSocketById(io, socketId) {
    if (!socketId) return null;
    return io?.sockets?.sockets?.get(socketId) || null;
}

// Desvincula de la sala un socket que ha sido sustituido por otro
// (reconexión antes de que el servidor detecte la caída del anterior).
function releaseReplacedSocket(io, room, player, previousSocketId) {
    const previous = getSocketById(io, previousSocketId);
    if (!previous) return;

    previous.leave?.(ROOM_PREFIX + room.id);

    if (Utils.getSocketGameRoom(previous, GAME_KEY) === room.id) {
        Utils.setSocketGameRoom(previous, GAME_KEY, null);
    }

    if (previous.data?.guerra7PlayerId === player.id) {
        previous.data.guerra7PlayerId = null;
    }

    previous.emit?.('guerra7SessionReplaced', {
        roomId: room.id,
        message: 'Tu partida se ha abierto en otra conexión.'
    });
}

// Vincula una plaza existente al socket indicado. Si el socket ya era
// el titular, la operación es idempotente y no rota el token.
function attachPlayerToSocket(socket, room, player) {
    const io = socket.server;
    const sameSocket = player.connected && player.socketId === socket.id;

    if (!sameSocket && player.socketId && player.socketId !== socket.id) {
        releaseReplacedSocket(io, room, player, player.socketId);
    }

    player.socketId = socket.id;
    player.connected = true;
    cancelLobbyRelease(room, player);

    const resumeToken = sameSocket ? null : issueResumeToken(player);

    socket.join(ROOM_PREFIX + room.id);
    Utils.setSocketGameRoom(socket, GAME_KEY, room.id);

    socket.data.uuid = player.uuid;
    socket.data.guerra7PlayerId = player.id;

    const payload = {
        playerId: player.id,
        name: player.name,
        room: GAME_KEY,
        roomId: room.id,
        roomName: room.roomName,
        isRejoin: true
    };

    // Sin token nuevo, el cliente conserva el que ya tiene guardado.
    if (resumeToken) payload.resumeToken = resumeToken;

    socket.emit('joinedSuccess', payload);

    cancelEmptyRoomClose(room);
    notifyRoomChanged(io, room);
}

function handleRejoin(socket, savedId, savedRoomId, data = {}) {
    if (
        !socket ||
        !socket.data ||
        typeof savedId !== 'string' ||
        typeof savedRoomId !== 'string' ||
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data)
    ) {
        return emitSessionExpired(socket, SESSION_EXPIRED_REASONS.INVALID_SESSION);
    }

    if (!Object.hasOwn(rooms, savedRoomId)) {
        return emitSessionExpired(socket, SESSION_EXPIRED_REASONS.ROOM_NOT_FOUND);
    }

    const room = rooms[savedRoomId];

    // El token es la prueba de posesión de la plaza: se acepta aunque el
    // servidor todavía considere conectado el socket anterior.
    const player = room.players.find(item =>
        item.id === savedId &&
        !item.abandoned &&
        hasValidResumeToken(item, data.resumeToken)
    );

    if (!player) {
        return emitSessionExpired(socket, SESSION_EXPIRED_REASONS.INVALID_SESSION);
    }

    if (player.accountId) {
        const username =
            typeof socket.data.authenticatedUsername === 'string'
                ? socket.data.authenticatedUsername.trim().toLowerCase()
                : '';

        let account = null;

        try {
            account = getAuthenticatedAccount(socket, username);
        } catch (_) {
            return emitSessionExpired(socket, SESSION_EXPIRED_REASONS.ACCOUNT_MISMATCH);
        }

        if (!account || account.account_id !== player.accountId) {
            return emitSessionExpired(socket, SESSION_EXPIRED_REASONS.ACCOUNT_MISMATCH);
        }
    }

    attachPlayerToSocket(socket, room, player);
}

function shuffle(items) {
    const result = items.slice();

    for (let i = result.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [result[i], result[j]] = [result[j], result[i]];
    }

    return result;
}


// Reparto de clanes al azar: sin repetir mientras queden clanes libres
// (con más jugadores que clanes, se vuelve a empezar la lista).
function assignRandomClans(humans) {
    const all = Object.keys(CLANS);
    let pool = [];
    for (const player of shuffle(humans)) {
        if (!pool.length) pool = shuffle(all);
        player.clanId = RULES.clans.uniquePerRoom
            ? pool.shift()
            : all[crypto.randomInt(all.length)];
    }
}

function assignTeams(room) {
    const map = roomMap(room);
    const humans = room.players.filter(player => !player.abandoned);

    if (humans.length === 0) {
        throw new Error('No hay participantes humanos.');
    }

    if (room.clanSelectionMode === 'random') {
        assignRandomClans(humans);
    }

    if (humans.some(player => !player.clanId)) {
        throw new Error('Todos los jugadores deben elegir un clan.');
    }

    if (humans.some(player => !Object.hasOwn(CLANS, player.clanId))) {
        throw new Error('Uno de los clanes seleccionados no existe.');
    }

    if (room.selectionMode === 'manual') {
        if (humans.some(player => !player.nationId)) {
            throw new Error('Todos los jugadores deben elegir una nación.');
        }

        const chosen = humans.map(player => player.nationId);

        if (new Set(chosen).size !== chosen.length) {
            throw new Error('Dos jugadores no pueden elegir la misma nación.');
        }

        if (chosen.some(id => !map.playableNationIds.has(id))) {
            throw new Error('Hay una nación seleccionada no válida.');
        }
    } else {
        const available = shuffle(map.playableNations);

        for (const player of humans) {
            const nation = available.shift();

            if (!nation) {
                throw new Error('No quedan naciones jugables disponibles.');
            }

            player.nationId = nation.id;
        }
    }

    const playerByNation = new Map(
        humans.map(player => [player.nationId, player])
    );

    const usedClanIds = new Set(humans.map(player => player.clanId));

    return map.nations.map(nation => {
        const player = nation.playable
            ? playerByNation.get(nation.id) || null
            : null;

        const isNeutral = !nation.playable;
        const isBot = isNeutral || !player;

        const clanId = player?.clanId || pickAiClanId(usedClanIds);

        const unlockedUnitIds = getInitialUnitIdsForClan(clanId);

        return {
            nationId: nation.id,
            nationName: nation.name,
            zoneId: nation.zoneId,
            provinceIds: nation.provinceIds,
            provinceCount: nation.provinceCount,
            capitalProvinceId: nation.capitalProvinceId,
            playerId: player?.id || null,
            playerName: player
                ? player.name
                : isNeutral
                    ? `IA defensiva · ${nation.name}`
                    : `IA · ${nation.name}`,
            clanId,

            unlockedUnitIds: [...unlockedUnitIds],
            selectedUnitIds: [...unlockedUnitIds],
            crowns: 0,

            isBot,
            isNeutral,
            botRole: isNeutral ? 'defensive' : (isBot ? 'campaign' : null)
        };
    });
}


function startWar(io, room) {
    if (room.phase !== 'LOBBY') {
        throw new Error('La guerra ya ha comenzado.');
    }

    if (getConnectedPlayers(room).length === 0) {
        throw new Error('No hay jugadores conectados.');
    }

    // Validar antes de liberar plazas, para no perderlas si el inicio falla.
    if (
        room.clanSelectionMode !== 'random' &&
        getConnectedPlayers(room).some(player => !player.clanId)
    ) {
        throw new Error('Todos los jugadores deben elegir un clan.');
    }

    // Las plazas desconectadas no bloquean el inicio: se liberan
    // y su jugador puede volver a entrar y reclamar una nación libre.
    for (const player of room.players.filter(item => !item.abandoned && !item.connected)) {
        removeLobbyPlayer(room, player);
    }

    room.teams = assignTeams(room);
    room.campaignId = crypto.randomUUID();
    room.finalResult = null;
    room.finishReason = null;
    room.finishWinnerNationId = null;
    room.eliminationSequence = 0;
    room.selectionOrder = shuffle(
        getConnectedPlayers(room).map(player => player.id)
    );

    room.phase = 'ALLOCATING';

    broadcastRoom(io, room, 'guerra7CampaignAllocation');

    room.timers.allocation = setTimeout(() => {
        const current = rooms[room.id];
        if (!current || current.phase !== 'ALLOCATING') return;

        current.phase = 'ACTIVE';
        current.campaignStartedAt = Date.now();
        current.campaignDurationMs = getCampaignDurationMs(current);
        current.campaignEndsAt =
            current.campaignStartedAt + current.campaignDurationMs;

        current.lastBattleTickAt = current.campaignStartedAt;

        clearRoomTimer(current, 'battles');
        current.timers.battles = setInterval(
            () => tickCampaignBattles(io, current.id),
            CAMPAIGN_BATTLE_TICK_MS
        );
        current.timers.battles.unref?.();

        // guerra7CampaignStarted ya lleva el estado completo.
        broadcastRoom(io, current, 'guerra7CampaignStarted');
        broadcastBattleState(io, current, { includeProvinces: true });
        Utils.notifyHubRoomsChanged();

        current.timers.campaign = setTimeout(() => {
            const active = rooms[current.id];
            if (!active || active.phase !== 'ACTIVE') return;

            finishCampaign(io, active, {
                reason: CampaignOutcome.REASONS.TIME
            });
        }, current.campaignDurationMs);

        current.timers.campaign.unref?.();
    }, ALLOCATION_DURATION_MS);

    room.timers.allocation.unref?.();
    Utils.notifyHubRoomsChanged();
}

function handleCampaignAction(io, socket, action) {
    if (!action || typeof action !== 'object' || Array.isArray(action)) return;

    const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
    const room = rooms[roomId];
    const player = room && getPlayerForSocket(room, socket);

    if (!room || !player) {
        return socket.emit('guerra7CampaignError', 'No se ha encontrado tu sesión.');
    }

    try {
        if (action.type === 'selectNation') {
            if (room.phase !== 'LOBBY') {
                throw new Error('La selección ya está cerrada.');
            }

            if (room.selectionMode !== 'manual') {
                throw new Error('La asignación de naciones es aleatoria.');
            }

            if (!roomMap(room).playableNationIds.has(action.nationId)) {
                throw new Error('Nación no disponible para jugadores.');
            }

            const occupied = room.players.find(other =>
                other.id !== player.id &&
                !other.abandoned &&
                other.nationId === action.nationId
            );

            if (occupied) throw new Error('Esa nación ya está elegida.');

            player.nationId = action.nationId;
        } else if (action.type === 'selectClan') {
            if (room.phase !== 'LOBBY') {
                throw new Error('La selección ya está cerrada.');
            }

            if (room.clanSelectionMode === 'random') {
                throw new Error('Los clanes se repartirán al azar al empezar la guerra.');
            }

            const takenClanIds = new Set(
                room.players
                    .filter(other => other.id !== player.id && !other.abandoned && other.clanId)
                    .map(other => other.clanId)
            );

            const clanId = action.clanId;

            // Con más jugadores que clanes (España admite 10 y hay 8), cuando
            // ya están todos elegidos se permite repetir.
            const allClansTaken = Object.keys(CLANS).every(id => takenClanIds.has(id));

            if (
                typeof clanId !== 'string' ||
                !Object.hasOwn(CLANS, clanId)
            ) {
                throw new Error('El clan seleccionado no existe en el catálogo militar.');
            }

            if (RULES.clans.uniquePerRoom && takenClanIds.has(clanId) && !allClansTaken) {
                throw new Error('Ese clan ya lo ha elegido otro jugador.');
            }

            player.clanId = clanId;
        } else if (action.type === 'setDuration') {
            if (player.id !== room.hostPlayerId) {
                throw new Error('Solo el anfitrión puede cambiar la duración.');
            }

            if (room.phase !== 'LOBBY') {
                throw new Error('La configuración ya está cerrada.');
            }

            const minutes = Number(action.minutes);

            if (!CAMPAIGN_DURATION_OPTIONS.includes(minutes)) {
                throw new Error('Duración no válida: de 7 a 40 minutos, de 3 en 3.');
            }

            room.campaignDurationMinutes = minutes;
        } else if (action.type === 'setDifficulty') {
            if (player.id !== room.hostPlayerId) {
                throw new Error('Solo el anfitrión puede cambiar la dificultad.');
            }

            if (room.phase !== 'LOBBY') {
                throw new Error('La configuración ya está cerrada.');
            }

            if (typeof action.level !== 'string' || !AI_DIFFICULTY_IDS.includes(action.level)) {
                throw new Error('Dificultad no válida: fácil, normal, difícil o extremo.');
            }

            room.aiDifficulty = action.level;
        } else if (action.type === 'setSelectionMode') {
            if (player.id !== room.hostPlayerId) {
                throw new Error('Solo el anfitrión puede cambiar la configuración.');
            }

            if (room.phase !== 'LOBBY') {
                throw new Error('La configuración ya está cerrada.');
            }

            if (!['manual', 'random'].includes(action.mode)) {
                throw new Error('Modalidad de selección no válida.');
            }

            room.selectionMode = action.mode;

            if (action.mode === 'random') {
                room.players.forEach(item => {
                    item.nationId = null;
                });
            }
        } else if (action.type === 'setClanSelectionMode') {
            if (player.id !== room.hostPlayerId) {
                throw new Error('Solo el anfitrión puede cambiar la configuración.');
            }

            if (room.phase !== 'LOBBY') {
                throw new Error('La configuración ya está cerrada.');
            }

            if (!['manual', 'random'].includes(action.mode)) {
                throw new Error('Modalidad de selección de clanes no válida.');
            }

            room.clanSelectionMode = action.mode;

            if (action.mode === 'random') {
                room.players.forEach(item => {
                    item.clanId = null;
                });
            }
        } else if (action.type === 'setMap') {
            if (player.id !== room.hostPlayerId) {
                throw new Error('Solo el anfitrión puede cambiar el mapa.');
            }

            if (room.phase !== 'LOBBY') {
                throw new Error('La configuración ya está cerrada.');
            }

            if (!MapRegistry.isValidMapId(action.mapId)) {
                throw new Error('Mapa no disponible.');
            }

            const nextMap = MapRegistry.getMap(action.mapId);
            const participants = room.players.filter(item => !item.abandoned).length;

            if (participants > nextMap.maxHumanPlayers) {
                throw new Error(
                    `${nextMap.shortName} admite como máximo ${nextMap.maxHumanPlayers} participantes.`
                );
            }

            if (room.mapId !== nextMap.id) {
                room.mapId = nextMap.id;
                room.provinces = createInitialProvinces(nextMap);

                // Las naciones elegidas pertenecen al mapa anterior.
                room.players.forEach(item => {
                    item.nationId = null;
                });
            }
        } else if (action.type === 'startWar') {
            if (player.id !== room.hostPlayerId) {
                throw new Error('Solo el anfitrión puede iniciar la guerra.');
            }

            startWar(io, room);
        } else if (action.type === 'rematch') {
            if (player.id !== room.hostPlayerId) {
                throw new Error('Solo el anfitrión puede iniciar la revancha.');
            }

            if (room.phase !== 'FINISHED' || !room.finalResult) {
                throw new Error('La revancha estará disponible al publicarse el resultado.');
            }

            resetRoomForRematch(io, room);
            broadcastRoom(io, room, 'guerra7CampaignRematch');
            Utils.notifyHubRoomsChanged();
        } else if (action.type === 'claimNation') {
            if (!['ALLOCATING', 'ACTIVE'].includes(room.phase)) {
                throw new Error('Esta opción solo está disponible durante la guerra.');
            }

            if (player.nationId) {
                throw new Error('Ya tienes una nación asignada.');
            }

            const nation = roomMap(room).nations.find(
                item => item.id === action.nationId && item.playable
            );

            if (!nation) {
                throw new Error('La nación seleccionada no está disponible.');
            }

            const team = room.teams.find(
                item => item.nationId === nation.id
            );

            if (
                !team ||
                team.isNeutral ||
                !team.isBot ||
                team.playerId ||
                team.eliminatedAt
            ) {
                throw new Error('Esa nación ya no está disponible.');
            }

            const occupied = room.players.some(other =>
                other.id !== player.id &&
                !other.abandoned &&
                other.nationId === nation.id
            );

            if (occupied) {
                throw new Error('Esa nación ya tiene un participante.');
            }

            // El nuevo jugador hereda el ejército de la IA.
            // No se modifican las tropas ni el territorio inicial.
            player.nationId = team.nationId;
            player.clanId = team.clanId;

            team.playerId = player.id;
            team.playerName = player.name;
            team.isBot = false;
            team.botRole = null;

            notifyRoomChanged(io, room);
        } else if (action.type === 'setArmy') {
            const result = CampaignBattles.setArmySelection(
                room,
                player,
                action.selectedUnitIds
            );

            socket.emit('guerra7CampaignArmyUpdated', result);
            notifyRoomChanged(io, room);
        } else if (action.type === 'defendProvince') {
            const record = CampaignBattles.startDefense(
                room,
                player,
                action.provinceId
            );

            socket.emit('guerra7CampaignDefenseStarted', {
                battleId: record.id,
                provinceId: record.provinceId,
                provinceName: record.provinceName
            });

            broadcastBattleState(io, room);
            notifyRoomChanged(io, room);
        } else if (action.type === 'releaseBattle') {
            CampaignBattles.releaseBattle(room, player, action.battleId);
            broadcastBattleState(io, room);
            notifyRoomChanged(io, room);
        } else if (action.type === 'resumeAttack') {
            const record = CampaignBattles.resumeAttack(room, player, action.battleId);

            socket.emit('guerra7CampaignAttackResumed', {
                battleId: record.id,
                provinceId: record.provinceId,
                provinceName: record.provinceName
            });

            broadcastBattleState(io, room, { forceSnapshots: true });
            notifyRoomChanged(io, room);
        } else if (action.type === 'attackProvince') {
            const record = CampaignBattles.startAttack(
                room,
                player,
                action.provinceId
            );

            socket.emit('guerra7CampaignAttackCreated', {
                battleId: record.id,
                provinceId: record.provinceId,
                provinceName: record.provinceName
            });

            // F1: las naciones de CPU pueden responder con sus ataques.
            CampaignBattles.startBotOffensives(room);

            broadcastBattleState(io, room);
            notifyRoomChanged(io, room);
        } else {
            throw new Error('Acción de campaña desconocida.');
        }

        if (room.phase === 'LOBBY') {
            notifyRoomChanged(io, room);
        }
    } catch (error) {
        socket.emit(
            'guerra7CampaignError',
            error.message || 'No se pudo ejecutar la acción.'
        );
    }
}

function handleSocket(io, socket) {
    socket.on('guerra7_campaign_sync', ack => {
        const respond = payload => {
            if (typeof ack === 'function') {
                try {
                    ack(payload);
                } catch (error) {
                    console.error('[Guerra7 Sync] Error enviando confirmación:', error);
                }
            }
        };

        try {
            const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
            const room = typeof roomId === 'string' &&
                Object.hasOwn(rooms, roomId)
                    ? rooms[roomId]
                    : null;

            if (!room) {
                const message = 'El servidor no encuentra tu sala de Guerra 7. Sal de la sala y vuelve a entrar.';

                console.warn('[Guerra7 Sync] ROOM_NOT_FOUND', {
                    socketId: socket.id,
                    roomId: roomId || null,
                    registeredRoomId: socket.data?.gameRooms?.[GAME_KEY] || null
                });

                socket.emit('guerra7CampaignSyncError', {
                    code: 'ROOM_NOT_FOUND',
                    message
                });

                respond({ ok: false, code: 'ROOM_NOT_FOUND', message });
                return;
            }

            const player = getPlayerForSocket(room, socket);

            if (!player) {
                const message = 'Tu sesión no está vinculada correctamente a esta sala. Vuelve a entrar.';

                console.warn('[Guerra7 Sync] PLAYER_NOT_FOUND', {
                    socketId: socket.id,
                    roomId: room.id,
                    playerId: socket.data?.guerra7PlayerId || null
                });

                socket.emit('guerra7CampaignSyncError', {
                    code: 'PLAYER_NOT_FOUND',
                    message
                });

                respond({ ok: false, code: 'PLAYER_NOT_FOUND', message });
                return;
            }

            const publicState = toSocketPayload(getPublicState(room, player.id));

            socket.emit('guerra7CampaignState', publicState);

            // Solo a quien sincroniza, con provincias y snapshots completos.
            broadcastBattleState(io, room, {
                onlySocketId: socket.id,
                includeProvinces: true,
                forceSnapshots: true
            });

            socket.emit('guerra7CampaignSyncReady', {
                roomId: room.id,
                serverTime: Date.now()
            });

            console.info('[Guerra7 Sync] OK', {
                roomId: room.id,
                playerId: player.id,
                phase: room.phase,
                players: room.players.length
            });

            respond({
                ok: true,
                roomId: room.id,
                phase: room.phase,
                playerCount: room.players.length
            });
        } catch (error) {
            const message = error.message || 'Error interno sincronizando Guerra 7.';

            console.error('[Guerra7 Sync] SYNC_FAILED:', error);

            socket.emit('guerra7CampaignSyncError', {
                code: 'SYNC_FAILED',
                message
            });

            respond({ ok: false, code: 'SYNC_FAILED', message });
        }
    });

    socket.on('guerra7_campaign_purchase', (action, ack) => {
        const respond = payload => {
            if (typeof ack !== 'function') return;
            try {
                ack(payload);
            } catch (error) {
                console.error('[Guerra7 Purchase] Error enviando ACK:', error);
            }
        };

        const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
        const room = rooms[roomId];
        const player = room && getPlayerForSocket(room, socket);

        if (!room || !player) {
            respond({
                ok: false,
                error: 'No se ha encontrado tu sesión de campaña.'
            });
            return;
        }

        try {
            const purchase = CampaignBattles.purchaseUnitUnlock(
                room,
                player,
                action?.battleId,
                action?.unitId
            );

            socket.emit('guerra7CampaignUnitUnlocked', purchase);
            respond({ ok: true, purchase });

            broadcastRoom(io, room);
            broadcastBattleState(io, room);
        } catch (error) {
            const message =
                error.message || 'No se pudo completar la compra.';

            respond({ ok: false, error: message });
        }
    });

    socket.on('guerra7_campaign_action', action => {
        handleCampaignAction(io, socket, action);
    });

    socket.on('guerra7_campaign_battle_action', (action, ack) => {
        const respond = payload => {
            if (typeof ack !== 'function') return;
            try {
                ack(payload);
            } catch (error) {
                console.error('[Guerra7 Battle] Error enviando ACK:', error);
            }
        };

        const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
        const room = rooms[roomId];
        const player = room && getPlayerForSocket(room, socket);

        if (!room || !player) {
            const error = 'No se ha encontrado tu sesión de campaña.';
            socket.emit('guerra7CampaignBattleError', error);
            respond({ ok: false, error });
            return;
        }

        try {
            const result = CampaignBattles.handleBattleAction(
                room,
                player,
                action
            );

            const response = {
                ok: true,
                battleId: result.battleId,
                sideId: result.sideId,
                command: action.command,
                accepted: result.result?.accepted !== false,
                reason: result.result?.reason || null,
                result: result.result,
                snapshot: result.snapshot
            };

            // El actor recibe el snapshot en el ACK. El resto de
            // participantes lo recibe en el siguiente tick (handleBattleAction
            // marca la batalla para el próximo envío), sin un broadcast por orden.
            respond(response);
        } catch (error) {
            const message =
                error.message || 'No se pudo ejecutar la orden de combate.';

            socket.emit('guerra7CampaignBattleError', message);
            respond({ ok: false, error: message });
        }
    });

    socket.on('guerra7_campaign_detach', data => {
        const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
        const room = rooms[roomId];
        const player = room && getPlayerForSocket(room, socket);

        if (
            !room ||
            !player ||
            (data?.playerId && data.playerId !== player.id) ||
            (data?.roomId && data.roomId !== room.id)
        ) {
            return;
        }

        // «Salir de Sala» abandona de verdad: deja libre la plaza (en el
        // lobby desaparece; en plena guerra su nación pasa a la IA). Si
        // vuelve a entrar, ocupa un hueco libre como un jugador nuevo.
        socket.leave(ROOM_PREFIX + room.id);
        Utils.setSocketGameRoom(socket, GAME_KEY, null);

        if (socket.data) {
            socket.data.guerra7PlayerId = null;
        }

        handleLeave(player.id, room.id, io);

        socket.emit('guerra7CampaignDetached', {
            success: true,
            roomId: room.id
        });
    });

    socket.on('disconnect', () => {
        const roomId = Utils.getSocketGameRoom(socket, GAME_KEY);
        const room = rooms[roomId];
        if (!room) return;

        const player = room.players.find(
            item => item.socketId === socket.id && item.connected
        );

        if (!player) return;

        markPlayerDisconnected(io, room, player);
        notifyRoomChanged(io, room);
    });
}

function handleLeave(playerId, roomId, io) {
    const room = rooms[roomId];
    if (!room) return;

    const index = room.players.findIndex(player => player.id === playerId);
    if (index === -1) return;

    const player = room.players[index];

    cancelLobbyRelease(room, player);

    if (room.phase === 'LOBBY') {
        room.players.splice(index, 1);
    } else {
        player.connected = false;
        player.abandoned = true;
        player.socketId = null;

        const team = room.teams.find(
            item => item.playerId === player.id
        );

        if (team && !team.isNeutral) {
            team.playerId = null;
            team.playerName = `IA · ${team.nationName}`;
            team.isBot = true;
            team.botRole = 'campaign';
        }

        // Sus batallas siguen con la IA en lugar de quedarse sin mando.
        if (room.phase === 'ACTIVE' && CampaignBattles.releasePlayerBattles(room, player.id).length) {
            broadcastBattleState(io, room, { forceSnapshots: true });
        }
    }

    if (room.hostPlayerId === playerId) {
        room.hostPlayerId =
            getConnectedPlayers(room)[0]?.id ||
            room.players.find(item => !item.abandoned)?.id ||
            null;
    }

    if (room.players.length === 0) {
        destroyRoom(roomId);
        return;
    }

    if (getConnectedPlayers(room).length === 0) {
        scheduleEmptyRoomClose(room);
    }

    notifyRoomChanged(io, room);
}

function forceCloseRoom(io, roomId, reason = 'Cerrada por administración.') {
    const room = rooms[roomId];
    if (!room) return false;

    io.to(ROOM_PREFIX + roomId).emit('roomClosedByAdmin', {
        game: GAME_KEY,
        roomId,
        message: reason
    });

    for (const player of room.players) {
        const socket = player.socketId
            ? io.sockets.sockets.get(player.socketId)
            : null;

        if (socket) {
            socket.leave(ROOM_PREFIX + roomId);
            Utils.setSocketGameRoom(socket, GAME_KEY, null);
        }
    }

    destroyRoom(roomId);
    return true;
}

function getRooms() {
    return Object.values(rooms).map(room => {
        const connected = getConnectedPlayers(room);

        return {
            id: room.id,
            game: GAME_KEY,
            players: connected.length,
            playerNames: connected.map(player => player.name),
            state: room.phase,
            createdAt: room.createdAt
        };
    });
}

module.exports = {
    init() {},
    handleSocket,
    handleJoin,
    handleRejoin,
    handleLeave,
    forceCloseRoom,
    getRooms,
    getBannerProvinceId
};
