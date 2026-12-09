'use strict';

// Validación de un escenario cartográfico de Guerra 7 (geometría + modelo
// político + situación inicial). Sin E/S: la usan el registro de mapas al
// arrancar, la herramienta scripts/guerra7/validate-map.js y los tests.
//
// validateMapBundle(bundle, expectations) → { ok, errors, warnings, stats }
//
// expectations admite:
//   provinceCount, countryCount, playableCountryCount, neutralCountryCount,
//   provincesPerPlayable, provincesPerNeutral, connectionCount,
//   strictGeometry      (fronteras compartidas exactas, sin solapes),
//   palette             ({ minDeltaE, maxLightness, minBorderContrast })

// ---------------------------------------------------------------------------
// Color
// ---------------------------------------------------------------------------

const HEX = /^#[0-9a-f]{6}$/i;

function hexToRgb(hex) {
    return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

function srgbToLinear(channel) {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex) {
    const [r, g, b] = hexToRgb(hex).map(srgbToLinear);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
    const la = relativeLuminance(a);
    const lb = relativeLuminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function hexToLab(hex) {
    const [r, g, b] = hexToRgb(hex).map(srgbToLinear);
    const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
    const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
    const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
    const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

// Diferencia de color CIEDE2000.
function deltaE2000(hexA, hexB) {
    const [L1, a1, b1] = hexToLab(hexA);
    const [L2, a2, b2] = hexToLab(hexB);
    const rad = Math.PI / 180;
    const C1 = Math.hypot(a1, b1);
    const C2 = Math.hypot(a2, b2);
    const Cb = (C1 + C2) / 2;
    const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
    const ap1 = (1 + G) * a1;
    const ap2 = (1 + G) * a2;
    const Cp1 = Math.hypot(ap1, b1);
    const Cp2 = Math.hypot(ap2, b2);
    const hue = (x, y) => {
        const h = Math.atan2(y, x) / rad;
        return h < 0 ? h + 360 : h;
    };
    const h1 = hue(ap1, b1);
    const h2 = hue(ap2, b2);
    const dL = L2 - L1;
    const dC = Cp2 - Cp1;
    let dh = h2 - h1;
    if (Cp1 * Cp2 === 0) dh = 0;
    else if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
    const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh / 2) * rad);
    const Lb = (L1 + L2) / 2;
    const Cpb = (Cp1 + Cp2) / 2;
    let hb = h1 + h2;
    if (Cp1 * Cp2 !== 0) {
        hb = Math.abs(h1 - h2) > 180 ? (h1 + h2 + 360) / 2 : (h1 + h2) / 2;
    }
    const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) +
        0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
    const dTheta = 30 * Math.exp(-(((hb - 275) / 25) ** 2));
    const RC = 2 * Math.sqrt(Cpb ** 7 / (Cpb ** 7 + 25 ** 7));
    const SL = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
    const SC = 1 + 0.045 * Cpb;
    const SH = 1 + 0.015 * Cpb * T;
    const RT = -Math.sin(2 * dTheta * rad) * RC;
    return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

// ---------------------------------------------------------------------------
// Geometría
// ---------------------------------------------------------------------------

function orient(ax, ay, bx, by, cx, cy) {
    const v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    return v > 1e-14 ? 1 : v < -1e-14 ? -1 : 0;
}

// Cruce propio (no cuenta tocarse en un extremo ni solaparse colineales).
function segmentsCross(p1, p2, p3, p4) {
    const o1 = orient(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
    const o2 = orient(p1[0], p1[1], p2[0], p2[1], p4[0], p4[1]);
    const o3 = orient(p3[0], p3[1], p4[0], p4[1], p1[0], p1[1]);
    const o4 = orient(p3[0], p3[1], p4[0], p4[1], p2[0], p2[1]);
    return o1 * o2 < 0 && o3 * o4 < 0;
}

function pointInPolygon(x, y, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, yi] = polygon[i];
        const [xj, yj] = polygon[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

function polygonArea(polygon) {
    let area = 0;
    for (let i = 0; i < polygon.length; i++) {
        const [x1, y1] = polygon[i];
        const [x2, y2] = polygon[(i + 1) % polygon.length];
        area += x1 * y2 - x2 * y1;
    }
    return Math.abs(area / 2);
}

function boundsOf(polygon) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of polygon) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
    }
    return { minX, minY, maxX, maxY };
}

function segmentsOf(polygon) {
    return polygon.map((p, i) => [p, polygon[(i + 1) % polygon.length]]);
}

const segmentKey = (a, b) => {
    const ka = `${a[0]},${a[1]}`;
    const kb = `${b[0]},${b[1]}`;
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
};

// Fronteras compartidas exactas: segmentos idénticos en dos polígonos.
function sharedBorderLengths(provinces) {
    const owners = new Map();
    for (const province of provinces) {
        for (const [a, b] of segmentsOf(province.polygon)) {
            const key = segmentKey(a, b);
            if (!owners.has(key)) owners.set(key, { length: Math.hypot(b[0] - a[0], b[1] - a[1]), ids: [] });
            owners.get(key).ids.push(province.id);
        }
    }
    const shared = new Map();
    for (const { length, ids } of owners.values()) {
        if (ids.length < 2) continue;
        if (ids.length > 2 || ids[0] === ids[1]) {
            shared.set('__invalid__', (shared.get('__invalid__') || 0) + 1);
            continue;
        }
        const key = [...ids].sort().join('|');
        shared.set(key, (shared.get(key) || 0) + length);
    }
    return shared;
}

function findCrossings(provinces) {
    const items = provinces.map(province => ({
        id: province.id,
        bounds: boundsOf(province.polygon),
        segments: segmentsOf(province.polygon)
    }));
    const crossings = [];

    // Autointersecciones.
    for (const item of items) {
        const segs = item.segments;
        for (let i = 0; i < segs.length && crossings.length < 20; i++) {
            for (let j = i + 2; j < segs.length; j++) {
                if (i === 0 && j === segs.length - 1) continue;
                if (segmentsCross(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) {
                    crossings.push(`${item.id} se corta a sí misma`);
                    break;
                }
            }
        }
    }

    // Cruces entre provincias distintas.
    for (let a = 0; a < items.length; a++) {
        for (let b = a + 1; b < items.length; b++) {
            const A = items[a];
            const B = items[b];
            if (A.bounds.maxX < B.bounds.minX || B.bounds.maxX < A.bounds.minX ||
                A.bounds.maxY < B.bounds.minY || B.bounds.maxY < A.bounds.minY) continue;
            let found = false;
            for (const [p1, p2] of A.segments) {
                if (Math.max(p1[0], p2[0]) < B.bounds.minX || Math.min(p1[0], p2[0]) > B.bounds.maxX ||
                    Math.max(p1[1], p2[1]) < B.bounds.minY || Math.min(p1[1], p2[1]) > B.bounds.maxY) continue;
                for (const [p3, p4] of B.segments) {
                    if (segmentsCross(p1, p2, p3, p4)) {
                        found = true;
                        break;
                    }
                }
                if (found) break;
            }
            if (found) crossings.push(`${A.id} se cruza con ${B.id}`);
        }
    }
    return crossings;
}

// Muestreo regular: ningún punto puede caer en dos provincias.
function findOverlaps(provinces, resolution = 280) {
    const items = provinces.map(p => ({ id: p.id, polygon: p.polygon, bounds: boundsOf(p.polygon) }));
    const overlaps = new Set();
    let covered = 0;
    for (let gy = 0; gy < resolution; gy++) {
        const y = (gy + 0.5) / resolution;
        for (let gx = 0; gx < resolution; gx++) {
            const x = (gx + 0.5) / resolution;
            const hits = [];
            for (const item of items) {
                const bb = item.bounds;
                if (x < bb.minX || x > bb.maxX || y < bb.minY || y > bb.maxY) continue;
                if (pointInPolygon(x, y, item.polygon)) hits.push(item.id);
            }
            if (hits.length > 0) covered++;
            if (hits.length > 1) overlaps.add(hits.sort().join(' / '));
        }
    }
    return { overlaps: [...overlaps], coveredSamples: covered };
}

// ---------------------------------------------------------------------------
// Grafo
// ---------------------------------------------------------------------------

function isConnected(ids, neighborsOf) {
    if (ids.length === 0) return true;
    const allowed = new Set(ids);
    const seen = new Set([ids[0]]);
    const queue = [ids[0]];
    while (queue.length) {
        const current = queue.shift();
        for (const next of neighborsOf(current)) {
            if (allowed.has(next) && !seen.has(next)) {
                seen.add(next);
                queue.push(next);
            }
        }
    }
    return seen.size === allowed.size;
}

// ---------------------------------------------------------------------------
// Validación completa
// ---------------------------------------------------------------------------

function validateMapBundle(bundle, expectations = {}) {
    const errors = [];
    const warnings = [];
    const fail = message => errors.push(message);
    const { geometry, world, scenario } = bundle || {};

    if (!geometry || !Array.isArray(geometry.provinces)) fail('La geometría no contiene provincias.');
    if (!world || !Array.isArray(world.countries)) fail('El modelo político no contiene países.');
    if (!scenario || !Array.isArray(scenario.countryStates) || !Array.isArray(scenario.provinceStates)) {
        fail('El escenario no contiene países y provincias.');
    }
    if (errors.length) return { ok: false, errors, warnings, stats: {} };

    const provinces = geometry.provinces;
    const countries = world.countries;
    const playable = countries.filter(c => c.type === 'player');
    const neutral = countries.filter(c => c.type === 'neutral');

    if (geometry.mapId !== world.mapId || world.mapId !== scenario.mapId) {
        fail(`mapId incoherente: ${geometry.mapId} / ${world.mapId} / ${scenario.mapId}.`);
    }

    // Recuentos.
    const expectCount = (label, actual, expected) => {
        if (expected !== undefined && actual !== expected) fail(`${label}: ${actual} (se esperaban ${expected}).`);
    };
    expectCount('Provincias', provinces.length, expectations.provinceCount);
    expectCount('provinceCount de la geometría', geometry.provinceCount, provinces.length);
    expectCount('Países', countries.length, expectations.countryCount);
    expectCount('Países elegibles', playable.length, expectations.playableCountryCount);
    expectCount('Países neutrales', neutral.length, expectations.neutralCountryCount);
    expectCount('Países del escenario', scenario.countryStates.length, countries.length);
    expectCount('Provincias del escenario', scenario.provinceStates.length, provinces.length);

    if (countries.some(c => !['player', 'neutral'].includes(c.type))) fail('Hay países con un tipo desconocido.');

    if (expectations.provincesPerPlayable !== undefined) {
        for (const country of playable) {
            expectCount(`Provincias de ${country.displayName}`, country.provinceIds.length, expectations.provincesPerPlayable);
        }
    }
    if (expectations.provincesPerNeutral !== undefined) {
        for (const country of neutral) {
            expectCount(`Provincias de ${country.displayName}`, country.provinceIds.length, expectations.provincesPerNeutral);
        }
    }

    // Suma explícita: elegibles × provincias + neutrales × provincias = total.
    const playableProvinceTotal = playable.reduce((sum, c) => sum + c.provinceIds.length, 0);
    const neutralProvinceTotal = neutral.reduce((sum, c) => sum + c.provinceIds.length, 0);
    if (playableProvinceTotal + neutralProvinceTotal !== provinces.length) {
        fail(`La suma de provincias por país (${playableProvinceTotal} + ${neutralProvinceTotal}) no coincide con ${provinces.length}.`);
    }
    if (expectations.provincesPerPlayable !== undefined && expectations.provincesPerNeutral !== undefined &&
        expectations.playableCountryCount !== undefined && expectations.neutralCountryCount !== undefined) {
        const formula = expectations.playableCountryCount * expectations.provincesPerPlayable +
            expectations.neutralCountryCount * expectations.provincesPerNeutral;
        if (formula !== expectations.provinceCount) {
            fail(`La fórmula del diseño da ${formula} provincias, no ${expectations.provinceCount}.`);
        }
    }

    // Identificadores y nombres únicos.
    const provinceById = new Map();
    for (const province of provinces) {
        if (typeof province.id !== 'string' || !province.id) fail('Provincia sin identificador.');
        else if (provinceById.has(province.id)) fail(`Provincia duplicada: ${province.id}.`);
        provinceById.set(province.id, province);
        if (typeof province.name !== 'string' || !province.name.trim()) fail(`${province.id} no tiene nombre.`);
    }
    const names = provinces.map(p => String(p.name).toLocaleLowerCase('es'));
    if (new Set(names).size !== names.length) fail('Hay nombres de provincia repetidos.');

    const countryIds = new Set();
    for (const country of countries) {
        if (countryIds.has(country.id)) fail(`País duplicado: ${country.id}.`);
        countryIds.add(country.id);
    }
    const countryNames = countries.map(c => String(c.formalName).toLocaleLowerCase('es'));
    if (new Set(countryNames).size !== countryNames.length) fail('Hay nombres de país repetidos.');

    // Pertenencia: cada provincia en exactamente un país, el suyo.
    const ownerOf = new Map();
    for (const country of countries) {
        if (!Array.isArray(country.provinceIds)) {
            fail(`${country.id} no tiene provincias.`);
            continue;
        }
        if (country.provinceCount !== undefined && country.provinceCount !== country.provinceIds.length) {
            fail(`provinceCount de ${country.id} no coincide.`);
        }
        for (const id of country.provinceIds) {
            if (!provinceById.has(id)) fail(`${country.id} referencia una provincia inexistente: ${id}.`);
            if (ownerOf.has(id)) fail(`${id} pertenece a dos países (${ownerOf.get(id)} y ${country.id}).`);
            ownerOf.set(id, country.id);
        }
    }
    for (const province of provinces) {
        if (ownerOf.get(province.id) !== province.zoneId) {
            fail(`${province.id} no pertenece al país indicado (${province.zoneId}).`);
        }
        const country = countries.find(c => c.id === province.zoneId);
        if (country && Boolean(province.neutral) !== (country.type === 'neutral') && province.neutral !== undefined) {
            fail(`${province.id}: la marca de neutralidad no coincide con su país.`);
        }
    }

    // Capitales: una por país y dentro de su territorio.
    const capitals = provinces.filter(p => p.capital === true);
    expectCount('Capitales', capitals.length, countries.length);
    for (const country of countries) {
        const own = capitals.filter(p => p.zoneId === country.id);
        if (own.length !== 1) fail(`${country.displayName} tiene ${own.length} capitales.`);
        if (!country.provinceIds.includes(country.capitalProvinceId)) {
            fail(`La capital de ${country.displayName} está fuera de su territorio.`);
        }
        if (own[0] && own[0].id !== country.capitalProvinceId) {
            fail(`La capital marcada de ${country.displayName} no coincide con capitalProvinceId.`);
        }
        const state = scenario.countryStates.find(s => s.countryId === country.id);
        if (!state) {
            fail(`El escenario no incluye ${country.id}.`);
        } else {
            if (state.capitalProvinceId !== country.capitalProvinceId) fail(`Capital distinta en escenario y mundo: ${country.id}.`);
            if (state.type !== country.type) fail(`Tipo distinto en escenario y mundo: ${country.id}.`);
            if ([...state.provinceIds].sort().join() !== [...country.provinceIds].sort().join()) {
                fail(`Provincias distintas en escenario y mundo: ${country.id}.`);
            }
        }
    }

    // Situación inicial.
    for (const state of scenario.provinceStates) {
        const province = provinceById.get(state.provinceId);
        if (!province) {
            fail(`El escenario referencia una provincia inexistente: ${state.provinceId}.`);
            continue;
        }
        if (state.homeCountryId !== province.zoneId || state.initialControllerCountryId !== province.zoneId) {
            fail(`Situación inicial incoherente en ${province.id}.`);
        }
        if (Boolean(state.capital) !== Boolean(province.capital)) fail(`Capital incoherente en ${province.id}.`);
    }

    // Vecinos.
    const neighborsOf = id => provinceById.get(id)?.neighbors || [];
    const connections = new Set();
    for (const province of provinces) {
        if (!Array.isArray(province.neighbors)) {
            fail(`${province.id} no tiene vecinos.`);
            continue;
        }
        if (province.neighbors.length === 0) fail(`${province.id} está aislada.`);
        if (new Set(province.neighbors).size !== province.neighbors.length) fail(`Vecinos duplicados en ${province.id}.`);
        for (const other of province.neighbors) {
            if (other === province.id) fail(`${province.id} es vecina de sí misma.`);
            else if (!provinceById.has(other)) fail(`${province.id} tiene un vecino inexistente: ${other}.`);
            else if (!neighborsOf(other).includes(province.id)) fail(`Conexión no recíproca: ${province.id} → ${other}.`);
            connections.add([province.id, other].sort().join('|'));
        }
    }
    expectCount('Conexiones entre provincias', connections.size, expectations.connectionCount);
    if (geometry.topology?.connectionCount !== undefined && geometry.topology.connectionCount !== connections.size) {
        fail('topology.connectionCount no coincide con los vecinos.');
    }

    // Conectividad.
    const allIds = provinces.map(p => p.id);
    if (!isConnected(allIds, neighborsOf)) fail('El escenario no está conectado globalmente.');
    for (const country of countries) {
        if (!isConnected(country.provinceIds, neighborsOf)) {
            fail(`${country.displayName} no forma un territorio conectado.`);
        }
    }

    // Conexiones entre países (scenario.countryConnections).
    const countryPairs = new Set();
    for (const key of connections) {
        const [a, b] = key.split('|');
        const ca = ownerOf.get(a);
        const cb = ownerOf.get(b);
        if (ca && cb && ca !== cb) countryPairs.add([ca, cb].sort().join('|'));
    }
    if (Array.isArray(scenario.countryConnections)) {
        const declared = new Set(scenario.countryConnections.map(c => [c.countryA, c.countryB].sort().join('|')));
        for (const pair of countryPairs) if (!declared.has(pair)) fail(`Falta la conexión entre países ${pair}.`);
        for (const pair of declared) if (!countryPairs.has(pair)) fail(`Conexión entre países sin frontera: ${pair}.`);
        for (const connection of scenario.countryConnections) {
            const a = provinceById.get(connection.provinceAId);
            const b = provinceById.get(connection.provinceBId);
            if (!a || !b || !a.neighbors.includes(b.id)) {
                fail(`La conexión ${connection.countryA}–${connection.countryB} no usa provincias vecinas.`);
            }
        }
    }

    // Geometría estricta.
    const stats = {
        provinceCount: provinces.length,
        countryCount: countries.length,
        playableCountryCount: playable.length,
        neutralCountryCount: neutral.length,
        playableProvinceCount: playableProvinceTotal,
        neutralProvinceCount: neutralProvinceTotal,
        capitalCount: capitals.length,
        provinceConnectionCount: connections.size,
        countryConnectionCount: countryPairs.size
    };

    for (const province of provinces) {
        if (!Array.isArray(province.polygon) || province.polygon.length < 3) {
            fail(`${province.id} no tiene un polígono válido.`);
        } else if (province.polygon.some(p => !Array.isArray(p) || p.length !== 2 ||
            !p.every(v => Number.isFinite(v) && v >= 0 && v <= 1))) {
            fail(`${province.id} tiene coordenadas fuera del rango normalizado.`);
        }
    }

    if (expectations.strictGeometry && errors.length === 0) {
        const shared = sharedBorderLengths(provinces);
        if (shared.has('__invalid__')) fail('Hay segmentos compartidos por más de dos provincias.');
        const size = geometry.image?.width || 1;
        const minimum = (geometry.topology?.minimumSharedBorderPx || 1) / size;
        for (const [key, length] of shared) {
            if (key === '__invalid__') continue;
            const [a, b] = key.split('|');
            if (length < minimum) fail(`Frontera demasiado corta entre ${a} y ${b}.`);
            if (!neighborsOf(a).includes(b)) fail(`${a} y ${b} comparten frontera pero no son vecinas.`);
        }
        for (const key of connections) {
            if (!shared.has(key)) fail(`${key.replace('|', ' y ')} son vecinas sin frontera común.`);
        }

        const crossings = findCrossings(provinces);
        for (const crossing of crossings) fail(`Geometría inválida: ${crossing}.`);

        const { overlaps, coveredSamples } = findOverlaps(provinces);
        for (const overlap of overlaps) fail(`Provincias superpuestas: ${overlap}.`);
        stats.coveredSamples = coveredSamples;

        for (const province of provinces) {
            const area = polygonArea(province.polygon);
            if (area < 0.004) warnings.push(`${province.id} es muy pequeña (${area.toFixed(4)}).`);
            if (!province.labelPoint || !pointInPolygon(province.labelPoint[0], province.labelPoint[1], province.polygon)) {
                fail(`El punto de etiqueta de ${province.id} está fuera de la provincia.`);
            }
        }

        if (geometry.crater) {
            const crater = geometry.crater.polygon;
            if (!Array.isArray(crater) || crater.length < 3) {
                fail('Falta el contorno del cráter.');
            } else {
                const [cx, cy] = geometry.crater.center;
                if (!pointInPolygon(cx, cy, crater)) fail('El centro del cráter no está dentro de su contorno.');
                const r = geometry.crater.radius * 0.9;
                for (let i = 0; i < 24; i++) {
                    for (const t of [0, 0.5, 0.9]) {
                        const a = (i / 24) * Math.PI * 2;
                        const x = cx + r * t * Math.cos(a);
                        const y = cy + r * t * Math.sin(a);
                        const hit = provinces.find(p => pointInPolygon(x, y, p.polygon));
                        if (hit) fail(`${hit.id} invade el cráter.`);
                    }
                }
                if (provinces.some(p => /cr[aá]ter/i.test(p.name))) fail('El cráter no debe ser una provincia.');
            }
        }
    }

    // Paleta.
    const colors = countries.map(c => c.color);
    for (const country of countries) {
        if (typeof country.color !== 'string' || !HEX.test(country.color)) fail(`Color no válido en ${country.id}.`);
    }
    if (new Set(colors.map(c => String(c).toLowerCase())).size !== colors.length) fail('Hay colores de país repetidos.');

    if (expectations.palette && colors.every(c => HEX.test(c))) {
        const { minDeltaE = 0, maxLightness = 100, minBorderContrast = 0 } = expectations.palette;
        const border = geometry.style?.borderColor;
        let minimum = Infinity;
        let closest = null;
        for (let i = 0; i < countries.length; i++) {
            for (let j = i + 1; j < countries.length; j++) {
                const d = deltaE2000(countries[i].color, countries[j].color);
                if (d < minimum) {
                    minimum = d;
                    closest = `${countries[i].displayName}/${countries[j].displayName}`;
                }
            }
            const lightness = hexToLab(countries[i].color)[0];
            if (lightness > maxLightness) fail(`${countries[i].displayName} no es un tono oscuro (L* ${lightness.toFixed(1)}).`);
            if (border && contrastRatio(countries[i].color, border) < minBorderContrast) {
                fail(`Poco contraste entre ${countries[i].displayName} y la frontera.`);
            }
        }
        if (minimum < minDeltaE) fail(`Colores demasiado parecidos: ${closest} (ΔE00 ${minimum.toFixed(1)}).`);
        stats.minColorDeltaE = Math.round(minimum * 10) / 10;
        stats.closestColors = closest;
    }

    return { ok: errors.length === 0, errors, warnings, stats };
}

module.exports = {
    validateMapBundle,
    deltaE2000,
    contrastRatio,
    hexToLab,
    relativeLuminance,
    pointInPolygon,
    sharedBorderLengths,
    findCrossings,
    findOverlaps
};
