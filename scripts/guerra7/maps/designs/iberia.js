'use strict';

// España peninsular: 47 provincias reales agrupadas en 10 regiones elegibles
// (4 provincias cada una) y 2 neutrales (La Corte y La Mancha). Hasta 10
// jugadores. Portugal, Francia y el norte de África son tierra extranjera
// (decorativa e infranqueable). Coordenadas: longitud/latitud aproximadas
// proyectadas a un lienzo de 1400 × 1400.

const W = 1400;
const H = 1400;
const LON0 = -9.6;
const LAT0 = 44.3;
const KX = 100;      // px por grado de longitud (≈ cos 40° · KY)
const KY = 130;      // px por grado de latitud
const OX = 40;
const OY = 140;
const P = (lon, lat) => [Math.round((OX + (lon - LON0) * KX) * 10) / 10, Math.round((OY + (LAT0 - lat) * KY) * 10) / 10];

// Contorno de la España peninsular (sentido horario desde Estaca de Bares).
const SPAIN = [
    [-7.69, 43.79], [-8.05, 43.66], [-8.4, 43.4], [-8.95, 43.25], [-9.3, 42.9], [-9.05, 42.55], [-8.85, 42.3], [-8.88, 41.87],
    // Frontera con Portugal
    [-8.4, 42.08], [-8.05, 42.0], [-7.2, 41.9], [-6.6, 41.95], [-6.2, 41.6], [-6.8, 41.05], [-6.95, 40.4], [-7.0, 39.7],
    [-7.5, 39.6], [-7.2, 39.25], [-7.0, 38.85], [-7.25, 38.45], [-7.05, 38.1], [-7.45, 37.55], [-7.42, 37.18],
    // Costa sur y mediterránea
    [-6.95, 37.15], [-6.4, 36.8], [-6.25, 36.5], [-5.95, 36.15], [-5.6, 36.0], [-5.35, 36.15], [-4.9, 36.48], [-4.4, 36.7],
    [-3.5, 36.72], [-2.45, 36.83], [-2.18, 36.72], [-1.9, 37.15], [-1.3, 37.55], [-0.7, 37.62], [-0.75, 37.95],
    [-0.48, 38.35], [0.23, 38.73], [-0.1, 39.05], [-0.33, 39.5], [0.05, 40.0], [0.55, 40.55], [0.9, 40.75], [1.25, 41.1],
    [2.17, 41.38], [2.8, 41.72], [3.2, 41.95], [3.32, 42.32], [3.17, 42.43],
    // Pirineos
    [2.5, 42.36], [1.75, 42.48], [0.7, 42.85], [-0.3, 42.82], [-1.0, 43.03], [-1.42, 43.27], [-1.78, 43.37],
    // Costa cantábrica
    [-2.0, 43.32], [-2.93, 43.4], [-3.8, 43.47], [-4.5, 43.4], [-5.66, 43.56], [-5.85, 43.66], [-6.6, 43.57], [-7.04, 43.56], [-7.69, 43.79]
].map(([lon, lat]) => P(lon, lat));

const PORTUGAL = [
    [-8.88, 41.87], [-8.4, 42.08], [-8.05, 42.0], [-7.2, 41.9], [-6.6, 41.95], [-6.2, 41.6], [-6.8, 41.05], [-6.95, 40.4], [-7.0, 39.7],
    [-7.5, 39.6], [-7.2, 39.25], [-7.0, 38.85], [-7.25, 38.45], [-7.05, 38.1], [-7.45, 37.55], [-7.42, 37.18],
    [-7.9, 37.0], [-8.6, 37.08], [-8.95, 37.0], [-8.8, 37.9], [-8.9, 38.5], [-9.5, 38.75], [-9.35, 39.4], [-8.9, 40.2], [-8.65, 41.0], [-8.88, 41.87]
].map(([lon, lat]) => P(lon, lat));

const FRANCE = [
    [3.17, 42.43], [2.5, 42.36], [1.75, 42.48], [0.7, 42.85], [-0.3, 42.82], [-1.0, 43.03], [-1.42, 43.27], [-1.78, 43.37],
    [-1.5, 43.55], [-1.25, 44.6], [-1.15, 45.6], [4.3, 45.6], [4.3, 43.4], [3.6, 43.25], [3.05, 42.9]
].map(([lon, lat]) => P(lon, lat));

const AFRICA = [
    [-6.4, 35.4], [-5.9, 35.78], [-5.4, 35.9], [-5.3, 35.6], [-4.4, 35.2], [-2.9, 35.3], [-2.0, 35.1], [-1.0, 35.3], [0.0, 35.85],
    [1.6, 36.1], [1.6, 34.5], [-7.6, 34.5], [-7.6, 35.2]
].map(([lon, lat]) => P(lon, lat));

const prov = (name, lon, lat) => ({ name, at: P(lon, lat) });

module.exports = {
    mapId: 'iberia',
    idPrefix: 'ib',
    name: 'España peninsular',
    shortName: 'España',
    continentName: 'Península Ibérica',
    description: '47 provincias · 12 regiones · hasta 10 jugadores',
    ribbon: 'ATLAS DE GUERRA · ESPAÑA PENINSULAR',
    seed: 'g7-iberia-2026',
    maxHumanPlayers: 10,
    canvas: { width: W, height: H, margin: 8 },
    warp: { coast: 5, coastScale: 90, border: 10, borderScale: 70 },
    lloyd: 0,
    land: [SPAIN],
    foreign: [
        { polygon: PORTUGAL, label: 'PORTUGAL', labelAt: P(-8.3, 39.3), size: 24 },
        { polygon: FRANCE, label: 'FRANCIA', labelAt: P(1.2, 43.75), size: 26 },
        { polygon: AFRICA, label: 'ÁFRICA', labelAt: P(-3.6, 35.32), size: 22 }
    ],
    seaLabels: [
        { text: 'MAR CANTÁBRICO', at: P(-4.6, 44.0), size: 28 },
        { text: 'OCÉANO ATLÁNTICO', at: P(-9.25, 41.0), size: 24, rotate: -90 },
        { text: 'MAR MEDITERRÁNEO', at: P(1.6, 39.2), size: 28, rotate: -35 },
        { text: 'Golfo de Cádiz', at: P(-7.3, 36.55), size: 20 }
    ],
    compass: [1300, 1220],
    countries: [
        { key: 'galicia', name: 'Galicia', type: 'player', color: '#1F4E8C', colorFamily: 'Azul atlántico', emblem: '🐚', demonym: 'gallega', motto: 'Donde acaba la tierra empieza la leyenda.', capital: 'A Coruña',
          provinces: [prov('A Coruña', -8.3, 43.1), prov('Lugo', -7.5, 43.0), prov('Ourense', -7.6, 42.2), prov('Pontevedra', -8.55, 42.45)] },
        { key: 'cantabrico', name: 'Cantábrico', type: 'player', color: '#1E6B52', colorFamily: 'Verde húmedo', emblem: '⛰️', demonym: 'cantábrica', motto: 'Montaña y mar, nunca de rodillas.', capital: 'Asturias',
          provinces: [prov('Asturias', -6.0, 43.3), prov('Cantabria', -4.0, 43.15), prov('Vizcaya', -2.85, 43.22), prov('Guipúzcoa', -2.15, 43.12)] },
        { key: 'ebro', name: 'Valle del Ebro', type: 'player', color: '#5C3A1E', colorFamily: 'Castaño', emblem: '🍇', demonym: 'riberana', motto: 'El río da y el río defiende.', capital: 'Navarra',
          provinces: [prov('Álava', -2.72, 42.84), prov('Navarra', -1.65, 42.72), prov('La Rioja', -2.5, 42.3), prov('Huesca', -0.15, 42.15)] },
        { key: 'cataluna', name: 'Cataluña', type: 'player', color: '#A0283C', colorFamily: 'Carmín', emblem: '🛡️', demonym: 'catalana', motto: 'Entre los Pirineos y el mar.', capital: 'Barcelona',
          provinces: [prov('Lleida', 0.95, 41.95), prov('Girona', 2.7, 42.1), prov('Barcelona', 1.95, 41.6), prov('Tarragona', 0.85, 41.1)] },
        { key: 'leon', name: 'León', type: 'player', color: '#5B2C83', colorFamily: 'Púrpura real', emblem: '🦁', demonym: 'leonesa', motto: 'Viejo reino, nueva guerra.', capital: 'León',
          provinces: [prov('León', -5.8, 42.6), prov('Zamora', -6.0, 41.75), prov('Salamanca', -6.1, 40.8), prov('Palencia', -4.55, 42.3)] },
        { key: 'castilla', name: 'Castilla', type: 'player', color: '#8C6A0C', colorFamily: 'Ocre de trigo', emblem: '🏰', demonym: 'castellana', motto: 'Tierra de castillos.', capital: 'Burgos',
          provinces: [prov('Burgos', -3.6, 42.35), prov('Valladolid', -4.8, 41.6), prov('Soria', -2.5, 41.6), prov('Segovia', -4.05, 41.15)] },
        { key: 'aragon', name: 'Aragón', type: 'player', color: '#B8471B', colorFamily: 'Naranja quemado', emblem: '🐉', demonym: 'aragonesa', motto: 'Del Moncayo al mar.', capital: 'Zaragoza',
          provinces: [prov('Zaragoza', -1.0, 41.6), prov('Teruel', -0.85, 40.6), prov('Castellón', -0.15, 40.2), prov('Valencia', -0.6, 39.3)] },
        { key: 'sureste', name: 'Sureste', type: 'player', color: '#0E6E7A', colorFamily: 'Turquesa', emblem: '🌴', demonym: 'surestina', motto: 'Sol, huerta y acero.', capital: 'Murcia',
          provinces: [prov('Alicante', -0.55, 38.5), prov('Murcia', -1.5, 38.0), prov('Albacete', -1.9, 38.85), prov('Almería', -2.4, 37.2)] },
        { key: 'extremadura', name: 'Extremadura', type: 'player', color: '#3F5E1A', colorFamily: 'Verde encina', emblem: '🌳', demonym: 'extremeña', motto: 'Tierra de conquistadores.', capital: 'Badajoz',
          provinces: [prov('Cáceres', -6.2, 39.6), prov('Badajoz', -6.3, 38.7), prov('Huelva', -6.85, 37.6), prov('Sevilla', -5.6, 37.4)] },
        { key: 'andalucia', name: 'Andalucía', type: 'player', color: '#7A1F5C', colorFamily: 'Ciruela', emblem: '🌞', demonym: 'andaluza', motto: 'Del Estrecho a Sierra Nevada.', capital: 'Granada',
          provinces: [prov('Cádiz', -5.8, 36.6), prov('Málaga', -4.6, 36.85), prov('Granada', -3.3, 37.3), prov('Jaén', -3.4, 38.0)] },
        { key: 'corte', name: 'La Corte', type: 'neutral', color: '#5A5560', colorFamily: 'Pizarra', emblem: '👑', demonym: 'cortesana', motto: 'La capital no toma partido.', capital: 'Madrid',
          provinces: [prov('Madrid', -3.7, 40.45), prov('Ávila', -5.0, 40.6), prov('Guadalajara', -2.6, 40.8), prov('Cuenca', -2.2, 39.9)] },
        { key: 'mancha', name: 'La Mancha', type: 'neutral', color: '#6B5A33', colorFamily: 'Pardo manchego', emblem: '🌾', demonym: 'manchega', motto: 'Molinos, no gigantes.', capital: 'Toledo',
          provinces: [prov('Toledo', -4.2, 39.8), prov('Ciudad Real', -3.8, 38.95), prov('Córdoba', -4.8, 37.95)] }
    ],
    relief: [
        { kind: 'mountain', polygon: [P(-1.8, 43.1), P(3.0, 42.6), P(3.0, 42.2), P(-1.8, 42.6)], count: 12 },
        { kind: 'mountain', polygon: [P(-7.0, 43.3), P(-3.6, 43.2), P(-3.6, 42.85), P(-7.0, 42.95)], count: 10 },
        { kind: 'mountain', polygon: [P(-6.0, 40.5), P(-3.3, 41.1), P(-3.3, 40.8), P(-6.0, 40.2)], count: 8 },
        { kind: 'mountain', polygon: [P(-4.2, 37.25), P(-2.4, 37.25), P(-2.4, 36.95), P(-4.2, 36.95)], count: 5 },
        { kind: 'field', polygon: [P(-5.2, 42.1), P(-2.8, 42.1), P(-2.8, 41.3), P(-5.2, 41.3)], count: 8 },
        { kind: 'field', polygon: [P(-4.8, 39.7), P(-2.0, 39.7), P(-2.0, 38.8), P(-4.8, 38.8)], count: 8 },
        { kind: 'forest', polygon: [P(-8.9, 43.5), P(-6.9, 43.5), P(-6.9, 42.0), P(-8.9, 42.0)], count: 8 },
        { kind: 'forest', polygon: [P(-7.0, 39.9), P(-5.4, 39.9), P(-5.4, 38.2), P(-7.0, 38.2)], count: 7 },
        { kind: 'hill', polygon: [P(-6.5, 38.4), P(-1.5, 38.4), P(-1.5, 37.5), P(-6.5, 37.5)], count: 10 },
        { kind: 'dune', polygon: [P(-3.0, 37.4), P(-1.6, 37.4), P(-1.6, 36.9), P(-3.0, 36.9)], count: 3 }
    ],
    art: {
        seaLight: '#1d3d55', seaDark: '#0b1a26', wave: '#9cc3d8', shallow: '#4f8fae', landLight: '#4a4033', landDark: '#352d24',
        coast: '#d9c79c', lake: '#25506b', foreign: '#2e3135', foreignLine: '#3a3e43', foreignText: '#9aa1a8', seaText: '#a9c8da',
        strait: '#e8d5a6', bridge: '#5b4a35', bridgeDeck: '#e8d5a6', border: '#E8D5A6',
        reliefDark: '#1a140e', reliefLight: '#f1e0b6', snow: '#f4f1e8', dune: '#e7c98a', forest: '#2f5a2c', city: '#e8d5a6'
    }
};
