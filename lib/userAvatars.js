'use strict';

const AVATAR_OPTIONS = Object.freeze({
    hairLength: ['muy_corto', 'corto', 'medio', 'largo', 'muy_largo'],
    hairTexture: ['liso', 'ondulado', 'rizado', 'rastas'],
    hairColor: ['moreno', 'castano_oscuro', 'castano_claro', 'rubio_oscuro', 'rubio_claro', 'plateado'],
    beard: ['sin_barba', 'tres_dias', 'barba', 'frondosa'],
    glasses: [false, true],
    faceShape: ['ovalado', 'alargado', 'cuadrado', 'en_v', 'redondo'],
    eyeSize: ['pequeno', 'mediano', 'grande'],
    hairStyle: ['normal', 'alante', 'atras', 'izquierda', 'derecha', 'librito']
});

const DEFAULT_AVATAR_CONFIG = Object.freeze({
    hairLength: 'corto',
    hairTexture: 'liso',
    hairColor: 'castano_oscuro',
    beard: 'sin_barba',
    glasses: false,
    faceShape: 'ovalado',
    eyeSize: 'mediano',
    hairStyle: 'normal'
});

function sanitizeAvatarConfig(raw) {
    const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    return {
        hairLength: AVATAR_OPTIONS.hairLength.includes(src.hairLength) ? src.hairLength : DEFAULT_AVATAR_CONFIG.hairLength,
        hairTexture: AVATAR_OPTIONS.hairTexture.includes(src.hairTexture) ? src.hairTexture : DEFAULT_AVATAR_CONFIG.hairTexture,
        hairColor: AVATAR_OPTIONS.hairColor.includes(src.hairColor) ? src.hairColor : DEFAULT_AVATAR_CONFIG.hairColor,
        beard: AVATAR_OPTIONS.beard.includes(src.beard) ? src.beard : DEFAULT_AVATAR_CONFIG.beard,
        glasses: Boolean(src.glasses),
        faceShape: AVATAR_OPTIONS.faceShape.includes(src.faceShape) ? src.faceShape : DEFAULT_AVATAR_CONFIG.faceShape,
        eyeSize: AVATAR_OPTIONS.eyeSize.includes(src.eyeSize) ? src.eyeSize : DEFAULT_AVATAR_CONFIG.eyeSize,
        hairStyle: AVATAR_OPTIONS.hairStyle.includes(src.hairStyle) ? src.hairStyle : DEFAULT_AVATAR_CONFIG.hairStyle
    };
}

function getAllUserAvatars(db) {
    try {
        const rows = db.prepare('SELECT username, config FROM user_avatars').all();
        const map = {};
        for (const row of rows) {
            if (!row || typeof row.username !== 'string') continue;
            try {
                map[row.username.toLowerCase()] = sanitizeAvatarConfig(JSON.parse(row.config));
            } catch (e) {
                map[row.username.toLowerCase()] = { ...DEFAULT_AVATAR_CONFIG };
            }
        }
        return map;
    } catch (e) {
        return {};
    }
}

module.exports = {
    AVATAR_OPTIONS,
    DEFAULT_AVATAR_CONFIG,
    sanitizeAvatarConfig,
    getAllUserAvatars
};
