'use strict';

const crypto = require('node:crypto');

const SCENARIO = require('../../guerra7_scenario.json');
const VOLCANIC_MAP = require('../../volcanic_provinces.json');

const {
    CLANS,
    UNITS,
    RULES,
    getInitialUnitIdsForClan,
    getDefaultSelectedUnitId,
    validateArmySelection
} = require('./combatConfig');

const Simulator = require('./combatSimulator');
const { compactSnapshot } = require('./battleWire');
const BattleAi = require('./battleAi');

const BATTLE_TEAM_ATTACKER = 'attacker';
const BATTLE_TEAM_DEFENDER = 'defender';

const PUBLIC_FINISHED_BATTLE_MS = 10 * 60 * 1000;
const LANE_SPACING_M = 1;

function buildProvinceNeighborIndex(map) {
    const provinces = map?.provinces;

    if (!Array.isArray(provinces) || provinces.length !== 16) {
        throw new Error(
            'Guerra 7: el mapa volcánico debe contener exactamente 16 provincias.'
        );
    }

    if (map.provinceCount !== provinces.length) {
        throw new Error(
            'Guerra 7: provinceCount no coincide con las provincias del mapa.'
        );
    }

    const provinceIds = new Set();
    const neighborsByProvince = new Map();

    for (const province of provinces) {
        if (
            !province ||
            typeof province.id !== 'string' ||
            !province.id.trim() ||
            provinceIds.has(province.id)
        ) {
            throw new Error(
                'Guerra 7: identificador de provincia inexistente o duplicado.'
            );
        }

        if (!Array.isArray(province.neighbors)) {
            throw new Error(
                `Guerra 7: faltan los vecinos de ${province.id}.`
            );
        }

        provinceIds.add(province.id);
        neighborsByProvince.set(province.id, [...province.neighbors]);
    }

    const connections = new Set();

    for (const [provinceId, neighbors] of neighborsByProvince) {
        const uniqueNeighbors = new Set(neighbors);

        if (uniqueNeighbors.size !== neighbors.length) {
            throw new Error(
                `Guerra 7: hay vecinos duplicados en ${provinceId}.`
            );
        }

        for (const neighborId of neighbors) {
            if (
                typeof neighborId !== 'string' ||
                !provinceIds.has(neighborId) ||
                neighborId === provinceId
            ) {
                throw new Error(
                    `Guerra 7: conexión no válida entre ${provinceId} y ${neighborId}.`
                );
            }

            const reverseNeighbors = neighborsByProvince.get(neighborId);

            if (!reverseNeighbors.includes(provinceId)) {
                throw new Error(
                    `Guerra 7: conexión no recíproca entre ${provinceId} y ${neighborId}.`
                );
            }

            connections.add(
                [provinceId, neighborId].sort().join(' <-> ')
            );
        }
    }

    if (connections.size !== 22) {
        throw new Error(
            `Guerra 7: se esperaban 22 conexiones territoriales y se encontraron ${connections.size}.`
        );
    }

    return neighborsByProvince;
}

const PROVINCE_NEIGHBORS = buildProvinceNeighborIndex(VOLCANIC_MAP);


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
    return SCENARIO.countryStates.find(
        country => country.countryId === team?.zoneId
    ) || null;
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
        record.attackerPlayerId === playerId ||
        record.defenderPlayerId === playerId
    );
}

function isAdjacentOwnedProvince(room, attackerTeam, targetProvinceId) {
    const adjacentProvinceIds =
        PROVINCE_NEIGHBORS.get(targetProvinceId) || [];

    return adjacentProvinceIds.some(adjacentProvinceId => {
        const adjacentProvince = getProvince(room, adjacentProvinceId);

        return adjacentProvince?.ownerCountryId === attackerTeam.zoneId;
    });
}

function randomClanId() {
    const ids = Object.keys(CLANS);

    return ids[crypto.randomInt(ids.length)];
}


function buildBattleSide(team, sideId, humanControlled) {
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
        isCpu: !humanControlled
    };
}


function getBattleSummary(record, viewerPlayerId = null, room = null) {
    let viewerSide = null;

    if (viewerPlayerId && record.attackerPlayerId === viewerPlayerId) {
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
        createdAt: record.createdAt,
        finishedAt: record.finishedAt,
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

    const engineBattle = Simulator.createBattle({
        battleId,
        laneSpacingM: LANE_SPACING_M,
        randomSeed: crypto.randomInt(1, 0x7fffffff),
        autoRotateLaunch: false,
        teams: [
            buildBattleSide(
                attackerTeam,
                BATTLE_TEAM_ATTACKER,
                Boolean(attackerPlayerId)
            ),
            buildBattleSide(
                defenderTeam,
                BATTLE_TEAM_DEFENDER,
                false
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
        defenderPlayerId: null,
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

    if (activeAttacks.length >= maximumAttacks) {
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
// (RULES.bots.attackProbabilityPerHumanBattleStart) de atacar, con como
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

    const probability = RULES.bots.attackProbabilityPerHumanBattleStart;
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
        unitUnlockCost: 0
    };

    return record.result;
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

        record.cpuAi[team.id] ||= BattleAi.createBattleAi({
            difficulty: RULES.bots.battleAiDifficulty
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
        changed: updates.length > 0 || finished.length > 0,
        updates,
        finished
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

    if (record.attackerPlayerId === player.id) {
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
    startAttack,
    startBotOffensives,
    getAttackBlockReason,
    startDefense,
    setArmySelection,
    purchaseUnitUnlock,
    applyBattleResult,
    advanceRoom,
    handleBattleAction,
    getPublicBattles,
    getPublicBattle,
    getBattleSummary,
    buildViewerBattleStates
};
