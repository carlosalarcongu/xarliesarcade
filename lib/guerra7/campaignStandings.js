'use strict';

const { buildStandings } = require('./campaignOutcome');

// Clasificación de la campaña terminada. Si la sala ya tiene un resultado
// final congelado (games/guerra7.js), se usa ese; si no, se calcula con
// las mismas reglas que campaignOutcome.
function buildCampaignStandings(room) {
    if (!room || room.phase !== 'FINISHED') return null;

    const activeBattles = (room.activeBattles || []).some(record =>
        record.status === 'ACTIVE' &&
        record.engineBattle?.status === 'active'
    );

    // No publicar resultados definitivos mientras queden combates.
    if (activeBattles) return null;

    if (Array.isArray(room.finalResult?.standings)) {
        return room.finalResult.standings;
    }

    return buildStandings(room, {
        winnerNationId: room.finishWinnerNationId || null
    });
}

module.exports = { buildCampaignStandings };
