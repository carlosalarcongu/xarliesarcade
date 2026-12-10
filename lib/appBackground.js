'use strict';

// Fondo de pantalla general de la aplicación. Lo elige un admin desde el
// panel; se guarda en un JSON (no en la base de datos) y se envía a todos los
// clientes al conectar y al cambiar. Los fondos son tintes suaves sobre el
// color base del tema, así el texto se lee igual en claro y en oscuro.

const fs = require('node:fs');

const BACKGROUND_EVENT = 'app:background';

const PRESETS = Object.freeze([
    { id: 'default', name: 'Clásico' },
    { id: 'aurora', name: 'Aurora' },
    { id: 'atardecer', name: 'Atardecer' },
    { id: 'bosque', name: 'Bosque' },
    { id: 'oceano', name: 'Océano' },
    { id: 'noche', name: 'Noche estrellada' },
    { id: 'liso', name: 'Liso' },
    { id: 'color', name: 'Color personalizado' }
]);
const PRESET_IDS = new Set(PRESETS.map(p => p.id));
const DEFAULT_BACKGROUND = Object.freeze({ preset: 'default', color: '#6c5ce7' });

function sanitize(input) {
    const preset = PRESET_IDS.has(input?.preset) ? input.preset : DEFAULT_BACKGROUND.preset;
    const color = /^#[0-9a-f]{6}$/i.test(String(input?.color || '')) ? input.color.toLowerCase() : DEFAULT_BACKGROUND.color;
    return { preset, color };
}

function createAppBackground({ file, io = null, isAdmin = () => false } = {}) {
    if (!file) throw new Error('appBackground necesita la ruta del archivo.');

    let current;
    try {
        current = { ...sanitize(JSON.parse(fs.readFileSync(file, 'utf8'))) };
    } catch (_) {
        current = { ...DEFAULT_BACKGROUND };
    }

    const payload = () => ({ ...current });

    function set(input, adminName = '') {
        if (!input || typeof input !== 'object' || !PRESET_IDS.has(input.preset)) {
            throw new Error('Fondo no válido.');
        }
        if (input.preset === 'color' && !/^#[0-9a-f]{6}$/i.test(String(input.color || ''))) {
            throw new Error('Color no válido: usa #rrggbb.');
        }
        current = { ...sanitize({ ...current, ...input }) };
        fs.writeFileSync(file, JSON.stringify({
            ...current,
            updatedAt: new Date().toISOString(),
            updatedBy: String(adminName || '').slice(0, 64)
        }, null, 2));
        if (io && typeof io.emit === 'function') io.emit(BACKGROUND_EVENT, payload());
        return payload();
    }

    function attachSocket(socket) {
        socket.emit(BACKGROUND_EVENT, payload());

        socket.on('admin:getBackground', reply => {
            if (typeof reply !== 'function') return;
            if (!isAdmin(socket)) return reply({ success: false, error: 'Solo los administradores.' });
            reply({ success: true, presets: PRESETS, ...payload() });
        });

        socket.on('admin:setBackground', (data, reply) => {
            const respond = typeof reply === 'function' ? reply : () => {};
            if (!isAdmin(socket)) return respond({ success: false, error: 'Solo los administradores.' });
            try {
                respond({ success: true, presets: PRESETS, ...set(data, socket.data?.authenticatedUsername) });
            } catch (error) {
                respond({ success: false, error: error.message });
            }
        });
    }

    return { PRESETS, payload, set, attachSocket };
}

module.exports = { BACKGROUND_EVENT, PRESETS, DEFAULT_BACKGROUND, sanitize, createAppBackground };
