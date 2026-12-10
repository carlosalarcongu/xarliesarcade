const test = require('node:test');
const assert = require('node:assert/strict');

const {
    createCombatUnit,
    updateTargetLock
} = require('../lib/guerra7/combatEngine');

const {
    advanceCombatTimers,
    applyDamage,
    performMeleeAttack,
    createProjectile,
    advanceProjectiles
} = require('../lib/guerra7/combatAttacks');

function unit(id, type, team, x, direction, lane = 0, health) {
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

test('Guerra 7: el guerrero inflige 17 puntos de daño y activa su recarga', () => {
    const attacker = unit('attacker', 'warrior', 'red', 1, 1);
    const target = unit('target', 'warrior', 'blue', 1.05, -1);

    attacker.targetId = target.id;

    const result = performMeleeAttack(attacker, [attacker, target]);

    assert.equal(result.attacked, true);
    assert.equal(result.damage, 17);
    assert.equal(target.currentHealth, 33);
    assert.equal(attacker.attackCooldownRemainingMs, 1000);
});

test('Guerra 7: el ataque cuerpo a cuerpo respeta la recarga', () => {
    const attacker = unit('attacker', 'warrior', 'red', 1, 1);
    const target = unit('target', 'warrior', 'blue', 1.05, -1);

    attacker.targetId = target.id;
    attacker.attackCooldownRemainingMs = 500;

    const result = performMeleeAttack(attacker, [attacker, target]);

    assert.equal(result.attacked, false);
    assert.equal(result.reason, 'cooldown');
    assert.equal(target.currentHealth, 50);

    advanceCombatTimers(attacker, 500);

    assert.equal(
        performMeleeAttack(attacker, [attacker, target]).attacked,
        true
    );
});

test('Guerra 7: no existe daño entre aliados', () => {
    const attacker = unit('attacker', 'warrior', 'red', 1, 1);
    const ally = unit('ally', 'warrior', 'red', 1.05, 1);

    assert.equal(
        applyDamage(ally, 17, { sourceTeamId: 'red' }).reason,
        'friendly_fire_blocked'
    );

    attacker.targetId = ally.id;

    const result = performMeleeAttack(attacker, [attacker, ally]);

    assert.equal(result.attacked, false);
    assert.equal(ally.currentHealth, 50);
});

test('Guerra 7: una unidad derrotada deja de estar disponible', () => {
    const target = unit('target', 'warrior', 'blue', 2, -1);

    const result = applyDamage(target, 50, {
        sourceTeamId: 'red'
    });

    assert.equal(result.defeated, true);
    assert.equal(target.currentHealth, 0);
    assert.equal(target.status, 'defeated');
    assert.equal(target.available, false);
});

test('Guerra 7: el arquero dispara proyectiles físicos a dos metros por segundo', () => {
    const archer = unit('archer', 'archer', 'red', 1, 1);
    const target = unit('target', 'warrior', 'blue', 4, -1);

    archer.targetId = target.id;

    const projectile = createProjectile(archer, {
        projectileId: 'arrow-1'
    });

    assert.equal(projectile.speedMps, 2);
    assert.equal(projectile.x, 1);
    assert.equal(projectile.status, 'active');

    advanceProjectiles([projectile], [archer, target], 250);

    assert.equal(projectile.x, 1.5);
    assert.equal(projectile.status, 'active');
    assert.equal(target.currentHealth, 50);
});

test('Guerra 7: el proyectil solo daña a su objetivo aunque otro enemigo se cruce', () => {
    const archer = unit('archer', 'archer', 'red', 1, 1);
    const locked = unit('locked', 'warrior', 'blue', 3, -1);
    const interceptor = unit('interceptor', 'warrior', 'blue', 2, -1);

    archer.targetId = locked.id;

    const projectile = createProjectile(archer, {
        projectileId: 'arrow-intercept'
    });

    const events = advanceProjectiles(
        [projectile],
        [archer, locked, interceptor],
        1000
    );

    assert.equal(projectile.status, 'hit');
    assert.equal(projectile.hitUnitId, 'locked');
    assert.equal(locked.currentHealth, 33);
    assert.equal(interceptor.currentHealth, 50);
    assert.equal(events[0].targetUnitId, 'locked');
});

test('Guerra 7: los proyectiles ignoran aliados y pueden alcanzar al siguiente enemigo', () => {
    const archer = unit('archer', 'archer', 'red', 1, 1);
    const ally = unit('ally', 'warrior', 'red', 1.5, 1);
    const enemy = unit('enemy', 'warrior', 'blue', 2, -1);

    archer.targetId = enemy.id;

    const projectile = createProjectile(archer, {
        projectileId: 'arrow-friendly'
    });

    advanceProjectiles(
        [projectile],
        [archer, ally, enemy],
        1000
    );

    assert.equal(projectile.hitUnitId, 'enemy');
    assert.equal(ally.currentHealth, 50);
    assert.equal(enemy.currentHealth, 33);
});

test('Guerra 7: los proyectiles no afectan a otras franjas', () => {
    const archer = unit('archer', 'archer', 'red', 1, 1);
    const target = unit('target', 'warrior', 'blue', 2, -1, 1);

    archer.targetId = target.id;

    const projectile = createProjectile(archer, {
        projectileId: 'arrow-other-lane'
    });

    advanceProjectiles([projectile], [archer, target], 1000);

    assert.notEqual(projectile.status, 'hit');
    assert.equal(target.currentHealth, 50);
});

test('Guerra 7: el arquero con escudo reduce un 20% el daño recibido', () => {
    const archer = unit('archer', 'shield_archer', 'blue', 2, -1);

    const result = applyDamage(archer, 17, {
        sourceTeamId: 'red'
    });

    assert.equal(result.damage, 13.6);
    assert.equal(archer.currentHealth, 26.4);
});

test('Guerra 7: el mago genera daño secundario en un radio de un metro', () => {
    const mage = unit('mage', 'mage', 'red', 1, 1);
    const primary = unit('primary', 'warrior', 'blue', 2, -1);
    const secondary = unit('secondary', 'warrior', 'blue', 2.5, -1);
    const distant = unit('distant', 'warrior', 'blue', 3.1, -1);
    const anotherLane = unit('other-lane', 'warrior', 'blue', 2.5, -1, 1);

    mage.targetId = primary.id;

    const projectile = createProjectile(mage, {
        projectileId: 'fireball-1'
    });

    const events = advanceProjectiles(
        [projectile],
        [mage, primary, secondary, distant, anotherLane],
        500
    );

    assert.equal(primary.currentHealth, 38);
    assert.equal(secondary.currentHealth, 48.8);
    assert.equal(distant.currentHealth, 50);
    assert.equal(anotherLane.currentHealth, 50);
    assert.equal(events[0].splash.length, 1);
});

test('Guerra 7: Judas convierte al enemigo sin crear otra unidad', () => {
    const judas = unit('judas', 'judas', 'red', 1, 1);
    const target = unit('target', 'warrior', 'blue', 3, -1, 0, 20);

    target.damage = 23;
    target.speedMps = 0.7;
    target.activeEffects = [{ id: 'slow-1', type: 'slow' }];

    judas.targetId = target.id;

    const projectile = createProjectile(judas, {
        projectileId: 'judas-shot'
    });

    assert.equal(projectile.mode, 'conversion_projectile');
    assert.equal(projectile.speedMps, 2);

    const events = advanceProjectiles(
        [projectile],
        [judas, target],
        1000
    );

    assert.equal(target.teamId, 'red');
    assert.equal(target.direction, 1);
    assert.equal(target.currentHealth, 20);
    assert.equal(target.damage, 23);
    assert.equal(target.speedMps, 0.7);
    assert.deepEqual(target.activeEffects, [{ id: 'slow-1', type: 'slow' }]);

    assert.equal(projectile.status, 'hit');
    assert.equal(events[0].type, 'unit_converted');

    assert.equal(judas.targetId, null);
    assert.equal(judas.attackCooldownRemainingMs, 10000);
    assert.equal(judas.conversionCooldownRemainingMs, 10000);
});

test('Guerra 7: Judas no selecciona otro objetivo antes de diez segundos', () => {
    const judas = unit('judas', 'judas', 'red', 1, 1);
    const target1 = unit('target1', 'warrior', 'blue', 3, -1);
    const target2 = unit('target2', 'warrior', 'blue', 3.5, -1);

    judas.targetId = target1.id;
    judas.conversionCooldownRemainingMs = 10000;

    assert.equal(
        updateTargetLock(judas, [judas, target1, target2]),
        null
    );

    advanceCombatTimers(judas, 9999);

    assert.equal(
        updateTargetLock(judas, [judas, target1, target2]),
        null
    );

    advanceCombatTimers(judas, 1);

    assert.equal(
        updateTargetLock(judas, [judas, target1, target2]).id,
        'target1'
    );
});

test('Guerra 7: si su objetivo deja de ser enemigo, el proyectil cae sin dañar a nadie', () => {
    const archer = unit('archer', 'archer', 'red', 1, 1);
    const converted = unit('converted', 'warrior', 'blue', 2, -1);
    const nextEnemy = unit('next', 'warrior', 'blue', 2.5, -1);

    archer.targetId = converted.id;

    const projectile = createProjectile(archer, {
        projectileId: 'arrow-after-conversion'
    });

    // Primer tramo: aún es enemigo y el proyectil apunta a su posición.
    advanceProjectiles([projectile], [archer, converted, nextEnemy], 250);
    assert.equal(projectile.status, 'active');

    // Otra habilidad lo convierte antes del impacto.
    converted.teamId = 'red';

    const events = advanceProjectiles(
        [projectile],
        [archer, converted, nextEnemy],
        1000
    );

    assert.equal(projectile.status, 'expired');
    assert.equal(projectile.x, 2, 'cae donde vio a su objetivo');
    assert.equal(converted.currentHealth, 50);
    assert.equal(nextEnemy.currentHealth, 50);
    assert.deepEqual(events.map(event => event.type), ['projectile_expired']);
});

test('Guerra 7: si su objetivo muere en el aire, el proyectil no daña a otro', () => {
    const archer = unit('archer', 'archer', 'red', 1, 1);
    const target = unit('target', 'warrior', 'blue', 3, -1);
    const behind = unit('behind', 'warrior', 'blue', 3.2, -1);

    archer.targetId = target.id;

    const projectile = createProjectile(archer, {
        projectileId: 'arrow-expired'
    });

    advanceProjectiles([projectile], [archer, target, behind], 250);
    assert.equal(projectile.status, 'active');

    // Otro aliado lo remata mientras la flecha vuela.
    target.currentHealth = 0;
    target.status = 'dead';

    const events = advanceProjectiles([projectile], [archer, target, behind], 2000);

    assert.equal(projectile.status, 'expired');
    assert.equal(projectile.x, 3);
    assert.equal(behind.currentHealth, 50);
    assert.equal(events[0].type, 'projectile_expired');
    assert.equal(events[0].reason, 'target_lost');
});

test('Guerra 7: la recarga de lanzamiento de proyectil se puede acelerar', () => {
    const archer = unit('archer', 'archer', 'red', 1, 1);
    const target = unit('target', 'warrior', 'blue', 4, -1);

    archer.targetId = target.id;

    createProjectile(archer, { projectileId: 'arrow-speed' });

    assert.equal(archer.attackCooldownRemainingMs, 1000);

    advanceCombatTimers(archer, 250, { timeScale: 2 });

    assert.equal(archer.attackCooldownRemainingMs, 500);
});
