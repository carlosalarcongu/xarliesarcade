const test = require('node:test');
const assert = require('node:assert/strict');

const {
    STEP_M,
    LANE_LENGTH_M,
    LANE_COUNT,
    createCombatUnit,
    isUnitAvailable,
    getEligibleTargets,
    selectTarget,
    updateTargetLock,
    advanceUnit
} = require('../lib/guerra7/combatEngine');

function unit(id, unitTypeId, teamId, laneIndex, x, direction, currentHealth) {
    return createCombatUnit({
        instanceId: id,
        unitTypeId,
        teamId,
        laneIndex,
        x,
        direction,
        currentHealth
    });
}

test('Guerra 7: el campo de batalla tiene ocho franjas de doce metros', () => {
    assert.equal(LANE_COUNT, 4);
    assert.equal(LANE_LENGTH_M, 12);
    assert.equal(STEP_M, 0.05);
});

test('Guerra 7: crea unidades con posición, dirección y vida válidas', () => {
    const warrior = unit('w1', 'warrior', 'red', 0, 1, 1);

    assert.equal(warrior.x, 1);
    assert.equal(warrior.direction, 1);
    assert.equal(warrior.currentHealth, 50);
    assert.equal(warrior.maxHealth, 50);
    assert.equal(warrior.targetId, null);
    assert.equal(isUnitAvailable(warrior), true);

    assert.throws(
        () => unit('bad', 'warrior', 'red', 8, 1, 1),
        RangeError
    );

    assert.throws(
        () => unit('bad', 'warrior', 'red', 0, 1.03, 1),
        RangeError
    );

    assert.throws(
        () => unit('bad', 'warrior', 'red', 0, 1, 0),
        RangeError
    );
});

test('Guerra 7: una unidad avanza en incrementos exactos de 0,05 metros', () => {
    const warrior = unit('w1', 'warrior', 'red', 0, 1, 1);

    const result = advanceUnit(warrior, 50);

    assert.equal(result.movedSteps, 1);
    assert.equal(result.movedDistanceM, 0.05);
    assert.equal(warrior.x, 1.05);
    assert.equal(warrior.x / STEP_M, 21);
});

test('Guerra 7: la acumulación temporal evita perder incrementos parciales', () => {
    const warrior = unit('w1', 'warrior', 'red', 0, 1, 1);

    const first = advanceUnit(warrior, 25);
    assert.equal(first.movedSteps, 0);
    assert.equal(warrior.x, 1);

    const second = advanceUnit(warrior, 25);
    assert.equal(second.movedSteps, 1);
    assert.equal(warrior.x, 1.05);
});

test('Guerra 7: las velocidades especiales respetan sus incrementos', () => {
    const heavy = unit('heavy', 'heavy_squire', 'red', 0, 1, 1);
    const hare = unit('hare', 'hare', 'red', 1, 1, 1);

    assert.equal(advanceUnit(heavy, 250).movedDistanceM, 0.05);
    assert.equal(advanceUnit(hare, 100).movedDistanceM, 0.3);

    assert.equal(heavy.x, 1.05);
    assert.equal(hare.x, 1.3);
});

test('Guerra 7: la velocidad cero detiene el movimiento sin dañar la unidad', () => {
    const warrior = unit('w1', 'warrior', 'red', 0, 1, 1);
    warrior.speedMps = 0;

    const result = advanceUnit(warrior, 1000);

    assert.equal(result.movedSteps, 0);
    assert.equal(result.x, 1);
    assert.equal(warrior.currentHealth, 50);
    assert.equal(isUnitAvailable(warrior), true);
});

test('Guerra 7: la aceleración afecta proporcionalmente al movimiento', () => {
    const normal = unit('normal', 'warrior', 'red', 0, 1, 1);
    const accelerated = unit('fast', 'warrior', 'red', 1, 1, 1);

    advanceUnit(normal, 100, { timeScale: 1 });
    advanceUnit(accelerated, 100, { timeScale: 2 });

    assert.equal(normal.x, 1.1);
    assert.equal(accelerated.x, 1.2);
});

test('Guerra 7: el movimiento no supera los límites del campo', () => {
    const left = unit('left', 'warrior', 'red', 0, 11.95, 1);
    const right = unit('right', 'warrior', 'blue', 1, 0.05, -1);

    const leftResult = advanceUnit(left, 100);
    const rightResult = advanceUnit(right, 100);

    assert.equal(left.x, 12);
    assert.equal(right.x, 0);
    assert.equal(leftResult.reachedFront, true);
    assert.equal(rightResult.reachedFront, true);
});

test('Guerra 7: los aliados no bloquean el movimiento', () => {
    const moving = unit('moving', 'warrior', 'red', 0, 1, 1);
    const ally = unit('ally', 'squire', 'red', 0, 1.05, 1);

    const result = advanceUnit(moving, 50, {
        blockers: [ally]
    });

    assert.equal(result.movedSteps, 1);
    assert.equal(moving.x, 1.05);
});

test('Guerra 7: los enemigos bloquean el movimiento en la misma franja', () => {
    const moving = unit('moving', 'warrior', 'red', 0, 1, 1);
    const enemy = unit('enemy', 'squire', 'blue', 0, 1.05, -1);

    const result = advanceUnit(moving, 50, {
        blockers: [enemy]
    });

    assert.equal(result.blocked, true);
    assert.equal(result.movedSteps, 0);
    assert.equal(moving.x, 1);
});

test('Guerra 7: unidades de otras franjas no provocan colisiones', () => {
    const moving = unit('moving', 'warrior', 'red', 0, 1, 1);
    const enemy = unit('enemy', 'squire', 'blue', 1, 1.05, -1);

    const result = advanceUnit(moving, 50, {
        blockers: [enemy]
    });

    assert.equal(result.blocked, false);
    assert.equal(moving.x, 1.05);
});

test('Guerra 7: liebres y palomas atraviesan unidades enemigas', () => {
    const hare = unit('hare', 'hare', 'red', 0, 1, 1);
    const dove = unit('dove', 'dove', 'red', 1, 1, 1);

    const enemy1 = unit('enemy1', 'squire', 'blue', 0, 1.05, -1);
    const enemy2 = unit('enemy2', 'squire', 'blue', 1, 1.05, -1);

    const hareResult = advanceUnit(hare, 50, {
        blockers: [enemy1]
    });

    const doveResult = advanceUnit(dove, 50, {
        blockers: [enemy2]
    });

    assert.equal(hareResult.blocked, false);
    assert.equal(doveResult.blocked, false);
    assert.equal(hare.x, 1.15);
    assert.equal(dove.x, 1.15);
});

test('Guerra 7: una unidad que no bloquea permite el paso enemigo', () => {
    const moving = unit('moving', 'warrior', 'red', 0, 1, 1);
    const enemy = unit('enemy', 'hare', 'blue', 0, 1.05, -1);

    const result = advanceUnit(moving, 50, {
        blockers: [enemy]
    });

    assert.equal(result.blocked, false);
    assert.equal(moving.x, 1.05);
});

test('Guerra 7: el arquero encuentra enemigos dentro de su alcance y tolerancia', () => {
    const archer = unit('archer', 'archer', 'red', 0, 1, 1);
    // Alcance 4 m (+0,05 de tolerancia) desde x = 1.
    const inRange = unit('in', 'warrior', 'blue', 0, 5.05, -1);
    const outOfRange = unit('out', 'warrior', 'blue', 0, 5.1, -1);
    const otherLane = unit('other', 'warrior', 'blue', 1, 2, -1);
    const ally = unit('ally', 'warrior', 'red', 0, 2, 1);

    const eligible = getEligibleTargets(archer, [
        inRange,
        outOfRange,
        otherLane,
        ally
    ]);

    assert.deepEqual(eligible.map(target => target.id), ['in']);
});

test('Guerra 7: el guerrero necesita contacto para seleccionar un objetivo', () => {
    const warrior = unit('warrior', 'warrior', 'red', 0, 1, 1);
    const near = unit('near', 'squire', 'blue', 0, 1.05, -1);
    const far = unit('far', 'squire', 'blue', 0, 1.1, -1);

    assert.deepEqual(
        getEligibleTargets(warrior, [near, far]).map(target => target.id),
        ['near']
    );
});

test('Guerra 7: selecciona primero al enemigo más cercano', () => {
    const archer = unit('archer', 'archer', 'red', 0, 1, 1);
    const far = unit('far', 'warrior', 'blue', 0, 3, -1);
    const near = unit('near', 'warrior', 'blue', 0, 2, -1);

    assert.equal(
        selectTarget(archer, [far, near]).id,
        'near'
    );
});

test('Guerra 7: desempata por mayor vida restante', () => {
    const archer = unit('archer', 'archer', 'red', 0, 1, 1);
    const weaker = unit('weaker', 'warrior', 'blue', 0, 2, -1, 20);
    const stronger = unit('stronger', 'warrior', 'blue', 0, 2, -1, 40);

    assert.equal(
        selectTarget(archer, [weaker, stronger]).id,
        'stronger'
    );
});

test('Guerra 7: resuelve aleatoriamente los empates restantes', () => {
    const archer = unit('archer', 'archer', 'red', 0, 1, 1);
    const first = unit('first', 'warrior', 'blue', 0, 2, -1, 40);
    const second = unit('second', 'warrior', 'blue', 0, 2, -1, 40);

    assert.equal(
        selectTarget(archer, [first, second], () => 0).id,
        'first'
    );

    assert.equal(
        selectTarget(archer, [first, second], () => 0.99).id,
        'second'
    );
});

test('Guerra 7: conserva el objetivo aunque aparezca un enemigo más cercano', () => {
    const archer = unit('archer', 'archer', 'red', 0, 1, 1);
    const original = unit('original', 'warrior', 'blue', 0, 3, -1);
    const closer = unit('closer', 'warrior', 'blue', 0, 2, -1);

    archer.targetId = 'original';

    const target = updateTargetLock(
        archer,
        [archer, original, closer]
    );

    assert.equal(target.id, 'original');
    assert.equal(archer.targetId, 'original');
});

test('Guerra 7: libera el objetivo muerto y selecciona otro válido', () => {
    const archer = unit('archer', 'archer', 'red', 0, 1, 1);
    const dead = unit('dead', 'warrior', 'blue', 0, 2, -1);
    const next = unit('next', 'warrior', 'blue', 0, 2.5, -1);

    archer.targetId = 'dead';
    dead.currentHealth = 0;

    const target = updateTargetLock(archer, [archer, dead, next]);

    assert.equal(target.id, 'next');
    assert.equal(archer.targetId, 'next');
});

test('Guerra 7: libera el objetivo cuando cambia de bando o deja de estar disponible', () => {
    const archer = unit('archer', 'archer', 'red', 0, 1, 1);
    const converted = unit('converted', 'warrior', 'blue', 0, 2, -1);
    const next = unit('next', 'warrior', 'blue', 0, 2.5, -1);

    archer.targetId = 'converted';
    converted.teamId = 'red';

    let target = updateTargetLock(archer, [archer, converted, next]);
    assert.equal(target.id, 'next');

    next.available = false;
    target = updateTargetLock(archer, [archer, converted, next]);
    assert.equal(target, null);
    assert.equal(archer.targetId, null);
});

test('Guerra 7: las unidades sin ataque no seleccionan objetivos', () => {
    const squire = unit('squire', 'squire', 'red', 0, 1, 1);
    const enemy = unit('enemy', 'warrior', 'blue', 0, 1.05, -1);

    assert.equal(selectTarget(squire, [enemy]), null);
    assert.equal(updateTargetLock(squire, [enemy]), null);
    assert.equal(squire.targetId, null);
});
