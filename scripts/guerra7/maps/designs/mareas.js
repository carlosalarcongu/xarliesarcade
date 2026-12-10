'use strict';

// «Archipiélago de las Mil Mareas» — islas unidas por estrechos, original.
// Seis islas-nación de 4 provincias en anillo, el islote neutral del
// Corazón en el centro y el atolón neutral de Coral Muerto al sureste.
// Los estrechos se cruzan igual que una frontera. Hasta 6 jugadores.

const { blob, polar } = require('./_shapes');

const C = [700, 700];
const islands = [
    { key: 'vendaval', name: 'Vendaval', deg: 270, color: '#1E5196', colorFamily: 'Azul tormenta', emblem: '🌪️', names: ['Ráfaga', 'Galerna', 'Cerrazón', 'Torbellino'] },
    { key: 'coralina', name: 'Coralina', deg: 330, color: '#A8324A', colorFamily: 'Coral oscuro', emblem: '🪸', names: ['Arrecife', 'Madrépora', 'Laguna Rosa', 'Concha'] },
    { key: 'ambarina', name: 'Ambarina', deg: 30, color: '#946210', colorFamily: 'Ámbar', emblem: '🐢', names: ['Tortuga', 'Resina Dorada', 'Playa Ámbar', 'Duna Fina'] },
    { key: 'esmeraldia', name: 'Esmeraldia', deg: 90, color: '#1F6B3E', colorFamily: 'Esmeralda', emblem: '🦜', names: ['Selva Alta', 'Cascada', 'Palmeral', 'Volcán Verde'] },
    { key: 'obsidia', name: 'Obsidia', deg: 150, color: '#4C2F7E', colorFamily: 'Violeta volcánico', emblem: '🌋', names: ['Ceniza', 'Basalto', 'Lava Negra', 'Fumarola'] },
    { key: 'perlamar', name: 'Perlamar', deg: 210, color: '#0E6F78', colorFamily: 'Turquesa', emblem: '🦪', names: ['Perla', 'Nácar', 'Ostral', 'Bajamar'] }
];

const R = 450;
const land = [];
const countries = islands.map(isle => {
    const [cx, cy] = polar(C[0], C[1], R, isle.deg);
    land.push(blob(cx, cy, 188, 150, `mareas-${isle.key}`, { n: 80, rough: 0.26, rotate: isle.deg + 90 }));
    // Cuatro provincias en rombo alrededor del centro de la isla.
    const t = isle.deg;
    const at = [polar(cx, cy, 95, t), polar(cx, cy, 105, t + 90), polar(cx, cy, 95, t + 180), polar(cx, cy, 105, t + 270)];
    return {
        key: isle.key, name: isle.name, type: 'player', color: isle.color, colorFamily: isle.colorFamily, emblem: isle.emblem,
        demonym: isle.name.toLowerCase(), motto: 'La marea manda.', capital: isle.names[2],
        provinces: isle.names.map((name, i) => ({ name, at: at[i] }))
    };
});

// Corazón (centro) y Coral Muerto (atolón, entre Ambarina y Esmeraldia, hacia fuera).
land.push(blob(700, 700, 150, 105, 'mareas-corazon', { n: 60, rough: 0.2 }));
const atoll = polar(C[0], C[1], 690, 60);
land.push(blob(atoll[0], atoll[1], 110, 80, 'mareas-coral', { n: 50, rough: 0.25, rotate: 150 }));

countries.push(
    { key: 'corazon', name: 'Corazón de Mareas', type: 'neutral', color: '#565868', colorFamily: 'Gris niebla', emblem: '🗿', demonym: 'corazonera', motto: 'Todas las mareas pasan por aquí.', capital: 'Santuario',
      provinces: [{ name: 'Santuario', at: [630, 700] }, { name: 'Faro Central', at: [775, 700] }] },
    { key: 'coralmuerto', name: 'Coral Muerto', type: 'neutral', color: '#5E5038', colorFamily: 'Pardo', emblem: '🦴', demonym: 'atolonera', motto: 'Nadie reclama el atolón.', capital: 'Calavera',
      provinces: [{ name: 'Calavera', at: polar(atoll[0], atoll[1], 48, 150) }, { name: 'Pecio', at: polar(atoll[0], atoll[1], 48, 330) }] }
);

// Estrechos: anillo entre islas vecinas, radios hacia el Corazón y el atolón.
const isle = key => countries.find(c => c.key === key);
const prov = (key, i) => isle(key).provinces[i].name;
// Índices: 0 = hacia fuera, 1 = flanco horario, 2 = hacia el centro, 3 = flanco antihorario.
const ringPairs = [['vendaval', 'coralina'], ['coralina', 'ambarina'], ['ambarina', 'esmeraldia'], ['esmeraldia', 'obsidia'], ['obsidia', 'perlamar'], ['perlamar', 'vendaval']];
const seaLinks = [
    ...ringPairs.map(([a, b]) => ({ a: prov(a, 1), b: prov(b, 3), kind: 'estrecho', name: `Estrecho de ${isle(a).name}` })),
    { a: prov('vendaval', 2), b: 'Faro Central', kind: 'estrecho', name: 'Paso del Norte' },
    { a: prov('obsidia', 2), b: 'Santuario', kind: 'estrecho', name: 'Paso del Sur' },
    { a: prov('perlamar', 2), b: 'Santuario', kind: 'estrecho', name: 'Paso de Poniente' },
    { a: prov('coralina', 2), b: 'Faro Central', kind: 'estrecho', name: 'Paso de Levante' },
    { a: prov('ambarina', 0), b: 'Pecio', kind: 'ferry', name: 'Ruta del Pecio' },
    { a: prov('esmeraldia', 0), b: 'Calavera', kind: 'ferry', name: 'Ruta del Atolón' }
];

module.exports = {
    mapId: 'mareas',
    idPrefix: 'mr',
    name: 'Archipiélago de las Mil Mareas',
    shortName: 'Archipiélago',
    continentName: 'Mil Mareas',
    description: '28 provincias · 8 islas · hasta 6 jugadores',
    ribbon: 'CARTA NÁUTICA · ARCHIPIÉLAGO DE LAS MIL MAREAS',
    seed: 'g7-mareas-2026',
    maxHumanPlayers: 6,
    canvas: { width: 1400, height: 1400 },
    warp: { coast: 14, coastScale: 70, border: 12, borderScale: 60 },
    lloyd: 10,
    land,
    countries,
    seaLinks,
    seaLabels: [
        { text: 'MAR DE LAS MIL MAREAS', at: [700, 1370], size: 26 },
        { text: 'Mar Interior', at: [700, 560], size: 18 }
    ],
    compass: [110, 110],
    relief: islands.flatMap(isle => {
        const [cx, cy] = polar(C[0], C[1], R, isle.deg);
        const kind = { vendaval: 'hill', coralina: 'forest', ambarina: 'dune', esmeraldia: 'forest', obsidia: 'mountain', perlamar: 'hill' }[isle.key];
        return [{ kind, polygon: [[cx - 200, cy - 160], [cx + 200, cy - 160], [cx + 200, cy + 160], [cx - 200, cy + 160]], count: 8 }];
    }),
    art: {
        seaLight: '#16607a', seaDark: '#08202e', wave: '#c3ecf7', shallow: '#4cc3d9', landLight: '#6f6045', landDark: '#4f432f',
        coast: '#f4e6c0', lake: '#2b7e9b', foreign: '#2e3135', foreignLine: '#3a3e43', foreignText: '#9aa1a8', seaText: '#d8f1f8',
        strait: '#f4e6c0', bridge: '#3b3229', bridgeDeck: '#f4e6c0', border: '#F4E6C0',
        reliefDark: '#2a2016', reliefLight: '#fff3d1', snow: '#fffaf0', dune: '#f3d08a', forest: '#245a33', city: '#fff3d1'
    }
};
