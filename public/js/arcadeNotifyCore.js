'use strict';

// Xarlie's Arcade · núcleo de las notificaciones globales.
//
// Lógica pura y compartida por el servidor (lib/arcadeNotifications.js) y el
// navegador (public/js/arcadeNotify.js):
//
// - validateNotification(): contrato de una notificación. El resumen tiene
//   como máximo tres palabras (con símbolos o siglas: «+20 pts», «🥇 1.º
//   Sudoku»); si no, se rechaza (no se recorta).
// - createNotifyQueue(): cola de presentación con reloj inyectable. Cada
//   resumen se ve 5 s dentro del widget; al pulsarlo sale de la cola
//   (open) y el componente lo abre en una ventana centrada. Como mucho
//   MAX_VISIBLE a la vez; el resto espera turno en lugar de perderse. Los identificadores ya vistos se ignoran,
//   así que una reconexión no repite avisos.
//
// No toca el DOM: el renderizado vive en arcadeNotify.js.

(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.ArcadeNotifyCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    const MAX_SUMMARY_WORDS = 3;
    const MAX_SUMMARY_LENGTH = 32;
    const MAX_DESCRIPTION_LENGTH = 400;
    const COMPACT_MS = 5000;
    const MAX_VISIBLE = 3;
    const MAX_SEEN_IDS = 300;

    // current: sucesos de la partida en la que está el jugador.
    // general: sucesos del usuario (puntos, recompensas) estén donde estén.
    const SCOPES = Object.freeze(['current', 'general']);

    // El tipo decide el color y el icono.
    const TYPES = Object.freeze({
        points: { icon: '🪙', tone: 'gold' },
        reward: { icon: '🏆', tone: 'gold' },
        bonus: { icon: '🎁', tone: 'violet' },
        attack: { icon: '⚔️', tone: 'red' },
        loss: { icon: '🏳️', tone: 'red' },
        conquest: { icon: '🚩', tone: 'green' },
        success: { icon: '✅', tone: 'green' },
        battle: { icon: '🛡️', tone: 'blue' },
        welcome: { icon: '👋', tone: 'violet' },
        info: { icon: 'ℹ️', tone: 'blue' },
        friend: { icon: '👥', tone: 'green' }
    });

    // Resumen de respaldo por tipo (para avisos guardados con el formato
    // antiguo de hasta cinco palabras).
    const FALLBACK_SUMMARIES = Object.freeze({
        points: 'Xarcoins recibidos',
        reward: 'Recompensa',
        bonus: 'Bonificación',
        attack: '¡Ataque!',
        loss: 'Pérdida',
        conquest: 'Conquista',
        success: '¡Éxito!',
        battle: 'Batalla',
        welcome: 'HOLA!',
        info: 'Aviso'
    });

    const ID_PATTERN = /^[A-Za-z0-9:._-]{1,120}$/;

    function cleanText(value) {
        return String(value ?? '')
            .replace(/[\u0000-\u001f\u007f]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function countWords(text) {
        const clean = cleanText(text);
        return clean ? clean.split(' ').length : 0;
    }

    function isValidSummary(text) {
        const clean = cleanText(text);
        return Boolean(clean) &&
            clean.length <= MAX_SUMMARY_LENGTH &&
            countWords(clean) <= MAX_SUMMARY_WORDS;
    }

    // Resumen válido: el propio o, si no cumple, el de respaldo de su tipo.
    function compactSummary(summary, type) {
        return isValidSummary(summary)
            ? cleanText(summary)
            : (FALLBACK_SUMMARIES[type] || FALLBACK_SUMMARIES.info);
    }

    // Devuelve una copia normalizada o lanza un error con el motivo.
    function validateNotification(input) {
        if (!input || typeof input !== 'object' || Array.isArray(input)) {
            throw new TypeError('La notificación debe ser un objeto.');
        }

        const id = cleanText(input.id);
        if (!ID_PATTERN.test(id)) {
            throw new Error('La notificación necesita un identificador único válido.');
        }

        const scope = SCOPES.includes(input.scope) ? input.scope : null;
        if (!scope) throw new Error('Ámbito de notificación no válido.');

        const type = Object.hasOwn(TYPES, input.type) ? input.type : null;
        if (!type) throw new Error('Tipo de notificación no válido.');

        const summary = cleanText(input.summary);
        if (!isValidSummary(summary)) {
            throw new Error(`El resumen debe tener entre 1 y ${MAX_SUMMARY_WORDS} palabras (máx. ${MAX_SUMMARY_LENGTH} caracteres).`);
        }

        const description = cleanText(input.description).slice(0, MAX_DESCRIPTION_LENGTH) || summary;
        const game = cleanText(input.game).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
        const createdAt = Number.isFinite(Number(input.createdAt)) && Number(input.createdAt) > 0
            ? Number(input.createdAt)
            : Date.now();

        return { id, scope, type, summary, description, game, createdAt };
    }

    function createNotifyQueue(options = {}) {
        const now = options.now || (() => Date.now());
        const schedule = options.setTimeout || ((fn, ms) => setTimeout(fn, ms));
        const cancel = options.clearTimeout || (id => clearTimeout(id));
        const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
        // compactMs puede ser una función (ajuste «velocidad del texto»).
        const compactMsOf = () => {
            const value = typeof options.compactMs === 'function' ? options.compactMs() : options.compactMs;
            return Number(value) > 0 ? Number(value) : COMPACT_MS;
        };
        const maxVisible = Number(options.maxVisible) > 0 ? Number(options.maxVisible) : MAX_VISIBLE;

        const seen = new Set(Array.isArray(options.seenIds) ? options.seenIds.slice(-MAX_SEEN_IDS) : []);
        const waiting = [];
        const visible = [];

        function remember(id) {
            seen.add(id);
            while (seen.size > MAX_SEEN_IDS) seen.delete(seen.values().next().value);
        }

        function snapshot() {
            return {
                visible: visible.map(item => ({ ...item.data, shownAt: item.shownAt })),
                waiting: waiting.length
            };
        }

        function emit() {
            onChange(snapshot());
        }

        function startTimer(item) {
            item.shownAt = now();
            item.timer = schedule(() => {
                item.timer = null;
                remove(item.data.id);
            }, compactMsOf());
        }

        function promote() {
            while (visible.length < maxVisible && waiting.length) {
                const item = waiting.shift();
                visible.push(item);
                startTimer(item);
            }
        }

        function remove(id) {
            const index = visible.findIndex(item => item.data.id === id);
            if (index === -1) return false;
            const [item] = visible.splice(index, 1);
            if (item.timer) cancel(item.timer);
            promote();
            emit();
            return true;
        }

        // Devuelve false si el aviso no es válido o ya se había mostrado.
        function push(input) {
            let data;
            try {
                data = validateNotification(input);
            } catch (error) {
                if (typeof options.onInvalid === 'function') options.onInvalid(error, input);
                return false;
            }

            if (seen.has(data.id)) return false;
            remember(data.id);

            waiting.push({ data, timer: null, shownAt: 0 });
            promote();
            emit();
            return true;
        }

        // Pulsar el resumen (solo mientras sigue visible, dentro de los 5 s):
        // sale del widget y se devuelve para abrirlo en la ventana centrada.
        function open(id) {
            const item = visible.find(entry => entry.data.id === id);
            if (!item) return null;
            remove(id);
            return { ...item.data };
        }

        return {
            push,
            open,
            dismiss: remove,
            has: id => seen.has(id),
            seenIds: () => [...seen],
            snapshot
        };
    }

    return {
        MAX_SUMMARY_WORDS,
        MAX_SUMMARY_LENGTH,
        MAX_DESCRIPTION_LENGTH,
        COMPACT_MS,
        MAX_VISIBLE,
        SCOPES,
        TYPES,
        FALLBACK_SUMMARIES,
        compactSummary,
        countWords,
        isValidSummary,
        validateNotification,
        createNotifyQueue
    };
});
