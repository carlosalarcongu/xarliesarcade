'use strict';

// UNANIMIX · coincidencias y puntuación de una ronda.
//
// Regla: cada palabra da tantos puntos como OTROS jugadores hayan escrito la
// misma palabra (comparada con normalize.normalizeKey).
//   3 jugadores escriben «playa»  → cada uno +2
//   2 jugadores escriben «piscina» → cada uno +1
//   «montaña» solo una vez          → 0
// Es determinista: el resultado solo depende de las palabras recibidas.

const { RULES } = require('./rules');

const collator = new Intl.Collator('es', { sensitivity: 'variant' });

// Letras con tilde, diéresis u otras marcas: la grafía más completa.
function accentCount(text) {
    return (text.normalize('NFD').match(/\p{M}/gu) || []).length;
}

function isShouting(text) {
    return /\p{Lu}/u.test(text) && text === text.toLocaleUpperCase('es') && text !== text.toLocaleLowerCase('es');
}

// La forma que se enseña de un grupo: la escritura más repetida; si hay
// empate, la que conserva las tildes («música» antes que «musica»), después
// la que no está toda en mayúsculas y, por último, el orden alfabético.
// Si la elegida está en mayúsculas («MÚSICA»), se enseña en minúsculas: el
// cliente pone la inicial en mayúscula.
function pickDisplay(spellings) {
    const [display] = [...spellings.entries()]
        .sort((a, b) => b[1] - a[1] ||
            accentCount(b[0]) - accentCount(a[0]) ||
            Number(isShouting(a[0])) - Number(isShouting(b[0])) ||
            collator.compare(a[0], b[0]) ||
            (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))[0];
    return isShouting(display) && display.length > 1 ? display.toLocaleLowerCase('es') : display;
}

/**
 * @param {Array<{ playerId: string, words: Array<{ display: string, key: string }> }>} entries
 * @param {{ totalPlayers?: number, pointsPerOtherPlayer?: number }} options
 */
function scoreRound(entries, { totalPlayers = entries.length, pointsPerOtherPlayer = RULES.scoring.pointsPerOtherPlayer } = {}) {
    const byKey = new Map();

    for (const entry of entries) {
        const seen = new Set();
        for (const word of entry.words) {
            // Un jugador no puede coincidir consigo mismo (el motor ya
            // impide repetidos; esto es una salvaguarda).
            if (seen.has(word.key)) continue;
            seen.add(word.key);
            let group = byKey.get(word.key);
            if (!group) {
                group = { key: word.key, playerIds: [], spellings: new Map() };
                byKey.set(word.key, group);
            }
            group.playerIds.push(entry.playerId);
            group.spellings.set(word.display, (group.spellings.get(word.display) || 0) + 1);
        }
    }

    const groups = [...byKey.values()].map(group => {
        const count = group.playerIds.length;
        return {
            key: group.key,
            display: pickDisplay(group.spellings),
            count,
            points: (count - 1) * pointsPerOtherPlayer,
            playerIds: group.playerIds,
            unanimous: count >= 2 && count === totalPlayers
        };
    }).sort((a, b) => b.count - a.count || collator.compare(a.display, b.display) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

    const groupByKey = new Map(groups.map(group => [group.key, group]));
    const players = {};
    for (const entry of entries) {
        const seen = new Set();
        const words = [];
        for (const word of entry.words) {
            if (seen.has(word.key)) continue;
            seen.add(word.key);
            const group = groupByKey.get(word.key);
            words.push({ display: word.display, key: word.key, count: group.count, points: group.points });
        }
        players[entry.playerId] = {
            words,
            total: words.reduce((sum, word) => sum + word.points, 0),
            matched: words.filter(word => word.count > 1).length
        };
    }

    return { groups, players };
}

module.exports = { scoreRound };
