#!/usr/bin/env node
'use strict';

// Generador reproducible de los mapas nuevos de Guerra 7.
//
//   node scripts/guerra7/maps/generate.js            (todos)
//   node scripts/guerra7/maps/generate.js iberia     (uno)
//
// Para cada diseño de scripts/guerra7/maps/designs/ escribe:
//   data/guerra7/<mapa>/{geometry,world,scenario}.json
//   public/img/games/<mapa>Map.svg y <mapa>Map-overlay.svg
// GUERRA7_MAPS_OUT redirige las salidas (test de reproducibilidad).

const fs = require('node:fs');
const path = require('node:path');

const { generateMap } = require('./engine');
const Art = require('./art');

const DESIGNS = {
    iberia: require('./designs/iberia'),
    mareas: require('./designs/mareas')
};

const ROOT = path.join(__dirname, '../../..');
const OUT_ROOT = process.env.GUERRA7_MAPS_OUT ? path.resolve(process.env.GUERRA7_MAPS_OUT) : ROOT;

function build(design) {
    const result = generateMap(design, { log: msg => console.log(`  [${design.mapId}] ${msg}`) });
    const { provinces, countryConnections } = result;
    const countries = design.countries;
    const zoneIdOf = result.zoneIdOf;
    const playerCount = countries.filter(c => c.type === 'player').length;
    const neutralCount = countries.length - playerCount;

    const provinceIdsOf = c => provinces.filter(p => p.zoneId === zoneIdOf(c)).map(p => p.id).sort();
    const capitalNameOf = c => countries[c].capital;
    const neighborsOfCountry = c => countryConnections
        .filter(k => k.countryA === zoneIdOf(c) || k.countryB === zoneIdOf(c))
        .map(k => (k.countryA === zoneIdOf(c) ? k.countryB : k.countryA))
        .sort();
    const nameOfZone = zone => countries[Number(zone.slice(-2)) - 1].name;

    const geometry = {
        schemaVersion: '1.0',
        mapId: design.mapId,
        name: design.name,
        image: { file: `${design.mapId}Map.svg`, width: result.W, height: result.H, aspectRatio: Number((result.W / result.H).toFixed(4)) },
        overlay: { file: `${design.mapId}Map-overlay.svg` },
        style: {
            theme: design.mapId,
            vector: true,
            borderColor: design.art.border,
            neutralHatch: true,
            ribbon: design.ribbon
        },
        coordinateSystem: 'normalized-0-to-1; origin top-left; x right; y down',
        provinceCount: provinces.length,
        provinces,
        seaLinks: result.seaLinks.map(({ a, b, kind, name }) => ({ a, b, kind, name })),
        topology: {
            version: 1,
            status: 'GENERATED_FROM_SHARED_BORDERS',
            connectionCount: result.connectionCount,
            seaLinkCount: result.seaLinks.length,
            minimumSharedBorderPx: result.minimumSharedBorder,
            globalConnectivity: true,
            geometricBoundariesVerified: true
        },
        generator: { script: 'scripts/guerra7/maps/generate.js', seed: design.seed, canvas: [result.W, result.H] }
    };

    const world = {
        schemaVersion: '1.0',
        mapId: design.mapId,
        modelStatus: 'REVIEW',
        campaignStatus: 'NOT_CONFIGURED',
        rules: {
            ownershipSystem: 'same_as_volcanic',
            playerAssignment: 'same_as_volcanic',
            neutralCountryBehavior: 'same_as_volcanic'
        },
        countries: countries.map((country, c) => {
            const ids = provinceIdsOf(c);
            const neighbors = neighborsOfCountry(c);
            return {
                id: zoneIdOf(c),
                displayName: country.name,
                shortName: country.name,
                color: country.color,
                colorFamily: country.colorFamily,
                type: country.type,
                order: c + 1,
                formalName: country.name,
                capitalProvinceId: result.capitalIds[c],
                capitalProvinceName: capitalNameOf(c),
                provinceIds: ids,
                provinceCount: ids.length,
                control: { status: country.type === 'neutral' ? 'neutral' : 'unassigned', playerId: null, playerName: null },
                diplomacy: { status: 'pending_design', connectedCountryIds: neighbors },
                demonym: country.demonym,
                emblem: country.emblem,
                motto: country.motto,
                chronicle: country.chronicle || `${country.name} tiene su corte en ${capitalNameOf(c)}.`,
                strategicProfile: `${country.type === 'neutral' ? 'País neutral' : 'Nación'} de ${ids.length} provincias. Limita con ${neighbors.map(nameOfZone).join(', ') || 'nadie'}.`
            };
        }),
        interCountryConnections: countryConnections,
        metadata: {
            provinceCount: provinces.length,
            countryCount: countries.length,
            capitalCount: countries.length,
            playerCountryCount: playerCount,
            neutralCountryCount: neutralCount,
            connectionCount: countryConnections.length,
            seaLinkCount: result.seaLinks.length,
            continentName: design.continentName,
            maxHumanPlayers: design.maxHumanPlayers
        },
        notes: ['Generado automáticamente por scripts/guerra7/maps/generate.js; no editar a mano.'],
        continent: { id: design.mapId, name: design.continentName, mapId: design.mapId, description: design.description }
    };

    const scenario = {
        schemaVersion: '1.0',
        scenarioId: `g7-${design.mapId}`,
        name: design.name,
        mapId: design.mapId,
        status: 'REVIEW',
        enabled: false,
        campaignStarted: false,
        maxHumanPlayers: design.maxHumanPlayers,
        participation: {
            playableCountryCount: playerCount,
            neutralCountryCount: neutralCount,
            maxHumanPlayers: design.maxHumanPlayers,
            assignments: [],
            assignmentStatus: 'pending_design'
        },
        countryStates: countries.map((country, c) => {
            const ids = provinceIdsOf(c);
            return {
                countryId: zoneIdOf(c),
                formalName: country.name,
                type: country.type,
                capitalProvinceId: result.capitalIds[c],
                provinceIds: ids,
                provinceCount: ids.length,
                initialControllerCountryId: zoneIdOf(c),
                playerAssignment: { status: country.type === 'player' ? 'pending_design' : 'not_applicable', playerId: null, playerName: null }
            };
        }),
        provinceStates: provinces.map(p => ({
            provinceId: p.id,
            name: p.name,
            homeCountryId: p.zoneId,
            initialControllerCountryId: p.zoneId,
            initialStatus: 'homeland',
            capital: p.capital
        })),
        countryConnections,
        rules: {
            ownership: 'same_as_volcanic',
            conquest: 'same_as_volcanic',
            playerAssignment: 'same_as_volcanic',
            neutralBehavior: 'same_as_volcanic',
            victoryConditions: 'same_as_volcanic',
            seaLinks: 'crossable_like_borders'
        },
        metadata: {
            provinceCount: provinces.length,
            countryCount: countries.length,
            capitalCount: countries.length,
            playableCountryCount: playerCount,
            neutralCountryCount: neutralCount,
            countryConnectionCount: countryConnections.length,
            provinceConnectionCount: result.connectionCount,
            maxHumanPlayers: design.maxHumanPlayers
        }
    };

    const outData = path.join(OUT_ROOT, 'data/guerra7', design.mapId);
    const outImg = path.join(OUT_ROOT, 'public/img/games');
    fs.mkdirSync(outData, { recursive: true });
    fs.mkdirSync(outImg, { recursive: true });
    const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
    writeJson(path.join(outData, 'geometry.json'), geometry);
    writeJson(path.join(outData, 'world.json'), world);
    writeJson(path.join(outData, 'scenario.json'), scenario);
    fs.writeFileSync(path.join(outImg, `${design.mapId}Map.svg`), Art.buildBackdropSvg({ design, result }));
    fs.writeFileSync(path.join(outImg, `${design.mapId}Map-overlay.svg`), Art.buildOverlaySvg({ design, result }));

    console.log(`✔ ${design.mapId}: ${provinces.length} provincias, ${countries.length} países, ${result.connectionCount} conexiones ` +
        `(${result.seaLinks.length} por mar), holgura mín. de etiqueta ${Math.min(...provinces.map(p => p.labelClearancePx))} px, ` +
        `área mín. ${Math.min(...provinces.map(p => p.areaPx))} px².`);
    return { geometry, world, scenario };
}

if (require.main === module) {
    const wanted = process.argv.slice(2);
    const ids = wanted.length ? wanted : Object.keys(DESIGNS);
    for (const id of ids) {
        if (!DESIGNS[id]) throw new Error(`Mapa desconocido: ${id}. Disponibles: ${Object.keys(DESIGNS).join(', ')}`);
        build(DESIGNS[id]);
    }
}

module.exports = { DESIGNS, build };
