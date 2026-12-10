'use strict';

// A-X-F · puntuación (aprobada por el usuario el 2026-12-10).
//
// - Quien adivina: max(0, 10 − 2 × |predicción − nota|) → 10, 8, 6, 4, 2, 0.
// - Protagonista: redondear(10 − 2 × |media − nota|), con la media de todas
//   las predicciones válidas. Puede ser negativa. Sin predicciones no puntúa.
//
// La media se calcula con precisión completa; solo se redondea la
// puntuación final del protagonista (Math.round: x,5 sube; −x,5 sube hacia 0).

function guesserPoints(prediction, note) {
    return Math.max(0, 10 - 2 * Math.abs(prediction - note));
}

function mean(values) {
    if (!values.length) return null;
    return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function protagonistPoints(meanValue, note) {
    if (meanValue === null || meanValue === undefined) return null;
    // Se suma 0 para no devolver −0.
    return Math.round(10 - 2 * Math.abs(meanValue - note)) + 0;
}

// Resultado completo de un turno.
//   predictions: [{ playerId, value }]
function scoreTurn(note, predictions) {
    const rows = predictions.map(item => {
        const distance = Math.abs(item.value - note);
        return {
            playerId: item.playerId,
            value: item.value,
            distance,
            exact: distance === 0,
            points: guesserPoints(item.value, note)
        };
    });

    const average = mean(rows.map(row => row.value));
    return {
        note,
        predictions: rows,
        mean: average,
        meanDistance: average === null ? null : Math.abs(average - note),
        protagonistPoints: protagonistPoints(average, note)
    };
}

module.exports = { guesserPoints, mean, protagonistPoints, scoreTurn };
