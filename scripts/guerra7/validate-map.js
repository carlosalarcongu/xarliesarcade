#!/usr/bin/env node
'use strict';

// Valida los mapas registrados de Guerra 7.
//
//   node scripts/guerra7/validate-map.js          # todos
//   node scripts/guerra7/validate-map.js iberia   # uno
//
// Sale con código 1 si algún mapa no cumple sus expectativas.

const MapRegistry = require('../../lib/guerra7/mapRegistry');
const { validateMapBundle } = require('../../lib/guerra7/mapValidation');

const requested = process.argv.slice(2);
const ids = requested.length ? requested : MapRegistry.MAP_IDS;
let failed = false;

for (const id of ids) {
    if (!MapRegistry.isValidMapId(id)) {
        console.error(`✖ Mapa desconocido: ${id}`);
        failed = true;
        continue;
    }

    const map = MapRegistry.getMap(id);
    const expectations = MapRegistry.MAP_DEFINITIONS[id].expectations;
    const report = validateMapBundle(
        { geometry: map.geometry, world: map.world, scenario: map.scenario },
        expectations
    );
    const s = report.stats;

    console.log(`\n${report.ok ? '✔' : '✖'} ${map.name} (${id})`);
    console.log(`  Provincias: ${s.provinceCount} (elegibles ${s.playableProvinceCount}, neutrales ${s.neutralProvinceCount})`);
    console.log(`  Países: ${s.countryCount} (elegibles ${s.playableCountryCount}, neutrales ${s.neutralCountryCount}) · capitales: ${s.capitalCount}`);
    if (expectations.provincesPerPlayable !== undefined && expectations.provincesPerNeutral !== undefined) {
        const total = expectations.playableCountryCount * expectations.provincesPerPlayable +
            expectations.neutralCountryCount * expectations.provincesPerNeutral;
        console.log(`  Fórmula: ${expectations.playableCountryCount} × ${expectations.provincesPerPlayable} + ` +
            `${expectations.neutralCountryCount} × ${expectations.provincesPerNeutral} = ${total}`);
    }
    console.log(`  Conexiones: ${s.provinceConnectionCount} entre provincias, ${s.countryConnectionCount} entre países`);
    console.log(`  Jugadores humanos: hasta ${map.maxHumanPlayers}`);
    if (s.minColorDeltaE !== undefined) {
        console.log(`  Paleta: ΔE00 mínima ${s.minColorDeltaE} (${s.closestColors})`);
    }
    if (expectations.strictGeometry) {
        console.log('  Geometría: fronteras compartidas exactas, sin cruces ni solapes' +
            (report.ok ? ' ✔' : ''));
    }
    for (const warning of report.warnings) console.log(`  ⚠ ${warning}`);
    for (const error of report.errors) console.log(`  ✖ ${error}`);
    if (!report.ok) failed = true;
}

process.exit(failed ? 1 : 0);
