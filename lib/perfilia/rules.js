'use strict';

// PERFILIA · reglas y constantes de balance.
//
// Todo lo que decide cuánto avanza una ficha está aquí, para poder ajustar
// el balance sin tocar el motor. La fórmula de movimiento es la propuesta de
// la etapa 2 (simulada con 2.000 partidas por configuración), aprobada por
// el dueño del juego el 2026-12-09 junto con la Línea Roja (peaje) y el
// ladrillo.

const OPTIONS = Object.freeze(['A', 'B', 'C', 'D']);

const CATEGORIES = Object.freeze({
    CASUAL: 'casual',
    EXTREME: 'extreme'
});

// Intensidad de las tarjetas: 1 (suave) a 3 (muy comprometida). El nivel de
// la sala fija la intensidad máxima y la edad orientativa.
const INTENSITY_LEVELS = Object.freeze({
    suave: Object.freeze({ id: 'suave', label: 'Suave', maxIntensity: 1, minAge: 12, allowsExtreme: false }),
    picante: Object.freeze({ id: 'picante', label: 'Picante', maxIntensity: 2, minAge: 16, allowsExtreme: true }),
    explosivo: Object.freeze({ id: 'explosivo', label: 'Explosivo', maxIntensity: 3, minAge: 18, allowsExtreme: true })
});

const RULES = Object.freeze({
    players: Object.freeze({ min: 3, max: 8 }),

    answerSecondsOptions: Object.freeze([30, 45, 60, 90]),
    defaultAnswerSeconds: 45,

    // Longitud de la pista (casillas de la salida a la meta).
    trackOptions: Object.freeze({
        rapida: 18,
        normal: 24,
        larga: 30
    }),
    defaultTrack: 'normal',

    defaultIntensity: 'picante',

    // Salvaguarda: si nadie llega a la meta en este número de rondas, gana
    // quien vaya primero (mismo desempate que en la meta).
    maxRounds: 30,

    movement: Object.freeze({
        // Adivinador que acierta.
        guesserHit: Object.freeze({ casual: 2, extreme: 3 }),
        // Único adivinador que acierta en la ronda.
        soleHitBonus: 1,
        // Protagonista: +1 por cada adivinador que le acierta, con tope.
        protagonistPerHit: 1,
        protagonistMaxFromHits: 3,
        // En un dilema extremo, si le acierta al menos uno.
        protagonistExtremeBonus: 1
    }),

    // Tipo de dilema según la posición del protagonista en la pista
    // (fracción del recorrido). Las partidas se van poniendo serias.
    escalation: Object.freeze({
        mixedFrom: 1 / 3,
        mixedExtremeChance: 0.35,
        extremeFrom: 2 / 3
    }),

    // Para no repetir tarjetas recientes cuando el mazo se rebaraja.
    recentCardMemory: 12,

    // LA LÍNEA ROJA (peaje). Zona de 3 casillas hacia el 60 % del recorrido.
    // La ficha se detiene al llegar; para cruzar hay que acertar una
    // predicción, cada fallo resta 1 casilla y al segundo fallo la línea
    // queda pagada.
    redLine: Object.freeze({
        name: 'LA LÍNEA ROJA',
        startFraction: 0.6,
        length: 3,
        missPenalty: 1,
        missesToForce: 2
    }),

    // El ladrillo y el MODO EXPLOSIVO.
    brick: Object.freeze({
        perPlayer: 1,
        maxHeld: 1,
        // Se lanza entre rondas y solo antes de la ronda indicada o después.
        firstRound: 3,
        // Protagonista explosivo: el doble de casillas (con tope) si le
        // aciertan; si no le acierta nadie, retrocede.
        protagonistMultiplier: 2,
        protagonistMaxGain: 6,
        protagonistMissPenalty: 2,
        // Apuesta del lanzador en ese turno.
        throwerHitBonus: 2,
        throwerMissPenalty: 2
    }),

    // Comodín del protagonista para cambiar una tarjeta que no quiere
    // responder (una vez por partida, antes de confirmar su respuesta).
    jokersPerPlayer: 1
});

// Casillas de la Línea Roja para una pista: la primera de la zona, la última
// y la primera casilla ya cruzada.
function getRedLine(trackLength) {
    const { startFraction, length } = RULES.redLine;
    const start = Math.round(trackLength * startFraction);
    return { start, last: start + length - 1, end: start + length };
}

function isOption(value) {
    return typeof value === 'string' && OPTIONS.includes(value);
}

function getIntensityLevel(id) {
    return INTENSITY_LEVELS[id] || INTENSITY_LEVELS[RULES.defaultIntensity];
}

function getTrackLength(id) {
    return RULES.trackOptions[id] || RULES.trackOptions[RULES.defaultTrack];
}

module.exports = {
    OPTIONS,
    CATEGORIES,
    INTENSITY_LEVELS,
    RULES,
    isOption,
    getIntensityLevel,
    getTrackLength,
    getRedLine
};
