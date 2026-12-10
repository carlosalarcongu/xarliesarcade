'use strict';

// UNANIMIX · reglas y constantes.
//
// Todo lo que se puede ajustar sin tocar el motor está aquí: número de
// jugadores, palabras por ronda, tiempos, rondas por partida y fórmula de
// puntuación.

const RULES = Object.freeze({
    players: Object.freeze({ min: 3, max: 8 }),

    // Palabras que escribe cada jugador por ronda.
    wordsPerRound: 8,
    // Longitud máxima de cada respuesta (tal y como la escribe el jugador).
    maxWordLength: 24,

    // Tiempo para escribir las ocho palabras. Se propuso 60 s, pero en el
    // móvil escribir ocho palabras (pensar + teclear + corregir) lleva unos
    // 8–10 s cada una: 60 s deja fuera a muchos jugadores. 90 s es el valor
    // por defecto; 60 s queda como modo rápido.
    answerSecondsOptions: Object.freeze([60, 90, 120]),
    defaultAnswerSeconds: 90,

    // Rondas por partida. Con 90 s de escritura y ~45 s de revelación, 8
    // rondas se acercan a los 20 minutos objetivo (5 rondas ≈ 12 min).
    roundOptions: Object.freeze([5, 8, 10]),
    defaultRounds: 8,

    // Al acabar el tiempo, las palabras válidas del borrador de quien no ha
    // enviado cuentan igualmente (sin duplicados y sin vacías).
    countDraftsOnTimeout: true,

    scoring: Object.freeze({
        // Puntos por palabra = número de OTROS jugadores que escribieron la
        // misma palabra (normalizada) × pointsPerOtherPlayer.
        pointsPerOtherPlayer: 1
    })
});

module.exports = { RULES };
