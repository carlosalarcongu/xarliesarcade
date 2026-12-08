'use strict';

// IA de batalla para los ejércitos controlados por la CPU en campaña.
//
// Actúa solo a través de la API pública del simulador (carril y tropa
// seleccionados), igual que un jugador; el lanzamiento sigue siendo el
// automático con la recarga de CPU de las reglas. No se usa en la
// simulación individual.
//
// Cada `reactionMs` decide:
//   1. Defender: si el rival avanza por un carril donde la CPU no le frena,
//      se pasa a ese carril con la tropa que mejor responde a la amenaza.
//      Se prioriza la amenaza más cercana a su base.
//   2. Atacar: si no hay amenazas, lanza por el carril con menos enemigos
//      la tropa que antes puntúa (mayor ritmo de impactos).
//
// Los niveles cambian el tiempo de reacción y si elige contramedidas.

const Simulator = require('./combatSimulator');
const { UNITS, RULES } = require('./combatConfig');

const LANE_COUNT = RULES.battlefield.laneCount;
const LANE_LENGTH_M = RULES.battlefield.laneLengthM;

// Medido con el laboratorio (docs/balance/ANALISIS_FASE2.md): reaccionar
// en menos de 1 s no aumenta la dificultad, así que los niveles se
// diferencian por la elección de contramedidas y el tiempo de reacción.
const DIFFICULTIES = Object.freeze({
    easy: Object.freeze({ reactionMs: 2000, counters: false }),
    normal: Object.freeze({ reactionMs: 1000, counters: true })
});

const DEFAULT_DIFFICULTY = 'normal';

function isActiveUnit(unit) {
    return unit.available !== false &&
        unit.status !== 'dead' &&
        !unit.frontImpactCounted;
}

function canAttack(definition) {
    return Boolean(definition?.attack) && Number(definition.damage) > 0;
}

// Daño por segundo aproximado de un tipo de unidad.
function damagePerSecond(definition) {
    if (!canAttack(definition)) return 0;
    return definition.damage / (definition.attack.cooldownMs / 1000);
}

// Ritmo de puntuación en un carril vacío (impactos por segundo).
function scoringRate(definition) {
    return 1000 / definition.launchCooldownMs;
}

// Puntuación de una tropa propia frente a una amenaza enemiga. Heurística
// legible, deducida de los duelos del laboratorio de equilibrio (E5):
// - contra unidades sin ataque (corredores, escuderos) gana quien mata
//   rápido;
// - contra cuerpo a cuerpo, el alcance permite golpear antes del contacto;
// - contra tiradores, conviene llegar pronto y aguantar.
function counterScore(own, enemy) {
    if (!canAttack(own)) {
        // Un escudero solo frena; útil contra cuerpo a cuerpo.
        return enemy?.attack?.mode === 'melee' ? own.health / 100 : 0;
    }

    const dps = damagePerSecond(own);
    const range = Number(own.attack.rangeM) || 0;

    if (!canAttack(enemy)) {
        return dps * 2 + scoringRate(own);
    }

    if (enemy.attack.mode === 'melee') {
        return dps + range * 4 + own.health / 25;
    }

    return dps + own.speedMps * 4 + own.health / 20;
}

function bestCounter(unitIds, enemyTypeIds) {
    let best = null;
    let bestScore = -Infinity;

    for (const unitId of unitIds) {
        const own = UNITS[unitId];
        if (!own) continue;

        let score = 0;
        for (const enemyId of enemyTypeIds) score += counterScore(own, UNITS[enemyId]);
        score /= Math.max(1, enemyTypeIds.length);

        if (score > bestScore) {
            best = unitId;
            bestScore = score;
        }
    }

    return best;
}

function bestScorer(unitIds) {
    return [...unitIds].sort((a, b) =>
        scoringRate(UNITS[b]) - scoringRate(UNITS[a]) ||
        UNITS[b].speedMps - UNITS[a].speedMps
    )[0];
}

// Lectura del campo desde el punto de vista de un equipo.
function readLanes(battle, team) {
    const lanes = Array.from({ length: LANE_COUNT }, (_, index) => ({
        index,
        enemyCount: 0,
        enemyThreat: 0,
        enemyTypes: new Map(),
        ownCount: 0,
        ownStrength: 0
    }));

    for (const unit of battle.units) {
        if (!isActiveUnit(unit)) continue;

        const lane = lanes[unit.laneIndex];
        if (!lane) continue;

        if (unit.teamId === team.id) {
            lane.ownCount += 1;
            lane.ownStrength += Number(unit.currentHealth) || 0;
            continue;
        }

        // Cercanía a la base propia: 0 recién salido, 1 a punto de impactar.
        const distanceToOwnBase = team.direction === 1
            ? unit.x
            : LANE_LENGTH_M - unit.x;
        const closeness = 1 - Math.max(0, Math.min(1, distanceToOwnBase / LANE_LENGTH_M));

        lane.enemyCount += 1;
        lane.enemyThreat += (Number(unit.currentHealth) || 0) * (0.5 + closeness);
        lane.enemyTypes.set(unit.unitTypeId, (lane.enemyTypes.get(unit.unitTypeId) || 0) + 1);
    }

    return lanes;
}

function createBattleAi(options = {}) {
    const difficultyId = Object.hasOwn(DIFFICULTIES, options.difficulty)
        ? options.difficulty
        : DEFAULT_DIFFICULTY;
    const settings = DIFFICULTIES[difficultyId];

    let nextDecisionAtMs = 0;

    return {
        difficulty: difficultyId,

        // Llamar antes de avanzar la batalla. Devuelve la decisión tomada
        // (o null si todavía no le toca decidir).
        decide(battle, teamId) {
            if (battle.status !== 'active') return null;

            const team = battle.teams.find(item => item.id === teamId);
            if (!team || team.isCpu !== true) return null;
            if (battle.elapsedMs + 1e-7 < nextDecisionAtMs) return null;

            nextDecisionAtMs = battle.elapsedMs + settings.reactionMs;

            if (!team.autoLaunch) Simulator.setAutoLaunch(battle, teamId, true);

            const lanes = readLanes(battle, team);
            const unitIds = team.selectedUnitIds;

            // 1. Defensa: carril con más amenaza enemiga sin respuesta.
            const threatened = lanes
                .filter(lane => lane.enemyCount > 0 && lane.enemyThreat > lane.ownStrength)
                .sort((a, b) => (b.enemyThreat - b.ownStrength) - (a.enemyThreat - a.ownStrength))[0];

            let decision;

            if (threatened) {
                const enemyTypes = [...threatened.enemyTypes.keys()];
                const unitId = settings.counters
                    ? bestCounter(unitIds, enemyTypes)
                    : team.selectedUnitId;

                decision = { mode: 'defend', laneIndex: threatened.index, unitId };
            } else {
                // 2. Ataque: carril con menos enemigos; a igualdad, el actual.
                const current = team.selectedLaneIndex ?? 0;
                const free = lanes.reduce((best, lane) =>
                    lane.enemyCount < best.enemyCount ? lane : best,
                lanes[current]);

                decision = {
                    mode: 'attack',
                    laneIndex: free.index,
                    unitId: settings.counters ? bestScorer(unitIds) : team.selectedUnitId
                };
            }

            if (decision.laneIndex !== (team.selectedLaneIndex ?? 0)) {
                Simulator.setSelectedLane(battle, teamId, decision.laneIndex);
            }

            if (decision.unitId && decision.unitId !== team.selectedUnitId) {
                Simulator.selectUnit(battle, teamId, decision.unitId);
            }

            return decision;
        }
    };
}

module.exports = {
    DIFFICULTIES,
    DEFAULT_DIFFICULTY,
    createBattleAi,
    counterScore,
    bestCounter,
    bestScorer
};
