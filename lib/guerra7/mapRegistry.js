'use strict';

// Registro de mapas de Guerra 7.
//
// Cada sala usa un mapa (room.mapId). El volcánico (16 provincias) sigue
// siendo el predeterminado y conserva sus archivos de siempre en la raíz;
// los mapas generados (España, Archipiélago) viven en data/guerra7/<mapa>/.
// Los datos se cargan y validan una sola vez al arrancar.

const fs = require('node:fs');
const path = require('node:path');

const { validateMapBundle } = require('./mapValidation');

const ROOT = path.join(__dirname, '../..');

const DEFAULT_MAP_ID = 'volcanic';

const MAP_DEFINITIONS = Object.freeze({
    volcanic: Object.freeze({
        id: 'volcanic',
        name: 'Eldoria volcánica',
        shortName: 'Volcánico',
        description: '16 provincias · 6 países · hasta 4 jugadores',
        files: {
            geometry: 'volcanic_provinces.json',
            world: 'guerra7_world.json',
            scenario: 'guerra7_scenario.json'
        },
        maxHumanPlayers: 4,
        expectations: Object.freeze({
            provinceCount: 16,
            countryCount: 6,
            playableCountryCount: 4,
            neutralCountryCount: 2,
            connectionCount: 22
        })
    }),
    // Mapas generados por scripts/guerra7/maps/generate.js (npm run map:g7-generated).
    iberia: Object.freeze({
        id: 'iberia',
        name: 'España peninsular',
        shortName: 'España',
        description: '47 provincias · 12 regiones · hasta 10 jugadores',
        files: {
            geometry: 'data/guerra7/iberia/geometry.json',
            world: 'data/guerra7/iberia/world.json',
            scenario: 'data/guerra7/iberia/scenario.json'
        },
        maxHumanPlayers: 10,
        expectations: Object.freeze({
            provinceCount: 47,
            countryCount: 12,
            playableCountryCount: 10,
            neutralCountryCount: 2,
            provincesPerPlayable: 4,
            strictGeometry: true,
            palette: Object.freeze({ minDeltaE: 12, maxLightness: 50, minBorderContrast: 3 })
        })
    }),
    mareas: Object.freeze({
        id: 'mareas',
        name: 'Archipiélago de las Mil Mareas',
        shortName: 'Archipiélago',
        description: '28 provincias · 8 islas · hasta 6 jugadores',
        files: {
            geometry: 'data/guerra7/mareas/geometry.json',
            world: 'data/guerra7/mareas/world.json',
            scenario: 'data/guerra7/mareas/scenario.json'
        },
        maxHumanPlayers: 6,
        expectations: Object.freeze({
            provinceCount: 28,
            countryCount: 8,
            playableCountryCount: 6,
            neutralCountryCount: 2,
            provincesPerPlayable: 4,
            provincesPerNeutral: 2,
            strictGeometry: true,
            palette: Object.freeze({ minDeltaE: 15, maxLightness: 50, minBorderContrast: 3 })
        })
    })
});

const MAP_IDS = Object.freeze(Object.keys(MAP_DEFINITIONS));

function readJson(relativePath) {
    return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'));
}

// Mismo identificador de nación que usaba games/guerra7.js (p. ej. «redoria»).
function nationIdFromName(name) {
    return String(name)
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '');
}

function buildMap(definition) {
    const geometry = readJson(definition.files.geometry);
    const world = readJson(definition.files.world);
    const scenario = readJson(definition.files.scenario);

    // La validación geométrica completa (solapes, cruces) es costosa y la
    // cubren los tests y scripts/guerra7/validate-map.js; al arrancar se
    // comprueban la política, las capitales y las conexiones.
    const report = validateMapBundle(
        { geometry, world, scenario },
        { ...definition.expectations, strictGeometry: false, palette: undefined }
    );
    if (!report.ok) {
        throw new Error(`[Guerra 7] El mapa ${definition.id} no es válido: ${report.errors.slice(0, 5).join(' ')}`);
    }

    const nations = Object.freeze(scenario.countryStates.map(country => Object.freeze({
        id: nationIdFromName(country.formalName),
        name: country.formalName,
        zoneId: country.countryId,
        capitalProvinceId: country.capitalProvinceId,
        provinceIds: Object.freeze(country.provinceIds.slice()),
        provinceCount: country.provinceCount,
        playable: country.type === 'player',
        type: country.type
    })));

    const provinces = Object.freeze(scenario.provinceStates.map(province => Object.freeze({
        id: province.provinceId,
        name: province.name,
        homeCountryId: province.homeCountryId,
        initialControllerCountryId: province.initialControllerCountryId,
        initialStatus: province.initialStatus,
        capital: Boolean(province.capital)
    })));

    const neighbors = new Map(
        geometry.provinces.map(province => [province.id, Object.freeze([...province.neighbors])])
    );

    const playableNations = nations.filter(nation => nation.playable);

    return Object.freeze({
        id: definition.id,
        name: definition.name,
        shortName: definition.shortName,
        description: definition.description,
        maxHumanPlayers: definition.maxHumanPlayers,
        geometry,
        world,
        scenario,
        nations,
        provinces,
        neighbors,
        countryConnections: scenario.countryConnections,
        playableNations: Object.freeze(playableNations),
        playableNationIds: new Set(playableNations.map(nation => nation.id)),
        countryStateByZone: new Map(scenario.countryStates.map(country => [country.countryId, country]))
    });
}

const MAPS = Object.freeze(Object.fromEntries(
    MAP_IDS.map(id => [id, buildMap(MAP_DEFINITIONS[id])])
));

// Los identificadores de nación y de país no se pueden repetir entre mapas:
// las búsquedas por zona (getNationDefinition) no dependen del mapa.
{
    const zones = new Set();
    const nationIds = new Set();
    for (const map of Object.values(MAPS)) {
        for (const nation of map.nations) {
            if (zones.has(nation.zoneId) || nationIds.has(nation.id)) {
                throw new Error(`[Guerra 7] Identificador de país repetido entre mapas: ${nation.zoneId}/${nation.id}.`);
            }
            zones.add(nation.zoneId);
            nationIds.add(nation.id);
        }
    }
}

function isValidMapId(mapId) {
    return typeof mapId === 'string' && Object.hasOwn(MAPS, mapId);
}

function getMap(mapId) {
    return MAPS[isValidMapId(mapId) ? mapId : DEFAULT_MAP_ID];
}

function getRoomMap(room) {
    return getMap(room?.mapId);
}

function getCountryStateByZone(zoneId) {
    for (const map of Object.values(MAPS)) {
        const state = map.countryStateByZone.get(zoneId);
        if (state) return state;
    }
    return null;
}

// Resumen para el lobby (sin geometría).
function listMapOptions() {
    return MAP_IDS.map(id => {
        const map = MAPS[id];
        return {
            id,
            name: map.name,
            shortName: map.shortName,
            description: map.description,
            provinceCount: map.provinces.length,
            countryCount: map.nations.length,
            playableCountryCount: map.playableNations.length,
            maxHumanPlayers: map.maxHumanPlayers,
            // Vista previa del desplegable del lobby: el fondo del mapa.
            previewImage: map.geometry?.image?.file ? `/img/games/${map.geometry.image.file}` : null,
            isDefault: id === DEFAULT_MAP_ID
        };
    });
}

function getMapFilePath(mapId, kind) {
    if (!isValidMapId(mapId) || !['geometry', 'world', 'scenario'].includes(kind)) return null;
    return path.join(ROOT, MAP_DEFINITIONS[mapId].files[kind]);
}

module.exports = {
    DEFAULT_MAP_ID,
    MAP_IDS,
    MAP_DEFINITIONS,
    getMap,
    getRoomMap,
    isValidMapId,
    getCountryStateByZone,
    listMapOptions,
    getMapFilePath,
    nationIdFromName
};
