'use strict';

// Fase 2 · D2 — IA de carriles de la CPU en campaña.

const test = require('node:test');
const assert = require('node:assert/strict');

const Simulator = require('../lib/guerra7/combatSimulator');
const BattleAi = require('../lib/guerra7/battleAi');
const { getInitialUnitIdsForClan, RULES } = require('../lib/guerra7/combatConfig');

function createBattle({ attackerClan = 'cazador', defenderClan = 'cazador', attackerUnits, defenderUnits } = {}) {
    const side = (id, clanId, unitIds, isCpu) => ({
        id,
        name: id,
        clanId,
        unlockedUnitIds: unitIds || getInitialUnitIdsForClan(clanId),
        autoLaunch: !isCpu ? false : true,
        isCpu
    });

    return Simulator.createBattle({
        battleId: 'ai-test',
        laneSpacingM: 1,
        randomSeed: 11,
        teams: [
            side('attacker', attackerClan, attackerUnits, false),
            side('defender', defenderClan, defenderUnits, true)
        ]
    });
}

function cpu(battle) {
    return battle.teams.find(team => team.id === 'defender');
}

function push(battle, laneIndex, unitTypeId = 'warrior', times = 1) {
    for (let i = 0; i < times; i++) {
        Simulator.selectUnit(battle, 'attacker', unitTypeId);
        Simulator.launchUnit(battle, 'attacker', { laneIndex });
        Simulator.advanceBattle(battle, 2000);
    }
}

test('defiende el carril por el que avanza el rival', () => {
    const battle = createBattle();
    const ai = BattleAi.createBattleAi({ difficulty: 'normal' });

    push(battle, 3);

    const decision = ai.decide(battle, 'defender');

    assert.equal(decision.mode, 'defend');
    assert.equal(decision.laneIndex, 3);
    assert.equal(cpu(battle).selectedLaneIndex, 3);
});

test('sin amenazas, ataca por un carril libre con la tropa que antes puntúa', () => {
    const battle = createBattle({ defenderClan: 'colosal' });
    const ai = BattleAi.createBattleAi({ difficulty: 'normal' });

    const decision = ai.decide(battle, 'defender');

    assert.equal(decision.mode, 'attack');
    // Con la Liebre a 2 s de recarga, el Guerrero (1,5 s) es el que más
    // impactos por minuto consigue.
    assert.equal(decision.unitId, 'warrior', 'la tropa que más impactos por minuto consigue');
});

test('elige contramedidas según la amenaza', () => {
    const army = ['warrior', 'archer', 'squire'];

    // Contra corredores (sin ataque) conviene matar rápido.
    assert.notEqual(BattleAi.bestCounter(army, ['hare']), 'squire');

    // Contra cuerpo a cuerpo, el alcance del arquero golpea antes.
    assert.equal(BattleAi.bestCounter(army, ['warrior']), 'archer');
});

test('en fácil no cambia de tropa, solo de carril y más despacio', () => {
    const battle = createBattle();
    const ai = BattleAi.createBattleAi({ difficulty: 'easy' });
    const initialUnit = cpu(battle).selectedUnitId;

    push(battle, 3);

    const decision = ai.decide(battle, 'defender');
    assert.equal(decision.laneIndex, 3);
    assert.equal(cpu(battle).selectedUnitId, initialUnit);

    // Antes de 2 s no vuelve a decidir.
    Simulator.advanceBattle(battle, 1000);
    assert.equal(ai.decide(battle, 'defender'), null);
});

test('deja de actuar cuando un jugador asume el ejército', () => {
    const battle = createBattle();
    const ai = BattleAi.createBattleAi();

    cpu(battle).isCpu = false;
    push(battle, 2);

    assert.equal(ai.decide(battle, 'defender'), null);
    assert.equal(cpu(battle).selectedLaneIndex ?? 0, 0);
});

test('una dificultad desconocida usa la de las reglas por defecto', () => {
    assert.equal(BattleAi.createBattleAi({ difficulty: 'imposible' }).difficulty, BattleAi.DEFAULT_DIFFICULTY);
    assert.ok(Object.hasOwn(BattleAi.DIFFICULTIES, RULES.bots.battleAiDifficulty));
});

test('en campaña, la CPU defensora cambia de carril cuando el atacante empuja', () => {
    const manager = require('../lib/guerra7/campaignBattleManager');
    const scenario = require('../guerra7_scenario.json');

    const nationId = name => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

    const players = [{ id: 'player-red', name: 'red', connected: true, abandoned: false }];
    const room = {
        id: 'G7-AI',
        phase: 'ACTIVE',
        players,
        campaignStartedAt: Date.now() - 240000,
        teams: scenario.countryStates.map(country => {
            const id = nationId(country.formalName);
            const human = id === 'redoria';
            return {
                nationId: id,
                nationName: country.formalName,
                zoneId: country.countryId,
                provinceIds: [...country.provinceIds],
                capitalProvinceId: country.capitalProvinceId,
                playerId: human ? 'player-red' : null,
                playerName: human ? 'red' : `IA · ${country.formalName}`,
                clanId: 'cazador',
                isBot: !human,
                isNeutral: country.type === 'neutral'
            };
        }),
        provinces: scenario.provinceStates.map(province => ({
            id: province.provinceId,
            name: province.name,
            homeCountryId: province.homeCountryId,
            initialControllerCountryId: province.initialControllerCountryId,
            capital: Boolean(province.capital),
            ownerCountryId: province.initialControllerCountryId,
            previousOwnerCountryId: null,
            protectedAgainstCountryId: null,
            protectionUntil: 0,
            conquestCount: 0
        })),
        activeBattles: []
    };

    const record = manager.startAttack(room, players[0], 'province_06');
    const battle = record.engineBattle;

    // Al crearse, el atacante ya lanza su primera tropa en automático:
    // se espera a la recarga antes de empujar por el carril 3.
    Simulator.setAutoLaunch(battle, 'attacker', false);
    Simulator.advanceBattle(battle, 1600);
    assert.equal(Simulator.launchUnit(battle, 'attacker', { laneIndex: 3 }).launched, true);

    let now = Date.now();
    for (let i = 0; i < 12; i++) {
        now += 250;
        manager.advanceRoom(room, 250, now);
    }

    // La CPU manda una tropa a frenar el carril 3 (después puede volver a
    // atacar por un carril libre si considera la amenaza cubierta).
    assert.ok(
        battle.units.some(unit => unit.teamId === 'defender' && unit.laneIndex === 3),
        'la CPU ha defendido el carril 3'
    );
    assert.ok(record.cpuAi?.defender, 'la IA queda asociada a la batalla');
});
