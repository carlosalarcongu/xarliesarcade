'use strict';

// Escenario «El Cráter» (mapa en X, 40 provincias): estructura política,
// capitales, paleta, geometría, adyacencias, arte SVG y reproducibilidad.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const readJson = file => JSON.parse(read(file));

const geometry = readJson('data/guerra7/crater/geometry.json');
const world = readJson('data/guerra7/crater/world.json');
const scenario = readJson('data/guerra7/crater/scenario.json');
const design = require('../scripts/guerra7/crater-map/design');
const Validation = require('../lib/guerra7/mapValidation');
const MapRegistry = require('../lib/guerra7/mapRegistry');

const provinces = geometry.provinces;
const byId = new Map(provinces.map(p => [p.id, p]));
const playable = world.countries.filter(c => c.type === 'player');
const neutral = world.countries.filter(c => c.type === 'neutral');

test('Cráter: exactamente 40 provincias, 12 países, 8 elegibles y 4 neutrales', () => {
    assert.equal(provinces.length, 40);
    assert.equal(geometry.provinceCount, 40);
    assert.equal(world.countries.length, 12);
    assert.equal(scenario.countryStates.length, 12);
    assert.equal(playable.length, 8);
    assert.equal(neutral.length, 4);
    assert.equal(scenario.provinceStates.length, 40);
});

test('Cráter: 8 × 4 + 4 × 2 = 40', () => {
    for (const country of playable) assert.equal(country.provinceIds.length, 4, country.displayName);
    for (const country of neutral) assert.equal(country.provinceIds.length, 2, country.displayName);

    const playableProvinces = playable.reduce((sum, c) => sum + c.provinceIds.length, 0);
    const neutralProvinces = neutral.reduce((sum, c) => sum + c.provinceIds.length, 0);

    assert.equal(playableProvinces, 32);
    assert.equal(neutralProvinces, 8);
    assert.equal(8 * 4 + 4 * 2, 40);
    assert.equal(playable.length * 4 + neutral.length * 2, provinces.length);
    assert.equal(playableProvinces + neutralProvinces, provinces.length);
});

test('Cráter: sin provincias duplicadas ni compartidas entre países', () => {
    assert.equal(new Set(provinces.map(p => p.id)).size, 40);
    assert.equal(new Set(provinces.map(p => p.name.toLowerCase())).size, 40);

    const owner = new Map();
    for (const country of world.countries) {
        for (const id of country.provinceIds) {
            assert.ok(!owner.has(id), `${id} está en dos países`);
            assert.ok(byId.has(id), `${id} no existe`);
            owner.set(id, country.id);
        }
    }
    assert.equal(owner.size, 40);
    for (const province of provinces) assert.equal(owner.get(province.id), province.zoneId);
});

test('Cráter: doce capitales, una por país y dentro de su territorio', () => {
    const capitals = provinces.filter(p => p.capital);
    assert.equal(capitals.length, 12);

    for (const country of world.countries) {
        const own = capitals.filter(p => p.zoneId === country.id);
        assert.equal(own.length, 1, `${country.displayName} debe tener una capital`);
        assert.equal(own[0].id, country.capitalProvinceId);
        assert.ok(country.provinceIds.includes(country.capitalProvinceId));
        assert.equal(own[0].name, country.capitalProvinceName);

        const state = scenario.countryStates.find(s => s.countryId === country.id);
        assert.equal(state.capitalProvinceId, country.capitalProvinceId);
    }

    for (const state of scenario.provinceStates) {
        assert.equal(state.capital, byId.get(state.provinceId).capital);
    }
});

test('Cráter: las capitales salen de la semilla y son estables', () => {
    // Mismo sorteo que generate.js: mulberry32(fnv1a(capitalSeed)) en el
    // orden fijo de países y sobre sus provincias ordenadas por id.
    const fnv = text => {
        let h = 2166136261 >>> 0;
        for (const ch of text) {
            h ^= ch.codePointAt(0);
            h = Math.imul(h, 16777619);
        }
        return h >>> 0;
    };
    let a = fnv(design.capitalSeed);
    const next = () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    design.countries.forEach((country, index) => {
        const zone = `cr_zone_${String(index + 1).padStart(2, '0')}`;
        const ids = world.countries.find(c => c.id === zone).provinceIds.slice().sort();
        const expected = ids[Math.floor(next() * ids.length)];
        assert.equal(world.countries.find(c => c.id === zone).capitalProvinceId, expected, country.name);
    });
});

test('Cráter: los neutrales están junto al cráter y se identifican como tales', () => {
    const craterRadius = geometry.crater.radius;
    for (const country of neutral) {
        assert.equal(country.control.status, 'neutral');
        for (const id of country.provinceIds) {
            const province = byId.get(id);
            assert.equal(province.neutral, true);
            const [x, y] = province.centroid;
            assert.ok(Math.hypot(x - 0.5, y - 0.5) < craterRadius * 2.3, `${province.name} debe rodear el cráter`);
        }
    }
    for (const country of playable) {
        for (const id of country.provinceIds) assert.equal(byId.get(id).neutral, false);
    }
});

test('Cráter: cada brazo tiene dos países elegibles y un neutral (10 provincias)', () => {
    assert.equal(world.continent.arms.length, 4);
    for (const arm of world.continent.arms) {
        const countries = arm.countryIds.map(id => world.countries.find(c => c.id === id));
        assert.deepEqual(countries.map(c => c.type).sort(), ['neutral', 'player', 'player']);
        assert.equal(countries.reduce((sum, c) => sum + c.provinceCount, 0), 10);
    }
});

test('Cráter: doce colores oscuros, válidos y bien diferenciados', () => {
    const colors = world.countries.map(c => c.color);
    assert.equal(colors.length, 12);
    assert.ok(colors.every(c => /^#[0-9a-f]{6}$/i.test(c)));
    assert.equal(new Set(colors.map(c => c.toLowerCase())).size, 12);

    let min = Infinity;
    for (let i = 0; i < colors.length; i++) {
        for (let j = i + 1; j < colors.length; j++) {
            min = Math.min(min, Validation.deltaE2000(colors[i], colors[j]));
        }
        assert.ok(Validation.hexToLab(colors[i])[0] <= 50, `${colors[i]} debe ser oscuro`);
        assert.ok(
            Validation.contrastRatio(colors[i], geometry.style.borderColor) >= 3,
            `${colors[i]} necesita contraste con la frontera`
        );
    }
    assert.ok(min >= 15, `diferencia mínima ΔE00 ${min.toFixed(1)}`);

    // Las provincias de un país comparten su color de identidad.
    const design12 = new Map(design.countries.map(c => [c.name, c.color]));
    for (const country of world.countries) assert.equal(country.color, design12.get(country.displayName));
});

test('Cráter: conexiones válidas, recíprocas y países conectados', () => {
    const report = Validation.validateMapBundle(
        { geometry, world, scenario },
        MapRegistry.MAP_DEFINITIONS.crater.expectations
    );
    assert.deepEqual(report.errors, []);
    assert.equal(report.stats.provinceCount, 40);
    assert.equal(report.stats.capitalCount, 12);
    assert.equal(report.stats.playableProvinceCount, 32);
    assert.equal(report.stats.neutralProvinceCount, 8);

    for (const province of provinces) {
        assert.ok(province.neighbors.length > 0, `${province.name} aislada`);
        for (const other of province.neighbors) {
            assert.ok(byId.get(other).neighbors.includes(province.id), `${province.id} ↔ ${other}`);
        }
    }
});

test('Cráter: la tabla de adyacencias coincide con la geometría', () => {
    const shared = Validation.sharedBorderLengths(provinces);
    assert.ok(!shared.has('__invalid__'));
    const pairs = new Set();
    for (const p of provinces) for (const n of p.neighbors) pairs.add([p.id, n].sort().join('|'));
    assert.deepEqual([...shared.keys()].sort(), [...pairs].sort());
    assert.equal(pairs.size, geometry.topology.connectionCount);
});

test('Cráter: sin geometrías superpuestas ni autointersecciones', () => {
    assert.deepEqual(Validation.findCrossings(provinces), []);
    const { overlaps, coveredSamples } = Validation.findOverlaps(provinces, 220);
    assert.deepEqual(overlaps, []);
    assert.ok(coveredSamples > 0);
});

test('Cráter: el cráter no es provincia y no se cruza', () => {
    assert.ok(provinces.every(p => !/cr[aá]ter/i.test(p.name)));
    assert.ok(world.countries.every(c => !/cr[aá]ter/i.test(c.displayName)));
    assert.equal(scenario.rules.crater, 'decorative_impassable');

    // Ningún punto del interior del cráter pertenece a una provincia.
    const [cx, cy] = geometry.crater.center;
    for (let i = 0; i < 36; i++) {
        for (const t of [0, 0.3, 0.6, 0.85]) {
            const a = (i / 36) * Math.PI * 2;
            const x = cx + geometry.crater.radius * t * Math.cos(a);
            const y = cy + geometry.crater.radius * t * Math.sin(a);
            assert.ok(!provinces.some(p => Validation.pointInPolygon(x, y, p.polygon)));
        }
    }

    // Las conexiones no atraviesan el cráter: cada vecindad tiene frontera
    // común y ninguna une provincias de lados opuestos del anillo.
    for (const p of provinces) {
        for (const n of p.neighbors) {
            const q = byId.get(n);
            const angle = v => Math.atan2(v[1] - cy, v[0] - cx);
            let diff = Math.abs(angle(p.centroid) - angle(q.centroid));
            if (diff > Math.PI) diff = 2 * Math.PI - diff;
            const nearCrater = v => Math.hypot(v[0] - cx, v[1] - cy) < geometry.crater.radius * 2.2;
            if (nearCrater(p.centroid) && nearCrater(q.centroid)) {
                assert.ok(diff < Math.PI / 2, `${p.name}–${q.name} cruzaría el cráter`);
            }
        }
    }
});

test('Cráter: la geometría tiene silueta en X (cuatro brazos hacia las esquinas)', () => {
    const quadrant = ([x, y]) => (x < 0.5 ? 'W' : 'E') + (y < 0.5 ? 'N' : 'S');
    const far = provinces.filter(p => Math.hypot(p.centroid[0] - 0.5, p.centroid[1] - 0.5) > 0.3);
    const counts = {};
    for (const p of far) counts[quadrant(p.centroid)] = (counts[quadrant(p.centroid)] || 0) + 1;
    assert.deepEqual(Object.keys(counts).sort(), ['EN', 'ES', 'WN', 'WS']);

    // Las puntas de los brazos se acercan a las esquinas; los ejes centrales
    // (norte, sur, este, oeste) son mar a media distancia.
    for (const [x, y] of [[0.5, 0.15], [0.5, 0.85], [0.15, 0.5], [0.85, 0.5]]) {
        assert.ok(!provinces.some(p => Validation.pointInPolygon(x, y, p.polygon)), `(${x}, ${y}) debería ser mar`);
    }
    for (const [x, y] of [[0.18, 0.18], [0.82, 0.18], [0.18, 0.82], [0.82, 0.82]]) {
        assert.ok(provinces.some(p => Validation.pointInPolygon(x, y, p.polygon)), `(${x}, ${y}) debería ser tierra`);
    }
});

test('Cráter: el arte SVG se genera completo y la vista interactiva tiene las 40 provincias', () => {
    const backdrop = read('public/img/games/craterMap.svg');
    const overlay = read('public/img/games/craterMap-overlay.svg');
    const interactive = read('docs/guerra7/mapa-crater/crater-map-interactive.svg');

    for (const svg of [backdrop, overlay, interactive]) {
        assert.match(svg, /^<\?xml[^>]+\?>\s*<!--[^>]*-->\s*<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1400 1400"/);
        assert.match(svg, /<\/svg>\s*$/);
        assert.doesNotMatch(svg, /NaN|undefined/);
    }
    assert.match(backdrop, /id="crCrater"/);
    assert.match(backdrop, /url\(#crLava\)/);
    assert.match(overlay, /class="relief"/);

    const ids = [...interactive.matchAll(/<polygon class="prov[^"]*" data-id="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(ids.sort(), provinces.map(p => p.id).sort());
    assert.equal((interactive.match(/<g class="cap">/g) || []).length, 12);
    assert.equal(geometry.image.file, 'craterMap.svg');
    assert.equal(geometry.overlay.file, 'craterMap-overlay.svg');
});

test('Cráter: las etiquetas caben dentro de su provincia', () => {
    for (const p of provinces) {
        assert.ok(Validation.pointInPolygon(p.labelPoint[0], p.labelPoint[1], p.polygon), p.name);
        assert.ok(p.labelClearancePx >= 28, `${p.name}: holgura ${p.labelClearancePx}px`);
    }
});

test('Cráter: el mapa volcánico de 16 provincias no se ha tocado', () => {
    const hash = file => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
    // Huellas de los archivos del mapa volcánico antes de crear el Cráter
    // (iguales a las del commit 94902e1).
    const expected = {
        'volcanic_provinces.json': '1420c92ca5475991a2eda827ae91ccbbfe8d1e82e2cf1cacc41d82e2324796dc',
        'volcanic_provinces.svg': 'aafee36daf80ffb695dedd3d7cfdb7920c3f4adde470b026d1eeba2da82a768f',
        'guerra7_world.json': 'fee5f9c598d7f408d2d502d022ee715a1962f7ae34303e32092e9dffcfe1974b',
        'guerra7_scenario.json': '5125114e987fc2be899609fcef3aff41c6a44d6960ce3fbf0e1cdfc2819282fb',
        'public/img/games/volcanicMap.png': '667d1d7a2bcf0c3d1a072d4505101515df19e138bf63f369826831eea70b1695'
    };
    for (const [file, digest] of Object.entries(expected)) assert.equal(hash(file), digest, file);
    const volcanic = MapRegistry.getMap('volcanic');
    assert.equal(volcanic.provinces.length, 16);
    assert.equal(volcanic.nations.length, 6);
    assert.equal(volcanic.maxHumanPlayers, 4);
    assert.equal(MapRegistry.DEFAULT_MAP_ID, 'volcanic');
    assert.equal(readJson('guerra7_scenario.json').mapId, 'volcanic');
});

test('Cráter: el generador es reproducible (misma semilla, mismos archivos)', { timeout: 120000 }, () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'g7-crater-'));
    try {
        execFileSync(process.execPath, [path.join(root, 'scripts/guerra7/crater-map/generate.js')], {
            env: { ...process.env, GUERRA7_CRATER_OUT: out },
            stdio: 'pipe'
        });
        for (const file of [
            'data/guerra7/crater/geometry.json',
            'data/guerra7/crater/world.json',
            'data/guerra7/crater/scenario.json',
            'public/img/games/craterMap.svg',
            'public/img/games/craterMap-overlay.svg',
            'docs/guerra7/mapa-crater/crater-map-interactive.svg'
        ]) {
            assert.equal(fs.readFileSync(path.join(out, file), 'utf8'), read(file), `${file} cambió al regenerar`);
        }
    } finally {
        fs.rmSync(out, { recursive: true, force: true });
    }
});

test('Cráter: la validación detecta errores (comprobación negativa)', () => {
    const clone = value => JSON.parse(JSON.stringify(value));
    const expectations = MapRegistry.MAP_DEFINITIONS.crater.expectations;

    const twoCapitals = clone({ geometry, world, scenario });
    const extra = twoCapitals.geometry.provinces.find(p => p.zoneId === world.countries[0].id && !p.capital);
    extra.capital = true;
    assert.ok(Validation.validateMapBundle(twoCapitals, expectations).errors.some(e => /capitales/.test(e)));

    const oneWay = clone({ geometry, world, scenario });
    const [a] = oneWay.geometry.provinces;
    oneWay.geometry.provinces.find(p => p.id === a.neighbors[0]).neighbors =
        oneWay.geometry.provinces.find(p => p.id === a.neighbors[0]).neighbors.filter(id => id !== a.id);
    assert.ok(Validation.validateMapBundle(oneWay, expectations).errors.some(e => /recíproca/.test(e)));

    const similar = clone({ geometry, world, scenario });
    similar.world.countries[1].color = '#1D3F95';
    assert.ok(Validation.validateMapBundle(similar, expectations).errors.some(e => /parecidos/.test(e)));

    const overlap = clone({ geometry, world, scenario });
    overlap.geometry.provinces[0].polygon = overlap.geometry.provinces[0].polygon.map(([x, y]) => [
        Math.min(1, 0.5 + (x - 0.5) * 1.08), Math.min(1, 0.5 + (y - 0.5) * 1.08)
    ]);
    const overlapErrors = Validation.validateMapBundle(overlap, expectations).errors;
    assert.ok(overlapErrors.some(e => /superpuestas|se cruza/.test(e)), overlapErrors.join('\n'));
});
