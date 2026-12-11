'use strict';

// Guerra 7 · dic 2026: tropas de capital (ametrallador e instructor de
// palomas). No son de ningún clan: se ganan al azar al conquistar una
// capital. Reglas del simulador, recompensa de campaña, IA y equilibrio.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const Simulator = require('../lib/guerra7/combatSimulator');
const BattleAi = require('../lib/guerra7/battleAi');
const Lab = require('../lib/guerra7/balanceLab');
const manager = require('../lib/guerra7/campaignBattleManager');
const {
    CLANS,
    UNITS,
    RULES,
    CAPITAL_REWARD_UNIT_IDS,
    getInitialUnitIdsForClan
} = require('../lib/guerra7/combatConfig');

function battleWith(attackerUnits, defenderUnits) {
    const side = (id, units) => ({
        id,
        clanId: 'cazador',
        unlockedUnitIds: units,
        selectedUnitIds: units,
        selectedUnitId: units[0]
    });

    const battle = Simulator.createBattle({
        battleId: 'capital',
        laneSpacingM: 1,
        randomSeed: 3,
        applyClanDoctrines: false,
        teams: [side('attacker', attackerUnits), side('defender', defenderUnits)]
    });

    Simulator.setAutoLaunch(battle, 'attacker', false);
    Simulator.setAutoLaunch(battle, 'defender', false);
    battle.units.length = 0;
    battle.projectiles.length = 0;
    return battle;
}

// Coloca una unidad del equipo en x (sin moverse si speed = 0).
function place(battle, teamId, unitTypeId, x, { speed } = {}) {
    const team = battle.teams.find(item => item.id === teamId);
    team.launchCooldowns[unitTypeId] = 0;
    Simulator.selectUnit(battle, teamId, unitTypeId);
    const unit = Simulator.launchUnit(battle, teamId, { laneIndex: 0 }).unit;
    unit.x = x;
    if (speed !== undefined) unit.speedMps = speed;
    return unit;
}

test('tropas de capital: tres, sin clan y fuera de los ejércitos iniciales', () => {
    assert.deepEqual(CAPITAL_REWARD_UNIT_IDS, ['machine_gunner', 'dove_trainer', 'battering_ram']);
    assert.deepEqual([...RULES.capitalRewards.unitIds], CAPITAL_REWARD_UNIT_IDS);
    assert.equal(RULES.capitalRewards.enabled, true);

    for (const id of CAPITAL_REWARD_UNIT_IDS) {
        const unit = UNITS[id];
        assert.equal(unit.clanId, null, id);
        assert.equal(unit.shared, false, id);
        assert.equal(unit.capabilities.capitalReward, true, id);
        for (const clan of Object.values(CLANS)) {
            assert.ok(!clan.initialUnitIds.includes(id), `${id} no es de ${clan.id}`);
            assert.ok(!clan.exclusiveUnitIds.includes(id));
        }
    }

    // El ametrallador dispara mucho más rápido que un arquero.
    assert.ok(UNITS.machine_gunner.attack.cooldownMs <= UNITS.archer.attack.cooldownMs / 3);
    assert.equal(UNITS.machine_gunner.abilities[0].type, 'dies_without_targets');
    // El instructor no ataca y suelta palomas.
    assert.equal(UNITS.dove_trainer.attack, null);
    assert.equal(UNITS.dove_trainer.abilities[0].type, 'summon_units');
    assert.equal(UNITS.dove_trainer.abilities[0].parameters.unitTypeId, 'dove');
    // El ariete no ataca y su impacto en el frente vale doble.
    assert.equal(UNITS.battering_ram.attack, null);
    assert.equal(UNITS.battering_ram.capabilities.frontImpactMultiplier, 2);
});

test('ametrallador: sin haber disparado no cae; al quedarse sin blancos, sí', () => {
    const battle = battleWith(['machine_gunner'], ['squire']);
    const gunner = place(battle, 'attacker', 'machine_gunner', 1, { speed: 0 });

    // Sin enemigos a tiro todavía: sigue vivo.
    Simulator.advanceBattle(battle, 1000);
    assert.equal(gunner.status, 'active');
    assert.equal(gunner.abilityState.armed, undefined);

    // Un guerrero enemigo a 3 m: entra a tiro, el ametrallador lo abate y,
    // sin más enemigos al alcance, cae.
    const enemy = place(battle, 'defender', 'squire', 4, { speed: 0 });
    enemy.currentHealth = 20;
    Simulator.advanceBattle(battle, 3000);

    assert.equal(enemy.status, 'defeated');
    assert.equal(gunner.status, 'defeated');
    assert.equal(gunner.currentHealth, 0);
    assert.ok(battle.eventHistory.some(event => event.type === 'unit_exhausted' && event.unitId === gunner.id));
});

test('ametrallador: mientras quede un enemigo a su alcance sigue disparando', () => {
    const battle = battleWith(['machine_gunner'], ['squire']);
    const gunner = place(battle, 'attacker', 'machine_gunner', 1, { speed: 0 });
    const tough = place(battle, 'defender', 'squire', 3, { speed: 0 });

    Simulator.advanceBattle(battle, 2000);
    assert.equal(gunner.status, 'active');
    assert.equal(gunner.abilityState.armed, true);
    assert.ok(tough.currentHealth < tough.maxHealth, 'el escudero recibe la ráfaga');
});

test('instructor: suelta una paloma a los 1,5 s en su carril y no cuenta como lanzada', () => {
    const battle = battleWith(['dove_trainer'], ['squire']);
    const trainer = place(battle, 'attacker', 'dove_trainer', 2, { speed: 0 });
    const team = battle.teams.find(item => item.id === 'attacker');
    const launched = team.stats.unitsLaunched;

    Simulator.advanceBattle(battle, 1400);
    assert.equal(battle.units.filter(unit => unit.unitTypeId === 'dove').length, 0);

    Simulator.advanceBattle(battle, 200);
    const doves = battle.units.filter(unit => unit.unitTypeId === 'dove');
    assert.equal(doves.length, 1);
    assert.equal(doves[0].teamId, 'attacker');
    assert.equal(doves[0].laneIndex, trainer.laneIndex);
    assert.equal(doves[0].summonedByUnitId, trainer.id);
    assert.ok(doves[0].x >= 2, 'nace junto al instructor');
    assert.equal(team.stats.unitsLaunched, launched);
    assert.equal(team.stats.unitsSummoned, 1);
    assert.ok(battle.eventHistory.some(event => event.type === 'unit_summoned'));

    // Solo una por instructor.
    Simulator.advanceBattle(battle, 15000);
    const all = battle.eventHistory.filter(event => event.type === 'unit_summoned' && event.summonerId === trainer.id);
    assert.equal(all.length, UNITS.dove_trainer.abilities[0].parameters.maxSummons);
});

test('instructor: si cae antes de tiempo, no suelta la paloma', () => {
    const battle = battleWith(['dove_trainer'], ['warrior']);
    const trainer = place(battle, 'attacker', 'dove_trainer', 2, { speed: 0 });
    trainer.currentHealth = 0;
    trainer.status = 'defeated';
    trainer.available = false;

    Simulator.advanceBattle(battle, 3000);
    assert.equal(battle.units.filter(unit => unit.unitTypeId === 'dove').length, 0);
});

// --- Recompensa de campaña ------------------------------------------------

function team(extra = {}) {
    const unlocked = getInitialUnitIdsForClan('cazador');
    return {
        nationId: 'x',
        zoneId: 'zone_x',
        clanId: 'cazador',
        isNeutral: false,
        crowns: 0,
        unlockedUnitIds: [...unlocked],
        selectedUnitIds: [...unlocked],
        ...extra
    };
}

test('capital: la primera conquista da una tropa al azar y entra en el hueco libre', () => {
    const winner = team();
    const reward = manager.grantCapitalReward(winner, () => 1);

    assert.equal(reward.unitId, 'dove_trainer');
    assert.equal(reward.unitName, 'Instructor de palomas');
    assert.equal(reward.autoSelected, true);
    assert.ok(winner.unlockedUnitIds.includes('dove_trainer'));
    assert.ok(winner.selectedUnitIds.includes('dove_trainer'));
    assert.equal(winner.selectedUnitIds.length, RULES.army.maximumSelectedUnitTypes);
});

test('capital: las siguientes dan las que faltan; con todas, coronas', () => {
    const winner = team();
    const first = manager.grantCapitalReward(winner, () => 0);
    assert.equal(first.unitId, 'machine_gunner');

    // Ejército lleno: se desbloquea, pero no entra sola.
    const second = manager.grantCapitalReward(winner, () => 0);
    assert.equal(second.unitId, 'dove_trainer');
    assert.equal(second.autoSelected, false);
    assert.ok(winner.unlockedUnitIds.includes('dove_trainer'));
    assert.ok(!winner.selectedUnitIds.includes('dove_trainer'));

    const third = manager.grantCapitalReward(winner, () => 0);
    assert.equal(third.unitId, 'battering_ram');

    const fourth = manager.grantCapitalReward(winner, () => 0);
    assert.equal(fourth.unitId, null);
    assert.equal(fourth.crowns, RULES.rewards.duplicateCapturedUnit);
    assert.equal(winner.crowns, RULES.rewards.duplicateCapturedUnit);
});

test('capital: el azar real elige entre las que faltan; los neutrales no reciben nada', () => {
    const seen = new Set();
    for (let i = 0; i < 40; i++) seen.add(manager.grantCapitalReward(team()).unitId);
    assert.deepEqual([...seen].sort(), ['battering_ram', 'dove_trainer', 'machine_gunner']);

    assert.equal(manager.grantCapitalReward(team({ isNeutral: true })), null);
    assert.equal(manager.grantCapitalReward(null), null);
});

test('capital: solo al conquistar una capital (no al defender ni en provincias normales)', () => {
    const source = fs.readFileSync(require.resolve('../lib/guerra7/campaignBattleManager'), 'utf8');
    assert.match(source, /outcome === 'attacker_victory' && province\.capital\s*\?\s*grantCapitalReward\(winnerTeam\)/);
    assert.match(source, /capitalReward,\s*\n\s*randomReward\s*\n\s*};/);
    const game = fs.readFileSync(require.resolve('../games/guerra7.js'), 'utf8');
    assert.match(game, /guerra7CapitalReward/);
});

// --- IA ---------------------------------------------------------------------

test('IA: el instructor no se usa para defender y el ametrallador vale más contra grupos', () => {
    const lane = (enemyCount, enemyTypes = new Map([['warrior', enemyCount]])) => ({
        enemyTypes,
        enemyCount,
        maxCloseness: 0.5,
        ownTypes: new Map()
    });
    const score = BattleAi.laneUnitScore;

    assert.ok(score('dove_trainer', lane(2), { defending: true }) < score('warrior', lane(2), { defending: true }));
    assert.ok(score('machine_gunner', lane(3), { defending: true }) > score('machine_gunner', lane(1), { defending: true }));
});

// --- Equilibrio -------------------------------------------------------------

// Muestra reducida del laboratorio (el informe completo está en
// scripts/balance): como sexta tropa no deben dominar ni hundir al ejército.
test('equilibrio: como sexta tropa no deciden por sí solas la batalla', () => {
    const clans = ['cazador', 'colosal', 'clero', 'bosque'];
    const rate = (extra, policyId) => {
        let wins = 0;
        let losses = 0;
        let battles = 0;
        for (const a of clans) {
            for (const d of clans) {
                const unitIds = extra ? [...getInitialUnitIdsForClan(a), extra] : undefined;
                const isCpu = policyId.startsWith('cpu_');
                const r = Lab.runMatchup({
                    attacker: { clanId: a, policyId, isCpu, unitIds },
                    defender: { clanId: d, policyId, isCpu },
                    seeds: 1,
                    seedPrefix: 'capital'
                });
                wins += r.attackerWins;
                losses += r.defenderWins;
                battles += r.battles;
            }
        }
        return { win: wins / battles, loss: losses / battles };
    };

    for (const policyId of ['tactical', 'cpu_tactical']) {
        const base = rate(null, policyId);
        for (const extra of CAPITAL_REWARD_UNIT_IDS) {
            const value = rate(extra, policyId);
            const swing = (value.win - value.loss) - (base.win - base.loss);
            assert.ok(Math.abs(swing) <= 0.45, `${extra} con ${policyId}: ${Math.round(swing * 100)} puntos`);
            assert.ok(value.win < 0.75, `${extra} con ${policyId} gana demasiado (${Math.round(value.win * 100)} %)`);
        }
    }
});
