'use strict';

// Motor genérico de mapas de Guerra 7 (España, Archipiélago…), guiado por
// un diseño:
//
//   1. Raster: la tierra es la unión de los polígonos `land` del diseño (con
//      la costa deformada por ruido); los lagos son huecos infranqueables.
//   2. Cada píxel va al país de la semilla de provincia más cercana (en
//      coordenadas deformadas) y, dentro del país, a una provincia por
//      Voronoi (con relajación de Lloyd opcional).
//   3. Limpieza topológica: cada provincia en una pieza y sin contactos en
//      diagonal.
//   4. Vectorización: cada tramo de frontera entre dos etiquetas se suaviza
//      una sola vez y lo comparten las dos provincias (sin huecos ni solapes).
//
// Admite varias islas (cada una con su costa) y enlaces marítimos
// declarados (estrechos, puentes, transbordadores): son vecindades sin
// frontera terrestre que el validador acepta porque figuran en
// geometry.seaLinks.

const SEA = -1;
const LAKE = -2;
const UNASSIGNED = -9;

function hashString(text) {
    let h = 2166136261 >>> 0;
    for (const ch of String(text)) {
        h ^= ch.codePointAt(0);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function latticeValue(ix, iy, s) {
    let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return ((h >>> 0) / 4294967296) * 2 - 1;
}

function valueNoise(x, y, s) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = latticeValue(ix, iy, s);
    const b = latticeValue(ix + 1, iy, s);
    const c = latticeValue(ix, iy + 1, s);
    const d = latticeValue(ix + 1, iy + 1, s);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(x, y, s, octaves = 4) {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
        sum += amp * valueNoise(x * freq, y * freq, s + i * 1013);
        norm += amp;
        amp *= 0.5;
        freq *= 2.03;
    }
    return sum / norm;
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
    return area / 2;
}

function polygonCentroid(polygon) {
    let area = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < polygon.length; i++) {
        const [x1, y1] = polygon[i];
        const [x2, y2] = polygon[(i + 1) % polygon.length];
        const cross = x1 * y2 - x2 * y1;
        area += cross;
        cx += (x1 + x2) * cross;
        cy += (y1 + y2) * cross;
    }
    area /= 2;
    return [cx / (6 * area), cy / (6 * area)];
}

function polylineLength(points) {
    let length = 0;
    for (let i = 1; i < points.length; i++) {
        length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
    return length;
}

function simplifyDP(points, epsilon) {
    if (points.length <= 2) return points;
    const keep = new Uint8Array(points.length);
    keep[0] = 1;
    keep[points.length - 1] = 1;
    const stack = [[0, points.length - 1]];
    while (stack.length) {
        const [a, b] = stack.pop();
        const [ax, ay] = points[a];
        const [bx, by] = points[b];
        const len = Math.hypot(bx - ax, by - ay) || 1e-9;
        let maxD = -1;
        let index = -1;
        for (let i = a + 1; i < b; i++) {
            const d = Math.abs((bx - ax) * (ay - points[i][1]) - (ax - points[i][0]) * (by - ay)) / len;
            if (d > maxD) {
                maxD = d;
                index = i;
            }
        }
        if (maxD > epsilon && index > 0) {
            keep[index] = 1;
            stack.push([a, index], [index, b]);
        }
    }
    return points.filter((_, i) => keep[i]);
}

function smoothPolyline(points) {
    if (points.length <= 2) return points.map(p => p.slice());
    let pts = [points[0]];
    for (let i = 0; i < points.length - 1; i++) {
        pts.push([(points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2]);
    }
    pts.push(points[points.length - 1]);
    for (let iteration = 0; iteration < 9; iteration++) {
        const next = [pts[0]];
        for (let i = 1; i < pts.length - 1; i++) {
            next.push([
                0.25 * pts[i - 1][0] + 0.5 * pts[i][0] + 0.25 * pts[i + 1][0],
                0.25 * pts[i - 1][1] + 0.5 * pts[i][1] + 0.25 * pts[i + 1][1]
            ]);
        }
        next.push(pts[pts.length - 1]);
        pts = next;
    }
    return simplifyDP(pts, 0.45);
}

const round2 = value => Math.round(value * 100) / 100;

// Rasteriza un polígono (lista de puntos en px) en una máscara.
function fillPolygon(mask, W, H, polygon, value) {
    const ys = polygon.map(p => p[1]);
    const minY = Math.max(0, Math.floor(Math.min(...ys)));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(...ys)));
    for (let y = minY; y <= maxY; y++) {
        const py = y + 0.5;
        const xs = [];
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
            const [xi, yi] = polygon[i];
            const [xj, yj] = polygon[j];
            if ((yi > py) !== (yj > py)) xs.push(xi + ((py - yi) * (xj - xi)) / (yj - yi));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const from = Math.max(0, Math.ceil(xs[k] - 0.5));
            const to = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
            for (let x = from; x <= to; x++) mask[y * W + x] = value;
        }
    }
}

function generateMap(design, { log = () => {} } = {}) {
    const W = design.canvas.width;
    const H = design.canvas.height;
    const N = W * H;
    const BASE_SEED = hashString(design.seed);
    const S = name => (BASE_SEED ^ hashString(name)) & 0x7fffffff;
    const warp = {
        coast: design.warp?.coast ?? 9,
        coastScale: design.warp?.coastScale ?? 120,
        border: design.warp?.border ?? 16,
        borderScale: design.warp?.borderScale ?? 90
    };
    const minimumSharedBorder = design.minimumSharedBorder ?? 10;

    // --- Diseño político -------------------------------------------------
    const countries = design.countries;
    const countryBase = [];
    const seeds = []; // { x, y, country, local }
    {
        let base = 0;
        countries.forEach((country, c) => {
            countryBase.push(base);
            country.provinces.forEach((province, j) => {
                seeds.push({ x: province.at[0], y: province.at[1], country: c, local: j, name: province.name });
            });
            base += country.provinces.length;
        });
    }
    const PROVINCE_COUNT = seeds.length;
    const provinceCountry = new Int16Array(PROVINCE_COUNT);
    seeds.forEach((seed, i) => { provinceCountry[i] = seed.country; });

    // --- 1. Raster de tierra, lagos y país ---------------------------------
    log('· Rasterizando…');
    const landMask = new Uint8Array(N);
    for (const polygon of design.land) fillPolygon(landMask, W, H, polygon, 1);
    const lakeMask = new Uint8Array(N);
    (design.lakes || []).forEach((lake, k) => fillPolygon(lakeMask, W, H, lake.polygon, k + 1));

    const label = new Int16Array(N).fill(SEA);
    const qxArr = new Float32Array(N);
    const qyArr = new Float32Array(N);
    const sampleMask = (mask, x, y) => {
        const xi = Math.round(x - 0.5);
        const yi = Math.round(y - 0.5);
        if (xi < 0 || yi < 0 || xi >= W || yi >= H) return 0;
        return mask[yi * W + xi];
    };
    const margin = design.canvas.margin ?? 12;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (x < margin || y < margin || x >= W - margin || y >= H - margin) continue;
            const px = x + 0.5;
            const py = y + 0.5;
            const i = y * W + x;
            // Costa deformada: se consulta la máscara en un punto desplazado.
            const wx = px + warp.coast * fbm(px / warp.coastScale, py / warp.coastScale, S('coast-x')) +
                4 * fbm(px / 26, py / 26, S('coast-fine-x'), 3);
            const wy = py + warp.coast * fbm(px / warp.coastScale, py / warp.coastScale, S('coast-y')) +
                4 * fbm(px / 26, py / 26, S('coast-fine-y'), 3);
            if (!sampleMask(landMask, wx, wy)) continue;
            if (sampleMask(lakeMask, wx, wy)) {
                label[i] = LAKE;
                continue;
            }
            qxArr[i] = px + warp.border * fbm(px / warp.borderScale, py / warp.borderScale, S('border-x'));
            qyArr[i] = py + warp.border * fbm(px / warp.borderScale, py / warp.borderScale, S('border-y'));
            label[i] = UNASSIGNED;
        }
    }

    // Islas sin ninguna semilla: se hunden (son ruido de la costa).
    const labelAt = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? SEA : label[y * W + x]);

    function components(predicate) {
        const seen = new Int32Array(N).fill(-1);
        const result = [];
        const stack = new Int32Array(N);
        for (let start = 0; start < N; start++) {
            if (seen[start] !== -1 || !predicate(start)) continue;
            const comp = [];
            let top = 0;
            stack[top++] = start;
            seen[start] = result.length;
            while (top > 0) {
                const i = stack[--top];
                comp.push(i);
                const x = i % W;
                const y = (i - x) / W;
                const around = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
                for (const j of around) {
                    if (j >= 0 && seen[j] === -1 && predicate(j)) {
                        seen[j] = result.length;
                        stack[top++] = j;
                    }
                }
            }
            result.push(comp);
        }
        return result;
    }

    // --- 2. País por semilla más cercana y provincias (Lloyd opcional) ----
    log('· Asignando países y provincias…');
    const countryOf = new Int16Array(N).fill(-1);
    for (let i = 0; i < N; i++) {
        if (label[i] !== UNASSIGNED) continue;
        let best = -1;
        let bestD = Infinity;
        for (let s = 0; s < PROVINCE_COUNT; s++) {
            const w = countries[seeds[s].country].weight || 1;
            const d = ((qxArr[i] - seeds[s].x) ** 2 + (qyArr[i] - seeds[s].y) ** 2) / (w * w);
            if (d < bestD) { bestD = d; best = s; }
        }
        countryOf[i] = seeds[best].country;
        label[i] = best; // provisional: la provincia de su semilla
    }

    const lloyd = design.lloyd ?? 0;
    if (lloyd > 0) {
        const countryPixels = countries.map(() => []);
        for (let i = 0; i < N; i++) if (countryOf[i] >= 0) countryPixels[countryOf[i]].push(i);
        countries.forEach((country, c) => {
            const pixels = countryPixels[c];
            const sites = country.provinces.map(p => [p.at[0], p.at[1]]);
            const assign = () => {
                const result = new Int16Array(pixels.length);
                for (let n = 0; n < pixels.length; n++) {
                    const i = pixels[n];
                    let best = 0;
                    let bestD = Infinity;
                    for (let j = 0; j < sites.length; j++) {
                        const d = (qxArr[i] - sites[j][0]) ** 2 + (qyArr[i] - sites[j][1]) ** 2;
                        if (d < bestD) { bestD = d; best = j; }
                    }
                    result[n] = best;
                }
                return result;
            };
            for (let it = 0; it < lloyd; it++) {
                const owner = assign();
                const sum = sites.map(() => [0, 0, 0]);
                for (let n = 0; n < pixels.length; n++) {
                    const s = sum[owner[n]];
                    s[0] += qxArr[pixels[n]];
                    s[1] += qyArr[pixels[n]];
                    s[2] += 1;
                }
                // Mezcla: se acerca al centroide sin olvidar el diseño.
                sum.forEach((s, j) => {
                    if (s[2] > 0) {
                        sites[j] = [
                            0.5 * sites[j][0] + 0.5 * s[0] / s[2],
                            0.5 * sites[j][1] + 0.5 * s[1] / s[2]
                        ];
                    }
                });
            }
            const owner = assign();
            for (let n = 0; n < pixels.length; n++) label[pixels[n]] = countryBase[c] + owner[n];
        });
    }

    // --- 3. Limpieza topológica --------------------------------------------
    const seedPixel = seeds.map(s => Math.min(H - 1, Math.max(0, Math.floor(s.y))) * W + Math.min(W - 1, Math.max(0, Math.floor(s.x))));

    function fillUnassigned() {
        for (let guard = 0; guard < 600; guard++) {
            const updates = [];
            let pending = false;
            for (let i = 0; i < N; i++) {
                if (label[i] !== UNASSIGNED) continue;
                const x = i % W;
                const y = (i - x) / W;
                const votes = new Map();
                for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
                    const l = labelAt(nx, ny);
                    if (l >= 0) votes.set(l, (votes.get(l) || 0) + 1);
                }
                if (votes.size === 0) { pending = true; continue; }
                let best = -1;
                let bestVotes = -1;
                for (const [l, v] of votes) {
                    if (v > bestVotes || (v === bestVotes && l < best)) { best = l; bestVotes = v; }
                }
                updates.push([i, best]);
            }
            for (const [i, l] of updates) label[i] = l;
            if (!pending || updates.length === 0) {
                // Lo que no toca a ninguna provincia vuelve al mar.
                if (pending) for (let i = 0; i < N; i++) if (label[i] === UNASSIGNED) label[i] = SEA;
                return;
            }
        }
    }

    function cleanup() {
        let changed = 0;
        // Islas sin semilla de provincia: al mar.
        for (const comp of components(i => label[i] >= 0 || label[i] === LAKE || label[i] === UNASSIGNED)) {
            const set = new Set(comp);
            if (!seedPixel.some(i => set.has(i)) && comp.length < 40000) {
                for (const i of comp) label[i] = SEA;
                changed += comp.length;
            }
        }
        // Mar encerrado en tierra que no es un lago: se rellena.
        for (const comp of components(i => label[i] === SEA)) {
            const touchesEdge = comp.some(i => {
                const x = i % W;
                const y = (i - x) / W;
                return x === 0 || y === 0 || x === W - 1 || y === H - 1;
            });
            if (!touchesEdge) {
                for (const i of comp) label[i] = UNASSIGNED;
                changed += comp.length;
            }
        }
        // Lagos diminutos: tierra.
        for (const comp of components(i => label[i] === LAKE)) {
            if (comp.length < 900) {
                for (const i of comp) label[i] = UNASSIGNED;
                changed += comp.length;
            }
        }
        // Cada provincia, una sola pieza (la que contiene más píxeles).
        for (let p = 0; p < PROVINCE_COUNT; p++) {
            const comps = components(i => label[i] === p);
            comps.sort((a, b) => b.length - a.length);
            for (const comp of comps.slice(1)) {
                for (const i of comp) label[i] = UNASSIGNED;
                changed += comp.length;
            }
        }
        fillUnassigned();
        // Contactos en diagonal: se unen.
        for (let y = 1; y < H; y++) {
            for (let x = 1; x < W; x++) {
                const a = label[(y - 1) * W + x - 1];
                const b = label[(y - 1) * W + x];
                const c = label[y * W + x - 1];
                const d = label[y * W + x];
                if (a === d && a !== b && a !== c) {
                    if (b >= 0) label[(y - 1) * W + x] = a; else label[y * W + x - 1] = a;
                    changed++;
                } else if (b === c && b !== a && b !== d) {
                    if (a >= 0) label[(y - 1) * W + x - 1] = b; else label[y * W + x] = b;
                    changed++;
                }
            }
        }
        return changed;
    }

    log('· Limpiando la topología…');
    for (let pass = 0; pass < 14; pass++) {
        if (cleanup() === 0) break;
        if (pass === 13) throw new Error(`[${design.mapId}] La limpieza topológica no converge.`);
    }

    // --- 4. Vectorización con fronteras compartidas ------------------------
    log('· Vectorizando…');
    const LW = W + 1;
    const pointId = (x, y) => y * LW + x;
    const pointXY = id => [id % LW, Math.floor(id / LW)];
    const isNode = (x, y) => new Set([labelAt(x - 1, y - 1), labelAt(x, y - 1), labelAt(x - 1, y), labelAt(x, y)]).size >= 3;

    function traceLabel(target) {
        const outgoing = new Map();
        const add = (from, to, other) => {
            if (outgoing.has(from)) throw new Error(`[${design.mapId}] Contorno ambiguo en la etiqueta ${target}.`);
            outgoing.set(from, { to, other });
        };
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                if (label[y * W + x] !== target) continue;
                const up = labelAt(x, y - 1);
                const down = labelAt(x, y + 1);
                const left = labelAt(x - 1, y);
                const right = labelAt(x + 1, y);
                if (up !== target) add(pointId(x + 1, y), pointId(x, y), up);
                if (down !== target) add(pointId(x, y + 1), pointId(x + 1, y + 1), down);
                if (left !== target) add(pointId(x, y), pointId(x, y + 1), left);
                if (right !== target) add(pointId(x + 1, y + 1), pointId(x + 1, y), right);
            }
        }
        const rings = [];
        const used = new Set();
        for (const start of outgoing.keys()) {
            if (used.has(start)) continue;
            const points = [];
            const others = [];
            let current = start;
            do {
                used.add(current);
                const edge = outgoing.get(current);
                points.push(current);
                others.push(edge.other);
                current = edge.to;
            } while (current !== start);
            rings.push({ points, others });
        }
        return rings;
    }

    let chains = new Map();
    let provinceRings = [];

    function registerRun(owner, other, ids) {
        const forward = owner > other;
        const canonical = forward ? ids : ids.slice().reverse();
        const lo = Math.min(owner, other);
        const hi = Math.max(owner, other);
        const key = `${lo}|${hi}|${canonical[0]}|${canonical[1]}`;
        if (!chains.has(key)) {
            chains.set(key, {
                key, lo, hi,
                startId: canonical[0],
                endId: canonical[canonical.length - 1],
                points: smoothPolyline(canonical.map(pointXY)).map(([x, y]) => [round2(x), round2(y)])
            });
        }
        return { chain: chains.get(key), forward };
    }

    function vectorize() {
        chains = new Map();
        provinceRings = [];
        for (let p = 0; p < PROVINCE_COUNT; p++) {
            const rings = traceLabel(p);
            if (rings.length !== 1) {
                throw new Error(`[${design.mapId}] La provincia ${seeds[p].name} tiene ${rings.length} contornos (debe tener uno; ¿un lago dentro de una sola provincia?).`);
            }
            const { points, others } = rings[0];
            const n = points.length;
            const cuts = [];
            for (let i = 0; i < n; i++) {
                const [x, y] = pointXY(points[i]);
                if (isNode(x, y) || others[i] !== others[(i - 1 + n) % n]) cuts.push(i);
            }
            if (cuts.length === 0) {
                // Isla de una sola provincia rodeada de mar: se corta en dos tramos.
                cuts.push(0, Math.floor(n / 2));
            }
            const runs = [];
            for (let c = 0; c < cuts.length; c++) {
                const from = cuts[c];
                const to = cuts[(c + 1) % cuts.length];
                const ids = [];
                let i = from;
                do {
                    ids.push(points[i]);
                    i = (i + 1) % n;
                } while (i !== to);
                ids.push(points[to]);
                runs.push({ other: others[from], ...registerRun(p, others[from], ids) });
            }
            provinceRings.push(runs);
        }
    }

    let sharedBorder = new Map();
    function measureSharedBorders() {
        sharedBorder = new Map();
        for (const chain of chains.values()) {
            if (chain.lo < 0) continue;
            const key = `${chain.lo}|${chain.hi}`;
            sharedBorder.set(key, (sharedBorder.get(key) || 0) + polylineLength(chain.points));
        }
        return [...sharedBorder.entries()].filter(([, len]) => len < minimumSharedBorder);
    }

    function breakTinyContact(a, b, reach = 4) {
        const points = [];
        for (const chain of chains.values()) {
            if (chain.lo === Math.min(a, b) && chain.hi === Math.max(a, b)) points.push(pointXY(chain.startId), pointXY(chain.endId));
        }
        const votes = new Map();
        for (const [px, py] of points) {
            for (let y = py - reach; y < py + reach; y++) {
                for (let x = px - reach; x < px + reach; x++) {
                    const l = labelAt(x, y);
                    if (l >= 0 && l !== a && l !== b) votes.set(l, (votes.get(l) || 0) + 1);
                }
            }
        }
        let third = null;
        for (const [l, v] of votes) if (third === null || v > votes.get(third)) third = l;
        let changed = 0;
        for (const [px, py] of points) {
            for (let y = py - reach; y <= py + reach; y++) {
                for (let x = px - reach; x <= px + reach; x++) {
                    if ((x + 0.5 - px) ** 2 + (y + 0.5 - py) ** 2 > reach * reach * 0.75) continue;
                    const l = labelAt(x, y);
                    if (l === a || l === b) {
                        // Sin tercera provincia: el contacto se rompe con mar.
                        label[y * W + x] = third === null ? SEA : third;
                        changed++;
                    }
                }
            }
        }
        return changed;
    }

    for (let round = 0; ; round++) {
        vectorize();
        const tiny = measureSharedBorders();
        if (tiny.length === 0) break;
        if (round >= 10) throw new Error(`[${design.mapId}] Contactos fronterizos demasiado cortos: ${JSON.stringify(tiny)}`);
        log(`  · Corrigiendo ${tiny.length} contacto(s) mínimo(s)…`);
        for (const [key] of tiny) {
            const [a, b] = key.split('|').map(Number);
            breakTinyContact(a, b, 4 + round * 2);
        }
        for (let pass = 0; pass < 12 && cleanup() > 0; pass++);
    }

    // --- 5. Métricas: distancia al borde y punto de etiqueta ---------------
    const dist = new Float32Array(N);
    for (let i = 0; i < N; i++) dist[i] = label[i] >= 0 ? 1e9 : 0;
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const i = y * W + x;
            if (label[i] < 0) continue;
            const l = label[i];
            if (labelAt(x - 1, y) !== l || labelAt(x + 1, y) !== l || labelAt(x, y - 1) !== l || labelAt(x, y + 1) !== l) dist[i] = 1;
        }
    }
    const relax = (i, j, cost) => { if (j >= 0 && dist[j] + cost < dist[i]) dist[i] = dist[j] + cost; };
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const i = y * W + x;
            if (dist[i] <= 1) continue;
            if (x > 0) relax(i, i - 1, 1);
            if (y > 0) relax(i, i - W, 1);
            if (x > 0 && y > 0) relax(i, i - W - 1, 1.414);
            if (x < W - 1 && y > 0) relax(i, i - W + 1, 1.414);
        }
    }
    for (let y = H - 1; y >= 0; y--) {
        for (let x = W - 1; x >= 0; x--) {
            const i = y * W + x;
            if (dist[i] <= 1) continue;
            if (x < W - 1) relax(i, i + 1, 1);
            if (y < H - 1) relax(i, i + W, 1);
            if (x < W - 1 && y < H - 1) relax(i, i + W + 1, 1.414);
            if (x > 0 && y < H - 1) relax(i, i + W - 1, 1.414);
        }
    }
    const leftRun = new Int16Array(N);
    const rightRun = new Int16Array(N);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const i = y * W + x;
            leftRun[i] = x > 0 && label[i - 1] === label[i] ? leftRun[i - 1] + 1 : 0;
        }
        for (let x = W - 1; x >= 0; x--) {
            const i = y * W + x;
            rightRun[i] = x < W - 1 && label[i + 1] === label[i] ? rightRun[i + 1] + 1 : 0;
        }
    }
    const labelPointPx = new Array(PROVINCE_COUNT).fill(null);
    const labelScore = new Float32Array(PROVINCE_COUNT).fill(-1);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const i = y * W + x;
            const p = label[i];
            if (p < 0) continue;
            const score = Math.min(dist[i], 0.5 * Math.min(leftRun[i], rightRun[i]));
            if (score > labelScore[p]) {
                labelScore[p] = score;
                labelPointPx[p] = [x + 0.5, y + 0.5];
            }
        }
    }

    // --- 6. Salida: provincias, conexiones, costas y lagos ------------------
    const polygonFromRuns = runs => {
        const polygon = [];
        for (const run of runs) {
            const pts = run.forward ? run.chain.points : run.chain.points.slice().reverse();
            for (let i = 0; i < pts.length - 1; i++) polygon.push(pts[i]);
        }
        return polygon;
    };
    const ringsFromChains = (selected, what) => {
        const byStart = new Map();
        for (const chain of selected) byStart.set(chain.startId, { endId: chain.endId, pts: chain.points });
        const rings = [];
        const used = new Set();
        for (const start of byStart.keys()) {
            if (used.has(start)) continue;
            const ring = [];
            let current = start;
            do {
                used.add(current);
                const piece = byStart.get(current);
                if (!piece) throw new Error(`[${design.mapId}] Anillo abierto en ${what}.`);
                for (let i = 0; i < piece.pts.length - 1; i++) ring.push(piece.pts[i]);
                current = piece.endId;
            } while (current !== start);
            rings.push(ring);
        }
        return rings;
    };

    const polygonsPx = provinceRings.map(polygonFromRuns);
    const centroidsPx = polygonsPx.map(polygonCentroid);
    const prefix = design.idPrefix;
    const zoneIdOf = c => `${prefix}_zone_${String(c + 1).padStart(2, '0')}`;
    const provinceIdOf = p => `${prefix}_${countries[seeds[p].country].key}_${seeds[p].local + 1}`;

    const capitalOf = countries.map((country, c) => {
        const j = country.provinces.findIndex(p => p.name === country.capital);
        if (j < 0) throw new Error(`[${design.mapId}] La capital de ${country.name} no es una de sus provincias.`);
        return countryBase[c] + j;
    });
    const isCapital = new Set(capitalOf);

    const neighborsByLabel = Array.from({ length: PROVINCE_COUNT }, () => new Set());
    for (const key of sharedBorder.keys()) {
        const [a, b] = key.split('|').map(Number);
        neighborsByLabel[a].add(b);
        neighborsByLabel[b].add(a);
    }

    // Enlaces marítimos del diseño (por nombre de provincia).
    const indexByName = new Map(seeds.map((s, i) => [s.name, i]));
    const seaLinks = (design.seaLinks || []).map(link => {
        const a = indexByName.get(link.a);
        const b = indexByName.get(link.b);
        if (a === undefined || b === undefined) throw new Error(`[${design.mapId}] Enlace marítimo con provincia desconocida: ${link.a}–${link.b}.`);
        if (neighborsByLabel[a].has(b)) throw new Error(`[${design.mapId}] ${link.a} y ${link.b} ya tienen frontera terrestre.`);
        neighborsByLabel[a].add(b);
        neighborsByLabel[b].add(a);
        return { a, b, kind: link.kind || 'estrecho', name: link.name || '' };
    });

    const norm = ([x, y]) => [Number((x / W).toFixed(6)), Number((y / H).toFixed(6))];

    // Extremos de un enlace marítimo: el par de puntos de costa más cercano
    // cuyo trazo cruce solo agua (si no hay ninguno, el par más cercano).
    const wet = (x, y) => { const l = labelAt(Math.floor(x), Math.floor(y)); return l < 0; };
    const coastal = ([x, y]) => wet(x + 3, y) || wet(x - 3, y) || wet(x, y + 3) || wet(x, y - 3);
    function seaLinkEnds(a, b) {
        const pa = polygonsPx[a].filter(coastal);
        const pb = polygonsPx[b].filter(coastal);
        const ca = pa.length ? pa : polygonsPx[a];
        const cb = pb.length ? pb : polygonsPx[b];
        const pairs = [];
        for (const p of ca) for (const q of cb) pairs.push([Math.hypot(p[0] - q[0], p[1] - q[1]), p, q]);
        pairs.sort((u, v) => u[0] - v[0]);
        const clear = (p, q, d) => {
            const steps = Math.max(2, Math.ceil(d / 4));
            for (let k = 1; k < steps; k++) {
                const t = k / steps;
                if (t * d < 6 || (1 - t) * d < 6) continue;
                if (!wet(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)) return false;
            }
            return true;
        };
        const best = pairs.slice(0, 4000).find(([d, p, q]) => clear(p, q, d)) || pairs[0];
        return { from: best[1], to: best[2] };
    }

    const provinces = [];
    for (let c = 0; c < countries.length; c++) {
        for (let j = 0; j < countries[c].provinces.length; j++) {
            const l = countryBase[c] + j;
            const polygon = polygonsPx[l];
            const xs = polygon.map(p => p[0]);
            const ys = polygon.map(p => p[1]);
            provinces.push({
                id: provinceIdOf(l),
                name: seeds[l].name,
                zoneId: zoneIdOf(c),
                neutral: countries[c].type === 'neutral',
                capital: isCapital.has(l),
                polygon: polygon.map(norm),
                centroid: norm(centroidsPx[l]),
                bounds: {
                    minX: Number((Math.min(...xs) / W).toFixed(6)),
                    minY: Number((Math.min(...ys) / H).toFixed(6)),
                    maxX: Number((Math.max(...xs) / W).toFixed(6)),
                    maxY: Number((Math.max(...ys) / H).toFixed(6))
                },
                neighbors: [...neighborsByLabel[l]].map(provinceIdOf).sort(),
                labelPoint: norm(labelPointPx[l]),
                areaPx: Math.round(Math.abs(polygonArea(polygon))),
                labelClearancePx: Math.round(labelScore[l])
            });
        }
    }

    const coastRings = ringsFromChains([...chains.values()].filter(ch => ch.lo === SEA), 'la costa');
    const lakeRings = ringsFromChains([...chains.values()].filter(ch => ch.lo === LAKE), 'los lagos');

    const connectionPairs = [];
    for (let a = 0; a < PROVINCE_COUNT; a++) for (const b of neighborsByLabel[a]) if (a < b) connectionPairs.push([a, b]);

    const countryPairs = new Map();
    for (const [a, b] of connectionPairs) {
        const ca = provinceCountry[a];
        const cb = provinceCountry[b];
        if (ca === cb) continue;
        const [x, y] = ca < cb ? [a, b] : [b, a];
        const key = `${Math.min(ca, cb)}|${Math.max(ca, cb)}`;
        if (!countryPairs.has(key)) countryPairs.set(key, []);
        countryPairs.get(key).push([provinceIdOf(x), provinceIdOf(y)]);
    }
    const countryConnections = [...countryPairs.entries()]
        .map(([key, pairs]) => {
            const [ca, cb] = key.split('|').map(Number);
            pairs.sort((p, q) => (p[0] + p[1]).localeCompare(q[0] + q[1]));
            return { countryA: zoneIdOf(ca), countryB: zoneIdOf(cb), provinceAId: pairs[0][0], provinceBId: pairs[0][1] };
        })
        .sort((p, q) => (p.countryA + p.countryB).localeCompare(q.countryA + q.countryB));

    return {
        W, H,
        provinces,
        countryConnections,
        connectionCount: connectionPairs.length,
        coastRings,
        lakeRings,
        seaLinks: seaLinks.map(link => ({
            a: provinceIdOf(link.a),
            b: provinceIdOf(link.b),
            kind: link.kind,
            name: link.name,
            ...seaLinkEnds(link.a, link.b)
        })),
        zoneIdOf,
        provinceIdOf,
        capitalIds: capitalOf.map(provinceIdOf),
        labelPointsPx: labelPointPx,
        canPlace: (x, y, clearance = 16) => {
            const xi = Math.floor(x);
            const yi = Math.floor(y);
            if (xi < 0 || yi < 0 || xi >= W || yi >= H) return false;
            const i = yi * W + xi;
            return label[i] >= 0 && dist[i] >= clearance;
        },
        isSea: (x, y) => labelAt(Math.floor(x), Math.floor(y)) === SEA,
        provinceAt: (x, y) => {
            const l = labelAt(Math.floor(x), Math.floor(y));
            return l >= 0 ? provinceIdOf(l) : null;
        },
        minimumSharedBorder,
        seedRandom: mulberry32(hashString(design.seed + ':art'))
    };
}

module.exports = { generateMap, hashString, mulberry32, fbm, pointInPolygon, polygonArea };
