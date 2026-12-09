'use strict';

// Diseño del escenario «El Cráter de Eldoria» (mapa en forma de X).
//
// Es la única fuente de verdad editable a mano: nombres, colores, semillas,
// reparto por brazos y parámetros geográficos. El generador
// (generate.js) produce a partir de aquí la geometría, el modelo político
// y el escenario en data/guerra7/crater/.
//
// Brazos en sentido horario sobre la pantalla (y hacia abajo):
//   NE (-45°), SE (45°), SW (135°), NW (225°).
// En cada brazo hay dos países elegibles, uno a cada lado del eje
// («ccw» = lado antihorario, «cw» = lado horario), y un país neutral
// junto al cráter. El lado horario de un brazo comparte un paso de
// tierra con el lado antihorario del brazo siguiente.

module.exports = Object.freeze({
    mapId: 'crater',
    scenarioId: 'eldoria-crater',
    name: 'Eldoria: el Cráter',
    shortName: 'El Cráter',
    description: 'Continente volcánico en forma de X alrededor de un gran cráter: doce países y cuarenta provincias.',

    // Semillas reproducibles. Cambiarlas regenera el mapa o las capitales.
    seed: 'eldoria-crater-x-2026',
    capitalSeed: 'eldoria-crater-capitales-v1',

    maxHumanPlayers: 6,

    canvas: {
        size: 1400
    },

    geometry: {
        craterRadius: 150,
        // Radio exterior del anillo neutral que rodea el cráter.
        ringRadius: 305,
        // Radio del núcleo continental (une los cuatro brazos).
        coreRadius: 368,
        // Semiamplitud angular (grados) del paso entre dos brazos.
        corridorHalfAngle: 17,
        armLength: 872,
        armHalfWidth: 150,
        armFlare: 30,
        coastWarp: 34,
        borderWarp: 17,
        // Desplazamiento lateral de la frontera entre los dos países de un
        // brazo en su base, para que no coincida con la frontera interna
        // del país neutral (evita cruces de cuatro territorios).
        armSplitOffset: 46,
        // Desplazamiento (px) a lo largo del brazo de los centros de
        // provincia de cada lado, en sentidos opuestos.
        provinceStagger: 22,
        minimumSharedBorder: 10
    },

    arms: [
        { id: 'ne', name: 'Brazo del Alba', angle: -45, ccw: 'azurmar', cw: 'ascaria', neutral: 'olvera' },
        { id: 'se', name: 'Brazo de las Brasas', angle: 45, ccw: 'silvania', cw: 'carmesia', neutral: 'cinerea' },
        { id: 'sw', name: 'Brazo del Ocaso', angle: 135, ccw: 'ocrelia', cw: 'umbravia', neutral: 'petrolia' },
        { id: 'nw', name: 'Brazo de la Bruma', angle: 225, ccw: 'tethyra', cw: 'granatia', neutral: 'pizarria' }
    ],

    // Orden fijo de países: define zone ids (cr_zone_01…12) y el orden de
    // sorteo de capitales. Las provincias se nombran del interior (junto al
    // cráter) al exterior (punta del brazo).
    countries: [
        {
            key: 'azurmar', name: 'Azurmar', type: 'player', color: '#1C3E96', colorFamily: 'Azul marino',
            demonym: 'Azurmarino', emblem: '⚓', motto: 'La marea no retrocede.',
            provinces: ['Marazul', 'Brumalta', 'Cobaltia', 'Ondanoche']
        },
        {
            key: 'ascaria', name: 'Ascaria', type: 'player', color: '#B0521A', colorFamily: 'Naranja quemado',
            demonym: 'Ascario', emblem: '🔥', motto: 'De la ceniza, el acero.',
            provinces: ['Ascuas', 'Brasalia', 'Ceniciel', 'Fraguahonda']
        },
        {
            key: 'silvania', name: 'Silvania', type: 'player', color: '#17633A', colorFamily: 'Verde bosque',
            demonym: 'Silvano', emblem: '🌲', motto: 'Raíces bajo la lava.',
            provinces: ['Robledal', 'Hojaverde', 'Pinarcia', 'Musgania']
        },
        {
            key: 'carmesia', name: 'Carmesia', type: 'player', color: '#96205E', colorFamily: 'Magenta oscuro',
            demonym: 'Carmesino', emblem: '🌹', motto: 'Sangre noble, filo largo.',
            provinces: ['Carmín', 'Rosanegra', 'Fucsalia', 'Magentia']
        },
        {
            key: 'ocrelia', name: 'Ocrelia', type: 'player', color: '#8F6A08', colorFamily: 'Amarillo ocre oscuro',
            demonym: 'Ocrelio', emblem: '🌾', motto: 'El oro se defiende.',
            provinces: ['Ocrena', 'Doraldía', 'Arenalto', 'Mieladar']
        },
        {
            key: 'umbravia', name: 'Umbravia', type: 'player', color: '#622A86', colorFamily: 'Violeta oscuro',
            demonym: 'Umbravo', emblem: '🌙', motto: 'La noche es nuestra aliada.',
            provinces: ['Sombrael', 'Lirioscuro', 'Amatista', 'Nocturna']
        },
        {
            key: 'tethyra', name: 'Tethyra', type: 'player', color: '#0B7470', colorFamily: 'Turquesa profundo',
            demonym: 'Tethyro', emblem: '🐚', motto: 'Hondas como el mar.',
            provinces: ['Mareahonda', 'Turquesina', 'Coralis', 'Aguaviva']
        },
        {
            key: 'granatia', name: 'Granatia', type: 'player', color: '#8B1E2B', colorFamily: 'Granate',
            demonym: 'Granatio', emblem: '🛡️', motto: 'Firmes junto al fuego.',
            provinces: ['Granalia', 'Rojavera', 'Cárdena', 'Bermejal']
        },
        {
            key: 'olvera', name: 'Olvera', type: 'neutral', color: '#5E5A3A', colorFamily: 'Verde oliva apagado',
            demonym: 'Olverano', emblem: '🫒', motto: 'Ni rey ni vasallo.',
            provinces: ['Olivar', 'Cañaseca']
        },
        {
            key: 'cinerea', name: 'Cinérea', type: 'neutral', color: '#6B4428', colorFamily: 'Marrón volcánico',
            demonym: 'Cinéreo', emblem: '🌋', motto: 'Guardianes del borde.',
            provinces: ['Escoria', 'Basaltia']
        },
        {
            key: 'petrolia', name: 'Petrolia', type: 'neutral', color: '#21505E', colorFamily: 'Cian petróleo',
            demonym: 'Petrolio', emblem: '🪨', motto: 'Lo que arde, se guarda.',
            provinces: ['Pozohondo', 'Estigia']
        },
        {
            key: 'pizarria', name: 'Pizarria', type: 'neutral', color: '#55515C', colorFamily: 'Pizarra',
            demonym: 'Pizarrense', emblem: '⛰️', motto: 'Piedra que no se dobla.',
            provinces: ['Lajaroca', 'Grisalia']
        }
    ],

    // Color de las fronteras entre provincias en este mapa (claro, para
    // contrastar con los rellenos oscuros).
    borderColor: '#E8D5A6',

    seas: [
        { name: 'Mar de Ceniza', angle: -90 },
        { name: 'Golfo de las Brasas', angle: 0 },
        { name: 'Mar Umbrío', angle: 90 },
        { name: 'Bahía de Obsidiana', angle: 180 }
    ]
});
