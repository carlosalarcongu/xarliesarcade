'use strict';

const {
    awardPlayerPoints,
    getPlayerTotalPoints
} = require('./playerPoints');
const { getAccountPointsTotal } = require('./accountPoints');
const { rankForUsername, discountedPrice } = require('./rankPerks');

// Modelo canónico de avatares de XarliesArcade. Mantiene compatibilidad con
// configuraciones antiguas y valida todas las propiedades y costes en el servidor.

const PROFILE_EFFECT_PALETTES = Object.freeze([
    ['amatista', 'Amatista', '#a855f7', '#e9d5ff'],
    ['carmesi', 'Carmesí', '#e11d48', '#fecdd3'],
    ['oceano', 'Océano', '#0284c7', '#bae6fd'],
    ['esmeralda', 'Esmeralda', '#059669', '#a7f3d0'],
    ['dorado', 'Dorado', '#d97706', '#fde68a'],
    ['artico', 'Ártico', '#0ea5e9', '#e0f2fe'],
    ['cobre', 'Cobre', '#c2410c', '#fed7aa'],
    ['neon', 'Neón', '#84cc16', '#d9f99d'],
    ['sakura', 'Sakura', '#db2777', '#fbcfe8'],
    ['obsidiana', 'Obsidiana', '#475569', '#cbd5e1'],
    ['turquesa', 'Turquesa', '#0d9488', '#99f6e4'],
    ['solar', 'Solar', '#eab308', '#fef08a'],
    ['violeta', 'Violeta', '#7c3aed', '#ddd6fe'],
    ['rubi', 'Rubí', '#be123c', '#fda4af'],
    ['galaxia', 'Galaxia', '#6366f1', '#c4b5fd']
]);

const PROFILE_EFFECT_MOTIFS = Object.freeze([
    ['orbitas', 'Órbitas'],
    ['estrellas', 'Estrellas'],
    ['rayos', 'Rayos'],
    ['burbujas', 'Burbujas'],
    ['rombos', 'Rombos'],
    ['particulas', 'Partículas'],
    ['ondas', 'Ondas'],
    ['corazones', 'Corazones'],
    ['hexagonos', 'Hexágonos'],
    ['llamas', 'Llamas']
]);

const PROFILE_EFFECT_ITEMS = Object.freeze(
    PROFILE_EFFECT_PALETTES.flatMap((palette, paletteIndex) =>
        PROFILE_EFFECT_MOTIFS.map((motif, motifIndex) => ({
            value: 'effect_' +
                String(paletteIndex + 1).padStart(2, '0') + '_' +
                String(motifIndex + 1).padStart(2, '0'),
            label: motif[1] + ' · ' + palette[1],
            price: 35 + paletteIndex * 4 + motifIndex * 3,
            motif: motif[0],
            color: palette[2],
            secondary: palette[3]
        }))
    )
);


const COSMETIC_CATALOG = Object.freeze({
    nameStyle: [
        ['clasico', 'Clásico', 0, 'comun'],
        ['rubi', 'Rubí', 35, 'raro'],
        ['oceano', 'Océano', 45, 'raro'],
        ['esmeralda', 'Esmeralda', 55, 'raro'],
        ['dorado', 'Dorado', 90, 'epico'],
        ['neon', 'Neón', 110, 'epico'],
        ['fuego', 'Llamas', 140, 'legendario'],
        ['arcoiris', 'Arcoíris', 150, 'legendario'],
        ['galaxia', 'Galaxia', 180, 'legendario'],
        ['prisma', 'Prisma mítico', 250, 'mitico']
    ],
    auraStyle: [
        ['ninguna', 'Sin aura', 0, 'comun'],
        ['fuego', 'Aura de fuego', 45, 'raro'],
        ['electricidad', 'Electricidad', 60, 'raro'],
        ['estrellas', 'Lluvia de estrellas', 50, 'raro'],
        ['sombra', 'Sombra oscura', 75, 'epico'],
        ['burbujas', 'Burbujas', 45, 'raro'],
        ['cosmica', 'Energía cósmica', 120, 'epico'],
        ['dorada', 'Aura dorada', 180, 'legendario']
    ],
    floatingAccessory: [
        ['ninguno', 'Sin accesorio', 0, 'comun'],
        ['corona', 'Corona flotante', 80, 'epico'],
        ['aureola', 'Halo flotante', 75, 'epico'],
        ['dados', 'Dados', 35, 'raro'],
        ['cartas', 'Naipes', 45, 'raro'],
        ['monedas', 'Monedas', 60, 'raro'],
        ['trofeo', 'Trofeo', 85, 'epico'],
        ['corazones', 'Corazones', 45, 'raro'],
        ['rayo', 'Rayo', 70, 'epico']
    ],
    badge: [
        ['ninguna', 'Sin insignia', 0, 'comun'],
        ['veterano', 'Veterano', 100, 'epico'],
        ['campeon', 'Campeón', 150, 'legendario'],
        ['coleccionista', 'Coleccionista', 120, 'epico'],
        ['leyenda_mus', 'Leyenda del Mus', 180, 'legendario'],
        ['arcade', 'Arcade Master', 70, 'epico'],
        ['estratega', 'Estratega', 90, 'epico'],
        ['explorador', 'Explorador', 90, 'epico'],
        ['maestro_puntos', 'Maestro de xarcoins', 250, 'mitico']
    ],
    cardStyle: [
        ['clasica', 'Clásica', 0, 'comun'],
        ['neon', 'Neón', 60, 'raro'],
        ['dorada', 'Real dorada', 100, 'epico'],
        ['casino', 'Casino', 95, 'epico'],
        ['espacial', 'Espacial', 110, 'epico'],
        ['medieval', 'Medieval', 90, 'epico'],
        ['arcade', 'Arcade retro', 80, 'epico'],
        ['sakura', 'Sakura', 90, 'epico'],
        // Exclusiva de Whitelist (WHITELIST_EXCLUSIVE_ITEMS).
        ['diamante', 'Diamante VIP', 120, 'mitico']
    ],
    collection: [
        ['ninguna', 'Sin colección', 0, 'comun'],
        ['arcade', 'Colección Arcade', 150, 'legendario'],
        ['medieval', 'Colección Medieval', 180, 'legendario'],
        ['casino', 'Colección Casino', 180, 'legendario'],
        ['espacio', 'Colección Espacial', 200, 'legendario'],
        ['oceanica', 'Colección Oceánica', 180, 'legendario'],
        ['sakura', 'Colección Sakura', 190, 'legendario']
    ],
    titlePrefix: [
        ['ninguno', 'Sin título', 0, 'comun'],
        ['don', 'Don', 30, 'raro'],
        ['dona', 'Doña', 30, 'raro'],
        ['maestro', 'Maestro', 55, 'raro'],
        ['maestra', 'Maestra', 55, 'raro'],
        ['el_malevolo', 'El Malévolo', 85, 'epico'],
        ['la_malevola', 'La Malévola', 85, 'epico'],
        ['el_estratega', 'El Estratega', 75, 'epico'],
        ['el_veterano', 'El Veterano', 90, 'epico'],
        ['el_invicto', 'El Invicto', 120, 'legendario'],
        ['el_boss', 'El Boss', 130, 'legendario'],
        ['la_leyenda', 'La Leyenda', 150, 'legendario'],
        ['el_iluminado', 'El Iluminado', 200, 'mitico']
    ],
    widgetTrail: [
        ['ninguna', 'Sin estela', 0, 'comun'],
        ['cian_neon', 'Neón Cian', 40, 'raro'],
        ['fuego', 'Estela de Fuego', 60, 'raro'],
        ['esmeralda', 'Tóxico Esmeralda', 65, 'raro'],
        ['corazones', 'Corazones', 70, 'epico'],
        ['sakura', 'Pétalos Sakura', 75, 'epico'],
        ['dorada', 'Polvo Dorado', 80, 'epico'],
        ['chispas', 'Chispas Estelares', 95, 'epico'],
        ['galaxia', 'Nebulosa Galáctica', 120, 'legendario'],
        ['arcoiris', 'Arcoíris Continuo', 150, 'legendario']
    ],
    entranceEffect: [
        ['ninguno', 'Sin entrada especial', 0, 'comun'],
        ['destello', 'Destello', 80, 'epico'],
        ['energia', 'Explosión de energía', 120, 'epico'],
        ['portal', 'Portal', 180, 'legendario'],
        ['confeti', 'Confeti', 90, 'epico'],
        ['humo', 'Humo', 110, 'epico'],
        ['rayos', 'Descarga eléctrica', 170, 'legendario']
    ]
});

const AVATAR_OPTIONS = Object.freeze({
    profileEffect: ['ninguno', ...PROFILE_EFFECT_ITEMS.map(item => item.value)],
    ...Object.fromEntries(
        Object.entries(COSMETIC_CATALOG).map(([field, items]) =>
            [field, items.map(item => item[0])]
        )
    ),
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

// Precios en puntos de los artículos premium del monigote (0 = gratuito)
const AVATAR_ITEM_PRICES = Object.freeze({
    profileEffect: Object.fromEntries(PROFILE_EFFECT_ITEMS.map(item => [item.value, item.price])),
    ...Object.fromEntries(
        Object.entries(COSMETIC_CATALOG).map(([field, items]) =>
            [field, Object.fromEntries(items.map(item => [item[0], item[2]]))]
        )
    ),
    hairLength: { largo: 10, muy_largo: 15 },
    hairTexture: { rizado: 10, rastas: 25 },
    hairColor: { plateado: 20, azul_fantasia: 25, rosa_fantasia: 25 },
    faceShape: { en_v: 10 },
    beard: { perilla: 15, barba: 20, frondosa: 30 },
    hairStyle: { librito: 15, tupe: 20, monete: 20, cresta: 30 },
    expression: { morritos: 15, gamberra: 20, enfadada: 20, estrellas: 35 },
    clothing: { deportiva: 20, chaleco: 25, camisa_corbata: 35, smoking: 50 },
    glassesStyle: { grandes: 10, pequenas: 10, sol: 25, aviador: 30 },
    glassesTint: { azul: 15, rosa: 15, amarillo: 15 },
    piercing: {
        oreja_aro: 15, oreja_pendiente: 15, nariz_lateral: 15,
        nariz_aro: 20, ambas_orejas: 20, ceja: 20, labio: 20, septum: 25
    },
    tattoo: {
        corazon: 15, estrella: 15, rayo: 20,
        oros: 20, copas: 20, espadas: 20, bastos: 20,
        grandes: 25, chicas: 25, mus: 30, trofeo: 40, corona: 45
    },
    makeup: { pecas: 10, colorete: 15, labios: 15, delineado: 20, sombra: 20 },
    headwear: {
        cinta: 15, bandana: 20, boina: 20, sombrero: 25,
        auriculares: 30, casco_moto: 40, cuernos: 45, aureola: 50, corona: 75
    },
    frameStyle: { doble: 20, pixel: 30, neon: 40, dorado: 50, corona: 75 },
    backgroundPattern: { puntos: 15, rayas: 15, cuadricula: 20, palabras: 40 }
});

const AVATAR_ITEM_LABELS = Object.freeze({
    ...Object.fromEntries(
        Object.entries(COSMETIC_CATALOG).flatMap(([field, items]) =>
            items.map(item => [field + ':' + item[0], item[1]])
        )
    ),
    ...Object.fromEntries(PROFILE_EFFECT_ITEMS.map(item => [
        'profileEffect:' + item.value,
        item.label
    ])),
    'hairLength:largo': 'Pelo largo',
    'hairLength:muy_largo': 'Pelo muy largo',
    'hairTexture:rizado': 'Pelo rizado',
    'hairTexture:rastas': 'Rastas',
    'hairColor:plateado': 'Tinte plateado',
    'hairColor:azul_fantasia': 'Tinte azul fantasía',
    'hairColor:rosa_fantasia': 'Tinte rosa fantasía',
    'faceShape:en_v': 'Rostro en V',
    'beard:perilla': 'Perilla',
    'beard:barba': 'Barba completa',
    'beard:frondosa': 'Barba frondosa',
    'hairStyle:librito': 'Peinado librito',
    'hairStyle:tupe': 'Tupé',
    'hairStyle:monete': 'Moñete',
    'hairStyle:cresta': 'Cresta',
    'expression:morritos': 'Expresión morritos',
    'expression:gamberra': 'Expresión gamberra',
    'expression:enfadada': 'Expresión competitiva',
    'expression:estrellas': 'Ojos de estrella',
    'clothing:deportiva': 'Camiseta deportiva',
    'clothing:chaleco': 'Chaleco elegante',
    'clothing:camisa_corbata': 'Traje y corbata',
    'clothing:smoking': 'Esmoquin de gala',
    'glassesStyle:grandes': 'Gafas grandes',
    'glassesStyle:pequenas': 'Gafas pequeñas',
    'glassesStyle:sol': 'Gafas de sol',
    'glassesStyle:aviador': 'Gafas aviador',
    'glassesTint:azul': 'Cristal azul',
    'glassesTint:rosa': 'Cristal rosa',
    'glassesTint:amarillo': 'Cristal amarillo',
    'piercing:oreja_aro': 'Aro oreja',
    'piercing:oreja_pendiente': 'Pendiente oreja',
    'piercing:nariz_lateral': 'Piercing lateral nariz',
    'piercing:nariz_aro': 'Aro nariz',
    'piercing:ambas_orejas': 'Aros dobles',
    'piercing:ceja': 'Piercing ceja',
    'piercing:labio': 'Piercing labio',
    'piercing:septum': 'Septum',
    'tattoo:corazon': 'Tatuaje corazón',
    'tattoo:estrella': 'Tatuaje estrella',
    'tattoo:rayo': 'Tatuaje rayo',
    'tattoo:oros': 'Tatuaje Oros',
    'tattoo:copas': 'Tatuaje Copas',
    'tattoo:espadas': 'Tatuaje Espadas',
    'tattoo:bastos': 'Tatuaje Bastos',
    'tattoo:grandes': 'Tatuaje Grandes',
    'tattoo:chicas': 'Tatuaje Chicas',
    'tattoo:mus': 'Tatuaje MUS',
    'tattoo:trofeo': 'Tatuaje Trofeo',
    'tattoo:corona': 'Tatuaje Corona',
    'makeup:pecas': 'Pecas',
    'makeup:colorete': 'Colorete',
    'makeup:labios': 'Maquillaje labios',
    'makeup:delineado': 'Delineado',
    'makeup:sombra': 'Sombra de ojos',
    'headwear:cinta': 'Cinta pelo',
    'headwear:bandana': 'Bandana',
    'headwear:boina': 'Boina',
    'headwear:sombrero': 'Sombrero',
    'headwear:auriculares': 'Auriculares',
    'headwear:casco_moto': 'Casco de moto',
    'headwear:cuernos': 'Cuernos',
    'headwear:aureola': 'Aureola',
    'headwear:corona': 'Corona real',
    'frameStyle:doble': 'Marco doble anillo',
    'frameStyle:pixel': 'Marco Arcade Retro',
    'frameStyle:neon': 'Marco Neón Glow',
    'frameStyle:dorado': 'Marco Real / Galardón',
    'frameStyle:corona': 'Marco Campeón',
    'backgroundPattern:puntos': 'Fondo Puntos',
    'backgroundPattern:rayas': 'Fondo Rayas',
    'backgroundPattern:cuadricula': 'Fondo Cuadrícula',
    'backgroundPattern:palabras': 'Fondo Palabras VIP'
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
    backgroundText: 'MUS',
    profileEffect: 'ninguno',
    nameStyle: 'clasico',
    auraStyle: 'ninguna',
    floatingAccessory: 'ninguno',
    badge: 'ninguna',
    cardStyle: 'clasica',
    collection: 'ninguna',
    titlePrefix: 'ninguno',
    widgetTrail: 'ninguna',
    entranceEffect: 'ninguno'
});

const HEX = /^#[0-9a-fA-F]{6}$/;
const TEXT = /^[p{L}p{N} _.-]{1,16}$/u;
const ENUM_KEYS = [
    'nameStyle', 'auraStyle', 'floatingAccessory', 'badge',
    'cardStyle', 'collection', 'titlePrefix', 'widgetTrail', 'entranceEffect',
    'hairLength', 'hairTexture', 'hairColor', 'beard', 'faceShape', 'eyeSize',
    'hairStyle', 'expression', 'clothing', 'glassesStyle', 'glassesTint',
    'piercing', 'tattoo', 'tattooPosition', 'makeup', 'headwear',
    'frameStyle', 'backgroundPattern', 'profileEffect'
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

// Artículos que solo pueden desbloquear y llevar Whitelist y Admin.
const WHITELIST_EXCLUSIVE_ITEMS = Object.freeze(new Set(['cardStyle:diamante', 'backgroundPattern:palabras']));

function isWhitelistExclusive(field, value) {
    return WHITELIST_EXCLUSIVE_ITEMS.has(`${field}:${value}`);
}

function getAvatarItemCost(field, value) {
    const group = AVATAR_ITEM_PRICES[field];
    if (!group) return 0;
    const cost = Number(group[String(value)]);
    return Number.isFinite(cost) && cost > 0 ? cost : 0;
}

function makeAvatarItemKey(field, value) {
    return `${String(field || '').trim()}:${String(value ?? '').trim()}`;
}

function ensureUserAvatarUnlocksTable(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS user_avatar_unlocks (
            username TEXT NOT NULL,
            item_key TEXT NOT NULL,
            cost INTEGER NOT NULL DEFAULT 0,
            unlockedAt TEXT,
            account_id TEXT,
            PRIMARY KEY (username, item_key)
        );
    `);

    const columns = db.pragma('table_info("user_avatar_unlocks")');
    if (!columns.some(column => column.name === 'account_id')) {
        db.exec('ALTER TABLE user_avatar_unlocks ADD COLUMN account_id TEXT');
    }

    // Vincular desbloqueos antiguos únicamente con una cuenta cuyo nombre
    // coincida de forma inequívoca en la tabla users.
    const usersExists = db.prepare(`
        SELECT 1 FROM sqlite_master
        WHERE type='table' AND name='users'
    `).get();

    if (usersExists) {
        const userColumns = db.pragma('table_info("users")');
        if (userColumns.some(column => column.name === 'account_id')) {
            db.exec(`
                UPDATE user_avatar_unlocks
                SET account_id = (
                    SELECT u.account_id
                    FROM users u
                    WHERE LOWER(TRIM(u.username)) =
                          LOWER(TRIM(user_avatar_unlocks.username))
                )
                WHERE account_id IS NULL
                  AND (
                    SELECT COUNT(*)
                    FROM users u
                    WHERE LOWER(TRIM(u.username)) =
                          LOWER(TRIM(user_avatar_unlocks.username))
                      AND u.account_id IS NOT NULL
                  ) = 1;
            `);
        }
    }

    db.exec(`
        CREATE INDEX IF NOT EXISTS idx_avatar_unlocks_account
        ON user_avatar_unlocks(account_id, item_key)
        WHERE account_id IS NOT NULL;
    `);
}

function getUserAvatarUnlocks(db, username, accountId = null) {
    const cleanUser = String(username || '').trim().toLowerCase();
    if (!cleanUser) return [];
    ensureUserAvatarUnlocksTable(db);
    const unlocked = new Set();

    try {
        const rows = accountId
            ? db.prepare(`
                SELECT item_key
                FROM user_avatar_unlocks
                WHERE account_id = ?
            `).all(accountId)
            : db.prepare(`
                SELECT item_key
                FROM user_avatar_unlocks
                WHERE LOWER(TRIM(username)) = ?
                  AND account_id IS NULL
            `).all(cleanUser);
        for (const r of rows) {
            if (r && typeof r.item_key === 'string') unlocked.add(r.item_key);
        }
    } catch (_) {}

    // Conservar compatibilidad con artículos ya equipados antes de introducir precios
    try {
        const existing = db.prepare(`SELECT config FROM user_avatars WHERE LOWER(TRIM(username)) = ?`).get(cleanUser);
        if (existing && typeof existing.config === 'string') {
            const parsed = sanitizeAvatarConfig(JSON.parse(existing.config));
            for (const field of Object.keys(AVATAR_ITEM_PRICES)) {
                const val = parsed[field];
                if (getAvatarItemCost(field, val) > 0) {
                    unlocked.add(makeAvatarItemKey(field, val));
                }
            }
        }
    } catch (_) {}

    return Array.from(unlocked);
}

function getMissingAvatarUnlocks(db, username, config, accountId = null) {
    const cleanCfg = sanitizeAvatarConfig(config);
    const unlockedSet = new Set(getUserAvatarUnlocks(db, username, accountId));
    const missing = [];
    for (const field of Object.keys(AVATAR_ITEM_PRICES)) {
        const val = cleanCfg[field];
        const cost = getAvatarItemCost(field, val);
        if (cost > 0) {
            const key = makeAvatarItemKey(field, val);
            if (!unlockedSet.has(key)) {
                missing.push({
                    field,
                    value: val,
                    itemKey: key,
                    cost: discountedPrice(rankForUsername(db, String(username || '').trim().toLowerCase()), cost),
                    label: AVATAR_ITEM_LABELS[key] || `${field}: ${val}`
                });
            }
        }
    }
    return missing;
}

function unlockUserAvatarItem(db, username, field, value, accountId = null) {
    const cleanUser = String(username || '').trim().toLowerCase();
    if (!cleanUser) throw new Error('Usuario no válido.');
    if (!AVATAR_OPTIONS[field] || !AVATAR_OPTIONS[field].includes(value)) {
        throw new Error('Artículo de monigote no válido.');
    }
    // Descuento por rango: Habitual −10 %, Whitelist −20 %.
    const rank = rankForUsername(db, String(username || '').trim().toLowerCase());
    if (isWhitelistExclusive(field, value) && !['WHITELIST', 'ADMIN'].includes(rank)) {
        throw new Error('Este artículo es exclusivo para usuarios Whitelist.');
    }
    const cost = discountedPrice(rank, getAvatarItemCost(field, value));
    const itemKey = makeAvatarItemKey(field, value);
    ensureUserAvatarUnlocksTable(db);

    const cleanAccountId = typeof accountId === 'string' && accountId.trim()
        ? accountId.trim()
        : null;

    const getBalance = () => cleanAccountId
        ? getAccountPointsTotal(db, cleanAccountId)
        : getPlayerTotalPoints(db, cleanUser);

    const already = getUserAvatarUnlocks(db, cleanUser, cleanAccountId);
    if (cost <= 0 || already.includes(itemKey)) {
        return {
            alreadyUnlocked: true,
            itemKey,
            cost: 0,
            unlockedItems: already,
            totalPoints: getBalance()
        };
    }

    const label = AVATAR_ITEM_LABELS[itemKey] || `${field}: ${value}`;
    const tx = db.transaction(() => {
        const currentBalance = getBalance();
        if (currentBalance < cost) {
            throw new Error(`Xarcoins insuficientes para "${label}". Necesitas ${cost} xarcoins y tienes ${currentBalance} xarcoins.`);
        }
        const awardRes = awardPlayerPoints(db, {
            player: cleanUser,
            accountId: cleanAccountId,
            points: -cost,
            source: 'tienda',
            room: 'monigote',
            reason: `Desbloqueo monigote: ${label}`
        });
        db.prepare(`
            INSERT OR IGNORE INTO user_avatar_unlocks
                (username, item_key, cost, unlockedAt, account_id)
            VALUES (?, ?, ?, ?, ?)
        `).run(
            cleanUser, itemKey, cost, new Date().toISOString(), cleanAccountId
        );

        return {
            alreadyUnlocked: false,
            itemKey,
            label,
            cost,
            entry: awardRes.entry,
            totalPoints: awardRes.totalPoints,
            unlockedItems: getUserAvatarUnlocks(db, cleanUser, cleanAccountId)
        };
    });

    return tx();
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
    WHITELIST_EXCLUSIVE_ITEMS,
    isWhitelistExclusive,
    AVATAR_OPTIONS,
    AVATAR_ITEM_PRICES,
    AVATAR_ITEM_LABELS,
    DEFAULT_AVATAR_CONFIG,
    sanitizeAvatarConfig,
    getAvatarItemCost,
    makeAvatarItemKey,
    ensureUserAvatarUnlocksTable,
    getUserAvatarUnlocks,
    getMissingAvatarUnlocks,
    unlockUserAvatarItem,
    getAllUserAvatars
};
