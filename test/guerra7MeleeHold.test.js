'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CLANS, getInitialUnitIdsForClan } = require('../lib/guerra7/combatConfig');
const sim = require('../lib/guerra7/combatSimulator');

const clanFor = ids => Object.keys(CLANS).find(c => ids.every(id => getInitialUnitIdsForClan(c).includes(id)));
const team = (id, ids) => ({
    id, clanId: clanFor(ids), name: id, unlockedUnitIds: getInitialUnitIdsForClan(clanFor(ids)),
    selectedUnitIds: ids, selectedUnitId: ids[0], autoLaunch: false, isCpu: false
});

function battleWithWarrior(seed = 1) {
    const battle = sim.createBattle({
        battleId: 'hold', laneSpacingM: 1, randomSeed: seed, autoRotateLaunch: false,
        teams: [team('red', ['hare']), team('blue', ['warrior'])]
    });
    sim.launchUnit(battle, 'blue', { laneIndex: 0, unitTypeId: 'warrior' });
    sim.advanceBattle(battle, 2000);
    return battle;
}

function launchHare(battle) {
    battle.teams[0].launchCooldowns.hare = 0;
    return sim.launchUnit(battle, 'red', { laneIndex: 0, unitTypeId: 'hare' });
}

test('el guerrero no atraviesa a las liebres: se queda quieto mientras recarga con una a su alcance', () => {
    const battle = battleWithWarrior();
    const warrior = battle.units.find(u => u.unitTypeId === 'warrior');
    for (let i = 0; i < 3; i++) { launchHare(battle); sim.advanceBattle(battle, 100); }

    // Mientras haya una liebre a su alcance y esté recargando, no se mueve.
    let checked = 0;
    for (let t = 0; t < 4000; t += 50) {
        const before = warrior.x;
        const inReach = battle.units.some(u => u.unitTypeId === 'hare' && u.available !== false && u.laneIndex === 0 &&
            (u.x - warrior.x) * warrior.direction >= -0.15 - 1e-9 && (u.x - warrior.x) * warrior.direction <= 0.05 + 1e-9);
        sim.advanceBattle(battle, 50);
        if (inReach && warrior.available !== false) {
            assert.equal(warrior.x, before, `se movió con una liebre a su alcance (t=${t})`);
            checked++;
        }
    }
    assert.ok(checked > 0, 'alguna liebre llegó a estar a su alcance');
});

test('una liebre que llega con el guerrero listo siempre recibe el golpe', () => {
    for (let seed = 1; seed <= 15; seed++) {
        const battle = battleWithWarrior(seed);
        const { unit: hare } = launchHare(battle);
        sim.advanceBattle(battle, 6000);
        assert.equal(hare.status, 'defeated', `semilla ${seed}: la liebre pasó sin recibir el golpe`);
    }
});
