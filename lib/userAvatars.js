'use strict';

// Modelo canónico de avatares de XarliesArcade. Mantiene compatibilidad con
// configuraciones antiguas y valida todas las propiedades en el servidor.
const AVATAR_OPTIONS = Object.freeze({
    hairLength: ['muy_corto', 'corto', 'medio', 'largo', 'muy_largo'],
    hairTexture: ['liso', 'ondulado', 'rizado', 'rastas'],
    hairColor: ['moreno', 'castano_oscuro', 'castano_claro', 'rubio_oscuro', 'rubio_claro', 'pelirrojo', 'plateado', 'azul_fantasia', 'rosa_fantasia'],
    beard: ['sin_barba', 'bigote', 'perilla', 'tres_dias', 'barba', 'frondosa'],
    glasses: [false, true],
    faceShape: ['ovalado', 'alargado', 'cuadrado', 'en_v', 'redondo'],
    eyeSize: ['pequeno', 'mediano', 'grande'],
    hairStyle: ['normal', 'alante', 'atras', 'izquierda', 'derecha', 'librito', 'tupe', 'raya_lado', 'monete', 'cresta'],
    expression: ['sonriente', 'seria', 'morritos', 'guino', 'sorprendida', 'gamberra', 'enfadada', 'estrellas'],
    clothing: ['camiseta', 'sudadera', 'camisa_corbata', 'chaleco', 'deportiva', 'smoking'],
    glassesStyle: ['clasicas', 'redondas', 'cuadradas', 'rectangulares', 'grandes', 'pequenas', 'sol', 'aviador'],
    glassesTint: ['transparente', 'gris', 'azul', 'rosa', 'amarillo'],
    piercing: ['ninguno', 'nariz_aro', 'nariz_lateral', 'septum', 'oreja_aro', 'oreja_pendiente', 'ambas_orejas', 'labio', 'ceja'],
    tattoo: ['ninguno', 'corazon', 'mus', 'grandes', 'chicas', 'oros', 'copas', 'espadas', 'bastos', 'corona', 'trofeo', 'rayo', 'estrella'],
    tattooPosition: ['mejilla_izquierda', 'mejilla_derecha', 'frente', 'cuello'],
    makeup: ['ninguno', 'labios', 'sombra', 'delineado', 'colorete', 'pecas'],
    headwear: ['ninguno', 'gorra', 'gorro', 'sombrero', 'boina', 'casco_moto', 'auriculares', 'cinta', 'bandana', 'corona', 'aureola', 'cuernos'],
    frameStyle: ['ninguno', 'simple', 'neon', 'doble', 'dorado', 'pixel', 'corona'],
    backgroundPattern: ['ninguno', 'puntos', 'rayas', 'cuadricula', 'palabras']
});

const DEFAULT_AVATAR_CONFIG = Object.freeze({
    hairLength: 'corto',
    hairTexture: 'liso',
    hairColor: 'castano_oscuro',
    beard: 'sin_barba',
    glasses: false,
    faceShape: 'ovalado',
    eyeSize: 'mediano',
    hairStyle: 'normal',
    expression: 'sonriente',
    clothing: 'camiseta',
    clothingColor: '#8e44ad',
    glassesStyle: 'clasicas',
    glassesColor: '#263449',
    glassesTint: 'transparente',
    piercing: 'ninguno',
    piercingColor: '#d9dce3',
    tattoo: 'ninguno',
    tattooPosition: 'mejilla_izquierda',
    tattooColor: '#263449',
    makeup: 'ninguno',
    makeupColor: '#e879a5',
    headwear: 'ninguno',
    headwearColor: '#8e44ad',
    frameStyle: 'ninguno',
    frameColor: '#a855f7',
    backgroundColor: 'transparent',
    backgroundPattern: 'ninguno',
    backgroundText: 'MUS'
});

const HEX = /^#[0-9a-fA-F]{6}$/;
const TEXT = /^[\p{L}\p{N} _.-]{1,16}$/u;
const ENUM_KEYS = [
    'hairLength', 'hairTexture', 'hairColor', 'beard', 'faceShape', 'eyeSize',
    'hairStyle', 'expression', 'clothing', 'glassesStyle', 'glassesTint',
    'piercing', 'tattoo', 'tattooPosition', 'makeup', 'headwear',
    'frameStyle', 'backgroundPattern'
];
const COLOR_KEYS = [
    'clothingColor', 'glassesColor', 'piercingColor', 'tattooColor',
    'makeupColor', 'headwearColor', 'frameColor'
];

function enumValue(key, value) {
    return AVATAR_OPTIONS[key].includes(value) ? value : DEFAULT_AVATAR_CONFIG[key];
}

function safeColor(value, fallback) {
    return typeof value === 'string' && HEX.test(value) ? value.toLowerCase() : fallback;
}

function sanitizeAvatarConfig(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const out = {};
    for (const key of ENUM_KEYS) {
        out[key] = enumValue(key, src[key]);
    }
    out.glasses = typeof src.glasses === 'boolean' ? src.glasses : DEFAULT_AVATAR_CONFIG.glasses;
    for (const key of COLOR_KEYS) {
        out[key] = safeColor(src[key], DEFAULT_AVATAR_CONFIG[key]);
    }
    out.backgroundColor = src.backgroundColor === 'transparent'
        ? 'transparent'
        : safeColor(src.backgroundColor, DEFAULT_AVATAR_CONFIG.backgroundColor);
    out.backgroundText = typeof src.backgroundText === 'string' && TEXT.test(src.backgroundText.trim())
        ? src.backgroundText.trim().slice(0, 16)
        : DEFAULT_AVATAR_CONFIG.backgroundText;
    return out;
}

function getAllUserAvatars(db) {
    try {
        const rows = db.prepare('SELECT username, config FROM user_avatars').all();
        const map = Object.create(null);
        for (const row of rows) {
            if (!row || typeof row.username !== 'string') continue;
            try {
                map[row.username.toLowerCase()] = sanitizeAvatarConfig(JSON.parse(row.config));
            } catch (_) {
                map[row.username.toLowerCase()] = { ...DEFAULT_AVATAR_CONFIG };
            }
        }
        return map;
    } catch (_) {
        return {};
    }
}

module.exports = {
    AVATAR_OPTIONS,
    DEFAULT_AVATAR_CONFIG,
    sanitizeAvatarConfig,
    getAllUserAvatars
};
