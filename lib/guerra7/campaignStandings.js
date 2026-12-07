'use strict';

function buildCampaignStandings(room) {
    if (!room || room.phase !== 'FINISHED') return null;

    const activeBattles = (room.activeBattles || []).some(record =>
        record.status === 'ACTIVE' &&
        record.engineBattle?.status === 'active'
    );

    // No publicar resultados definitivos mientras queden combates.
    if (activeBattles) return null;

    const standings = [];

    for (const player of room.players || []) {
        if (!player || player.abandoned || !player.nationId) continue;

        const team = (room.teams || []).find(item =>
            item.playerId === player.id &&
            item.nationId === player.nationId
        );

        if (!team) continue;

        const owned = (room.provinces || []).filter(province =>
            province.ownerCountryId === team.zoneId
        );

        standings.push({
            playerId: player.id,
            name: String(player.name || 'Jugador').trim(),
            nationId: team.nationId,
            nationName: team.nationName,
            provinces: owned.length,
            capitals: owned.filter(province =>
                province.capital === true
            ).length,
            crowns: Math.max(0, Number(team.crowns) || 0)
        });
    }

    return standings
        .sort((a, b) =>
            b.provinces - a.provinces ||
            b.capitals - a.capitals ||
            b.crowns - a.crowns ||
            a.name.localeCompare(b.name, 'es', {
                sensitivity: 'base'
            })
        )
        .map((item, index) => ({
            position: index + 1,
            ...item
        }));
}

module.exports = { buildCampaignStandings };
