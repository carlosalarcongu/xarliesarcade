'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    CLANS,
    getInitialUnitIdsForClan
} = require('../lib/guerra7/combatConfig');

const {
    createCombatUnit
} = require('../lib/guerra7/combatEngine');

const sim = require('../lib/guerra7/combatSimulator');

function findClan(unitIds) {
    return Object.keys(CLANS).find(clanId =>
        unitIds.every(id =>
            getInitialUnitIdsForClan(clanId).includes(id)
        )
    );
}

function makeTeam(id, unitIds = ['warrior']) {
    // Las tropas retiradas (curandero, escudero con clavos, Judas) ya no
    // están en ningún clan, pero el motor sigue sabiendo usarlas.
    const clanId = findClan(unitIds) || 'cazador';

    return {
        id,
        clanId,
        unlockedUnitIds: [...new Set([...getInitialUnitIdsForClan(clanId), ...unitIds])],
        selectedUnitIds: [...unitIds],
        selectedUnitId: unitIds[0],
        autoLaunch: false
    };
}

function makeBattle(redUnits, blueUnits, laneSpacingM = 1) {
    return sim.createBattle({
        battleId: 'integration',
        laneSpacingM,
        randomSeed: 12345,
        teams: [
            makeTeam('red', redUnits),
            makeTeam('blue', blueUnits)
        ]
    });
}

function addUnit(battle, {
    id,
    type,
    team,
    lane = 0,
    x,
    direction,
    health
}) {
    const unit = createCombatUnit({
        instanceId: id,
        unitTypeId: type,
        teamId: team,
        laneIndex: lane,
        x,
        direction,
        currentHealth: health
    });

    unit.frontImpactCounted = false;
    battle.units.push(unit);
    return unit;
}

test('Guerra 7: el curandero cura a un aliado de otra franja', () => {
    const battle = makeBattle(['healer', 'warrior'], ['squire'], 1);

    const healer = addUnit(battle, {
        id: 'healer-test',
        type: 'healer',
        team: 'red',
        lane: 0,
        x: 0,
        direction: 1
    });

    const ally = addUnit(battle, {
        id: 'wounded-ally',
        type: 'warrior',
        team: 'red',
        lane: 1,
        x: 0.5,
        direction: 1,
        health: 25
    });

    healer.speedMps = 0;
    ally.speedMps = 0;

    sim.advanceBattle(battle, 3100);

    assert.equal(healer.targetId, ally.id);
    assert.equal(ally.currentHealth, 30);

    assert.ok(battle.eventHistory.some(event =>
        event.type === 'healing_pulse' &&
        event.healerId === healer.id
    ));
});

test('Guerra 7: los clavos ralentizan a un enemigo que cruza el obstáculo', () => {
    const battle = makeBattle(['spiked_squire'], ['squire']);

    const spiked = addUnit(battle, {
        id: 'spiked-test',
        type: 'spiked_squire',
        team: 'red',
        x: 0,
        direction: 1
    });

    sim.advanceBattle(battle, 600);

    assert.equal(battle.obstacles.length, 1);
    assert.equal(battle.obstacles[0].x, 0.5);

    spiked.speedMps = 0;
    spiked.x = 0.45;

    const enemy = addUnit(battle, {
        id: 'enemy-crossing-spikes',
        type: 'squire',
        team: 'blue',
        x: 0.55,
        direction: -1
    });

    sim.advanceBattle(battle, 50);

    const slow = enemy.activeEffects.find(effect =>
        effect.status === 'active' &&
        effect.attribute === 'speedMps' &&
        effect.value === 0.75
    );

    assert.ok(slow, 'Debe aplicarse una ralentización del 25%.');

    assert.ok(battle.eventHistory.some(event =>
        event.type === 'spike_obstacle_triggered' &&
        event.unitId === enemy.id
    ));
});

test('Guerra 7: Judas convierte a un enemigo durante la simulación', () => {
    const battle = makeBattle(['judas'], ['squire']);

    const judas = addUnit(battle, {
        id: 'judas-test',
        type: 'judas',
        team: 'red',
        x: 0,
        direction: 1
    });

    const target = addUnit(battle, {
        id: 'conversion-target',
        type: 'squire',
        team: 'blue',
        x: 1.5,
        direction: -1
    });

    judas.speedMps = 0;
    target.speedMps = 0;

    sim.advanceBattle(battle, 1000);

    assert.equal(target.teamId, 'red');
    assert.equal(target.status, 'active');
    assert.equal(target.currentHealth, target.maxHealth);

    assert.ok(battle.eventHistory.some(event =>
        event.type === 'unit_converted'
    ));
});

test('Guerra 7: un proyectil recién lanzado espera al siguiente ciclo para avanzar', () => {
    const battle = makeBattle(['archer'], ['squire']);

    const archer = addUnit(battle, {
        id: 'archer-clock-test',
        type: 'archer',
        team: 'red',
        x: 0,
        direction: 1
    });

    const enemy = addUnit(battle, {
        id: 'squire-clock-test',
        type: 'squire',
        team: 'blue',
        x: 1.5,
        direction: -1
    });

    enemy.speedMps = 0;

    sim.advanceBattle(battle, 50);

    assert.equal(battle.projectiles.length, 1);
    assert.equal(battle.projectiles[0].x, archer.x);

    const initialX = battle.projectiles[0].x;

    sim.advanceBattle(battle, 50);

    assert.ok(battle.projectiles[0].x > initialX);
});

test('Guerra 7: la victoria inmediata detiene los impactos adicionales del ciclo', () => {
    const battle = makeBattle(['hare'], ['squire']);

    const hares = [];

    for (let i = 0; i < 26; i += 1) {
        hares.push(addUnit(battle, {
            id: `victory-hare-${i}`,
            type: 'hare',
            team: 'red',
            lane: i % 4,
            x: 11.95,
            direction: 1
        }));
    }

    const result = sim.advanceBattle(battle, 50);

    assert.equal(battle.progressPercent, 100);
    assert.equal(battle.status, 'finished');
    assert.equal(battle.result.winnerTeamId, 'red');
    assert.equal(battle.result.reason, 'front_impact');

    assert.equal(battle.teams[0].stats.frontImpacts, 25);
    assert.equal(
        hares.filter(unit => unit.status === 'advanced').length,
        25
    );
    assert.equal(
        hares.filter(unit => unit.status === 'active').length,
        1
    );
    assert.equal(result.finished, true);
});
