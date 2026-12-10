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
// tactical (dic 2026, campaña): además de las contramedidas, elige la tropa
// carril a carril según lo que haya en cada uno, valora el golem y la
// catapulta contra grupos y no repite siempre la misma tropa. Antes la
// campaña usaba 'easy', que nunca cambiaba de tropa: con el Clan del Cielo
// defendía solo con palomas (la de recarga más corta) y perdía.
//
// Dic 2026 · niveles de dificultad de la campaña (RULES.aiDifficulty):
//   random   (fácil):   tropa al azar por un carril al azar.
//   lanes    (normal):  acude al carril amenazado (o al más libre), pero
//                       sin un juicio claro: la mitad de las veces elige
//                       una respuesta sensata y la otra, una tropa cualquiera.
//   tactical (difícil): la de antes; coherente, mezcla el ejército.
//   expert   (extremo): siempre la tropa mejor valorada para cada carril,
//                       sin penalizar repeticiones, reacciona antes y usa
//                       Espartaco cuando compensa (oleada o empujón final).
const DIFFICULTIES = Object.freeze({
    random: Object.freeze({ reactionMs: 1500, counters: false, randomLane: true, randomUnit: true }),
    lanes: Object.freeze({ reactionMs: 1500, counters: false, randomUnit: true, judgement: 0.5 }),
    easy: Object.freeze({ reactionMs: 2000, counters: false }),
    normal: Object.freeze({ reactionMs: 1000, counters: true }),
    tactical: Object.freeze({ reactionMs: 1200, counters: true, tactical: true }),
    expert: Object.freeze({ reactionMs: 1100, counters: true, tactical: true, bestOnly: true, spartacus: true })
});

// Azar propio y reproducible de la IA (no consume el de la batalla).
function createAiRandom(seed) {
    let state = 0;
    for (const char of String(seed)) state = (Math.imul(state ^ char.charCodeAt(0), 16777619) + 0x9e3779b9) >>> 0;
    state = state || 1;
    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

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
    // El ametrallador cae al quedarse sin blancos: su daño rinde menos.
    const sustain = own.abilities?.some(ability => ability.type === 'dies_without_targets') ? 0.55 : 1;

    if (!canAttack(enemy)) {
        // Halcón y trampero van primero a por los corredores; la red los para.
        const hunter = own.capabilities?.targetPriority === 'runners' ? 8 : 0;
        const net = own.abilities?.some(ability => ability.type === 'snare_on_hit') ? 6 : 0;
        return (dps * 2 + scoringRate(own) + hunter + net) * sustain;
    }

    if (enemy.attack.mode === 'melee') {
        // El alcance pesa: el arquero golpea antes de que llegue el cuerpo a cuerpo.
        return (dps + range * 6 + own.health / 25) * sustain;
    }

    return (dps + own.speedMps * 4 + own.health / 20) * sustain;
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

// Penalización por repetir tropa (ver laneUnitScore). Medido contra la IA
// 'normal' (dic 2026): en defensa no se penaliza, porque allí pesa más
// frenar la amenaza; en ataque, una penalización moderada mezcla el
// ejército (unos 3,4 tipos por batalla, ninguno por encima de la mitad)
// sin perder eficacia.
const VARIETY = Object.freeze({
    defend: Object.freeze({ lane: 0, field: 0 }),
    attack: Object.freeze({ lane: 0.25, field: 0.08 })
});

// Valor de una tropa propia en un carril concreto (dificultad táctica).
// lane: lectura de readLanes(). recentUnitId: la última tropa enviada a ese
// carril, que se penaliza un poco para variar.
function laneUnitScore(unitId, lane, { defending, recentUnitId, fieldTypes = null, variety = true } = {}) {
    const own = UNITS[unitId];
    if (!own) return -Infinity;

    const enemyTypes = [...lane.enemyTypes.keys()];
    let score;

    if (enemyTypes.length) {
        score = 0;
        for (const enemyId of enemyTypes) {
            score += counterScore(own, UNITS[enemyId]) * lane.enemyTypes.get(enemyId);
        }
        score /= Math.max(1, lane.enemyCount);
    } else {
        // Carril libre: avanzar deprisa y con vida suficiente para puntuar.
        score = (canAttack(own) ? damagePerSecond(own) / 2 : 0) +
            own.speedMps * 6 + Math.min(own.health, 120) / 30 +
            scoringRate(own) * 4;
    }

    const runner = !canAttack(own) && own.capabilities?.passesThroughEnemyUnits;

    // Tropas de capital. El ametrallador cae al quedarse sin blancos: vale
    // contra grupos, poco contra un enemigo suelto. El instructor suelta
    // palomas: es un corredor diferido que puntúa en carriles libres.
    const overheats = own.abilities?.some(ability => ability.type === 'dies_without_targets');
    const summon = own.abilities?.find(ability => ability.type === 'summon_units');

    if (overheats) {
        score *= enemyTypes.length ? Math.min(1.2, 0.35 + lane.enemyCount * 0.3) : 0.5;
    }
    if (summon) {
        const summons = Number(summon.parameters?.maxSummons) || 0;
        score += defending ? 0 : summons * (enemyTypes.length ? 2 : 9);
    }

    // Abanderado: vale por los aliados que ya pelean en ese carril.
    const aura = own.abilities?.find(ability => ability.type === 'damage_aura');
    if (aura) {
        const boost = (Number(aura.parameters?.damageMultiplier) || 1) - 1;
        if (!defending) score += (lane.ownCount || 0) * boost * 20;
    }

    // Ariete: su impacto en el frente vale por varios.
    const impacts = Number(own.capabilities?.frontImpactMultiplier) || 1;
    if (impacts > 1 && !defending) score *= impacts;

    if (defending) {
        // Un corredor no frena a nadie: en defensa casi nunca sirve.
        if (runner || summon) score *= 0.15;

        // El golem aparta a todo el carril; la catapulta castiga grupos.
        if (own.attack?.mode === 'boulder') {
            score += lane.enemyCount * 5 + lane.maxCloseness * 10;
        }
        if (own.capabilities?.stationary) {
            score += lane.enemyCount * 4 + 4;
        }
    } else if (own.capabilities?.stationary) {
        // Una catapulta no puede atacar la base enemiga.
        score *= lane.enemyCount ? 0.6 : 0.05;
    }

    // La recarga de lanzamiento cuenta: lanzar reinicia todas las recargas.
    score /= Math.sqrt(own.launchCooldownMs / 1500);

    // La IA experta no penaliza repetir: elige siempre la mejor.
    if (!variety) return score;

    if (recentUnitId && recentUnitId === unitId) score *= 0.8;

    // Rendimientos decrecientes: cuantas más tropas de ese tipo hay ya en
    // el campo, menos aporta otra igual. Así el ejército se mezcla.
    const sameInLane = lane.ownTypes?.get(unitId) || 0;
    const sameOnField = fieldTypes?.get(unitId) || 0;
    const penalty = defending ? VARIETY.defend : VARIETY.attack;
    score /= 1 + penalty.lane * sameInLane + penalty.field * sameOnField;

    return score;
}

function bestUnitForLane(unitIds, lane, options) {
    let best = null;
    let bestScore = -Infinity;

    for (const unitId of unitIds) {
        const score = laneUnitScore(unitId, lane, options);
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
        ownStrength: 0,
        ownTypes: new Map(),
        maxCloseness: 0
    }));

    for (const unit of battle.units) {
        if (!isActiveUnit(unit)) continue;

        const lane = lanes[unit.laneIndex];
        if (!lane) continue;

        if (unit.teamId === team.id) {
            lane.ownCount += 1;
            lane.ownStrength += Number(unit.currentHealth) || 0;
            lane.ownTypes.set(unit.unitTypeId, (lane.ownTypes.get(unit.unitTypeId) || 0) + 1);
            continue;
        }

        // Cercanía a la base propia: 0 recién salido, 1 a punto de impactar.
        const distanceToOwnBase = team.direction === 1
            ? unit.x
            : LANE_LENGTH_M - unit.x;
        const closeness = 1 - Math.max(0, Math.min(1, distanceToOwnBase / LANE_LENGTH_M));

        lane.enemyCount += 1;
        lane.maxCloseness = Math.max(lane.maxCloseness, closeness);
        lane.enemyThreat += (Number(unit.currentHealth) || 0) * (0.5 + closeness);
        lane.enemyTypes.set(unit.unitTypeId, (lane.enemyTypes.get(unit.unitTypeId) || 0) + 1);
    }

    return lanes;
}

const SPARTACUS_ENDGAME_MS = 60000;

function shouldUseSpartacus(battle, team, decision, threatened) {
    const charge = team.spartacus;
    if (!charge?.available || !(charge.chargesRemaining > 0)) return false;
    if ((team.launchCooldowns?.[team.selectedUnitId] ?? Infinity) > 1e-7) return false;

    const unit = UNITS[team.selectedUnitId];
    if (!unit || unit.capabilities?.stationary) return false;

    if (decision.mode === 'defend') {
        return threatened?.enemyCount >= 3 && threatened.maxCloseness >= 0.7 && canAttack(unit);
    }

    return battle.elapsedMs >= RULES.battle.maximumDurationMs - SPARTACUS_ENDGAME_MS;
}

function decideTactical(lanes, team, unitIds, threatened, recentUnitByLane, variety = true) {
    const fieldTypes = new Map();
    for (const lane of lanes) {
        for (const [unitId, count] of lane.ownTypes) {
            fieldTypes.set(unitId, (fieldTypes.get(unitId) || 0) + count);
        }
    }

    if (threatened) {
        return {
            mode: 'defend',
            laneIndex: threatened.index,
            unitId: bestUnitForLane(unitIds, threatened, {
                defending: true,
                recentUnitId: recentUnitByLane.get(threatened.index),
                fieldTypes,
                variety
            })
        };
    }

    // Sin amenazas: el carril más débil del rival; a igualdad, el actual.
    const current = team.selectedLaneIndex ?? 0;
    const target = lanes.reduce((best, lane) =>
        lane.enemyThreat - lane.ownStrength < best.enemyThreat - best.ownStrength
            ? lane
            : best,
    lanes[current]);

    return {
        mode: 'attack',
        laneIndex: target.index,
        unitId: bestUnitForLane(unitIds, target, {
            defending: false,
            recentUnitId: recentUnitByLane.get(target.index),
            fieldTypes,
            variety
        })
    };
}

function createBattleAi(options = {}) {
    const difficultyId = Object.hasOwn(DIFFICULTIES, options.difficulty)
        ? options.difficulty
        : DEFAULT_DIFFICULTY;
    const base = DIFFICULTIES[difficultyId];
    // reactionMs opcional: los niveles de campaña pueden ajustar el ritmo.
    const settings = Number(options.reactionMs) > 0
        ? { ...base, reactionMs: Number(options.reactionMs) }
        : base;
    const random = typeof options.random === 'function'
        ? options.random
        : createAiRandom(options.seed ?? difficultyId);
    const pick = list => list[Math.min(list.length - 1, Math.floor(random() * list.length))];

    let nextDecisionAtMs = 0;
    const recentUnitByLane = new Map();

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

            if (settings.randomLane) {
                // Fácil: cualquier tropa por cualquier carril.
                decision = {
                    mode: 'random',
                    laneIndex: Math.min(LANE_COUNT - 1, Math.floor(random() * LANE_COUNT)),
                    unitId: pick(unitIds)
                };
            } else if (settings.randomUnit) {
                // Normal: acude al carril que toca, pero sin criterio de tropa.
                const current = team.selectedLaneIndex ?? 0;
                const lane = threatened || lanes.reduce((best, item) =>
                    item.enemyCount < best.enemyCount ? item : best,
                lanes[current]);

                const sensible = random() < (settings.judgement || 0);
                const unitId = !sensible
                    ? pick(unitIds)
                    : threatened
                        ? bestCounter(unitIds, [...threatened.enemyTypes.keys()])
                        : bestScorer(unitIds);

                decision = { mode: threatened ? 'defend' : 'attack', laneIndex: lane.index, unitId };
            } else if (settings.tactical) {
                decision = decideTactical(lanes, team, unitIds, threatened, recentUnitByLane, !settings.bestOnly);
            } else if (threatened) {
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

            if (decision.unitId) recentUnitByLane.set(decision.laneIndex, decision.unitId);

            if (decision.laneIndex !== (team.selectedLaneIndex ?? 0)) {
                Simulator.setSelectedLane(battle, teamId, decision.laneIndex);
            }

            if (decision.unitId && decision.unitId !== team.selectedUnitId) {
                Simulator.selectUnit(battle, teamId, decision.unitId);
            }

            // Experta: Espartaco pone en recarga todo el ejército, así que solo
            // lo usa cuando compensa: una oleada a punto de entrar o el
            // empujón final de la batalla.
            if (settings.spartacus && shouldUseSpartacus(battle, team, decision, threatened)) {
                const used = Simulator.activateSpartacus(battle, teamId);
                if (used?.activated) decision.spartacus = true;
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
    bestScorer,
    laneUnitScore,
    bestUnitForLane
};
