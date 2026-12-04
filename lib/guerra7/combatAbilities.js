'use strict';

const { RULES, getUnitDefinition } = require('./combatConfig');

const EPSILON = 1e-9;
const POSITION_EPSILON = 1e-7;

function assertFinite(value, name) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new TypeError(`${name} debe ser un número finito.`);
    }
}

function ensureEffectState(unit) {
    if (!Array.isArray(unit.activeEffects)) {
        unit.activeEffects = [];
    }
}

function ensureAbilityState(unit) {
    if (!unit.abilityState || typeof unit.abilityState !== 'object') {
        unit.abilityState = {};
    }

    return unit.abilityState;
}

function isAvailable(unit) {
    return Boolean(
        unit &&
        unit.status === 'active' &&
        unit.available !== false &&
        Number.isFinite(unit.currentHealth) &&
        unit.currentHealth > 0
    );
}

function validateNow(nowMs) {
    assertFinite(nowMs, 'nowMs');

    if (nowMs < 0) {
        throw new RangeError('nowMs no puede ser negativo.');
    }
}

/**
 * Actualiza el ciclo de vida de los efectos.
 * Los efectos permanentes utilizan expiresAtMs = null.
 */
function advanceEffects(unit, nowMs) {
    validateNow(nowMs);
    ensureEffectState(unit);

    const expired = [];

    for (const effect of unit.activeEffects) {
        if (
            effect.status === 'active' &&
            effect.expiresAtMs !== null &&
            nowMs >= effect.expiresAtMs
        ) {
            effect.status = 'expired';
            expired.push(effect.id);
        }
    }

    return expired;
}

/**
 * Reglas:
 * - Efectos incompatibles sobre el mismo atributo: ambos se cancelan.
 * - Efectos compatibles de distinta prioridad: prevalece la mayor.
 * - Efectos compatibles de igual prioridad: se acumulan.
 * - Los efectos de menor prioridad permanecen almacenados, pero
 *   no contribuyen mientras prevalezca uno de mayor prioridad.
 */
function resolveEffects(unit, nowMs) {
    ensureEffectState(unit);

    if (nowMs !== undefined) {
        advanceEffects(unit, nowMs);
    }

    const active = unit.activeEffects.filter(
        effect => effect.status === 'active'
    );

    const cancelled = new Set();

    for (let i = 0; i < active.length; i += 1) {
        for (let j = i + 1; j < active.length; j += 1) {
            const first = active[i];
            const second = active[j];

            if (
                first.attribute !== second.attribute
            ) {
                continue;
            }

            if (
                first.compatibility === 'incompatible' ||
                second.compatibility === 'incompatible'
            ) {
                cancelled.add(first.id);
                cancelled.add(second.id);
            }
        }
    }

    for (const effect of unit.activeEffects) {
        if (cancelled.has(effect.id)) {
            effect.status = 'cancelled';
        }
    }

    const remaining = unit.activeEffects.filter(
        effect => effect.status === 'active'
    );

    const groups = new Map();

    for (const effect of remaining) {
        if (!groups.has(effect.attribute)) {
            groups.set(effect.attribute, []);
        }

        groups.get(effect.attribute).push(effect);
    }

    const effective = [];
    const suppressed = [];

    for (const effects of groups.values()) {
        const highestPriority = Math.max(
            ...effects.map(effect => effect.priority)
        );

        for (const effect of effects) {
            if (effect.priority === highestPriority) {
                effective.push(effect);
            } else {
                suppressed.push(effect);
            }
        }
    }

    return {
        effective,
        suppressed,
        // Incluye las cancelaciones realizadas anteriormente por addEffect().
        cancelled: unit.activeEffects
            .filter(effect => effect.status === 'cancelled')
            .map(effect => effect.id),
        expired: unit.activeEffects
            .filter(effect => effect.status === 'expired')
            .map(effect => effect.id)
    };
}

function addEffect(unit, definition, nowMs) {
    validateNow(nowMs);

    if (!unit || typeof unit !== 'object') {
        throw new TypeError('Unidad no válida.');
    }

    if (!definition || typeof definition !== 'object') {
        throw new TypeError('Definición del efecto no válida.');
    }

    const {
        id,
        type,
        attribute,
        operation,
        value,
        priority = RULES.effects.defaultPriority,
        durationMs = RULES.base.effectDurationMs,
        compatibility = 'compatible',
        sourceUnitId = null
    } = definition;

    if (typeof id !== 'string' || !id.trim()) {
        throw new TypeError('El efecto necesita un identificador.');
    }

    if (
        unit.activeEffects &&
        unit.activeEffects.some(effect => effect.id === id)
    ) {
        throw new Error(`El efecto ${id} ya existe.`);
    }

    if (typeof type !== 'string' || !type.trim()) {
        throw new TypeError('El efecto necesita un tipo.');
    }

    if (typeof attribute !== 'string' || !attribute.trim()) {
        throw new TypeError('El efecto necesita un atributo.');
    }

    if (!['add', 'multiply'].includes(operation)) {
        throw new TypeError('Operación de efecto no válida.');
    }

    assertFinite(value, 'value');

    if (operation === 'multiply' && value < 0) {
        throw new RangeError('Un multiplicador no puede ser negativo.');
    }

    if (
        !Number.isInteger(priority) ||
        priority < 1 ||
        priority > RULES.effects.maximumPriority
    ) {
        throw new RangeError('Prioridad fuera del rango permitido.');
    }

    if (
        compatibility !== 'compatible' &&
        compatibility !== 'incompatible'
    ) {
        throw new TypeError('Compatibilidad no válida.');
    }

    if (
        durationMs !== null &&
        (
            typeof durationMs !== 'number' ||
            !Number.isFinite(durationMs) ||
            durationMs <= 0
        )
    ) {
        throw new RangeError('La duración debe ser positiva o null.');
    }

    ensureEffectState(unit);

    const effect = {
        id,
        type,
        attribute,
        operation,
        value,
        priority,
        compatibility,
        sourceUnitId,
        startedAtMs: nowMs,
        expiresAtMs: durationMs === null
            ? null
            : nowMs + durationMs,
        durationMs,
        status: 'active'
    };

    unit.activeEffects.push(effect);

    const resolution = resolveEffects(unit, nowMs);

    return {
        effect,
        resolution
    };
}

function removeEffect(unit, effectId) {
    ensureEffectState(unit);

    const index = unit.activeEffects.findIndex(
        effect => effect.id === effectId
    );

    if (index < 0) {
        return false;
    }

    unit.activeEffects.splice(index, 1);
    return true;
}

/**
 * Aplica los efectos efectivos a un atributo.
 * Para velocidad, el resultado nunca puede ser negativo.
 */
function getEffectiveAttributeValue(unit, attribute, baseValue, nowMs) {
    assertFinite(baseValue, 'baseValue');

    const resolution = resolveEffects(unit, nowMs);

    const effects = resolution.effective
        .filter(effect => effect.attribute === attribute)
        .sort((a, b) => {
            if (a.startedAtMs !== b.startedAtMs) {
                return a.startedAtMs - b.startedAtMs;
            }

            return a.id.localeCompare(b.id);
        });

    let value = baseValue;

    for (const effect of effects) {
        if (effect.operation === 'add') {
            value += effect.value;
        } else if (effect.operation === 'multiply') {
            value *= effect.value;
        }
    }

    if (attribute === 'speedMps') {
        value = Math.max(0, value);
    }

    return value;
}

/**
 * Genera los conjuntos de clavos cada 0,5 metros recorridos.
 *
 * idFactory es proporcionado por el motor que gestiona la simulación.
 */
function processSpikeTrail(unit, {
    previousX,
    currentX,
    nowMs,
    idFactory
}) {
    validateNow(nowMs);
    assertFinite(previousX, 'previousX');
    assertFinite(currentX, 'currentX');

    if (typeof idFactory !== 'function') {
        throw new TypeError('Se necesita idFactory.');
    }

    const definition = getUnitDefinition(unit.unitTypeId);
    const ability = definition.abilities.find(
        item => item.type === 'movement_trail'
    );

    if (!ability || !isAvailable(unit)) {
        return [];
    }

    const distance = Math.abs(currentX - previousX);

    if (distance <= EPSILON) {
        return [];
    }

    const state = ensureAbilityState(unit);
    const interval = ability.parameters.intervalDistanceM;

    let accumulated = state.spikeTrailDistanceM || 0;
    let consumedDistance = 0;

    const direction = Math.sign(currentX - previousX);
    const obstacles = [];

    while (accumulated + distance - consumedDistance >= interval - EPSILON) {
        const distanceToNext = interval - accumulated;
        consumedDistance += distanceToNext;

        const x = Math.round(
            (previousX + direction * consumedDistance) * 1e9
        ) / 1e9;

        const id = idFactory();

        if (typeof id !== 'string' || !id.trim()) {
            throw new TypeError('idFactory debe devolver un identificador.');
        }

        obstacles.push({
            id,
            type: 'spike_cluster',
            ownerTeamId: unit.teamId,
            sourceUnitId: unit.id,
            laneIndex: unit.laneIndex,
            x,
            createdAtMs: nowMs,
            expiresAtMs: nowMs + ability.parameters.obstacleDurationMs,
            slowMultiplier: ability.parameters.slowMultiplier,
            slowDurationMs: ability.parameters.slowDurationMs,
            priority: ability.priority
        });

        accumulated = 0;
    }

    state.spikeTrailDistanceM = Math.max(
        0,
        Math.round(
            (
                accumulated +
                distance -
                consumedDistance
            ) * 1e9
        ) / 1e9
    );

    return obstacles;
}

function pruneExpiredObstacles(obstacles, nowMs) {
    validateNow(nowMs);

    if (!Array.isArray(obstacles)) {
        throw new TypeError('obstacles debe ser un array.');
    }

    return obstacles.filter(
        obstacle => nowMs < obstacle.expiresAtMs
    );
}

/**
 * Aplica ralentización cuando una unidad cruza un conjunto de clavos.
 * Cada conjunto solo puede afectar una vez a una unidad concreta.
 */
function applySpikeObstacleCrossings(unit, {
    previousX,
    currentX,
    obstacles,
    nowMs
}) {
    validateNow(nowMs);
    assertFinite(previousX, 'previousX');
    assertFinite(currentX, 'currentX');

    if (!Array.isArray(obstacles)) {
        throw new TypeError('obstacles debe ser un array.');
    }

    if (!isAvailable(unit) || Math.abs(currentX - previousX) <= EPSILON) {
        return [];
    }

    const definition = getUnitDefinition(unit.unitTypeId);
    const triggered = unit.triggeredObstacleIds || [];

    unit.triggeredObstacleIds = triggered;

    const minimumX = Math.min(previousX, currentX);
    const maximumX = Math.max(previousX, currentX);

    const applied = [];

    for (const obstacle of obstacles) {
        if (nowMs >= obstacle.expiresAtMs) continue;
        if (obstacle.ownerTeamId === unit.teamId) continue;
        if (obstacle.laneIndex !== unit.laneIndex) continue;
        if (triggered.includes(obstacle.id)) continue;

        const crossed =
            obstacle.x >= minimumX - POSITION_EPSILON &&
            obstacle.x <= maximumX + POSITION_EPSILON;

        if (!crossed) continue;

        const result = addEffect(unit, {
            id: `spike-slow:${obstacle.id}:${unit.id}`,
            type: 'slow',
            attribute: 'speedMps',
            operation: 'multiply',
            value: obstacle.slowMultiplier,
            priority: obstacle.priority || definition.abilities[0]?.priority || 3,
            durationMs: obstacle.slowDurationMs,
            compatibility: 'compatible',
            sourceUnitId: obstacle.sourceUnitId
        }, nowMs);

        triggered.push(obstacle.id);

        applied.push({
            obstacleId: obstacle.id,
            effectId: result.effect.id,
            unitId: unit.id
        });
    }

    return applied;
}

function validateLaneSpacing(laneSpacingM) {
    assertFinite(laneSpacingM, 'laneSpacingM');

    if (laneSpacingM <= 0) {
        throw new RangeError('laneSpacingM debe ser positivo.');
    }
}

/**
 * Distancia euclídea en el campo.
 * La separación física entre franjas se proporciona como parámetro,
 * porque el documento v0.4 no fija ese valor.
 */
function getSpatialDistance(first, second, laneSpacingM) {
    validateLaneSpacing(laneSpacingM);

    const dx = first.x - second.x;
    const dy = (first.laneIndex - second.laneIndex) * laneSpacingM;

    return Math.sqrt(dx * dx + dy * dy);
}

function selectHealingTarget(healer, units, {
    laneSpacingM,
    randomFn = Math.random
}) {
    if (!Array.isArray(units)) {
        throw new TypeError('units debe ser un array.');
    }

    validateLaneSpacing(laneSpacingM);

    if (typeof randomFn !== 'function') {
        throw new TypeError('randomFn debe ser una función.');
    }

    if (!isAvailable(healer)) {
        return null;
    }

    const ability = getUnitDefinition(healer.unitTypeId)
        .abilities.find(item => item.type === 'area_healing');

    if (!ability) {
        return null;
    }

    const range = ability.parameters.targetSelectionRangeM;

    const candidates = units.filter(unit =>
        isAvailable(unit) &&
        unit.id !== healer.id &&
        unit.teamId === healer.teamId &&
        unit.currentHealth < unit.maxHealth &&
        getSpatialDistance(healer, unit, laneSpacingM) <= range + EPSILON
    );

    if (candidates.length === 0) {
        return null;
    }

    const distances = candidates.map(unit => ({
        unit,
        distance: getSpatialDistance(healer, unit, laneSpacingM)
    }));

    const nearestDistance = Math.min(
        ...distances.map(item => item.distance)
    );

    const nearest = distances.filter(item =>
        Math.abs(item.distance - nearestDistance) <= POSITION_EPSILON
    );

    const greatestMissingHealth = Math.max(
        ...nearest.map(item =>
            item.unit.maxHealth - item.unit.currentHealth
        )
    );

    const tied = nearest.filter(item =>
        Math.abs(
            (item.unit.maxHealth - item.unit.currentHealth) -
            greatestMissingHealth
        ) <= EPSILON
    );

    if (tied.length === 1) {
        return tied[0].unit;
    }

    const randomValue = randomFn();

    if (
        typeof randomValue !== 'number' ||
        !Number.isFinite(randomValue) ||
        randomValue < 0 ||
        randomValue > 1
    ) {
        throw new RangeError('randomFn debe devolver un valor entre 0 y 1.');
    }

    return tied[
        Math.min(
            tied.length - 1,
            Math.floor(randomValue * tied.length)
        )
    ].unit;
}

/**
 * Mantiene un único objetivo bloqueado y genera pulsos de curación
 * cada tres segundos alrededor de su posición.
 */
function updateCurandero(healer, units, {
    nowMs,
    laneSpacingM,
    randomFn = Math.random
}) {
    validateNow(nowMs);
    validateLaneSpacing(laneSpacingM);

    if (!Array.isArray(units)) {
        throw new TypeError('units debe ser un array.');
    }

    const ability = getUnitDefinition(healer.unitTypeId)
        .abilities.find(item => item.type === 'area_healing');

    if (!ability || !isAvailable(healer)) {
        if (healer) healer.targetId = null;
        return { target: null, pulses: [], releasedTarget: false };
    }

    const parameters = ability.parameters;
    const state = ensureAbilityState(healer);

    let releasedTarget = false;
    let target = healer.targetId
        ? units.find(unit => unit.id === healer.targetId)
        : null;

    if (
        target &&
        (
            !isAvailable(target) ||
            target.teamId !== healer.teamId
        )
    ) {
        healer.targetId = null;
        state.healingNextAtMs = null;
        target = null;
        releasedTarget = true;
    }

    if (!target) {
        target = selectHealingTarget(healer, units, {
            laneSpacingM,
            randomFn
        });

        if (!target) {
            healer.targetId = null;
            state.healingNextAtMs = null;

            return {
                target: null,
                pulses: [],
                releasedTarget
            };
        }

        healer.targetId = target.id;
        state.healingNextAtMs = nowMs + parameters.intervalMs;

        return {
            target,
            pulses: [],
            releasedTarget
        };
    }

    const pulses = [];

    while (
        state.healingNextAtMs !== null &&
        nowMs >= state.healingNextAtMs
    ) {
        const pulseAtMs = state.healingNextAtMs;
        const healed = [];

        for (const ally of units) {
            if (!isAvailable(ally)) continue;
            if (ally.teamId !== healer.teamId) continue;

            const distance = getSpatialDistance(
                ally,
                target,
                laneSpacingM
            );

            if (distance > parameters.healingRadiusM + EPSILON) {
                continue;
            }

            const missingHealth = ally.maxHealth - ally.currentHealth;

            if (missingHealth <= EPSILON) continue;

            const requestedHealing =
                ally.maxHealth * parameters.healingFractionOfMaxHealth;

            const actualHealing = Math.min(
                missingHealth,
                requestedHealing
            );

            ally.currentHealth = Math.min(
                ally.maxHealth,
                ally.currentHealth + actualHealing
            );

            healed.push({
                unitId: ally.id,
                healing: actualHealing,
                currentHealth: ally.currentHealth
            });
        }

        pulses.push({
            atMs: pulseAtMs,
            targetId: target.id,
            healed
        });

        state.healingNextAtMs += parameters.intervalMs;
    }

    return {
        target,
        pulses,
        releasedTarget
    };
}

module.exports = {
    advanceEffects,
    resolveEffects,
    addEffect,
    removeEffect,
    getEffectiveAttributeValue,
    processSpikeTrail,
    pruneExpiredObstacles,
    applySpikeObstacleCrossings,
    getSpatialDistance,
    selectHealingTarget,
    updateCurandero
};
