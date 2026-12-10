'use strict';

const {
    RULES,
    getUnitDefinition
} = require('./combatConfig');

const {
    getEffectiveAttributeValue
} = require('./combatAbilities');

const STEP_M = RULES.battlefield.movementStepM;
const MELEE_REACH_BEHIND_M = Number(RULES.battlefield.meleeReachBehindM) || 0;
const LANE_LENGTH_M = RULES.battlefield.laneLengthM;
const LANE_COUNT = RULES.battlefield.laneCount;
const RANGE_TOLERANCE_M = RULES.battlefield.rangeToleranceM;

const EPSILON = 1e-9;
const POSITION_EPSILON = 1e-7;

function assertFiniteNumber(value, name) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new TypeError(`${name} debe ser un número finito.`);
    }
}

function roundMeters(value) {
    return Math.round(value * 1e9) / 1e9;
}

function isPositionAligned(value) {
    const snapped = Math.round(value / STEP_M) * STEP_M;
    return Math.abs(value - snapped) <= POSITION_EPSILON;
}

function isUnitAvailable(unit) {
    return Boolean(
        unit &&
        unit.status === 'active' &&
        unit.available !== false &&
        Number.isFinite(unit.currentHealth) &&
        unit.currentHealth > 0
    );
}

/**
 * Crea una instancia independiente de una unidad del catálogo.
 *
 * x: posición en metros. 0 es el frente izquierdo y 12 el derecho.
 * direction: 1 avanza hacia la derecha; -1 hacia la izquierda.
 */
function createCombatUnit({
    instanceId,
    unitTypeId,
    teamId,
    laneIndex,
    x,
    direction,
    currentHealth
}) {
    if (typeof instanceId !== 'string' || !instanceId.trim()) {
        throw new TypeError('instanceId es obligatorio.');
    }

    if (typeof teamId !== 'string' || !teamId.trim()) {
        throw new TypeError('teamId es obligatorio.');
    }

    if (!Number.isInteger(laneIndex) || laneIndex < 0 || laneIndex >= LANE_COUNT) {
        throw new RangeError(`laneIndex debe estar entre 0 y ${LANE_COUNT - 1}.`);
    }

    assertFiniteNumber(x, 'x');

    if (x < 0 || x > LANE_LENGTH_M) {
        throw new RangeError('La posición está fuera de la franja.');
    }

    if (!isPositionAligned(x)) {
        throw new RangeError(`La posición debe ser múltiplo de ${STEP_M} metros.`);
    }

    if (direction !== 1 && direction !== -1) {
        throw new RangeError('direction debe ser 1 o -1.');
    }

    const definition = getUnitDefinition(unitTypeId);
    const health = currentHealth === undefined
        ? definition.health
        : currentHealth;

    assertFiniteNumber(health, 'currentHealth');

    if (health <= 0 || health > definition.health) {
        throw new RangeError('La vida inicial está fuera de los límites de la unidad.');
    }

    return {
        id: instanceId,
        unitTypeId,
        teamId,
        laneIndex,
        direction,

        x: roundMeters(x),

        maxHealth: definition.health,
        currentHealth: health,

        damage: definition.damage,
        speedMps: definition.speedMps,

        attack: definition.attack
            ? { ...definition.attack }
            : null,

        capabilities: {
            ...definition.capabilities
        },

        abilities: definition.abilities.map(ability => ({
            ...ability,
            parameters: { ...ability.parameters }
        })),

        activeEffects: [],
        abilityState: {},
        triggeredObstacleIds: [],

        targetId: null,

        attackCooldownRemainingMs: 0,
        conversionCooldownRemainingMs: 0,

        movementRemainderM: 0,

        available: true,
        status: 'active'
    };
}

/**
 * Devuelve los objetivos válidos actualmente dentro del alcance.
 * Los enemigos se buscan únicamente hacia el frente de la unidad.
 */
function getEligibleTargets(attacker, units) {
    if (!attacker || !Array.isArray(units)) {
        throw new TypeError('Atacante y colección de unidades no válidos.');
    }

    if (
        !isUnitAvailable(attacker) ||
        !attacker.attack ||
        attacker.capabilities.selectsEnemyTargets === false
    ) {
        return [];
    }

    const maximumDistance = attacker.attack.rangeM + RANGE_TOLERANCE_M;
    const minimumDistance = attacker.attack.mode === 'melee' ? -MELEE_REACH_BEHIND_M : 0;

    return units.filter(target => {
        if (!isUnitAvailable(target)) return false;
        if (target.id === attacker.id) return false;
        if (target.teamId === attacker.teamId) return false;
        if (target.laneIndex !== attacker.laneIndex) return false;
        if (target.capabilities.canBeAttacked === false) return false;

        const forwardDistance = (target.x - attacker.x) * attacker.direction;

        return (
            forwardDistance >= minimumDistance - EPSILON &&
            forwardDistance <= maximumDistance + EPSILON
        );
    });
}

// Corredor: no ataca y atraviesa a los enemigos (liebre, paloma).
function isRunnerUnit(unit) {
    return Boolean(unit?.capabilities) &&
        unit.capabilities.canAttack === false &&
        unit.capabilities.passesThroughEnemyUnits === true;
}

/**
 * Prioridad:
 * 0. Los cazadores de corredores prefieren corredores.
 * 1. Menor distancia.
 * 2. Mayor vida restante.
 * 3. Aleatorio entre los candidatos restantes.
 */
function selectTarget(attacker, units, randomFn = Math.random) {
    if (typeof randomFn !== 'function') {
        throw new TypeError('randomFn debe ser una función.');
    }

    let candidates = getEligibleTargets(attacker, units);

    if (candidates.length === 0) {
        return null;
    }

    // Cazadores de corredores (halcón, trampero): si hay alguno a tiro, va
    // primero a por él.
    if (attacker.capabilities?.targetPriority === 'runners') {
        const runners = candidates.filter(isRunnerUnit);
        if (runners.length) candidates = runners;
    }

    const ranked = candidates.map(unit => ({
        unit,
        distance: (unit.x - attacker.x) * attacker.direction
    }));

    const nearestDistance = Math.min(
        ...ranked.map(candidate => candidate.distance)
    );

    const nearest = ranked.filter(candidate =>
        Math.abs(candidate.distance - nearestDistance) <= POSITION_EPSILON
    );

    const greatestHealth = Math.max(
        ...nearest.map(candidate => candidate.unit.currentHealth)
    );

    const tied = nearest.filter(candidate =>
        Math.abs(candidate.unit.currentHealth - greatestHealth) <= EPSILON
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

    const boundedValue = Math.min(randomValue, 1 - Number.EPSILON);
    const index = Math.floor(boundedValue * tied.length);

    return tied[index].unit;
}

/**
 * Mantiene el objetivo bloqueado mientras siga siendo válido.
 * No cambia a un enemigo más cercano por el mero hecho de aparecer.
 */
function updateTargetLock(attacker, units, randomFn = Math.random) {
    if (!attacker || !Array.isArray(units)) {
        throw new TypeError('Atacante y colección de unidades no válidos.');
    }

    if (!isUnitAvailable(attacker) || !attacker.attack) {
        attacker.targetId = null;
        return null;
    }

    // Judas no busca un nuevo objetivo durante la espera posterior
    // a una conversión satisfactoria.
    if ((attacker.conversionCooldownRemainingMs || 0) > EPSILON) {
        attacker.targetId = null;
        return null;
    }

    if (attacker.targetId !== null) {
        const lockedTarget = units.find(unit =>
            unit.id === attacker.targetId
        );

        if (
            lockedTarget &&
            isUnitAvailable(lockedTarget) &&
            lockedTarget.teamId !== attacker.teamId &&
            lockedTarget.capabilities.canBeAttacked !== false
        ) {
            return lockedTarget;
        }

        attacker.targetId = null;
    }

    const newTarget = selectTarget(attacker, units, randomFn);

    attacker.targetId = newTarget ? newTarget.id : null;

    return newTarget;
}

/**
 * Avanza una unidad usando acumulación temporal.
 *
 * blockers contiene las demás unidades del campo de batalla.
 * Solo bloquean enemigos de la misma franja que impidan el avance.
 *
 * La distancia mínima de separación técnica entre centros es un paso
 * espacial (0,05 m), ya que el documento no define dimensiones físicas.
 */
function advanceUnit(unit, deltaMs, {
    timeScale = 1,
    blockers = [],
    nowMs
} = {}) {
    if (!unit || typeof unit !== 'object') {
        throw new TypeError('Unidad no válida.');
    }

    if (!Array.isArray(blockers)) {
        throw new TypeError('blockers debe ser un array.');
    }

    assertFiniteNumber(deltaMs, 'deltaMs');
    assertFiniteNumber(timeScale, 'timeScale');

    if (deltaMs < 0 || timeScale <= 0) {
        throw new RangeError('Tiempo y multiplicador no válidos.');
    }

    if (!isUnitAvailable(unit)) {
        return {
            movedSteps: 0,
            movedDistanceM: 0,
            blocked: false,
            reachedFront: false,
            x: unit.x
        };
    }

    assertFiniteNumber(unit.speedMps, 'speedMps');

    const effectiveSpeedMps = getEffectiveAttributeValue(
        unit,
        'speedMps',
        unit.speedMps,
        nowMs
    );

    if (effectiveSpeedMps < 0) {
        throw new RangeError('La velocidad efectiva no puede ser negativa.');
    }

    if (!isPositionAligned(unit.x)) {
        throw new Error('La posición de la unidad no está discretizada.');
    }

    if (effectiveSpeedMps === 0 || deltaMs === 0) {
        return {
            movedSteps: 0,
            movedDistanceM: 0,
            blocked: false,
            reachedFront: unit.x === (
                unit.direction === 1 ? LANE_LENGTH_M : 0
            ),
            x: unit.x
        };
    }

    const accumulatedDistance =
        unit.movementRemainderM +
        effectiveSpeedMps * (deltaMs / 1000) * timeScale;

    const availableSteps = Math.floor(
        (accumulatedDistance + EPSILON) / STEP_M
    );

    const fractionalRemainder = Math.max(
        0,
        roundMeters(accumulatedDistance - availableSteps * STEP_M)
    );

    let movedSteps = 0;
    let blocked = false;
    let reachedFront = false;

    const canBeBlockedByEnemies =
        unit.capabilities.stopsAtEnemyContact !== false &&
        unit.capabilities.passesThroughEnemyUnits !== true;

    // Enemigos que avanzan hacia esta unidad: los dos se mueven en el mismo
    // paso usando la posición anterior del otro, así que cada uno solo puede
    // cubrir la mitad del hueco (redondeando hacia arriba). Sin este límite
    // dos unidades rápidas se cruzaban y dejaban de detectarse.
    let stepLimit = availableSteps;

    if (canBeBlockedByEnemies) {
        for (const enemy of blockers) {
            if (!isUnitAvailable(enemy)) continue;
            if (enemy.id === unit.id || enemy.teamId === unit.teamId) continue;
            if (enemy.laneIndex !== unit.laneIndex) continue;
            if (enemy.capabilities?.blocksEnemyAdvance === false) continue;
            if (enemy.direction !== -unit.direction) continue;

            const gapSteps = Math.round(
                ((enemy.x - unit.x) * unit.direction) / STEP_M
            );

            if (gapSteps < 1) continue;

            stepLimit = Math.min(stepLimit, Math.ceil((gapSteps - 1) / 2));
        }
    }

    if (stepLimit < availableSteps) blocked = true;

    for (let step = 0; step < Math.min(availableSteps, stepLimit); step += 1) {
        const nextX = roundMeters(unit.x + unit.direction * STEP_M);

        if (nextX < -EPSILON || nextX > LANE_LENGTH_M + EPSILON) {
            unit.x = unit.direction === 1 ? LANE_LENGTH_M : 0;
            reachedFront = true;
            break;
        }

        if (canBeBlockedByEnemies) {
            const collision = blockers.some(enemy => {
                if (!isUnitAvailable(enemy)) return false;
                if (enemy.id === unit.id) return false;
                if (enemy.teamId === unit.teamId) return false;
                if (enemy.laneIndex !== unit.laneIndex) return false;

                if (enemy.capabilities.blocksEnemyAdvance === false) {
                    return false;
                }

                const gap = (enemy.x - unit.x) * unit.direction;

                return gap >= -EPSILON && gap <= STEP_M + EPSILON;
            });

            if (collision) {
                blocked = true;
                break;
            }
        }

        unit.x = Math.max(0, Math.min(LANE_LENGTH_M, nextX));
        movedSteps += 1;

        if (
            (unit.direction === 1 && unit.x >= LANE_LENGTH_M) ||
            (unit.direction === -1 && unit.x <= 0)
        ) {
            reachedFront = true;
            break;
        }
    }

    // Los pasos bloqueados no se acumulan como movimiento pendiente.
    // Solo se conserva la fracción inferior a un incremento espacial.
    unit.movementRemainderM = fractionalRemainder;

    return {
        movedSteps,
        movedDistanceM: roundMeters(movedSteps * STEP_M),
        blocked,
        reachedFront,
        x: unit.x
    };
}

module.exports = {
    isRunnerUnit,
    STEP_M,
    MELEE_REACH_BEHIND_M,
    LANE_LENGTH_M,
    LANE_COUNT,
    RANGE_TOLERANCE_M,

    createCombatUnit,
    isUnitAvailable,
    getEligibleTargets,
    selectTarget,
    updateTargetLock,
    advanceUnit
};
