'use strict';

// Mapas generados de Guerra 7 (scripts/guerra7/maps/): España peninsular
// (10 jugadores) y el Archipiélago de las Mil Mareas.
// Estructura política, geometría estricta, enlaces marítimos, conectividad,
// arte SVG y reproducibilidad.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const readJson = file => JSON.parse(read(file));

const Validation = require('../lib/guerra7/mapValidation');
const MapRegistry = require('../lib/guerra7/mapRegistry');

const GENERATED = {
    iberia: { provinces: 47, countries: 12, playable: 10, neutral: 2, maxHumanPlayers: 10, seaLinks: 0 },
    mareas: { provinces: 28, countries: 8, playable: 6, neutral: 2, maxHumanPlayers: 6, seaLinks: 12 }
};

const bundle = id => ({
    geometry: readJson(`data/guerra7/${id}/geometry.json`),
    world: readJson(`data/guerra7/${id}/world.json`),
    scenario: readJson(`data/guerra7/${id}/scenario.json`)
});

function reachable(startId, byId, allowed) {
    const seen = new Set([startId]);
    const queue = [startId];
    while (queue.length) {
        const id = queue.shift();
        for (const next of byId.get(id).neighbors) {
            if (!seen.has(next) && (!allowed || allowed.has(next))) {
                seen.add(next);
                queue.push(next);
            }
        }
    }
    return seen;
}

test('mapas generados: registrados tras el volcánico, que sigue siendo el predeterminado', () => {
    assert.deepEqual(MapRegistry.MAP_IDS, ['volcanic', 'iberia', 'mareas']);
    assert.equal(MapRegistry.DEFAULT_MAP_ID, 'volcanic');
    const options = MapRegistry.listMapOptions();
    for (const [id, expected] of Object.entries(GENERATED)) {
        const option = options.find(o => o.id === id);
        assert.equal(option.maxHumanPlayers, expected.maxHumanPlayers, id);
        assert.equal(option.provinceCount, expected.provinces, id);
        assert.equal(option.isDefault, false);
    }
    assert.equal(MapRegistry.getMap('iberia').maxHumanPlayers, 10);
});

for (const [id, expected] of Object.entries(GENERATED)) {
    test(`${id}: cumple sus expectativas con geometría estricta y paleta`, () => {
        const { geometry, world, scenario } = bundle(id);
        const report = Validation.validateMapBundle(
            { geometry, world, scenario },
            MapRegistry.MAP_DEFINITIONS[id].expectations
        );
        assert.deepEqual(report.errors, []);
        assert.equal(report.stats.provinceCount, expected.provinces);
        assert.equal(report.stats.countryCount, expected.countries);
        assert.equal(report.stats.playableCountryCount, expected.playable);
        assert.equal(report.stats.neutralCountryCount, expected.neutral);
        assert.equal(report.stats.capitalCount, expected.countries);
        assert.equal(scenario.maxHumanPlayers, expected.maxHumanPlayers);
        assert.equal(world.metadata.maxHumanPlayers, expected.maxHumanPlayers);
        assert.ok(expected.playable >= expected.maxHumanPlayers, 'cada humano necesita una nación elegible');
    });

    test(`${id}: un solo territorio conexo y cada país unido por dentro`, () => {
        const { geometry, world } = bundle(id);
        const byId = new Map(geometry.provinces.map(p => [p.id, p]));

        assert.equal(reachable(geometry.provinces[0].id, byId).size, geometry.provinces.length);

        for (const country of world.countries) {
            const own = new Set(country.provinceIds);
            assert.equal(reachable(country.provinceIds[0], byId, own).size, own.size, `${country.displayName} partido`);
            assert.ok(country.diplomacy.connectedCountryIds.length > 0, `${country.displayName} sin vecinos`);
        }

        for (const province of geometry.provinces) {
            for (const other of province.neighbors) {
                assert.ok(byId.get(other).neighbors.includes(province.id), `${province.id} ↔ ${other}`);
            }
        }
        assert.equal(new Set(geometry.provinces.map(p => p.name.toLowerCase())).size, geometry.provinces.length);
    });

    test(`${id}: enlaces marítimos declarados, recíprocos y sin frontera terrestre`, () => {
        const { geometry } = bundle(id);
        const links = geometry.seaLinks || [];
        assert.equal(links.length, expected.seaLinks);
        assert.equal(geometry.topology.seaLinkCount, expected.seaLinks);

        const byId = new Map(geometry.provinces.map(p => [p.id, p]));
        const shared = Validation.sharedBorderLengths(geometry.provinces);
        for (const link of links) {
            assert.ok(['estrecho', 'puente', 'ferry'].includes(link.kind), link.kind);
            assert.ok(byId.get(link.a).neighbors.includes(link.b));
            assert.ok(byId.get(link.b).neighbors.includes(link.a));
            assert.ok(!shared.has([link.a, link.b].sort().join('|')), `${link.a}–${link.b} ya comparten frontera`);
        }
    });

    test(`${id}: el arte SVG existe, es vectorial y coincide con la geometría`, () => {
        const { geometry } = bundle(id);
        assert.equal(geometry.image.file, `${id}Map.svg`);
        assert.equal(geometry.overlay.file, `${id}Map-overlay.svg`);
        assert.equal(geometry.style.vector, true);
        assert.match(geometry.style.borderColor, /^#[0-9a-f]{6}$/i);

        for (const file of [geometry.image.file, geometry.overlay.file]) {
            const svg = read(`public/img/games/${file}`);
            assert.match(svg, /^<\?xml[^>]+\?>\s*<!--[^>]*-->\s*<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1400 1400"/);
            assert.match(svg, /<\/svg>\s*$/);
            assert.doesNotMatch(svg, /NaN|undefined|<script/i);
        }
    });
}

test('iberia: España peninsular con sus 47 provincias, 10 regiones elegibles y Madrid neutral', () => {
    const { geometry, world } = bundle('iberia');
    const names = new Set(geometry.provinces.map(p => p.name));
    for (const name of ['Madrid', 'Barcelona', 'Sevilla', 'A Coruña', 'Zaragoza', 'Valencia', 'Badajoz', 'Murcia', 'Girona', 'Cádiz']) {
        assert.ok(names.has(name), name);
    }
    for (const name of ['Baleares', 'Las Palmas', 'Santa Cruz de Tenerife', 'Ceuta', 'Melilla']) {
        assert.ok(!names.has(name), `${name} no es peninsular`);
    }
    const playable = world.countries.filter(c => c.type === 'player');
    assert.ok(playable.every(c => c.provinceCount === 4));
    const madrid = geometry.provinces.find(p => p.name === 'Madrid');
    assert.equal(madrid.neutral, true);
    assert.equal(madrid.capital, true);

    // Orientación: Galicia al noroeste, Cataluña al noreste, Cádiz al sur.
    const at = name => geometry.provinces.find(p => p.name === name).centroid;
    assert.ok(at('A Coruña')[0] < 0.2 && at('A Coruña')[1] < 0.3);
    assert.ok(at('Girona')[0] > 0.8 && at('Girona')[1] < 0.35);
    assert.ok(at('Cádiz')[1] > 0.75);
});

test('mareas: cada isla es un país y solo se sale de ella por los estrechos', () => {
    const { geometry, world } = bundle('mareas');
    const owner = new Map(world.countries.flatMap(c => c.provinceIds.map(id => [id, c.id])));
    const shared = Validation.sharedBorderLengths(geometry.provinces);
    for (const key of shared.keys()) {
        const [a, b] = key.split('|');
        assert.equal(owner.get(a), owner.get(b), `islas distintas no comparten frontera (${key})`);
    }
    for (const link of geometry.seaLinks) assert.notEqual(owner.get(link.a), owner.get(link.b));
});

test('cliente: los mapas vectoriales usan el estilo oscuro con su color de frontera', () => {
    const source = read('public/js/guerra7.js');
    assert.match(source, /style\?\.vector === true/);
    assert.match(source, /--g7-map-border/);
    assert.match(read('public/css/guerra7.css'), /stroke: var\(--g7-map-border, #e8d5a6\)/);
});

test('generador: reproducible byte a byte (Archipiélago)', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'g7-maps-'));
    try {
        execFileSync(process.execPath, [path.join(root, 'scripts/guerra7/maps/generate.js'), 'mareas'], {
            env: { ...process.env, GUERRA7_MAPS_OUT: out },
            stdio: 'ignore',
            timeout: 120000
        });
        for (const id of ['mareas']) {
            for (const file of ['geometry.json', 'world.json', 'scenario.json']) {
                assert.equal(
                    fs.readFileSync(path.join(out, 'data/guerra7', id, file), 'utf8'),
                    read(`data/guerra7/${id}/${file}`),
                    `${id}/${file}`
                );
            }
            for (const file of [`${id}Map.svg`, `${id}Map-overlay.svg`]) {
                assert.equal(fs.readFileSync(path.join(out, 'public/img/games', file), 'utf8'), read(`public/img/games/${file}`), file);
            }
        }
    } finally {
        fs.rmSync(out, { recursive: true, force: true });
    }
});
