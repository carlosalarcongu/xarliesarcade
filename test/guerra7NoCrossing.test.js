'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createCombatUnit, advanceUnit, STEP_M } = require('../lib/guerra7/combatEngine');

// Dos unidades que se acercan avanzan a la vez usando la posición anterior
// de la otra: nunca deben cruzarse (antes, las rápidas se atravesaban).
test('las unidades que chocan nunca se cruzan, ni siquiera las rápidas', () => {
    const pairs = [['horse_warrior', 'horse_warrior'], ['horse_warrior', 'warrior'], ['unshielded_warrior', 'horse_archer']];
    for (const [a, b] of pairs) {
        for (let gapSteps = 1; gapSteps <= 40; gapSteps++) {
            for (const deltaMs of [50, 100, 250]) {
                const left = createCombatUnit({ instanceId: 'L', unitTypeId: a, teamId: 'attacker', laneIndex: 0, x: 2, direction: 1 });
                const right = createCombatUnit({
                    instanceId: 'R', unitTypeId: b, teamId: 'defender', laneIndex: 0,
                    x: Math.round((2 + gapSteps * STEP_M) * 100) / 100, direction: -1
                });
                for (let tick = 0; tick < 60; tick++) {
                    const snapshot = [left, right].map(u => ({ ...u, capabilities: { ...u.capabilities } }));
                    advanceUnit(left, deltaMs, { blockers: snapshot, nowMs: tick * deltaMs });
                    advanceUnit(right, deltaMs, { blockers: snapshot, nowMs: tick * deltaMs });
                    assert.ok(left.x <= right.x + 1e-9, `${a} vs ${b}, hueco ${gapSteps}, ${deltaMs} ms: se cruzaron`);
                }
                assert.ok(right.x - left.x <= STEP_M + 1e-9, `${a} vs ${b}: deben acabar en contacto`);
            }
        }
    }
});
