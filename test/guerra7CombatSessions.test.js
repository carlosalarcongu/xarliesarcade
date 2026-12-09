'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    CLANS,
    getInitialUnitIdsForClan
} = require('../lib/guerra7/combatConfig');

const {
    createCombatSessionManager
} = require('../lib/guerra7/combatSessions');

function findClan(unitId) {
    return Object.keys(CLANS).find(clanId =>
        getInitialUnitIdsForClan(clanId).includes(unitId)
    );
}

function createConfig() {
    return {
        laneSpacingM: 1,
        teams: [
            {
                id: 'player',
                clanId: findClan('warrior'),
                selectedUnitIds: ['warrior']
            },
            {
                id: 'opponent',
                clanId: findClan('squire'),
                selectedUnitIds: ['squire']
            }
        ]
    };
}

test('Guerra 7: crea una sesión temporal con token privado', () => {
    const manager = createCombatSessionManager({
        clock: () => 1000,
        idFactory: () => 'battle-test',
        tokenFactory: () => 'a'.repeat(43),
        seedFactory: () => 123,
        maxSessions: 2
    });

    const created = manager.create(createConfig(), 'client-a');

    assert.equal(created.battleId, 'battle-test');
    assert.equal(created.accessToken, 'a'.repeat(43));
    assert.equal(created.snapshot.status, 'active');
    assert.equal(manager.size, 1);

    assert.equal(created.snapshot.units.length, 2);
    assert.deepEqual(
        created.snapshot.units.map(unit => unit.teamId).sort(),
        ['opponent', 'player']
    );
});

test('Guerra 7: exige el token correcto y el cliente propietario', () => {
    const manager = createCombatSessionManager({
        clock: () => 1000,
        idFactory: () => 'battle-test',
        tokenFactory: () => 'b'.repeat(43)
    });

    const created = manager.create(createConfig(), 'client-a');

    assert.equal(manager.get(
        created.battleId,
        'x'.repeat(43),
        'client-a'
    ), null);

    assert.equal(manager.get(
        created.battleId,
        created.accessToken,
        'client-b'
    ), null);

    assert.ok(manager.get(
        created.battleId,
        created.accessToken,
        'client-a'
    ));
});

test('Guerra 7: el reloj avanza usando tiempo monotónico del servidor', () => {
    let now = 1000;

    const manager = createCombatSessionManager({
        clock: () => now,
        idFactory: () => 'battle-clock',
        tokenFactory: () => 'c'.repeat(43),
        seedFactory: () => 123
    });

    const created = manager.create(createConfig(), 'client-a');

    now += 500;

    const battle = manager.get(
        created.battleId,
        created.accessToken,
        'client-a'
    );

    // Ritmo base de la batalla (RULES.speed.battlePace = 0,9).
    const { BATTLE_PACE } = require('../lib/guerra7/combatSimulator');
    assert.equal(battle.elapsedMs, 500 * BATTLE_PACE);
});

test('Guerra 7: ambos equipos utilizan el despliegue automático inicial', () => {
    const manager = createCombatSessionManager({
        clock: () => 1000,
        idFactory: () => 'battle-auto',
        tokenFactory: () => 'd'.repeat(43)
    });

    const created = manager.create(createConfig());

    const battle = manager.get(
        created.battleId,
        created.accessToken
    );

    const player = battle.teams.find(team => team.id === 'player');
    const opponent = battle.teams.find(team => team.id === 'opponent');

    assert.equal(player.autoLaunch, true);
    assert.equal(player.isCpu, false);
    assert.equal(opponent.autoLaunch, true);
    assert.equal(opponent.isCpu, true);
});

test('Guerra 7: caduca sesiones tras el periodo de inactividad', () => {
    let now = 1000;

    const manager = createCombatSessionManager({
        clock: () => now,
        ttlMs: 1000,
        idFactory: () => 'battle-expiration',
        tokenFactory: () => 'e'.repeat(43)
    });

    const created = manager.create(createConfig());

    now += 1001;

    assert.equal(
        manager.get(created.battleId, created.accessToken),
        null
    );

    assert.equal(manager.size, 0);
});

test('Guerra 7: limita el número de sesiones simultáneas', () => {
    let sequence = 0;

    const manager = createCombatSessionManager({
        clock: () => 1000,
        idFactory: () => `battle-${++sequence}`,
        tokenFactory: () => `${'f'.repeat(42)}${sequence}`,
        maxSessions: 1
    });

    manager.create(createConfig());

    assert.throws(
        () => manager.create(createConfig()),
        error => error.code === 'capacity'
    );
});

test('Guerra 7: impide que el cliente inyecte unidades desbloqueadas', () => {
    const manager = createCombatSessionManager({
        clock: () => 1000,
        idFactory: () => 'battle-security',
        tokenFactory: () => 'g'.repeat(43)
    });

    const config = createConfig();
    config.teams[0].unlockedUnitIds = [
        'warrior',
        'mage',
        'judas'
    ];

    assert.throws(
        () => manager.create(config),
        /Propiedad de equipo no permitida/
    );
});

test('Guerra 7: la sesión puede eliminarse con su credencial válida', () => {
    const manager = createCombatSessionManager({
        clock: () => 1000,
        idFactory: () => 'battle-delete',
        tokenFactory: () => 'h'.repeat(43)
    });

    const created = manager.create(createConfig());

    assert.equal(
        manager.remove(
            created.battleId,
            created.accessToken
        ),
        true
    );

    assert.equal(manager.size, 0);
});
