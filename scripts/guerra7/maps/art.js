'use strict';

// Arte genérico de los mapas generados de Guerra 7: fondo (mar, tierras
// extranjeras, costa, lagos, enlaces marítimos, rótulos del mar) y capa
// superior (relieve: montañas, colinas, dunas, bosques, ciudad, hielo).
// Todo es SVG vectorial; los colores salen de design.art.

const { pointInPolygon } = require('./engine');

const esc = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f1 = v => Math.round(v * 10) / 10;
const pathOf = ring => 'M' + ring.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L') + 'Z';

function header(W, H, mapId, kind) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generado por scripts/guerra7/maps/generate.js (${mapId}, ${kind}). No editar a mano. -->\n` +
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">\n`;
}

function seaLinkPath(link) {
    const [x1, y1] = link.from;
    const [x2, y2] = link.to;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const bend = link.kind === 'puente' ? 0 : 0.12;
    return `M${f1(x1)} ${f1(y1)}Q${f1(mx - dy * bend)} ${f1(my + dx * bend)} ${f1(x2)} ${f1(y2)}`;
}

function buildBackdropSvg({ design, result }) {
    const { W, H } = result;
    const a = design.art;
    const rnd = result.seedRandom;
    let out = header(W, H, design.mapId, 'fondo');
    out += `  <defs>
    <radialGradient id="g7Sea" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="${a.seaLight}"/><stop offset="1" stop-color="${a.seaDark}"/></radialGradient>
    <linearGradient id="g7Land" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a.landLight}"/><stop offset="1" stop-color="${a.landDark}"/></linearGradient>
    <pattern id="g7Foreign" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="14" height="14" fill="${a.foreign}"/><line x1="0" y1="0" x2="0" y2="14" stroke="${a.foreignLine}" stroke-width="3"/></pattern>
    <filter id="g7CoastGlow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="7"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#g7Sea)"/>\n`;

    // Olas: pequeños arcos en mar abierto.
    out += `  <g fill="none" stroke="${a.wave}" stroke-opacity="0.35" stroke-width="1.6" stroke-linecap="round">`;
    for (let k = 0; k < 160; k++) {
        const x = 30 + rnd() * (W - 60);
        const y = 30 + rnd() * (H - 60);
        if (!result.isSea(x, y) || !result.isSea(x + 40, y) || !result.isSea(x - 40, y) || !result.isSea(x, y + 30) || !result.isSea(x, y - 30)) continue;
        out += `<path d="M${f1(x - 10)} ${f1(y)}q5 -5 10 0t10 0"/>`;
    }
    out += `</g>\n`;

    // Tierras que no son del mapa (decorativas e infranqueables).
    for (const land of design.foreign || []) {
        out += `  <path d="${pathOf(land.polygon)}" fill="url(#g7Foreign)" stroke="${a.coast}" stroke-opacity="0.5" stroke-width="2"/>\n`;
        if (land.label) {
            out += `  <text x="${f1(land.labelAt[0])}" y="${f1(land.labelAt[1])}" fill="${a.foreignText}" font-family="Georgia, serif" font-style="italic" font-size="${land.size || 26}" text-anchor="middle" letter-spacing="4">${esc(land.label)}</text>\n`;
        }
    }

    // Costa con halo y tierra.
    for (const ring of result.coastRings) {
        out += `  <path d="${pathOf(ring)}" fill="none" stroke="${a.shallow}" stroke-width="22" stroke-opacity="0.55" filter="url(#g7CoastGlow)"/>\n`;
    }
    for (const ring of result.coastRings) {
        out += `  <path d="${pathOf(ring)}" fill="url(#g7Land)" stroke="${a.coast}" stroke-width="3"/>\n`;
    }
    // Lagos.
    for (const ring of result.lakeRings) {
        out += `  <path d="${pathOf(ring)}" fill="${a.lake}" stroke="${a.coast}" stroke-width="2.5"/>\n`;
    }

    // Enlaces marítimos (estrechos, puentes, transbordadores).
    for (const link of result.seaLinks) {
        const d = seaLinkPath(link);
        if (link.kind === 'puente') {
            out += `  <path d="${d}" fill="none" stroke="${a.bridge}" stroke-width="9" stroke-linecap="round"/>\n`;
            out += `  <path d="${d}" fill="none" stroke="${a.bridgeDeck}" stroke-width="3.5" stroke-dasharray="10 6"/>\n`;
        } else {
            out += `  <path d="${d}" fill="none" stroke="${a.strait}" stroke-width="4" stroke-dasharray="${link.kind === 'ferry' ? '2 9' : '14 9'}" stroke-linecap="round" stroke-opacity="0.9"/>\n`;
        }
    }

    // Rótulos del mar y de los lagos.
    for (const t of design.seaLabels || []) {
        const rot = t.rotate ? ` transform="rotate(${t.rotate} ${f1(t.at[0])} ${f1(t.at[1])})"` : '';
        out += `  <text x="${f1(t.at[0])}" y="${f1(t.at[1])}"${rot} fill="${a.seaText}" font-family="Georgia, serif" font-style="italic" font-size="${t.size || 24}" text-anchor="middle" letter-spacing="3">${esc(t.text)}</text>\n`;
    }

    // Rosa de los vientos.
    const [rx, ry] = design.compass || [W - 90, H - 90];
    out += `  <g transform="translate(${rx} ${ry})" fill="${a.seaText}" fill-opacity="0.85"><circle r="34" fill="none" stroke="${a.seaText}" stroke-opacity="0.6" stroke-width="2"/><path d="M0 -44L8 0L0 44L-8 0Z"/><path d="M-44 0L0 -6L44 0L0 6Z" fill-opacity="0.55"/><text y="-50" font-family="Georgia, serif" font-size="16" text-anchor="middle">N</text></g>\n`;
    out += '</svg>\n';
    return out;
}

// Símbolos del relieve.
const SYMBOLS = {
    mountain: (x, y, s, a) => `<path d="M${f1(x - 16 * s)} ${f1(y + 10 * s)}L${f1(x)} ${f1(y - 14 * s)}L${f1(x + 16 * s)} ${f1(y + 10 * s)}Z" fill="${a.reliefDark}" fill-opacity="0.38"/><path d="M${f1(x - 16 * s)} ${f1(y + 10 * s)}L${f1(x)} ${f1(y - 14 * s)}L${f1(x + 16 * s)} ${f1(y + 10 * s)}" fill="none" stroke="${a.reliefLight}" stroke-opacity="0.75" stroke-width="1.6" stroke-linejoin="round"/><path d="M${f1(x - 5 * s)} ${f1(y - 6.5 * s)}L${f1(x)} ${f1(y - 14 * s)}L${f1(x + 5 * s)} ${f1(y - 6.5 * s)}Z" fill="${a.snow}" fill-opacity="0.85"/>`,
    hill: (x, y, s, a) => `<path d="M${f1(x - 14 * s)} ${f1(y + 4 * s)}Q${f1(x)} ${f1(y - 10 * s)} ${f1(x + 14 * s)} ${f1(y + 4 * s)}" fill="none" stroke="${a.reliefLight}" stroke-opacity="0.6" stroke-width="1.8" stroke-linecap="round"/>`,
    dune: (x, y, s, a) => `<path d="M${f1(x - 16 * s)} ${f1(y)}q8 ${f1(-7 * s)} 16 0t16 0" fill="none" stroke="${a.dune}" stroke-opacity="0.7" stroke-width="1.8" stroke-linecap="round"/>`,
    forest: (x, y, s, a) => `<path d="M${f1(x)} ${f1(y - 12 * s)}L${f1(x + 7 * s)} ${f1(y + 4 * s)}L${f1(x - 7 * s)} ${f1(y + 4 * s)}Z" fill="${a.forest}" fill-opacity="0.65"/><path d="M${f1(x)} ${f1(y + 4 * s)}V${f1(y + 8 * s)}" stroke="${a.reliefDark}" stroke-width="1.6"/>`,
    city: (x, y, s, a) => `<g fill="${a.city}" fill-opacity="0.55"><rect x="${f1(x - 10 * s)}" y="${f1(y - 6 * s)}" width="${f1(6 * s)}" height="${f1(12 * s)}"/><rect x="${f1(x - 2 * s)}" y="${f1(y - 13 * s)}" width="${f1(6 * s)}" height="${f1(19 * s)}"/><rect x="${f1(x + 6 * s)}" y="${f1(y - 3 * s)}" width="${f1(6 * s)}" height="${f1(9 * s)}"/></g>`,
    ice: (x, y, s, a) => `<g stroke="${a.snow}" stroke-opacity="0.7" stroke-width="1.6" stroke-linecap="round"><path d="M${f1(x)} ${f1(y - 9 * s)}V${f1(y + 9 * s)}"/><path d="M${f1(x - 8 * s)} ${f1(y - 4.5 * s)}L${f1(x + 8 * s)} ${f1(y + 4.5 * s)}"/><path d="M${f1(x - 8 * s)} ${f1(y + 4.5 * s)}L${f1(x + 8 * s)} ${f1(y - 4.5 * s)}"/></g>`,
    field: (x, y, s, a) => `<g stroke="${a.reliefLight}" stroke-opacity="0.45" stroke-width="1.4"><path d="M${f1(x - 12 * s)} ${f1(y - 4 * s)}H${f1(x + 12 * s)}"/><path d="M${f1(x - 12 * s)} ${f1(y + 2 * s)}H${f1(x + 12 * s)}"/></g>`
};

function buildOverlaySvg({ design, result }) {
    const { W, H } = result;
    const a = design.art;
    const rnd = result.seedRandom;
    const labels = result.labelPointsPx.filter(Boolean);
    const free = (x, y) => labels.every(([lx, ly]) => Math.abs(x - lx) > 62 || Math.abs(y - ly) > 40);
    let out = header(W, H, design.mapId, 'relieve');
    out += '  <g class="relief">';
    const placed = [];
    for (const zone of design.relief || []) {
        const draw = SYMBOLS[zone.kind];
        if (!draw) continue;
        const xs = zone.polygon.map(p => p[0]);
        const ys = zone.polygon.map(p => p[1]);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const target = zone.count || 20;
        let made = 0;
        for (let tries = 0; tries < target * 30 && made < target; tries++) {
            const x = minX + rnd() * (maxX - minX);
            const y = minY + rnd() * (maxY - minY);
            if (!pointInPolygon(x, y, zone.polygon) || !result.canPlace(x, y, 14) || !free(x, y)) continue;
            if (placed.some(([px, py]) => Math.abs(px - x) < 30 && Math.abs(py - y) < 24)) continue;
            placed.push([x, y]);
            out += draw(x, y, zone.scale || 1, a);
            made++;
        }
    }
    out += '</g>\n</svg>\n';
    return out;
}

module.exports = { buildBackdropSvg, buildOverlaySvg };
