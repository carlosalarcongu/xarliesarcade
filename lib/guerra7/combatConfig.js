'use strict';

function deepFreeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) {
        return value;
    }

    Object.freeze(value);

    for (const key of Object.keys(value)) {
        deepFreeze(value[key]);
    }

    return value;
}

function makeUnit({
    id,
    name,
    clanId = null,
    shared = false,
    role,
    health,
    damage,
    speedMps,
    launchCooldownMs,
    attack = null,
    abilities = [],
    capabilities = {},
    appearance = {}
}) {
    return {
        id,
        name,
        clanId,
        shared,
        role,

        health,
        damage,
        speedMps,

        attack,
        launchCooldownMs,

        capabilities: {
            canAttack: Boolean(attack),
            canBeAttacked: true,
            selectsEnemyTargets: Boolean(attack),
            stopsAtEnemyContact: true,
            passesThroughEnemyUnits: false,
            blocksEnemyAdvance: true,
            ...capabilities
        },

        abilities,
        appearance: {
            profileId: id,
            disguiseOnly: false,
            combatIdentityUnitId: id,
            ...appearance
        },

        availability: {
            mode: 'unlimited',
            usesPerBattle: null
        }
    };
}

const BASIC_UNITS = {
    warrior: makeUnit({
        id: 'warrior',
        name: 'Guerrero',
        shared: true,
        role: 'melee',
        health: 50,
        damage: 17,
        speedMps: 1,
        launchCooldownMs: 1500,
        attack: {
            mode: 'melee',
            rangeM: 0,
            cooldownMs: 1000,
            projectileSpeedMps: null
        }
    }),

    archer: makeUnit({
        id: 'archer',
        name: 'Arquero',
        shared: true,
        role: 'ranged',
        health: 35,
        damage: 17,
        speedMps: 1,
        launchCooldownMs: 2000,
        attack: {
            mode: 'projectile',
            rangeM: 3,
            cooldownMs: 1000,
            projectileSpeedMps: 2
        }
    }),

    squire: makeUnit({
        id: 'squire',
        name: 'Escudero',
        shared: true,
        role: 'defensive',
        health: 150,
        damage: 0,
        speedMps: 1,
        launchCooldownMs: 2000,
        attack: null,
        capabilities: {
            canAttack: false,
            selectsEnemyTargets: false
        }
    })
};

const UNIT_DEFINITIONS = {
    ...BASIC_UNITS,

    shield_archer: makeUnit({
        id: 'shield_archer',
        name: 'Arquero con escudo',
        clanId: 'cazador',
        role: 'ranged_defensive',
        health: 45,
        damage: 17,
        speedMps: 1,
        launchCooldownMs: 2250,
        attack: {
            mode: 'projectile',
            rangeM: 3,
            cooldownMs: 1000,
            projectileSpeedMps: 2
        },
        abilities: [{
            id: 'shield_protection',
            type: 'damage_reduction',
            priority: 3,
            parameters: {
                damageReceivedMultiplier: 0.8,
                damageReduction: 0.2
            }
        }]
    }),

    spiked_squire: makeUnit({
        id: 'spiked_squire',
        name: 'Escudero con clavos',
        clanId: 'cazador',
        role: 'defensive',
        health: 150,
        damage: 0,
        speedMps: 1,
        launchCooldownMs: 2500,
        attack: null,
        capabilities: {
            canAttack: false,
            selectsEnemyTargets: false
        },
        abilities: [{
            id: 'spike_trail',
            type: 'movement_trail',
            priority: 3,
            parameters: {
                intervalDistanceM: 0.5,
                activeOnlyWhileMoving: true,
                obstacleDurationMs: 20000,
                slowMultiplier: 0.75,
                slowDurationMs: 1000
            }
        }]
    }),

    heavy_squire: makeUnit({
        id: 'heavy_squire',
        name: 'Escudero pesado',
        clanId: 'colosal',
        role: 'heavy_defensive',
        health: 300,
        damage: 0,
        speedMps: 0.2,
        launchCooldownMs: 4000,
        attack: null,
        capabilities: {
            canAttack: false,
            selectsEnemyTargets: false
        }
    }),

    hare: makeUnit({
        id: 'hare',
        name: 'Liebre',
        clanId: 'colosal',
        role: 'front_runner',
        health: 10,
        damage: 0,
        speedMps: 3,
        launchCooldownMs: 1000,
        attack: null,
        capabilities: {
            canAttack: false,
            selectsEnemyTargets: false,
            stopsAtEnemyContact: false,
            passesThroughEnemyUnits: true,
            blocksEnemyAdvance: false
        }
    }),

    unshielded_warrior: makeUnit({
        id: 'unshielded_warrior',
        name: 'Guerrero sin escudo',
        clanId: 'cavernicola',
        role: 'fast_melee',
        health: 35,
        damage: 25,
        speedMps: 1.25,
        launchCooldownMs: 1750,
        attack: {
            mode: 'melee',
            rangeM: 0,
            cooldownMs: 900,
            projectileSpeedMps: null
        }
    }),

    mace_warrior: makeUnit({
        id: 'mace_warrior',
        name: 'Guerrero con maza',
        clanId: 'cavernicola',
        role: 'heavy_damage_melee',
        health: 30,
        damage: 34,
        speedMps: 0.5,
        launchCooldownMs: 3000,
        attack: {
            mode: 'melee',
            rangeM: 0,
            cooldownMs: 1500,
            projectileSpeedMps: null
        }
    }),

    mage: makeUnit({
        id: 'mage',
        name: 'Mago',
        clanId: 'clero',
        role: 'area_ranged',
        health: 30,
        damage: 12,
        speedMps: 1,
        launchCooldownMs: 2500,
        attack: {
            mode: 'projectile',
            rangeM: 2,
            cooldownMs: 1000,
            projectileSpeedMps: 2
        },
        abilities: [{
            id: 'fireball_splash',
            type: 'area_damage',
            priority: 3,
            parameters: {
                radiusM: 1,
                secondaryDamageMultiplier: 0.1
            }
        }]
    }),

    healer: makeUnit({
        id: 'healer',
        name: 'Curandero',
        clanId: 'clero',
        role: 'healer',
        health: 15,
        damage: 0,
        speedMps: 0.5,
        launchCooldownMs: 2500,
        attack: null,
        capabilities: {
            canAttack: false,
            selectsEnemyTargets: false
        },
        abilities: [{
            id: 'area_healing',
            type: 'area_healing',
            priority: 3,
            parameters: {
                targetSelectionRangeM: 5,
                healingRadiusM: 1.5,
                healingFractionOfMaxHealth: 0.1,
                intervalMs: 3000,
                maxLockedTargets: 1,
                selection: [
                    'nearest_valid_wounded_ally',
                    'greatest_missing_health_on_distance_tie',
                    'random_on_remaining_tie'
                ],
                releaseTargetWhen: [
                    'dead',
                    'changes_side',
                    'becomes_unavailable'
                ]
            }
        }]
    }),

    horse_warrior: makeUnit({
        id: 'horse_warrior',
        name: 'Guerrero con caballo',
        clanId: 'bosque',
        role: 'mounted_melee',
        health: 50,
        damage: 17,
        speedMps: 1.75,
        launchCooldownMs: 2000,
        attack: {
            mode: 'melee',
            rangeM: 0,
            cooldownMs: 1000,
            projectileSpeedMps: null
        }
    }),

    horse_archer: makeUnit({
        id: 'horse_archer',
        name: 'Arquero con caballo',
        clanId: 'bosque',
        role: 'mounted_ranged',
        health: 35,
        damage: 17,
        speedMps: 1.5,
        launchCooldownMs: 2500,
        attack: {
            mode: 'projectile',
            rangeM: 3,
            cooldownMs: 1000,
            projectileSpeedMps: 2
        }
    }),

    dove: makeUnit({
        id: 'dove',
        name: 'Paloma',
        clanId: 'cielo',
        role: 'front_runner',
        health: 10,
        damage: 0,
        speedMps: 3,
        launchCooldownMs: 1000,
        attack: null,
        capabilities: {
            canAttack: false,
            selectsEnemyTargets: false,
            stopsAtEnemyContact: false,
            passesThroughEnemyUnits: true,
            blocksEnemyAdvance: false
        }
    }),

    judas: makeUnit({
        id: 'judas',
        name: 'Judas',
        clanId: 'cielo',
        role: 'conversion',
        health: 1,
        damage: 0,
        speedMps: 0.1,
        launchCooldownMs: 5000,
        attack: {
            mode: 'conversion_projectile',
            rangeM: 2,
            cooldownMs: 5000,
            projectileSpeedMps: 2
        },
        abilities: [{
            id: 'conversion',
            type: 'convert_enemy',
            priority: 3,
            parameters: {
                firstShotDelayMs: 0,
                repeatShotIntervalMs: 5000,
                cooldownAfterConversionMs: 10000,
                projectileSpeedMps: 2,
                preserveCurrentHealth: true,
                preserveDamage: true,
                preserveOtherStatistics: true,
                preserveActiveEffects: true,
                changeSideImmediately: true,
                releaseTargetAfterConversion: true
            }
        }]
    }),

    illusionist_warrior: makeUnit({
        ...BASIC_UNITS.warrior,
        id: 'illusionist_warrior',
        name: 'Guerrero con aspecto de arquero',
        clanId: 'ilusionista',
        shared: false,
        appearance: {
            profileId: 'archer',
            disguiseOnly: true,
            combatIdentityUnitId: 'warrior'
        }
    }),

    illusionist_dove: makeUnit({
        ...UNIT_DEFINITIONS_DOVE_PLACEHOLDER(),
        id: 'illusionist_dove',
        name: 'Paloma con aspecto de guerrero con caballo',
        clanId: 'ilusionista',
        shared: false,
        appearance: {
            profileId: 'horse_warrior',
            disguiseOnly: true,
            combatIdentityUnitId: 'dove'
        }
    })
};

function UNIT_DEFINITIONS_DOVE_PLACEHOLDER() {
    return {
        id: 'dove',
        name: 'Paloma',
        clanId: 'cielo',
        shared: false,
        role: 'front_runner',
        health: 10,
        damage: 0,
        speedMps: 3,
        launchCooldownMs: 1000,
        attack: null,
        abilities: [],
        capabilities: {
            canAttack: false,
            canBeAttacked: true,
            selectsEnemyTargets: false,
            stopsAtEnemyContact: false,
            passesThroughEnemyUnits: true,
            blocksEnemyAdvance: false
        },
        availability: {
            mode: 'unlimited',
            usesPerBattle: null
        }
    };
}

const COMMON_UNIT_IDS = ['warrior', 'archer', 'squire'];

const CLAN_DEFINITIONS = [
    {
        id: 'cazador',
        name: 'Clan Cazador',
        exclusiveUnitIds: ['shield_archer', 'spiked_squire']
    },
    {
        id: 'colosal',
        name: 'Clan Colosal',
        exclusiveUnitIds: ['heavy_squire', 'hare']
    },
    {
        id: 'cavernicola',
        name: 'Clan Cavernícola',
        exclusiveUnitIds: ['unshielded_warrior', 'mace_warrior']
    },
    {
        id: 'clero',
        name: 'Clan del Clero',
        exclusiveUnitIds: ['mage', 'healer']
    },
    {
        id: 'bosque',
        name: 'Clan del Bosque',
        exclusiveUnitIds: ['horse_warrior', 'horse_archer']
    },
    {
        id: 'cielo',
        name: 'Clan del Cielo',
        exclusiveUnitIds: ['dove', 'judas']
    },
    {
        id: 'ilusionista',
        name: 'Clan Ilusionista',
        exclusiveUnitIds: ['illusionist_warrior', 'illusionist_dove']
    }
];

const CLANS = Object.fromEntries(
    CLAN_DEFINITIONS.map(clan => [
        clan.id,
        {
            ...clan,
            initialUnitIds: [
                ...COMMON_UNIT_IDS,
                ...clan.exclusiveUnitIds
            ]
        }
    ])
);

const UNITS = UNIT_DEFINITIONS;

const RULES = {
    base: {
        health: 50,
        speedMps: 1,
        damage: 17,
        attackCooldownMs: 1000,
        launchCooldownMs: 1500,
        abilityCooldownMs: 1000,
        projectileSpeedMps: 2,
        effectDurationMs: 5000
    },

    battlefield: {
        laneCount: 4,
        laneLengthM: 12,
        movementStepM: 0.05,
        rangeToleranceM: 0.05,
        // Alcance cuerpo a cuerpo hacia atrás: lo que avanza en un paso la
        // unidad más rápida (3 m/s × 50 ms). Sin él, una liebre podía pasar
        // de estar delante a estar detrás sin que el guerrero la alcanzara.
        meleeReachBehindM: 0.15,
        alliedUnitsCollide: false,
        enemiesStopAtContact: true,
        projectilesMoveIndependentlyOfLockedTarget: true,
        projectilesDamageEnemiesOnly: true,
        targetLockEnabled: true,
        targetSelection: [
            'nearest_enemy',
            'greatest_remaining_health_on_distance_tie',
            'random_on_remaining_tie'
        ]
    },

    movement: {
        minimumSpeedMps: 0,
        maximumSpeedReduction: 1,
        positionsMustUseMovementStep: true,
        useTimeAccumulator: true
    },

    effects: {
        defaultPriority: 3,
        maximumPriority: 50,
        compatibleEqualPriorityEffectsAccumulate: true,
        incompatibleEffectsCancelRegardlessOfPriority: true,
        effectsMayBeRemovedEarly: true,
        speedCannotBecomeNegative: true
    },

    army: {
        maximumSelectedUnitTypes: 6,
        initialUnlockedUnitTypes: 5,
        initiallyEmptySlots: 1,
        initialClanRosterIncludesThreeSharedAndTwoExclusive: true,
        unitAvailability: 'unlimited'
    },

    launching: {
        automaticByDefault: true,
        manualLaunchingAvailable: true,
        alwaysHasSelectedUnit: true,
        defaultSelection: 'shortest_launch_cooldown',
        launchingResetsAllUnitLaunchCooldowns: true,
        changingSelectionResetsCooldowns: false,
        automaticLaunchOnlyUsesSelectedUnit: true
    },

    battle: {
        maximumDurationMs: 180000,
        initialProgressPercent: 50,
        frontImpactPercent: 2,
        immediateVictoryPercent: 100,
        timeVictoryMinimumPercent: 75,
        drawWhenNeitherTeamReachesTimeVictoryMinimum: true
    },

    speed: {
        singlePlayerMultipliers: [1, 2],
        multiplayerMultipliers: [1],
        accelerationAffectsEntireSimulation: true,
        // Ritmo base de la batalla: 1 segundo real avanza 0,9 s de simulación
        // (dic 2026: batalla ligeramente más lenta). Afecta a todo por igual.
        battlePace: 0.9
    },

    spartacus: {
        chargesPerBattle: 2,
        firstChargeAfterMs: 60000,
        nextChargeAfterUseMs: 60000,
        unitsPerActivation: 8,
        oneUnitPerLane: true,
        manualActivation: true,
        onlyOneChargeAvailableOrCharging: true,
        onlyLaunchesIfSelectedUnitIsReady: true,
        launchingResetsAllUnitLaunchCooldowns: true
    },

    territory: {
        initialProvincesPerTeam: 3,
        conquestProtectionMs: 60000,
        conquestProtectionAppliesAgainstPreviousOwnerOnly: true,
        initialCapitalProtectionMs: 180000,
        initialCapitalProtectionOnly: true,
        neutralProvincesHaveCapitals: false,
        maximumConcurrentAttacksPerPlayer: 1,
        maximumManualDefensesPerPlayer: 1,
        maximumManualBattlesPerPlayer: 1,
        attackAndManualDefenseCannotBeControlledTogether: true,
        attackerCanAbandonWhenDefenderProgressAtMostPercent: 60,
        abandonmentThresholdIsInclusive: true,
        attackPenaltyAfterAbandonmentMs: 15000
    },

    garrisons: {
        defaultDefenseIsAutomatic: true,
        maximumRandomUnitTypes: 6,
        randomSelectionWithoutReplacement: true,
        compositionFixedDuringBattle: true,
        automaticGarrisonsConsumeLimitedUses: false
    },

    bots: {
        cpuBaseLaunchCooldownMs: 1650,
        humanBaseLaunchCooldownMs: 1500,
        useProportionalLaunchCooldownScaling: true,
        attackProbabilityPerHumanBattleStart: 0.5,
        offensiveAiOnlyAfterHumanStartsBattle: true,
        neutralBotsCanAttack: false,
        // IA de carriles de los ejércitos de CPU en campaña
        // (lib/guerra7/battleAi.js): 'easy' o 'normal'.
        battleAiDifficulty: 'easy'
    },

    multiplayer: {
        sizes: {
            small: {
                assignableProvinces: 12,
                teams: 4,
                neutralProvinces: 2,
                totalProvinces: 14,
                durationMs: 600000
            },
            medium: {
                assignableProvinces: 18,
                teams: 6,
                neutralProvinces: 2,
                totalProvinces: 20,
                durationMs: 1200000
            },
            large: {
                assignableProvinces: 24,
                teams: 8,
                neutralProvinces: 2,
                totalProvinces: 26,
                durationMs: 1800000
            }
        },
        startAnimationMs: 5000,
        fixedCombatSpeed: 1,
        abandonedCampaignGraceMs: 120000
    },

    singlePlayer: {
        goal: 'conquer_all_provinces',
        savedCampaignRank: 'WHITELIST',
        maximumSavedCampaignsPerUser: 1,
        automaticSaveAfterImportantEvents: true
    },

    rewards: {
        controlledNormalProvince: 50,
        controlledCapital: 100,
        conquest: 30,
        defensiveVictory: 20,
        duplicateCapturedUnit: 20,
        unitUnlockCost: 20,
        crownsCarryBetweenCampaigns: false
    }
};

function getInitialUnitIdsForClan(clanId) {
    const clan = CLANS[clanId];

    if (!clan) {
        throw new Error(`Clan desconocido: ${clanId}`);
    }

    return [...clan.initialUnitIds];
}

function getUnitDefinition(unitId) {
    const unit = UNITS[unitId];

    if (!unit) {
        throw new Error(`Unidad desconocida: ${unitId}`);
    }

    return unit;
}

function calculateCpuLaunchCooldownMs(humanLaunchCooldownMs) {
    if (
        typeof humanLaunchCooldownMs !== 'number' ||
        !Number.isFinite(humanLaunchCooldownMs) ||
        humanLaunchCooldownMs <= 0
    ) {
        throw new TypeError('El tiempo de lanzamiento debe ser un número positivo.');
    }

    return Math.round(
        humanLaunchCooldownMs *
        (RULES.bots.cpuBaseLaunchCooldownMs / RULES.bots.humanBaseLaunchCooldownMs)
    );
}

function getCpuLaunchCooldownMs(unitId) {
    return calculateCpuLaunchCooldownMs(
        getUnitDefinition(unitId).launchCooldownMs
    );
}

function getDefaultSelectedUnitId(unitIds) {
    if (!Array.isArray(unitIds) || unitIds.length === 0) {
        throw new TypeError('Se necesita al menos una unidad desbloqueada.');
    }

    return [...unitIds].sort((a, b) => {
        return getUnitDefinition(a).launchCooldownMs -
            getUnitDefinition(b).launchCooldownMs;
    })[0];
}

function validateArmySelection(selectedUnitIds, unlockedUnitIds) {
    if (!Array.isArray(selectedUnitIds) || !Array.isArray(unlockedUnitIds)) {
        return { valid: false, reason: 'invalid_arrays' };
    }

    if (selectedUnitIds.length < 1) {
        return { valid: false, reason: 'empty_army' };
    }

    if (selectedUnitIds.length > RULES.army.maximumSelectedUnitTypes) {
        return { valid: false, reason: 'too_many_unit_types' };
    }

    if (new Set(selectedUnitIds).size !== selectedUnitIds.length) {
        return { valid: false, reason: 'duplicate_unit' };
    }

    const unlocked = new Set(unlockedUnitIds);

    for (const unitId of selectedUnitIds) {
        if (!UNITS[unitId]) {
            return { valid: false, reason: 'unknown_unit' };
        }

        if (!unlocked.has(unitId)) {
            return { valid: false, reason: 'unit_not_unlocked' };
        }
    }

    return { valid: true, reason: null };
}

deepFreeze(CLANS);
deepFreeze(UNITS);
deepFreeze(RULES);

// Estado de las reglas que ningún código lee (Fase 5). No se borran porque
// forman parte de la especificación del juego:
// - documented: describen un comportamiento que el motor ya implementa
//   por su cuenta; cambiarlas NO cambia el juego.
// - notImplemented: funciones previstas que todavía no existen.
// test/guerra7RuleStatus.test.js exige que toda regla sin consumidores
// figure aquí, para que una regla nueva no quede olvidada.
const RULE_STATUS = Object.freeze({
    documented: Object.freeze([
        'army.initialClanRosterIncludesThreeSharedAndTwoExclusive',
        'army.unitAvailability',
        'base.abilityCooldownMs',
        'base.attackCooldownMs',
        'battle.drawWhenNeitherTeamReachesTimeVictoryMinimum',
        'battlefield.alliedUnitsCollide',
        'battlefield.enemiesStopAtContact',
        'battlefield.projectilesDamageEnemiesOnly',
        'battlefield.projectilesMoveIndependentlyOfLockedTarget',
        'battlefield.targetLockEnabled',
        'battlefield.targetSelection',
        'bots.cpuBaseLaunchCooldownMs',
        'bots.humanBaseLaunchCooldownMs',
        'bots.offensiveAiOnlyAfterHumanStartsBattle',
        'bots.useProportionalLaunchCooldownScaling',
        'effects.compatibleEqualPriorityEffectsAccumulate',
        'effects.effectsMayBeRemovedEarly',
        'effects.incompatibleEffectsCancelRegardlessOfPriority',
        'effects.speedCannotBecomeNegative',
        'garrisons.compositionFixedDuringBattle',
        'garrisons.defaultDefenseIsAutomatic',
        'launching.alwaysHasSelectedUnit',
        'launching.automaticLaunchOnlyUsesSelectedUnit',
        'launching.changingSelectionResetsCooldowns',
        'launching.defaultSelection',
        'launching.launchingResetsAllUnitLaunchCooldowns',
        'movement.maximumSpeedReduction',
        'movement.minimumSpeedMps',
        'movement.positionsMustUseMovementStep',
        'movement.useTimeAccumulator',
        'multiplayer.fixedCombatSpeed',
        'multiplayer.sizes.small.assignableProvinces',
        'multiplayer.sizes.small.neutralProvinces',
        'multiplayer.sizes.small.totalProvinces',
        'rewards.crownsCarryBetweenCampaigns',
        'spartacus.launchingResetsAllUnitLaunchCooldowns',
        'spartacus.manualActivation',
        'spartacus.oneUnitPerLane',
        'spartacus.onlyLaunchesIfSelectedUnitIsReady',
        'spartacus.onlyOneChargeAvailableOrCharging',
        'spartacus.unitsPerActivation',
        'speed.accelerationAffectsEntireSimulation',
        'speed.multiplayerMultipliers',
        'territory.attackAndManualDefenseCannotBeControlledTogether',
        'territory.conquestProtectionAppliesAgainstPreviousOwnerOnly',
        'territory.initialProvincesPerTeam',
        'territory.maximumManualBattlesPerPlayer',
        'territory.maximumManualDefensesPerPlayer',
        'territory.neutralProvincesHaveCapitals'
    ]),
    notImplemented: Object.freeze([
        'garrisons.automaticGarrisonsConsumeLimitedUses',
        'garrisons.maximumRandomUnitTypes',
        'garrisons.randomSelectionWithoutReplacement',
        'multiplayer.abandonedCampaignGraceMs',
        'multiplayer.sizes.large.assignableProvinces',
        'multiplayer.sizes.large.durationMs',
        'multiplayer.sizes.large.neutralProvinces',
        'multiplayer.sizes.large.teams',
        'multiplayer.sizes.large.totalProvinces',
        'multiplayer.sizes.medium.assignableProvinces',
        'multiplayer.sizes.medium.durationMs',
        'multiplayer.sizes.medium.neutralProvinces',
        'multiplayer.sizes.medium.teams',
        'multiplayer.sizes.medium.totalProvinces',
        'multiplayer.startAnimationMs',
        'rewards.duplicateCapturedUnit',
        'singlePlayer.automaticSaveAfterImportantEvents',
        'singlePlayer.goal',
        'singlePlayer.maximumSavedCampaignsPerUser',
        'singlePlayer.savedCampaignRank',
        'territory.abandonmentThresholdIsInclusive',
        'territory.attackPenaltyAfterAbandonmentMs',
        'territory.attackerCanAbandonWhenDefenderProgressAtMostPercent'
    ])
});

module.exports = {
    CLANS,
    UNITS,
    RULES,
    RULE_STATUS,
    COMMON_UNIT_IDS,
    getInitialUnitIdsForClan,
    getUnitDefinition,
    calculateCpuLaunchCooldownMs,
    getCpuLaunchCooldownMs,
    getDefaultSelectedUnitId,
    validateArmySelection
};
