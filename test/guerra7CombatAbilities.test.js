const test = require('node:test');
const assert = require('node:assert/strict');

const {
    createCombatUnit,
    advanceUnit
} = require('../lib/guerra7/combatEngine');

const {
    addEffect,
    resolveEffects,
    advanceEffects,
    removeEffect,
    getEffectiveAttributeValue,
    processSpikeTrail,
    pruneExpiredObstacles,
    applySpikeObstacleCrossings,
    selectHealingTarget,
    updateCurandero
} = require('../lib/guerra7/combatAbilities');

const { applyDamage } = require('../lib/guerra7/combatAttacks');

function unit(id, type, team, lane, x, direction, health) {
    return createCombatUnit({
        instanceId: id,
        unitTypeId: type,
        teamId: team,
        laneIndex: lane,
        x,
        direction,
        currentHealth: health
    });
}

test('Guerra 7: los efectos utilizan prioridad inicial 3 y duración base de cinco segundos', () => {
    const warrior = unit('w', 'warrior', 'red', 0, 1, 1);

    const result = addEffect(warrior, {
        id: 'slow',
        type: 'slow',
        attribute: 'speedMps',
        operation: 'multiply',
        value: 0.75
    }, 1000);

    assert.equal(result.effect.priority, 3);
    assert.equal(result.effect.startedAtMs, 1000);
    assert.equal(result.effect.expiresAtMs, 6000);
});

test('Guerra 7: dos efectos compatibles de igual prioridad se acumulan', () => {
    const warrior = unit('w', 'warrior', 'red', 0, 1, 1);

    addEffect(warrior, {
        id: 'slow-a',
        type: 'slow',
        attribute: 'speedMps',
        operation: 'multiply',
        value: 0.75,
        priority: 3
    }, 0);

    addEffect(warrior, {
        id: 'slow-b',
        type: 'slow',
        attribute: 'speedMps',
        operation: 'multiply',
        value: 0.75,
        priority: 3
    }, 100);

    assert.equal(
        getEffectiveAttributeValue(warrior, 'speedMps', 1),
        0.5625
    );

    assert.equal(resolveEffects(warrior).effective.length, 2);
});

test('Guerra 7: la prioridad superior prevalece sin eliminar el efecto inferior', () => {
    const warrior = unit('w', 'warrior', 'red', 0, 1, 1);

    addEffect(warrior, {
        id: 'slow-normal',
        type: 'slow',
        attribute: 'speedMps',
        operation: 'multiply',
        value: 0.75,
        priority: 3
    }, 0);

    addEffect(warrior, {
        id: 'slow-priority',
        type: 'slow',
        attribute: 'speedMps',
        operation: 'multiply',
        value: 0.5,
        priority: 5
    }, 0);

    let resolution = resolveEffects(warrior);

    assert.equal(resolution.effective.length, 1);
    assert.equal(resolution.suppressed.length, 1);
    assert.equal(
        getEffectiveAttributeValue(warrior, 'speedMps', 1),
        0.5
    );

    assert.equal(removeEffect(warrior, 'slow-priority'), true);

    assert.equal(
        getEffectiveAttributeValue(warrior, 'speedMps', 1),
        0.75
    );
});

test('Guerra 7: dos efectos incompatibles se anulan incluso con distinta prioridad', () => {
    const warrior = unit('w', 'warrior', 'red', 0, 1, 1);

    addEffect(warrior, {
        id: 'effect-a',
        type: 'speed-modifier',
        attribute: 'speedMps',
        operation: 'multiply',
        value: 0.5,
        priority: 3,
        compatibility: 'incompatible'
    }, 0);

    addEffect(warrior, {
        id: 'effect-b',
        type: 'speed-modifier',
        attribute: 'speedMps',
        operation: 'multiply',
        value: 2,
        priority: 50
    }, 0);

    const resolution = resolveEffects(warrior);

    assert.deepEqual(
        new Set(resolution.cancelled),
        new Set(['effect-a', 'effect-b'])
    );

    assert.equal(
        getEffectiveAttributeValue(warrior, 'speedMps', 1),
        1
    );
});

test('Guerra 7: los efectos terminan automáticamente al expirar', () => {
    const warrior = unit('w', 'warrior', 'red', 0, 1, 1);

    addEffect(warrior, {
        id: 'temporary-slow',
        type: 'slow',
        attribute: 'speedMps',
        operation: 'multiply',
        value: 0.5,
        durationMs: 1000
    }, 2000);

    assert.equal(
        getEffectiveAttributeValue(warrior, 'speedMps', 1, 2999),
        0.5
    );

    assert.deepEqual(advanceEffects(warrior, 3000), ['temporary-slow']);

    assert.equal(
        getEffectiveAttributeValue(warrior, 'speedMps', 1, 3000),
        1
    );
});

test('Guerra 7: permite eliminar efectos antes de su expiración', () => {
    const warrior = unit('w', 'warrior', 'red', 0, 1, 1);

    addEffect(warrior, {
        id: 'removable',
        type: 'slow',
        attribute: 'speedMps',
        operation: 'multiply',
        value: 0.25,
        durationMs: 10000
    }, 0);

    assert.equal(removeEffect(warrior, 'removable'), true);
    assert.equal(removeEffect(warrior, 'removable'), false);

    assert.equal(
        getEffectiveAttributeValue(warrior, 'speedMps', 1),
        1
    );
});

test('Guerra 7: la velocidad nunca puede ser negativa', () => {
    const warrior = unit('w', 'warrior', 'red', 0, 1, 1);

    addEffect(warrior, {
        id: 'negative-speed',
        type: 'speed-reduction',
        attribute: 'speedMps',
        operation: 'add',
        value: -10,
        durationMs: null
    }, 0);

    assert.equal(
        getEffectiveAttributeValue(warrior, 'speedMps', 1),
        0
    );

    const result = advanceUnit(warrior, 1000);

    assert.equal(result.movedSteps, 0);
    assert.equal(warrior.x, 1);
});

test('Guerra 7: los modificadores temporales afectan al movimiento real', () => {
    const warrior = unit('w', 'warrior', 'red', 0, 1, 1);

    addEffect(warrior, {
        id: 'slow',
        type: 'slow',
        attribute: 'speedMps',
        operation: 'multiply',
        value: 0.5,
        durationMs: 5000
    }, 0);

    const result = advanceUnit(warrior, 100, {
        nowMs: 100
    });

    assert.equal(result.movedDistanceM, 0.05);
    assert.equal(warrior.x, 1.05);
});

test('Guerra 7: el escudero con clavos genera un conjunto cada medio metro', () => {
    const spiked = unit('spiked', 'spiked_squire', 'red', 0, 1, 1);
    let nextId = 0;

    const obstacles = processSpikeTrail(spiked, {
        previousX: 1,
        currentX: 2,
        nowMs: 1000,
        idFactory: () => `spike-${++nextId}`
    });

    assert.equal(obstacles.length, 2);
    assert.equal(obstacles[0].x, 1.5);
    assert.equal(obstacles[1].x, 2);
    assert.equal(obstacles[0].expiresAtMs, 21000);
    assert.equal(obstacles[0].slowMultiplier, 0.75);
    assert.equal(obstacles[0].slowDurationMs, 1000);

    const stationary = processSpikeTrail(spiked, {
        previousX: 2,
        currentX: 2,
        nowMs: 2000,
        idFactory: () => `unused-${++nextId}`
    });

    assert.equal(stationary.length, 0);
});

test('Guerra 7: los clavos ralentizan al enemigo y sus efectos se acumulan', () => {
    const enemy = unit('enemy', 'warrior', 'blue', 0, 1, 1);

    const obstacles = [
        {
            id: 'spike-1',
            ownerTeamId: 'red',
            sourceUnitId: 'spiked',
            laneIndex: 0,
            x: 1.5,
            expiresAtMs: 20000,
            slowMultiplier: 0.75,
            slowDurationMs: 1000,
            priority: 3
        },
        {
            id: 'spike-2',
            ownerTeamId: 'red',
            sourceUnitId: 'spiked',
            laneIndex: 0,
            x: 2,
            expiresAtMs: 20000,
            slowMultiplier: 0.75,
            slowDurationMs: 1000,
            priority: 3
        }
    ];

    const applied = applySpikeObstacleCrossings(enemy, {
        previousX: 1,
        currentX: 2.1,
        obstacles,
        nowMs: 1000
    });

    assert.equal(applied.length, 2);

    assert.equal(
        getEffectiveAttributeValue(enemy, 'speedMps', 1),
        0.5625
    );

    assert.equal(
        applySpikeObstacleCrossings(enemy, {
            previousX: 1,
            currentX: 2.1,
            obstacles,
            nowMs: 1000
        }).length,
        0
    );
});

test('Guerra 7: los clavos no ralentizan aliados ni obstáculos caducados', () => {
    const ally = unit('ally', 'warrior', 'red', 0, 1, 1);

    const obstacles = [
        {
            id: 'friendly',
            ownerTeamId: 'red',
            laneIndex: 0,
            x: 1.5,
            expiresAtMs: 10000,
            slowMultiplier: 0.75,
            slowDurationMs: 1000
        },
        {
            id: 'expired',
            ownerTeamId: 'blue',
            laneIndex: 0,
            x: 2,
            expiresAtMs: 500,
            slowMultiplier: 0.75,
            slowDurationMs: 1000
        }
    ];

    const applied = applySpikeObstacleCrossings(ally, {
        previousX: 1,
        currentX: 2,
        obstacles,
        nowMs: 1000
    });

    assert.equal(applied.length, 0);
    assert.equal(
        getEffectiveAttributeValue(ally, 'speedMps', 1),
        1
    );

    assert.equal(pruneExpiredObstacles(obstacles, 1000).length, 1);
});

test('Guerra 7: el curandero selecciona al aliado herido más cercano', () => {
    const healer = unit('healer', 'healer', 'red', 0, 1, 1);
    const near = unit('near', 'warrior', 'red', 0, 2, 1, 20);
    const far = unit('far', 'warrior', 'red', 1, 2, 1, 10);

    assert.equal(
        selectHealingTarget(healer, [healer, near, far], {
            laneSpacingM: 2
        }).id,
        'near'
    );
});

test('Guerra 7: el curandero desempata priorizando mayor vida pendiente de recuperar', () => {
    const healer = unit('healer', 'healer', 'red', 0, 1, 1);
    const lessMissing = unit('a', 'warrior', 'red', 0, 2, 1, 45);
    const moreMissing = unit('b', 'warrior', 'red', 0, 2, 1, 20);

    assert.equal(
        selectHealingTarget(healer, [healer, lessMissing, moreMissing], {
            laneSpacingM: 1
        }).id,
        'b'
    );
});

test('Guerra 7: el curandero resuelve aleatoriamente los empates restantes', () => {
    const healer = unit('healer', 'healer', 'red', 0, 1, 1);
    const first = unit('first', 'warrior', 'red', 0, 2, 1, 20);
    const second = unit('second', 'warrior', 'red', 0, 2, 1, 20);

    assert.equal(
        selectHealingTarget(healer, [healer, first, second], {
            laneSpacingM: 1,
            randomFn: () => 0
        }).id,
        'first'
    );
});

test('Guerra 7: la curación se produce cada tres segundos y alcanza otras franjas', () => {
    const healer = unit('healer', 'healer', 'red', 0, 1, 1);
    const target = unit('target', 'warrior', 'red', 0, 2, 1, 20);
    const adjacent = unit('adjacent', 'warrior', 'red', 1, 2.5, 1, 20);
    const distant = unit('distant', 'warrior', 'red', 2, 3, 1, 20);

    const first = updateCurandero(healer, [
        healer, target, adjacent, distant
    ], {
        nowMs: 0,
        laneSpacingM: 1
    });

    assert.equal(first.target.id, 'target');
    assert.equal(first.pulses.length, 0);

    const before = updateCurandero(healer, [
        healer, target, adjacent, distant
    ], {
        nowMs: 2999,
        laneSpacingM: 1
    });

    assert.equal(before.pulses.length, 0);

    const healed = updateCurandero(healer, [
        healer, target, adjacent, distant
    ], {
        nowMs: 3000,
        laneSpacingM: 1
    });

    assert.equal(healed.pulses.length, 1);
    assert.equal(healed.pulses[0].healed.length, 2);
    assert.equal(target.currentHealth, 25);
    assert.equal(adjacent.currentHealth, 25);
    assert.equal(distant.currentHealth, 20);
});

test('Guerra 7: el curandero conserva el objetivo hasta que deja de estar disponible', () => {
    const healer = unit('healer', 'healer', 'red', 0, 1, 1);
    const first = unit('first', 'warrior', 'red', 0, 2, 1, 20);
    const second = unit('second', 'warrior', 'red', 0, 3, 1, 10);

    updateCurandero(healer, [healer, first, second], {
        nowMs: 0,
        laneSpacingM: 1
    });

    assert.equal(healer.targetId, 'first');

    first.teamId = 'blue';

    const result = updateCurandero(healer, [healer, first, second], {
        nowMs: 1000,
        laneSpacingM: 1
    });

    assert.equal(result.releasedTarget, true);
    assert.equal(result.target.id, 'second');
    assert.equal(healer.targetId, 'second');
});

test('Guerra 7: la curación nunca supera la vida máxima', () => {
    const healer = unit('healer', 'healer', 'red', 0, 1, 1);
    const target = unit('target', 'warrior', 'red', 0, 2, 1, 49);

    updateCurandero(healer, [healer, target], {
        nowMs: 0,
        laneSpacingM: 1
    });

    updateCurandero(healer, [healer, target], {
        nowMs: 3000,
        laneSpacingM: 1
    });

    assert.equal(target.currentHealth, 50);
});

test('Guerra 7: los efectos activos modifican el daño recibido', () => {
    const target = unit('target', 'shield_archer', 'blue', 0, 2, -1);

    addEffect(target, {
        id: 'damage-half',
        type: 'damage-reduction',
        attribute: 'damageTakenMultiplier',
        operation: 'multiply',
        value: 0.5,
        durationMs: null
    }, 0);

    const result = applyDamage(target, 17, {
        sourceTeamId: 'red'
    });

    // Escudo pasivo: 0,8. Efecto activo: 0,5.
    assert.equal(result.damage, 6.8);
    assert.equal(target.currentHealth, 33.2);
});
