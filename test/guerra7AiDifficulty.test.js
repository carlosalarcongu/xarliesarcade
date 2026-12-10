'use strict';

// Guerra 7 · dic 2026: dificultad de la IA (fácil, normal, difícil y
// extremo), elegida por el anfitrión en el lobby. Cambia la inteligencia de
// batalla, la recarga y la agresividad de los países de la IA, la regla de
// victoria por tiempo de sus ataques (más del 60 % en difícil y extremo) y
// los xarcoins del final.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const Simulator = require('../lib/guerra7/combatSimulator');
const BattleAi = require('../lib/guerra7/battleAi');
const Lab = require('../lib/guerra7/balanceLab');
const manager = require('../lib/guerra7/campaignBattleManager');
const {
    CLANS,
    RULES,
    AI_DIFFICULTY_IDS,
    getAiDifficulty,
    getCpuLaunchCooldownMs
} = require('../lib/guerra7/combatConfig');
const scenario = require('../guerra7_scenario.json');

// --- Configuración ------------------------------------------------------------

test('dificultad: cuatro niveles, «Normal» por defecto y más premio cuanto más difícil', () => {
    assert.deepEqual(AI_DIFFICULTY_IDS, ['easy', 'medium', 'hard', 'extreme']);
    assert.equal(RULES.aiDifficulty.defaultLevel, 'medium');
    assert.equal(getAiDifficulty('nada').id, 'medium');

    const names = AI_DIFFICULTY_IDS.map(id => getAiDifficulty(id).name);
    assert.deepEqual(names, ['Fácil', 'Normal', 'Difícil', 'Extremo']);

    // Inteligencia: al azar, carriles sin juicio claro, táctica y experta.
    assert.deepEqual(AI_DIFFICULTY_IDS.map(id => getAiDifficulty(id).battleAi), ['random', 'lanes', 'tactical', 'expert']);
    for (const id of ['random', 'lanes', 'tactical', 'expert']) assert.ok(BattleAi.DIFFICULTIES[id], id);

    // Recarga y agresividad crecen con la dificultad; Normal es la de siempre.
    const levels = AI_DIFFICULTY_IDS.map(getAiDifficulty);
    assert.equal(levels[1].launchCooldownMultiplier, 1);
    assert.equal(levels[1].attackProbability, RULES.bots.attackProbabilityPerHumanBattleStart);
    for (let i = 1; i < levels.length; i++) {
        assert.ok(levels[i].launchCooldownMultiplier < levels[i - 1].launchCooldownMultiplier);
        assert.ok(levels[i].attackProbability > levels[i - 1].attackProbability);
    }

    // Más del 60 % (exclusivo) solo en difícil y extremo.
    assert.deepEqual(levels.map(level => level.attackTimeVictoryPercent), [null, null, 60, 60]);
    assert.equal(RULES.aiDifficulty.attackTimeVictoryInclusive, false);

    // Xarcoins: fácil 15/10/8; normal como siempre (20 + 15 / + 8);
    // difícil 50 al primero y el resto como en normal; extremo 100/50.
    assert.deepEqual(levels.map(level => level.arcadePoints), [
        { placements: [15, 10, 8], others: 0 },
        { placements: [35, 28], others: 20 },
        { placements: [50, 28], others: 20 },
        { placements: [100, 50], others: 0 }
    ]);
    const firsts = levels.map(level => level.arcadePoints.placements[0]);
    assert.deepEqual([...firsts].sort((a, b) => a - b), firsts);
});

// --- Simulador ------------------------------------------------------------------

function duel({ timeVictory = null, progress, multiplier } = {}) {
    const side = (id, extra = {}) => ({
        id,
        clanId: 'cazador',
        unlockedUnitIds: ['warrior'],
        selectedUnitIds: ['warrior'],
        selectedUnitId: 'warrior',
        autoLaunch: false,
        ...extra
    });

    const battle = Simulator.createBattle({
        battleId: 'dificultad',
        laneSpacingM: 1,
        teams: [
            side('attacker', { isCpu: true, timeVictory, cpuLaunchCooldownMultiplier: multiplier }),
            side('defender')
        ]
    });

    if (progress !== undefined) battle.progressPercent = progress;
    return battle;
}

test('simulador: con el umbral propio, más del 60 % gana y el 60 % exacto no', () => {
    const strict = { percent: 60, inclusive: false };

    let battle = duel({ timeVictory: strict, progress: 60.5 });
    assert.equal(Simulator.finishBattle(battle, 'timeout').winnerTeamId ?? battle.result.winnerTeamId, 'attacker');

    battle = duel({ timeVictory: strict, progress: 60 });
    Simulator.finishBattle(battle, 'timeout');
    assert.equal(battle.result.winnerTeamId, null, 'el 60 % exacto es empate');

    // Sin umbral propio, sigue haciendo falta el 75 %.
    battle = duel({ progress: 70 });
    Simulator.finishBattle(battle, 'timeout');
    assert.equal(battle.result.winnerTeamId, null);

    battle = duel({ progress: 75 });
    Simulator.finishBattle(battle, 'timeout');
    assert.equal(battle.result.winnerTeamId, 'attacker');

    // El defensor sigue necesitando su 75 %.
    battle = duel({ timeVictory: strict, progress: 30 });
    Simulator.finishBattle(battle, 'timeout');
    assert.equal(battle.result.winnerTeamId, null);

    battle = duel({ timeVictory: strict, progress: 25 });
    Simulator.finishBattle(battle, 'timeout');
    assert.equal(battle.result.winnerTeamId, 'defender');
});

test('simulador: al agotarse el tiempo se aplica el mismo umbral', () => {
    const battle = duel({ timeVictory: { percent: 60, inclusive: false } });
    Simulator.setAutoLaunch(battle, 'attacker', false);
    battle.units.length = 0;

    battle.progressPercent = 61;
    battle.elapsedMs = RULES.battle.maximumDurationMs - 100;
    Simulator.advanceBattle(battle, 200);

    assert.equal(battle.status, 'finished');
    assert.equal(battle.result.winnerTeamId, 'attacker');
    assert.equal(battle.result.reason, 'timeout');
});

test('simulador: la recarga de la IA se multiplica y se validan las opciones', () => {
    const battle = duel({ multiplier: 0.85 });
    const team = battle.teams[0];

    Simulator.setAutoLaunch(battle, 'attacker', false);
    team.launchCooldowns.warrior = 0;
    Simulator.launchUnit(battle, 'attacker', { laneIndex: 0 });
    assert.equal(team.launchCooldowns.warrior, Math.round(getCpuLaunchCooldownMs('warrior') * 0.85));

    assert.throws(() => duel({ multiplier: 3 }), /cpuLaunchCooldownMultiplier/);
    assert.throws(() => duel({ timeVictory: { percent: 40 } }), /timeVictory/);
});

// --- IA de batalla ----------------------------------------------------------------

test('IA fácil: tropas y carriles al azar (reproducible con la misma semilla)', () => {
    const decisions = seed => {
        const battle = duel();
        battle.teams[0].selectedUnitIds = ['warrior', 'squire', 'archer'];
        Object.assign(battle.teams[0].launchCooldowns, { squire: 0, archer: 0 });
        const ai = BattleAi.createBattleAi({ difficulty: 'random', seed });
        const out = [];
        for (let i = 0; i < 12; i++) {
            const decision = ai.decide(battle, 'attacker');
            if (decision) out.push(`${decision.laneIndex}:${decision.unitId}`);
            battle.elapsedMs += 1600;
        }
        return out;
    };

    const first = decisions('a');
    assert.deepEqual(decisions('a'), first);
    assert.ok(new Set(first.map(item => item.split(':')[0])).size > 1, 'cambia de carril');
    assert.ok(new Set(first.map(item => item.split(':')[1])).size > 1, 'cambia de tropa');
});

test('IA experta: no repite por variedad y guarda Espartaco para cuando compensa', () => {
    assert.equal(BattleAi.DIFFICULTIES.expert.spartacus, true);
    assert.equal(BattleAi.DIFFICULTIES.expert.bestOnly, true);
    assert.ok(BattleAi.DIFFICULTIES.expert.reactionMs < BattleAi.DIFFICULTIES.tactical.reactionMs);

    const battle = duel();
    battle.teams[0].selectedUnitIds = ['warrior', 'squire'];
    battle.teams[0].launchCooldowns.squire = 0;
    battle.teams[0].spartacus.available = true;
    battle.teams[0].launchCooldowns.warrior = 0;

    // A mitad de batalla, sin oleada, no la gasta.
    battle.elapsedMs = 70000;
    const ai = BattleAi.createBattleAi({ difficulty: 'expert' });
    ai.decide(battle, 'attacker');
    assert.equal(battle.teams[0].spartacus.chargesRemaining, RULES.spartacus.chargesPerBattle);

    // En el último minuto, sí.
    battle.elapsedMs = RULES.battle.maximumDurationMs - 30000;
    battle.teams[0].launchCooldowns = { warrior: 0, squire: 0 };
    const late = BattleAi.createBattleAi({ difficulty: 'expert' });
    const decision = late.decide(battle, 'attacker');
    assert.equal(decision.spartacus, true);
    assert.equal(battle.teams[0].spartacus.chargesRemaining, RULES.spartacus.chargesPerBattle - 1);
});

// Escalera medida con el laboratorio sobre una muestra de clanes: cada
// nivel gana más de lo que pierde contra el anterior.
test('IA: cada nivel es más fuerte que el anterior', () => {
    const clans = ['cazador', 'colosal', 'clero', 'montana'].filter(id => CLANS[id]);
    const versus = (a, d) => {
        let wins = 0;
        let losses = 0;
        for (const ca of clans) {
            for (const cd of clans) {
                const r = Lab.runMatchup({
                    attacker: { clanId: ca, policyId: a, isCpu: true },
                    defender: { clanId: cd, policyId: d, isCpu: true },
                    seeds: 1,
                    seedPrefix: 'difficulty'
                });
                wins += r.attackerWins;
                losses += r.defenderWins;
            }
        }
        return wins - losses;
    };

    const ladder = ['cpu_random', 'cpu_lanes', 'cpu_tactical', 'cpu_expert'];
    for (let i = 1; i < ladder.length; i++) {
        const stronger = ladder[i];
        const weaker = ladder[i - 1];
        assert.ok(versus(stronger, weaker) > 0, `${stronger} ataca mejor que ${weaker}`);
        assert.ok(versus(weaker, stronger) < 0, `${stronger} defiende mejor que ${weaker}`);
    }
});

// --- Campaña ----------------------------------------------------------------------

function nationId(name) {
    return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function makeRoom(aiDifficulty) {
    const humans = ['redoria'];
    return {
        id: 'G7-DIFF',
        phase: 'ACTIVE',
        aiDifficulty,
        players: humans.map(id => ({ id: `player-${id}`, name: id, nationId: id, connected: true, abandoned: false })),
        campaignStartedAt: Date.now() - 240000,
        teams: scenario.countryStates.map(country => {
            const id = nationId(country.formalName);
            const human = humans.includes(id);
            return {
                nationId: id,
                nationName: country.formalName,
                zoneId: country.countryId,
                provinceIds: [...country.provinceIds],
                capitalProvinceId: country.capitalProvinceId,
                playerId: human ? `player-${id}` : null,
                playerName: human ? id : `IA · ${country.formalName}`,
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
}

test('campaña: los ataques de la IA llevan el nivel de la sala', () => {
    for (const level of AI_DIFFICULTY_IDS) {
        const room = makeRoom(level);
        const created = manager.startBotOffensives(room, { random: () => 0 });
        assert.ok(created.length > 0, level);

        const settings = getAiDifficulty(level);
        for (const record of created) {
            const attacker = record.engineBattle.teams.find(side => side.id === 'attacker');
            const defender = record.engineBattle.teams.find(side => side.id === 'defender');
            const defenderTeam = room.teams.find(team => team.nationId === record.defenderNationId);

            assert.equal(record.aiDifficulty, level);
            assert.equal(record.aiBattleDifficulty, settings.battleAi);
            assert.equal(attacker.cpuLaunchCooldownMultiplier, settings.launchCooldownMultiplier);
            assert.equal(
                defender.cpuLaunchCooldownMultiplier,
                defenderTeam.playerId ? 1 : settings.launchCooldownMultiplier,
                'la defensa automática de un jugador no cambia de recarga'
            );

            if (settings.attackTimeVictoryPercent) {
                assert.deepEqual(attacker.timeVictory, { percent: 60, inclusive: false });
                assert.equal(record.attackerTimeVictoryPercent, 60);
            } else {
                assert.equal(attacker.timeVictory, null);
                assert.equal(record.attackerTimeVictoryPercent, null);
            }
            assert.equal(defender.timeVictory, null);

            // La IA de batalla del nivel gobierna a los dos bandos en automático.
            manager.advanceRoom(room, 50);
            assert.equal(record.cpuAi.attacker.difficulty, settings.battleAi);
            assert.equal(record.cpuAi.defender.difficulty, settings.battleAi);

            const summary = manager.getPublicBattles(room)[0];
            assert.ok('attackerTimeVictoryPercent' in summary);
        }
    }
});

test('campaña: la agresividad de la IA depende del nivel', () => {
    const attacks = (level, roll) => manager.startBotOffensives(makeRoom(level), { random: () => roll }).length;

    // Con una tirada de 0,6: en fácil (0,3) y normal (0,5) no atacan; en
    // difícil (0,7) y extremo (0,9), sí.
    assert.equal(attacks('easy', 0.6), 0);
    assert.equal(attacks('medium', 0.6), 0);
    assert.ok(attacks('hard', 0.6) > 0);
    assert.ok(attacks('extreme', 0.6) > 0);
    assert.equal(attacks('extreme', 0.95), 0);
});

test('campaña: el ataque de un jugador no recibe la regla del 60 %', () => {
    const source = fs.readFileSync(require.resolve('../lib/guerra7/campaignBattleManager'), 'utf8');
    assert.match(source, /const aiAttacker = !attackerPlayerId && isAiCountry\(attackerTeam\)/);
    assert.match(source, /function isAiCountry\(team\) \{\s*return Boolean\(team\) && !team\.playerId;/);
});

// --- Sala (servidor real) -----------------------------------------------------------

test('sala: el anfitrión elige la dificultad en el lobby y los xarcoins siguen el nivel', async () => {
    const { startGuerra7Server, join, syncState, action } = require('./helpers/guerra7TestServer');
    const server = await startGuerra7Server();

    try {
        const host = await server.connect('ana');
        const guest = await server.connect('beto');
        const { roomId } = await join(host, 'ana');
        await join(guest, 'beto', roomId);

        const waitState = (client, predicate, since) =>
            client.waitFor('guerra7CampaignState', predicate, { since, timeoutMs: 4000 });
        const waitError = (client, since) =>
            client.waitFor('guerra7CampaignError', () => true, { since, timeoutMs: 4000 });

        let { state } = await syncState(host);
        assert.equal(state.aiDifficulty, 'medium');
        assert.deepEqual(state.aiDifficultyOptions.map(option => option.id), AI_DIFFICULTY_IDS);
        assert.deepEqual(state.aiDifficultyOptions[3].placements, [100, 50]);

        let since = guest.mark();
        action(guest, { type: 'setDifficulty', level: 'hard' });
        assert.match(String(await waitError(guest, since)), /anfitrión/);

        for (const level of ['imposible', '', null, 3]) {
            since = host.mark();
            action(host, { type: 'setDifficulty', level });
            assert.match(String(await waitError(host, since)), /Dificultad no válida/);
        }

        since = guest.mark();
        action(host, { type: 'setDifficulty', level: 'extreme' });
        state = await waitState(guest, s => s.aiDifficulty === 'extreme', since);
        assert.equal(state.aiDifficulty, 'extreme');
    } finally {
        await server.close();
    }
});

test('xarcoins: reparto por puestos según la dificultad', () => {
    const game = fs.readFileSync(require.resolve('../games/guerra7.js'), 'utf8');
    const match = game.match(/function computeCampaignRewards[\s\S]*?\n}\n/);
    assert.ok(match, 'computeCampaignRewards');

    const { getAiDifficulty: resolve } = require('../lib/guerra7/combatConfig');
    const PLACE_NAMES = ['victoria', 'segundo puesto', 'tercer puesto'];
    // eslint-disable-next-line no-new-func
    const compute = new Function('getAiDifficulty', 'PLACE_NAMES', `${match[0]}; return computeCampaignRewards;`)(resolve, PLACE_NAMES);

    const standings = ['ana', 'beto', 'carla', 'dani'].map((name, index) => ({ playerId: name, name, position: index + 1 }));
    const result = { winner: { playerId: 'ana' }, standings };
    const points = level => Object.fromEntries(compute(result, level).map(item => [item.name, item.points]));

    assert.deepEqual(points('easy'), { ana: 15, beto: 10, carla: 8 });
    assert.deepEqual(points('medium'), { ana: 35, beto: 28, carla: 20, dani: 20 });
    assert.deepEqual(points('hard'), { ana: 50, beto: 28, carla: 20, dani: 20 });
    assert.deepEqual(points('extreme'), { ana: 100, beto: 50 });
    assert.deepEqual(points(undefined), points('medium'));

    // Normal conserva el texto de siempre.
    assert.equal(compute(result, 'medium')[0].reason, 'Participación y victoria (Normal)');

    // Sin ganador (todos eliminados) no hay premios de puesto.
    const none = { winner: null, standings };
    assert.deepEqual(compute(none, 'easy'), []);
    assert.deepEqual(compute(none, 'medium').map(item => item.points), [20, 20, 20, 20]);
    assert.deepEqual(compute(none, 'extreme'), []);
});

test('lobby: duración y dificultad con flechas − / + en la barra de la sala', () => {
    const view = fs.readFileSync(require.resolve('../views/games/guerra7.ejs'), 'utf8');
    const client = fs.readFileSync(require.resolve('../public/js/guerra7-campaign.js'), 'utf8');

    const bar = view.match(/class="g7-campaign-room-bar">[\s\S]*?id="g7CampaignFeedback"/)[0];
    // Dificultad a la derecha del tiempo, en el mismo grupo; sin «Copiar sala».
    assert.match(bar, /class="g7-campaign-settings">[\s\S]*duration-step[\s\S]*difficulty-step/);
    assert.doesNotMatch(view, /copy-room|g7CampaignCopyRoom/);
    assert.equal((bar.match(/data-g7-action="duration-step"/g) || []).length, 2);
    assert.equal((bar.match(/data-g7-action="difficulty-step"/g) || []).length, 2);
    assert.match(bar, /id="g7CampaignDifficultyChip"/);

    // Ya no hay bloque de reloj que ocupe el lobby.
    assert.doesNotMatch(view, /g7CampaignDurationChoice|g7-campaign-duration-block/);
    assert.match(client, /type: 'setDuration', minutes: next/);
    assert.match(client, /type: 'setDifficulty', level: next/);
});
