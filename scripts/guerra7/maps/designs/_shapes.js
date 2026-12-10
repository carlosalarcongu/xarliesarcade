'use strict';

// Formas de ayuda para los diseños: contornos irregulares reproducibles.

function hash(text) {
    let h = 2166136261 >>> 0;
    for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

// Elipse irregular: suma de senos con fases fijas por semilla.
function blob(cx, cy, rx, ry, seed, { n = 72, rough = 0.12, rotate = 0 } = {}) {
    const h = hash(seed);
    const phases = [1, 2, 3, 5, 7].map((k, i) => ((h >>> (i * 5)) % 628) / 100 + k);
    const amps = [0.55, 0.3, 0.2, 0.12, 0.08];
    const rot = rotate * Math.PI / 180;
    const points = [];
    for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        let k = 1;
        [2, 3, 5, 7, 11].forEach((f, j) => { k += rough * amps[j] * Math.sin(f * t + phases[j]); });
        const x = Math.cos(t) * rx * k;
        const y = Math.sin(t) * ry * k;
        points.push([
            Math.round((cx + x * Math.cos(rot) - y * Math.sin(rot)) * 10) / 10,
            Math.round((cy + x * Math.sin(rot) + y * Math.cos(rot)) * 10) / 10
        ]);
    }
    return points;
}

const polar = (cx, cy, r, deg) => [
    Math.round((cx + r * Math.cos(deg * Math.PI / 180)) * 10) / 10,
    Math.round((cy + r * Math.sin(deg * Math.PI / 180)) * 10) / 10
];

const rect = (x1, y1, x2, y2) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];

module.exports = { blob, polar, rect };
