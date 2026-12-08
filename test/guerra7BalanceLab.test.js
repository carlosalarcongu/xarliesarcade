'use strict';

// Fase 2 — Laboratorio de equilibrio: determinismo y contrato de resultados.

const test = require('node:test');
const assert = require('node:assert/strict');

const Lab = require('../lib/guerra7/balanceLab');

test('la misma configuración y semilla producen el mismo resultado', () => {
    const config = {
        attacker: { clanId: 'bosque', policyId: 'tactical' },
        defender: { clanId: 'clero', policyId: 'auto', isCpu: true },
        seed: 12345
    };

    assert.deepEqual(Lab.runBattle(config), Lab.runBattle(config));
});

test('cada batalla termina con un resultado completo', () => {
    for (const policyId of Object.keys(Lab.POLICIES)) {
        const result = Lab.runBattle({
            attacker: { clanId: 'cazador', policyId, isCpu: policyId.startsWith('cpu_') },
            defender: { clanId: 'colosal', policyId: 'auto', isCpu: true },
            seed: 7
        });

        assert.ok(['attacker', 'defender', null].includes(result.winner));
        assert.ok(['front_impact', 'timeout'].includes(result.reason));
        assert.ok(result.durationMs > 0 && result.durationMs <= 180000);
        assert.ok(result.attacker.unitsLaunched > 0, `${policyId} lanza tropas`);
    }
});

test('las estadísticas por unidad cuadran con los lanzamientos del simulador', () => {
    const result = Lab.runBattle({
        attacker: { clanId: 'cazador', policyId: 'rotation' },
        defender: { clanId: 'cazador', policyId: 'auto' },
        seed: 3
    });

    for (const side of ['attacker', 'defender']) {
        const launched = Object.values(result[side].units)
            .reduce((total, item) => total + item.launched, 0);
        const impacts = Object.values(result[side].units)
            .reduce((total, item) => total + item.frontImpacts, 0);

        assert.equal(launched, result[side].unitsLaunched);
        assert.equal(impacts, result[side].frontImpacts);
    }

    // La rotación usa más de un tipo de unidad.
    assert.ok(Object.keys(result.attacker.units).length > 1);
});

test('la política de carril libre abandona el carril ocupado por el rival', () => {
    const result = Lab.runBattle({
        attacker: { clanId: 'cazador', policyId: 'free_lane' },
        defender: { clanId: 'cazador', policyId: 'auto' },
        seed: 9
    });

    // En carriles distintos los guerreros no chocan: no hay daño cuerpo a
    // cuerpo del atacante una vez que cambia de carril.
    assert.ok(result.attacker.frontImpacts > 20);
});

test('runMatchup agrega victorias, empates y derrotas', () => {
    const summary = Lab.runMatchup({
        attacker: { clanId: 'colosal', policyId: 'auto' },
        defender: { clanId: 'colosal', policyId: 'auto' },
        seeds: 2
    });

    assert.equal(summary.battles, 2);
    assert.equal(summary.attackerWins + summary.defenderWins + summary.draws, 2);
    assert.equal(summary.results.length, 2);
});

test('las políticas de CPU solo gobiernan ejércitos de CPU', () => {
    assert.throws(
        () => Lab.runBattle({
            attacker: { clanId: 'cazador', policyId: 'cpu_normal' },
            defender: { clanId: 'cazador', policyId: 'auto' },
            seed: 1
        }),
        /isCpu/
    );
});
