const test = require('node:test');
const assert = require('node:assert/strict');

const {
    CLANS,
    UNITS,
    RULES,
    COMMON_UNIT_IDS,
    getInitialUnitIdsForClan,
    getUnitDefinition,
    calculateCpuLaunchCooldownMs,
    getCpuLaunchCooldownMs,
    getDefaultSelectedUnitId,
    validateArmySelection
} = require('../lib/guerra7/combatConfig');

test('Guerra 7: existen diez clanes y veinticuatro unidades en juego (19 de clan o comunes, 3 de capital y 2 aleatorias) y 4 retiradas', () => {
    assert.equal(Object.keys(CLANS).length, 10);
    const active = Object.values(UNITS).filter(unit => !unit.retired);
    assert.equal(active.length, 24);
    assert.deepEqual(
        Object.values(UNITS).filter(unit => unit.retired).map(unit => unit.id).sort(),
        ['healer', 'judas', 'spiked_squire', 'unshielded_warrior']
    );
    // Ningún clan trae una tropa retirada.
    for (const clan of Object.values(CLANS)) {
        for (const id of clan.initialUnitIds) assert.equal(UNITS[id].retired, false, `${clan.id}: ${id}`);
    }
    assert.equal(COMMON_UNIT_IDS.length, 3);
});

test('Guerra 7: cada clan comienza con tres unidades comunes y dos exclusivas (salvo Rayo y Titán)', () => {
    for (const clan of Object.values(CLANS)) {
        if (['rayo', 'titan'].includes(clan.id)) {
            assert.deepEqual(clan.exclusiveUnitIds, []);
            assert.deepEqual(clan.initialUnitIds, COMMON_UNIT_IDS);
            continue;
        }
        assert.equal(clan.initialUnitIds.length, 5);
        assert.deepEqual(
            clan.initialUnitIds.slice(0, 3),
            COMMON_UNIT_IDS
        );
        assert.equal(clan.exclusiveUnitIds.length, 2);

        for (const id of clan.exclusiveUnitIds) {
            assert.equal(UNITS[id].clanId, clan.id);
        }
    }
});

test('Guerra 7: las estadísticas básicas coinciden con el documento v0.4', () => {
    assert.deepEqual(
        {
            health: UNITS.warrior.health,
            damage: UNITS.warrior.damage,
            speed: UNITS.warrior.speedMps,
            launch: UNITS.warrior.launchCooldownMs,
            attack: UNITS.warrior.attack.cooldownMs
        },
        {
            health: 50,
            damage: 17,
            speed: 1,
            launch: 1500,
            attack: 1000
        }
    );

    // Dic 2026: más alcance a cambio de menos vida.
    assert.equal(UNITS.archer.health, 26);
    assert.equal(UNITS.archer.attack.rangeM, 4);
    assert.equal(UNITS.archer.attack.projectileSpeedMps, 2);

    assert.equal(UNITS.squire.health, 150);
    assert.equal(UNITS.squire.damage, 0);
    assert.equal(UNITS.squire.capabilities.stopsAtEnemyContact, true);
});

test('Guerra 7: las unidades especiales respetan sus estadísticas', () => {
    assert.equal(UNITS.shield_archer.health, 40);
    assert.equal(UNITS.shield_archer.abilities[0].parameters.damageReduction, 0.2);

    assert.equal(UNITS.spiked_squire.abilities[0].parameters.intervalDistanceM, 0.5);
    assert.equal(UNITS.spiked_squire.abilities[0].parameters.obstacleDurationMs, 20000);

    assert.equal(UNITS.heavy_squire.health, 300);
    assert.equal(UNITS.heavy_squire.speedMps, 0.2);

    assert.equal(UNITS.hare.speedMps, 3);
    assert.equal(UNITS.hare.capabilities.passesThroughEnemyUnits, true);
    assert.equal(UNITS.hare.capabilities.stopsAtEnemyContact, false);
});

test('Guerra 7: mago y curandero tienen sus habilidades configuradas', () => {
    const fireball = UNITS.mage.abilities[0].parameters;
    assert.equal(UNITS.mage.damage, 12);
    assert.equal(fireball.radiusM, 1);
    assert.equal(fireball.secondaryDamageMultiplier, 0.1);

    const healing = UNITS.healer.abilities[0].parameters;
    assert.equal(healing.targetSelectionRangeM, 5);
    assert.equal(healing.healingRadiusM, 1.5);
    assert.equal(healing.healingFractionOfMaxHealth, 0.1);
    assert.equal(healing.intervalMs, 3000);
    assert.equal(healing.maxLockedTargets, 1);
});

test('Guerra 7: Judas convierte unidades y respeta sus tiempos', () => {
    const judas = UNITS.judas;
    const conversion = judas.abilities[0].parameters;

    assert.equal(judas.health, 1);
    assert.equal(judas.speedMps, 0.1);
    assert.equal(judas.attack.rangeM, 2);
    assert.equal(judas.attack.projectileSpeedMps, 2);
    assert.equal(conversion.firstShotDelayMs, 0);
    assert.equal(conversion.repeatShotIntervalMs, 5000);
    assert.equal(conversion.cooldownAfterConversionMs, 10000);
    assert.equal(conversion.preserveCurrentHealth, true);
});

test('Guerra 7: las unidades ilusionistas conservan la identidad de combate original', () => {
    const disguisedWarrior = UNITS.illusionist_warrior;
    const disguisedDove = UNITS.illusionist_dove;

    assert.equal(disguisedWarrior.appearance.disguiseOnly, true);
    assert.equal(disguisedWarrior.appearance.combatIdentityUnitId, 'warrior');
    assert.equal(disguisedWarrior.health, UNITS.warrior.health);
    assert.equal(disguisedWarrior.damage, UNITS.warrior.damage);
    assert.equal(disguisedWarrior.attack.mode, UNITS.warrior.attack.mode);

    assert.equal(disguisedDove.appearance.disguiseOnly, true);
    assert.equal(disguisedDove.appearance.combatIdentityUnitId, 'dove');
    assert.equal(disguisedDove.health, UNITS.dove.health);
    assert.equal(disguisedDove.speedMps, UNITS.dove.speedMps);
    assert.equal(disguisedDove.capabilities.passesThroughEnemyUnits, true);
});

test('Guerra 7: movimiento, franjas y parámetros generales están definidos', () => {
    assert.equal(RULES.battlefield.laneCount, 4);
    assert.equal(RULES.battlefield.laneLengthM, 12);
    assert.equal(RULES.battlefield.movementStepM, 0.05);
    assert.equal(RULES.battlefield.rangeToleranceM, 0.05);

    assert.equal(RULES.movement.minimumSpeedMps, 0);
    assert.equal(RULES.base.projectileSpeedMps, 2);
    assert.equal(RULES.effects.defaultPriority, 3);
    assert.equal(RULES.effects.maximumPriority, 50);
});

test('Guerra 7: lanzamiento, Espartaco y resolución temporal están definidos', () => {
    assert.equal(RULES.army.maximumSelectedUnitTypes, 6);
    assert.equal(RULES.army.initialUnlockedUnitTypes, 5);

    assert.equal(RULES.launching.automaticByDefault, true);
    assert.equal(RULES.launching.launchingResetsAllUnitLaunchCooldowns, true);
    assert.equal(RULES.launching.changingSelectionResetsCooldowns, false);

    assert.equal(RULES.spartacus.chargesPerBattle, 2);
    assert.equal(RULES.spartacus.unitsPerActivation, 8);
    assert.equal(RULES.spartacus.firstChargeAfterMs, 60000);
    assert.equal(RULES.spartacus.nextChargeAfterUseMs, 60000);

    assert.equal(RULES.battle.maximumDurationMs, 180000);
    assert.equal(RULES.battle.frontImpactPercent, 2);
    assert.equal(RULES.battle.immediateVictoryPercent, 100);
    assert.equal(RULES.battle.timeVictoryMinimumPercent, 75);
});

test('Guerra 7: los tiempos de lanzamiento de CPU se calculan proporcionalmente', () => {
    assert.equal(calculateCpuLaunchCooldownMs(1500), 1650);
    assert.equal(calculateCpuLaunchCooldownMs(2000), 2200);
    assert.equal(calculateCpuLaunchCooldownMs(4000), 4400);

    assert.equal(getCpuLaunchCooldownMs('warrior'), 1650);
    assert.equal(getCpuLaunchCooldownMs('heavy_squire'), 4400);

    assert.throws(() => calculateCpuLaunchCooldownMs(0), TypeError);
    assert.throws(() => calculateCpuLaunchCooldownMs(-1), TypeError);
});

test('Guerra 7: selección inicial y validación del ejército funcionan', () => {
    const initial = getInitialUnitIdsForClan('cazador');

    assert.equal(initial.length, 5);
    assert.equal(getDefaultSelectedUnitId(initial), 'warrior');

    // Un corredor no sale por defecto: en automático haría perder la batalla.
    for (const clanId of Object.keys(CLANS)) {
        const unitId = getDefaultSelectedUnitId(getInitialUnitIdsForClan(clanId));
        assert.notEqual(UNITS[unitId].role, 'front_runner', clanId);
    }
    assert.equal(getDefaultSelectedUnitId(['hare']), 'hare', 'si solo hay corredores, sale el corredor');

    assert.deepEqual(
        validateArmySelection(initial, initial),
        { valid: true, reason: null }
    );

    const sixUnits = [...initial, 'mage'];

    assert.deepEqual(
        validateArmySelection(sixUnits, sixUnits),
        { valid: true, reason: null }
    );

    assert.equal(
        validateArmySelection(
            [...initial, 'mage', 'healer'],
            [...initial, 'mage', 'healer']
        ).reason,
        'too_many_unit_types'
    );

    assert.equal(
        validateArmySelection(['warrior', 'warrior'], initial).reason,
        'duplicate_unit'
    );

    assert.equal(
        validateArmySelection(['mage'], initial).reason,
        'unit_not_unlocked'
    );

    assert.throws(() => getInitialUnitIdsForClan('desconocido'));
    assert.throws(() => getUnitDefinition('desconocida'));
});

test('Guerra 7: conquista, guarniciones, bots y coronas tienen reglas iniciales', () => {
    assert.equal(RULES.territory.initialProvincesPerTeam, 3);
    assert.equal(RULES.territory.conquestProtectionMs, 60000);
    assert.equal(RULES.territory.initialCapitalProtectionMs, 180000);
    assert.equal(RULES.territory.attackerCanAbandonWhenDefenderProgressAtMostPercent, 60);
    assert.equal(RULES.territory.attackPenaltyAfterAbandonmentMs, 15000);

    assert.equal(RULES.garrisons.maximumRandomUnitTypes, 6);
    assert.equal(RULES.garrisons.automaticGarrisonsConsumeLimitedUses, false);

    assert.equal(RULES.bots.attackProbabilityPerHumanBattleStart, 0.5);
    assert.equal(RULES.bots.offensiveAiOnlyAfterHumanStartsBattle, true);

    assert.equal(RULES.rewards.controlledNormalProvince, 50);
    assert.equal(RULES.rewards.controlledCapital, 100);
    assert.equal(RULES.rewards.conquest, 30);
    assert.equal(RULES.rewards.defensiveVictory, 20);
});

test('Guerra 7: los mapas multijugador respetan tamaños y duraciones', () => {
    const sizes = RULES.multiplayer.sizes;

    assert.deepEqual(
        [sizes.small.totalProvinces, sizes.medium.totalProvinces, sizes.large.totalProvinces],
        [14, 20, 26]
    );

    assert.deepEqual(
        [sizes.small.durationMs, sizes.medium.durationMs, sizes.large.durationMs],
        [600000, 1200000, 1800000]
    );

    assert.equal(RULES.multiplayer.startAnimationMs, 5000);
    assert.equal(RULES.multiplayer.abandonedCampaignGraceMs, 120000);
    assert.deepEqual(RULES.speed.singlePlayerMultipliers, [1, 2]);
    assert.deepEqual(RULES.speed.multiplayerMultipliers, [1]);
});

test('Guerra 7: el catálogo está protegido contra modificaciones accidentales', () => {
    assert.equal(Object.isFrozen(CLANS), true);
    assert.equal(Object.isFrozen(UNITS), true);
    assert.equal(Object.isFrozen(UNITS.warrior), true);
    assert.equal(Object.isFrozen(RULES), true);
    assert.equal(UNITS.warrior.availability.mode, 'unlimited');
});
