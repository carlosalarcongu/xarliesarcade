'use strict';

// Modelo canónico de avatares de XarliesArcade. Mantiene compatibilidad con
// configuraciones antiguas y valida todas las propiedades en el servidor.
const AVATAR_OPTIONS = Object.freeze({
    hairLength: ['muy_corto', 'corto', 'medio', 'largo', 'muy_largo'],
    hairTexture: ['liso', 'ondulado', 'rizado', 'rastas'],
    hairColor: ['moreno', 'castano_oscuro', 'castano_claro', 'rubio_oscuro', 'rubio_claro', 'plateado'],
    beard: ['sin_barba', 'tres_dias', 'barba', 'frondosa'],
    glasses: [false, true],
    faceShape: ['ovalado', 'alargado', 'cuadrado', 'en_v', 'redondo'],
    eyeSize: ['pequeno', 'mediano', 'grande'],
    hairStyle: ['normal', 'alante', 'atras', 'izquierda', 'derecha', 'librito'],
    expression: ['sonriente', 'seria', 'morritos'],
    glassesStyle: ['clasicas', 'redondas', 'cuadradas', 'rectangulares', 'grandes', 'pequenas', 'sol'],
    glassesTint: ['transparente', 'gris', 'azul', 'rosa', 'amarillo'],
    piercing: ['ninguno', 'nariz_aro', 'nariz_lateral', 'septum', 'oreja_aro', 'oreja_pendiente', 'labio', 'ceja'],
    tattoo: ['ninguno', 'corazon', 'mus', 'grandes', 'chicas', 'oros', 'copas', 'espadas', 'bastos', 'corona', 'trofeo'],
    tattooPosition: ['mejilla_izquierda', 'mejilla_derecha', 'frente', 'cuello'],
    makeup: ['ninguno', 'labios', 'sombra', 'delineado', 'colorete', 'pecas'],
    headwear: ['ninguno', 'gorra', 'gorro', 'casco_moto', 'auriculares', 'cinta', 'corona'],
    backgroundPattern: ['ninguno', 'puntos', 'rayas', 'cuadricula', 'palabras']
});

const DEFAULT_AVATAR_CONFIG = Object.freeze({
    hairLength: 'corto', hairTexture: 'liso', hairColor: 'castano_oscuro',
    beard: 'sin_barba', glasses: false, faceShape: 'ovalado', eyeSize: 'mediano', hairStyle: 'normal',
    expression: 'sonriente', glassesStyle: 'clasicas', glassesColor: '#263449', glassesTint: 'transparente',
    piercing: 'ninguno', piercingColor: '#d9dce3', tattoo: 'ninguno', tattooPosition: 'mejilla_izquierda',
    tattooColor: '#263449', makeup: 'ninguno', makeupColor: '#e879a5',
    headwear: 'ninguno', headwearColor: '#8e44ad',
    backgroundColor: 'transparent', backgroundPattern: 'ninguno', backgroundText: 'MUS'
});

const HEX = /^#[0-9a-fA-F]{6}$/;
const TEXT = /^[\p{L}\p{N} _.-]{1,16}$/u;
function enumValue(key, value) {
    return AVATAR_OPTIONS[key].includes(value) ? value : DEFAULT_AVATAR_CONFIG[key];
}
function safeColor(value, fallback) { return typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : fallback; }
function sanitizeAvatarConfig(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const out = {};
    for (const key of ['hairLength','hairTexture','hairColor','beard','faceShape','eyeSize','hairStyle','expression','glassesStyle','glassesTint','piercing','tattoo','tattooPosition','makeup','headwear','backgroundPattern']) out[key] = enumValue(key, src[key]);
    out.glasses = typeof src.glasses === 'boolean' ? src.glasses : DEFAULT_AVATAR_CONFIG.glasses;
    for (const key of ['glassesColor','tattooColor','makeupColor','headwearColor']) out[key] = safeColor(src[key], DEFAULT_AVATAR_CONFIG[key]);
    out.piercingColor = safeColor(src.piercingColor, DEFAULT_AVATAR_CONFIG.piercingColor);
    out.backgroundColor = src.backgroundColor === 'transparent' ? 'transparent' : safeColor(src.backgroundColor, DEFAULT_AVATAR_CONFIG.backgroundColor);
    out.backgroundText = typeof src.backgroundText === 'string' && TEXT.test(src.backgroundText.trim()) ? src.backgroundText.trim().slice(0,16) : DEFAULT_AVATAR_CONFIG.backgroundText;
    return out;
}
function getAllUserAvatars(db) {
    try {
        const rows = db.prepare('SELECT username, config FROM user_avatars').all();
        const map = Object.create(null);
        for (const row of rows) {
            if (!row || typeof row.username !== 'string') continue;
            try { map[row.username.toLowerCase()] = sanitizeAvatarConfig(JSON.parse(row.config)); }
            catch (_) { map[row.username.toLowerCase()] = { ...DEFAULT_AVATAR_CONFIG }; }
        }
        return map;
    } catch (_) { return {}; }
}
module.exports = { AVATAR_OPTIONS, DEFAULT_AVATAR_CONFIG, sanitizeAvatarConfig, getAllUserAvatars };
