'use strict';

// Guerra 7 · tropas nuevas (equilibrio, dic 2026): Halcón, Hondero,
// Abanderado, Trampero y Ariete, y retirada de Judas, Curandero, Escudero
// con clavos y Guerrero sin escudo.

const test = require('node:test');
const assert = require('node:assert/strict');

const { CLANS, UNITS, getInitialUnitIdsForClan } = require('../lib/guerra7/combatConfig');
const { createCombatUnit, selectTarget } = require('../lib/guerra7/combatEngine');
const sim = require('../lib/guerra7/combatSimulator');

function team(id, unitIds) {
    return { id, clanId: 'cazador', unlockedUnitIds: unitIds, selectedUnitIds: unitIds, selectedUnitId: unitIds[0], autoLaunch: false };
}

function battleWith(red, blue) {
    return sim.createBattle({ battleId: 'nuevas', laneSpacingM: 1, randomSeed: 7, teams: [team('red', red), team('blue', blue)] });
}

function add(battle, { id, type, teamId, x, direction, lane = 0 }) {
    const unit = createCombatUnit({ instanceId: id, unitTypeId: type, teamId, laneIndex: lane, x, direction });
    unit.frontImpactCounted = false;
    battle.units.push(unit);
    return unit;
}

test('los clanes traen las tropas nuevas en lugar de las retiradas', () => {
    assert.deepEqual(CLANS.cazador.exclusiveUnitIds, ['shield_archer', 'trapper']);
    assert.deepEqual(CLANS.cavernicola.exclusiveUnitIds, ['slinger', 'mace_warrior']);
    assert.deepEqual(CLANS.clero.exclusiveUnitIds, ['mage', 'standard_bearer']);
    assert.deepEqual(CLANS.cielo.exclusiveUnitIds, ['dove', 'falcon']);
    for (const id of ['falcon', 'slinger', 'standard_bearer', 'trapper', 'battering_ram']) {
        assert.ok(UNITS[id], id);
        assert.equal(UNITS[id].retired, false, id);
    }
    const all = Object.keys(CLANS).flatMap(getInitialUnitIdsForClan);
    for (const id of ['judas', 'healer', 'spiked_squire', 'unshielded_warrior']) assert.ok(!all.includes(id), id);
});

test('el halcón y el trampero van primero a por el corredor', () => {
    for (const hunter of ['falcon', 'trapper']) {
        const battle = battleWith([hunter], ['warrior', 'hare']);
        const me = add(battle, { id: 'h', type: hunter, teamId: 'red', x: 5, direction: 1 });
        add(battle, { id: 'w', type: 'warrior', teamId: 'blue', x: 5.5, direction: -1 });
        add(battle, { id: 'r', type: 'hare', teamId: 'blue', x: 6.5, direction: -1 });
        assert.equal(selectTarget(me, battle.units, () => 0).id, 'r', hunter);
    }
    // Un arquero normal dispara al más cercano.
    const battle = battleWith(['archer'], ['warrior', 'hare']);
    const archer = add(battle, { id: 'a', type: 'archer', teamId: 'red', x: 5, direction: 1 });
    add(battle, { id: 'w', type: 'warrior', teamId: 'blue', x: 5.5, direction: -1 });
    add(battle, { id: 'r', type: 'hare', teamId: 'blue', x: 6.5, direction: -1 });
    assert.equal(selectTarget(archer, battle.units, () => 0).id, 'w');
});

test('la red del trampero deja quieto a su blanco un momento', () => {
    const battle = battleWith(['trapper'], ['warrior']);
    add(battle, { id: 't', type: 'trapper', teamId: 'red', x: 2, direction: 1 });
    const enemy = add(battle, { id: 'e', type: 'warrior', teamId: 'blue', x: 4, direction: -1 });
    for (let i = 0; i < 20 && !enemy.activeEffects?.some(effect => effect.type === 'snare'); i += 1) sim.advanceBattle(battle, 50);
    const net = enemy.activeEffects.find(effect => effect.type === 'snare');
    assert.ok(net, 'se aplica la red');
    assert.equal(net.attribute, 'speedMps');
    assert.equal(net.value, 0);
    assert.equal(net.durationMs, UNITS.trapper.abilities[0].parameters.durationMs);
    assert.ok(battle.eventHistory.some(event => event.type === 'projectile_hit' && event.snared === true));
});

test('el abanderado sube el daño de los aliados cercanos de su carril', () => {
    const battle = battleWith(['warrior', 'standard_bearer'], ['heavy_squire']);
    const near = add(battle, { id: 'n', type: 'warrior', teamId: 'red', x: 5, direction: 1 });
    const far = add(battle, { id: 'f', type: 'warrior', teamId: 'red', x: 1, direction: 1 });
    const other = add(battle, { id: 'o', type: 'warrior', teamId: 'red', x: 5, direction: 1, lane: 1 });
    add(battle, { id: 'b', type: 'standard_bearer', teamId: 'red', x: 4, direction: 1 });
    add(battle, { id: 'wall', type: 'heavy_squire', teamId: 'blue', x: 6, direction: -1 });

    sim.advanceBattle(battle, 50);
    const multiplier = UNITS.standard_bearer.abilities[0].parameters.damageMultiplier;
    assert.equal(near.damageAuraMultiplier, multiplier);
    assert.equal(far.damageAuraMultiplier, 1, 'demasiado lejos');
    assert.equal(other.damageAuraMultiplier, 1, 'otro carril');

    let hit = null;
    for (let i = 0; i < 40 && !hit; i += 1) {
        sim.advanceBattle(battle, 50);
        hit = battle.eventHistory.find(event => event.type === 'melee_attack' && event.attackerId === 'n');
    }
    assert.ok(hit, 'el guerrero llega a golpear');
    assert.equal(hit.damage, Math.round(UNITS.warrior.damage * multiplier * 100) / 100);
});

test('el impacto del ariete en el frente vale doble', () => {
    const battle = battleWith(['battering_ram'], ['warrior']);
    const ram = add(battle, { id: 'ram', type: 'battering_ram', teamId: 'red', x: 11.95, direction: 1, lane: 2 });
    const before = battle.progressPercent;
    for (let i = 0; i < 10 && !ram.frontImpactCounted; i += 1) sim.advanceBattle(battle, 50);
    assert.equal(ram.frontImpactCounted, true);
    assert.equal(battle.progressPercent - before, 4);
    assert.equal(battle.teams[0].stats.frontImpacts, 2);
});

test('espadachín: cada golpe recibido acorta su recarga un 20 % (hasta ×3)', () => {
    const { applyDamage, getMeleeCooldownMs } = require('../lib/guerra7/combatAttacks');
    const battle = battleWith(['swordsman'], ['warrior']);
    const sword = add(battle, { id: 's', type: 'swordsman', teamId: 'red', x: 5, direction: 1 });
    assert.equal(getMeleeCooldownMs(sword), 1000);
    applyDamage(sword, 1, { sourceTeamId: 'blue' });
    assert.equal(getMeleeCooldownMs(sword), Math.round(1000 / 1.2));
    for (let i = 0; i < 20; i += 1) applyDamage(sword, 1, { sourceTeamId: 'blue' });
    assert.equal(sword.frenzyStacks, 10);
    assert.equal(getMeleeCooldownMs(sword), Math.round(1000 / 3));
});

test('caballo mareado: no frena y daña una vez a cada enemigo que cruza', () => {
    const battle = battleWith(['dizzy_horse'], ['squire']);
    const horse = add(battle, { id: 'h', type: 'dizzy_horse', teamId: 'red', x: 3, direction: 1 });
    const a = add(battle, { id: 'a', type: 'squire', teamId: 'blue', x: 4, direction: -1 });
    const b = add(battle, { id: 'b', type: 'squire', teamId: 'blue', x: 5, direction: -1 });
    a.speedMps = 0; b.speedMps = 0;
    for (let i = 0; i < 30; i += 1) sim.advanceBattle(battle, 50);
    assert.ok(horse.x > 5, `sigue avanzando (x = ${horse.x})`);
    assert.equal(a.currentHealth, UNITS.squire.health - 6);
    assert.equal(b.currentHealth, UNITS.squire.health - 6);
});

test('tropas aleatorias: a veces, tras ganar, y nunca repetidas', () => {
    const manager = require('../lib/guerra7/campaignBattleManager');
    const team = { clanId: 'cazador', unlockedUnitIds: getInitialUnitIdsForClan('cazador'), selectedUnitIds: ['warrior'] };
    assert.equal(manager.grantRandomReward(team, () => 0.99), null, 'sin suerte no sale');
    const first = manager.grantRandomReward(team, () => 0, () => 0);
    const second = manager.grantRandomReward(team, () => 0, () => 0);
    assert.deepEqual([first.unitId, second.unitId].sort(), ['dizzy_horse', 'swordsman']);
    assert.equal(manager.grantRandomReward(team, () => 0, () => 0), null, 'ya las tiene');
    assert.equal(manager.grantRandomReward({ isNeutral: true }, () => 0), null);
});

test('los impactos de área llegan al cliente con los alcanzados para el destello', () => {
    const { compactSnapshot } = require('../lib/guerra7/battleWire');
    const wire = compactSnapshot({ elapsedMs: 1000, units: [], projectiles: [], recentEvents: [
        { atMs: 900, type: 'projectile_hit', sourceUnitId: 'm', targetUnitId: 't', area: true, splash: [{ unitId: 'n' }] },
        { atMs: 900, type: 'projectile_hit', sourceUnitId: 'a', targetUnitId: 'x', splash: [] }
    ] });
    assert.deepEqual(wire.recentEvents, [{ atMs: 900, type: 'projectile_hit', attackerId: 'm', targetId: 't', splashIds: ['n'] }]);
});
