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
    appearance = {},
    retired = false
}) {
    return {
        id,
        name,
        clanId,
        shared,
        role,
        // Retirada (dic 2026): sigue definida para que el motor y las
        // partidas guardadas la entiendan, pero ningún clan la trae y no
        // sale en el catálogo.
        retired,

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
        // Dic 2026: más alcance (3 → 4 m) a cambio de menos vida (35 → 26).
        // Con 4,5 m o más las batallas se atascaban (96 % de tablas).
        health: 26,
        damage: 17,
        speedMps: 1,
        launchCooldownMs: 2000,
        attack: {
            mode: 'projectile',
            rangeM: 5,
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
        health: 40,
        damage: 17,
        speedMps: 1,
        launchCooldownMs: 2500,
        attack: {
            mode: 'projectile',
            rangeM: 4,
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
        retired: true,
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
        launchCooldownMs: 2000,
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
        retired: true,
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
        launchCooldownMs: 2000,
        attack: {
            mode: 'projectile',
            rangeM: 3,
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
        retired: true,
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
        health: 55,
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
        launchCooldownMs: 2000,
        attack: {
            mode: 'projectile',
            rangeM: 4,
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
        launchCooldownMs: 2000,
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
        retired: true,
        name: 'Judas',
        clanId: 'cielo',
        role: 'conversion',
        health: 1,
        damage: 0,
        speedMps: 0.1,
        launchCooldownMs: 5000,
        attack: {
            mode: 'conversion_projectile',
            rangeM: 3,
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

    // Dic 2026 · Clan de la Montaña.
    // Golem: lento y de poco daño; su roca recorre todo el carril,
    // golpea una vez a cada enemigo y lo empuja 5 m hacia su base. Con 5 s
    // de recarga un solo golem congelaba el carril (las tropas a 1 m/s
    // recuperan 5 m justo en 5 s); con 6,5 s pueden avanzar 1,5 m entre
    // rocas. Antes iba a 0,1 m/s y no llegaba nunca al frente (equilibrio,
    // dic 2026): a 0,4 m/s cruza el carril en unos 30 s.
    golem: makeUnit({
        id: 'golem',
        name: 'Golem',
        clanId: 'montana',
        role: 'siege_control',
        health: 260,
        damage: 6,
        speedMps: 0.4,
        launchCooldownMs: 6000,
        attack: {
            mode: 'boulder',
            rangeM: 7,
            cooldownMs: 6500,
            projectileSpeedMps: 3
        },
        abilities: [{
            id: 'boulder_knockback',
            type: 'knockback',
            priority: 3,
            parameters: {
                knockbackM: 5,
                // Tras un empujón, la unidad no puede volver a ser empujada
                // durante 5 s: sin esto, varios golems bloqueaban el carril.
                knockbackImmunityMs: 5000,
                piercesWholeLane: true,
                hitsEachEnemyOnce: true
            }
        }]
    }),

    // Catapulta: se despliega a 1 m de su propia base y nunca avanza.
    // Daño completo en 2 m alrededor del impacto, cada 5 s.
    catapult: makeUnit({
        id: 'catapult',
        name: 'Catapulta',
        clanId: 'montana',
        role: 'stationary_artillery',
        health: 70,
        damage: 22,
        speedMps: 0,
        launchCooldownMs: 4500,
        attack: {
            mode: 'projectile',
            rangeM: 9,
            cooldownMs: 5000,
            projectileSpeedMps: 4
        },
        capabilities: {
            stationary: true,
            deployOffsetM: 1
        },
        abilities: [{
            id: 'catapult_splash',
            type: 'area_damage',
            priority: 3,
            parameters: {
                radiusM: 2,
                secondaryDamageMultiplier: 1
            }
        }]
    }),

    // Dic 2026 · Tropas de capital: no son de ningún clan. Quien conquista
    // una capital recibe una de ellas al azar (campaignBattleManager).
    // Valores ajustados con el laboratorio (lib/guerra7/balanceLab.js y
    // test/guerra7CapitalUnits.test.js): como sexta tropa rinden como una
    // tropa de clan más, sin ser obligatorias ni inútiles.
    //
    // Ametrallador: ráfagas muy rápidas a corta distancia. Al empezar a
    // disparar queda «encendido»; en cuanto no tiene ningún enemigo a su
    // alcance, cae (se le acaba la munición).
    machine_gunner: makeUnit({
        id: 'machine_gunner',
        name: 'Ametrallador',
        role: 'burst_ranged',
        health: 50,
        damage: 7,
        speedMps: 1,
        launchCooldownMs: 2000,
        attack: {
            mode: 'projectile',
            rangeM: 5,
            cooldownMs: 250,
            projectileSpeedMps: 6
        },
        abilities: [{
            id: 'last_belt',
            type: 'dies_without_targets',
            priority: 3,
            parameters: {
                armsOnFirstTarget: true
            }
        }],
        capabilities: {
            capitalReward: true
        }
    }),

    // Instructor de palomas: no ataca; avanza despacio, aguanta golpes y a
    // los 1,5 s suelta una paloma (la del Clan del Cielo). Con dos o tres
    // palomas por instructor el laboratorio daba hasta un 83 % de victorias
    // con la política táctica; con una queda a la altura de la liebre.
    dove_trainer: makeUnit({
        id: 'dove_trainer',
        name: 'Instructor de palomas',
        role: 'summoner',
        health: 70,
        damage: 0,
        speedMps: 0.5,
        launchCooldownMs: 2500,
        attack: null,
        capabilities: {
            canAttack: false,
            selectsEnemyTargets: false,
            capitalReward: true
        },
        abilities: [{
            id: 'dove_training',
            type: 'summon_units',
            priority: 3,
            parameters: {
                unitTypeId: 'dove',
                firstSummonAfterMs: 1500,
                intervalMs: 5000,
                maxSummons: 1
            }
        }]
    }),

    // --- Tropas nuevas (equilibrio, dic 2026) -------------------------------

    // Halcón (Clan del Cielo): cazador rápido y frágil. Persigue primero a
    // los corredores (liebres y palomas), que casi nada frenaba.
    // Espadachín (tropa aleatoria): cada golpe que recibe le hace atacar un
    // 20 % más rápido (hasta ×3).
    swordsman: makeUnit({
        id: 'swordsman',
        name: 'Espadachín',
        clanId: null,
        role: 'melee',
        health: 100,
        damage: 5,
        speedMps: 1,
        launchCooldownMs: 4000,
        attack: {
            mode: 'melee',
            cooldownMs: 1000
        },
        abilities: [{
            id: 'frenzy',
            type: 'frenzy_on_hit',
            parameters: { attackSpeedPerHit: 0.2, maxStacks: 10 }
        }],
        capabilities: { randomReward: true }
    }),

    // Caballo mareado (tropa aleatoria): no frena ante enemigos, los
    // atraviesa y hace 6 de daño a cada uno con el que se cruza.
    dizzy_horse: makeUnit({
        id: 'dizzy_horse',
        name: 'Caballo mareado',
        clanId: null,
        role: 'trampler',
        health: 120,
        damage: 6,
        speedMps: 2.5,
        launchCooldownMs: 4000,
        attack: null,
        abilities: [{
            id: 'trample',
            type: 'trample',
            parameters: { damage: 6 }
        }],
        capabilities: {
            canAttack: false,
            selectsEnemyTargets: false,
            stopsAtEnemyContact: false,
            passesThroughEnemyUnits: true,
            blocksEnemyAdvance: false,
            randomReward: true
        }
    }),

    falcon: makeUnit({
        id: 'falcon',
        name: 'Halcón',
        clanId: 'cielo',
        role: 'hunter',
        health: 25,
        damage: 10,
        speedMps: 2,
        launchCooldownMs: 2000,
        attack: {
            mode: 'projectile',
            rangeM: 3,
            cooldownMs: 800,
            projectileSpeedMps: 8
        },
        capabilities: {
            targetPriority: 'runners'
        }
    }),

    // Hondero (Clan Cavernícola): tiro corto y algo de aguante. Era lo que
    // le faltaba al clan: sin nada a distancia, los arqueros lo deshacían.
    slinger: makeUnit({
        id: 'slinger',
        name: 'Hondero',
        clanId: 'cavernicola',
        role: 'ranged',
        health: 40,
        damage: 14,
        speedMps: 1,
        launchCooldownMs: 2000,
        attack: {
            mode: 'projectile',
            rangeM: 3.5,
            cooldownMs: 1000,
            projectileSpeedMps: 4
        }
    }),

    // Abanderado (Clan del Clero): no ataca; los aliados de su carril que
    // tiene cerca hacen más daño mientras siga en pie.
    standard_bearer: makeUnit({
        id: 'standard_bearer',
        name: 'Abanderado',
        clanId: 'clero',
        role: 'support',
        health: 60,
        damage: 0,
        speedMps: 0.8,
        launchCooldownMs: 3000,
        attack: null,
        abilities: [{
            id: 'rally',
            type: 'damage_aura',
            priority: 3,
            parameters: {
                radiusM: 2,
                damageMultiplier: 1.25
            }
        }]
    }),

    // Trampero (Clan Cazador): su red deja quieto al blanco un momento.
    // Apunta primero a los corredores.
    trapper: makeUnit({
        id: 'trapper',
        name: 'Trampero',
        clanId: 'cazador',
        role: 'controller',
        health: 40,
        damage: 6,
        speedMps: 1,
        launchCooldownMs: 2000,
        attack: {
            mode: 'projectile',
            rangeM: 3.5,
            cooldownMs: 2500,
            projectileSpeedMps: 5
        },
        abilities: [{
            id: 'net',
            type: 'snare_on_hit',
            priority: 3,
            parameters: {
                speedMultiplier: 0,
                durationMs: 2000
            }
        }],
        capabilities: {
            targetPriority: 'runners'
        }
    }),

    // Ariete (tropa de capital): lento y duro, sin ataque. Si llega al
    // frente, su impacto vale el doble.
    battering_ram: makeUnit({
        id: 'battering_ram',
        name: 'Ariete',
        role: 'siege',
        health: 200,
        damage: 0,
        speedMps: 0.5,
        launchCooldownMs: 4000,
        attack: null,
        capabilities: {
            canAttack: false,
            selectsEnemyTargets: false,
            capitalReward: true,
            frontImpactMultiplier: 2
        }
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
        launchCooldownMs: 1500,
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

// Tropas que se ganan al conquistar una capital (una al azar de las que el
// país aún no tenga).
const CAPITAL_REWARD_UNIT_IDS = Object.freeze(['machine_gunner', 'dove_trainer', 'battering_ram']);
// Tropas aleatorias: tras ganar un ataque o una defensa, a veces (al azar)
// se gana una que aún no se tenga.
const RANDOM_REWARD_UNIT_IDS = Object.freeze(['swordsman', 'dizzy_horse']);

// Dic 2026: ocho clanes. Cada uno tiene dos tropas exclusivas y una
// doctrina: una ventaja pasiva sobre sus propias tropas que se aplica al
// crear cada unidad en las batallas de campaña (combatSimulator). En una
// sala no puede haber dos jugadores del mismo clan.
//
// modifiers: { appliesTo, stat, multiplier | addM }
//   appliesTo: 'all' | 'melee' | 'ranged' | 'shielded'
//   stat: 'health' | 'damage' | 'speedMps' | 'rangeM' | 'launchCooldownMs'
//         | 'attackCooldownMs' (tiempo entre ataques: < 1 ataca más deprisa)
//
// Dic 2026 (v1.2.3.10): dos clanes de doctrina pura, sin tropas
// exclusivas (exclusiveUnitIds vacío): solo juegan con las tres comunes y,
// a cambio, cambian las estadísticas de todo su ejército.
// Multiplicadores de los clanes de doctrina pura, medidos con el
// laboratorio de equilibrio con doctrinas (IA difícil + extrema, 10 clanes,
// 4 semillas): Rayo 46 %, Titán 48 % (el resto entre 41 y 66 %).
// Son muy sensibles: con ×0,8 el Rayo ganaba el 73 % y, con el Titán a
// ×1,15 o más de lentitud, el Titán bajaba a menos del 30 %.
const CLAN_TUNING = {
    rayo: { launch: 0.94, speed: 1.06, attack: 0.94 },
    titan: { health: 1.5, damage: 1.4, launch: 1.1, speed: 0.9, attack: 1.1 }
};

const CLAN_DEFINITIONS = [
    {
        id: 'cazador',
        name: 'Clan Cazador',
        motto: 'Ningún blanco escapa.',
        exclusiveUnitIds: ['shield_archer', 'trapper'],
        doctrine: {
            id: 'hawk_eye',
            name: 'Ojo de halcón',
            description: 'Sus tiradores alcanzan medio metro más lejos.',
            summary: 'Tiradores con más alcance',
            modifiers: [{ appliesTo: 'ranged', stat: 'rangeM', addM: 0.5 }]
        }
    },
    {
        id: 'colosal',
        name: 'Clan Colosal',
        motto: 'Somos la muralla.',
        exclusiveUnitIds: ['heavy_squire', 'hare'],
        doctrine: {
            id: 'living_wall',
            name: 'Muralla viva',
            description: 'Sus tropas con escudo tienen un 25 % más de vida.',
            summary: '+25 % vida con escudo',
            modifiers: [{ appliesTo: 'shielded', stat: 'health', multiplier: 1.25 }]
        }
    },
    {
        id: 'cavernicola',
        name: 'Clan Cavernícola',
        motto: 'Primero se golpea, luego se piensa.',
        exclusiveUnitIds: ['slinger', 'mace_warrior'],
        doctrine: {
            id: 'fury',
            name: 'Furia',
            description: 'Su cuerpo a cuerpo hace un 15 % más de daño.',
            summary: '+15 % daño cuerpo a cuerpo',
            modifiers: [{ appliesTo: 'melee', stat: 'damage', multiplier: 1.15 }]
        }
    },
    {
        id: 'clero',
        name: 'Clan del Clero',
        motto: 'La fe sostiene la línea.',
        exclusiveUnitIds: ['mage', 'standard_bearer'],
        doctrine: {
            id: 'blessing',
            name: 'Bendición',
            description: 'Todas sus tropas tienen un 10 % más de vida.',
            summary: '+10 % vida a todas',
            modifiers: [{ appliesTo: 'all', stat: 'health', multiplier: 1.1 }]
        }
    },
    {
        id: 'bosque',
        name: 'Clan del Bosque',
        motto: 'Llegamos antes que el rumor.',
        exclusiveUnitIds: ['horse_warrior', 'horse_archer'],
        doctrine: {
            id: 'gallop',
            name: 'Galope',
            description: 'Todas sus tropas avanzan un 10 % más deprisa.',
            summary: '+10 % velocidad a todas',
            modifiers: [{ appliesTo: 'all', stat: 'speedMps', multiplier: 1.1 }]
        }
    },
    {
        id: 'cielo',
        name: 'Clan del Cielo',
        motto: 'El viento sopla a nuestro favor.',
        exclusiveUnitIds: ['dove', 'falcon'],
        doctrine: {
            id: 'tailwind',
            name: 'Viento de cola',
            description: 'Recluta tropas un 10 % más rápido.',
            summary: 'Recluta un 10 % más rápido',
            modifiers: [{ appliesTo: 'all', stat: 'launchCooldownMs', multiplier: 0.9 }]
        }
    },
    {
        id: 'ilusionista',
        name: 'Clan Ilusionista',
        motto: 'Lo que ves no es lo que llega.',
        exclusiveUnitIds: ['illusionist_warrior', 'illusionist_dove'],
        doctrine: {
            id: 'mirage',
            name: 'Espejismo',
            description: 'Todas sus tropas hacen un 10 % más de daño.',
            summary: '+10 % daño a todas',
            modifiers: [{ appliesTo: 'all', stat: 'damage', multiplier: 1.1 }]
        }
    },
    {
        id: 'montana',
        name: 'Clan de la Montaña',
        motto: 'La montaña no retrocede.',
        exclusiveUnitIds: ['golem', 'catapult'],
        doctrine: {
            id: 'stone_skin',
            name: 'Piel de piedra',
            description: 'Todas sus tropas tienen un 15 % más de vida.',
            summary: '+15 % vida a todas',
            modifiers: [{ appliesTo: 'all', stat: 'health', multiplier: 1.15 }]
        }
    },
    {
        id: 'rayo',
        name: 'Clan del Rayo',
        motto: 'Antes de que suene el trueno.',
        exclusiveUnitIds: [],
        doctrine: {
            id: 'lightning',
            name: 'Relámpago',
            description: 'Sin tropas propias: todas sus tropas se reclutan, avanzan y atacan un 6 % más deprisa.',
            summary: '+6 % más rápido en todo',
            modifiers: [
                { appliesTo: 'all', stat: 'launchCooldownMs', multiplier: CLAN_TUNING.rayo.launch },
                { appliesTo: 'all', stat: 'speedMps', multiplier: CLAN_TUNING.rayo.speed },
                { appliesTo: 'all', stat: 'attackCooldownMs', multiplier: CLAN_TUNING.rayo.attack }
            ]
        }
    },
    {
        id: 'titan',
        name: 'Clan Titán',
        motto: 'Despacio, pero no se nos derriba.',
        exclusiveUnitIds: [],
        doctrine: {
            id: 'titan_blood',
            name: 'Sangre de titán',
            description: 'Sin tropas propias: todas sus tropas tienen +50 % de vida y +40 % de daño, pero se reclutan, avanzan y atacan un 10 % más despacio.',
            summary: '+50 % vida, +40 % daño, lento',
            modifiers: [
                { appliesTo: 'all', stat: 'health', multiplier: CLAN_TUNING.titan.health },
                { appliesTo: 'all', stat: 'damage', multiplier: CLAN_TUNING.titan.damage },
                { appliesTo: 'all', stat: 'launchCooldownMs', multiplier: CLAN_TUNING.titan.launch },
                { appliesTo: 'all', stat: 'speedMps', multiplier: CLAN_TUNING.titan.speed },
                { appliesTo: 'all', stat: 'attackCooldownMs', multiplier: CLAN_TUNING.titan.attack }
            ]
        }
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

    clans: {
        // Dos jugadores de la misma sala no pueden compartir clan; las IA
        // reciben, mientras queden, clanes que ningún jugador haya elegido.
        uniquePerRoom: true,
        doctrinesEnabled: true
    },

    campaign: {
        // Duración elegible por el anfitrión: de 7 a 40 minutos en saltos de 3.
        durationMinMinutes: 7,
        durationMaxMinutes: 40,
        durationStepMinutes: 3,
        defaultDurationMinutes: 10,
        // El mapa recibe el progreso de cada guerra en curso cada 15 s.
        mapProgressIntervalMs: 15000
    },

    territory: {
        initialProvincesPerTeam: 3,
        conquestProtectionMs: 60000,
        conquestProtectionAppliesAgainstPreviousOwnerOnly: true,
        initialCapitalProtectionMs: 180000,
        initialCapitalProtectionOnly: true,
        neutralProvincesHaveCapitals: false,
        maximumConcurrentAttacksPerPlayer: 1,
        // Un país solo puede tener un ataque en curso, aunque su jugador lo
        // haya dejado en automático. Las defensas simultáneas no tienen límite.
        maximumConcurrentAttacksPerNation: 1,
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
        // (lib/guerra7/battleAi.js): 'easy', 'normal' o 'tactical'.
        battleAiDifficulty: 'tactical'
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

    // Dic 2026 · Dificultad de la IA, elegida por el anfitrión en el lobby.
    // Afecta a los países que controla la IA, al atacar y al defender; la
    // inteligencia de batalla (battleAi, ver battleAi.js) se aplica a todo
    // ejército en automático, también a la defensa automática de los
    // jugadores. La recarga, la agresividad y la regla del 60 % son solo
    // de los países de la IA. arcadePoints: xarcoins por puesto al acabar
    // la campaña (placements, del 1.º en adelante) y para el resto (others).
    aiDifficulty: {
        defaultLevel: 'medium',
        levels: {
            // Tropas al azar por carriles al azar.
            easy: {
                name: 'Fácil',
                battleAi: 'random',
                launchCooldownMultiplier: 1.25,
                attackProbability: 0.3,
                attackTimeVictoryPercent: null,
                arcadePoints: { placements: [15, 10, 8], others: 0 }
            },
            // Responde a los carriles, pero sin un juicio claro. Los
            // xarcoins, como siempre: 20 por participar, +15 al ganador y
            // +8 al segundo.
            medium: {
                name: 'Normal',
                battleAi: 'lanes',
                launchCooldownMultiplier: 1,
                attackProbability: null,
                attackTimeVictoryPercent: null,
                arcadePoints: { placements: [35, 28], others: 20 }
            },
            // Cuerda y coherente (la IA táctica de siempre). En difícil y
            // extremo, un ataque de la IA gana al acabar el tiempo con más
            // del 60 % (el 60 % exacto no basta).
            hard: {
                name: 'Difícil',
                battleAi: 'tactical',
                launchCooldownMultiplier: 0.92,
                attackProbability: 0.7,
                attackTimeVictoryPercent: 60,
                arcadePoints: { placements: [50, 28], others: 20 }
            },
            // Siempre la mejor decisión militar.
            extreme: {
                name: 'Extremo',
                battleAi: 'expert',
                launchCooldownMultiplier: 0.85,
                attackProbability: 0.9,
                attackTimeVictoryPercent: 60,
                arcadePoints: { placements: [100, 50], others: 0 }
            }
        },
        attackTimeVictoryInclusive: false
    },

    randomRewards: {
        enabled: true,
        unitIds: RANDOM_REWARD_UNIT_IDS,
        // Probabilidad por batalla ganada (ataque o defensa).
        chance: 0.15
    },

    capitalRewards: {
        // Al conquistar una capital (de cualquier país), el vencedor recibe
        // una tropa de capital al azar entre las que aún no tenga; si ya
        // tiene todas, cobra coronas (rewards.duplicateCapturedUnit).
        enabled: true,
        unitIds: CAPITAL_REWARD_UNIT_IDS,
        // Si el ejército tiene un hueco libre, la tropa entra directamente.
        autoSelectWhenSlotFree: true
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

const AI_DIFFICULTY_IDS = Object.freeze(Object.keys(RULES.aiDifficulty.levels));

// Nivel de IA resuelto: los null toman los valores de RULES.bots.
function getAiDifficulty(levelId) {
    const id = Object.hasOwn(RULES.aiDifficulty.levels, levelId)
        ? levelId
        : RULES.aiDifficulty.defaultLevel;
    const level = RULES.aiDifficulty.levels[id];
    const multiplier = Number(level.launchCooldownMultiplier);

    return {
        id,
        name: level.name,
        battleAi: level.battleAi || RULES.bots.battleAiDifficulty,
        launchCooldownMultiplier: multiplier > 0 ? multiplier : 1,
        attackProbability: level.attackProbability ?? RULES.bots.attackProbabilityPerHumanBattleStart,
        attackTimeVictoryPercent: level.attackTimeVictoryPercent ?? null,
        attackTimeVictoryInclusive: RULES.aiDifficulty.attackTimeVictoryInclusive === true,
        arcadePoints: {
            placements: [...level.arcadePoints.placements],
            others: level.arcadePoints.others
        }
    };
}

function getInitialUnitIdsForClan(clanId) {
    const clan = CLANS[clanId];

    if (!clan) {
        throw new Error(`Clan desconocido: ${clanId}`);
    }

    return [...clan.initialUnitIds];
}

function getClanDoctrine(clanId) {
    return CLANS[clanId]?.doctrine || null;
}

function doctrineAppliesTo(appliesTo, definition) {
    if (appliesTo === 'all') return true;
    const mode = definition?.attack?.mode || null;
    if (appliesTo === 'melee') return mode === 'melee';
    if (appliesTo === 'ranged') return Boolean(mode) && mode !== 'melee';
    if (appliesTo === 'shielded') {
        return /squire|shield/.test(definition?.id || '') ||
            (definition?.appearance?.profileId || '').includes('squire');
    }
    return false;
}

// Valor de una estadística de una unidad tras la doctrina de su clan.
function applyDoctrineToStat(clanId, unitId, stat, baseValue) {
    if (!RULES.clans.doctrinesEnabled) return baseValue;

    const doctrine = getClanDoctrine(clanId);
    const definition = UNITS[unitId];
    if (!doctrine || !definition) return baseValue;

    let value = baseValue;
    for (const modifier of doctrine.modifiers) {
        if (modifier.stat !== stat) continue;
        if (!doctrineAppliesTo(modifier.appliesTo, definition)) continue;
        if (Number.isFinite(modifier.multiplier)) value *= modifier.multiplier;
        if (Number.isFinite(modifier.addM)) value += modifier.addM;
    }
    return value;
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

    // Un corredor (Liebre, Paloma) no frena a nadie: en automático hace perder
    // la batalla, así que solo sale por defecto si no hay otra tropa.
    const isRunner = unitId => {
        const definition = getUnitDefinition(unitId);
        return !definition.capabilities?.canAttack && definition.capabilities?.passesThroughEnemyUnits === true;
    };

    return [...unitIds].sort((a, b) => {
        return isRunner(a) - isRunner(b) ||
            getUnitDefinition(a).launchCooldownMs - getUnitDefinition(b).launchCooldownMs;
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
    getClanDoctrine,
    applyDoctrineToStat,
    calculateCpuLaunchCooldownMs,
    getCpuLaunchCooldownMs,
    getDefaultSelectedUnitId,
    validateArmySelection,
    CAPITAL_REWARD_UNIT_IDS,
    RANDOM_REWARD_UNIT_IDS,
    AI_DIFFICULTY_IDS,
    getAiDifficulty
};
