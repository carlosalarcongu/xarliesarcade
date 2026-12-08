'use strict';

// Fase 2 · D1 — El combate no favorece a un equipo por su orden o dirección.

const test = require('node:test');
const assert = require('node:assert/strict');

const { createCombatUnit } = require('../lib/guerra7/combatEngine');
const { resolveMeleeAttacks, performMeleeAttack } = require('../lib/guerra7/combatAttacks');
const Simulator = require('../lib/guerra7/combatSimulator');
const { UNITS } = require('../lib/guerra7/combatConfig');

function pair(unitTypeId) {
    const left = createCombatUnit({
        instanceId: 'left',
        unitTypeId,
        teamId: 'left',
        laneIndex: 0,
        x: 6,
        direction: 1
    });

    const right = createCombatUnit({
        instanceId: 'right',
        unitTypeId,
        teamId: 'right',
        laneIndex: 0,
        x: 6,
        direction: -1
    });

    left.targetId = right.id;
    right.targetId = left.id;

    return [left, right];
}

test('dos guerreros con maza que se golpean a la vez caen los dos', () => {
    // 34 de daño contra 30 de vida: en secuencia, el primero ganaba siempre.
    const [left, right] = pair('mace_warrior');

    const results = resolveMeleeAttacks([left, right], [left, right]);

    assert.equal(results.length, 2);
    assert.ok(results.every(result => result.attacked && result.defeated));
    assert.equal(left.currentHealth, 0);
    assert.equal(right.currentHealth, 0);
});

test('el resultado simultáneo no depende del orden de los atacantes', () => {
    const [a1, b1] = pair('warrior');
    const [a2, b2] = pair('warrior');

    resolveMeleeAttacks([a1, b1], [a1, b1]);
    resolveMeleeAttacks([b2, a2], [a2, b2]);

    assert.equal(a1.currentHealth, a2.currentHealth);
    assert.equal(b1.currentHealth, b2.currentHealth);
    assert.equal(a1.currentHealth, b1.currentHealth);
});

test('performMeleeAttack conserva su contrato individual', () => {
    const [left, right] = pair('warrior');

    const result = performMeleeAttack(left, [left, right]);
    assert.equal(result.attacked, true);
    assert.equal(result.damage, UNITS.warrior.damage);
    assert.equal(right.currentHealth, UNITS.warrior.health - UNITS.warrior.damage);

    const again = performMeleeAttack(left, [left, right]);
    assert.equal(again.attacked, false);
    assert.equal(again.reason, 'cooldown');
});

function mirrorImpacts(unitTypeId, clanId, order, seed) {
    const side = id => ({
        id,
        name: id,
        clanId,
        unlockedUnitIds: [unitTypeId],
        autoLaunch: true,
        isCpu: false
    });

    const battle = Simulator.createBattle({
        battleId: `mirror-${unitTypeId}`,
        laneSpacingM: 1,
        randomSeed: seed,
        teams: order.map(side)
    });

    while (battle.status === 'active') Simulator.advanceBattle(battle, 50);

    return Object.fromEntries(battle.teams.map(team => [team.id, team.stats.frontImpacts]));
}

test('en espejo cara a cara, ambos lados suman los mismos impactos', () => {
    const cases = [
        ['warrior', 'cazador'],
        ['mace_warrior', 'cavernicola'],
        ['unshielded_warrior', 'cavernicola'],
        ['horse_warrior', 'bosque'],
        ['archer', 'cazador']
    ];

    for (const [unitTypeId, clanId] of cases) {
        for (const seed of [1, 2]) {
            const forward = mirrorImpacts(unitTypeId, clanId, ['A', 'B'], seed);
            const reversed = mirrorImpacts(unitTypeId, clanId, ['B', 'A'], seed);

            assert.equal(forward.A, forward.B, `${unitTypeId}: lados desiguales (${JSON.stringify(forward)})`);
            assert.equal(reversed.A, reversed.B, `${unitTypeId}: lados desiguales al invertir el orden`);
        }
    }
});
