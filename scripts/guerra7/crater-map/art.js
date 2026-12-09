'use strict';

// Arte del mapa «El Cráter»: fondo (mar, costa, cráter), capa superior de
// relieve y una vista SVG interactiva independiente. Todo se deriva de la
// geometría generada y de un generador aleatorio con semilla, así que el
// resultado es reproducible.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeXml = value => String(value).replace(/[&<>"']/g, ch => ESC[ch]);

const f1 = value => (Math.round(value * 10) / 10).toString();

function pathFromRing(ring) {
    return 'M' + ring.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L') + 'Z';
}

function pointsAttr(ring) {
    return ring.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' ');
}

const decorCache = new WeakMap();

// Elementos decorativos calculados una sola vez por entrada.
function buildDecor(input) {
    if (decorCache.has(input)) return decorCache.get(input);

    const rand = input.seedRandom;
    const [cx, cy] = input.center;
    const R = input.design.geometry.craterRadius;

    // Lago de lava irregular en el fondo del cráter.
    const lava = [];
    const lavaRadius = R * 0.27;
    const phases = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
    for (let i = 0; i < 48; i++) {
        const t = (i / 48) * Math.PI * 2;
        const r = lavaRadius * (1 + 0.16 * Math.sin(3 * t + phases[0]) +
            0.09 * Math.sin(5 * t + phases[1]) + 0.05 * Math.sin(9 * t + phases[2]));
        lava.push([cx + 6 + r * Math.cos(t), cy + 8 + r * 0.82 * Math.sin(t)]);
    }

    // Grietas de lava que irradian del lago (iluminación moderada).
    const cracks = [];
    for (let i = 0; i < 11; i++) {
        const angle = (i / 11) * Math.PI * 2 + rand() * 0.4;
        const start = lavaRadius * (0.95 + rand() * 0.1);
        const end = R * (0.62 + rand() * 0.26);
        const points = [];
        const steps = 6;
        let wobble = 0;
        for (let s = 0; s <= steps; s++) {
            const r = start + (end - start) * (s / steps);
            wobble += (rand() - 0.5) * 0.22;
            const a = angle + wobble * (s / steps);
            points.push([cx + 6 + r * Math.cos(a), cy + 8 + r * 0.9 * Math.sin(a)]);
        }
        cracks.push(points);
    }

    // Escoria: piedras sueltas en las terrazas del cráter.
    const scoria = [];
    for (let i = 0; i < 90; i++) {
        const a = rand() * Math.PI * 2;
        const r = R * (0.4 + rand() * 0.52);
        scoria.push([cx + r * Math.cos(a), cy + r * Math.sin(a), 1.2 + rand() * 2.6, rand() < 0.5 ? 0 : 1]);
    }

    // Relieve: colinas y montes fuera de etiquetas y fronteras.
    const relief = [];
    const minDistance = 30;
    for (let attempt = 0; attempt < 9000 && relief.length < 260; attempt++) {
        const x = 40 + rand() * (input.size - 80);
        const y = 40 + rand() * (input.size - 80);
        if (!input.canPlaceRelief(x, y)) continue;
        if (relief.some(([rx, ry]) => (rx - x) ** 2 + (ry - y) ** 2 < minDistance ** 2)) continue;
        const r = Math.hypot(x - cx, y - cy);
        const kind = r < R * 3.1 ? (rand() < 0.55 ? 'peak' : 'cone') : (rand() < 0.35 ? 'peak' : 'hill');
        relief.push([x, y, kind, 0.8 + rand() * 0.45]);
    }

    // Marcas de oleaje en el mar.
    const waves = [];
    for (let attempt = 0; attempt < 4000 && waves.length < 70; attempt++) {
        const x = 30 + rand() * (input.size - 60);
        const y = 30 + rand() * (input.size - 60);
        if (!input.isOpenSea(x, y)) continue;
        if (waves.some(([wx, wy]) => (wx - x) ** 2 + (wy - y) ** 2 < 70 ** 2)) continue;
        waves.push([x, y, 0.7 + rand() * 0.6]);
    }

    const seaLabels = input.design.seas.map(sea => {
        const a = sea.angle * Math.PI / 180;
        const r = Math.abs(Math.cos(a)) > 0.7 ? 540 : 470;
        return { name: sea.name, x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
    });

    const decor = {
        lava,
        cracks,
        scoria,
        relief,
        waves,
        seaLabels,
        compass: { x: cx, y: 96, r: 46 },
        craterRings: [0.86, 0.71, 0.55].map(scale =>
            input.crater.map(([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale]))
    };

    decorCache.set(input, decor);
    return decor;
}

function reliefGlyph([x, y, kind, s]) {
    if (kind === 'hill') {
        return `<path d="M${f1(x - 10 * s)} ${f1(y + 3 * s)}Q${f1(x)} ${f1(y - 9 * s)} ${f1(x + 10 * s)} ${f1(y + 3 * s)}" class="hl"/>` +
            `<path d="M${f1(x + 1 * s)} ${f1(y - 3 * s)}Q${f1(x + 6 * s)} ${f1(y - 1 * s)} ${f1(x + 9 * s)} ${f1(y + 3 * s)}" class="sh"/>`;
    }
    if (kind === 'cone') {
        return `<path d="M${f1(x - 11 * s)} ${f1(y + 6 * s)}L${f1(x - 3 * s)} ${f1(y - 8 * s)}L${f1(x + 3 * s)} ${f1(y - 8 * s)}L${f1(x + 11 * s)} ${f1(y + 6 * s)}" class="hl"/>` +
            `<path d="M${f1(x + 3 * s)} ${f1(y - 8 * s)}L${f1(x + 11 * s)} ${f1(y + 6 * s)}L${f1(x + 2 * s)} ${f1(y + 6 * s)}Z" class="sf"/>` +
            `<path d="M${f1(x - 3 * s)} ${f1(y - 8 * s)}L${f1(x + 3 * s)} ${f1(y - 8 * s)}" class="ember"/>`;
    }
    return `<path d="M${f1(x - 12 * s)} ${f1(y + 6 * s)}L${f1(x)} ${f1(y - 11 * s)}L${f1(x + 12 * s)} ${f1(y + 6 * s)}" class="hl"/>` +
        `<path d="M${f1(x)} ${f1(y - 11 * s)}L${f1(x + 12 * s)} ${f1(y + 6 * s)}L${f1(x + 2 * s)} ${f1(y + 6 * s)}Z" class="sf"/>`;
}

function backdropDefs() {
    return `
  <defs>
    <radialGradient id="crSea" cx="50%" cy="50%" r="72%">
      <stop offset="0" stop-color="#1b2d31"/>
      <stop offset="0.6" stop-color="#12201f"/>
      <stop offset="1" stop-color="#080f10"/>
    </radialGradient>
    <radialGradient id="crLand" cx="50%" cy="50%" r="60%">
      <stop offset="0" stop-color="#3b3127"/>
      <stop offset="1" stop-color="#2a241d"/>
    </radialGradient>
    <radialGradient id="crCraterFloor" cx="52%" cy="55%" r="55%">
      <stop offset="0" stop-color="#1a0f0b"/>
      <stop offset="0.55" stop-color="#140c09"/>
      <stop offset="1" stop-color="#3a281e"/>
    </radialGradient>
    <radialGradient id="crCraterDepth" cx="40%" cy="36%" r="70%">
      <stop offset="0" stop-color="#000" stop-opacity="0.55"/>
      <stop offset="0.6" stop-color="#000" stop-opacity="0.15"/>
      <stop offset="1" stop-color="#000" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="crLava" cx="50%" cy="50%" r="50%">
      <stop offset="0" stop-color="#ffbf5e"/>
      <stop offset="0.45" stop-color="#e8641e"/>
      <stop offset="1" stop-color="#6e1a08"/>
    </radialGradient>
    <filter id="crGlow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="5" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="crShadow" x="-10%" y="-10%" width="120%" height="120%">
      <feGaussianBlur stdDeviation="9"/>
    </filter>
    <filter id="crPaper" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n"/>
      <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.85  0 0 0 0 0.78  0 0 0 0 0.6  0 0 0 0.07 0"/>
    </filter>
  </defs>`;
}

function craterMarkup(input, decor) {
    const crater = pathFromRing(input.crater);
    return `
  <g id="crCrater">
    <path d="${crater}" fill="url(#crCraterFloor)"/>
    ${decor.craterRings.map((ring, i) => `
    <path d="${pathFromRing(ring)}" fill="none" stroke="#090504" stroke-width="${6 - i}" stroke-opacity="0.85"/>
    <path d="${pathFromRing(ring)}" fill="none" stroke="#6b5140" stroke-width="${2.2 - i * 0.4}" stroke-opacity="0.6" transform="translate(-1.6 -1.8)"/>`).join('')}
    <g fill="#2b1d16">${decor.scoria.map(([x, y, r, tone]) =>
        `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}"${tone ? ' fill="#46332a"' : ''}/>`).join('')}</g>
    <path d="${crater}" fill="url(#crCraterDepth)"/>
    <g filter="url(#crGlow)" opacity="0.72">
      ${decor.cracks.map(points => `<polyline points="${pointsAttr(points)}" fill="none" stroke="#c94a17" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}
    </g>
    <g opacity="0.5">
      ${decor.cracks.map(points => `<polyline points="${pointsAttr(points)}" fill="none" stroke="#ffb067" stroke-width="0.8" stroke-linecap="round"/>`).join('')}
    </g>
    <path d="${pathFromRing(decor.lava)}" fill="url(#crLava)" filter="url(#crGlow)" opacity="0.82"/>
  </g>`;
}

function compassMarkup({ x, y, r }) {
    const pts = (len, angle) => [x + len * Math.cos(angle), y + len * Math.sin(angle)];
    const star = [];
    for (let i = 0; i < 8; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 4;
        const len = i % 2 === 0 ? r : r * 0.55;
        const [tx, ty] = pts(len, a);
        const [lx, ly] = pts(r * 0.16, a - Math.PI / 4);
        const [rx, ry] = pts(r * 0.16, a + Math.PI / 4);
        star.push(`<path d="M${f1(x)} ${f1(y)}L${f1(lx)} ${f1(ly)}L${f1(tx)} ${f1(ty)}Z" fill="#c8b48a" fill-opacity="0.55"/>`);
        star.push(`<path d="M${f1(x)} ${f1(y)}L${f1(rx)} ${f1(ry)}L${f1(tx)} ${f1(ty)}Z" fill="#5c4f3a" fill-opacity="0.7"/>`);
    }
    return `
  <g id="crCompass">
    <circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r * 0.78)}" fill="none" stroke="#c8b48a" stroke-opacity="0.35" stroke-width="1.5"/>
    ${star.join('')}
    <text x="${f1(x)}" y="${f1(y - r - 8)}" text-anchor="middle" font-family="Georgia, serif" font-size="16" font-weight="700" fill="#c8b48a" fill-opacity="0.7">N</text>
  </g>`;
}

function buildBackdropBody(input) {
    const decor = buildDecor(input);
    const coast = pathFromRing(input.coast);
    const size = input.size;
    return `
  <rect width="${size}" height="${size}" fill="url(#crSea)"/>
  <g fill="none" stroke="#3f6a6c" stroke-linejoin="round">
    <path d="${coast}" stroke-width="92" stroke-opacity="0.06"/>
    <path d="${coast}" stroke-width="62" stroke-opacity="0.09"/>
    <path d="${coast}" stroke-width="36" stroke-opacity="0.13"/>
    <path d="${coast}" stroke-width="16" stroke-opacity="0.2"/>
  </g>
  <g fill="none" stroke="#5c8a87" stroke-opacity="0.32" stroke-width="1.6" stroke-linecap="round">
    ${decor.waves.map(([x, y, s]) =>
        `<path d="M${f1(x - 14 * s)} ${f1(y)}q${f1(7 * s)} ${f1(-6 * s)} ${f1(14 * s)} 0t${f1(14 * s)} 0"/>`).join('')}
  </g>
  <path d="${coast}" fill="#000" opacity="0.55" filter="url(#crShadow)" transform="translate(7 10)"/>
  <path d="${coast}" fill="url(#crLand)" stroke="#120f0b" stroke-width="4" stroke-linejoin="round"/>
  ${craterMarkup(input, decor)}
  <g font-family="Georgia, serif" font-style="italic" font-size="25" letter-spacing="3" fill="#8fb1ad" fill-opacity="0.5" text-anchor="middle">
    ${decor.seaLabels.map(sea => `<text x="${f1(sea.x)}" y="${f1(sea.y)}">${escapeXml(sea.name)}</text>`).join('')}
  </g>
  ${compassMarkup(decor.compass)}
  <text x="${f1(size / 2)}" y="${f1(size - 34)}" text-anchor="middle" font-family="Georgia, serif" font-size="20" letter-spacing="6" fill="#c8b48a" fill-opacity="0.55">ELDORIA · EL CRÁTER</text>
  <rect width="${size}" height="${size}" filter="url(#crPaper)"/>`;
}

function buildOverlayBody(input) {
    const decor = buildDecor(input);
    const crater = pathFromRing(input.crater);
    return `
  <g class="relief">
    ${decor.relief.map(reliefGlyph).join('')}
  </g>
  <path d="${crater}" fill="none" stroke="#000" stroke-opacity="0.45" stroke-width="15" stroke-linejoin="round"/>
  <path d="${crater}" fill="none" stroke="#6f5543" stroke-width="8" stroke-linejoin="round"/>
  <path d="${crater}" fill="none" stroke="#b9936b" stroke-opacity="0.75" stroke-width="2.2" stroke-linejoin="round" transform="translate(-1.2 -1.6)"/>
  <path d="${crater}" fill="none" stroke="#e0712a" stroke-opacity="0.18" stroke-width="3" stroke-linejoin="round" transform="translate(1.5 2)"/>`;
}

const OVERLAY_STYLE = `
  <style>
    .relief .hl { fill: none; stroke: #f1e0b6; stroke-opacity: .34; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
    .relief .sh { fill: none; stroke: #000; stroke-opacity: .32; stroke-width: 1.4; stroke-linecap: round; }
    .relief .sf { fill: #000; fill-opacity: .2; stroke: none; }
    .relief .ember { stroke: #ff8a3c; stroke-opacity: .45; stroke-width: 1.6; stroke-linecap: round; }
  </style>`;

function svgOpen(size, extra = '') {
    return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generado por scripts/guerra7/crater-map/generate.js. No editar a mano. -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"${extra}>`;
}

function buildBackdropSvg(input) {
    return `${svgOpen(input.size)}${backdropDefs()}${buildBackdropBody(input)}
</svg>
`;
}

function buildOverlaySvg(input) {
    return `${svgOpen(input.size)}${OVERLAY_STYLE}${buildOverlayBody(input)}
</svg>
`;
}

function castleMarker(x, y) {
    // Castillo vectorial (tres torres almenadas) sobre disco oscuro.
    const s = 1;
    const p = (dx, dy) => `${f1(x + dx * s)} ${f1(y + dy * s)}`;
    return `<g class="cap"><circle cx="${f1(x)}" cy="${f1(y)}" r="17"/>` +
        `<path d="M${p(-10, 9)}L${p(-10, -4)}L${p(-12, -4)}L${p(-12, -10)}L${p(-8, -10)}L${p(-8, -7)}L${p(-5, -7)}L${p(-5, -10)}L${p(-3, -10)}` +
        `L${p(-3, -13)}L${p(0, -13)}L${p(0, -10)}L${p(3, -10)}L${p(3, -13)}L${p(3, -10)}L${p(5, -10)}L${p(5, -7)}L${p(8, -7)}L${p(8, -10)}` +
        `L${p(12, -10)}L${p(12, -4)}L${p(10, -4)}L${p(10, 9)}L${p(3, 9)}L${p(3, 3)}Q${p(0, -1)} ${p(-3, 3)}L${p(-3, 9)}Z"/></g>`;
}

function buildInteractiveSvg(input) {
    const countries = new Map(input.world.countries.map(country => [country.id, country]));
    const nameById = new Map(input.provinces.map(p => [p.id, p.name]));
    const border = input.design.borderColor;

    const provinces = input.provinces.map(province => {
        const country = countries.get(province.zoneId);
        const neighbors = province.neighbors.map(id => nameById.get(id)).join(', ');
        return `<polygon class="prov${province.neutral ? ' neutral' : ''}" data-id="${province.id}" data-name="${escapeXml(province.name)}"` +
            ` data-country="${escapeXml(country.displayName)}" data-type="${country.type}" data-capital="${province.capital}"` +
            ` data-neighbors="${escapeXml(neighbors)}" fill="${country.color}" points="${pointsAttr(province.polygonPx)}">` +
            `<title>${escapeXml(province.name)} · ${escapeXml(country.displayName)}${province.capital ? ' (capital)' : ''}</title></polygon>`;
    }).join('\n    ');

    const hatch = input.provinces.filter(p => p.neutral)
        .map(p => `<polygon points="${pointsAttr(p.polygonPx)}"/>`).join('');

    const labels = input.provinces.map(p =>
        `<text x="${f1(p.labelPx[0])}" y="${f1(p.labelPx[1])}"${p.neutral ? ' class="n"' : ''}>${escapeXml(p.name)}</text>`).join('');

    const capitals = input.provinces.filter(p => p.capital)
        .map(p => castleMarker(p.labelPx[0], p.labelPx[1] - 26)).join('');

    return `${svgOpen(input.size, ' role="img" aria-label="Mapa interactivo de Eldoria: el Cráter"')}${backdropDefs()}
  <style>
    .prov { stroke: ${border}; stroke-width: 2.4; stroke-linejoin: round; fill-opacity: .86; cursor: pointer; transition: fill-opacity .15s; }
    .prov:hover { fill-opacity: 1; stroke: #fff6da; stroke-width: 3.5; }
    .prov.sel { fill-opacity: 1; stroke: #fff6da; stroke-width: 5; }
    .hatch polygon { fill: url(#crHatch); pointer-events: none; }
    .labels text { font: 700 16px Georgia, serif; fill: #fff3d4; stroke: rgba(12,10,8,.92); stroke-width: 4px; paint-order: stroke; text-anchor: middle; dominant-baseline: middle; pointer-events: none; }
    .labels text.n { font-style: italic; fill: #e4dcc8; }
    .cap circle { fill: rgba(16,13,10,.92); stroke: #f0d7a1; stroke-width: 2.5; }
    .cap path { fill: #f5dfac; }
    #info { font: 15px Georgia, serif; fill: #f0e5d0; }
    #info .t { font-size: 20px; font-weight: 700; }
  </style>
  <defs>
    <pattern id="crHatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="10" height="10" fill="none"/>
      <line x1="0" y1="0" x2="0" y2="10" stroke="#e8d5a6" stroke-opacity="0.22" stroke-width="2.2"/>
    </pattern>
  </defs>
  <g id="backdrop">${buildBackdropBody(input)}
  </g>
  <g id="provinces">
    ${provinces}
  </g>
  <g class="hatch">${hatch}</g>
  ${OVERLAY_STYLE}
  <g id="overlay" pointer-events="none">${buildOverlayBody(input)}
  </g>
  <g class="labels">${labels}</g>
  <g id="capitals" pointer-events="none">${capitals}</g>
  <g id="info" transform="translate(24 1268)" pointer-events="none">
    <rect x="0" y="0" width="430" height="108" rx="10" fill="rgba(10,9,7,.78)" stroke="#c8b48a" stroke-opacity=".5"/>
    <text class="t" x="16" y="30" id="infoTitle">Selecciona una provincia</text>
    <text x="16" y="56" id="infoCountry">40 provincias · 12 países · cráter central</text>
    <text x="16" y="82" id="infoNeighbors"></text>
  </g>
  <script><![CDATA[
    (function () {
      var selected = null;
      var title = document.getElementById('infoTitle');
      var countryLine = document.getElementById('infoCountry');
      var neighbors = document.getElementById('infoNeighbors');
      Array.prototype.forEach.call(document.querySelectorAll('.prov'), function (node) {
        node.addEventListener('click', function () {
          if (selected) selected.classList.remove('sel');
          selected = node;
          node.classList.add('sel');
          title.textContent = node.getAttribute('data-name') + (node.getAttribute('data-capital') === 'true' ? ' ♜' : '');
          countryLine.textContent = node.getAttribute('data-country') + (node.getAttribute('data-type') === 'neutral' ? ' · país neutral' : ' · país elegible');
          var list = node.getAttribute('data-neighbors');
          neighbors.textContent = 'Vecinas: ' + (list.length > 52 ? list.slice(0, 50) + '…' : list);
        });
      });
    })();
  ]]></script>
</svg>
`;
}

function buildPreviewData(input) {
    const decor = buildDecor(input);
    const countries = new Map(input.world.countries.map(country => [country.id, country]));
    return {
        size: input.size,
        borderColor: input.design.borderColor,
        coast: input.coast,
        crater: input.crater,
        craterRings: decor.craterRings,
        lava: decor.lava,
        cracks: decor.cracks,
        scoria: decor.scoria,
        relief: decor.relief,
        waves: decor.waves,
        seaLabels: decor.seaLabels,
        compass: decor.compass,
        provinces: input.provinces.map(p => ({
            id: p.id,
            name: p.name,
            neutral: p.neutral,
            capital: p.capital,
            color: countries.get(p.zoneId).color,
            polygon: p.polygonPx,
            label: p.labelPx
        })),
        legend: input.world.countries.map(c => ({
            name: c.displayName,
            color: c.color,
            type: c.type,
            capital: c.capitalProvinceName
        }))
    };
}

module.exports = {
    buildBackdropSvg,
    buildOverlaySvg,
    buildInteractiveSvg,
    buildPreviewData
};
