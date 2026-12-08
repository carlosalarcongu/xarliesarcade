'use strict';

// Guerra 7 · detección de eventos de campaña (Fase 4).
//
// Compara dos estados consecutivos (estado de sala + resumen de batallas)
// desde el punto de vista del jugador y devuelve los eventos que merecen
// un aviso. Es lógica pura: no toca el DOM, el sonido ni la vibración
// (de eso se encarga guerra7-feedback.js), y se prueba en Node.
//
// Prioridades:
//   alert   – requiere atención inmediata (te atacan, pierdes territorio)
//   success – buenas noticias propias (conquista, defensa, victoria)
//   info    – contexto general (otros cambios de dueño, eliminaciones)

(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.guerra7Events = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    const LOW_TIME_MS = 60000;

    function myTeam(state) {
        if (!state) return null;

        const me = (state.players || []).find(player => player.isMe && !player.abandoned);
        const playerId = me?.id || state.viewerId || null;
        if (!playerId) return null;

        return (state.teams || []).find(team => team.playerId === playerId) || null;
    }

    function ownersById(state) {
        return new Map((state?.provinces || []).map(province => [province.id, province.ownerCountryId]));
    }

    function provinceName(state, provinceId) {
        return (state?.provinces || []).find(province => province.id === provinceId)?.name || 'una provincia';
    }

    function teamByZone(state, zoneId) {
        return (state?.teams || []).find(team => team.zoneId === zoneId) || null;
    }

    function event(type, priority, message, extra = {}) {
        return { type, priority, message, ...extra };
    }

    // prev/next: { state, battles }. Devuelve una lista de eventos en orden
    // de importancia (alert primero).
    function diffCampaign(prev, next) {
        const events = [];
        const before = prev?.state || null;
        const after = next?.state || null;

        if (!after) return events;

        // El lobby (también tras una revancha) no genera avisos: el mapa
        // vuelve a su reparto inicial.
        if (after.phase === 'LOBBY') return events;
        if (before && before.roomId !== after.roomId) return events;

        const team = myTeam(after);

        // Fases.
        if (before && before.phase !== after.phase) {
            if (after.phase === 'ACTIVE') {
                events.push(event('war_started', 'info', 'La guerra ha comenzado.'));
            } else if (after.phase === 'FINISHED') {
                events.push(event('campaign_finished', 'info', 'La campaña ha terminado.'));
            }
        }

        // Resultado final publicado.
        if (!before?.finalResult && after.finalResult) {
            const winner = after.finalResult.winner;
            const mine = Boolean(team && winner && winner.nationId === team.nationId);

            events.push(mine
                ? event('victory', 'success', '¡Has ganado la campaña!')
                : event('campaign_result', 'info', winner
                    ? `${winner.name} gana la campaña.`
                    : 'La campaña termina sin vencedor.'));
        }

        // Cambios de propiedad territorial (solo con estados comparables).
        const comparable = phase => phase === 'ACTIVE' || phase === 'FINISHED';

        if (
            before &&
            comparable(before.phase) &&
            comparable(after.phase) &&
            Array.isArray(before.provinces) &&
            Array.isArray(after.provinces)
        ) {
            const previousOwners = ownersById(before);

            for (const province of after.provinces) {
                const previousOwner = previousOwners.get(province.id);
                if (!previousOwner || previousOwner === province.ownerCountryId) continue;

                const newOwner = teamByZone(after, province.ownerCountryId);
                const name = province.name || provinceName(after, province.id);

                if (team && previousOwner === team.zoneId) {
                    events.push(event('province_lost', 'alert',
                        `Has perdido ${name} ante ${newOwner?.nationName || 'el enemigo'}.`,
                        { provinceId: province.id }));
                } else if (team && province.ownerCountryId === team.zoneId) {
                    events.push(event('province_conquered', 'success',
                        `Has conquistado ${name}.`, { provinceId: province.id }));
                } else {
                    events.push(event('province_changed', 'info',
                        `${newOwner?.nationName || 'Una nación'} conquista ${name}.`,
                        { provinceId: province.id }));
                }
            }
        }

        // Eliminaciones.
        if (before) {
            const wasEliminated = new Set(
                (before.teams || []).filter(item => item.eliminated).map(item => item.nationId)
            );

            for (const item of after.teams || []) {
                if (!item.eliminated || wasEliminated.has(item.nationId)) continue;

                if (team && item.nationId === team.nationId) {
                    events.push(event('eliminated', 'alert', 'Tu nación ha sido eliminada.'));
                } else {
                    events.push(event('rival_eliminated', 'info', `${item.nationName} ha sido eliminada.`));
                }
            }
        }

        // Batallas: nuevas amenazas y defensas resueltas.
        if (team && Array.isArray(next?.battles)) {
            const known = new Map((prev?.battles || []).map(battle => [battle.battleId, battle]));

            for (const battle of next.battles) {
                const previous = known.get(battle.battleId);
                const defendingMine = battle.defenderNationId === team.nationId;

                if (!previous && battle.status === 'ACTIVE' && defendingMine && Array.isArray(prev?.battles)) {
                    events.push(event('under_attack', 'alert',
                        `${battle.attackerName || 'Un enemigo'} ataca ${battle.provinceName || 'tu provincia'}. Pulsa el escudo para defenderla.`,
                        { provinceId: battle.provinceId, battleId: battle.battleId }));
                }

                const attackingMine = battle.attackerNationId === team.nationId;
                if (
                    previous?.status === 'ACTIVE' &&
                    battle.status === 'FINISHED' &&
                    attackingMine &&
                    battle.result?.outcome !== 'attacker_victory'
                ) {
                    events.push(event('attack_failed', 'alert',
                        `Tu ataque contra ${battle.provinceName || 'la provincia'} no ha logrado conquistarla.`,
                        { provinceId: battle.provinceId, battleId: battle.battleId }));
                }

                if (
                    previous?.status === 'ACTIVE' &&
                    battle.status === 'FINISHED' &&
                    defendingMine &&
                    battle.result?.outcome === 'defender_victory'
                ) {
                    events.push(event('defense_won', 'success',
                        `Has resistido el ataque contra ${battle.provinceName || 'tu provincia'}.`,
                        { provinceId: battle.provinceId, battleId: battle.battleId }));
                }

                if (
                    previous?.status === 'ACTIVE' &&
                    battle.status === 'FINISHED' &&
                    defendingMine &&
                    battle.result?.outcome === 'draw'
                ) {
                    events.push(event('battle_finished', 'info',
                        `La batalla por ${battle.provinceName || 'tu provincia'} ha terminado en tablas: la conservas.`,
                        { provinceId: battle.provinceId, battleId: battle.battleId }));
                }
            }
        }

        const order = { alert: 0, success: 1, info: 2 };
        return events.sort((a, b) => order[a.priority] - order[b.priority]);
    }

    // Aviso de tiempo: devuelve true una vez cuando quedan menos de 60 s.
    function shouldWarnLowTime(state, now, alreadyWarned) {
        if (alreadyWarned || state?.phase !== 'ACTIVE' || !state.campaignEndsAt) return false;
        const remaining = state.campaignEndsAt - now;
        return remaining > 0 && remaining <= LOW_TIME_MS;
    }

    // Copia mínima del estado para comparar más tarde (el cliente modifica
    // state.provinces en el sitio al recibir batallas).
    function observe(state, battles) {
        if (!state) return null;

        return {
            state: {
                roomId: state.roomId,
                phase: state.phase,
                viewerId: state.viewerId,
                finalResult: state.finalResult || null,
                players: (state.players || []).map(player => ({
                    id: player.id, isMe: player.isMe, abandoned: player.abandoned
                })),
                teams: (state.teams || []).map(team => ({
                    nationId: team.nationId, nationName: team.nationName, zoneId: team.zoneId,
                    playerId: team.playerId, eliminated: Boolean(team.eliminated)
                })),
                provinces: (state.provinces || []).map(province => ({
                    id: province.id, name: province.name, ownerCountryId: province.ownerCountryId
                }))
            },
            battles: (battles || []).map(battle => ({
                battleId: battle.battleId,
                status: battle.status,
                provinceId: battle.provinceId,
                provinceName: battle.provinceName,
                attackerName: battle.attackerName,
                attackerNationId: battle.attackerNationId,
                defenderNationId: battle.defenderNationId,
                result: battle.result ? { outcome: battle.result.outcome } : null
            }))
        };
    }

    return { diffCampaign, shouldWarnLowTime, observe, myTeam, LOW_TIME_MS };
});
