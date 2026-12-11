'use strict';

// Representación compacta de una batalla de campaña para Socket.IO.
//
// getBattleSnapshot() devuelve el estado interno completo del simulador
// (lo usa también la simulación individual por REST y no se modifica).
// Para la campaña multijugador solo se transmite lo que el cliente pinta:
//
// - Unidades: los campos que lee public/js/guerra7-combat.js (posición,
//   vida, objetivo, carril y estado). Las estadísticas fijas de cada tipo
//   de unidad las obtiene el cliente de su catálogo.
// - Eventos: solo los cuerpo a cuerpo recientes, que el cliente usa para
//   las animaciones de ataque y deduplica por (atMs, tipo, atacante, objetivo).

const WIRE_UNIT_FIELDS = Object.freeze([
    'id',
    'unitTypeId',
    'teamId',
    'laneIndex',
    'direction',
    'x',
    'maxHealth',
    'currentHealth',
    'targetId',
    'available',
    'frontImpactCounted',
    'status'
]);

// Ventana de eventos en tiempo de batalla. Con envíos cada ~250 ms, cubre
// varios envíos perdidos o retrasados sin repetir el historial entero.
const WIRE_EVENT_WINDOW_MS = 1500;

// melee_attack y projectile_launched: animación de ataque en el cliente.
const WIRE_EVENT_TYPES = new Set(['melee_attack', 'projectile_launched']);

function roundPosition(value) {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.round(value * 1000) / 1000
        : value;
}

function compactUnit(unit) {
    const result = {};

    for (const field of WIRE_UNIT_FIELDS) {
        if (unit[field] !== undefined) result[field] = unit[field];
    }

    result.x = roundPosition(result.x);
    return result;
}

function compactEvents(events, elapsedMs) {
    if (!Array.isArray(events)) return [];

    const since = (Number(elapsedMs) || 0) - WIRE_EVENT_WINDOW_MS;

    return events
        .filter(event =>
            event &&
            (WIRE_EVENT_TYPES.has(event.type) || (event.type === 'projectile_hit' && event.area)) &&
            Number(event.atMs) >= since
        )
        .map(event => ({
            atMs: event.atMs,
            type: event.type,
            attackerId: event.attackerId ?? event.sourceUnitId ?? null,
            targetId: event.targetId ?? event.targetUnitId ?? null,
            ...(event.type === 'projectile_hit'
                ? { splashIds: (event.splash || []).map(item => item.unitId).filter(Boolean) }
                : {})
        }));
}

function compactSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return snapshot;

    return {
        ...snapshot,
        units: Array.isArray(snapshot.units)
            ? snapshot.units.map(compactUnit)
            : [],
        projectiles: Array.isArray(snapshot.projectiles)
            ? snapshot.projectiles.map(projectile => ({
                ...projectile,
                x: roundPosition(projectile.x)
            }))
            : [],
        recentEvents: compactEvents(snapshot.recentEvents, snapshot.elapsedMs)
    };
}

module.exports = {
    WIRE_UNIT_FIELDS,
    WIRE_EVENT_WINDOW_MS,
    compactSnapshot
};
