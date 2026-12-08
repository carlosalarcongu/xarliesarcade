'use strict';

// Resolución de la campaña (Fase 3): eliminación, victoria y resultado
// final. Funciones puras sobre el estado de la sala; games/guerra7.js
// decide cuándo llamarlas y qué emitir.
//
// Reglas (docs/guerra7/FASE3_CAMPANA.md):
// - Eliminación: una nación jugable sin provincias queda eliminada. Su
//   jugador puede seguir mirando o salir. El orden de eliminación fija su
//   puesto: el último eliminado queda por delante.
// - Dominación: una nación con jugador que controla las capitales de todas
//   las demás naciones con jugador gana al momento. Si es el único jugador,
//   sus rivales son las naciones de CPU no neutrales.
// - Tiempo: al acabar, gana el primero de la clasificación (provincias,
//   capitales, coronas).
// - Si todos los jugadores quedan eliminados, la campaña termina.

const REASONS = Object.freeze({
    DOMINATION: 'domination',
    TIME: 'time',
    ALL_ELIMINATED: 'all_eliminated'
});

function isPlayable(team) {
    return Boolean(team) && !team.isNeutral;
}

function ownedProvinces(room, team) {
    return (room.provinces || []).filter(
        province => province.ownerCountryId === team.zoneId
    );
}

function activePlayers(room) {
    return (room.players || []).filter(player => player && !player.abandoned);
}

function teamOfPlayer(room, player) {
    return (room.teams || []).find(team =>
        team.playerId === player.id &&
        team.nationId === player.nationId
    ) || null;
}

// Marca como eliminadas las naciones jugables que se han quedado sin
// provincias. Devuelve las eliminadas en esta llamada.
function updateEliminations(room, now = Date.now()) {
    const eliminated = [];

    room.eliminationSequence ||= 0;

    for (const team of room.teams || []) {
        if (!isPlayable(team) || team.eliminatedAt) continue;
        if (ownedProvinces(room, team).length > 0) continue;

        room.eliminationSequence += 1;
        team.eliminatedAt = now;
        team.eliminationOrder = room.eliminationSequence;

        // Si el jugador sale después, conserva su puesto y su recompensa.
        const player = team.playerId
            ? (room.players || []).find(item => item.id === team.playerId && !item.abandoned)
            : null;

        team.eliminatedPlayer = player
            ? { playerId: player.id, name: String(player.name || 'Jugador').trim() }
            : null;

        eliminated.push({
            nationId: team.nationId,
            nationName: team.nationName,
            playerId: team.playerId || null,
            playerName: team.playerId ? team.playerName : null,
            order: team.eliminationOrder
        });
    }

    return eliminated;
}

function humanTeams(room) {
    return activePlayers(room)
        .map(player => teamOfPlayer(room, player))
        .filter(isPlayable);
}

// Nación que ha conseguido la dominación, o null.
function findDominationWinner(room) {
    const humans = humanTeams(room).filter(team => !team.eliminatedAt);

    for (const team of humans) {
        const otherHumans = humanTeams(room).filter(other => other !== team);

        const rivals = otherHumans.length > 0
            ? otherHumans
            : (room.teams || []).filter(other =>
                other !== team && isPlayable(other)
            );

        if (rivals.length === 0) continue;

        const holdsAll = rivals.every(rival => {
            const capital = (room.provinces || []).find(
                province => province.id === rival.capitalProvinceId
            );
            return capital?.ownerCountryId === team.zoneId;
        });

        if (holdsAll) return team;
    }

    return null;
}

function allPlayersEliminated(room) {
    const humans = humanTeams(room);
    return humans.length > 0 && humans.every(team => team.eliminatedAt);
}

// Clasificación de jugadores: primero los supervivientes por provincias,
// capitales y coronas; después los eliminados, del último al primero.
// El vencedor por dominación ocupa siempre el primer puesto.
function buildStandings(room, { winnerNationId = null } = {}) {
    const rows = [];

    for (const team of room.teams || []) {
        if (!isPlayable(team)) continue;

        const player = activePlayers(room).find(item =>
            item.nationId === team.nationId &&
            team.playerId === item.id
        );

        // Un eliminado que ha salido de la sala conserva su puesto.
        const identity = player
            ? { playerId: player.id, name: String(player.name || 'Jugador').trim() }
            : team.eliminatedAt ? team.eliminatedPlayer : null;

        if (!identity) continue;

        const owned = ownedProvinces(room, team);

        rows.push({
            playerId: identity.playerId,
            name: identity.name,
            nationId: team.nationId,
            nationName: team.nationName,
            clanId: team.clanId || null,
            provinces: owned.length,
            capitals: owned.filter(province => province.capital === true).length,
            crowns: Math.max(0, Number(team.crowns) || 0),
            conquests: Number(team.campaignStats?.conquests) || 0,
            defenses: Number(team.campaignStats?.defenses) || 0,
            eliminated: Boolean(team.eliminatedAt),
            eliminationOrder: team.eliminationOrder || null
        });
    }

    rows.sort((a, b) =>
        (b.nationId === winnerNationId) - (a.nationId === winnerNationId) ||
        a.eliminated - b.eliminated ||
        (b.eliminationOrder || 0) - (a.eliminationOrder || 0) ||
        b.provinces - a.provinces ||
        b.capitals - a.capitals ||
        b.crowns - a.crowns ||
        a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
    );

    return rows.map((row, index) => ({ position: index + 1, ...row }));
}

// Comprueba si la campaña debe terminar antes de tiempo.
function checkEarlyFinish(room) {
    if (room.phase !== 'ACTIVE') return null;

    const dominator = findDominationWinner(room);
    if (dominator) {
        return { reason: REASONS.DOMINATION, winnerNationId: dominator.nationId };
    }

    if (allPlayersEliminated(room)) {
        return { reason: REASONS.ALL_ELIMINATED, winnerNationId: null };
    }

    return null;
}

// Resultado final, una vez resueltas todas las batallas.
function buildFinalResult(room, { reason, winnerNationId = null, finishedAt = Date.now() }) {
    const standings = buildStandings(room, { winnerNationId });

    let winner = null;

    if (reason === REASONS.DOMINATION) {
        winner = standings.find(row => row.nationId === winnerNationId) || null;
    } else if (reason === REASONS.TIME) {
        winner = standings.find(row => !row.eliminated) || null;
    }

    return {
        reason,
        finishedAt,
        winner: winner
            ? {
                playerId: winner.playerId,
                name: winner.name,
                nationId: winner.nationId,
                nationName: winner.nationName
            }
            : null,
        standings
    };
}

module.exports = {
    REASONS,
    updateEliminations,
    findDominationWinner,
    allPlayersEliminated,
    buildStandings,
    checkEarlyFinish,
    buildFinalResult
};
