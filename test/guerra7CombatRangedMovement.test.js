'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Simulator = require('../lib/guerra7/combatSimulator');
const { getInitialUnitIdsForClan } = require('../lib/guerra7/combatConfig');

function makeTeam(id, clanId, unitId) {
    return {
        id,
        clanId,
        name: id,
        unlockedUnitIds: getInitialUnitIdsForClan(clanId),
        selectedUnitIds: [unitId],
        selectedUnitId: unitId,
        autoLaunch: true,
        isCpu: false
    };
}

function makeBattle(redUnitId, blueUnitId, redX, blueX) {
    const battle = Simulator.createBattle({
        battleId: 'ranged-movement-test',
        laneSpacingM: 1,
        randomSeed: 12345,
        teams: [
            makeTeam('red', 'cazador', redUnitId),
            makeTeam('blue', 'colosal', blueUnitId)
        ]
    });

    const red = battle.units.find(unit => unit.teamId === 'red');
    const blue = battle.units.find(unit => unit.teamId === 'blue');

    assert.ok(red);
    assert.ok(blue);

    red.laneIndex = 3;
    blue.laneIndex = 3;
    red.x = redX;
    blue.x = blueX;
    red.movementRemainderM = 0;
    blue.movementRemainderM = 0;

    return { battle, red, blue };
}

test('el atacante a distancia se detiene al adquirir un enemigo dentro del alcance', () => {
    const { battle, red, blue } = makeBattle('archer', 'warrior', 3, 5);

    assert.equal(red.attack.mode, 'projectile');

    Simulator.advanceBattle(battle, 50);

    assert.equal(red.x, 3);
    assert.equal(red.targetId, blue.id);
    assert.ok(blue.x < 5, 'El enemigo objetivo debe continuar avanzando.');
    assert.ok(battle.projectiles.length > 0, 'El arquero debe seguir disparando.');
});

test('el atacante a distancia avanza cuando todavía no tiene objetivo', () => {
    const { battle, red } = makeBattle('archer', 'warrior', 3, 10);

    Simulator.advanceBattle(battle, 100);

    assert.equal(red.targetId, null);
    assert.ok(red.x > 3);
});

test('las unidades cuerpo a cuerpo mantienen su movimiento', () => {
    const { battle, red } = makeBattle('warrior', 'warrior', 3, 5);

    Simulator.advanceBattle(battle, 50);

    assert.ok(red.x > 3);
});
