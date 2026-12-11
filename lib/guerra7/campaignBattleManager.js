'use strict';

const crypto = require('node:crypto');

// Vecinos y países se leen del mapa de cada sala (room.mapId; sin él, el
// volcánico). mapRegistry valida al cargar que cada conexión sea válida y
// recíproca y que el volcánico conserve sus 16 provincias y 22 conexiones.
const MapRegistry = require('./mapRegistry');

const {
    CLANS,
    UNITS,
    RULES,
    getInitialUnitIdsForClan,
    getDefaultSelectedUnitId,
    validateArmySelection,
    getAiDifficulty
} = require('./combatConfig');

const Simulator = require('./combatSimulator');
const { compactSnapshot } = require('./battleWire');
const BattleAi = require('./battleAi');

const BATTLE_TEAM_ATTACKER = 'attacker';
const BATTLE_TEAM_DEFENDER = 'defender';

const PUBLIC_FINISHED_BATTLE_MS = 10 * 60 * 1000;
const LANE_SPACING_M = 1;

function ensureRoom(room) {
    if (!room || typeof room !== 'object') {
        throw new TypeError('Sala de campaña no válida.');
    }

    if (!Array.isArray(room.teams) || !Array.isArray(room.provinces)) {
        throw new TypeError('La sala no contiene equipos y provincias.');
    }

    if (!Array.isArray(room.activeBattles)) {
        room.activeBattles = [];
    }
}

function getTeamByNation(room, nationId) {
    return room.teams.find(team => team.nationId === nationId) || null;
}

function getTeamByZone(room, zoneId) {
    return room.teams.find(team => team.zoneId === zoneId) || null;
}

function getNationDefinition(team) {
    return MapRegistry.getCountryStateByZone(team?.zoneId);
}

function getProvince(room, provinceId) {
    return room.provinces.find(province => province.id === provinceId) || null;
}

function isBattleActive(record) {
    return record.status === 'ACTIVE' &&
        record.engineBattle.status === 'active';
}

function getActiveBattles(room) {
    return room.activeBattles.filter(isBattleActive);
}

function isPlayerOnline(room, playerId) {
    if (!playerId) return false;

    return room.players.some(player =>
        player.id === playerId &&
        player.connected &&
        !player.abandoned
    );
}

function isPlayerBusy(room, playerId) {
    if (!playerId) return false;

    return getActiveBattles(room).some(record =>
        (record.attackerPlayerId === playerId && !record.attackerAutomatic) ||
        record.defenderPlayerId === playerId
    );
}

// Provincia propia desde la que sale un ataque (para las flechas del mapa):
// la vecina del objetivo controlada por el atacante con más vecinas propias.
function pickSourceProvinceId(room, attackerTeam, targetProvinceId) {
    const neighbors = MapRegistry.getRoomMap(room).neighbors;
    const candidates = (neighbors.get(targetProvinceId) || [])
        .map(id => getProvince(room, id))
        .filter(province => province?.ownerCountryId === attackerTeam.zoneId);

    if (!candidates.length) return null;

    const ownNeighborCount = province => (neighbors.get(province.id) || [])
        .filter(id => getProvince(room, id)?.ownerCountryId === attackerTeam.zoneId)
        .length;

    return candidates
        .sort((a, b) => ownNeighborCount(b) - ownNeighborCount(a) || a.id.localeCompare(b.id))[0]
        .id;
}

// Progreso de la batalla que ve el mapa: solo cambia cada
// RULES.campaign.mapProgressIntervalMs (15 s) para no sobrecargar.
function refreshMapProgress(record, now, force = false) {
    const interval = RULES.campaign.mapProgressIntervalMs;

    if (
        !force &&
        Number.isFinite(record.mapProgressAt) &&
        now - record.mapProgressAt < interval
    ) {
        return false;
    }

    const attacker = Simulator.getTeamProgress(record.engineBattle, BATTLE_TEAM_ATTACKER);
    record.mapProgress = Math.round(Math.max(0, Math.min(100, Number(attacker) || 0)));
    record.mapProgressAt = now;
    return true;
}

function isAdjacentOwnedProvince(room, attackerTeam, targetProvinceId) {
    const adjacentProvinceIds =
        MapRegistry.getRoomMap(room).neighbors.get(targetProvinceId) || [];

    return adjacentProvinceIds.some(adjacentProvinceId => {
        const adjacentProvince = getProvince(room, adjacentProvinceId);

        return adjacentProvince?.ownerCountryId === attackerTeam.zoneId;
    });
}

function randomClanId() {
    const ids = Object.keys(CLANS);

    return ids[crypto.randomInt(ids.length)];
}


// Dificultad de la IA de la sala (room.aiDifficulty; sin ella, «Normal»).
function getRoomAiDifficulty(room) {
    return getAiDifficulty(room?.aiDifficulty);
}

// País que gobierna la IA: sin jugador (bots, neutrales y abandonados).
function isAiCountry(team) {
    return Boolean(team) && !team.playerId;
}

function buildBattleSide(team, sideId, humanControlled, { cpuLaunchCooldownMultiplier = 1, timeVictory = null } = {}) {
    const clanId = team.clanId || randomClanId();

    if (!Object.hasOwn(CLANS, clanId)) {
        throw new Error(`El clan de ${team.nationName} no es válido.`);
    }

    const defaultUnlocked = getInitialUnitIdsForClan(clanId);

    const unlockedUnitIds = Array.isArray(team.unlockedUnitIds) &&
        team.unlockedUnitIds.length
        ? [...team.unlockedUnitIds]
        : defaultUnlocked;

    const selectedUnitIds = Array.isArray(team.selectedUnitIds) &&
        team.selectedUnitIds.length
        ? [...team.selectedUnitIds]
        : [...unlockedUnitIds];

    const validation = validateArmySelection(
        selectedUnitIds,
        unlockedUnitIds
    );

    if (!validation.valid) {
        throw new Error(
            `Ejército no válido para ${team.nationName}: ${validation.reason}`
        );
    }

    const selectedUnitId =
        selectedUnitIds.includes(team.selectedUnitId)
            ? team.selectedUnitId
            : getDefaultSelectedUnitId(selectedUnitIds);

    return {
        id: sideId,
        name: team.nationName,
        clanId,
        unlockedUnitIds,
        selectedUnitIds,
        selectedUnitId,
        autoLaunch: true,
        isCpu: !humanControlled,
        cpuLaunchCooldownMultiplier,
        timeVictory
    };
}


function getBattleSummary(record, viewerPlayerId = null, room = null) {
    let viewerSide = null;

    if (
        viewerPlayerId &&
        record.attackerPlayerId === viewerPlayerId &&
        (!record.attackerAutomatic || record.status === 'FINISHED')
    ) {
        viewerSide = BATTLE_TEAM_ATTACKER;
    } else if (viewerPlayerId && record.defenderPlayerId === viewerPlayerId) {
        viewerSide = BATTLE_TEAM_DEFENDER;
    } else if (
        viewerPlayerId &&
        record.status === 'FINISHED' &&
        Array.isArray(room?.teams) &&
        room.teams.some(
            team =>
                team.playerId === viewerPlayerId &&
                !team.isNeutral &&
                team.zoneId === record.defenderZoneId
        )
    ) {
        viewerSide = BATTLE_TEAM_DEFENDER;
    }

    return {
        battleId: record.id,
        status: record.status,
        provinceId: record.provinceId,
        provinceName: record.provinceName,
        attackerNationId: record.attackerNationId,
        attackerName: record.attackerName,
        defenderNationId: record.defenderNationId,
        defenderName: record.defenderName,
        attackerPlayerId: record.attackerPlayerId,
        defenderPlayerId: record.defenderPlayerId,
        viewerSide,
        attackerAutomatic: record.attackerAutomatic === true,
        attackerZoneId: record.attackerZoneId,
        defenderZoneId: record.defenderZoneId,
        sourceProvinceId: record.sourceProvinceId || null,
        mapProgress: Number.isFinite(record.mapProgress) ? record.mapProgress : 50,
        mapProgressAt: record.mapProgressAt || record.createdAt,
        createdAt: record.createdAt,
        finishedAt: record.finishedAt,
        aiDifficulty: record.aiDifficulty || RULES.aiDifficulty.defaultLevel,
        attackerTimeVictoryPercent: record.attackerTimeVictoryPercent ?? null,
        result: record.result
    };
}

function getPublicBattle(record, viewerPlayerId = null, room = null) {
    return {
        ...getBattleSummary(record, viewerPlayerId, room),
        snapshot: Simulator.getBattleSnapshot(record.engineBattle)
    };
}

function getPublicBattles(room, viewerPlayerId = null, now = Date.now()) {
    ensureRoom(room);

    return room.activeBattles
        .filter(record =>
            record.status === 'ACTIVE' ||
            (
                record.status === 'FINISHED' &&
                now - record.finishedAt <= PUBLIC_FINISHED_BATTLE_MS
            )
        )
        .map(record => getPublicBattle(record, viewerPlayerId, room));
}


function isBattleVisible(record, now) {
    return record.status === 'ACTIVE' ||
        (
            record.status === 'FINISHED' &&
            now - record.finishedAt <= PUBLIC_FINISHED_BATTLE_MS
        );
}

// Estados de batalla para varios destinatarios en un único paso.
//
// - Todos reciben el resumen de cada batalla visible (mapa y accesos).
// - Solo los participantes (viewerSide) reciben el snapshot, compacto y
//   calculado una única vez por batalla aunque haya varios destinatarios.
// - El snapshot final de una batalla terminada se envía una vez por
//   socket; forceSnapshots lo reenvía (sincronización explícita).
//
// viewers: [{ playerId, socketId }]. Devuelve Map socketId -> battles[].
function buildViewerBattleStates(room, viewers, options = {}) {
    ensureRoom(room);

    const now = Number.isFinite(options.now) ? options.now : Date.now();
    const forceSnapshots = options.forceSnapshots === true;
    const records = room.activeBattles.filter(record => isBattleVisible(record, now));
    const wireSnapshots = new Map();

    const wireSnapshotFor = record => {
        if (!wireSnapshots.has(record.id)) {
            wireSnapshots.set(
                record.id,
                compactSnapshot(Simulator.getBattleSnapshot(record.engineBattle))
            );
        }
        return wireSnapshots.get(record.id);
    };

    const result = new Map();

    for (const viewer of viewers) {
        const battles = records.map(record => {
            const summary = getBattleSummary(record, viewer.playerId, room);

            if (!summary.viewerSide) return summary;

            if (record.status === 'ACTIVE') {
                return { ...summary, snapshot: wireSnapshotFor(record) };
            }

            record.finalSnapshotSentTo ||= new Set();

            if (forceSnapshots || !record.finalSnapshotSentTo.has(viewer.socketId)) {
                record.finalSnapshotSentTo.add(viewer.socketId);
                return { ...summary, snapshot: wireSnapshotFor(record) };
            }

            return summary;
        });

        result.set(viewer.socketId, battles);
    }

    return result;
}

function setArmySelection(room, player, selectedUnitIds) {
    ensureRoom(room);

    if (
        !player ||
        typeof player.id !== 'string' ||
        !player.connected ||
        player.abandoned
    ) {
        throw new Error('No tienes una sesión activa en esta campaña.');
    }

    if (!['LOBBY', 'ALLOCATING', 'ACTIVE'].includes(room.phase)) {
        throw new Error('La composición del ejército ya no se puede modificar.');
    }

    const team = room.teams.find(item => item.playerId === player.id);

    if (!team || team.isNeutral) {
        throw new Error('No tienes un ejército asignado.');
    }

    const unlockedUnitIds =
        Array.isArray(team.unlockedUnitIds) && team.unlockedUnitIds.length
            ? team.unlockedUnitIds
            : getInitialUnitIdsForClan(team.clanId);

    const validation = validateArmySelection(
        selectedUnitIds,
        unlockedUnitIds
    );

    if (!validation.valid) {
        const messages = {
            invalid_arrays: 'La composición recibida no es válida.',
            empty_army: 'El ejército debe contener al menos un tipo de unidad.',
            too_many_unit_types: 'Has superado el máximo de seis tipos de unidad.',
            duplicate_unit: 'No puedes repetir un tipo de unidad.',
            unknown_unit: 'La composición contiene una unidad desconocida.',
            unit_not_unlocked: 'Has seleccionado una unidad que todavía no está desbloqueada.'
        };

        throw new Error(messages[validation.reason] || 'Ejército no válido.');
    }

    // Solo se modifica la composición de futuras batallas.
    // Las batallas que ya están en curso conservan sus propios ejércitos.
    team.selectedUnitIds = [...selectedUnitIds];
    team.selectedUnitId = getDefaultSelectedUnitId(selectedUnitIds);

    return {
        nationId: team.nationId,
        selectedUnitIds: [...team.selectedUnitIds],
        unlockedUnitIds: [...unlockedUnitIds]
    };
}

// Motivo por el que una nación no puede atacar una provincia, o null.
// Reglas comunes a jugadores y CPU: frontera, batallas en curso y
// protecciones de capital inicial y de reconquista.
function getAttackBlockReason(room, attackerTeam, targetProvince, now = Date.now()) {
    return getTargetBlockReason(room, attackerTeam, targetProvince) ||
        getProtectionBlockReason(room, attackerTeam, targetProvince, now);
}

function getTargetBlockReason(room, attackerTeam, targetProvince) {
    if (targetProvince.ownerCountryId === attackerTeam.zoneId) {
        return 'Esa provincia ya pertenece a tu nación.';
    }

    if (!getTeamByZone(room, targetProvince.ownerCountryId)) {
        return 'No se encuentra el país que controla esa provincia.';
    }

    if (!room.provinces.some(
        province => province.ownerCountryId === attackerTeam.zoneId
    )) {
        return 'Tu nación no controla ninguna provincia desde la que atacar.';
    }

    if (!isAdjacentOwnedProvince(room, attackerTeam, targetProvince.id)) {
        return 'Solo puedes atacar provincias conectadas con tu territorio.';
    }

    if (getActiveBattles(room).some(record => record.provinceId === targetProvince.id)) {
        return 'Ya hay una batalla en curso por esa provincia.';
    }

    return null;
}

function getProtectionBlockReason(room, attackerTeam, targetProvince, now) {
    const initialCapitalProtection = RULES.territory.initialCapitalProtectionMs;

    const isInitialCapital =
        targetProvince.capital === true &&
        targetProvince.ownerCountryId === targetProvince.initialControllerCountryId;

    if (
        isInitialCapital &&
        RULES.territory.initialCapitalProtectionOnly &&
        Number.isFinite(room.campaignStartedAt) &&
        now < room.campaignStartedAt + initialCapitalProtection
    ) {
        const remaining = Math.ceil(
            (room.campaignStartedAt + initialCapitalProtection - now) / 1000
        );

        return `Esta capital está protegida durante los primeros tres minutos. Tiempo restante: ${remaining} s.`;
    }

    if (
        targetProvince.protectedAgainstCountryId === attackerTeam.zoneId &&
        Number.isFinite(targetProvince.protectionUntil) &&
        now < targetProvince.protectionUntil
    ) {
        const remaining = Math.ceil(
            (targetProvince.protectionUntil - now) / 1000
        );

        return `No puedes reconquistar inmediatamente esta provincia. Protección restante: ${remaining} s.`;
    }

    return null;
}

function createAttackRecord(room, attackerTeam, targetProvince, { attackerPlayerId, now }) {
    const defenderTeam = getTeamByZone(room, targetProvince.ownerCountryId);

    // La defensa permanece automatizada hasta que el propietario
    // de la provincia pulse expresamente el escudo.

    const battleId = `G7B-${crypto.randomBytes(8).toString('hex')}`;

    // Dificultad: recarga de los países de la IA y, en difícil y extremo,
    // victoria por tiempo de la IA atacante con más del 60 %.
    const difficulty = getRoomAiDifficulty(room);
    const aiAttacker = !attackerPlayerId && isAiCountry(attackerTeam);
    const aiSide = team => isAiCountry(team)
        ? difficulty.launchCooldownMultiplier
        : 1;
    const attackerTimeVictory = aiAttacker && difficulty.attackTimeVictoryPercent
        ? {
            percent: difficulty.attackTimeVictoryPercent,
            inclusive: difficulty.attackTimeVictoryInclusive
        }
        : null;

    const engineBattle = Simulator.createBattle({
        battleId,
        laneSpacingM: LANE_SPACING_M,
        randomSeed: crypto.randomInt(1, 0x7fffffff),
        autoRotateLaunch: false,
        applyClanDoctrines: true,
        teams: [
            buildBattleSide(
                attackerTeam,
                BATTLE_TEAM_ATTACKER,
                Boolean(attackerPlayerId),
                {
                    cpuLaunchCooldownMultiplier: aiAttacker ? difficulty.launchCooldownMultiplier : 1,
                    timeVictory: attackerTimeVictory
                }
            ),
            buildBattleSide(
                defenderTeam,
                BATTLE_TEAM_DEFENDER,
                false,
                { cpuLaunchCooldownMultiplier: aiSide(defenderTeam) }
            )
        ]
    });

    const record = {
        id: battleId,
        status: 'ACTIVE',
        provinceId: targetProvince.id,
        provinceName: targetProvince.name,
        attackerNationId: attackerTeam.nationId,
        attackerName: attackerTeam.nationName,
        defenderNationId: defenderTeam.nationId,
        defenderName: defenderTeam.nationName,
        attackerZoneId: attackerTeam.zoneId,
        defenderZoneId: defenderTeam.zoneId,
        attackerPlayerId: attackerPlayerId || null,
        attackerAutomatic: false,
        defenderPlayerId: null,
        aiDifficulty: difficulty.id,
        aiBattleDifficulty: difficulty.battleAi,
        attackerTimeVictoryPercent: attackerTimeVictory ? attackerTimeVictory.percent : null,
        sourceProvinceId: pickSourceProvinceId(room, attackerTeam, targetProvince.id),
        mapProgress: 50,
        mapProgressAt: now,
        createdAt: now,
        finishedAt: null,
        maxProgressByTeam: {
            attacker: 50,
            defender: 50
        },
        lastSnapshotAt: now,
        result: null,
        engineBattle
    };

    room.activeBattles.push(record);

    return record;
}

function startAttack(room, player, provinceId, now = Date.now()) {
    ensureRoom(room);

    if (room.phase !== 'ACTIVE') {
        throw new Error('Solo se puede atacar durante una campaña activa.');
    }

    if (
        !player ||
        typeof player.id !== 'string' ||
        !player.connected ||
        player.abandoned
    ) {
        throw new Error('No tienes una sesión activa en esta campaña.');
    }

    if (
        typeof provinceId !== 'string' ||
        provinceId.length > 100
    ) {
        throw new Error('Identificador de provincia no válido.');
    }

    const attackerTeam = room.teams.find(
        team => team.playerId === player.id
    );

    if (!attackerTeam) {
        throw new Error('No tienes un país asignado en esta campaña.');
    }

    if (attackerTeam.isNeutral || getNationDefinition(attackerTeam)?.type !== 'player') {
        throw new Error('Las naciones neutrales no pueden iniciar ataques.');
    }

    const targetProvince = getProvince(room, provinceId);

    if (!targetProvince) {
        throw new Error('La provincia seleccionada no existe.');
    }

    const maximumAttacks = RULES.territory.maximumConcurrentAttacksPerPlayer;

    const activeAttacks = getActiveBattles(room).filter(
        record => record.attackerPlayerId === player.id
    );

    const targetBlock = getTargetBlockReason(room, attackerTeam, targetProvince);
    if (targetBlock) throw new Error(targetBlock);

    const nationAttacks = getActiveBattles(room).filter(
        record => record.attackerNationId === attackerTeam.nationId
    );

    if (nationAttacks.length >= RULES.territory.maximumConcurrentAttacksPerNation) {
        throw new Error('Tu país ya tiene un ataque en curso. Espera a que termine para lanzar otro.');
    }

    if (activeAttacks.filter(record => !record.attackerAutomatic).length >= maximumAttacks) {
        throw new Error('Ya tienes el máximo de ataques simultáneos permitido.');
    }

    if (isPlayerBusy(room, player.id)) {
        throw new Error('Ya estás participando en otra batalla.');
    }

    const protectionBlock = getProtectionBlockReason(room, attackerTeam, targetProvince, now);
    if (protectionBlock) throw new Error(protectionBlock);

    return createAttackRecord(room, attackerTeam, targetProvince, {
        attackerPlayerId: player.id,
        now
    });
}

// IA ofensiva (Fase 3 · F1). Cada vez que un jugador inicia una batalla,
// cada nación de CPU jugable con frontera tiene una probabilidad
// (la del nivel de dificultad; en Normal,
// RULES.bots.attackProbabilityPerHumanBattleStart) de atacar, con como
// máximo un ataque simultáneo por nación. Los neutrales no atacan.
//
// Elección del objetivo entre las provincias atacables:
//   +3 si pertenece al líder de la clasificación de jugadores,
//   +2 si pertenece a otro jugador,
//   -2 si es una capital;
// a igualdad, al azar.
function startBotOffensives(room, { now = Date.now(), random = defaultRandom } = {}) {
    ensureRoom(room);

    if (room.phase !== 'ACTIVE') return [];

    // Agresividad según la dificultad (Normal = RULES.bots).
    const probability = getRoomAiDifficulty(room).attackProbability;
    const leaderZoneId = getLeaderZoneId(room);
    const created = [];

    for (const team of room.teams) {
        if (!team.isBot || team.playerId || team.eliminatedAt) continue;
        if (team.isNeutral && !RULES.bots.neutralBotsCanAttack) continue;
        if (getNationDefinition(team)?.type !== 'player') continue;

        const alreadyAttacking = getActiveBattles(room).some(record =>
            record.attackerNationId === team.nationId
        );
        if (alreadyAttacking) continue;

        if (random() >= probability) continue;

        const candidates = room.provinces
            .filter(province =>
                province.ownerCountryId !== team.zoneId &&
                !getAttackBlockReason(room, team, province, now)
            )
            .map(province => {
                const owner = getTeamByZone(room, province.ownerCountryId);
                let score = 0;

                if (province.ownerCountryId === leaderZoneId) score += 3;
                else if (owner?.playerId) score += 2;
                if (province.capital === true) score -= 2;

                return { province, score, tieBreak: random() };
            })
            .sort((a, b) => b.score - a.score || a.tieBreak - b.tieBreak);

        if (!candidates.length) continue;

        created.push(createAttackRecord(room, team, candidates[0].province, {
            attackerPlayerId: null,
            now
        }));
    }

    return created;
}

function defaultRandom() {
    return crypto.randomInt(0, 1_000_000) / 1_000_000;
}

// Nación del jugador que encabeza la clasificación (provincias, capitales,
// coronas), o null si no hay jugadores.
function getLeaderZoneId(room) {
    const humans = room.teams.filter(team => team.playerId && !team.isNeutral && !team.eliminatedAt);
    if (!humans.length) return null;

    const stats = team => {
        const owned = room.provinces.filter(province => province.ownerCountryId === team.zoneId);
        return [owned.length, owned.filter(province => province.capital === true).length, Number(team.crowns) || 0];
    };

    return humans
        .map(team => ({ team, stats: stats(team) }))
        .sort((a, b) =>
            b.stats[0] - a.stats[0] ||
            b.stats[1] - a.stats[1] ||
            b.stats[2] - a.stats[2]
        )[0].team.zoneId;
}


function startDefense(room, player, provinceId) {
    ensureRoom(room);

    if (room.phase !== 'ACTIVE') {
        throw new Error('Solo se puede iniciar una defensa durante una guerra activa.');
    }

    if (
        !player ||
        typeof player.id !== 'string' ||
        !player.connected ||
        player.abandoned
    ) {
        throw new Error('No tienes una sesión activa en esta campaña.');
    }

    if (
        typeof provinceId !== 'string' ||
        provinceId.length > 100
    ) {
        throw new Error('Identificador de provincia no válido.');
    }

    const team = room.teams.find(item => item.playerId === player.id);

    if (!team || team.isNeutral) {
        throw new Error('No tienes una nación jugable asignada.');
    }

    const province = getProvince(room, provinceId);

    if (!province || province.ownerCountryId !== team.zoneId) {
        throw new Error('No controlas la provincia que necesita defensa.');
    }

    const record = getActiveBattles(room).find(item =>
        item.provinceId === provinceId &&
        item.defenderNationId === team.nationId
    );

    if (!record) {
        throw new Error('No hay una batalla activa que defender en esta provincia.');
    }

    if (record.defenderPlayerId) {
        throw new Error('Esta defensa ya está bajo control humano.');
    }

    if (isPlayerBusy(room, player.id)) {
        throw new Error(
            'Ya estás participando en otra batalla. No puedes atacar y defender simultáneamente.'
        );
    }

    const defenderSide = record.engineBattle.teams.find(
        item => item.id === BATTLE_TEAM_DEFENDER
    );

    if (!defenderSide || !defenderSide.isCpu) {
        throw new Error('El ejército defensor no está disponible para asumir su control.');
    }

    // Transferencia atómica del control del ejército de IA al participante.
    defenderSide.isCpu = false;
    record.defenderPlayerId = player.id;
    record.lastSnapshotAt = 0;

    return record;
}

function assertCampaignPlayer(room, player) {
    ensureRoom(room);

    if (room.phase !== 'ACTIVE') {
        throw new Error('Solo durante una guerra activa.');
    }

    if (
        !player ||
        typeof player.id !== 'string' ||
        !player.connected ||
        player.abandoned
    ) {
        throw new Error('No tienes una sesión activa en esta campaña.');
    }
}

function findActiveRecord(room, battleId) {
    if (typeof battleId !== 'string' || battleId.length > 100) {
        throw new Error('Identificador de batalla no válido.');
    }

    const record = getActiveBattles(room).find(item => item.id === battleId);
    if (!record) throw new Error('La batalla ya no está disponible.');
    return record;
}

function setSideCpu(record, sideId, isCpu) {
    const side = record.engineBattle.teams.find(item => item.id === sideId);
    if (!side) throw new Error('El ejército no está disponible.');

    side.isCpu = isCpu;
    side.autoLaunch = true;

    // La IA se crea de nuevo al recuperar el control automático.
    if (record.cpuAi) delete record.cpuAi[sideId];
}

// El jugador deja la batalla: su ejército sigue luchando con la IA.
// En un ataque, el país conserva el ataque (no puede lanzar otro) y el
// jugador puede retomarlo; una defensa vuelve a ser automática.
function releaseBattle(room, player, battleId) {
    assertCampaignPlayer(room, player);
    const record = findActiveRecord(room, battleId);

    if (record.attackerPlayerId === player.id && !record.attackerAutomatic) {
        record.attackerAutomatic = true;
        setSideCpu(record, BATTLE_TEAM_ATTACKER, true);
        record.lastSnapshotAt = 0;
        return { record, side: BATTLE_TEAM_ATTACKER };
    }

    if (record.defenderPlayerId === player.id) {
        record.defenderPlayerId = null;
        setSideCpu(record, BATTLE_TEAM_DEFENDER, true);
        record.lastSnapshotAt = 0;
        return { record, side: BATTLE_TEAM_DEFENDER };
    }

    throw new Error('No controlas esta batalla.');
}

// El jugador se ha ido (abandono o desconexión prolongada): las batallas
// que dirigía pasan a la IA, igual que al salir de ellas. Sus ataques
// quedan en automático (puede retomarlos al volver) y sus defensas vuelven
// a ser automáticas. No exige sesión activa, a diferencia de releaseBattle.
function releasePlayerBattles(room, playerId) {
    ensureRoom(room);
    if (!playerId) return [];

    const released = [];

    for (const record of getActiveBattles(room)) {
        if (record.attackerPlayerId === playerId && !record.attackerAutomatic) {
            record.attackerAutomatic = true;
            setSideCpu(record, BATTLE_TEAM_ATTACKER, true);
        } else if (record.defenderPlayerId === playerId) {
            record.defenderPlayerId = null;
            setSideCpu(record, BATTLE_TEAM_DEFENDER, true);
        } else {
            continue;
        }

        record.lastSnapshotAt = 0;
        released.push(record);
    }

    return released;
}

// El jugador recupera el mando de un ataque de su país que estaba en automático.
function resumeAttack(room, player, battleId) {
    assertCampaignPlayer(room, player);
    const record = findActiveRecord(room, battleId);

    const team = room.teams.find(item => item.playerId === player.id);

    if (!team || team.nationId !== record.attackerNationId) {
        throw new Error('Ese ataque no es de tu país.');
    }

    if (!record.attackerAutomatic) {
        throw new Error('Ese ataque ya está bajo control humano.');
    }

    if (isPlayerBusy(room, player.id)) {
        throw new Error('Ya estás dirigiendo otra batalla. Sal de ella antes de retomar este ataque.');
    }

    record.attackerAutomatic = false;
    record.attackerPlayerId = player.id;
    setSideCpu(record, BATTLE_TEAM_ATTACKER, false);
    record.lastSnapshotAt = 0;

    return record;
}

function applyBattleResult(room, record, result, now) {
    if (record.status === 'FINISHED' && record.result) {
        return record.result;
    }

    const province = getProvince(room, record.provinceId);

    if (!province) {
        throw new Error('La provincia de la batalla ha desaparecido.');
    }

    const engineSnapshot = Simulator.getBattleSnapshot(record.engineBattle);
    const attacker = engineSnapshot.teams.find(team => team.id === BATTLE_TEAM_ATTACKER);
    const defender = engineSnapshot.teams.find(team => team.id === BATTLE_TEAM_DEFENDER);

    const progress = engineSnapshot.progressByTeam || {};
    const previousMaximums = record.maxProgressByTeam || {};

    const maxProgressByTeam = {
        attacker: Math.max(
            Number(previousMaximums.attacker) || 0,
            Number(progress.attacker) || 0
        ),
        defender: Math.max(
            Number(previousMaximums.defender) || 0,
            Number(progress.defender) || 0
        )
    };

    let outcome = 'draw';

    if (result?.winnerTeamId === BATTLE_TEAM_ATTACKER) {
        const previousOwnerCountryId = province.ownerCountryId;

        province.ownerCountryId = record.attackerZoneId;
        province.previousOwnerCountryId = previousOwnerCountryId;
        province.lastConqueredAt = now;
        province.conquestCount = (province.conquestCount || 0) + 1;

        province.protectedAgainstCountryId = previousOwnerCountryId;
        province.protectionUntil =
            now + RULES.territory.conquestProtectionMs;

        outcome = 'attacker_victory';
    } else if (result?.winnerTeamId === BATTLE_TEAM_DEFENDER) {
        outcome = 'defender_victory';
    }

    const crownsAwarded = {
        attacker: 0,
        defender: 0
    };

    const territoryReward = province.capital
        ? RULES.rewards.controlledCapital
        : RULES.rewards.controlledNormalProvince;

    if (outcome === 'attacker_victory') {
        const team = room.teams.find(
            item => item.zoneId === record.attackerZoneId
        );

        if (team) {
            const amount = territoryReward + RULES.rewards.conquest;
            team.crowns = (Number(team.crowns) || 0) + amount;
            crownsAwarded.attacker = amount;
        }
    } else if (outcome === 'defender_victory') {
        const team = room.teams.find(
            item => item.zoneId === record.defenderZoneId
        );

        if (team) {
            const amount = territoryReward + RULES.rewards.defensiveVictory;
            team.crowns = (Number(team.crowns) || 0) + amount;
            crownsAwarded.defender = amount;
        }
    }

    const statistics = {
        attacker: {
            unitsLaunched: Number(attacker?.stats?.unitsLaunched) || 0,
            frontImpacts: Number(attacker?.stats?.frontImpacts) || 0,
            maxVictoryPercent: maxProgressByTeam.attacker
        },
        defender: {
            unitsLaunched: Number(defender?.stats?.unitsLaunched) || 0,
            frontImpacts: Number(defender?.stats?.frontImpacts) || 0,
            maxVictoryPercent: maxProgressByTeam.defender
        }
    };


    const winnerZoneId = outcome === 'attacker_victory'
        ? record.attackerZoneId
        : outcome === 'defender_victory'
            ? record.defenderZoneId
            : null;

    const defeatedZoneId = outcome === 'attacker_victory'
        ? record.defenderZoneId
        : outcome === 'defender_victory'
            ? record.attackerZoneId
            : null;

    const winnerTeam = winnerZoneId
        ? room.teams.find(team => team.zoneId === winnerZoneId)
        : null;

    const defeatedTeam = defeatedZoneId
        ? room.teams.find(team => team.zoneId === defeatedZoneId)
        : null;

    const defeatedClan = defeatedTeam
        ? CLANS[defeatedTeam.clanId]
        : null;

    const winnerUnlockedUnitIds = Array.isArray(winnerTeam?.unlockedUnitIds)
        ? winnerTeam.unlockedUnitIds
        : winnerTeam?.clanId && CLANS[winnerTeam.clanId]
            ? getInitialUnitIdsForClan(winnerTeam.clanId)
            : [];

    const unlockableUnitIds = (
        winnerTeam && defeatedClan
            ? defeatedClan.exclusiveUnitIds
            : []
    ).filter(unitId => {
        const unit = UNITS[unitId];

        return Boolean(
            unit &&
            unit.clanId === defeatedTeam.clanId &&
            !winnerUnlockedUnitIds.includes(unitId)
        );
    });

    const unitUnlock = outcome === 'draw'
        ? null
        : {
            clanId: defeatedTeam?.clanId || null,
            clanName: defeatedClan?.name || null,
            unitIds: unlockableUnitIds,
            claimedUnitId: null,
            claimedByPlayerId: null,
            claimedAt: null
        };

    // Tropa de capital: quien conquista una capital recibe al azar una de
    // las tropas de capital que aún no tenga (o coronas si ya las tiene).
    const capitalReward = outcome === 'attacker_victory' && province.capital
        ? grantCapitalReward(winnerTeam)
        : null;

    // Tropa aleatoria: tras ganar un ataque o una defensa, a veces (al azar)
    // se gana el espadachín o el caballo mareado si aún no se tienen.
    const randomReward = ['attacker_victory', 'defender_victory'].includes(outcome)
        ? grantRandomReward(winnerTeam)
        : null;

    // Estadísticas de campaña por nación (pantalla final).
    if (winnerTeam) {
        winnerTeam.campaignStats ||= { conquests: 0, defenses: 0 };
        if (outcome === 'attacker_victory') winnerTeam.campaignStats.conquests += 1;
        if (outcome === 'defender_victory') winnerTeam.campaignStats.defenses += 1;
    }

    record.status = 'FINISHED';
    record.finishedAt = now;
    record.maxProgressByTeam = maxProgressByTeam;

    record.result = {
        outcome,
        winnerTeamId: result?.winnerTeamId || null,
        reason: result?.reason || 'unknown',
        provinceOwnerCountryId: province.ownerCountryId,
        provinceId: province.id,
        provinceName: province.name,
        finishedAt: now,
        statistics,
        crownsAwarded,
        unitUnlock,
        unitUnlockCost: 0,
        capitalReward,
        randomReward
    };

    return record.result;
}

// Recompensa por conquistar una capital (RULES.capitalRewards). Devuelve
// lo concedido o null si la regla está desactivada.
function grantCapitalReward(team, randomInt = crypto.randomInt) {
    const rules = RULES.capitalRewards;

    if (!team || team.isNeutral || !rules?.enabled) return null;

    team.unlockedUnitIds = Array.isArray(team.unlockedUnitIds) && team.unlockedUnitIds.length
        ? team.unlockedUnitIds
        : team.clanId && CLANS[team.clanId]
            ? getInitialUnitIdsForClan(team.clanId)
            : [];

    const pending = rules.unitIds.filter(unitId =>
        UNITS[unitId] && !team.unlockedUnitIds.includes(unitId)
    );

    if (!pending.length) {
        const crowns = RULES.rewards.duplicateCapturedUnit;
        team.crowns = (Number(team.crowns) || 0) + crowns;
        return { unitId: null, unitName: null, crowns, autoSelected: false };
    }

    const unitId = pending[randomInt(pending.length)];
    team.unlockedUnitIds.push(unitId);

    // Si el ejército tiene un hueco, la tropa entra directamente.
    let autoSelected = false;
    const selected = Array.isArray(team.selectedUnitIds) && team.selectedUnitIds.length
        ? team.selectedUnitIds
        : null;

    if (
        rules.autoSelectWhenSlotFree &&
        selected &&
        selected.length < RULES.army.maximumSelectedUnitTypes &&
        !selected.includes(unitId)
    ) {
        selected.push(unitId);
        autoSelected = true;
    }

    team.capitalRewardUnitIds = [...(team.capitalRewardUnitIds || []), unitId];

    return { unitId, unitName: UNITS[unitId].name, crowns: 0, autoSelected };
}



// Tropa aleatoria (espadachín, caballo mareado): puede salir o no.
function grantRandomReward(team, random = Math.random, randomInt = crypto.randomInt) {
    const rules = RULES.randomRewards;
    if (!team || team.isNeutral || !rules?.enabled) return null;
    if (!(random() < rules.chance)) return null;

    team.unlockedUnitIds = Array.isArray(team.unlockedUnitIds) && team.unlockedUnitIds.length
        ? team.unlockedUnitIds
        : team.clanId && CLANS[team.clanId]
            ? getInitialUnitIdsForClan(team.clanId)
            : [];

    const pending = rules.unitIds.filter(unitId => UNITS[unitId] && !team.unlockedUnitIds.includes(unitId));
    if (!pending.length) return null;

    const unitId = pending[randomInt(pending.length)];

    // Sin ejército elegido se usa el de todas las desbloqueadas: se fija
    // antes de añadir la nueva para no pasar del máximo de tipos.
    if (!Array.isArray(team.selectedUnitIds) || !team.selectedUnitIds.length) {
        team.selectedUnitIds = team.unlockedUnitIds.slice(0, RULES.army.maximumSelectedUnitTypes);
    }
    team.unlockedUnitIds.push(unitId);

    let autoSelected = false;
    const selected = team.selectedUnitIds;
    if (selected && selected.length < RULES.army.maximumSelectedUnitTypes && !selected.includes(unitId)) {
        selected.push(unitId);
        autoSelected = true;
    }

    return { unitId, unitName: UNITS[unitId].name, zoneId: team.zoneId || null, crowns: 0, autoSelected };
}

function purchaseUnitUnlock(room, player, battleId, unitId) {
    ensureRoom(room);

    if (
        !player ||
        typeof player.id !== 'string' ||
        !player.connected ||
        player.abandoned
    ) {
        throw new Error('No tienes una sesión activa en esta campaña.');
    }

    if (!['ACTIVE', 'FINISHED'].includes(room.phase)) {
        throw new Error('La campaña ya no permite reclamar recompensas.');
    }

    if (
        typeof battleId !== 'string' ||
        battleId.length > 100 ||
        typeof unitId !== 'string' ||
        unitId.length > 64
    ) {
        throw new Error('La solicitud de desbloqueo no es válida.');
    }

    const record = room.activeBattles.find(item => item.id === battleId);

    if (!record || record.status !== 'FINISHED' || !record.result) {
        throw new Error('El resultado de esa batalla ya no está disponible.');
    }

    const team = room.teams.find(item => item.playerId === player.id);

    if (!team || team.isNeutral) {
        throw new Error('No tienes un ejército jugable asociado.');
    }

    const winningSide = record.result.winnerTeamId;

    const winningZoneId = winningSide === BATTLE_TEAM_ATTACKER
        ? record.attackerZoneId
        : winningSide === BATTLE_TEAM_DEFENDER
            ? record.defenderZoneId
            : null;

    const defeatedZoneId = winningSide === BATTLE_TEAM_ATTACKER
        ? record.defenderZoneId
        : winningSide === BATTLE_TEAM_DEFENDER
            ? record.attackerZoneId
            : null;

    if (!winningZoneId || team.zoneId !== winningZoneId) {
        throw new Error('Solo el país vencedor puede reclamar esta recompensa.');
    }

    if (
        winningSide === BATTLE_TEAM_ATTACKER &&
        record.attackerPlayerId !== player.id
    ) {
        throw new Error('No has participado como atacante en esta batalla.');
    }

    const defeatedTeam = room.teams.find(
        item => item.zoneId === defeatedZoneId
    );

    const reward = record.result.unitUnlock;

    if (
        !reward ||
        !defeatedTeam ||
        !CLANS[defeatedTeam.clanId] ||
        reward.clanId !== defeatedTeam.clanId
    ) {
        throw new Error('No hay una recompensa válida de ese clan.');
    }

    if (reward.claimedUnitId) {
        throw new Error('La recompensa de esta batalla ya ha sido reclamada.');
    }

    const unit = UNITS[unitId];

    if (
        !unit ||
        unit.clanId !== defeatedTeam.clanId ||
        !Array.isArray(reward.unitIds) ||
        !reward.unitIds.includes(unitId)
    ) {
        throw new Error('Debes elegir una tropa disponible del clan derrotado.');
    }

    team.unlockedUnitIds = Array.isArray(team.unlockedUnitIds)
        ? team.unlockedUnitIds
        : getInitialUnitIdsForClan(team.clanId);

    if (team.unlockedUnitIds.includes(unitId)) {
        throw new Error('Esa tropa ya está desbloqueada.');
    }

    // Recompensa gratuita. Las coronas no se modifican.
    team.unlockedUnitIds.push(unitId);

    reward.claimedUnitId = unitId;
    reward.claimedByPlayerId = player.id;
    reward.claimedAt = Date.now();

    return {
        nationId: team.nationId,
        unitId,
        unitName: unit.name,
        cost: 0,
        crowns: Number(team.crowns) || 0,
        unitUnlock: { ...reward, unitIds: [...reward.unitIds] },
        team: {
            nationId: team.nationId,
            crowns: Number(team.crowns) || 0,
            unlockedUnitIds: [...team.unlockedUnitIds],
            selectedUnitIds: [...(team.selectedUnitIds || [])]
        }
    };
}

// Los ejércitos de CPU deciden carril y tropa con la IA de batalla. Un
// lado deja de ser de CPU cuando un jugador asume su control
// (startDefense pone isCpu = false) y la IA deja de actuar en él.
function runCpuBattleAi(record) {
    const battle = record.engineBattle;
    if (!battle || battle.status !== 'active') return;

    record.cpuAi ||= {};

    for (const team of battle.teams) {
        if (team.isCpu !== true) continue;

        // La inteligencia del nivel elegido gobierna todo ejército en
        // automático: los de la IA y la defensa automática de los jugadores.
        record.cpuAi[team.id] ||= BattleAi.createBattleAi({
            difficulty: record.aiBattleDifficulty || RULES.bots.battleAiDifficulty,
            seed: `${record.id}:${team.id}`
        });

        record.cpuAi[team.id].decide(battle, team.id);
    }
}

const SNAPSHOT_INTERVAL_MS = 100;

function advanceRoom(room, deltaMs, now = Date.now()) {
    ensureRoom(room);

    if (
        typeof deltaMs !== 'number' ||
        !Number.isFinite(deltaMs) ||
        deltaMs < 0
    ) {
        throw new TypeError('El intervalo de simulación no es válido.');
    }

    const updates = [];
    const finished = [];
    let mapProgressChanged = false;

    for (const record of getActiveBattles(room)) {
        runCpuBattleAi(record);

        const simulation = Simulator.advanceBattle(
            record.engineBattle,
            deltaMs
        );

        const currentProgress = {
            attacker: Simulator.getTeamProgress(
                record.engineBattle,
                BATTLE_TEAM_ATTACKER
            ),
            defender: Simulator.getTeamProgress(
                record.engineBattle,
                BATTLE_TEAM_DEFENDER
            )
        };

        record.maxProgressByTeam ||= {
            attacker: 50,
            defender: 50
        };

        for (const side of ['attacker', 'defender']) {
            record.maxProgressByTeam[side] = Math.max(
                Number(record.maxProgressByTeam[side]) || 0,
                Number(currentProgress[side]) || 0
            );
        }

        if (simulation.finished) {
            const result = applyBattleResult(
                room,
                record,
                simulation.result,
                now
            );

            finished.push({
                battleId: record.id,
                result,
                provinceId: record.provinceId
            });

            continue;
        }

        if (refreshMapProgress(record, now)) {
            mapProgressChanged = true;
        }

        // Una instantánea cada 100 ms (igual que el envío de games/guerra7.js):
        // con 250 ms el cliente veía las tropas avanzar a tirones.
        if (now - record.lastSnapshotAt >= SNAPSHOT_INTERVAL_MS) {
            record.lastSnapshotAt = now;
            updates.push(record.id);
        }
    }

    room.activeBattles = room.activeBattles.filter(record =>
        record.status === 'ACTIVE' ||
        now - record.finishedAt <= PUBLIC_FINISHED_BATTLE_MS
    );

    return {
        changed: updates.length > 0 || finished.length > 0 || mapProgressChanged,
        updates,
        finished,
        mapProgressChanged
    };
}

function handleBattleAction(room, player, action) {
    ensureRoom(room);

    if (
        !player ||
        typeof player.id !== 'string' ||
        !player.connected ||
        player.abandoned
    ) {
        throw new Error('No tienes una sesión activa en esta campaña.');
    }

    if (!action || typeof action !== 'object' || Array.isArray(action)) {
        throw new Error('Orden de combate no válida.');
    }

    if (
        typeof action.battleId !== 'string' ||
        action.battleId.length > 100
    ) {
        throw new Error('Identificador de batalla no válido.');
    }

    const record = room.activeBattles.find(
        item => item.id === action.battleId
    );

    if (!record || !isBattleActive(record)) {
        throw new Error('La batalla ya no está disponible.');
    }

    let sideId = null;

    if (record.attackerPlayerId === player.id && !record.attackerAutomatic) {
        sideId = BATTLE_TEAM_ATTACKER;
    } else if (record.defenderPlayerId === player.id) {
        sideId = BATTLE_TEAM_DEFENDER;
    }

    if (!sideId) {
        throw new Error('No tienes permiso para controlar ninguno de estos ejércitos.');
    }

    const battle = record.engineBattle;
    let result;

    switch (action.command) {
        case 'launch':
            result = Simulator.launchUnit(
                battle,
                sideId,
                action.laneIndex === undefined
                    ? {}
                    : { laneIndex: action.laneIndex }
            );
            break;

        case 'select':
            if (typeof action.unitTypeId !== 'string') {
                throw new Error('Identificador de unidad no válido.');
            }

            result = Simulator.selectUnit(
                battle,
                sideId,
                action.unitTypeId
            );
            break;

        case 'lane':
            result = Simulator.setSelectedLane(
                battle,
                sideId,
                action.laneIndex
            );
            break;

        case 'auto':
            result = Simulator.setAutoLaunch(
                battle,
                sideId,
                action.enabled
            );
            break;

        case 'spartacus':
            result = Simulator.activateSpartacus(
                battle,
                sideId
            );
            break;

        default:
            throw new Error('Orden de combate desconocida.');
    }

    record.lastSnapshotAt = 0;

    return {
        battleId: record.id,
        sideId,
        result,
        snapshot: compactSnapshot(Simulator.getBattleSnapshot(battle))
    };
}

module.exports = {
    releaseBattle,
    releasePlayerBattles,
    isPlayerBusy,
    resumeAttack,
    startAttack,
    startBotOffensives,
    getAttackBlockReason,
    startDefense,
    setArmySelection,
    purchaseUnitUnlock,
    applyBattleResult,
    grantCapitalReward,
    grantRandomReward,
    getRoomAiDifficulty,
    advanceRoom,
    handleBattleAction,
    getPublicBattles,
    getPublicBattle,
    getBattleSummary,
    buildViewerBattleStates
};
