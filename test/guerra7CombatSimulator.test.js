'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    CLANS,
    UNITS,
    getInitialUnitIdsForClan
} = require('../lib/guerra7/combatConfig');

const simulator = require('../lib/guerra7/combatSimulator');

function findClan(unitIds) {
    return Object.keys(CLANS).find(clanId => {
        const available = getInitialUnitIdsForClan(clanId);
        return unitIds.every(id => available.includes(id));
    });
}

function makeTeam(id, unitIds = ['warrior'], options = {}) {
    const clanId = findClan(unitIds);

    assert.ok(clanId, `No se ha encontrado clan para ${unitIds.join(', ')}`);

    return {
        id,
        clanId,
        name: id,
        unlockedUnitIds: getInitialUnitIdsForClan(clanId),
        selectedUnitIds: [...unitIds],
        selectedUnitId: options.selectedUnitId || unitIds[0],
        autoLaunch: options.autoLaunch ?? false,
        isCpu: options.isCpu ?? false
    };
}

function makeBattle(options = {}) {
    return simulator.createBattle({
        battleId: options.battleId || 'test-battle',
        laneSpacingM: options.laneSpacingM ?? 1,
        randomSeed: options.randomSeed ?? 12345,
        autoRotateLaunch: options.autoRotateLaunch ?? false,
        teams: options.teams || [
            makeTeam('red'),
            makeTeam('blue')
        ]
    });
}

test('Guerra 7: crea una batalla válida y orienta los dos equipos', () => {
    const battle = makeBattle();

    assert.equal(battle.status, 'active');
    assert.equal(battle.elapsedMs, 0);
    assert.equal(battle.progressPercent, 50);
    assert.equal(battle.teams[0].direction, 1);
    assert.equal(battle.teams[1].direction, -1);
    assert.equal(battle.units.length, 0);

    const snapshot = simulator.getBattleSnapshot(battle);

    assert.equal(snapshot.progressByTeam.red, 50);
    assert.equal(snapshot.progressByTeam.blue, 50);
});

test('Guerra 7: la pausa detiene el reloj y reanudarlo continúa desde el mismo instante', () => {
    const battle = makeBattle();

    const paused = simulator.setBattlePaused(battle, true);

    assert.equal(paused, true);
    assert.equal(battle.paused, true);

    const pausedSnapshot = simulator.getBattleSnapshot(battle);
    assert.equal(pausedSnapshot.paused, true);

    const result = simulator.advanceBattle(battle, 5000);

    assert.equal(result.advancedWallMs, 0);
    assert.equal(result.advancedSimulationMs, 0);
    assert.equal(result.elapsedMs, 0);
    assert.deepEqual(result.events, []);
    assert.equal(battle.elapsedMs, 0);

    simulator.setBattlePaused(battle, false);

    assert.equal(battle.paused, false);

    simulator.advanceBattle(battle, 100);

    assert.equal(battle.elapsedMs, 100);
    assert.equal(simulator.getBattleSnapshot(battle).paused, false);
});

test('Guerra 7: la selección manual del carril persiste en los lanzamientos automáticos', () => {
    const battle = makeBattle({
        teams: [
            makeTeam('red', ['warrior'], { autoLaunch: true }),
            makeTeam('blue')
        ]
    });

    const team = battle.teams[0];

    assert.equal(team.selectedLaneIndex, 0);

    assert.equal(
        simulator.setSelectedLane(battle, 'red', 3),
        3
    );

    assert.equal(team.selectedLaneIndex, 3);

    simulator.advanceBattle(battle, 2500);

    const playerUnits = battle.units.filter(
        unit => unit.teamId === 'red'
    );

    assert.ok(
        playerUnits.some(unit => unit.laneIndex === 3),
        'El lanzamiento automático debe utilizar el carril elegido.'
    );

    assert.equal(team.selectedLaneIndex, 3);

    assert.throws(
        () => simulator.setSelectedLane(battle, 'red', 4),
        /laneIndex/
    );
});

test('Guerra 7: rechaza equipos, franjas y parámetros geométricos inválidos', () => {
    assert.throws(
        () => makeBattle({ laneSpacingM: 0 }),
        /positivo/
    );

    assert.throws(
        () => simulator.createBattle({
            laneSpacingM: 1,
            teams: [makeTeam('red')]
        }),
        /exactamente dos equipos/
    );

    const battle = makeBattle();

    assert.throws(
        () => simulator.launchUnit(battle, 'red', { laneIndex: 4 }),
        /laneIndex/
    );
});

test('Guerra 7: el lanzamiento manual respeta el enfriamiento compartido', () => {
    const battle = makeBattle({
        teams: [
            makeTeam('red', ['warrior', 'archer']),
            makeTeam('blue')
        ]
    });

    const team = battle.teams[0];

    const first = simulator.launchUnit(battle, 'red', {
        laneIndex: 0
    });

    assert.equal(first.launched, true);
    assert.equal(team.launchCooldowns.warrior, 1500);
    assert.equal(team.launchCooldowns.archer, 2000);

    simulator.selectUnit(battle, 'red', 'archer');

    assert.equal(team.launchCooldowns.archer, 2000);

    simulator.advanceBattle(battle, 1500);

    assert.equal(team.launchCooldowns.archer, 500);

    assert.equal(
        simulator.launchUnit(battle, 'red', { laneIndex: 1 }).reason,
        'cooldown'
    );

    simulator.advanceBattle(battle, 500);

    const second = simulator.launchUnit(battle, 'red', {
        laneIndex: 1
    });

    assert.equal(second.launched, true);
    assert.equal(second.unit.unitTypeId, 'archer');

    // Lanzar el arquero vuelve a iniciar las recargas de todos los tipos.
    assert.equal(team.launchCooldowns.warrior, 1500);
    assert.equal(team.launchCooldowns.archer, 2000);
});

test('Guerra 7: el modo automático solo despliega la unidad seleccionada', () => {
    const battle = makeBattle({
        teams: [
            makeTeam('red', ['warrior', 'archer'], {
                selectedUnitId: 'archer',
                autoLaunch: true
            }),
            makeTeam('blue')
        ]
    });

    assert.equal(battle.units.length, 1);
    assert.equal(battle.units[0].unitTypeId, 'archer');

    simulator.advanceBattle(battle, 2000);

    const redUnits = battle.units.filter(unit => unit.teamId === 'red');

    assert.equal(redUnits.length, 2);
    assert.ok(redUnits.every(unit => unit.unitTypeId === 'archer'));
});

test('Guerra 7 campaña: el automático solo despliega la tropa seleccionada', () => {
    const battle = makeBattle({
        autoRotateLaunch: false,
        teams: [
            makeTeam('red', ['warrior', 'archer'], {
                selectedUnitId: 'warrior',
                autoLaunch: true
            }),
            makeTeam('blue')
        ]
    });

    simulator.advanceBattle(battle, 3000);

    const redUnits = battle.units.filter(unit => unit.teamId === 'red');

    assert.ok(redUnits.length >= 2);
    assert.ok(redUnits.every(unit => unit.unitTypeId === 'warrior'));
});

test('Guerra 7: los equipos CPU utilizan recargas proporcionales', () => {
    const battle = makeBattle({
        teams: [
            makeTeam('red', ['warrior'], { isCpu: true }),
            makeTeam('blue')
        ]
    });

    const launched = simulator.launchUnit(battle, 'red');

    assert.equal(launched.launched, true);
    assert.equal(
        battle.teams[0].launchCooldowns.warrior,
        1650
    );
});

test('Guerra 7: la velocidad ×2 acelera movimiento y temporizadores', () => {
    const battle = makeBattle({
        teams: [
            makeTeam('red', ['hare']),
            makeTeam('blue')
        ]
    });

    const launched = simulator.launchUnit(battle, 'red');

    assert.throws(
        () => simulator.setSpeedMultiplier(battle, 5),
        RangeError
    );

    simulator.setSpeedMultiplier(battle, 2);

    const result = simulator.advanceBattle(battle, 200);

    assert.equal(result.advancedSimulationMs, 400);
    assert.equal(battle.elapsedMs, 400);
    assert.equal(launched.unit.x, 1.2);
    assert.equal(battle.teams[0].launchCooldowns.hare, UNITS.hare.launchCooldownMs - 400);
});

test('Guerra 7: una liebre alcanza el frente y suma exactamente un 2%', () => {
    const battle = makeBattle({
        teams: [
            makeTeam('red', ['hare']),
            makeTeam('blue')
        ]
    });

    const launched = simulator.launchUnit(battle, 'red', {
        laneIndex: 3
    });

    const result = simulator.advanceBattle(battle, 5000);

    assert.equal(battle.progressPercent, 52);
    assert.equal(launched.unit.status, 'advanced');
    assert.equal(launched.unit.available, false);
    assert.equal(
        battle.teams[0].stats.frontImpacts,
        1
    );

    const impacts = battle.eventHistory.filter(
        event => event.type === 'front_impact'
    );

    assert.equal(impacts.length, 1);
    assert.equal(result.finished, false);
});

test('Guerra 7: dos arqueros combaten mediante proyectiles físicos', () => {
    const battle = makeBattle({
        teams: [
            makeTeam('red', ['archer']),
            makeTeam('blue', ['archer'])
        ]
    });

    simulator.launchUnit(battle, 'red', { laneIndex: 0 });
    simulator.launchUnit(battle, 'blue', { laneIndex: 0 });

    const result = simulator.advanceBattle(battle, 8000);

    assert.ok(
        result.events.some(event =>
            event.type === 'projectile_launched'
        ),
        'Los arqueros deben disparar.'
    );

    assert.ok(
        battle.eventHistory.some(event =>
            event.type === 'projectile_hit'
        ),
        'Al menos un proyectil debe impactar.'
    );
});

test('Guerra 7: Espartaco proporciona dos cargas separadas por sesenta segundos', () => {
    const battle = makeBattle({
        teams: [
            makeTeam('red', ['hare']),
            makeTeam('blue')
        ]
    });

    const team = battle.teams[0];

    simulator.advanceBattle(battle, 59999);

    assert.equal(team.spartacus.available, false);

    simulator.advanceBattle(battle, 1);

    assert.equal(team.spartacus.available, true);

    // Una unidad recién desplegada todavía está en enfriamiento.
    const blocker = simulator.launchUnit(battle, 'red');

    assert.equal(blocker.launched, true);
    assert.equal(
        simulator.activateSpartacus(battle, 'red').reason,
        'selected_unit_cooldown'
    );

    simulator.advanceBattle(battle, UNITS.hare.launchCooldownMs);

    const first = simulator.activateSpartacus(battle, 'red');

    assert.equal(first.activated, true);
    assert.equal(first.units.length, 4);
    assert.deepEqual(
        first.units.map(unit => unit.laneIndex),
        [0, 1, 2, 3]
    );

    assert.equal(team.spartacus.chargesRemaining, 1);
    assert.equal(team.stats.spartacusActivations, 1);

    // La carga siguiente todavía necesita sesenta segundos.
    assert.equal(
        simulator.activateSpartacus(battle, 'red').reason,
        'charge_not_ready'
    );

    simulator.advanceBattle(battle, 60000);

    assert.equal(team.spartacus.available, true);

    const second = simulator.activateSpartacus(battle, 'red');

    assert.equal(second.activated, true);
    assert.equal(second.units.length, 4);
    assert.equal(team.spartacus.chargesRemaining, 0);
    assert.equal(team.stats.spartacusActivations, 2);

    simulator.advanceBattle(battle, 120000);

    assert.equal(team.spartacus.available, false);
    assert.equal(team.spartacus.chargesRemaining, 0);
});

test('Guerra 7: al alcanzar 180 segundos sin ventaja suficiente se produce empate', () => {
    const battle = makeBattle();

    const result = simulator.advanceBattle(battle, 180000);

    assert.equal(battle.elapsedMs, 180000);
    assert.equal(battle.status, 'finished');
    assert.equal(result.finished, true);
    assert.equal(battle.result.outcome, 'draw');
    assert.equal(battle.result.reason, 'timeout');
    assert.equal(battle.result.winnerTeamId, null);
});

test('Guerra 7: una ventaja del 75% decide la batalla al agotarse el tiempo', () => {
    const battle = makeBattle();

    battle.progressPercent = 75;

    simulator.advanceBattle(battle, 180000);

    assert.equal(battle.status, 'finished');
    assert.equal(battle.result.outcome, 'victory');
    assert.equal(battle.result.winnerTeamId, 'red');
    assert.equal(battle.result.reason, 'timeout');
});

test('Guerra 7: finishBattle resuelve una ventaja insuficiente como empate', () => {
    const battle = makeBattle();

    const result = simulator.finishBattle(battle, 'test');

    assert.equal(result.outcome, 'draw');
    assert.equal(result.reason, 'test');
    assert.equal(battle.status, 'finished');

    assert.throws(
        () => simulator.advanceBattle(battle, 50),
        /terminado/
    );
});

test('Guerra 7: dos simulaciones con la misma semilla producen los mismos resultados', () => {
    function run() {
        const battle = makeBattle({
            randomSeed: 987654,
            teams: [
                makeTeam('red', ['archer']),
                makeTeam('blue', ['archer'])
            ]
        });

        simulator.launchUnit(battle, 'red', { laneIndex: 0 });
        simulator.launchUnit(battle, 'blue', { laneIndex: 0 });

        simulator.advanceBattle(battle, 8000);

        return simulator.getBattleSnapshot(battle);
    }

    assert.deepEqual(run(), run());
});
