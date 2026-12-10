'use strict';

// Laboratorio de equilibrio de Guerra 7.
//
// Enfrenta "políticas" de juego sobre el simulador real
// (combatSimulator.js), sin red ni base de datos, de forma determinista:
// la misma configuración y semilla producen siempre el mismo resultado.
// No modifica las reglas: solo observa y actúa a través de la API pública
// del simulador, como lo haría un jugador o la CPU.

const Simulator = require('./combatSimulator');
const BattleAi = require('./battleAi');
const {
    CLANS,
    UNITS,
    RULES,
    getInitialUnitIdsForClan
} = require('./combatConfig');

const LANE_COUNT = RULES.battlefield.laneCount;
const STEP_MS = 50;

// Cada cuánto "decide" una política (reacción humana razonable).
const DECISION_MS = 250;

function hashSeed(text) {
    let hash = 2166136261;

    for (const char of String(text)) {
        hash ^= char.charCodeAt(0);
        hash = Math.imul(hash, 16777619);
    }

    return (hash >>> 0) || 1;
}

function availableUnits(battle) {
    return battle.units.filter(unit =>
        unit.available !== false &&
        unit.status !== 'dead' &&
        !unit.frontImpactCounted
    );
}

function lanePressure(battle, teamId) {
    const pressure = Array.from({ length: LANE_COUNT }, () => ({
        own: 0,
        enemy: 0,
        ownHealth: 0,
        enemyHealth: 0
    }));

    for (const unit of availableUnits(battle)) {
        const lane = pressure[unit.laneIndex];
        if (!lane) continue;

        if (unit.teamId === teamId) {
            lane.own += 1;
            lane.ownHealth += Number(unit.currentHealth) || 0;
        } else {
            lane.enemy += 1;
            lane.enemyHealth += Number(unit.currentHealth) || 0;
        }
    }

    return pressure;
}

function pickLane(pressure, score, currentLane) {
    let best = currentLane;
    let bestScore = score(pressure[currentLane]);

    for (let lane = 0; lane < pressure.length; lane++) {
        const value = score(pressure[lane]);
        if (value < bestScore) {
            best = lane;
            bestScore = value;
        }
    }

    return best;
}

function team(battle, teamId) {
    return battle.teams.find(item => item.id === teamId);
}

function isReady(battle, teamId, unitTypeId) {
    return (team(battle, teamId).launchCooldowns[unitTypeId] ?? Infinity) <= 1e-7;
}

function launchRotating(battle, teamId, memory, laneIndex) {
    const current = team(battle, teamId);
    const ids = current.selectedUnitIds;

    if (!isReady(battle, teamId, current.selectedUnitId)) return;

    Simulator.launchUnit(battle, teamId, {
        source: 'manual',
        ...(laneIndex === undefined ? {} : { laneIndex })
    });

    memory.cursor = (ids.indexOf(current.selectedUnitId) + 1) % ids.length;
    Simulator.selectUnit(battle, teamId, ids[memory.cursor]);
}

function trySpartacus(battle, teamId) {
    const spartacus = team(battle, teamId).spartacus;

    if (spartacus.available && spartacus.chargesRemaining > 0) {
        Simulator.activateSpartacus(battle, teamId);
    }
}

// Carril con menos enemigos (a igualdad, menos vida enemiga).
const freeLaneScore = lane => lane.enemy * 1000 + lane.enemyHealth;

// Carril donde el rival empuja más y estamos peor (para frenarlo).
const blockingScore = lane => -(lane.enemyHealth - lane.ownHealth);

// IA de batalla de campaña (lib/guerra7/battleAi.js). El estado de la IA
// vive en la memoria de la batalla de cada equipo.
function cpuPolicy(difficulty) {
    return {
        id: `cpu_${difficulty}`,
        label: `IA de CPU (${difficulty})`,
        description: `IA de carriles de la CPU en dificultad ${difficulty}: defiende el carril amenazado con la mejor respuesta y ataca por carriles libres.`,
        autoLaunch: true,
        act(battle, teamId, memory) {
            const team = battle.teams.find(item => item.id === teamId);

            // La IA solo gobierna ejércitos de CPU (recarga ×1,1).
            if (team?.isCpu !== true) {
                throw new Error(`La política cpu_${difficulty} requiere isCpu: true.`);
            }

            memory.ai ||= BattleAi.createBattleAi({ difficulty });
            memory.ai.decide(battle, teamId);
        }
    };
}

const POLICIES = Object.freeze({
    auto: {
        id: 'auto',
        label: 'Automático (tropa por defecto, carril fijo)',
        description: 'Comportamiento actual de la CPU y de un jugador pasivo: lanza en automático la tropa seleccionada por defecto en el carril 0.',
        autoLaunch: true,
        act() {}
    },

    free_lane: {
        id: 'free_lane',
        label: 'Carril libre',
        description: 'Automático, pero cambia al carril con menos enemigos.',
        autoLaunch: true,
        act(battle, teamId) {
            const pressure = lanePressure(battle, teamId);
            const current = team(battle, teamId).selectedLaneIndex ?? 0;
            const lane = pickLane(pressure, freeLaneScore, current);

            if (lane !== current) Simulator.setSelectedLane(battle, teamId, lane);
        }
    },

    blocking: {
        id: 'blocking',
        label: 'Bloqueo',
        description: 'Automático, pero cambia al carril donde el rival tiene más ventaja.',
        autoLaunch: true,
        act(battle, teamId) {
            const pressure = lanePressure(battle, teamId);
            const current = team(battle, teamId).selectedLaneIndex ?? 0;
            const lane = pickLane(pressure, blockingScore, current);

            if (lane !== current) Simulator.setSelectedLane(battle, teamId, lane);
        }
    },

    rotation: {
        id: 'rotation',
        label: 'Rotación del ejército',
        description: 'Lanza a mano todas sus tropas en orden, en un único carril, y usa Espartaco al estar disponible.',
        autoLaunch: false,
        act(battle, teamId, memory) {
            trySpartacus(battle, teamId);
            launchRotating(battle, teamId, memory);
        }
    },

    cpu_easy: cpuPolicy('easy'),
    cpu_normal: cpuPolicy('normal'),
    // Niveles de la campaña (RULES.aiDifficulty): fácil, normal, difícil
    // (la de siempre, RULES.bots.battleAiDifficulty) y extremo.
    cpu_random: cpuPolicy('random'),
    cpu_lanes: cpuPolicy('lanes'),
    cpu_tactical: cpuPolicy('tactical'),
    cpu_expert: cpuPolicy('expert'),

    tactical: {
        id: 'tactical',
        label: 'Táctico',
        description: 'Rotación del ejército en el carril con menos enemigos y Espartaco al estar disponible.',
        autoLaunch: false,
        act(battle, teamId, memory) {
            trySpartacus(battle, teamId);

            const pressure = lanePressure(battle, teamId);
            const current = team(battle, teamId).selectedLaneIndex ?? 0;
            const lane = pickLane(pressure, freeLaneScore, current);

            if (lane !== current) Simulator.setSelectedLane(battle, teamId, lane);
            launchRotating(battle, teamId, memory);
        }
    }
});

function buildSide(id, side) {
    const policy = POLICIES[side.policyId];

    if (!policy) throw new Error(`Política desconocida: ${side.policyId}`);
    if (!CLANS[side.clanId]) throw new Error(`Clan desconocido: ${side.clanId}`);

    const unlockedUnitIds = side.unitIds
        ? [...side.unitIds]
        : getInitialUnitIdsForClan(side.clanId);

    return {
        id,
        name: id,
        clanId: side.clanId,
        unlockedUnitIds,
        selectedUnitIds: [...unlockedUnitIds],
        autoLaunch: policy.autoLaunch,
        isCpu: side.isCpu === true
    };
}

function newUnitStats() {
    return { launched: 0, damage: 0, frontImpacts: 0 };
}

// Ejecuta una batalla completa y devuelve un resumen serializable.
function runBattle({ attacker, defender, seed = 1 }) {
    const battle = Simulator.createBattle({
        battleId: `lab-${seed}`,
        laneSpacingM: 1,
        randomSeed: seed,
        autoRotateLaunch: false,
        teams: [buildSide('attacker', attacker), buildSide('defender', defender)]
    });

    const sides = { attacker, defender };
    const memory = { attacker: { cursor: 0 }, defender: { cursor: 0 } };
    const unitTypeById = new Map();
    const unitStats = { attacker: {}, defender: {} };

    const statFor = (teamId, unitTypeId) => {
        unitStats[teamId][unitTypeId] ||= newUnitStats();
        return unitStats[teamId][unitTypeId];
    };

    let sinceDecision = DECISION_MS;

    while (battle.status === 'active') {
        if (sinceDecision >= DECISION_MS) {
            sinceDecision = 0;

            for (const teamId of ['attacker', 'defender']) {
                POLICIES[sides[teamId].policyId].act(battle, teamId, memory[teamId]);
            }
        }

        const { events } = Simulator.advanceBattle(battle, STEP_MS);
        sinceDecision += STEP_MS;

        // Unidades nuevas (automáticas, manuales o de Espartaco).
        if (unitTypeById.size < battle.unitSequence) {
            for (const unit of battle.units) {
                if (!unitTypeById.has(unit.id)) {
                    unitTypeById.set(unit.id, { teamId: unit.teamId, unitTypeId: unit.unitTypeId });
                    statFor(unit.teamId, unit.unitTypeId).launched += 1;
                }
            }
        }

        for (const event of events) {
            if (event.type === 'melee_attack' && event.attackerId) {
                const source = unitTypeById.get(event.attackerId);
                if (source) statFor(source.teamId, source.unitTypeId).damage += Number(event.damage) || 0;
            } else if (event.type === 'projectile_hit' && event.sourceUnitId) {
                const source = unitTypeById.get(event.sourceUnitId);
                if (source) statFor(source.teamId, source.unitTypeId).damage += Number(event.damage) || 0;
            } else if (event.type === 'front_impact' && event.unitId) {
                const source = unitTypeById.get(event.unitId);
                if (source) statFor(source.teamId, source.unitTypeId).frontImpacts += 1;
            }
        }
    }

    // Unidades lanzadas en el último paso.
    for (const unit of battle.units) {
        if (!unitTypeById.has(unit.id)) {
            unitTypeById.set(unit.id, { teamId: unit.teamId, unitTypeId: unit.unitTypeId });
            statFor(unit.teamId, unit.unitTypeId).launched += 1;
        }
    }

    const teamSummary = teamId => {
        const current = team(battle, teamId);

        return {
            unitsLaunched: current.stats.unitsLaunched,
            frontImpacts: current.stats.frontImpacts,
            spartacus: current.stats.spartacusActivations || 0,
            units: unitStats[teamId]
        };
    };

    return {
        seed,
        winner: battle.result?.winnerTeamId || null,
        reason: battle.result?.reason || null,
        durationMs: battle.elapsedMs,
        progressPercent: battle.progressPercent,
        attacker: teamSummary('attacker'),
        defender: teamSummary('defender')
    };
}

// Repite un enfrentamiento con varias semillas y agrega los resultados.
function runMatchup({ attacker, defender, seeds = 5, seedPrefix = '' }) {
    const results = [];

    for (let index = 0; index < seeds; index++) {
        results.push(runBattle({
            attacker,
            defender,
            seed: hashSeed(`${seedPrefix}|${JSON.stringify(attacker)}|${JSON.stringify(defender)}|${index}`)
        }));
    }

    return summarize(results);
}

function summarize(results) {
    const count = results.length || 1;
    const sum = fn => results.reduce((total, item) => total + fn(item), 0);

    const reasons = {};
    for (const item of results) {
        const key = `${item.winner || 'draw'}:${item.reason}`;
        reasons[key] = (reasons[key] || 0) + 1;
    }

    return {
        battles: results.length,
        attackerWins: results.filter(item => item.winner === 'attacker').length,
        defenderWins: results.filter(item => item.winner === 'defender').length,
        draws: results.filter(item => !item.winner).length,
        attackerWinRate: results.filter(item => item.winner === 'attacker').length / count,
        averageDurationMs: sum(item => item.durationMs) / count,
        averageProgressPercent: sum(item => item.progressPercent) / count,
        reasons,
        results
    };
}

// Eficacia agregada por tipo de unidad a partir de varias batallas.
function aggregateUnitStats(results) {
    const totals = {};

    for (const result of results) {
        for (const side of ['attacker', 'defender']) {
            for (const [unitTypeId, stats] of Object.entries(result[side].units)) {
                totals[unitTypeId] ||= newUnitStats();
                totals[unitTypeId].launched += stats.launched;
                totals[unitTypeId].damage += stats.damage;
                totals[unitTypeId].frontImpacts += stats.frontImpacts;
            }
        }
    }

    return Object.fromEntries(
        Object.entries(totals).map(([unitTypeId, stats]) => [unitTypeId, {
            ...stats,
            name: UNITS[unitTypeId]?.name || unitTypeId,
            damagePerLaunch: stats.launched ? stats.damage / stats.launched : 0,
            frontImpactsPerLaunch: stats.launched ? stats.frontImpacts / stats.launched : 0
        }])
    );
}

module.exports = {
    POLICIES,
    DECISION_MS,
    hashSeed,
    lanePressure,
    runBattle,
    runMatchup,
    summarize,
    aggregateUnitStats
};
