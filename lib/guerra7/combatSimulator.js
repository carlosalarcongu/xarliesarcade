'use strict';

const {
    CLANS,
    RULES,
    getInitialUnitIdsForClan,
    getUnitDefinition,
    getCpuLaunchCooldownMs,
    getDefaultSelectedUnitId,
    applyDoctrineToStat,
    validateArmySelection
} = require('./combatConfig');

const {
    LANE_COUNT,
    LANE_LENGTH_M,
    createCombatUnit,
    isUnitAvailable,
    advanceUnit,
    updateTargetLock,
    getEligibleTargets
} = require('./combatEngine');

const {
    advanceCombatTimers,
    resolveMeleeAttacks,
    createProjectile,
    advanceProjectiles,
    applyDamage
} = require('./combatAttacks');

const {
    advanceEffects,
    processSpikeTrail,
    applySpikeObstacleCrossings,
    pruneExpiredObstacles,
    updateCurandero
} = require('./combatAbilities');

const EPSILON = 1e-7;
const INTERNAL_TICK_MS = 50;
const EVENT_HISTORY_LIMIT = 1000;

function assertFinite(value, name) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new TypeError(`${name} debe ser un número finito.`);
    }
}

function assertBattle(battle) {
    if (
        !battle ||
        typeof battle !== 'object' ||
        !Array.isArray(battle.teams) ||
        !Array.isArray(battle.units)
    ) {
        throw new TypeError('Estado de batalla no válido.');
    }
}

function assertActive(battle) {
    assertBattle(battle);

    if (battle.status !== 'active') {
        throw new Error('La batalla ya ha terminado.');
    }
}

function hashSeed(seed) {
    if (typeof seed === 'number' && Number.isFinite(seed)) {
        return seed >>> 0;
    }

    const text = String(seed);
    let hash = 2166136261;

    for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }

    return hash >>> 0;
}

function createRandom(seed) {
    let state = hashSeed(seed) || 0x6d2b79f5;

    return function random() {
        state = (state + 0x6d2b79f5) | 0;

        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);

        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
}

function cloneSerializable(value) {
    return JSON.parse(JSON.stringify(value));
}

function findTeam(battle, teamId) {
    const team = battle.teams.find(item => item.id === teamId);

    if (!team) {
        throw new Error(`Equipo desconocido: ${teamId}`);
    }

    return team;
}

function emit(battle, event) {
    const completeEvent = {
        atMs: battle.elapsedMs,
        ...event
    };

    battle.eventHistory.push(completeEvent);

    if (battle.eventHistory.length > EVENT_HISTORY_LIMIT) {
        battle.eventHistory.splice(
            0,
            battle.eventHistory.length - EVENT_HISTORY_LIMIT
        );
    }

    if (Array.isArray(battle._currentEvents)) {
        battle._currentEvents.push(completeEvent);
    }

    return completeEvent;
}

function getTeamProgress(battle, teamId) {
    const team = findTeam(battle, teamId);

    return team.direction === 1
        ? battle.progressPercent
        : 100 - battle.progressPercent;
}

function getLaunchCooldownMs(team, unitTypeId) {
    // La dificultad de la campaña acelera o frena la recarga de la IA.
    const base = team.isCpu
        ? Math.round(getCpuLaunchCooldownMs(unitTypeId) * (team.cpuLaunchCooldownMultiplier || 1))
        : getUnitDefinition(unitTypeId).launchCooldownMs;

    if (!team.applyDoctrine) return base;

    return Math.round(
        applyDoctrineToStat(team.clanId, unitTypeId, 'launchCooldownMs', base)
    );
}

function roundToStep(value) {
    return Math.round(value / RULES.battlefield.movementStepM) *
        RULES.battlefield.movementStepM;
}

// Doctrina del clan sobre una unidad recién creada (solo en campaña).
function applyTeamDoctrine(team, unit) {
    if (!team.applyDoctrine) return;

    const stat = (name, value) =>
        applyDoctrineToStat(team.clanId, unit.unitTypeId, name, value);

    const health = Math.round(stat('health', unit.maxHealth));
    unit.maxHealth = health;
    unit.currentHealth = health;
    unit.damage = Math.round(stat('damage', unit.damage) * 100) / 100;
    unit.speedMps = Math.round(stat('speedMps', unit.speedMps) * 1000) / 1000;

    if (unit.attack) {
        unit.attack.rangeM = Math.round(stat('rangeM', unit.attack.rangeM) * 100) / 100;
        if (Number.isFinite(unit.attack.cooldownMs)) {
            unit.attack.cooldownMs = Math.max(
                50,
                Math.round(stat('attackCooldownMs', unit.attack.cooldownMs))
            );
        }
    }
}

function resetLaunchCooldowns(team) {
    for (const unitTypeId of team.selectedUnitIds) {
        team.launchCooldowns[unitTypeId] =
            getLaunchCooldownMs(team, unitTypeId);
    }
}

function advanceLaunchCooldowns(team, deltaMs) {
    for (const unitTypeId of Object.keys(team.launchCooldowns)) {
        team.launchCooldowns[unitTypeId] = Math.max(
            0,
            team.launchCooldowns[unitTypeId] - deltaMs
        );
    }
}

function getUnitCooldown(team, unitTypeId) {
    return team.launchCooldowns[unitTypeId] ?? Infinity;
}

function chooseLane(battle, team) {
    return team.selectedLaneIndex ?? 0;
}

function createUnitInstance(battle, team, unitTypeId, laneIndex) {
    const instanceId = `${battle.id}:unit:${++battle.unitSequence}`;

    // Las unidades fijas (catapulta) se despliegan unos metros por delante
    // de su propia base en lugar de en el borde.
    const deployOffsetM = Math.max(
        0,
        Math.min(LANE_LENGTH_M, Number(getUnitDefinition(unitTypeId).capabilities?.deployOffsetM) || 0)
    );
    const offset = roundToStep(deployOffsetM);

    const unit = createCombatUnit({
        instanceId,
        unitTypeId,
        teamId: team.id,
        laneIndex,
        x: team.direction === 1 ? offset : LANE_LENGTH_M - offset,
        direction: team.direction
    });

    applyTeamDoctrine(team, unit);

    unit.frontImpactCounted = false;

    battle.units.push(unit);
    team.stats.unitsLaunched += 1;

    return unit;
}

// Unidad creada por otra (paloma del instructor): nace en la posición de
// quien la invoca, no cuenta como lanzada y aplica la doctrina del clan.
function summonUnitInstance(battle, team, unitTypeId, summoner) {
    const instanceId = `${battle.id}:unit:${++battle.unitSequence}`;
    const x = Math.max(0, Math.min(LANE_LENGTH_M, roundToStep(summoner.x)));

    const unit = createCombatUnit({
        instanceId,
        unitTypeId,
        teamId: team.id,
        laneIndex: summoner.laneIndex,
        x,
        direction: team.direction
    });

    applyTeamDoctrine(team, unit);

    unit.frontImpactCounted = false;
    unit.summonedByUnitId = summoner.id;

    battle.units.push(unit);
    team.stats.unitsSummoned = (team.stats.unitsSummoned || 0) + 1;

    return unit;
}

// Instructor de palomas: cada intervalo suelta una unidad, hasta el máximo.
function processSummoners(battle, deltaMs) {
    for (const summoner of [...battle.units]) {
        if (!isUnitAvailable(summoner) || summoner.frontImpactCounted) continue;

        const ability = summoner.abilities.find(item => item.type === 'summon_units');
        if (!ability) continue;

        const params = ability.parameters || {};
        const state = summoner.abilityState.summon ||= { elapsedMs: 0, count: 0 };
        const max = Math.max(0, Number(params.maxSummons) || 0);

        if (state.count >= max) continue;

        state.elapsedMs += deltaMs;

        const dueAt = (Number(params.firstSummonAfterMs) || 0) +
            state.count * Math.max(1, Number(params.intervalMs) || 1);

        if (state.elapsedMs + EPSILON < dueAt) continue;

        const team = battle.teams.find(item => item.id === summoner.teamId);
        if (!team) continue;

        const unit = summonUnitInstance(battle, team, params.unitTypeId, summoner);
        state.count += 1;

        emit(battle, {
            type: 'unit_summoned',
            teamId: team.id,
            summonerId: summoner.id,
            unitId: unit.id,
            unitTypeId: unit.unitTypeId,
            laneIndex: unit.laneIndex
        });
    }
}

// Ametrallador: tras empezar a disparar, cae en cuanto no le queda ningún
// enemigo a su alcance.
// Abanderado: los aliados de su carril a menos de radiusM hacen más daño.
// Los estandartes no se acumulan: cuenta el mayor.
function updateDamageAuras(battle) {
    const banners = battle.units.filter(unit =>
        isUnitAvailable(unit) &&
        !unit.frontImpactCounted &&
        unit.abilities.some(ability => ability.type === 'damage_aura')
    );

    for (const unit of battle.units) unit.damageAuraMultiplier = 1;
    if (!banners.length) return;

    for (const banner of banners) {
        const aura = banner.abilities.find(ability => ability.type === 'damage_aura');
        const radius = Number(aura.parameters.radiusM) || 0;
        const multiplier = Number(aura.parameters.damageMultiplier) || 1;

        for (const ally of battle.units) {
            if (ally.id === banner.id || ally.teamId !== banner.teamId) continue;
            if (!isUnitAvailable(ally) || ally.laneIndex !== banner.laneIndex) continue;
            if (Math.abs(ally.x - banner.x) > radius + EPSILON) continue;
            ally.damageAuraMultiplier = Math.max(ally.damageAuraMultiplier, multiplier);
        }
    }
}

function processOverheat(battle) {
    for (const unit of battle.units) {
        if (!isUnitAvailable(unit) || unit.frontImpactCounted) continue;

        const ability = unit.abilities.find(item => item.type === 'dies_without_targets');
        if (!ability) continue;

        const inRange = getEligibleTargets(unit, battle.units).length > 0;

        if (inRange) {
            unit.abilityState.armed = true;
            continue;
        }

        if (!unit.abilityState.armed && ability.parameters?.armsOnFirstTarget !== false) continue;

        unit.currentHealth = 0;
        unit.status = 'defeated';
        unit.available = false;
        unit.targetId = null;

        emit(battle, {
            type: 'unit_exhausted',
            teamId: unit.teamId,
            unitId: unit.id,
            unitTypeId: unit.unitTypeId
        });
    }
}

function updateSpartacusCharge(team, nowMs) {
    const spartacus = team.spartacus;

    if (
        !spartacus.available &&
        spartacus.chargesRemaining > 0 &&
        spartacus.nextChargeAtMs !== null &&
        nowMs >= spartacus.nextChargeAtMs
    ) {
        spartacus.available = true;
        spartacus.nextChargeAtMs = null;
    }
}

function finishWithResult(battle, winnerTeamId, reason) {
    if (battle.status !== 'active') {
        return battle.result;
    }

    battle.status = 'finished';

    const loser = battle.teams.find(team => team.id !== winnerTeamId);

    battle.result = {
        winnerTeamId: winnerTeamId || null,
        loserTeamId: winnerTeamId ? loser?.id ?? null : null,
        outcome: winnerTeamId ? 'victory' : 'draw',
        reason,
        progressPercent: battle.progressPercent,
        elapsedMs: battle.elapsedMs
    };

    emit(battle, {
        type: 'battle_finished',
        result: battle.result
    });

    return battle.result;
}

function resolveEndConditions(battle) {
    const immediateVictory = RULES.battle.immediateVictoryPercent;

    if (battle.progressPercent >= immediateVictory) {
        return finishWithResult(
            battle,
            battle.teams[0].id,
            'front_impact'
        );
    }

    if (battle.progressPercent <= 100 - immediateVictory) {
        return finishWithResult(
            battle,
            battle.teams[1].id,
            'front_impact'
        );
    }

    if (battle.elapsedMs >= RULES.battle.maximumDurationMs - EPSILON) {
        return finishWithResult(battle, getTimeVictoryWinnerId(battle), 'timeout');
    }

    return null;
}

// Quién gana si la batalla acaba sin impacto final: el equipo que llega
// al umbral (RULES.battle.timeVictoryMinimumPercent, incluido) o al suyo
// propio (team.timeVictory: en difícil y extremo, la IA atacante gana con
// más del 60 %).
function getTimeVictoryWinnerId(battle) {
    for (const team of battle.teams) {
        const progress = getTeamProgress(battle, team.id);
        const rule = team.timeVictory;

        const wins = rule
            ? (rule.inclusive ? progress >= rule.percent : progress > rule.percent)
            : progress >= RULES.battle.timeVictoryMinimumPercent;

        if (wins) return team.id;
    }

    return null;
}

function launchUnit(battle, teamId, options = {}) {
    assertActive(battle);

    if (!options || typeof options !== 'object') {
        throw new TypeError('Opciones de lanzamiento no válidas.');
    }

    const team = findTeam(battle, teamId);
    const unitTypeId = options.unitTypeId || team.selectedUnitId;
    const source = options.source || 'manual';

    const campaignAutoRotation =
        battle.autoRotateLaunch === true &&
        source === 'automatic';

    if (
        unitTypeId !== team.selectedUnitId &&
        !campaignAutoRotation
    ) {
        return {
            launched: false,
            reason: 'unit_not_selected'
        };
    }

    if (!team.selectedUnitIds.includes(unitTypeId)) {
        return {
            launched: false,
            reason: 'unit_not_in_army'
        };
    }

    if (
        source === 'manual' &&
        !RULES.launching.manualLaunchingAvailable
    ) {
        return {
            launched: false,
            reason: 'manual_launch_disabled'
        };
    }

    if (getUnitCooldown(team, unitTypeId) > EPSILON) {
        return {
            launched: false,
            reason: 'cooldown'
        };
    }

    const laneIndex = options.laneIndex === undefined
        ? chooseLane(battle, team)
        : options.laneIndex;

    if (
        !Number.isInteger(laneIndex) ||
        laneIndex < 0 ||
        laneIndex >= LANE_COUNT
    ) {
        throw new RangeError(
            `laneIndex debe estar entre 0 y ${LANE_COUNT - 1}.`
        );
    }

    const unit = createUnitInstance(
        battle,
        team,
        unitTypeId,
        laneIndex
    );

    if (battle.autoRotateLaunch === true && source === 'automatic') {
        team.launchCooldowns[unitTypeId] =
            getLaunchCooldownMs(team, unitTypeId);

        const cadenceMs = Math.min(
            ...team.selectedUnitIds.map(id =>
                getLaunchCooldownMs(team, id)
            )
        );

        team.autoLaunchNextAtMs =
            battle.elapsedMs + Math.max(1, cadenceMs);
    } else {
        resetLaunchCooldowns(team);
    }

    const event = emit(battle, {
        type: 'unit_launched',
        teamId,
        unitId: unit.id,
        unitTypeId,
        laneIndex,
        source
    });

    return {
        launched: true,
        reason: null,
        unit,
        event
    };
}

function setSelectedLane(battle, teamId, laneIndex) {
    assertActive(battle);

    if (
        !Number.isInteger(laneIndex) ||
        laneIndex < 0 ||
        laneIndex >= LANE_COUNT
    ) {
        throw new RangeError(
            `laneIndex debe estar entre 0 y ${LANE_COUNT - 1}.`
        );
    }

    const team = findTeam(battle, teamId);
    team.selectedLaneIndex = laneIndex;

    emit(battle, {
        type: 'lane_selected',
        teamId,
        laneIndex
    });

    return team.selectedLaneIndex;
}

function selectUnit(battle, teamId, unitTypeId) {
    assertActive(battle);

    const team = findTeam(battle, teamId);

    if (!team.selectedUnitIds.includes(unitTypeId)) {
        return {
            selected: false,
            reason: 'unit_not_in_army'
        };
    }

    const previousUnitId = team.selectedUnitId;
    team.selectedUnitId = unitTypeId;

    const event = emit(battle, {
        type: 'unit_selected',
        teamId,
        previousUnitId,
        unitTypeId
    });

    return {
        selected: true,
        previousUnitId,
        unitTypeId,
        event
    };
}

function setAutoLaunch(battle, teamId, enabled) {
    assertActive(battle);

    if (typeof enabled !== 'boolean') {
        throw new TypeError('enabled debe ser booleano.');
    }

    const team = findTeam(battle, teamId);
    team.autoLaunch = enabled;

    emit(battle, {
        type: 'auto_launch_changed',
        teamId,
        enabled
    });

    return team.autoLaunch;
}

function setSpeedMultiplier(battle, multiplier) {
    assertActive(battle);

    const allowed = RULES.speed.singlePlayerMultipliers;

    if (!allowed.includes(multiplier)) {
        throw new RangeError(
            `Velocidad no permitida. Valores: ${allowed.join(', ')}.`
        );
    }

    const previous = battle.speedMultiplier;
    battle.speedMultiplier = multiplier;

    emit(battle, {
        type: 'speed_changed',
        previous,
        multiplier
    });

    return multiplier;
}

function setBattlePaused(battle, paused) {
    assertActive(battle);

    if (typeof paused !== 'boolean') {
        throw new TypeError('paused debe ser booleano.');
    }

    const changed = Boolean(battle.paused) !== paused;
    battle.paused = paused;

    if (changed) {
        emit(battle, {
            type: 'battle_pause_changed',
            paused
        });
    }

    return battle.paused;
}

function activateSpartacus(battle, teamId) {
    assertActive(battle);

    const team = findTeam(battle, teamId);
    const spartacus = team.spartacus;

    updateSpartacusCharge(team, battle.elapsedMs);

    if (spartacus.chargesRemaining <= 0) {
        return {
            activated: false,
            reason: 'no_charges_remaining'
        };
    }

    if (!spartacus.available) {
        return {
            activated: false,
            reason: 'charge_not_ready'
        };
    }

    const unitTypeId = team.selectedUnitId;

    if (getUnitCooldown(team, unitTypeId) > EPSILON) {
        return {
            activated: false,
            reason: 'selected_unit_cooldown'
        };
    }

    const units = [];

    for (let laneIndex = 0; laneIndex < LANE_COUNT; laneIndex += 1) {
        units.push(
            createUnitInstance(
                battle,
                team,
                unitTypeId,
                laneIndex
            )
        );
    }

    spartacus.available = false;
    spartacus.chargesRemaining -= 1;
    spartacus.activations += 1;
    team.stats.spartacusActivations += 1;

    spartacus.nextChargeAtMs = spartacus.chargesRemaining > 0
        ? battle.elapsedMs + RULES.spartacus.nextChargeAfterUseMs
        : null;

    resetLaunchCooldowns(team);

    emit(battle, {
        type: 'spartacus_activated',
        teamId,
        unitTypeId,
        unitIds: units.map(unit => unit.id),
        laneIndexes: units.map(unit => unit.laneIndex),
        chargesRemaining: spartacus.chargesRemaining
    });

    return {
        activated: true,
        units,
        chargesRemaining: spartacus.chargesRemaining,
        nextChargeAtMs: spartacus.nextChargeAtMs
    };
}

function advanceBattleStep(battle, simulationDeltaMs) {
    const nextTime = Math.min(
        RULES.battle.maximumDurationMs,
        battle.elapsedMs + simulationDeltaMs
    );

    const actualDeltaMs = nextTime - battle.elapsedMs;

    // Solo avanzan los proyectiles que existían al comenzar el ciclo.
    const projectilesAtStepStart = [...battle.projectiles];

    battle.elapsedMs = nextTime;

    for (const team of battle.teams) {
        advanceLaunchCooldowns(team, actualDeltaMs);
        updateSpartacusCharge(team, battle.elapsedMs);
    }

    for (const unit of battle.units) {
        if (!isUnitAvailable(unit)) continue;

        advanceCombatTimers(unit, actualDeltaMs, {
            timeScale: 1
        });

        advanceEffects(unit, battle.elapsedMs);
    }

    // En campaña, el automático rota circularmente por todo el ejército.
    // Cada tropa tiene su propia recarga y existe un intervalo entre lanzamientos.
    for (const team of battle.teams) {
        if (!team.autoLaunch) continue;

        if (battle.autoRotateLaunch === true) {
            const ids = team.selectedUnitIds;

            if (!Array.isArray(ids) || !ids.length) continue;

            if (
                battle.elapsedMs + EPSILON <
                (Number(team.autoLaunchNextAtMs) || 0)
            ) {
                continue;
            }

            const start = Number.isInteger(team.autoLaunchCursor)
                ? ((team.autoLaunchCursor % ids.length) + ids.length) % ids.length
                : 0;

            for (let offset = 0; offset < ids.length; offset++) {
                const index = (start + offset) % ids.length;
                const candidateId = ids[index];

                if (getUnitCooldown(team, candidateId) > EPSILON) {
                    continue;
                }

                const launched = launchUnit(battle, team.id, {
                    unitTypeId: candidateId,
                    source: 'automatic'
                });

                if (launched.launched) {
                    team.autoLaunchCursor = (index + 1) % ids.length;
                }

                break;
            }

            continue;
        }

        // Comportamiento original del simulador individual.
        if (getUnitCooldown(team, team.selectedUnitId) <= EPSILON) {
            launchUnit(battle, team.id, {
                source: 'automatic'
            });
        }
    }

    // Bloqueo anticipado: solamente se detienen los atacantes
    // a distancia que ya tienen un enemigo válido dentro de su alcance.
    // Ser objetivo de otra unidad NO detiene al soldado objetivo.
    const rangedUnitsHoldingTargets = new Set();

    for (const unit of battle.units) {
        if (!isUnitAvailable(unit) || !unit.attack) continue;
        if (unit.attack.mode === 'melee') continue;
        if (!(Number(unit.attack.rangeM) > 0)) continue;

        const target = updateTargetLock(
            unit,
            battle.units,
            battle._random
        );

        if (target) {
            rangedUnitsHoldingTargets.add(unit.id);
        }
    }

    // Cuerpo a cuerpo: con un enemigo a su alcance el soldado se queda quieto
    // hasta poder atacar, aunque esté recargando. Antes solo lo paraban los
    // enemigos que bloquean, y atravesaba a las liebres y palomas mientras
    // recargaba.
    const meleeUnitsHolding = new Set();

    for (const unit of battle.units) {
        if (!isUnitAvailable(unit) || unit.attack?.mode !== 'melee') continue;
        if (unit.capabilities.stopsAtEnemyContact === false) continue;
        if (getEligibleTargets(unit, battle.units).length > 0) {
            meleeUnitsHolding.add(unit.id);
        }
    }

    // Todos los bloqueadores se capturan antes del movimiento.
    // Así se evita que el orden del array favorezca a una unidad.
    const movementSnapshot = battle.units
        .filter(isUnitAvailable)
        .map(unit => ({
            ...unit,
            capabilities: { ...unit.capabilities }
        }));

    const movements = [];

    for (const unit of battle.units) {
        if (!isUnitAvailable(unit)) continue;
        if (unit.frontImpactCounted) continue;

        // Una unidad a distancia con objetivo permanece quieta.
        // La unidad enemiga objetivo sigue su propio ciclo de movimiento.
        if (rangedUnitsHoldingTargets.has(unit.id)) continue;
        if (meleeUnitsHolding.has(unit.id)) continue;

        const previousX = unit.x;

        const movement = advanceUnit(unit, actualDeltaMs, {
            timeScale: 1,
            blockers: movementSnapshot,
            nowMs: battle.elapsedMs
        });

        if (movement.movedDistanceM > 0 || movement.reachedFront) {
            movements.push({
                unit,
                previousX,
                currentX: unit.x,
                reachedFront: movement.reachedFront
            });
        }
    }

    // Caballo mareado: daña una vez a cada enemigo que cruza en su carril.
    for (const movement of movements) {
        const trample = (movement.unit.abilities || []).find(ability => ability.type === 'trample');
        if (!trample || !isUnitAvailable(movement.unit)) continue;
        const low = Math.min(movement.previousX, movement.currentX) - 0.05;
        const high = Math.max(movement.previousX, movement.currentX) + 0.05;
        movement.unit.trampledUnitIds ||= [];

        for (const enemy of battle.units) {
            if (!isUnitAvailable(enemy)) continue;
            if (enemy.teamId === movement.unit.teamId) continue;
            if (enemy.laneIndex !== movement.unit.laneIndex) continue;
            if (enemy.capabilities?.canBeAttacked === false) continue;
            if (movement.unit.trampledUnitIds.includes(enemy.id)) continue;
            if (enemy.x < low || enemy.x > high) continue;

            movement.unit.trampledUnitIds.push(enemy.id);
            const hit = applyDamage(enemy, Number(trample.parameters?.damage) || 0, {
                sourceTeamId: movement.unit.teamId
            });
            emit(battle, {
                type: 'trample_hit',
                sourceUnitId: movement.unit.id,
                targetUnitId: enemy.id,
                damage: hit
            });
        }
    }

    const previousObstacles = battle.obstacles.filter(
        obstacle => obstacle.expiresAtMs > battle.elapsedMs - actualDeltaMs
    );

    // Generación de obstáculos por el escudero con clavos.
    for (const movement of movements) {
        if (movement.currentX === movement.previousX) continue;

        const created = processSpikeTrail(movement.unit, {
            previousX: movement.previousX,
            currentX: movement.currentX,
            nowMs: battle.elapsedMs,
            idFactory: () =>
                `${battle.id}:obstacle:${++battle.obstacleSequence}`
        });

        if (created.length) {
            battle.obstacles.push(...created);

            emit(battle, {
                type: 'spike_obstacles_created',
                unitId: movement.unit.id,
                obstacleIds: created.map(item => item.id)
            });
        }
    }

    // Aplicación de obstáculos que ya existían antes del movimiento.
    for (const movement of movements) {
        if (movement.currentX === movement.previousX) continue;

        const crossings = applySpikeObstacleCrossings(
            movement.unit,
            {
                previousX: movement.previousX,
                currentX: movement.currentX,
                obstacles: previousObstacles,
                nowMs: battle.elapsedMs
            }
        );

        for (const crossing of crossings) {
            emit(battle, {
                type: 'spike_obstacle_triggered',
                ...crossing
            });
        }
    }

    // Las unidades que alcanzan el frente contrario abandonan el campo
    // después de aportar su avance territorial.
    for (const movement of movements) {
        if (!movement.reachedFront) continue;

        const unit = movement.unit;

        if (unit.frontImpactCounted) continue;

        unit.frontImpactCounted = true;
        unit.status = 'advanced';
        unit.available = false;
        unit.targetId = null;

        // El ariete vale por dos impactos.
        const impacts = Math.max(1, Number(unit.capabilities?.frontImpactMultiplier) || 1);

        battle.progressPercent += (unit.direction === 1
            ? RULES.battle.frontImpactPercent
            : -RULES.battle.frontImpactPercent) * impacts;

        battle.progressPercent = Math.max(
            0,
            Math.min(100, battle.progressPercent)
        );

        const team = battle.teams.find(
            candidate => candidate.id === unit.teamId
        );

        if (team) {
            team.stats.frontImpacts += impacts;
        }

        emit(battle, {
            type: 'front_impact',
            teamId: unit.teamId,
            unitId: unit.id,
            progressPercent: battle.progressPercent
        });

        if (
            battle.progressPercent >= RULES.battle.immediateVictoryPercent ||
            battle.progressPercent <= 100 - RULES.battle.immediateVictoryPercent
        ) {
            resolveEndConditions(battle);
            break;
        }
    }

    if (resolveEndConditions(battle)) {
        battle.obstacles = pruneExpiredObstacles(
            battle.obstacles,
            battle.elapsedMs
        );
        return;
    }

    // Curación por área del curandero.
    for (const healer of battle.units) {
        if (!isUnitAvailable(healer)) continue;

        if (!healer.abilities.some(
            ability => ability.type === 'area_healing'
        )) {
            continue;
        }

        const healing = updateCurandero(
            healer,
            battle.units,
            {
                nowMs: battle.elapsedMs,
                laneSpacingM: battle.laneSpacingM,
                randomFn: battle._random
            }
        );

        for (const pulse of healing.pulses) {
            emit(battle, {
                type: 'healing_pulse',
                healerId: healer.id,
                ...pulse
            });
        }
    }

    // Instructores de palomas (las palomas actúan desde el paso siguiente).
    processSummoners(battle, actualDeltaMs);

    // Estandartes de los abanderados: más daño a los aliados cercanos.
    updateDamageAuras(battle);

    // Adquisición de objetivos y ataques. Los golpes cuerpo a cuerpo se
    // reúnen y se resuelven juntos al final (ver resolveMeleeAttacks).
    const meleeAttackers = [];

    for (const attacker of battle.units) {
        if (!isUnitAvailable(attacker) || !attacker.attack) {
            continue;
        }

        const target = updateTargetLock(
            attacker,
            battle.units,
            battle._random
        );

        if (!target) continue;

        if (attacker.attack.mode === 'melee') {
            meleeAttackers.push(attacker);
            continue;
        }

        if (
            attacker.attack.mode === 'projectile' ||
            attacker.attack.mode === 'conversion_projectile' ||
            attacker.attack.mode === 'boulder'
        ) {
            const projectile = createProjectile(attacker, {
                projectileId:
                    `${battle.id}:projectile:${++battle.projectileSequence}`
            });

            if (projectile) {
                battle.projectiles.push(projectile);

                emit(battle, {
                    type: 'projectile_launched',
                    projectileId: projectile.id,
                    sourceUnitId: attacker.id,
                    targetId: target.id,
                    mode: projectile.mode
                });
            }
        }
    }

    // Resolución simultánea: el orden de las unidades no da ventaja.
    for (const result of resolveMeleeAttacks(meleeAttackers, battle.units)) {
        if (result.attacked) {
            emit(battle, {
                type: 'melee_attack',
                ...result
            });
        }
    }

    // Los proyectiles avanzan independientemente del objetivo bloqueado.
    const projectileEvents = advanceProjectiles(
        projectilesAtStepStart,
        battle.units,
        actualDeltaMs,
        { timeScale: 1, nowMs: battle.elapsedMs }
    );

    for (const event of projectileEvents) {
        emit(battle, event);
    }

    battle.projectiles = battle.projectiles.filter(
        projectile => projectile.status === 'active'
    );

    // Ametralladores sin enemigos a tiro.
    processOverheat(battle);

    battle.obstacles = pruneExpiredObstacles(
        battle.obstacles,
        battle.elapsedMs
    );

    resolveEndConditions(battle);
}

function createBattle({
    battleId = 'guerra7-battle',
    teams,
    laneSpacingM,
    randomSeed = 1,
    autoRotateLaunch = false,
    applyClanDoctrines = false
} = {}) {
    if (typeof battleId !== 'string' || !battleId.trim()) {
        throw new TypeError('battleId es obligatorio.');
    }

    if (!Array.isArray(teams) || teams.length !== 2) {
        throw new TypeError('La batalla necesita exactamente dos equipos.');
    }

    assertFinite(laneSpacingM, 'laneSpacingM');

    if (typeof autoRotateLaunch !== 'boolean') {
        throw new TypeError('autoRotateLaunch debe ser booleano.');
    }

    if (laneSpacingM <= 0) {
        throw new RangeError('laneSpacingM debe ser positivo.');
    }

    const ids = teams.map(team => team?.id);

    if (
        ids.some(id => typeof id !== 'string' || !id.trim()) ||
        new Set(ids).size !== 2
    ) {
        throw new TypeError('Los dos equipos necesitan IDs únicos.');
    }

    const normalizedTeams = teams.map((input, index) => {
        if (!input || typeof input !== 'object') {
            throw new TypeError('Configuración de equipo no válida.');
        }

        if (!CLANS[input.clanId]) {
            throw new Error(`Clan desconocido: ${input.clanId}`);
        }

        const defaultUnlocked = getInitialUnitIdsForClan(input.clanId);

        const unlockedUnitIds = input.unlockedUnitIds === undefined
            ? defaultUnlocked
            : input.unlockedUnitIds;

        if (!Array.isArray(unlockedUnitIds)) {
            throw new TypeError('unlockedUnitIds debe ser un array.');
        }

        const selectedUnitIds = input.selectedUnitIds === undefined
            ? [...unlockedUnitIds]
            : input.selectedUnitIds;

        const validation = validateArmySelection(
            selectedUnitIds,
            unlockedUnitIds
        );

        if (!validation.valid) {
            throw new Error(
                `Ejército no válido para ${input.id}: ${validation.reason}`
            );
        }

        const selectedUnitId = input.selectedUnitId ||
            getDefaultSelectedUnitId(selectedUnitIds);

        if (!selectedUnitIds.includes(selectedUnitId)) {
            throw new Error(
                `La unidad seleccionada no pertenece al ejército de ${input.id}.`
            );
        }

        if (
            input.autoLaunch !== undefined &&
            typeof input.autoLaunch !== 'boolean'
        ) {
            throw new TypeError('autoLaunch debe ser booleano.');
        }

        if (
            input.isCpu !== undefined &&
            typeof input.isCpu !== 'boolean'
        ) {
            throw new TypeError('isCpu debe ser booleano.');
        }

        const cpuMultiplier = input.cpuLaunchCooldownMultiplier ?? 1;
        if (
            typeof cpuMultiplier !== 'number' ||
            !Number.isFinite(cpuMultiplier) ||
            cpuMultiplier < 0.5 ||
            cpuMultiplier > 2
        ) {
            throw new RangeError('cpuLaunchCooldownMultiplier debe estar entre 0,5 y 2.');
        }

        // Umbral propio de victoria por tiempo (dificultad de la IA).
        let timeVictory = null;
        if (input.timeVictory != null) {
            const percent = Number(input.timeVictory.percent);
            if (!Number.isFinite(percent) || percent <= 50 || percent > 100) {
                throw new RangeError('timeVictory.percent debe estar entre 50 y 100.');
            }
            timeVictory = { percent, inclusive: input.timeVictory.inclusive === true };
        }

        const team = {
            id: input.id,
            name: input.name || input.id,
            clanId: input.clanId,
            applyDoctrine: applyClanDoctrines === true &&
                RULES.clans.doctrinesEnabled === true,
            direction: index === 0 ? 1 : -1,
            isCpu: input.isCpu === true,
            cpuLaunchCooldownMultiplier: cpuMultiplier,
            timeVictory,

            unlockedUnitIds: [...unlockedUnitIds],
            selectedUnitIds: [...selectedUnitIds],
            selectedUnitId,
            autoLaunchCursor: selectedUnitIds.indexOf(selectedUnitId),
            autoLaunchNextAtMs: 0,

            autoLaunch: input.autoLaunch ??
                RULES.launching.automaticByDefault,

            launchCooldowns: Object.fromEntries(
                selectedUnitIds.map(id => [id, 0])
            ),

            nextLaneCursor: 0,
            selectedLaneIndex: 0,

            spartacus: {
                chargesRemaining: RULES.spartacus.chargesPerBattle,
                available: false,
                nextChargeAtMs: RULES.spartacus.firstChargeAfterMs,
                activations: 0
            },

            stats: {
                unitsLaunched: 0,
                frontImpacts: 0,
                spartacusActivations: 0
            }
        };

        return team;
    });

    const battle = {
        id: battleId,
        status: 'active',
        paused: false,

        elapsedMs: 0,
        speedMultiplier: 1,
        autoRotateLaunch,

        maxDurationMs: RULES.battle.maximumDurationMs,
        progressPercent: RULES.battle.initialProgressPercent,

        laneSpacingM,

        teams: normalizedTeams,
        units: [],
        projectiles: [],
        obstacles: [],

        unitSequence: 0,
        projectileSequence: 0,
        obstacleSequence: 0,

        eventHistory: [],
        result: null,

        _random: createRandom(randomSeed),
        _currentEvents: null
    };

    // El despliegue inicial conserva la unidad elegida por cada equipo.
    for (const team of battle.teams) {
        if (team.autoLaunch) {
            const initialIndex = team.selectedUnitIds.indexOf(
                team.selectedUnitId
            );

            const launched = launchUnit(battle, team.id, {
                source: 'automatic'
            });

            if (
                battle.autoRotateLaunch === true &&
                launched.launched &&
                initialIndex >= 0
            ) {
                team.autoLaunchCursor =
                    (initialIndex + 1) % team.selectedUnitIds.length;
            }
        }
    }

    return battle;
}

// Ritmo base (RULES.speed.battlePace): lo aplican los bucles en tiempo real
// (campaña y partidas individuales); advanceBattle sigue siendo 1:1 para los
// tests y el laboratorio de balance. El cliente lo usa para su reloj.
const BATTLE_PACE = Number(RULES.speed.battlePace) > 0 ? Number(RULES.speed.battlePace) : 1;

function advanceBattle(battle, deltaMs) {
    assertActive(battle);
    assertFinite(deltaMs, 'deltaMs');

    if (deltaMs < 0) {
        throw new RangeError('deltaMs no puede ser negativo.');
    }

    if (battle.paused === true) {
        return {
            advancedWallMs: 0,
            advancedSimulationMs: 0,
            elapsedMs: battle.elapsedMs,
            progressPercent: battle.progressPercent,
            finished: false,
            result: battle.result,
            events: []
        };
    }

    const initialTime = battle.elapsedMs;
    const events = [];

    battle._currentEvents = events;

    let remainingWallMs = deltaMs;

    try {
        while (
            remainingWallMs > EPSILON &&
            battle.status === 'active'
        ) {
            const remainingSimulationMs =
                RULES.battle.maximumDurationMs - battle.elapsedMs;

            if (remainingSimulationMs <= EPSILON) {
                resolveEndConditions(battle);
                break;
            }

            const wallTimeUntilEnd =
                remainingSimulationMs / battle.speedMultiplier;

            const wallStep = Math.min(
                INTERNAL_TICK_MS,
                remainingWallMs,
                wallTimeUntilEnd
            );

            if (wallStep <= EPSILON) break;

            const simulationStep =
                wallStep * battle.speedMultiplier;

            advanceBattleStep(battle, simulationStep);

            remainingWallMs = Math.max(
                0,
                remainingWallMs - wallStep
            );
        }
    } finally {
        battle._currentEvents = null;
    }

    return {
        advancedWallMs: deltaMs - remainingWallMs,
        advancedSimulationMs: battle.elapsedMs - initialTime,
        elapsedMs: battle.elapsedMs,
        progressPercent: battle.progressPercent,
        finished: battle.status === 'finished',
        result: battle.result,
        events
    };
}

function finishBattle(battle, reason = 'manual') {
    assertActive(battle);

    if (typeof reason !== 'string' || !reason.trim()) {
        throw new TypeError('reason debe ser un texto.');
    }

    return finishWithResult(battle, getTimeVictoryWinnerId(battle), reason);
}

function getBattleSnapshot(battle) {
    assertBattle(battle);

    return cloneSerializable({
        id: battle.id,
        status: battle.status,
        paused: Boolean(battle.paused),
        elapsedMs: battle.elapsedMs,
        maxDurationMs: battle.maxDurationMs,
        speedMultiplier: battle.speedMultiplier,
        pace: BATTLE_PACE,
        progressPercent: battle.progressPercent,

        progressByTeam: Object.fromEntries(
            battle.teams.map(team => [
                team.id,
                getTeamProgress(battle, team.id)
            ])
        ),

        laneSpacingM: battle.laneSpacingM,

        teams: battle.teams,
        units: battle.units,
        projectiles: battle.projectiles,
        obstacles: battle.obstacles,

        result: battle.result,
        recentEvents: battle.eventHistory.slice(-100)
    });
}

module.exports = {
    BATTLE_PACE,
    INTERNAL_TICK_MS,
    createBattle,
    launchUnit,
    selectUnit,
    setAutoLaunch,
    setSpeedMultiplier,
    setBattlePaused,
    setSelectedLane,
    activateSpartacus,
    advanceBattle,
    finishBattle,
    getTeamProgress,
    getBattleSnapshot
};
