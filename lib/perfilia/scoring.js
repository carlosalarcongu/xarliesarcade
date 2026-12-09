'use strict';

// PERFILIA · puntuación de una ronda. Función pura: recibe la elección del
// protagonista y las predicciones y devuelve aciertos y casillas ganadas.
// No mueve fichas (eso lo hace el motor, que aplica después las reglas del
// tablero).

const { RULES, CATEGORIES, isOption } = require('./rules');

function scoreRound({ protagonistId, choice, predictions, category, guesserIds }) {
    const movement = RULES.movement;
    const extreme = category === CATEGORIES.EXTREME;
    const deltas = {};
    const reasons = {};

    const add = (playerId, amount, reason) => {
        if (!amount) return;
        deltas[playerId] = (deltas[playerId] || 0) + amount;
        (reasons[playerId] ||= []).push({ reason, amount });
    };

    // Sin respuesta del protagonista no hay nada que adivinar.
    if (!isOption(choice)) {
        return {
            void: true,
            choice: null,
            hits: [],
            misses: [...guesserIds],
            soleHit: false,
            deltas,
            reasons
        };
    }

    const hits = guesserIds.filter(id => predictions[id] === choice);
    const misses = guesserIds.filter(id => predictions[id] !== choice);
    const soleHit = hits.length === 1;

    for (const id of hits) {
        add(id, extreme ? movement.guesserHit.extreme : movement.guesserHit.casual, 'hit');
    }
    if (soleHit) add(hits[0], movement.soleHitBonus, 'sole_hit');

    add(
        protagonistId,
        Math.min(hits.length * movement.protagonistPerHit, movement.protagonistMaxFromHits),
        'read_by_others'
    );
    if (extreme && hits.length > 0) {
        add(protagonistId, movement.protagonistExtremeBonus, 'extreme_bonus');
    }

    return { void: false, choice, hits, misses, soleHit, deltas, reasons };
}

module.exports = { scoreRound };
