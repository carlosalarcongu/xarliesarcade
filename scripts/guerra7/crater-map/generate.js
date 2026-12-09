#!/usr/bin/env node
'use strict';

// Generador reproducible del escenario «El Cráter de Eldoria».
//
//   node scripts/guerra7/crater-map/generate.js
//
// Produce (siempre igual para las mismas semillas de design.js):
//   data/guerra7/crater/geometry.json   geometría SVG normalizada + vecinos
//   data/guerra7/crater/world.json      modelo político (países, colores)
//   data/guerra7/crater/scenario.json   situación inicial de la campaña
//   public/img/games/craterMap.svg          fondo (mar, relieve, cráter)
//   public/img/games/craterMap-overlay.svg  relieve y borde del cráter
//   docs/guerra7/mapa-crater/crater-map-interactive.svg  vista SVG interactiva
//
// Método: se rasteriza el continente (1 px = 1 unidad de un lienzo de
// 1400×1400), se asigna cada píxel a un país según la geometría en X y a una
// provincia por Voronoi relajado (Lloyd) con coordenadas deformadas por
// ruido, y después se vectoriza: cada tramo de frontera entre dos
// etiquetas se suaviza UNA sola vez y lo comparten las dos provincias, de
// modo que no hay huecos ni solapes y la adyacencia sale de la geometría.

const fs = require('node:fs');
const path = require('node:path');

const DESIGN = require('./design');
const Art = require('./art');

const ROOT = path.join(__dirname, '../../..');
// GUERRA7_CRATER_OUT redirige todas las salidas a otra carpeta (la usa el
// test de reproducibilidad para comparar con los archivos guardados).
const OUT_ROOT = process.env.GUERRA7_CRATER_OUT ? path.resolve(process.env.GUERRA7_CRATER_OUT) : ROOT;
const OUT_DATA = path.join(OUT_ROOT, 'data/guerra7/crater');
const OUT_IMG = path.join(OUT_ROOT, 'public/img/games');
const OUT_DOCS = path.join(OUT_ROOT, 'docs/guerra7/mapa-crater');

const SIZE = DESIGN.canvas.size;
const W = SIZE;
const H = SIZE;
const CX = SIZE / 2;
const CY = SIZE / 2;
const SEA = -1;
const CRATER = -2;
const UNASSIGNED = -9;
const G = DESIGN.geometry;

// ---------------------------------------------------------------------------
// Azar reproducible y ruido
// ---------------------------------------------------------------------------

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

function smoothstep(e0, e1, x) {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
}

function wrapDegrees(angle) {
    let a = angle % 360;
    if (a <= -180) a += 360;
    if (a > 180) a -= 360;
    return a;
}

const BASE_SEED = hashString(DESIGN.seed);
const S = name => (BASE_SEED ^ hashString(name)) & 0x7fffffff;
const rng = mulberry32(BASE_SEED);

// ---------------------------------------------------------------------------
// Diseño político: índices de países y brazos
// ---------------------------------------------------------------------------

const COUNTRY_INDEX = new Map(DESIGN.countries.map((c, i) => [c.key, i]));

const ARMS = DESIGN.arms.map((arm, k) => {
    const rad = arm.angle * Math.PI / 180;
    return {
        ...arm,
        k,
        dx: Math.cos(rad),
        dy: Math.sin(rad),
        // Perpendicular hacia el lado horario en pantalla (y hacia abajo).
        px: -Math.sin(rad),
        py: Math.cos(rad),
        length: G.armLength + Math.round((rng() - 0.5) * 40),
        phase: rng() * Math.PI * 2,
        splitPhase: rng() * Math.PI * 2,
        ccwIndex: COUNTRY_INDEX.get(arm.ccw),
        cwIndex: COUNTRY_INDEX.get(arm.cw),
        neutralIndex: COUNTRY_INDEX.get(arm.neutral)
    };
});

for (const arm of ARMS) {
    if ([arm.ccwIndex, arm.cwIndex, arm.neutralIndex].some(i => i === undefined)) {
        throw new Error(`Brazo ${arm.id}: país desconocido.`);
    }
}

function nearestArm(dx, dy) {
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    let best = null;
    let bestPhi = 0;
    for (const arm of ARMS) {
        const phi = wrapDegrees(angle - arm.angle);
        if (!best || Math.abs(phi) < Math.abs(bestPhi)) {
            best = arm;
            bestPhi = phi;
        }
    }
    return { arm: best, phi: bestPhi };
}

function armHalfWidth(arm, a) {
    return G.armHalfWidth +
        G.armFlare * smoothstep(300, 700, a) +
        13 * Math.sin(a / 83 + arm.phase);
}

// ---------------------------------------------------------------------------
// 1. Raster: tierra, cráter y país de cada píxel
// ---------------------------------------------------------------------------

const N = W * H;
const label = new Int16Array(N).fill(SEA);
const countryOf = new Int16Array(N).fill(-1);
const qxArr = new Float32Array(N);
const qyArr = new Float32Array(N);

function isLand(x, y) {
    if (x < 30 || y < 30 || x > W - 30 || y > H - 30) return false;

    const wx = x + G.coastWarp * fbm(x / 170, y / 170, S('coast-x')) +
        7 * fbm(x / 32, y / 32, S('coast-fine-x'), 3);
    const wy = y + G.coastWarp * fbm(x / 170, y / 170, S('coast-y')) +
        7 * fbm(x / 32, y / 32, S('coast-fine-y'), 3);
    const dx = wx - CX;
    const dy = wy - CY;

    if (Math.hypot(dx, dy) < G.coreRadius) return true;

    for (const arm of ARMS) {
        const a = dx * arm.dx + dy * arm.dy;
        if (a <= 0 || a >= arm.length) continue;
        const b = dx * arm.px + dy * arm.py;
        const hw = armHalfWidth(arm, a);
        const capLength = armHalfWidth(arm, arm.length) * 0.95;
        let factor = 1;
        if (a > arm.length - capLength) {
            const t = (a - (arm.length - capLength)) / capLength;
            factor = Math.sqrt(Math.max(0, 1 - t * t));
        }
        if (Math.abs(b) < hw * factor) return true;
    }

    return false;
}

function isCrater(x, y) {
    const dx = x - CX;
    const dy = y - CY;
    const angle = Math.atan2(dy, dx);
    const r = Math.hypot(dx, dy);
    const radius = G.craterRadius +
        8 * fbm(Math.cos(angle) * 2.2 + 5, Math.sin(angle) * 2.2 + 5, S('crater'), 3);
    return r < radius;
}

console.log('· Rasterizando el continente…');

for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const i = y * W + x;

        if (!isLand(px, py)) continue;
        if (isCrater(px, py)) {
            label[i] = CRATER;
            continue;
        }

        const qx = px + G.borderWarp * fbm(px / 95, py / 95, S('border-x'));
        const qy = py + G.borderWarp * fbm(px / 95, py / 95, S('border-y'));
        qxArr[i] = qx;
        qyArr[i] = qy;

        const dx = qx - CX;
        const dy = qy - CY;
        const r = Math.hypot(dx, dy);
        const { arm, phi } = nearestArm(dx, dy);
        const corridorEdge = 45 - G.corridorHalfAngle;

        if (r < G.ringRadius && Math.abs(phi) < corridorEdge) {
            countryOf[i] = arm.neutralIndex;
            // Provincia neutral: 0 = lado antihorario, 1 = lado horario.
            label[i] = phi < 0 ? 0 : 1;
            continue;
        }

        let cw;
        if (r < G.ringRadius) {
            cw = phi > 0;
        } else {
            const a = dx * arm.dx + dy * arm.dy;
            const b = dx * arm.px + dy * arm.py;
            const fade = smoothstep(G.ringRadius, G.ringRadius + 170, a);
            const offset = G.armSplitOffset * (1 - fade) +
                15 * Math.sin(a / 105 + arm.splitPhase) * fade;
            cw = b - offset > 0;
        }

        countryOf[i] = cw ? arm.cwIndex : arm.ccwIndex;
        label[i] = UNASSIGNED;
    }
}

// ---------------------------------------------------------------------------
// 2. Provincias de los países elegibles: Voronoi relajado (Lloyd)
// ---------------------------------------------------------------------------

console.log('· Relajando las provincias (Lloyd)…');

const countryPixels = DESIGN.countries.map(() => []);
for (let i = 0; i < N; i++) {
    if (countryOf[i] >= 0) countryPixels[countryOf[i]].push(i);
}

for (const arm of ARMS) {
    for (const [countryIndex, side] of [[arm.ccwIndex, -1], [arm.cwIndex, 1]]) {
        const pixels = countryPixels[countryIndex];
        const count = DESIGN.countries[countryIndex].provinces.length;
        const sites = [];
        for (let j = 0; j < count; j++) {
            const a = G.ringRadius + (j + 0.5) * (arm.length - G.ringRadius) / count +
                (side > 0 ? 18 : -18);
            const b = side * 82;
            sites.push([
                CX + a * arm.dx + b * arm.px,
                CY + a * arm.dy + b * arm.py
            ]);
        }

        const assign = () => {
            const result = new Int8Array(pixels.length);
            for (let n = 0; n < pixels.length; n++) {
                const i = pixels[n];
                let best = 0;
                let bestD = Infinity;
                for (let j = 0; j < sites.length; j++) {
                    const d = (qxArr[i] - sites[j][0]) ** 2 + (qyArr[i] - sites[j][1]) ** 2;
                    if (d < bestD) {
                        bestD = d;
                        best = j;
                    }
                }
                result[n] = best;
            }
            return result;
        };

        for (let iteration = 0; iteration < 30; iteration++) {
            const owner = assign();
            const sum = sites.map(() => [0, 0, 0]);
            for (let n = 0; n < pixels.length; n++) {
                const i = pixels[n];
                const s = sum[owner[n]];
                s[0] += qxArr[i];
                s[1] += qyArr[i];
                s[2] += 1;
            }
            sum.forEach((s, j) => {
                if (s[2] > 0) sites[j] = [s[0] / s[2], s[1] / s[2]];
            });
        }

        // Escalonado: los dos países de un brazo no parten sus provincias a
        // la misma altura (evita cruces de cuatro provincias).
        for (const site of sites) {
            site[0] += side * G.provinceStagger * arm.dx;
            site[1] += side * G.provinceStagger * arm.dy;
        }

        const owner = assign();
        for (let n = 0; n < pixels.length; n++) label[pixels[n]] = owner[n];
    }
}

// Etiqueta local (0..n-1) → identificador global de provincia (0..39).
const countryBase = [];
{
    let base = 0;
    for (const country of DESIGN.countries) {
        countryBase.push(base);
        base += country.provinces.length;
    }
}

for (let i = 0; i < N; i++) {
    if (countryOf[i] >= 0) label[i] = countryBase[countryOf[i]] + label[i];
}

const PROVINCE_COUNT = countryBase[countryBase.length - 1] +
    DESIGN.countries[DESIGN.countries.length - 1].provinces.length;

const provinceCountry = new Int16Array(PROVINCE_COUNT);
DESIGN.countries.forEach((country, c) => {
    for (let j = 0; j < country.provinces.length; j++) provinceCountry[countryBase[c] + j] = c;
});

// ---------------------------------------------------------------------------
// 3. Limpieza topológica del raster
// ---------------------------------------------------------------------------

function labelAt(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return SEA;
    return label[y * W + x];
}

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
            const around = [
                x > 0 ? i - 1 : -1,
                x < W - 1 ? i + 1 : -1,
                y > 0 ? i - W : -1,
                y < H - 1 ? i + W : -1
            ];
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

function fillUnassigned() {
    let pending = true;
    let guard = 0;
    while (pending && guard++ < 500) {
        pending = false;
        const updates = [];
        for (let i = 0; i < N; i++) {
            if (label[i] !== UNASSIGNED) continue;
            const x = i % W;
            const y = (i - x) / W;
            const votes = new Map();
            for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
                const l = labelAt(nx, ny);
                if (l >= 0) votes.set(l, (votes.get(l) || 0) + 1);
            }
            if (votes.size === 0) {
                pending = true;
                continue;
            }
            let best = -1;
            let bestVotes = -1;
            for (const [l, v] of votes) {
                if (v > bestVotes || (v === bestVotes && l < best)) {
                    best = l;
                    bestVotes = v;
                }
            }
            updates.push([i, best]);
        }
        for (const [i, l] of updates) label[i] = l;
        if (updates.length === 0 && pending) break;
    }
}

function cleanup() {
    let changed = 0;

    // Tierra: un único continente.
    const land = components(i => label[i] >= 0 || label[i] === CRATER);
    land.sort((a, b) => b.length - a.length);
    for (const comp of land.slice(1)) {
        for (const i of comp) label[i] = SEA;
        changed += comp.length;
    }

    // Mar: sin lagos interiores (todo el mar toca el borde del lienzo).
    const sea = components(i => label[i] === SEA);
    for (const comp of sea) {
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

    // Cráter: un solo hueco, el del centro.
    const centerIndex = Math.floor(CY) * W + Math.floor(CX);
    for (const comp of components(i => label[i] === CRATER)) {
        if (!comp.includes(centerIndex)) {
            for (const i of comp) label[i] = UNASSIGNED;
            changed += comp.length;
        }
    }

    // Cada provincia, una sola pieza.
    for (let p = 0; p < PROVINCE_COUNT; p++) {
        const comps = components(i => label[i] === p);
        comps.sort((a, b) => b.length - a.length);
        for (const comp of comps.slice(1)) {
            for (const i of comp) label[i] = UNASSIGNED;
            changed += comp.length;
        }
    }

    fillUnassigned();

    // Contactos solo en diagonal (2×2 en damero): se unen.
    for (let y = 1; y < H; y++) {
        for (let x = 1; x < W; x++) {
            const a = label[(y - 1) * W + x - 1];
            const b = label[(y - 1) * W + x];
            const c = label[y * W + x - 1];
            const d = label[y * W + x];
            if (a === d && a !== b && a !== c) {
                if (b >= 0) {
                    label[(y - 1) * W + x] = a;
                } else {
                    label[y * W + x - 1] = a;
                }
                changed++;
            } else if (b === c && b !== a && b !== d) {
                if (a >= 0) {
                    label[(y - 1) * W + x - 1] = b;
                } else {
                    label[y * W + x] = b;
                }
                changed++;
            }
        }
    }

    // Los cambios de etiqueta pueden alterar el país del píxel.
    for (let i = 0; i < N; i++) {
        countryOf[i] = label[i] >= 0 ? provinceCountry[label[i]] : -1;
    }

    return changed;
}

console.log('· Limpiando la topología…');
for (let pass = 0; pass < 12; pass++) {
    const changed = cleanup();
    if (changed === 0) break;
    if (pass === 11) throw new Error('La limpieza topológica no converge.');
}

// ---------------------------------------------------------------------------
// 4. Vectorización con fronteras compartidas
// ---------------------------------------------------------------------------

console.log('· Vectorizando fronteras compartidas…');

const LW = W + 1;
const pointId = (x, y) => y * LW + x;
const pointXY = id => [id % LW, Math.floor(id / LW)];

function isNode(x, y) {
    const set = new Set([
        labelAt(x - 1, y - 1),
        labelAt(x, y - 1),
        labelAt(x - 1, y),
        labelAt(x, y)
    ]);
    return set.size >= 3;
}

// Contorno de una etiqueta con la etiqueta a la izquierda (pantalla).
function traceLabel(target) {
    const outgoing = new Map();
    const add = (from, to, other) => {
        if (outgoing.has(from)) {
            throw new Error(`Contorno ambiguo en la etiqueta ${target}.`);
        }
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

const round2 = value => Math.round(value * 100) / 100;


function registerRun(owner, other, pointIds) {
    const forward = owner > other;
    const canonical = forward ? pointIds : pointIds.slice().reverse();
    const lo = Math.min(owner, other);
    const hi = Math.max(owner, other);
    const key = `${lo}|${hi}|${canonical[0]}|${canonical[1]}`;
    if (!chains.has(key)) {
        const smoothed = smoothPolyline(canonical.map(pointXY))
            .map(([x, y]) => [round2(x), round2(y)]);
        chains.set(key, {
            key,
            lo,
            hi,
            startId: canonical[0],
            endId: canonical[canonical.length - 1],
            points: smoothed
        });
    }
    return { chain: chains.get(key), forward };
}

let chains = new Map();
let provinceRings = [];

function vectorize() {
    chains = new Map();
    provinceRings = [];
    
    for (let p = 0; p < PROVINCE_COUNT; p++) {
        const rings = traceLabel(p);
        if (rings.length !== 1) {
            throw new Error(`La provincia ${p} tiene ${rings.length} contornos (debe tener uno).`);
        }
        const { points, others } = rings[0];
        const n = points.length;
    
        // Cortes: nodos (≥3 etiquetas) o cambio de vecino.
        const cuts = [];
        for (let i = 0; i < n; i++) {
            const [x, y] = pointXY(points[i]);
            if (isNode(x, y) || others[i] !== others[(i - 1 + n) % n]) cuts.push(i);
        }
        if (cuts.length === 0) {
            throw new Error(`La provincia ${p} está rodeada por una única etiqueta.`);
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
            const other = others[from];
            runs.push({ other, ...registerRun(p, other, ids) });
        }
        provinceRings.push(runs);
    }
}

function polygonFromRuns(runs) {
    const polygon = [];
    for (const run of runs) {
        const pts = run.forward ? run.chain.points : run.chain.points.slice().reverse();
        for (let i = 0; i < pts.length - 1; i++) polygon.push(pts[i]);
    }
    return polygon;
}

function ringFromChains(selected, closeLabel) {
    // Une tramos (orientados con la provincia a la izquierda) en anillos.
    const byStart = new Map();
    for (const chain of selected) {
        // El sentido canónico deja la etiqueta mayor (la provincia) a la
        // izquierda, igual que el contorno de la provincia.
        byStart.set(chain.startId, { endId: chain.endId, pts: chain.points });
    }
    const rings = [];
    const used = new Set();
    for (const start of byStart.keys()) {
        if (used.has(start)) continue;
        const ring = [];
        let current = start;
        do {
            used.add(current);
            const piece = byStart.get(current);
            if (!piece) throw new Error(`Anillo abierto en ${closeLabel}.`);
            for (let i = 0; i < piece.pts.length - 1; i++) ring.push(piece.pts[i]);
            current = piece.endId;
        } while (current !== start);
        rings.push(ring);
    }
    return rings;
}

// ---------------------------------------------------------------------------
// 5. Métricas: adyacencia, centroides, puntos de etiqueta
// ---------------------------------------------------------------------------

function polylineLength(points) {
    let length = 0;
    for (let i = 1; i < points.length; i++) {
        length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
    return length;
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

let sharedBorder = new Map();

function measureSharedBorders() {
    sharedBorder = new Map();
    for (const chain of chains.values()) {
        if (chain.lo < 0) continue;
        const key = `${chain.lo}|${chain.hi}`;
        sharedBorder.set(key, (sharedBorder.get(key) || 0) + polylineLength(chain.points));
    }
    return [...sharedBorder.entries()].filter(([, len]) => len < G.minimumSharedBorder);
}

// Contactos ínfimos (casi un punto) entre dos provincias: la tercera
// provincia que llega a ese cruce ocupa un pequeño radio alrededor y los
// separa.
function breakTinyContact(a, b) {
    const points = [];
    for (const chain of chains.values()) {
        if (chain.lo === Math.min(a, b) && chain.hi === Math.max(a, b)) {
            points.push(pointXY(chain.startId), pointXY(chain.endId));
        }
    }
    const votes = new Map();
    for (const [px, py] of points) {
        for (let y = py - 4; y < py + 4; y++) {
            for (let x = px - 4; x < px + 4; x++) {
                const l = labelAt(x, y);
                if (l >= 0 && l !== a && l !== b) votes.set(l, (votes.get(l) || 0) + 1);
            }
        }
    }
    let third = null;
    for (const [l, v] of votes) if (third === null || v > votes.get(third)) third = l;
    if (third === null) return 0;
    let changed = 0;
    for (const [px, py] of points) {
        for (let y = py - 4; y <= py + 4; y++) {
            for (let x = px - 4; x <= px + 4; x++) {
                if ((x + 0.5 - px) ** 2 + (y + 0.5 - py) ** 2 > 12) continue;
                const l = labelAt(x, y);
                if (l === a || l === b) {
                    label[y * W + x] = third;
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
    if (round >= 8) {
        for (const [key] of tiny) {
            const [a, b] = key.split('|').map(Number);
            const ch = [...chains.values()].find(c => c.lo === a && c.hi === b);
            const [x0, y0] = pointXY(ch.startId);
            console.log(key, x0, y0);
            for (let y = y0 - 4; y < y0 + 4; y++) {
                const row = [];
                for (let x = x0 - 4; x < x0 + 4; x++) row.push(String(labelAt(x, y)).padStart(3));
                console.log(row.join(''));
            }
        }
        throw new Error(`Hay contactos fronterizos demasiado cortos: ${JSON.stringify(tiny)}`);
    }
    console.log(`  · Corrigiendo ${tiny.length} contacto(s) mínimo(s)…`);
    for (const [key] of tiny) {
        const [a, b] = key.split('|').map(Number);
        breakTinyContact(a, b);
    }
    for (let pass = 0; pass < 12 && cleanup() > 0; pass++);
}

// Distancia de cada píxel al borde de su provincia (chaflán 3-4).
const dist = new Float32Array(N);
for (let i = 0; i < N; i++) dist[i] = label[i] >= 0 ? 1e9 : 0;
for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (label[i] < 0) continue;
        const l = label[i];
        if (labelAt(x - 1, y) !== l || labelAt(x + 1, y) !== l ||
            labelAt(x, y - 1) !== l || labelAt(x, y + 1) !== l) dist[i] = 1;
    }
}
const relax = (i, j, cost) => {
    if (j >= 0 && dist[j] + cost < dist[i]) dist[i] = dist[j] + cost;
};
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

// Anchura horizontal disponible (la etiqueta es más ancha que alta).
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

// ---------------------------------------------------------------------------
// 6. Identificadores, nombres, capitales y salidas JSON
// ---------------------------------------------------------------------------

const polygonsPx = provinceRings.map(polygonFromRuns);
const centroidsPx = polygonsPx.map(polygonCentroid);

// Orden de nombres: del cráter hacia la punta del brazo (neutrales:
// lado antihorario primero, ya garantizado por la etiqueta local).
const provinceIdByLabel = new Array(PROVINCE_COUNT);
const provinceNameByLabel = new Array(PROVINCE_COUNT);
DESIGN.countries.forEach((country, c) => {
    const labels = country.provinces.map((_, j) => countryBase[c] + j);
    if (country.type === 'player') {
        labels.sort((a, b) =>
            Math.hypot(centroidsPx[a][0] - CX, centroidsPx[a][1] - CY) -
            Math.hypot(centroidsPx[b][0] - CX, centroidsPx[b][1] - CY));
    }
    labels.forEach((l, j) => {
        provinceIdByLabel[l] = `cr_${country.key}_${j + 1}`;
        provinceNameByLabel[l] = country.provinces[j];
    });
});

const zoneIdOf = c => `cr_zone_${String(c + 1).padStart(2, '0')}`;

// Capitales: una por país, sorteada con semilla propia y fija.
const capitalRng = mulberry32(hashString(DESIGN.capitalSeed));
const capitalLabelByCountry = DESIGN.countries.map((country, c) => {
    const ordered = country.provinces.map((_, j) => countryBase[c] + j)
        .sort((a, b) => provinceIdByLabel[a].localeCompare(provinceIdByLabel[b]));
    return ordered[Math.floor(capitalRng() * ordered.length)];
});
const isCapital = new Set(capitalLabelByCountry);

const norm = value => Number((value / SIZE).toFixed(6));
const normPoint = ([x, y]) => [norm(x), norm(y)];

const neighborsByLabel = Array.from({ length: PROVINCE_COUNT }, () => new Set());
for (const key of sharedBorder.keys()) {
    const [a, b] = key.split('|').map(Number);
    neighborsByLabel[a].add(b);
    neighborsByLabel[b].add(a);
}

const provinces = [];
for (let c = 0; c < DESIGN.countries.length; c++) {
    const labels = DESIGN.countries[c].provinces.map((_, j) => countryBase[c] + j)
        .sort((a, b) => provinceIdByLabel[a].localeCompare(provinceIdByLabel[b]));
    for (const l of labels) {
        const polygon = polygonsPx[l];
        const xs = polygon.map(p => p[0]);
        const ys = polygon.map(p => p[1]);
        provinces.push({
            id: provinceIdByLabel[l],
            name: provinceNameByLabel[l],
            zoneId: zoneIdOf(c),
            neutral: DESIGN.countries[c].type === 'neutral',
            capital: isCapital.has(l),
            polygon: polygon.map(normPoint),
            centroid: normPoint(centroidsPx[l]),
            bounds: {
                minX: norm(Math.min(...xs)),
                minY: norm(Math.min(...ys)),
                maxX: norm(Math.max(...xs)),
                maxY: norm(Math.max(...ys))
            },
            neighbors: [...neighborsByLabel[l]].map(n => provinceIdByLabel[n]).sort(),
            labelPoint: normPoint(labelPointPx[l]),
            areaPx: Math.round(Math.abs(polygonArea(polygon))),
            labelClearancePx: Math.round(labelScore[l])
        });
    }
}

const craterRings = ringFromChains([...chains.values()].filter(ch => ch.lo === CRATER), 'el cráter');
const coastRings = ringFromChains([...chains.values()].filter(ch => ch.lo === SEA), 'la costa');
if (craterRings.length !== 1 || coastRings.length !== 1) {
    throw new Error(`Se esperaba un cráter y una costa (cráter ${craterRings.length}, costa ${coastRings.length}).`);
}

const connectionPairs = [...sharedBorder.keys()].map(key => key.split('|').map(Number));

const geometry = {
    schemaVersion: '1.0',
    mapId: DESIGN.mapId,
    name: DESIGN.name,
    image: {
        file: 'craterMap.svg',
        width: SIZE,
        height: SIZE,
        aspectRatio: 1
    },
    overlay: {
        file: 'craterMap-overlay.svg'
    },
    style: {
        theme: 'crater',
        borderColor: DESIGN.borderColor,
        neutralHatch: true,
        ribbon: 'ATLAS DE ELDORIA · EL CRÁTER'
    },
    coordinateSystem: 'normalized-0-to-1; origin top-left; x right; y down',
    provinceCount: provinces.length,
    provinces,
    crater: {
        description: 'Accidente geográfico: no es provincia ni país, no se puede atravesar.',
        center: [0.5, 0.5],
        radius: norm(G.craterRadius),
        polygon: craterRings[0].map(normPoint)
    },
    topology: {
        version: 1,
        status: 'GENERATED_FROM_SHARED_BORDERS',
        connectionCount: connectionPairs.length,
        minimumSharedBorderPx: G.minimumSharedBorder,
        globalConnectivity: true,
        geometricBoundariesVerified: true
    },
    generator: {
        script: 'scripts/guerra7/crater-map/generate.js',
        seed: DESIGN.seed,
        capitalSeed: DESIGN.capitalSeed,
        canvasSize: SIZE
    }
};

// Conexiones entre países (todas las parejas de provincias fronterizas).
const countryPairs = new Map();
for (const [a, b] of connectionPairs) {
    const ca = provinceCountry[a];
    const cb = provinceCountry[b];
    if (ca === cb) continue;
    const [x, y] = ca < cb ? [a, b] : [b, a];
    const key = `${Math.min(ca, cb)}|${Math.max(ca, cb)}`;
    if (!countryPairs.has(key)) countryPairs.set(key, []);
    countryPairs.get(key).push([provinceIdByLabel[x], provinceIdByLabel[y]]);
}
const countryConnections = [...countryPairs.entries()]
    .map(([key, pairs]) => {
        const [ca, cb] = key.split('|').map(Number);
        pairs.sort((p, q) => (p[0] + p[1]).localeCompare(q[0] + q[1]));
        return {
            countryA: zoneIdOf(ca),
            countryB: zoneIdOf(cb),
            provinceAId: pairs[0][0],
            provinceBId: pairs[0][1],
            provincePairs: pairs.map(([provinceAId, provinceBId]) => ({ provinceAId, provinceBId }))
        };
    })
    .sort((p, q) => (p.countryA + p.countryB).localeCompare(q.countryA + q.countryB));

const connectedCountries = DESIGN.countries.map((_, c) => countryConnections
    .filter(conn => conn.countryA === zoneIdOf(c) || conn.countryB === zoneIdOf(c))
    .map(conn => (conn.countryA === zoneIdOf(c) ? conn.countryB : conn.countryA))
    .sort());

const armOfCountry = new Map();
for (const arm of ARMS) {
    armOfCountry.set(arm.ccwIndex, arm);
    armOfCountry.set(arm.cwIndex, arm);
    armOfCountry.set(arm.neutralIndex, arm);
}

const playerCount = DESIGN.countries.filter(c => c.type === 'player').length;
const neutralCount = DESIGN.countries.length - playerCount;

const world = {
    schemaVersion: '1.0',
    mapId: DESIGN.mapId,
    modelStatus: 'REVIEW',
    campaignStatus: 'NOT_CONFIGURED',
    rules: {
        ownershipSystem: 'same_as_volcanic',
        playerAssignment: 'same_as_volcanic',
        neutralCountryBehavior: 'same_as_volcanic',
        resourceSystem: 'pending_design',
        militarySystem: 'pending_design'
    },
    countries: DESIGN.countries.map((country, c) => {
        const arm = armOfCountry.get(c);
        const capitalLabel = capitalLabelByCountry[c];
        const ids = country.provinces.map((_, j) => provinceIdByLabel[countryBase[c] + j]).sort();
        const neighborNames = connectedCountries[c]
            .map(zone => DESIGN.countries[Number(zone.slice(-2)) - 1].name);
        const position = country.type === 'neutral'
            ? 'junto al cráter, en la base del ' + arm.name
            : (arm.cw === country.key ? 'en el flanco horario del ' : 'en el flanco antihorario del ') + arm.name;
        return {
            id: zoneIdOf(c),
            displayName: country.name,
            shortName: country.name,
            color: country.color,
            colorFamily: country.colorFamily,
            type: country.type,
            order: c + 1,
            formalName: country.name,
            arm: arm.id,
            capitalProvinceId: provinceIdByLabel[capitalLabel],
            capitalProvinceName: provinceNameByLabel[capitalLabel],
            provinceIds: ids,
            provinceCount: ids.length,
            control: {
                status: country.type === 'neutral' ? 'neutral' : 'unassigned',
                playerId: null,
                playerName: null
            },
            initialConditions: {
                status: 'pending_design',
                resources: null,
                militaryForces: null,
                fortifications: null
            },
            diplomacy: {
                status: 'pending_design',
                connectedCountryIds: connectedCountries[c]
            },
            demonym: country.demonym,
            emblem: country.emblem,
            motto: country.motto,
            chronicle: country.type === 'neutral'
                ? `${country.name} guarda las laderas del gran cráter ${position.replace('junto al cráter, ', '')}. Nunca ha jurado lealtad a ningún trono de Eldoria.`
                : `Las crónicas sitúan a ${country.name} ${position}, con su corte en ${provinceNameByLabel[capitalLabel]}.`,
            strategicProfile: country.type === 'neutral'
                ? `País neutral de ${ids.length} provincias junto al cráter. Limita con ${neighborNames.join(', ')}.`
                : `Nación de ${ids.length} provincias ${position}. Limita con ${neighborNames.join(', ')}.`
        };
    }),
    interCountryConnections: countryConnections.map(({ countryA, countryB, provinceAId, provinceBId }) => ({
        countryA, countryB, provinceAId, provinceBId
    })),
    metadata: {
        provinceCount: provinces.length,
        countryCount: DESIGN.countries.length,
        capitalCount: isCapital.size,
        playerCountryCount: playerCount,
        neutralCountryCount: neutralCount,
        connectionCount: countryConnections.length,
        continentName: 'Eldoria',
        maxHumanPlayers: DESIGN.maxHumanPlayers
    },
    notes: [
        'Generado automáticamente por scripts/guerra7/crater-map/generate.js; no editar a mano.',
        'El cráter central es un accidente geográfico: no es provincia ni país.'
    ],
    continent: {
        id: 'eldoria',
        name: 'Eldoria',
        mapId: DESIGN.mapId,
        description: DESIGN.description,
        arms: ARMS.map(arm => ({
            id: arm.id,
            name: arm.name,
            angle: arm.angle,
            countryIds: [zoneIdOf(arm.ccwIndex), zoneIdOf(arm.cwIndex), zoneIdOf(arm.neutralIndex)]
        }))
    }
};

const scenario = {
    schemaVersion: '1.0',
    scenarioId: DESIGN.scenarioId,
    name: DESIGN.name,
    mapId: DESIGN.mapId,
    status: 'REVIEW',
    enabled: false,
    campaignStarted: false,
    maxHumanPlayers: DESIGN.maxHumanPlayers,
    participation: {
        playableCountryCount: playerCount,
        neutralCountryCount: neutralCount,
        maxHumanPlayers: DESIGN.maxHumanPlayers,
        assignments: [],
        assignmentStatus: 'pending_design'
    },
    countryStates: DESIGN.countries.map((country, c) => {
        const ids = country.provinces.map((_, j) => provinceIdByLabel[countryBase[c] + j]).sort();
        return {
            countryId: zoneIdOf(c),
            formalName: country.name,
            type: country.type,
            capitalProvinceId: provinceIdByLabel[capitalLabelByCountry[c]],
            provinceIds: ids,
            provinceCount: ids.length,
            initialControllerCountryId: zoneIdOf(c),
            playerAssignment: {
                status: country.type === 'player' ? 'pending_design' : 'not_applicable',
                playerId: null,
                playerName: null
            }
        };
    }),
    provinceStates: provinces.map(province => ({
        provinceId: province.id,
        name: province.name,
        homeCountryId: province.zoneId,
        initialControllerCountryId: province.zoneId,
        initialStatus: 'homeland',
        capital: province.capital
    })),
    countryConnections: countryConnections.map(({ countryA, countryB, provinceAId, provinceBId }) => ({
        countryA, countryB, provinceAId, provinceBId
    })),
    rules: {
        ownership: 'same_as_volcanic',
        conquest: 'same_as_volcanic',
        playerAssignment: 'same_as_volcanic',
        neutralBehavior: 'same_as_volcanic',
        victoryConditions: 'same_as_volcanic',
        crater: 'decorative_impassable'
    },
    metadata: {
        provinceCount: provinces.length,
        countryCount: DESIGN.countries.length,
        capitalCount: isCapital.size,
        playableCountryCount: playerCount,
        neutralCountryCount: neutralCount,
        countryConnectionCount: countryConnections.length,
        provinceConnectionCount: connectionPairs.length,
        maxHumanPlayers: DESIGN.maxHumanPlayers
    },
    notes: [
        'Generado automáticamente por scripts/guerra7/crater-map/generate.js; no editar a mano.',
        'Las capitales se sortean con capitalSeed y quedan fijadas en este archivo.'
    ]
};

// ---------------------------------------------------------------------------
// 7. Arte (fondo y capa superior) y vista interactiva
// ---------------------------------------------------------------------------

function canPlaceRelief(x, y, labelPoints) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) return false;
    const i = yi * W + xi;
    if (label[i] < 0 || dist[i] < 16) return false;
    return labelPoints.every(([lx, ly]) => Math.abs(x - lx) > 62 || Math.abs(y - ly) > 46);
}

const labelPointsPx = labelPointPx.filter(Boolean);
const artInput = {
    design: DESIGN,
    size: SIZE,
    coast: coastRings[0],
    crater: craterRings[0],
    center: [CX, CY],
    seedRandom: mulberry32(hashString(DESIGN.seed + ':art')),
    canPlaceRelief: (x, y) => canPlaceRelief(x, y, labelPointsPx),
    isOpenSea: (x, y) => {
        for (let k = 0; k <= 8; k++) {
            const a = k * Math.PI / 4;
            const r = k === 8 ? 0 : 55;
            if (labelAt(Math.floor(x + r * Math.cos(a)), Math.floor(y + r * Math.sin(a))) !== SEA) return false;
        }
        return true;
    },
    provinces: provinces.map(province => ({
        ...province,
        polygonPx: province.polygon.map(([x, y]) => [x * SIZE, y * SIZE]),
        labelPx: [province.labelPoint[0] * SIZE, province.labelPoint[1] * SIZE]
    })),
    world
};

fs.mkdirSync(OUT_DATA, { recursive: true });
fs.mkdirSync(OUT_IMG, { recursive: true });
fs.mkdirSync(OUT_DOCS, { recursive: true });

const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

writeJson(path.join(OUT_DATA, 'geometry.json'), geometry);
writeJson(path.join(OUT_DATA, 'world.json'), world);
writeJson(path.join(OUT_DATA, 'scenario.json'), scenario);
fs.writeFileSync(path.join(OUT_IMG, 'craterMap.svg'), Art.buildBackdropSvg(artInput));
fs.writeFileSync(path.join(OUT_IMG, 'craterMap-overlay.svg'), Art.buildOverlaySvg(artInput));
fs.writeFileSync(path.join(OUT_DOCS, 'crater-map-interactive.svg'), Art.buildInteractiveSvg(artInput));
// Datos del arte para el render de la vista previa en PNG.
writeJson(path.join(OUT_DOCS, 'preview-data.json'), Art.buildPreviewData(artInput));

console.log(`✔ ${provinces.length} provincias, ${DESIGN.countries.length} países, ` +
    `${connectionPairs.length} conexiones entre provincias, ${countryConnections.length} entre países.`);
console.log(`  Capitales: ${capitalLabelByCountry.map(l => provinceNameByLabel[l]).join(', ')}`);
console.log(`  Holgura mínima de etiqueta: ${Math.min(...provinces.map(p => p.labelClearancePx))} px; ` +
    `área mín./máx.: ${Math.min(...provinces.map(p => p.areaPx))}/${Math.max(...provinces.map(p => p.areaPx))} px².`);
