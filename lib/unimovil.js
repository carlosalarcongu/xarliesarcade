'use strict';

// Modalidad UNIMÓVIL compartida por los juegos de sala (PERFILIA, UNANIMIX).
//
// Un solo móvil (el del anfitrión) que pasa de mano en mano. Los jugadores
// son locales: no tienen socket ni cuenta, solo un nombre y un id con el
// prefijo «L:». El servidor sigue siendo la única autoridad: el móvil actúa
// en nombre de un jugador local indicando su id, y lo secreto (elecciones,
// predicciones, palabras) nunca vuelve al móvil antes de revelarse. Estas
// partidas no dan puntos del Arcade: no hay cuentas que verificar.

const crypto = require('node:crypto');

const MODES = Object.freeze({ MULTI: 'multi', UNIMOVIL: 'unimovil' });
const MODE_LABELS = Object.freeze({ multi: 'MULTIJUGADOR', unimovil: 'UNIMÓVIL' });
const LOCAL_PREFIX = 'L:';
const MAX_NAME_LENGTH = 20;

function isMode(value) {
    return value === MODES.MULTI || value === MODES.UNIMOVIL;
}

function isLocalId(id) {
    return typeof id === 'string' && id.startsWith(LOCAL_PREFIX);
}

function cleanName(value) {
    if (typeof value !== 'string') return '';
    return value
        .replace(/[\u0000-\u001f\u007f<>]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function isValidName(name) {
    return name.length >= 1 && name.length <= MAX_NAME_LENGTH && /^[\p{L}\p{N} ._-]+$/u.test(name);
}

// Devuelve { ok, list } con el jugador añadido o { ok: false, code, error }.
function addLocalPlayer(list, rawName, { max, takenNames = [] } = {}) {
    const name = cleanName(rawName);
    if (!isValidName(name)) {
        return { ok: false, code: 'invalid_name', error: `Nombre no válido (de 1 a ${MAX_NAME_LENGTH} letras o números).` };
    }
    const lower = name.toLowerCase();
    if (list.some(item => item.name.toLowerCase() === lower) || takenNames.some(item => String(item).toLowerCase() === lower)) {
        return { ok: false, code: 'duplicate_name', error: 'Ya hay un jugador con ese nombre.' };
    }
    if (max && list.length >= max) {
        return { ok: false, code: 'too_many_players', error: `Como máximo ${max} jugadores.` };
    }
    return { ok: true, list: [...list, { id: LOCAL_PREFIX + crypto.randomUUID(), name }] };
}

function removeLocalPlayer(list, playerId) {
    const next = list.filter(item => item.id !== playerId);
    if (next.length === list.length) return { ok: false, code: 'invalid_player', error: 'Jugador no válido.' };
    return { ok: true, list: next };
}

// En UNIMÓVIL no hay temporizador de respuesta (el móvil va pasando de mano
// en mano): el plazo del motor se pone muy lejos y el anfitrión cierra.
const NO_DEADLINE_MS = 24 * 60 * 60 * 1000;

module.exports = {
    MODES,
    MODE_LABELS,
    LOCAL_PREFIX,
    MAX_NAME_LENGTH,
    NO_DEADLINE_MS,
    isMode,
    isLocalId,
    addLocalPlayer,
    removeLocalPlayer
};
