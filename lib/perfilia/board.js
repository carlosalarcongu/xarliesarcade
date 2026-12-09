'use strict';

// PERFILIA · tablero: aplica el movimiento de una ronda a las fichas,
// incluida LA LÍNEA ROJA (peaje). Sin red ni azar; lo usa el motor.
//
// Estados de una ficha respecto a la línea:
// - before:  todavía no ha llegado.
// - stopped: ha llegado y espera para cruzar (puede haber retrocedido).
// - cleared: ya la ha cruzado (acertando o por haber fallado dos veces).

const { RULES, getRedLine } = require('./rules');

const LINE_STATES = Object.freeze({
    BEFORE: 'before',
    STOPPED: 'stopped',
    CLEARED: 'cleared'
});

function createLineStatus() {
    return { state: LINE_STATES.BEFORE, misses: 0 };
}

// Mueve las fichas de una ronda.
// - deltas: casillas ganadas o perdidas por jugador (puntuación + ladrillo).
// - guesserHits: adivinadores que han acertado (solo un acierto cruza).
// - guesserMisses: adivinadores que han fallado y cuentan como intento.
// Devuelve los eventos de tablero de la ronda.
function applyRoundMovement(game, { deltas = {}, guesserHits = [], guesserMisses = [] } = {}) {
    const line = getRedLine(game.settings.trackLength);
    const hits = new Set(guesserHits);
    const misses = new Set(guesserMisses);
    const events = [];

    for (const id of game.order) {
        const player = game.players[id];
        const status = player.line;
        let amount = deltas[id] || 0;

        // Una ficha colocada ya al otro lado (p. ej. al restaurar una
        // partida) no tiene línea que pagar.
        if (status.state === LINE_STATES.BEFORE && player.position >= line.end) {
            status.state = LINE_STATES.CLEARED;
        }

        // Quien espera en la línea y falla: retrocede y suma un intento.
        if (status.state === LINE_STATES.STOPPED && misses.has(id)) {
            amount -= RULES.redLine.missPenalty;
            status.misses += 1;
            player.stats.penalties += 1;
            player.stats.lineMisses += 1;

            if (status.misses >= RULES.redLine.missesToForce) {
                status.state = LINE_STATES.CLEARED;
                events.push({ type: 'line_forced', playerId: id });
            } else {
                events.push({ type: 'line_miss', playerId: id, misses: status.misses });
            }
        }

        if (!amount) continue;

        const from = player.position;
        let to = Math.max(0, from + amount);

        if (amount > 0 && status.state !== LINE_STATES.CLEARED && to >= line.start) {
            if (status.state === LINE_STATES.STOPPED && hits.has(id)) {
                // El acierto lleva justo al otro lado de la zona.
                to = line.end;
                status.state = LINE_STATES.CLEARED;
                events.push({ type: 'line_crossed', playerId: id });
            } else {
                to = Math.min(to, line.start);
                if (status.state === LINE_STATES.BEFORE && to === line.start) {
                    status.state = LINE_STATES.STOPPED;
                    events.push({ type: 'line_stopped', playerId: id });
                }
            }
        }

        player.position = to;
        if (to > from) player.stats.squaresGained += to - from;
    }

    return events;
}

module.exports = {
    LINE_STATES,
    createLineStatus,
    applyRoundMovement
};
