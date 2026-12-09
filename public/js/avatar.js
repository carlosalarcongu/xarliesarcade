// XarliesArcade — monigotes caricaturescos. El modelo y las opciones canónicas
// proceden de lib/userAvatars.js (duplicadas aquí para renderizado cliente).
(function () {
    'use strict';
    const listeners = new Set();
    const boundSockets = new WeakSet();
    let svgUid = 0;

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

    const OPTIONS = {
        profileEffect: [['ninguno', 'Sin efecto'], ...PROFILE_EFFECT_ITEMS.map(item => [item.value, item.label])],
        ...Object.fromEntries(
            Object.entries(COSMETIC_CATALOG).map(([field, items]) =>
                [field, items.map(item => [item[0], item[1]])]
            )
        ),
        hairLength: [['muy_corto','Muy corto'],['corto','Corto'],['medio','Medio'],['largo','Largo'],['muy_largo','Muy largo']],
        hairTexture: [['liso','Liso'],['ondulado','Ondulado'],['rizado','Rizado'],['rastas','Rastas']],
        hairColor: [
            ['moreno','Moreno'],
            ['castano_oscuro','Castaño oscuro'],
            ['castano_claro','Castaño claro'],
            ['rubio_oscuro','Rubio oscuro'],
            ['rubio_claro','Rubio claro'],
            ['pelirrojo','Pelirrojo'],
            ['plateado','Plateado'],
            ['azul_fantasia','Azul'],
            ['rosa_fantasia','Rosa']
        ],
        beard: [
            ['sin_barba','Sin barba'],
            ['bigote','Bigote'],
            ['perilla','Perilla'],
            ['tres_dias','Tres días'],
            ['barba','Barba completa'],
            ['frondosa','Frondosa']
        ],
        glasses: [[false,'Sin gafas'],[true,'Con gafas']],
        faceShape: [['ovalado','Ovalado'],['alargado','Alargado'],['cuadrado','Cuadrado'],['en_v','En V'],['redondo','Redondo']],
        eyeSize: [['pequeno','Pequeños'],['mediano','Medianos'],['grande','Grandes']],
        hairStyle: [
            ['normal','Normal'],
            ['alante','Hacia delante'],
            ['atras','Hacia atrás'],
            ['izquierda','A la izquierda'],
            ['derecha','A la derecha'],
            ['librito','Librito'],
            ['tupe','Tupé'],
            ['raya_lado','Raya al lado'],
            ['monete','Moñete'],
            ['cresta','Cresta']
        ],
        expression: [
            ['sonriente','Sonriente'],
            ['seria','Seria'],
            ['morritos','Morritos'],
            ['guino','Guiño'],
            ['sorprendida','Sorpresa'],
            ['gamberra','Gamberra'],
            ['enfadada','Competitiva'],
            ['estrellas','Estrellas']
        ],
        clothing: [
            ['camiseta','Camiseta'],
            ['sudadera','Sudadera'],
            ['camisa_corbata','Traje y corbata'],
            ['chaleco','Chaleco'],
            ['deportiva','Deportiva'],
            ['smoking','Esmoquin']
        ],
        glassesStyle: [
            ['clasicas','Clásicas'],
            ['redondas','Redondas'],
            ['cuadradas','Cuadradas'],
            ['rectangulares','Rectangulares'],
            ['grandes','Grandes'],
            ['pequenas','Pequeñas'],
            ['sol','De sol'],
            ['aviador','Aviador']
        ],
        glassesTint: [['transparente','Transparentes'],['gris','Gris'],['azul','Azul'],['rosa','Rosa'],['amarillo','Amarillo']],
        piercing: [
            ['ninguno','Ninguno'],
            ['nariz_aro','Aro nariz'],
            ['nariz_lateral','Lateral nariz'],
            ['septum','Septum'],
            ['oreja_aro','Aro oreja'],
            ['oreja_pendiente','Pendiente'],
            ['ambas_orejas','Aros dobles'],
            ['labio','Labio'],
            ['ceja','Ceja']
        ],
        tattoo: [
            ['ninguno','Ninguno'],
            ['corazon','Corazón'],
            ['mus','MUS'],
            ['grandes','Grandes'],
            ['chicas','Chicas'],
            ['oros','Oros'],
            ['copas','Copas'],
            ['espadas','Espadas'],
            ['bastos','Bastos'],
            ['corona','Corona'],
            ['trofeo','Trofeo'],
            ['rayo','Rayo'],
            ['estrella','Estrella']
        ],
        tattooPosition: [['mejilla_izquierda','Mejilla izquierda'],['mejilla_derecha','Mejilla derecha'],['frente','Frente'],['cuello','Cuello']],
        makeup: [['ninguno','Ninguno'],['labios','Labios'],['sombra','Sombra de ojos'],['delineado','Delineado'],['colorete','Colorete'],['pecas','Pecas']],
        headwear: [
            ['ninguno','Ninguno'],
            ['gorra','Gorra'],
            ['gorro','Gorro'],
            ['sombrero','Sombrero'],
            ['boina','Boina'],
            ['casco_moto','Casco de moto'],
            ['auriculares','Auriculares'],
            ['cinta','Cinta pelo'],
            ['bandana','Bandana'],
            ['corona','Corona'],
            ['aureola','Aureola'],
            ['cuernos','Cuernos']
        ],
        frameStyle: [
            ['ninguno','Sin marco'],
            ['simple','Clásico'],
            ['neon','Neón Glow'],
            ['doble','Doble anillo'],
            ['dorado','Real / Galardón'],
            ['pixel','Arcade Retro'],
            ['corona','Campeón']
        ],
        backgroundPattern: [['ninguno','Sin patrón'],['puntos','Puntos'],['rayas','Rayas'],['cuadricula','Cuadrícula'],['palabras','Palabras (privilegiado)']]
    };

    const DEFAULT = {
        hairLength:'corto',hairTexture:'liso',hairColor:'castano_oscuro',beard:'sin_barba',glasses:false,faceShape:'ovalado',eyeSize:'mediano',hairStyle:'normal',
        expression:'sonriente',clothing:'camiseta',clothingColor:'#8e44ad',glassesStyle:'clasicas',glassesColor:'#263449',glassesTint:'transparente',
        piercing:'ninguno',piercingColor:'#d9dce3',tattoo:'ninguno',tattooPosition:'mejilla_izquierda',tattooColor:'#263449',
        makeup:'ninguno',makeupColor:'#e879a5',headwear:'ninguno',headwearColor:'#8e44ad',frameStyle:'ninguno',frameColor:'#a855f7',
        backgroundColor:'transparent',backgroundPattern:'ninguno',backgroundText:'MUS',        profileEffect:'ninguno',
        nameStyle:'clasico',
        auraStyle:'ninguna',
        floatingAccessory:'ninguno',
        badge:'ninguna',
        cardStyle:'clasica',
        collection:'ninguna',
        titlePrefix: 'ninguno',
        widgetTrail: 'ninguna',
        entranceEffect:'ninguno'
    };

    const COLORS = {
        moreno:'#211b1b',
        castano_oscuro:'#70452b',
        castano_claro:'#a66a3f',
        rubio_oscuro:'#b58a36',
        rubio_claro:'#e7c96b',
        pelirrojo:'#c04a21',
        plateado:'#cbd5e1',
        azul_fantasia:'#2563eb',
        rosa_fantasia:'#db2777'
    };

    const ITEM_PRICES = {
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
    };

    const userEconomyCache = Object.create(null);

    // Descuento de la tienda por rango (el servidor aplica el mismo en
    // lib/rankPerks.js): Habitual −10 %, Whitelist y Admin −20 %.
    function rankDiscount() {
        const code = window.app?.getUserRank?.()?.code;
        if (code === "WHITELIST" || code === "ADMIN") return 0.2;
        if (code === "HABITUAL") return 0.1;
        return 0;
    }

    function getItemCost(field, value) {
        const group = ITEM_PRICES[field];
        if (!group) return 0;
        const cost = Number(group[String(value)]);
        if (!Number.isFinite(cost) || cost <= 0) return 0;
        return Math.max(1, Math.round(cost * (1 - rankDiscount())));
    }

    // Exclusivos de Whitelist (lib/userAvatars.js WHITELIST_EXCLUSIVE_ITEMS).
    function isWhitelistExclusive(field, value) {
        return (field === "cardStyle" && value === "diamante") || (field === "backgroundPattern" && value === "palabras");
    }

    function makeItemKey(field, value) {
        return String(field || "") + ":" + String(value ?? "");
    }

    const ALLOWED_COLORS = /^#[0-9a-f]{6}$/i;
    const nameKey = n => String(n || '').trim().toLowerCase();

    function clean(cfg) {
        const src = cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
        const out = { ...DEFAULT };
        Object.keys(OPTIONS).forEach(k => { if (OPTIONS[k].some(([v]) => v === src[k])) out[k] = src[k]; });
        out.glasses = typeof src.glasses === 'boolean' ? src.glasses : DEFAULT.glasses;
        ['clothingColor','glassesColor','piercingColor','tattooColor','makeupColor','headwearColor','frameColor'].forEach(k => {
            if (typeof src[k] === 'string' && ALLOWED_COLORS.test(src[k])) out[k] = src[k];
        });
        if (src.backgroundColor === 'transparent' || (typeof src.backgroundColor === 'string' && ALLOWED_COLORS.test(src.backgroundColor))) {
            out.backgroundColor = src.backgroundColor;
        }
        if (typeof src.backgroundText === 'string' && /^[\p{L}\p{N} _.-]{1,16}$/u.test(src.backgroundText.trim())) {
            out.backgroundText = src.backgroundText.trim();
        }
        return out;
    }

    function escapeXml(s) {
        return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
    }


    function renderProfileEffect(effect) {
        const a = effect.color;
        const b = effect.secondary;
        let svg = '';

        switch (effect.motif) {
            case 'orbitas':
                svg = '<ellipse cx="50" cy="50" rx="45" ry="43" fill="none" stroke="' + a + '" stroke-width="2.5" stroke-dasharray="5 4"/>' +
                      '<ellipse cx="50" cy="50" rx="41" ry="38" fill="none" stroke="' + b + '" stroke-width="1.8" transform="rotate(-28 50 50)"/>';
                break;
            case 'estrellas':
                svg = '<g fill="' + a + '" stroke="' + b + '" stroke-width="1.4"><path d="M13 16L16 23L23 26L16 29L13 36L10 29L3 26L10 23Z"/><path d="M86 15L89 22L96 25L89 28L86 35L83 28L76 25L83 22Z"/><path d="M13 72L16 79L23 82L16 85L13 92L10 85L3 82L10 79Z"/><path d="M86 70L89 77L96 80L89 83L86 90L83 83L76 80L83 77Z"/></g>';
                break;
            case 'rayos':
                svg = '<g stroke="' + a + '" stroke-width="3" stroke-linecap="round" fill="none"><path d="M7 25L16 34L11 34L21 45"/><path d="M93 25L84 34L89 34L79 45"/><path d="M7 72L16 63L11 63L21 52"/><path d="M93 72L84 63L89 63L79 52"/></g>';
                break;
            case 'burbujas':
                svg = '<g fill="none" stroke="' + a + '" stroke-width="2.5"><circle cx="12" cy="19" r="6"/><circle cx="87" cy="19" r="8"/><circle cx="11" cy="76" r="8"/><circle cx="88" cy="76" r="5"/><circle cx="91" cy="48" r="3"/><circle cx="8" cy="48" r="3"/></g>';
                break;
            case 'rombos':
                svg = '<g fill="' + b + '" fill-opacity=".35" stroke="' + a + '" stroke-width="2"><polygon points="13,12 20,22 13,32 6,22"/><polygon points="87,12 94,22 87,32 80,22"/><polygon points="13,68 20,78 13,88 6,78"/><polygon points="87,68 94,78 87,88 80,78"/></g>';
                break;
            case 'particulas':
                svg = '<g fill="' + a + '"><circle cx="10" cy="17" r="2"/><circle cx="19" cy="29" r="3"/><circle cx="89" cy="15" r="2.5"/><circle cx="81" cy="30" r="2"/><circle cx="9" cy="68" r="2.5"/><circle cx="19" cy="85" r="2"/><circle cx="91" cy="69" r="3"/><circle cx="81" cy="86" r="2"/><circle cx="50" cy="7" r="2.2"/><circle cx="50" cy="93" r="2.2"/></g>';
                break;
            case 'ondas':
                svg = '<g fill="none" stroke="' + a + '" stroke-width="2.5"><path d="M5 18Q13 8 21 18T37 18"/><path d="M63 18Q71 8 79 18T95 18"/><path d="M5 82Q13 72 21 82T37 82"/><path d="M63 82Q71 72 79 82T95 82"/></g>';
                break;
            case 'corazones':
                svg = '<g fill="' + a + '" stroke="' + b + '" stroke-width="1"><text x="12" y="29" font-size="17">♥</text><text x="78" y="29" font-size="17">♥</text><text x="12" y="89" font-size="17">♥</text><text x="78" y="89" font-size="17">♥</text></g>';
                break;
            case 'hexagonos':
                svg = '<g fill="' + b + '" fill-opacity=".22" stroke="' + a + '" stroke-width="2"><polygon points="13,10 21,15 21,25 13,30 5,25 5,15"/><polygon points="87,10 95,15 95,25 87,30 79,25 79,15"/><polygon points="13,70 21,75 21,85 13,90 5,85 5,75"/><polygon points="87,70 95,75 95,85 87,90 79,85 79,75"/></g>';
                break;
            case 'llamas':
                svg = '<g fill="' + a + '" fill-opacity=".65" stroke="' + b + '" stroke-width="1.2"><path d="M7 57Q1 43 12 32Q11 43 19 44Q25 55 15 68Q17 57 11 54Z"/><path d="M93 57Q99 43 88 32Q89 43 81 44Q75 55 85 68Q83 57 89 54Z"/><path d="M24 91Q19 82 26 74Q25 82 32 84Q36 91 29 97Z"/><path d="M76 91Q81 82 74 74Q75 82 68 84Q64 91 71 97Z"/></g>';
                break;
        }

        return '<g opacity=".86" stroke-linecap="round" stroke-linejoin="round">' + svg + '</g>';
    }


    const NAME_STYLE_META = {
        clasico: { css: 'color:#ffffff;font-weight:700;' },
        rubi: { css: 'color:#fb7185;font-weight:900;text-shadow:0 0 7px #e11d48;' },
        oceano: { css: 'color:#38bdf8;font-weight:900;text-shadow:0 0 7px #0284c7;' },
        esmeralda: { css: 'color:#34d399;font-weight:900;text-shadow:0 0 7px #059669;' },
        dorado: { css: 'color:#facc15;font-weight:900;text-shadow:0 0 8px #d97706,0 1px 2px #78350f;' },
        neon: { css: 'color:#a3e635;font-weight:900;text-shadow:0 0 5px #84cc16,0 0 13px #84cc16;' },
        fuego: { css: 'color:#fb923c;font-weight:900;text-shadow:0 0 5px #ef4444,0 0 13px #f97316;' },
        arcoiris: { css: 'font-weight:900;background:linear-gradient(90deg,#ef4444,#eab308,#22c55e,#3b82f6,#a855f7);background-clip:text;-webkit-background-clip:text;color:transparent;' },
        galaxia: { css: 'font-weight:900;background:linear-gradient(90deg,#c084fc,#60a5fa,#f0abfc);background-clip:text;-webkit-background-clip:text;color:transparent;text-shadow:0 0 8px #7c3aed;' },
        prisma: { css: 'font-weight:900;-webkit-text-stroke:.45px #ffffff;background:linear-gradient(90deg,#f472b6,#a78bfa,#67e8f9,#fde68a);background-clip:text;-webkit-background-clip:text;color:transparent;text-shadow:0 0 10px #a78bfa;' }
    };

    const TITLE_PREFIX_LABELS = Object.fromEntries(
        (COSMETIC_CATALOG.titlePrefix || [])
            .filter(item => item[0] !== 'ninguno')
            .map(item => [item[0], item[1]])
    );

    const TRAIL_PREVIEW_META = {
        ninguna: { icon: '○', bg: 'rgba(148,163,184,0.2)' },
        cian_neon: { icon: '💠', bg: 'radial-gradient(circle, #22d3ee, #0284c7)' },
        fuego: { icon: '🔥', bg: 'radial-gradient(circle, #fb923c, #dc2626)' },
        esmeralda: { icon: '🧪', bg: 'radial-gradient(circle, #4ade80, #059669)' },
        corazones: { icon: '💖', bg: 'radial-gradient(circle, #fb7185, #be123c)' },
        sakura: { icon: '🌸', bg: 'radial-gradient(circle, #f9a8d4, #db2777)' },
        dorada: { icon: '✨', bg: 'radial-gradient(circle, #fde047, #d97706)' },
        chispas: { icon: '🌟', bg: 'radial-gradient(circle, #fef08a, #7c3aed)' },
        galaxia: { icon: '🌌', bg: 'radial-gradient(circle, #c084fc, #1e1b4b)' },
        arcoiris: { icon: '🌈', bg: 'linear-gradient(135deg, #ef4444, #eab308, #22c55e, #3b82f6, #a855f7)' }
    };

    const BADGE_SYMBOLS = {
        veterano:'★', campeon:'♛', coleccionista:'◆', leyenda_mus:'♠',
        arcade:'🎮', estratega:'♟', explorador:'✦', maestro_puntos:'🏆'
    };

    const COLLECTION_SYMBOLS = {
        arcade:'🎮', medieval:'♜', casino:'♦', espacio:'✦',
        oceanica:'♒', sakura:'✿'
    };

    const ACCESSORY_SYMBOLS = {
        corona:'♛', aureola:'○', dados:'⚄', cartas:'♠',
        monedas:'●', trofeo:'🏆', corazones:'♥', rayo:'ϟ'
    };

    function renderAura(style) {
        const shapes = {
            fuego: '<g fill="none" stroke="#f97316" stroke-width="3" opacity=".85"><path d="M12 72Q1 45 18 24Q17 44 31 43Q38 58 22 82"/><path d="M88 72Q99 45 82 24Q83 44 69 43Q62 58 78 82"/></g>',
            electricidad: '<g fill="none" stroke="#38bdf8" stroke-width="3"><path d="M8 20L20 34L12 37L24 52M92 20L80 34L88 37L76 52M8 78L20 65L12 62L24 48M92 78L80 65L88 62L76 48"/></g>',
            estrellas: '<g fill="#facc15"><path d="M12 12L15 21L24 24L15 27L12 36L9 27L0 24L9 21Z"/><path d="M88 12L91 21L100 24L91 27L88 36L85 27L76 24L85 21Z"/></g>',
            sombra: '<rect x="3" y="3" width="94" height="94" rx="25" fill="none" stroke="#64748b" stroke-width="5" stroke-dasharray="4 5" opacity=".8"/>',
            burbujas: '<g fill="none" stroke="#7dd3fc" stroke-width="2.4"><circle cx="10" cy="27" r="6"/><circle cx="89" cy="23" r="8"/><circle cx="8" cy="73" r="4"/><circle cx="91" cy="74" r="5"/></g>',
            cosmica: '<g fill="none" stroke="#c084fc" stroke-width="2.5"><ellipse cx="50" cy="50" rx="47" ry="25" transform="rotate(-35 50 50)"/><ellipse cx="50" cy="50" rx="47" ry="25" transform="rotate(35 50 50)"/></g>',
            dorada: '<rect x="3" y="3" width="94" height="94" rx="25" fill="none" stroke="#facc15" stroke-width="4" stroke-dasharray="3 3"/><circle cx="50" cy="50" r="47" fill="none" stroke="#fef3c7" stroke-width="1.5"/>'
        };
        return shapes[style] || '';
    }

    function renderFloatingAccessory(style) {
        const symbol = ACCESSORY_SYMBOLS[style];
        if (!symbol) return '';
        const fill = style === 'corazones' ? '#fb7185' : '#facc15';
        return `<g fill="${fill}" stroke="#263449" stroke-width="1.2" font-size="16" font-weight="900" text-anchor="middle">
            <text x="50" y="8">${symbol}</text>
            <text x="92" y="50">${symbol}</text>
            </g>`;
    }

    function cosmeticRarity(field, value) {
        return COSMETIC_CATALOG[field]?.find(item => item[0] === value)?.[3] || '';
    }

    // Rangos públicos (evento ranks:update del servidor). Quien no figura es
    // un invitado. Solo cambian la marca junto al nombre y el marco.
    let publicRanks = null;
    const RANK_MARKS = {
        ADMIN: { mark: '👑', title: 'Admin' },
        WHITELIST: { mark: '⭐', title: 'Whitelist' },
        HABITUAL: { mark: '🎖️', title: 'Habitual' },
        REGISTERED: { mark: '✔', title: 'Registrado' }
    };

    function rankOf(name) {
        if (!publicRanks) return null;
        return publicRanks[nameKey(name)] || 'GUEST';
    }

    function setRanks(map) {
        if (!map || typeof map !== 'object' || Array.isArray(map)) return;
        const next = Object.create(null);
        Object.entries(map).forEach(([k, v]) => {
            if (typeof v === 'string' && RANK_MARKS[v]) next[nameKey(k)] = v;
        });
        publicRanks = next;
        notify("*", null);
    }

    function rankMarkHtml(rank) {
        const meta = RANK_MARKS[rank];
        if (!meta) return '';
        return ` <span class="ua-rank-mark ua-rank-mark-${rank.toLowerCase()}" title="${meta.title}" aria-label="${meta.title}">${meta.mark}</span>`;
    }

    function renderName(name, configOverride = null) {
        const config = configOverride && typeof configOverride === 'object'
            ? clean(configOverride)
            : getConfig(name);
        const style = NAME_STYLE_META[config.nameStyle] || NAME_STYLE_META.clasico;
        const badge = BADGE_SYMBOLS[config.badge] || '';
        const prefix = TITLE_PREFIX_LABELS[config.titlePrefix] || '';
        const collection = COLLECTION_SYMBOLS[config.collection] || '';
        const key = nameKey(name);
        const rank = rankOf(name);
        const rankClass = rank ? ` ua-rank-${rank.toLowerCase()}` : '';
        return `<span class="ua-name ua-name-${config.nameStyle}${rankClass}" data-avatar-name-user="${escapeXml(key)}" data-avatar-name-display="${escapeXml(name)}" style="${style.css}">${badge ? `<span aria-hidden="true">${badge}</span> ` : ''}${prefix ? `<span class="ua-title-prefix" style="opacity:.92; font-style:italic;">${escapeXml(prefix)}</span> ` : ''}${escapeXml(name)}${collection ? ` <span aria-hidden="true">${collection}</span>` : ''}${rankMarkHtml(rank)}</span>`;
    }

    function getProfileCardClass(name) {
        const style = getConfig(name).cardStyle || 'clasica';
        return 'ua-card-' + style;
    }

    function ensureCosmeticStyles() {
        if (!document || document.getElementById('uaCosmeticStyles')) return;
        const style = document.createElement('style');
        style.id = 'uaCosmeticStyles';
        style.textContent = `
            .ua-name-neon { animation: uaNamePulse 1.8s ease-in-out infinite alternate; }
            .ua-name-fuego { animation: uaNameFire 1.5s ease-in-out infinite alternate; }
            .ua-name-galaxia,.ua-name-arcoiris,.ua-name-prisma { background-size:200% 100%; animation:uaNameShine 3s linear infinite; }
            @keyframes uaNamePulse { from { filter:brightness(.85); } to { filter:brightness(1.45); } }
            @keyframes uaNameFire { from { text-shadow:0 0 4px #ef4444; } to { text-shadow:0 0 12px #f97316,0 0 20px #dc2626; } }
            @keyframes uaNameShine { from { background-position:0 50%; } to { background-position:200% 50%; } }
            .ua-profile-card { transition:border-color .25s,box-shadow .25s; }
            .ua-card-neon { box-shadow:0 0 18px #38bdf8!important;border-color:#38bdf8!important; }
            .ua-card-dorada { box-shadow:0 0 18px #eab308!important;border-color:#eab308!important; }
            .ua-card-casino { background:linear-gradient(145deg,#14532d,#064e3b)!important;border-color:#facc15!important; }
            .ua-card-espacial { background:linear-gradient(145deg,#172554,#581c87)!important;border-color:#a78bfa!important; }
            .ua-card-medieval { background:linear-gradient(145deg,#422006,#78350f)!important;border-color:#d6a64f!important; }
            .ua-card-arcade { background:linear-gradient(145deg,#312e81,#581c87)!important;border-color:#c4b5fd!important; }
            .ua-card-sakura { background:linear-gradient(145deg,#831843,#9d174d)!important;border-color:#f9a8d4!important; }
            .ua-card-diamante { background:linear-gradient(145deg,#0c4a6e,#134e4a 55%,#1e1b4b)!important;border-color:#67e8f9!important;box-shadow:0 0 14px rgba(103,232,249,.55),inset 0 0 18px rgba(165,243,252,.18)!important; }
            .ua-card-clasica { }
            .ua-name.ua-rank-guest { color:#94a3b8!important; -webkit-text-fill-color:#94a3b8!important; background:none!important; }
            .ua-name.ua-rank-habitual { text-shadow:0 0 8px rgba(167,139,250,.75); }
            .ua-rank-mark { font-size:.78em; -webkit-text-fill-color:initial; text-shadow:none; }
            .ua-rank-mark-registered { color:#22c55e; font-weight:900; }
            .ua-rank-mark-whitelist { display:inline-block; color:#2dd4bf; animation:uaRankStar 2.4s ease-in-out infinite; }
            @keyframes uaRankStar { 0%,100% { transform:scale(1); filter:drop-shadow(0 0 2px #2dd4bf); } 50% { transform:scale(1.18); filter:drop-shadow(0 0 7px #5eead4); } }
            .ua-rank-frame-whitelist { box-shadow:0 0 0 2px #2dd4bf,0 0 14px rgba(45,212,191,.55)!important; animation:uaRankFrame 3s ease-in-out infinite; }
            .ua-rank-frame-admin { box-shadow:0 0 0 2px #facc15,0 0 14px rgba(250,204,21,.5)!important; }
            @keyframes uaRankFrame { 0%,100% { box-shadow:0 0 0 2px #2dd4bf,0 0 10px rgba(45,212,191,.35); } 50% { box-shadow:0 0 0 2px #5eead4,0 0 18px rgba(94,234,212,.7); } }
            @media (prefers-reduced-motion: reduce) { .ua-rank-mark-whitelist,.ua-rank-frame-whitelist { animation:none; } }
            .ua-entrance-destello { animation:uaEntranceFlash .8s ease-out; }
            .ua-entrance-energia { animation:uaEntranceEnergy .9s ease-out; }
            .ua-entrance-portal { animation:uaEntrancePortal 1.1s ease-out; }
            .ua-entrance-confeti { animation:uaEntranceFlash .9s ease-out; }
            .ua-entrance-humo { animation:uaEntranceFade 1s ease-out; }
            .ua-entrance-rayos { animation:uaEntranceEnergy .8s ease-out; }
            @keyframes uaEntranceFlash { 0% { opacity:.2;filter:brightness(2);transform:scale(.88); } 100% { opacity:1;filter:none;transform:scale(1); } }
            @keyframes uaEntranceEnergy { 0% { filter:brightness(2.2);transform:scale(.8); } 100% { filter:none;transform:scale(1); } }
            @keyframes uaEntrancePortal { 0% { opacity:0;transform:rotate(-25deg) scale(.5); } 100% { opacity:1;transform:none; } }
            @keyframes uaEntranceFade { 0% { opacity:0;filter:blur(5px); } 100% { opacity:1;filter:none; } }
            .av-rarity { display:inline-block;padding:2px 6px;border-radius:6px;font-size:9px;font-weight:900;text-transform:uppercase;letter-spacing:.35px;margin-left:4px; }
            .av-rarity.comun { background:#64748b;color:#fff; }
            .av-rarity.raro { background:#2563eb;color:#fff; }
            .av-rarity.epico { background:#7e22ce;color:#fff; }
            .av-rarity.legendario { background:#b45309;color:#fff; }
            .av-rarity.mitico { background:#be123c;color:#fff; }
            .av-cosmetic-thumb { display:inline-flex;align-items:center;justify-content:center;min-height:35px;min-width:42px;font-size:20px;font-weight:900; }
        `;
        (document.head || document.body).appendChild(style);
    }

    function isLightHex(hex) {
        if (!ALLOWED_COLORS.test(hex || '')) return false;
        const r = parseInt(hex.slice(1, 3), 16) / 255;
        const g = parseInt(hex.slice(3, 5), 16) / 255;
        const b = parseInt(hex.slice(5, 7), 16) / 255;
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.6;
    }

    function renderSvg(name, size = 36, override = null) {
        const c = override ? clean(override) : getConfig(name);
        const hair = COLORS[c.hairColor] || COLORS.castano_oscuro;
        const rx = c.faceShape === 'cuadrado' ? 29 : c.faceShape === 'redondo' ? 35 : c.faceShape === 'alargado' ? 27 : 31;
        const ry = c.faceShape === 'alargado' ? 39 : 35;
        const eyeR = c.eyeSize === 'pequeno' ? 2.8 : c.eyeSize === 'grande' ? 5 : 3.8;
        const clipId = 'avClip_' + (++svgUid);
        const glowId = 'avGlow_' + svgUid;

        // 1. Fondo y patrones recortados al interior del avatar
        const hasPattern = c.backgroundPattern !== 'ninguno';
        const hasSolidBg = c.backgroundColor !== 'transparent';
        const bgFill = hasSolidBg ? c.backgroundColor : (hasPattern ? 'rgba(30, 41, 59, 0.28)' : 'transparent');
        const bg = (hasSolidBg || hasPattern)
            ? `<rect x="4" y="4" width="92" height="92" rx="22" fill="${bgFill}"/>`
            : '';

        const lightBg = hasSolidBg && isLightHex(c.backgroundColor);
        const inkColor = lightBg ? '#0f172a' : '#ffffff';
        const inkStroke = lightBg ? 'rgba(255,255,255,0.68)' : 'rgba(15,23,42,0.58)';

        let pattern = '';
        if (c.backgroundPattern === 'puntos') {
            pattern = `<g fill="${inkColor}" opacity=".34"><circle cx="16" cy="18" r="3.2"/><circle cx="84" cy="20" r="3.8"/><circle cx="14" cy="52" r="2.8"/><circle cx="86" cy="54" r="2.8"/><circle cx="17" cy="82" r="3.8"/><circle cx="83" cy="82" r="3.2"/></g>`;
        } else if (c.backgroundPattern === 'rayas') {
            pattern = `<path d="M-10 75L75 -10M15 105L105 15M-10 35L35 -10M55 110L110 55" stroke="${inkColor}" stroke-width="7" opacity=".24"/>`;
        } else if (c.backgroundPattern === 'cuadricula') {
            pattern = `<path d="M0 22H100M0 48H100M0 74H100M22 0V100M50 0V100M78 0V100" stroke="${inkColor}" stroke-width="1.6" opacity=".25"/>`;
        } else if (c.backgroundPattern === 'palabras') {
            const word = escapeXml(c.backgroundText || 'MUS');
            const len = (c.backgroundText || 'MUS').length;
            const fs = len <= 4 ? 10 : len <= 8 ? 8.2 : 6.8;
            pattern = `<g fill="${inkColor}" stroke="${inkStroke}" stroke-width="1.4" paint-order="stroke" font-weight="900" font-size="${fs}" letter-spacing="0.3" opacity=".8">
                <text x="23" y="17" text-anchor="middle" transform="rotate(-12 23 17)">${word}</text>
                <text x="77" y="17" text-anchor="middle" transform="rotate(-12 77 17)">${word}</text>
                <text x="14" y="47" text-anchor="middle" transform="rotate(-12 14 47)">${word}</text>
                <text x="86" y="47" text-anchor="middle" transform="rotate(-12 86 47)">${word}</text>
                <text x="16" y="76" text-anchor="middle" transform="rotate(-12 16 76)">${word}</text>
                <text x="84" y="76" text-anchor="middle" transform="rotate(-12 84 76)">${word}</text>
                <text x="25" y="93" text-anchor="middle" transform="rotate(-12 25 93)">${word}</text>
                <text x="75" y="93" text-anchor="middle" transform="rotate(-12 75 93)">${word}</text>
            </g>`;
        }

        // 2. Pelo trasero y textura
        const hairBack = c.hairLength === 'muy_corto'
            ? ''
            : `<path d="M${50-rx-3} 48 Q${50-rx-9} 8 50 10 Q${50+rx+9} 8 ${50+rx+3} 48 L${50+rx-3} 68 Q50 88 ${50-rx+3} 68Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;

        let hairLengthExtra = '';
        if (c.hairLength === 'muy_largo') {
            hairLengthExtra = `<path d="M22 40Q12 72 24 91M78 40Q88 72 76 91" stroke="${hair}" stroke-width="8" fill="none" stroke-linecap="round"/>`;
        } else if (c.hairLength === 'largo') {
            hairLengthExtra = `<path d="M22 43Q17 65 26 79M78 43Q83 65 74 79" stroke="${hair}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
        } else if (c.hairLength === 'medio') {
            hairLengthExtra = `<path d="M21 44Q19 56 24 64M79 44Q81 56 76 64" stroke="${hair}" stroke-width="4.5" fill="none" stroke-linecap="round"/>`;
        }

        let textureSvg = '';
        if (c.hairTexture === 'ondulado') {
            textureSvg = `<path d="M${50-rx+5} 23 Q42 19 50 23 Q58 27 ${50+rx-5} 23" fill="none" stroke="#ffffff" stroke-opacity=".22" stroke-width="1.8" stroke-linecap="round"/>`;
        } else if (c.hairTexture === 'rizado') {
            textureSvg = `<g fill="${hair}" stroke="#2b1e14" stroke-width="1.6"><circle cx="${50-rx+2}" cy="24" r="5"/><circle cx="37" cy="14" r="5.5"/><circle cx="50" cy="12" r="5.8"/><circle cx="63" cy="14" r="5.5"/><circle cx="${50+rx-2}" cy="24" r="5"/></g>`;
        } else if (c.hairTexture === 'rastas') {
            textureSvg = `<g stroke="#2b1e14" stroke-width="1.4" opacity=".55"><line x1="34" y1="15" x2="31" y2="33"/><line x1="43" y1="12" x2="42" y2="29"/><line x1="50" y1="11" x2="50" y2="28"/><line x1="57" y1="12" x2="58" y2="29"/><line x1="66" y1="15" x2="69" y2="33"/></g>`;
        }

        // 3. Ropa / torso
        const clothCol = c.clothingColor || '#8e44ad';
        let bodySvg = `<path d="M37 79Q50 88 63 79L69 98H31Z" fill="${clothCol}" stroke="#263449" stroke-width="2.4"/><circle cx="50" cy="91" r="3" fill="#ffd2a6"/>`;
        if (c.clothing === 'sudadera') {
            bodySvg = `<path d="M35 79Q50 89 65 79L71 98H29Z" fill="${clothCol}" stroke="#263449" stroke-width="2.4"/><path d="M41 81Q50 92 59 81" fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width="2"/><line x1="46" y1="86" x2="46" y2="95" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/><line x1="54" y1="86" x2="54" y2="95" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>`;
        } else if (c.clothing === 'camisa_corbata') {
            bodySvg = `<path d="M36 79Q50 88 64 79L70 98H30Z" fill="#1e293b" stroke="#0f172a" stroke-width="2.4"/><polygon points="43,80 57,80 50,96" fill="#f8fafc"/><polygon points="48,81 52,81 53,95 50,98 47,95" fill="${clothCol}"/>`;
        } else if (c.clothing === 'chaleco') {
            bodySvg = `<path d="M36 79Q50 88 64 79L70 98H30Z" fill="#f8fafc" stroke="#263449" stroke-width="2.4"/><path d="M36 79L46 84V98H30Z" fill="${clothCol}"/><path d="M64 79L54 84V98H70Z" fill="${clothCol}"/><circle cx="50" cy="89" r="1.4" fill="#263449"/><circle cx="50" cy="94" r="1.4" fill="#263449"/>`;
        } else if (c.clothing === 'deportiva') {
            bodySvg = `<path d="M36 79Q50 88 64 79L70 98H30Z" fill="${clothCol}" stroke="#263449" stroke-width="2.4"/><path d="M40 80Q50 90 60 80" fill="none" stroke="#ffffff" stroke-width="2.4"/><text x="50" y="95" text-anchor="middle" font-size="8.5" font-weight="900" fill="#ffffff">10</text>`;
        } else if (c.clothing === 'smoking') {
            bodySvg = `<path d="M36 79Q50 88 64 79L70 98H30Z" fill="#0f172a" stroke="#020617" stroke-width="2.4"/><polygon points="42,80 58,80 50,97" fill="#ffffff"/><polygon points="45,83 50,86 45,89" fill="${clothCol}"/><polygon points="55,83 50,86 55,89" fill="${clothCol}"/><circle cx="50" cy="86" r="1.6" fill="${clothCol}"/>`;
        }

        // 4. Rostro y peinados diferenciados
        const face = `<ellipse cx="50" cy="49" rx="${rx}" ry="${ry}" fill="#ffd2a6" stroke="#253044" stroke-width="3"/>`;
        let fringe = `<path d="M${50-rx} 39 Q${50-rx+2} 9 50 13 Q${50+rx-2} 9 ${50+rx} 39 Q50 24 ${50-rx} 39Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        if (c.hairStyle === 'alante') {
            fringe = `<path d="M${50-rx} 41 Q${50-rx} 9 50 12 Q${50+rx} 9 ${50+rx} 41 L${50+rx-5} 34 L56 42 L50 33 L44 42 L${50-rx+5} 34 Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'atras') {
            fringe = `<path d="M${50-rx} 34 Q50 5 ${50+rx} 34 L${50+rx-4} 24 Q50 14 ${50-rx+4} 24Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'izquierda') {
            fringe = `<path d="M${50-rx} 42 Q${50-rx-2} 9 50 12 Q${50+rx} 10 ${50+rx} 34 Q56 24 ${50-rx} 42Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'derecha') {
            fringe = `<path d="M${50-rx} 34 Q${50-rx} 10 50 12 Q${50+rx+2} 9 ${50+rx} 42 Q44 24 ${50-rx} 34Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'librito') {
            fringe = `<path d="M${50-rx} 38 Q${50-rx} 10 50 14 Q${50+rx} 10 ${50+rx} 38 Q56 23 50 19 Q44 23 ${50-rx} 38Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'tupe') {
            fringe = `<path d="M${50-rx+1} 35 Q${50-rx+3} 14 42 13 Q45 3 57 6 Q65 10 61 19 Q${50+rx-1} 21 ${50+rx-1} 35 Q50 22 ${50-rx+1} 35Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'raya_lado') {
            fringe = `<path d="M${50-rx} 37 Q${50-rx} 11 40 13 L41 21 L44 13 Q${50+rx} 10 ${50+rx} 38 Q54 24 ${50-rx} 37Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'monete') {
            fringe = `<circle cx="50" cy="8" r="8.5" fill="${hair}" stroke="#2b1e14" stroke-width="2.3"/><path d="M43 14 H57" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round"/><path d="M${50-rx} 36 Q${50-rx+2} 11 50 14 Q${50+rx-2} 11 ${50+rx} 36 Q50 22 ${50-rx} 36Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'cresta') {
            fringe = `<polygon points="38,24 42,6 47,16 50,4 53,16 58,6 62,24" fill="${hair}" stroke="#2b1e14" stroke-width="2.2"/><path d="M${50-rx} 36 Q50 20 ${50+rx} 36 Q50 25 ${50-rx} 36Z" fill="${hair}" stroke="#2b1e14" stroke-width="2"/>`;
        }

        // 5. Ojos y expresiones
        let eyes = `<circle cx="40" cy="48" r="${eyeR}" fill="#263449"/><circle cx="60" cy="48" r="${eyeR}" fill="#263449"/>`;
        let mouth = '<path d="M39 66 Q50 79 61 66" fill="none" stroke="#8d4435" stroke-width="3.5" stroke-linecap="round"/>';

        if (c.expression === 'seria') {
            eyes = `<path d="M34 43l12 2M54 45l12-2" stroke="#263449" stroke-width="3" stroke-linecap="round"/><circle cx="40" cy="51" r="${eyeR}" fill="#263449"/><circle cx="60" cy="51" r="${eyeR}" fill="#263449"/>`;
            mouth = '<path d="M42 70H58" stroke="#8d4435" stroke-width="3.5" stroke-linecap="round"/>';
        } else if (c.expression === 'morritos') {
            mouth = '<ellipse cx="50" cy="69" rx="6" ry="4.5" fill="#b85b58" stroke="#8d4435" stroke-width="1.5"/>';
        } else if (c.expression === 'guino') {
            eyes = `<circle cx="40" cy="48" r="${eyeR}" fill="#263449"/><path d="M54 48 Q60 43 66 48" fill="none" stroke="#263449" stroke-width="3.2" stroke-linecap="round"/>`;
            mouth = '<path d="M39 66 Q50 78 61 65" fill="none" stroke="#8d4435" stroke-width="3.5" stroke-linecap="round"/>';
        } else if (c.expression === 'sorprendida') {
            eyes = `<circle cx="40" cy="47" r="${eyeR + 0.8}" fill="#ffffff" stroke="#263449" stroke-width="2"/><circle cx="40" cy="47" r="${Math.max(1.8, eyeR - 1.2)}" fill="#263449"/><circle cx="60" cy="47" r="${eyeR + 0.8}" fill="#ffffff" stroke="#263449" stroke-width="2"/><circle cx="60" cy="47" r="${Math.max(1.8, eyeR - 1.2)}" fill="#263449"/>`;
            mouth = '<ellipse cx="50" cy="70" rx="5.2" ry="6.2" fill="#7f1d1d" stroke="#8d4435" stroke-width="2"/>';
        } else if (c.expression === 'gamberra') {
            eyes = `<circle cx="40" cy="48" r="${eyeR}" fill="#263449"/><path d="M54 47 L65 49" stroke="#263449" stroke-width="3.2" stroke-linecap="round"/>`;
            mouth = '<path d="M39 66 Q50 75 61 66" fill="none" stroke="#8d4435" stroke-width="3.2" stroke-linecap="round"/><path d="M46 70 V77 A4 4 0 0 0 54 77 V70 Z" fill="#f43f5e" stroke="#8d4435" stroke-width="1.4"/>';
        } else if (c.expression === 'enfadada') {
            eyes = `<path d="M33 41 L46 46 M67 41 L54 46" stroke="#263449" stroke-width="3.2" stroke-linecap="round"/><circle cx="40" cy="50" r="${eyeR}" fill="#263449"/><circle cx="60" cy="50" r="${eyeR}" fill="#263449"/>`;
            mouth = '<path d="M41 73 Q50 65 59 73" fill="none" stroke="#8d4435" stroke-width="3.4" stroke-linecap="round"/>';
        } else if (c.expression === 'estrellas') {
            eyes = '<text x="40" y="52" text-anchor="middle" font-size="12" fill="#f59e0b" stroke="#263449" stroke-width=".6">★</text><text x="60" y="52" text-anchor="middle" font-size="12" fill="#f59e0b" stroke="#263449" stroke-width=".6">★</text>';
            mouth = '<path d="M38 65 Q50 81 62 65 Z" fill="#ffffff" stroke="#8d4435" stroke-width="2.2"/>';
        }

        // 6. Barbas claramente diferenciadas
        let beard = '';
        if (c.beard === 'bigote') {
            beard = `<path d="M35 63 Q43 57 50 61 Q57 57 65 63 Q58 67 50 63 Q42 67 35 63 Z" fill="${hair}" stroke="#2b1e14" stroke-width="1.5"/>`;
        } else if (c.beard === 'perilla') {
            beard = `<path d="M38 62 Q44 58 50 61 Q56 58 62 62 Q58 65 50 63 Q42 65 38 62 Z" fill="${hair}" stroke="#2b1e14" stroke-width="1.4"/><path d="M41 73 Q50 76 59 73 L55 86 Q50 90 45 86 Z" fill="${hair}" stroke="#2b1e14" stroke-width="1.6"/>`;
        } else if (c.beard === 'tres_dias') {
            beard = `<path d="M${50-rx+3} 57 Q${50-rx+4} 84 50 85 Q${50+rx-4} 84 ${50+rx-3} 57 Q${50+rx-7} 66 58 64 Q50 61 42 64 Q${50-rx+7} 66 ${50-rx+3} 57 Z" fill="${hair}" opacity=".34"/><g fill="${hair}" opacity=".6"><circle cx="33" cy="70" r=".9"/><circle cx="38" cy="76" r=".9"/><circle cx="45" cy="80" r=".9"/><circle cx="50" cy="81" r=".9"/><circle cx="55" cy="80" r=".9"/><circle cx="62" cy="76" r=".9"/><circle cx="67" cy="70" r=".9"/></g>`;
        } else if (c.beard === 'barba') {
            beard = `<path d="M${50-rx+1} 51 L${50-rx+5} 51 Q${50-rx+7} 63 41 61 Q50 58 59 61 Q${50+rx-7} 63 ${50+rx-5} 51 L${50+rx-1} 51 Q${50+rx} 87 50 89 Q${50-rx} 87 ${50-rx+1} 51 Z M41 66 Q50 75 59 66 Q56 76 50 76 Q44 76 41 66 Z" fill="${hair}" fill-rule="evenodd" stroke="#2b1e14" stroke-width="1.8"/>`;
        } else if (c.beard === 'frondosa') {
            beard = `<path d="M${50-rx-2} 50 L${50-rx+4} 50 Q${50-rx+6} 62 39 60 Q50 56 61 60 Q${50+rx-6} 62 ${50+rx-4} 50 L${50+rx+2} 50 Q${50+rx+6} 82 65 97 Q50 105 35 97 Q${50-rx-6} 82 ${50-rx-2} 50 Z M41 65 Q50 73 59 65 Q56 74 50 74 Q44 74 41 65 Z" fill="${hair}" fill-rule="evenodd" stroke="#2b1e14" stroke-width="2.1"/><path d="M36 82 Q43 92 50 86 Q57 92 64 82" fill="none" stroke="#2b1e14" stroke-opacity=".42" stroke-width="1.8" stroke-linecap="round"/>`;
        }

        // 7. Gafas
        let glasses = '';
        if (c.glasses) {
            const round = ['redondas','sol'].includes(c.glassesStyle), big = c.glassesStyle === 'grandes', small = c.glassesStyle === 'pequenas';
            const col = c.glassesColor;
            const lens = c.glassesTint === 'transparente' ? '#ffffff' : ({gris:'#64748b',azul:'#60a5fa',rosa:'#f9a8d4',amarillo:'#fde68a'}[c.glassesTint]);
            if (c.glassesStyle === 'aviador') {
                glasses = `<g stroke="${col}" stroke-width="3" fill="${lens}" fill-opacity=".26"><path d="M29 43 H48 L46 56 Q38 61 30 55 Z"/><path d="M52 43 H71 L70 55 Q62 61 54 56 Z"/><path d="M48 45 H52 M48 48 H52" fill="none"/></g>`;
            } else {
                const w = big ? 22 : small ? 15 : 19, h = round ? w : 15;
                glasses = `<g stroke="${col}" stroke-width="3.2" fill="${lens}" fill-opacity="${c.glassesStyle==='sol'?.74:.16}"><rect x="${40-w/2}" y="42" width="${w}" height="${h}" rx="${round?h/2:5}"/><rect x="${60-w/2}" y="42" width="${w}" height="${h}" rx="${round?h/2:5}"/><path d="M${40+w/2} 48H${60-w/2}" fill="none"/></g>`;
            }
        }

        // 8. Tatuajes, maquillaje y piercings
        let tattoo = '';
        if (c.tattoo !== 'ninguno') {
            const pos = c.tattooPosition === 'mejilla_derecha' ? [69,65] : c.tattooPosition === 'frente' ? [50,29] : c.tattooPosition === 'cuello' ? [50,86] : [31,65];
            const symbol = ({corazon:'♥',mus:'M',grandes:'♠',chicas:'♣',oros:'♦',copas:'♥',espadas:'♠',bastos:'♣',corona:'♛',trofeo:'♜',rayo:'⚡',estrella:'★'}[c.tattoo]);
            tattoo = `<text x="${pos[0]}" y="${pos[1]}" text-anchor="middle" font-size="${c.tattoo==='mus'?8:11.5}" font-weight="900" fill="${c.tattooColor}">${symbol}</text>`;
        }

        let makeup = '';
        if (c.makeup === 'colorete') makeup = `<ellipse cx="29" cy="62" rx="7" ry="4" fill="${c.makeupColor}" opacity=".45"/><ellipse cx="71" cy="62" rx="7" ry="4" fill="${c.makeupColor}" opacity=".45"/>`;
        if (c.makeup === 'labios') makeup = `<path d="M40 68Q46 63 50 67Q54 63 60 68Q50 78 40 68Z" fill="${c.makeupColor}"/>`;
        if (c.makeup === 'sombra' || c.makeup === 'delineado') makeup = `<path d="M32 43Q40 37 47 43M53 43Q60 37 68 43" stroke="${c.makeupColor}" stroke-width="${c.makeup==='delineado'?3:5}" opacity=".8" fill="none"/>`;
        if (c.makeup === 'pecas') makeup = '<g fill="#a66a3f"><circle cx="30" cy="59" r="1.5"/><circle cx="35" cy="63" r="1.5"/><circle cx="65" cy="63" r="1.5"/><circle cx="70" cy="59" r="1.5"/></g>';

        let piercing = '';
        if (c.piercing === 'nariz_aro' || c.piercing === 'septum') piercing = `<path d="M47 59Q50 67 53 59" fill="none" stroke="${c.piercingColor}" stroke-width="2.5"/>`;
        if (c.piercing === 'nariz_lateral') piercing = `<circle cx="55" cy="58" r="2.2" fill="${c.piercingColor}"/>`;
        if (c.piercing === 'labio') piercing = `<circle cx="57" cy="74" r="2.2" fill="${c.piercingColor}"/>`;
        if (c.piercing === 'ceja') piercing = `<path d="M57 37l8-2" stroke="${c.piercingColor}" stroke-width="3" stroke-linecap="round"/>`;
        if (c.piercing === 'oreja_aro' || c.piercing === 'oreja_pendiente') piercing = `<circle cx="${c.piercing==='oreja_aro'?18:22}" cy="60" r="${c.piercing==='oreja_aro'?5:2.5}" fill="none" stroke="${c.piercingColor}" stroke-width="2.5"/>`;
        if (c.piercing === 'ambas_orejas') piercing = `<circle cx="18" cy="60" r="4.6" fill="none" stroke="${c.piercingColor}" stroke-width="2.4"/><circle cx="82" cy="60" r="4.6" fill="none" stroke="${c.piercingColor}" stroke-width="2.4"/>`;

        // 9. Sombreros y accesorios de cabeza
        let hat = '';
        if (c.headwear === 'gorra') hat = `<path d="M20 31Q25 5 50 9Q75 5 80 31Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="3"/><path d="M48 30Q72 26 86 36Q68 42 48 34Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2"/>`;
        if (c.headwear === 'gorro') hat = `<path d="M22 34Q25 5 50 8Q75 5 78 34Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="3"/><path d="M22 31H78V39H22Z" fill="#ffffff" stroke="#263449" stroke-width="2"/>`;
        if (c.headwear === 'sombrero') hat = `<ellipse cx="50" cy="31" rx="38" ry="6.5" fill="${c.headwearColor}" stroke="#263449" stroke-width="2.5"/><path d="M31 30 L35 12 Q50 16 65 12 L69 30 Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2.5"/><rect x="33" y="25" width="34" height="4" fill="#1e293b"/>`;
        if (c.headwear === 'boina') hat = `<path d="M22 31 Q26 11 55 12 Q81 14 78 26 Q60 32 22 31 Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2.5"/>`;
        if (c.headwear === 'casco_moto') hat = `<path d="M18 45Q14 5 50 5Q87 5 82 48L70 45L67 29Q50 17 31 30L29 46Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="3"/><path d="M30 33Q50 20 70 33" stroke="#dbeafe" stroke-width="5" fill="none"/>`;
        if (c.headwear === 'auriculares') hat = `<path d="M22 50V38Q22 10 50 10Q78 10 78 38V50" stroke="#263449" stroke-width="7" fill="none"/><rect x="15" y="43" width="12" height="22" rx="5" fill="${c.headwearColor}"/><rect x="73" y="43" width="12" height="22" rx="5" fill="${c.headwearColor}"/>`;
        if (c.headwear === 'cinta') hat = `<path d="M20 34Q50 12 80 34" stroke="${c.headwearColor}" stroke-width="7" fill="none"/>`;
        if (c.headwear === 'bandana') hat = `<path d="M20 31 Q50 22 80 31 L78 37 Q50 28 22 37 Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2"/><polygon points="78,34 89,29 86,37" fill="${c.headwearColor}" stroke="#263449" stroke-width="1.6"/>`;
        if (c.headwear === 'corona') hat = `<path d="M28 25L33 10L43 21L50 7L57 21L67 10L72 25Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2.5"/>`;
        if (c.headwear === 'aureola') hat = `<ellipse cx="50" cy="9" rx="18" ry="4.5" fill="none" stroke="${c.headwearColor}" stroke-width="3.2"/>`;
        if (c.headwear === 'cuernos') hat = `<path d="M31 26 Q21 11 35 15" fill="${c.headwearColor}" stroke="#263449" stroke-width="2"/><path d="M69 26 Q79 11 65 15" fill="${c.headwearColor}" stroke="#263449" stroke-width="2"/>`;

        // 10. Marcos elegibles del monigote
        const fc = c.frameColor || '#a855f7';
        let defsExtra = '';
        let frameSvg = '';
        if (c.frameStyle === 'simple') {
            frameSvg = `<rect x="2.5" y="2.5" width="95" height="95" rx="23" fill="none" stroke="${fc}" stroke-width="4.5"/><rect x="5.5" y="5.5" width="89" height="89" rx="20" fill="none" stroke="#ffffff" stroke-opacity=".45" stroke-width="1.2"/>`;
        } else if (c.frameStyle === 'neon') {
            defsExtra = `<filter id="${glowId}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="0" stdDeviation="2.6" flood-color="${fc}" flood-opacity="0.95"/></filter>`;
            frameSvg = `<rect x="3" y="3" width="94" height="94" rx="23" fill="none" stroke="${fc}" stroke-width="4" filter="url(#${glowId})"/><rect x="5" y="5" width="90" height="90" rx="21" fill="none" stroke="#ffffff" stroke-width="1.4"/>`;
        } else if (c.frameStyle === 'doble') {
            frameSvg = `<rect x="2" y="2" width="96" height="96" rx="24" fill="none" stroke="${fc}" stroke-width="3.5"/><rect x="7" y="7" width="86" height="86" rx="19" fill="none" stroke="${fc}" stroke-opacity=".75" stroke-width="2.2" stroke-dasharray="6 3"/>`;
        } else if (c.frameStyle === 'dorado') {
            frameSvg = `<rect x="2.5" y="2.5" width="95" height="95" rx="23" fill="none" stroke="${fc}" stroke-width="5"/><rect x="6" y="6" width="88" height="88" rx="19.5" fill="none" stroke="#fef08a" stroke-width="1.5"/><circle cx="11" cy="11" r="2.6" fill="#fef08a" stroke="${fc}" stroke-width="1.2"/><circle cx="89" cy="11" r="2.6" fill="#fef08a" stroke="${fc}" stroke-width="1.2"/><circle cx="11" cy="89" r="2.6" fill="#fef08a" stroke="${fc}" stroke-width="1.2"/><circle cx="89" cy="89" r="2.6" fill="#fef08a" stroke="${fc}" stroke-width="1.2"/>`;
        } else if (c.frameStyle === 'pixel') {
            frameSvg = `<polygon points="14,2 86,2 98,14 98,86 86,98 14,98 2,86 2,14" fill="none" stroke="${fc}" stroke-width="4.5"/><polygon points="17,6 83,6 94,17 94,83 83,94 17,94 6,83 6,17" fill="none" stroke="#ffffff" stroke-opacity=".5" stroke-width="1.3"/>`;
        } else if (c.frameStyle === 'corona') {
            frameSvg = `<rect x="3" y="5" width="94" height="92" rx="23" fill="none" stroke="${fc}" stroke-width="4.5"/><polygon points="37,9 41,2 46,7 50,1 54,7 59,2 63,9" fill="#facc15" stroke="#263449" stroke-width="1.5"/><circle cx="50" cy="95" r="3.2" fill="#facc15" stroke="#263449" stroke-width="1.3"/>`;
        }

        const auraSvg = renderAura(c.auraStyle);
        const accessorySvg = renderFloatingAccessory(c.floatingAccessory);
        const entranceClass = c.entranceEffect && c.entranceEffect !== 'ninguno'
            ? 'ua-entrance-' + c.entranceEffect
            : '';

        const profileEffectMeta = PROFILE_EFFECT_ITEMS.find(item => item.value === c.profileEffect);
        const profileEffectSvg = profileEffectMeta ? renderProfileEffect(profileEffectMeta) : '';
        const innerCharacter = `${bg}${pattern}${auraSvg}${profileEffectSvg}${hairBack}${hairLengthExtra}${bodySvg}${face}${fringe}${textureSvg}<path d="M18 49Q8 43 14 57Q18 64 22 59M82 49Q92 43 86 57Q82 64 78 59" fill="#ffd2a6" stroke="#263449" stroke-width="2.5"/>${makeup}${eyes}${mouth}${beard}${tattoo}${glasses}${piercing}${hat}${accessorySvg}`;

        const cleanSize = Number(size) || 36;
        const userKey = nameKey(name);
        const clickable = Boolean(userKey && userKey !== 'preview');
        const dataAttrs = clickable ? ` data-avatar-user="${escapeXml(userKey)}" data-avatar-size="${cleanSize}"` : '';
        const cursorCss = clickable ? ' cursor:pointer;' : '';
        return `<svg${dataAttrs} class="${entranceClass}" width="${cleanSize}" height="${cleanSize}" viewBox="0 0 100 100" role="img" aria-label="Monigote de ${escapeXml(name)}" style="display:inline-block; vertical-align:middle; flex-shrink:0;${cursorCss}" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="${clipId}"><rect x="3" y="3" width="94" height="94" rx="22"/></clipPath>${defsExtra}</defs><g clip-path="url(#${clipId})">${innerCharacter}</g>${frameSvg}</svg>`;
    }

    function loadAll() { try { return JSON.parse(localStorage.getItem('arcade_user_avatars_v2') || '{}'); } catch (_) { return {}; } }
    function saveAll(map) { try { localStorage.setItem('arcade_user_avatars_v2', JSON.stringify(map)); } catch (_) {} }
    function getConfig(name) { const key = nameKey(name), all = loadAll(); return clean(all[key]); }
    function refreshDomAvatars(user) {
        if (typeof document === 'undefined' || !document.querySelectorAll) return;
        const filterKey = user && user !== '*' ? nameKey(user) : '';
        document.querySelectorAll('[data-avatar-name-user]').forEach(el => {
            const username = el.getAttribute('data-avatar-name-user') || '';
            const displayName = el.getAttribute('data-avatar-name-display') || username;
            if (!username || (filterKey && username !== filterKey)) return;
            const holder = document.createElement('span');
            holder.innerHTML = renderName(displayName);
            const next = holder.firstElementChild;
            if (next && el.parentNode) el.parentNode.replaceChild(next, el);
        });
        document.querySelectorAll('svg[data-avatar-user]').forEach(el => {
            const u = el.getAttribute('data-avatar-user') || '';
            if (!u || (filterKey && u !== filterKey)) return;
            const sz = Number(el.getAttribute('data-avatar-size')) || Number(el.getAttribute('width')) || 36;
            const tmp = document.createElement('div');
            tmp.innerHTML = renderSvg(u, sz);
            const nextSvg = tmp.firstElementChild;
            if (nextSvg && el.parentNode) {
                el.parentNode.replaceChild(nextSvg, el);
            }
        });
    }
    function notify(user, cfg) {
        refreshDomAvatars(user);
        listeners.forEach(fn => { try { fn(user, cfg); } catch (_) {} });
    }

    function canEditAvatar(target) {
        const app = window.app; if (!app || !app.isAuthenticatedUser) return false;
        const me = nameKey(app.myPlayerName), who = nameKey(target || me);
        const rank = typeof app.getUserRank === 'function' ? app.getUserRank() : { code: 'REGISTERED' };
        return !!me && (me === who || rank.code === 'ADMIN');
    }

    function renderOptionThumb(draft, key, value) {
        if (key === 'titlePrefix') {
            const lbl = TITLE_PREFIX_LABELS[value] || 'Sin título';
            return `<span class="av-cosmetic-thumb" style="font-size:12px; padding:0 4px; text-align:center; line-height:1.15;">${escapeXml(lbl)}</span>`;
        }
        if (key === 'widgetTrail') {
            const meta = TRAIL_PREVIEW_META[value] || TRAIL_PREVIEW_META.ninguna;
            return `<span class="av-swatch-circle" style="background:${meta.bg}; display:grid; place-items:center; font-size:15px;">${meta.icon}</span>`;
        }
        if (key === 'nameStyle') {
            const meta = NAME_STYLE_META[value] || NAME_STYLE_META.clasico;
            return `<span class="av-cosmetic-thumb" style="${meta.css}">Tu nombre</span>`;
        }
        if (key === 'badge') {
            return `<span class="av-cosmetic-thumb">${BADGE_SYMBOLS[value] || '☆'}</span>`;
        }
        if (key === 'collection') {
            return `<span class="av-cosmetic-thumb">${COLLECTION_SYMBOLS[value] || '◇'}</span>`;
        }
        if (key === 'floatingAccessory') {
            return `<span class="av-cosmetic-thumb">${ACCESSORY_SYMBOLS[value] || '◇'}</span>`;
        }
        if (key === 'auraStyle') {
            return `<span class="av-cosmetic-thumb">${value === 'ninguna' ? '○' : '✧'}</span>`;
        }
        if (key === 'entranceEffect') {
            return `<span class="av-cosmetic-thumb">${value === 'ninguno' ? '○' : '⚡'}</span>`;
        }
        if (key === 'cardStyle') {
            return `<span class="av-cosmetic-thumb ua-card-${value}">▣</span>`;
        }
        if (key === 'hairColor') {
            const hex = COLORS[value] || '#70452b';
            return `<span class="av-swatch-circle" style="background:${hex};"></span>`;
        }
        const previewCfg = { ...draft, [key]: value };
        if (key === 'glassesStyle' || key === 'glassesTint') {
            previewCfg.glasses = true;
        }
        if (key === 'tattooPosition' && previewCfg.tattoo === 'ninguno') {
            previewCfg.tattoo = 'estrella';
        }
        if (key === 'frameStyle' && value !== 'ninguno' && !previewCfg.frameColor) {
            previewCfg.frameColor = '#8e44ad';
        }
        let svg = renderSvg('preview', 48, previewCfg);
        const zoomBoxes = {
            clothing: '20 72 60 28',
            headwear: '12 0 76 54',
            beard: '20 48 60 50',
            glassesStyle: '22 36 56 30',
            glassesTint: '22 36 56 30',
            eyeSize: '25 38 50 24',
            piercing: '14 34 72 48',
            makeup: '22 35 56 44'
        };
        if (zoomBoxes[key]) {
            svg = svg.replace('viewBox="0 0 100 100"', `viewBox="${zoomBoxes[key]}"`);
        }
        return svg;
    }

    function openEditor(playerName) {
        const target = nameKey(playerName || window.app?.myPlayerName);
        if (!target) return;
        if (!canEditAvatar(target)) {
            if (typeof window.app?.auth?.openRegister === "function") window.app.auth.openRegister();
            return;
        }
        let modal = document.getElementById("userAvatarEditorModal");
        if (!modal) {
            modal = document.createElement("div");
            modal.id = "userAvatarEditorModal";
            modal.className = "modal-overlay";
            document.body.appendChild(modal);
        }
        let draft = getConfig(target);
        const originalDraft = { ...draft };
        let section = "monigote";
        let tab = "cara";
        let savedScrollTop = 0;
        let busyUnlock = false;

        if (!userEconomyCache[target]) {
            userEconomyCache[target] = { loaded: false, points: null, unlocked: new Set() };
        }
        const eco = userEconomyCache[target];

        const isAdminEditor = (typeof window.app?.getUserRank === "function" && window.app.getUserRank().code === "ADMIN");

        // Marcar como desbloqueados los artículos ya guardados en su configuración actual
        Object.keys(ITEM_PRICES).forEach(f => {
            if (getItemCost(f, draft[f]) > 0) eco.unlocked.add(makeItemKey(f, draft[f]));
        });

        const isUnlocked = (field, value) => {
            if (isAdminEditor) return true;
            if (getItemCost(field, value) <= 0) return true;
            return eco.unlocked.has(makeItemKey(field, value));
        };

        const getPendingUnlocks = () => {
            const list = [];
            Object.keys(ITEM_PRICES).forEach(field => {
                const val = draft[field];
                const cost = getItemCost(field, val);
                if (cost > 0 && !isUnlocked(field, val)) {
                    const pair = (OPTIONS[field] || []).find(([v]) => v === val);
                    list.push({
                        field,
                        value: val,
                        cost,
                        label: pair ? pair[1] : String(val)
                    });
                }
            });
            return list;
        };

        const tabIcons = {
            cara: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="9"/><path d="M9 10h.01M15 10h.01M8.5 15a4.5 4.5 0 0 0 7 0" stroke-linecap="round"/></svg>',
            pelo: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M6 14v-3a6 6 0 1 1 12 0v3" stroke-linecap="round"/><path d="M5 12c0-5 3.5-8 7-8s7 3 7 8" stroke-linecap="round"/></svg>',
            ropa: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M8 4l4 2 4-2 5 4-2 4-3-1v9H8v-9l-3 1-2-4 5-4z" stroke-linejoin="round"/></svg>',
            accesorios: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M4 15h16M6 15a6 6 0 0 1 12 0" stroke-linecap="round"/></svg>',
            marco: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="4" y="4" width="16" height="16" rx="3"/><rect x="8" y="8" width="8" height="8" rx="1.5"/></svg>',
            fondo: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 3v18"/></svg>',
            efectos: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z"/></svg>'
        };

        const storeSections = [
            {
                id: "monigote",
                label: "🧑 Diseño de Monigote",
                categories: [
                    { id: "cara", label: "Cara", fields: ["expression", "faceShape", "eyeSize", "glasses", "glassesStyle", "glassesTint"] },
                    { id: "pelo", label: "Pelo", fields: ["hairColor", "hairLength", "hairStyle", "hairTexture", "beard"] },
                    { id: "ropa", label: "Ropa", fields: ["clothing"] },
                    { id: "accesorios", label: "Accesorios", fields: ["headwear", "floatingAccessory", "piercing", "tattoo", "tattooPosition", "makeup"] },
                    { id: "marco", label: "Marco", fields: ["frameStyle"] },
                    { id: "fondo", label: "Fondo", fields: ["backgroundPattern"] },
                    { id: "efectos", label: "Efectos", fields: ["profileEffect", "auraStyle"] }
                ]
            },
            {
                id: "carta",
                label: "🪪 Diseño de Carta",
                categories: [
                    { id: "pronombre", label: "Pronombre", fields: ["titlePrefix"] },
                    { id: "nombre", label: "Nombre", fields: ["nameStyle"] },
                    { id: "tarjeta", label: "Carta", fields: ["cardStyle"] },
                    { id: "insignias", label: "Insignias", fields: ["badge"] },
                    { id: "colecciones", label: "Colecciones", fields: ["collection"] }
                ]
            },
            {
                id: "animacion",
                label: "✨ Efectos de Animación",
                categories: [
                    { id: "estela", label: "Estela Widget", fields: ["widgetTrail"] },
                    { id: "entrada", label: "Entrada Sala", fields: ["entranceEffect"] }
                ]
            }
        ];
        const getActiveSection = () => storeSections.find(s => s.id === section) || storeSections[0];

        const titles = {
            expression: "Expresión facial",
            faceShape: "Forma del rostro",
            eyeSize: "Tamaño de ojos",
            glasses: "Uso de gafas",
            glassesStyle: "Montura de gafas",
            glassesTint: "Tinte de cristales",
            hairColor: "Color del cabello",
            hairLength: "Longitud del cabello",
            hairTexture: "Textura del cabello",
            hairStyle: "Peinado",
            beard: "Barba y bigote",
            clothing: "Estilo de vestimenta",
            headwear: "Sombreros y cabeza",
            piercing: "Piercings y pendientes",
            tattoo: "Tatuajes",
            tattooPosition: "Ubicación del tatuaje",
            makeup: "Maquillaje",
            frameStyle: "Estilo de marco",
            backgroundPattern: "Patrón de fondo",
            profileEffect: "Efectos del recuadro",
            titlePrefix: "Pronombre / Título honorífico",
            widgetTrail: "Estela al deslizar el widget (0,5 s)",
            nameStyle: "Estilo del nombre",
            auraStyle: "Aura exterior",
            floatingAccessory: "Accesorio flotante",
            badge: "Insignia personal",
            cardStyle: "Tarjeta de perfil",
            collection: "Colección temática",
            entranceEffect: "Efecto de entrada"
        };

        const esc = escapeXml;
        const checkSvg = '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M3.5 8.5l3 3 6-6.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

        const renderPreviewHtml = () => {
            const ptsText = eco.points === null
                ? "Cargando saldo..."
                : `${eco.points.toLocaleString("es-ES")} xarcoins`;

            const pending = getPendingUnlocks();
            const pendingTotal = pending.reduce((sum, item) => sum + item.cost, 0);

            const pendingRows = pending.length
                ? pending.map(item => `
                    <div class="av-order-item">
                        <span class="av-order-name">${esc(item.label)}</span>
                        <span class="av-order-price">${item.cost} xarcoins</span>
                        <button type="button"
                            class="av-order-remove"
                            data-remove-pending="${esc(item.field)}"
                            aria-label="Quitar ${esc(item.label)}"
                            title="Quitar del pedido">×</button>
                    </div>
                `).join("")
                : `<div class="av-order-empty">No hay artículos pendientes de compra.</div>`;

            return `
                <div class="av-preview-main">
                    <div class="av-preview-stage">
                        ${renderSvg(target, 144, draft)}
                    </div>
                    <div class="av-preview-meta">
                        <span class="av-badge-pill">🏅 ${ptsText}</span>
                        <strong>${renderName(target, draft)}</strong>
                        <small>¡Así te verán los demás en clasificaciones y salas!</small>
                    </div>
                </div>

                <details class="av-order">
                    <summary>
                        <span>🛒 Pedido actual · ${pending.length} artículo(s)</span>
                        <strong>${pendingTotal} xarcoins　⌄</strong>
                    </summary>
                    <div class="av-order-content">
                        ${pendingRows}
                    </div>
                </details>
            `;
        };

        const unlockSingleItem = (field, value, label, cost, onDone) => {
            if (busyUnlock) return;
            const socket = window.socket;
            if (!socket?.connected) {
                alert("No hay conexión con el servidor.");
                return;
            }
            if (eco.points !== null && eco.points < cost) {
                alert(`Xarcoins insuficientes para "${label}". Necesitas ${cost} xarcoins y tienes ${eco.points} xarcoins.`);
                return;
            }
            if (!confirm(`¿Canjear "${label}" por ${cost} xarcoins?`)) return;

            busyUnlock = true;
            const sessionToken = localStorage.getItem("arcade_session_token") || localStorage.getItem("sessionToken") || window.app?.sessionToken || "";
            socket.emit("avatar:unlockItem", { username: target, field, value, sessionToken }, res => {
                busyUnlock = false;
                if (!res?.success) {
                    alert(res?.error || "No se pudo desbloquear el artículo.");
                    return;
                }
                eco.loaded = true;
                if (typeof res.totalPoints === "number") eco.points = res.totalPoints;
                if (Array.isArray(res.unlockedItems)) {
                    eco.unlocked = new Set(res.unlockedItems);
                } else {
                    eco.unlocked.add(makeItemKey(field, value));
                }
                if (typeof onDone === "function") onDone();
                render(true);
            });
        };

        const render = (preserveScroll = true) => {
            const previousOrderOpen = modal.querySelector(".av-order")?.open || false;
            const prevContent = modal.querySelector(".av-content");
            const prevTabs = modal.querySelector(".av-tabs");
            const savedTabsScrollLeft = prevTabs ? prevTabs.scrollLeft : 0;

            if (preserveScroll && prevContent) {
                savedScrollTop = prevContent.scrollTop;
            } else if (!preserveScroll) {
                savedScrollTop = 0;
            }

            const privileged = ["WHITELIST", "ADMIN"].includes(window.app?.getUserRank?.()?.code);
            const activeSection = getActiveSection();
            const categories = activeSection.categories;
            if (!categories.some(x => x.id === tab)) tab = categories[0].id;
            const category = categories.find(x => x.id === tab) || categories[0];

            const cards = category.fields.flatMap(key => {
                const values = (OPTIONS[key] || []).filter(([v]) => privileged || !isWhitelistExclusive(key, v));
                return values.length ? [`
                    <section class="av-group">
                        <h4>${esc(titles[key] || key)}</h4>
                        <div class="av-cards">${values.map(([value, label]) => {
                            const selected = draft[key] === value;
                            const val = String(value);
                            const cost = getItemCost(key, value);
                    const rarity = cosmeticRarity(key, value);
                    const rarityBadge = rarity
                        ? `<span class="av-rarity ${rarity}">${rarity}</span>`
                        : '';
                            const unlocked = isUnlocked(key, value);
                            const locked = cost > 0 && !unlocked;
                            const priceBadge = cost <= 0
                                ? `<span class="av-price-tag free">Gratis</span>`
                                : unlocked
                                    ? `<span class="av-price-tag owned">✓ Tuyo</span>`
                                    : `<span class="av-price-tag locked">🔒 ${cost} xarcoins</span>`;
                            return `<button type="button" class="av-choice ${selected ? "selected" : ""} ${locked ? "is-locked" : ""}" data-field="${key}" data-value="${esc(val)}">
                                ${priceBadge}${rarityBadge}
                                <span class="av-choice-thumb">${renderOptionThumb(draft, key, value)}</span>
                                <span class="av-choice-label">${esc(label)}</span>
                                ${selected ? `<i aria-hidden="true">${checkSvg}</i>` : ""}
                            </button>`;
                        }).join("")}</div>
                    </section>
                `] : [];
            }).join("");

            let colors = "";
            const colorFields = tab === "cara"
                ? [["glassesColor", "Color de montura"]]
                : tab === "ropa"
                    ? [["clothingColor", "Color de la prenda"]]
                    : tab === "accesorios"
                        ? [["headwearColor", "Color cabeza"], ["piercingColor", "Color piercing"], ["tattooColor", "Color tatuaje"], ["makeupColor", "Color maquillaje"]]
                        : tab === "marco"
                            ? [["frameColor", "Color del marco"]]
                            : tab === "fondo"
                                ? [["backgroundColor", "Color de fondo"]]
                                : [];

            if (colorFields.length) {
                const isTransparent = draft.backgroundColor === "transparent";
                colors = `
                    <section class="av-group">
                        <h4>Ajustes de color${tab === "fondo" ? " y texto" : ""}</h4>
                        <div class="av-color-cards">
                            ${colorFields.map(([key, label]) => `
                                <label class="av-color-card">
                                    <span>${label}</span>
                                    <input type="color" data-color="${key}" value="${draft[key] === "transparent" ? "#6d28d9" : draft[key]}">
                                </label>
                            `).join("")}
                            ${tab === "fondo" ? `<button type="button" class="av-color-card av-transparent ${isTransparent ? "selected" : ""}" id="avTransparent"><span>Fondo transparente</span>${isTransparent ? `<i>${checkSvg}</i>` : ""}</button>` : ""}
                        </div>
                        ${tab === "fondo" && privileged ? `
                            <div class="av-text-pattern">
                                <label for="avBgText">Texto de fondo</label>
                                <input id="avBgText" maxlength="16" placeholder="Ej: MUS, VIP..." value="${esc(draft.backgroundText)}">
                            </div>
                        ` : ""}
                    </section>
                `;
            }

            const pendingList = getPendingUnlocks();
            const pendingTotalCost = pendingList.reduce((sum, item) => sum + item.cost, 0);
            const saveBtnLabel = pendingList.length > 0 ? "Comprar" : "Guardar";

            modal.innerHTML = `<style>
                #userAvatarEditorModal.hidden { display: none !important; }
                #userAvatarEditorModal {
                    position: fixed; inset: 0; z-index: 100000;
                    background: rgba(8, 12, 22, 0.78);
                    backdrop-filter: blur(8px);
                    -webkit-backdrop-filter: blur(8px);
                    display: flex; align-items: center; justify-content: center;
                    padding: 12px;
                }
                #userAvatarEditorModal .av-shell {
                    width: min(680px, 100%);
                    max-height: 92dvh;
                    display: flex; flex-direction: column;
                    overflow: hidden;
                    background: var(--glass-bg, linear-gradient(145deg, rgba(255,255,255,0.96), rgba(241,245,249,0.94)));
                    backdrop-filter: var(--glass-blur, blur(20px) saturate(180%));
                    -webkit-backdrop-filter: var(--glass-blur, blur(20px) saturate(180%));
                    color: var(--text-main, #0f172a);
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.16));
                    border-radius: var(--card-radius, 18px);
                    box-shadow: var(--card-shadow-3d, 0 22px 54px rgba(0, 0, 0, 0.45));
                    font-family: inherit;
                }
                #userAvatarEditorModal .av-head {
                    flex-shrink: 0;
                    display: flex;
                    justify-content: flex-end;
                    padding: 7px 12px 0;
                    background: transparent;
                    border: 0;
                }
                #userAvatarEditorModal .av-head button {
                    width: 32px; height: 32px; margin: 0; padding: 0;
                    border-radius: 9px;
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.16));
                    background: transparent;
                    color: var(--text-main, #0f172a);
                    font-weight: 700; font-size: 0.9rem; cursor: pointer;
                    display: grid; place-items: center;
                }
                #userAvatarEditorModal .av-preview {
                    flex-shrink: 0;
                    display: block;
                    margin: 4px 16px 10px;
                    padding: 12px 14px;
                    background: var(--glass-subsurface, rgba(255,255,255,0.75));
                    border: 1px solid var(--border-card, rgba(15,23,42,0.14));
                    border-radius: 14px;
                }
                #userAvatarEditorModal .av-preview-main {
                    display: flex;
                    align-items: center;
                    gap: 16px;
                    min-width: 0;
                }
                #userAvatarEditorModal .av-preview-stage {
                    flex-shrink: 0;
                    display: grid;
                    place-items: center;
                    padding: 2px;
                    border-radius: 24px;
                    background: radial-gradient(circle, rgba(142,68,173,0.16) 0%, transparent 72%);
                }
                #userAvatarEditorModal .av-preview-stage svg {
                    width: 144px;
                    height: 144px;
                }
                #userAvatarEditorModal .av-preview-meta {
                    flex: 1;
                    min-width: 0;
                    text-align: left;
                }
                #userAvatarEditorModal .av-badge-pill {
                    display: inline-block;
                    font-size: 0.76rem;
                    font-weight: 800;
                    padding: 5px 10px;
                    border-radius: 999px;
                    background: rgba(245,158,11,0.16);
                    color: #b45309;
                    border: 1px solid rgba(245,158,11,0.42);
                    margin-bottom: 8px;
                }
                #userAvatarEditorModal .av-preview-meta strong {
                    display: block;
                    font-size: 1.12rem;
                    font-weight: 850;
                    color: var(--text-main, #0f172a);
                    overflow-wrap: anywhere;
                }
                #userAvatarEditorModal .av-preview-meta small {
                    display: block;
                    font-size: 0.78rem;
                    line-height: 1.4;
                    color: var(--text-muted, #475569);
                    margin-top: 6px;
                }

                #userAvatarEditorModal .av-order {
                    margin-top: 10px;
                    border: 1px solid var(--border-card, rgba(15,23,42,0.16));
                    border-radius: 10px;
                    background: rgba(148,163,184,0.07);
                    overflow: hidden;
                }
                #userAvatarEditorModal .av-order summary {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    gap: 8px;
                    padding: 11px 12px;
                    cursor: pointer;
                    font-size: 0.79rem;
                    font-weight: 800;
                    list-style: none;
                }
                #userAvatarEditorModal .av-order summary::-webkit-details-marker {
                    display: none;
                }
                #userAvatarEditorModal .av-order summary strong {
                    color: #b45309;
                    white-space: nowrap;
                }
                #userAvatarEditorModal .av-order-content {
                    padding: 0 10px 9px;
                    border-top: 1px solid var(--border-card, rgba(15,23,42,0.12));
                }
                #userAvatarEditorModal .av-order-item {
                    display: flex;
                    align-items: center;
                    gap: 9px;
                    padding: 9px 2px;
                    border-bottom: 1px solid var(--border-card, rgba(15,23,42,0.09));
                    font-size: 0.78rem;
                }
                #userAvatarEditorModal .av-order-name {
                    flex: 1;
                    min-width: 0;
                    overflow-wrap: anywhere;
                    font-weight: 700;
                }
                #userAvatarEditorModal .av-order-price {
                    color: #b45309;
                    font-weight: 800;
                    white-space: nowrap;
                }
                #userAvatarEditorModal .av-order-remove {
                    width: 27px;
                    height: 27px;
                    margin: 0;
                    padding: 0;
                    border: 1px solid rgba(239,68,68,0.35);
                    border-radius: 7px;
                    background: rgba(239,68,68,0.08);
                    color: #dc2626;
                    cursor: pointer;
                    font-size: 1.1rem;
                    font-weight: 800;
                }
                #userAvatarEditorModal .av-order-empty {
                    padding: 12px 2px 4px;
                    color: var(--text-muted, #64748b);
                    font-size: 0.77rem;
                }

                #userAvatarEditorModal .av-tabs {
                    flex-shrink: 0;
                    display: flex; align-items: stretch; gap: 4px;
                    margin: 0 16px 10px;
                    padding: 4px;
                    background: rgba(15, 23, 42, 0.07);
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.12));
                    border-radius: 11px;
                    overflow-x: auto;
                }
                #userAvatarEditorModal .av-tab {
                    flex: 1 1 0; min-width: max-content;
                    display: inline-flex; flex-direction: row; align-items: center; justify-content: center; gap: 6px;
                    margin: 0; padding: 8px 10px;
                    border: none;
                    border-radius: 8px;
                    background: transparent;
                    color: var(--text-muted, #475569);
                    font-weight: 700; font-size: 0.78rem;
                    box-shadow: none;
                    cursor: pointer;
                    transition: background 0.15s ease, color 0.15s ease;
                }
                #userAvatarEditorModal .av-tab:hover {
                    color: var(--text-main, #0f172a);
                    background: rgba(142, 68, 173, 0.08);
                }
                #userAvatarEditorModal .av-tab.active {
                    background: #7e22ce;
                    color: #ffffff;
                    box-shadow: 0 2px 8px rgba(126, 34, 206, 0.32);
                }
                #userAvatarEditorModal .av-tab svg { flex-shrink: 0; opacity: 0.9; }
                #userAvatarEditorModal .av-content {
                    flex: 1 1 auto;
                    overflow-y: auto; overscroll-behavior: contain;
                    padding: 4px 16px 14px; min-height: 140px;
                }
                #userAvatarEditorModal .av-group { margin: 0 0 16px; }
                #userAvatarEditorModal .av-group h4 {
                    margin: 4px 0 9px;
                    padding-bottom: 5px;
                    border-bottom: 1px solid var(--border-card, rgba(15, 23, 42, 0.1));
                    font-size: 0.74rem; font-weight: 800;
                    text-transform: uppercase; letter-spacing: 0.07em;
                    color: var(--text-muted, #475569) !important; text-align: left;
                }
                #userAvatarEditorModal .av-cards {
                    display: grid; grid-template-columns: repeat(auto-fill, minmax(106px, 1fr)); gap: 9px;
                }
                #userAvatarEditorModal .av-choice {
                    position: relative; min-height: 98px; margin: 0;
                    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px;
                    padding: 22px 6px 8px;
                    border: 1.5px solid var(--border-card, rgba(15, 23, 42, 0.16));
                    border-radius: 12px;
                    background: var(--bg-card, rgba(255, 255, 255, 0.86));
                    color: var(--text-main, #0f172a);
                    font-weight: 700; font-size: 0.74rem; line-height: 1.2;
                    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.06);
                    cursor: pointer;
                    transition: transform 0.12s ease, border-color 0.12s ease, box-shadow 0.12s ease;
                }
                #userAvatarEditorModal .av-choice.is-locked {
                    border-style: dashed;
                    border-color: rgba(217, 119, 6, 0.55);
                }
                #userAvatarEditorModal .av-choice:hover {
                    border-color: rgba(126, 34, 206, 0.55);
                    transform: translateY(-1px);
                    box-shadow: 0 5px 12px rgba(15, 23, 42, 0.1);
                }
                #userAvatarEditorModal .av-choice.selected {
                    border: 2px solid #7e22ce;
                    background: linear-gradient(180deg, rgba(126, 34, 206, 0.14), rgba(126, 34, 206, 0.06));
                    box-shadow: 0 4px 12px -4px rgba(126, 34, 206, 0.35);
                }
                #userAvatarEditorModal .av-price-tag {
                    position: absolute; left: 6px; top: 5px;
                    font-size: 0.62rem; font-weight: 800;
                    padding: 2px 6px; border-radius: 999px;
                    line-height: 1.1;
                }
                #userAvatarEditorModal .av-price-tag.free {
                    background: rgba(148, 163, 184, 0.2);
                    color: #475569;
                }
                #userAvatarEditorModal .av-price-tag.owned {
                    background: rgba(34, 197, 94, 0.18);
                    color: #15803d;
                }
                #userAvatarEditorModal .av-price-tag.locked {
                    background: rgba(245, 158, 11, 0.22);
                    color: #b45309;
                }
                #userAvatarEditorModal .av-choice-thumb {
                    width: 48px; height: 48px;
                    display: grid; place-items: center;
                    border-radius: 10px;
                    background: rgba(148, 163, 184, 0.12);
                    overflow: hidden;
                }
                #userAvatarEditorModal .av-swatch-circle {
                    width: 32px; height: 32px; border-radius: 50%;
                    border: 2px solid rgba(15, 23, 42, 0.22);
                    box-shadow: inset 0 2px 4px rgba(255,255,255,0.35);
                    display: inline-block;
                }
                #userAvatarEditorModal .av-choice-label {
                    text-align: center;
                    max-width: 100%;
                }
                #userAvatarEditorModal .av-choice i {
                    position: absolute; right: 6px; top: 5px;
                    width: 17px; height: 17px; border-radius: 50%;
                    background: #7e22ce; color: #ffffff;
                    font-style: normal;
                    display: grid; place-items: center;
                }
                #userAvatarEditorModal .av-color-cards {
                    display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 9px;
                }
                #userAvatarEditorModal .av-color-card {
                    position: relative;
                    display: flex; align-items: center; justify-content: space-between; gap: 8px;
                    margin: 0; padding: 9px 12px;
                    border: 1.5px solid var(--border-card, rgba(15, 23, 42, 0.16));
                    border-radius: 12px;
                    background: var(--bg-card, rgba(255, 255, 255, 0.86));
                    color: var(--text-main, #0f172a) !important;
                    font-size: 0.78rem; font-weight: 700; cursor: pointer;
                }
                #userAvatarEditorModal .av-color-card.selected {
                    border: 2px solid #7e22ce;
                    background: rgba(126, 34, 206, 0.12);
                }
                #userAvatarEditorModal .av-color-card i {
                    width: 17px; height: 17px; border-radius: 50%;
                    background: #7e22ce; color: #ffffff; font-style: normal;
                    display: grid; place-items: center;
                }
                #userAvatarEditorModal .av-color-card input {
                    width: 36px; height: 26px; border: 1px solid var(--border-input, #94a3b8);
                    border-radius: 6px; background: transparent; padding: 0; cursor: pointer;
                }
                #userAvatarEditorModal .av-text-pattern {
                    display: flex; align-items: center; gap: 10px; margin-top: 10px;
                }
                #userAvatarEditorModal .av-text-pattern label {
                    font-size: 0.78rem; font-weight: 700; white-space: nowrap;
                    color: var(--text-main, #0f172a) !important;
                }
                #userAvatarEditorModal .av-text-pattern input {
                    min-width: 0; flex: 1; margin: 0; padding: 9px 12px;
                    border: 1px solid var(--border-input, rgba(15, 23, 42, 0.24));
                    border-radius: 10px;
                    background: var(--bg-card, rgba(255,255,255,0.9));
                    color: var(--text-main, #0f172a);
                    font-weight: 700; font-size: 0.84rem;
                }
                #userAvatarEditorModal .av-footer {
                    flex-shrink: 0;
                    display: flex;
                    align-items: center;
                    justify-content: flex-end;
                    gap: 10px;
                    padding: 11px 16px;
                    background: var(--glass-subsurface, rgba(255,255,255,0.78));
                    border-top: 1px solid var(--border-card, rgba(15,23,42,0.12));
                }
                #userAvatarEditorModal .av-save-cost {
                    font-size: 0.84rem;
                    font-weight: 850;
                    color: #b45309;
                    white-space: nowrap;
                }
                #userAvatarEditorModal .av-footer button {
                    width: 100%; margin: 0; padding: 10px 8px;
                    border: 1.5px solid var(--border-card, rgba(15, 23, 42, 0.18));
                    border-radius: 10px;
                    font-weight: 700; font-size: 0.8rem; cursor: pointer;
                    color: var(--text-main, #0f172a);
                    background: transparent;
                    box-shadow: none;
                }
                #userAvatarEditorModal .av-footer button:hover {
                    background: rgba(148, 163, 184, 0.12);
                }
                #userAvatarEditorModal .av-footer #avSave {
                    background: #16a34a;
                    color: #ffffff; border-color: #16a34a;
                    font-weight: 800;
                    box-shadow: 0 4px 12px rgba(22, 163, 74, 0.3);
                }
                #userAvatarEditorModal .av-footer #avSave.has-cost {
                    background: #d97706;
                    border-color: #d97706;
                    box-shadow: 0 4px 12px rgba(217, 119, 6, 0.35);
                }
                #userAvatarEditorModal .av-footer #avSave:hover {
                    filter: brightness(0.95);
                }
                @media (max-width: 520px) {
                    #userAvatarEditorModal { padding: 6px; }
                    #userAvatarEditorModal .av-shell { max-height: 96dvh; border-radius: 16px; }
                    #userAvatarEditorModal .av-preview { margin: 4px 10px 8px; padding: 9px; }
                    #userAvatarEditorModal .av-preview-stage svg { width: 108px; height: 108px; }
                    #userAvatarEditorModal .av-tabs { margin: 0 10px 8px; gap: 3px; }
                    #userAvatarEditorModal .av-tab { font-size: 0.72rem; padding: 7px 8px; }
                    #userAvatarEditorModal .av-cards { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
                    #userAvatarEditorModal .av-choice { min-height: 88px; font-size: 0.7rem; padding: 20px 4px 6px; }
                    #userAvatarEditorModal .av-choice-thumb { width: 42px; height: 42px; }
                    #userAvatarEditorModal .av-content { padding: 2px 10px 10px; }
                    #userAvatarEditorModal .av-footer { padding: 10px; gap: 6px; }
                }
            </style>
            <div class="av-shell">
                <header class="av-head">
                    <button type="button" id="avClose" aria-label="Cerrar">✕</button>
                </header>
                <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; margin:0 16px 8px;">
                    ${storeSections.map(sec => `
                        <button type="button" data-store-section="${sec.id}" style="margin:0; padding:8px 6px; border-radius:10px; font-size:0.74rem; font-weight:800; cursor:pointer; border:1.5px solid ${section === sec.id ? '#7e22ce' : 'rgba(148,163,184,0.35)'}; background:${section === sec.id ? '#7e22ce' : 'rgba(15,23,42,0.06)'}; color:${section === sec.id ? '#ffffff' : 'inherit'};">
                            ${sec.label}
                        </button>
                    `).join("")}
                </div>
                <div class="av-preview ua-profile-card ua-card-${esc(draft.cardStyle || "clasica")}">${renderPreviewHtml()}</div>
                <nav class="av-tabs" role="tablist" aria-label="Categorías">${categories.map(c => `
                    <button type="button" role="tab" aria-selected="${tab === c.id}" class="av-tab ${tab === c.id ? "active" : ""}" data-tab="${c.id}">
                        ${tabIcons[c.id] || ""}<span>${c.label}</span>
                    </button>
                `).join("")}</nav>
                <main class="av-content">${cards}${colors}</main>
                <footer class="av-footer">
                    ${pendingList.length > 0 ? `<span class="av-save-cost">${pendingTotalCost} xarcoins</span>` : ""}
                    <button type="button" id="avSave" class="${pendingList.length > 0 ? "has-cost" : ""}">${saveBtnLabel}</button>
                </footer>
            </div>`;

            const nextOrder = modal.querySelector(".av-order");
            if (nextOrder) nextOrder.open = previousOrderOpen;

            const nextContent = modal.querySelector(".av-content");
            if (nextContent) {
                nextContent.scrollTop = savedScrollTop;
            }

            const nextTabs = modal.querySelector(".av-tabs");
            if (nextTabs) {
                nextTabs.scrollLeft = savedTabsScrollLeft;
            }

            modal.querySelectorAll("[data-store-section]").forEach(b => b.onclick = () => {
                section = b.dataset.storeSection;
                const nextSec = getActiveSection();
                tab = nextSec.categories[0].id;
                render(false);
            });

            modal.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => {
                tab = b.dataset.tab;
                render(true);
            });

            modal.querySelectorAll("[data-field]").forEach(b => b.onclick = () => {
                const key = b.dataset.field;
                const val = key === "glasses" ? (b.dataset.value === "true") : b.dataset.value;
                draft[key] = val;
                if (key === "glassesStyle") draft.glasses = true;
                render(true);
            });

            modal.querySelectorAll("[data-color]").forEach(input => input.oninput = e => {
                draft[e.target.dataset.color] = e.target.value;
                if (e.target.dataset.color === "frameColor" && draft.frameStyle === "ninguno") {
                    draft.frameStyle = "simple";
                }
                render(true);
            });

            modal.onclick = event => {
                const button = event.target.closest?.("[data-remove-pending]");
                if (!button || !modal.contains(button)) return;

                const field = button.dataset.removePending;
                if (!Object.prototype.hasOwnProperty.call(originalDraft, field)) return;

                draft[field] = originalDraft[field];
                render(true);
            };

            modal.querySelector("#avClose").onclick = () => modal.classList.add("hidden");
            modal.querySelector("#avTransparent")?.addEventListener("click", () => {
                draft.backgroundColor = "transparent";
                render(true);
            });
            modal.querySelector("#avBgText")?.addEventListener("input", e => {
                draft.backgroundText = e.target.value;
                if (privileged && draft.backgroundPattern !== "palabras") {
                    draft.backgroundPattern = "palabras";
                }
                const previewNode = modal.querySelector(".av-preview");
                const orderWasOpen = modal.querySelector(".av-order")?.open || false;

                if (previewNode) {
                    previewNode.innerHTML = renderPreviewHtml();
                    const updatedOrder = previewNode.querySelector(".av-order");
                    if (updatedOrder) updatedOrder.open = orderWasOpen;
                }
            });
            const persistConfig = () => {
                const cfg = clean(draft);
                if (cfg.backgroundPattern === "palabras" && !privileged) cfg.backgroundPattern = "ninguno";
                if (cfg.cardStyle === "diamante" && !privileged) cfg.cardStyle = "clasica";
                const socket = window.socket;
                if (!socket?.connected) {
                    alert("No hay conexión con el servidor. No se ha guardado.");
                    return;
                }
                const sessionToken = localStorage.getItem("arcade_session_token") || localStorage.getItem("sessionToken") || window.app?.sessionToken || "";
                socket.emit("saveUserAvatar", { username: target, config: cfg, sessionToken }, res => {
                    if (!res?.success) {
                        alert(res?.error || "No se pudo guardar el monigote.");
                        return;
                    }
                    const all = loadAll();
                    all[target] = cfg;
                    saveAll(all);
                    notify(target, cfg);
                    if (window.app && window.app.currentScreenId === "profileScreen" && typeof window.app.renderProfileScreen === "function") {
                        window.app.renderProfileScreen();
                    }
                    modal.classList.add("hidden");
                });
            };

            modal.querySelector("#avSave").onclick = () => {
                const pending = getPendingUnlocks();
                if (pending.length === 0) {
                    persistConfig();
                    return;
                }
                const totalCost = pending.reduce((sum, x) => sum + x.cost, 0);
                if (eco.points !== null && eco.points < totalCost) {
                    alert(`Xarcoins insuficientes. Necesitas ${totalCost} xarcoins para desbloquear los artículos seleccionados y tienes ${eco.points} xarcoins.`);
                    return;
                }
                const names = pending.map(x => `• ${x.label} (${x.cost} xarcoins)`).join("\n");
                if (!confirm(`Vas a gastar ${totalCost} xarcoins para desbloquear:\n${names}\n\n¿Confirmar compra y guardar?`)) {
                    return;
                }
                const socket = window.socket;
                const sessionToken = localStorage.getItem("arcade_session_token") || localStorage.getItem("sessionToken") || window.app?.sessionToken || "";
                const unlockNext = (idx) => {
                    if (idx >= pending.length) {
                        persistConfig();
                        return;
                    }
                    const item = pending[idx];
                    socket.emit("avatar:unlockItem", {
                        username: target,
                        field: item.field,
                        value: item.value,
                        sessionToken
                    }, res => {
                        if (!res?.success) {
                            alert(res?.error || `No se pudo desbloquear "${item.label}".`);
                            render(true);
                            return;
                        }
                        if (typeof res.totalPoints === "number") eco.points = res.totalPoints;
                        eco.unlocked.add(makeItemKey(item.field, item.value));
                        unlockNext(idx + 1);
                    });
                };
                unlockNext(0);
            };
        };

        render(false);
        modal.classList.remove("hidden");

        if (window.socket?.connected) {
            window.socket.emit("avatar:getState", { username: target }, res => {
                if (!res?.success) return;
                eco.loaded = true;
                eco.points = Number(res.totalPoints || 0);
                if (Array.isArray(res.unlockedItems)) {
                    const nextUnlocked = new Set(res.unlockedItems);
                    Object.keys(ITEM_PRICES).forEach(f => {
                        if (getItemCost(f, originalDraft[f]) > 0) nextUnlocked.add(makeItemKey(f, originalDraft[f]));
                    });
                    eco.unlocked = nextUnlocked;
                }
                if (!modal.classList.contains("hidden")) {
                    render(true);
                }
            });
        }
    }

    const publicOptions = Object.fromEntries(
        Object.entries(OPTIONS).map(([k, list]) => [k, list.map(([v]) => v)])
    );

    function openProfile(playerName) {
        const target = nameKey(playerName || window.app?.myPlayerName);
        if (!target) return;
        if (window.app && typeof window.app.openPlayerProfile === "function") {
            window.app.openPlayerProfile(target);
            return;
        }
        openEditor(target);
    }

    function sync() {
        try {
            if (window.socket && typeof window.socket.emit === "function") {
                window.socket.emit("requestUserAvatars");
            }
            refreshDomAvatars();
        } catch (_) {}
    }

    function attachSocket(socket) {
        if (!socket || typeof socket.on !== "function" || typeof socket.emit !== "function") return false;
        if (boundSockets.has(socket)) {
            if (socket.connected) sync();
            return true;
        }
        boundSockets.add(socket);

        socket.on("userAvatarsUpdate", map => {
            if (!map || typeof map !== "object" || Array.isArray(map)) return;
            const all = loadAll();
            Object.entries(map).forEach(([username, config]) => {
                const key = nameKey(username);
                if (!key || key === "__proto__" || key === "constructor" || key === "prototype") return;
                all[key] = clean(config);
            });
            saveAll(all);
            notify("*", null);
        });

        socket.on("ranks:update", setRanks);
        socket.on("connect", sync);
        if (socket.connected) sync();
        return true;
    }

    function installGlobalAvatarClickHandler() {
        if (window.__avatarClickHandlerInstalled) return;
        window.__avatarClickHandlerInstalled = true;
        document.addEventListener("click", (ev) => {
            const targetEl = ev.target && ev.target.nodeType === 1 ? ev.target : ev.target?.parentElement;
            const trigger = targetEl && typeof targetEl.closest === "function"
                ? targetEl.closest("[data-avatar-user]")
                : null;
            if (!trigger) return;
            if (trigger.closest("#userAvatarEditorModal") || trigger.closest("#playerProfileModal")) return;
            const user = trigger.getAttribute("data-avatar-user");
            if (user && user !== "preview") {
                ev.preventDefault();
                ev.stopPropagation();
                openProfile(user);
            }
        }, true);
    }

    window.UserAvatar = {
        options: publicOptions,
        CATALOG: OPTIONS,
        DEFAULT_CONFIG: DEFAULT,
        getConfig,
        renderName,
        getProfileCardClass,
        rankOf,
        setRanks,
        canEditAvatar,
        render: renderSvg,
        openEditor,
        openProfile,
        attachSocket,
        onChange: cb => { if (typeof cb === 'function') listeners.add(cb); }
    };

    ensureCosmeticStyles();
    installGlobalAvatarClickHandler();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { installGlobalAvatarClickHandler(); sync(); });
    else sync();
})();
