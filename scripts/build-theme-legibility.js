'use strict';

// Genera public/css/theme-legibility.css: capa de legibilidad para los
// colores escritos en línea (style="...") en vistas y scripts.
//
// Los estilos en línea no siguen el tema claro/oscuro. Esta capa los
// corrige con selectores de atributo. Cubre las dos formas en que el
// navegador puede guardar el atributo: tal cual se escribió (#2ed573) y
// normalizada (rgb(46, 213, 115)), que es la que queda en cuanto un
// script toca element.style.
//
//   node scripts/build-theme-legibility.js

const fs = require('node:fs');
const path = require('node:path');

const OUT = path.join(__dirname, '..', 'public', 'css', 'theme-legibility.css');

const rgb = hex => {
    const h = hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex;
    return `rgb(${[0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).join(', ')})`;
};

// Fondos (background / background-color) con este valor.
function backgroundSelectors(values, { element = '' } = {}) {
    const out = [];
    for (const value of values) {
        const isHex = /^[0-9a-f]{3,6}$/i.test(value);
        const written = isHex ? `#${value}` : value;
        for (const prop of ['background', 'background-color']) {
            out.push(`${element}[style*="${prop}:${written}" i]`);
            out.push(`${element}[style*="${prop}: ${written}" i]`);
            if (isHex) out.push(`${element}[style*="${prop}: ${rgb(value)}"]`);
        }
    }
    return out;
}

// Color de texto con este valor (no background-color ni border-color) y
// sin fondo propio en línea: si el elemento pinta su fondo, su texto ya
// va con él.
function textSelectors(values) {
    const out = [];
    for (const value of values) {
        const variants = [`color:${value}`, `color: ${value}`];
        if (/^#[0-9a-f]{3,6}$/i.test(value)) variants.push(`color: ${rgb(value.slice(1))}`);

        for (const variant of variants) {
            const flag = variant.includes('rgb(') ? '' : ' i';
            for (const prefix of ['^=', '*=;', '*=; ']) {
                const [op, sep] = prefix === '^=' ? ['^=', ''] : ['*=', prefix.slice(2)];
                out.push(`[style${op}"${sep}${variant}"${flag}]`);
            }
        }
    }
    return out;
}

const list = selectors => selectors.join(',\n');
// Un solo selector :is(...) (más corto que repetir cada variante).
const group = selectors => `:is(${selectors.join(', ')})`;
const NO_OWN_BACKGROUND = ':not([style*="background" i])';
// Mus conserva su tapete oscuro también en modo claro (variables --mus-*).
const OUTSIDE_MUS = ':where(:not(#musScreen *))'; // :where: sin sumar especificidad

// Fondos claros y saturados: el texto blanco no se lee (contraste < 3).
const BRIGHT = [
    '2ed573', '2ecc71', '26de81', '20bf6b', '32ff7e', '7bed9f', '0be881', '55efc4', '00b894', '1dd1a1',
    '00cec9', '00d2d3', '81ecec', '12cbc4', '2bcbba', '48dbfb', '4bcffa', '18dcff', '7efff5',
    '74b9ff', '70a1ff', '45aaf2', '54a0ff',
    'a29bfe', 'fd79a8', 'ff9ff3', 'fda7df',
    'ffa502', 'f39c12', 'f1c40f', 'e1b12c', 'fbad50', 'feca57', 'eccc68', 'ffeaa7', 'fdcb6e', 'ffd700',
    'ff9f43', 'fed330', 'f7b731', 'ffc048', 'ffdd59', 'e67e22', 'f8af18',
    'badc58', 'a3cb38', 'c4e538', 'b3bbba', 'bac2c2', 'bdc3c7', 'dfe6e9', 'ecf0f1', 'fff', 'ffffff', 'white',
    'ea9b15', '27ae60', '95a5a6'
];

// Paneles oscuros neutros que en modo claro pasan a superficie clara.
const DARK_PANELS = [
    '2f3542', '222', '222222', '1e272e', '2d3436', '2c3e50', '34495e', '353b48', '2f3640',
    '333', '333333', '1a1a1a', '111', '111111', '1e1e1e', '121212', '2b2b2b'
];

// Modo claro: acentos demasiado claros para texto sobre fondo claro.
const LIGHT_TEXT_FIXES = [
    { to: '#0b7a75', from: ['#00cec9', '#00d2d3', '#81ecec', '#1dd1a1', '#55efc4', '#48dbfb', '#0be881', '#12cbc4', '#2bcbba', '#7efff5', '#18dcff', '#00b894'] },
    { to: '#1e7e34', from: ['#2ecc71', '#2ed573', '#4ade80', '#58c322', '#7bed9f', '#26de81', '#32ff7e', '#badc58', '#a3cb38', '#20bf6b', '#27ae60', '#6ab04c', '#44bd32', '#4cd137', '#78e08f'] },
    { to: '#b0127f', from: ['#f368e0', '#fd79a8', '#e84393', '#ff9ff3', '#fda7df'] },
    { to: '#5b3fd1', from: ['#a29bfe', '#a55eea', '#9c88ff', '#d6a2e8', '#be2edd'] },
    { to: '#1d5fa8', from: ['#3498db', '#74b9ff', '#70a1ff', '#45aaf2', '#4bcffa', '#54a0ff', '#2e86de', '#1e90ff', '#00a8ff', '#0984e3'] },
    { to: '#9a5200', from: ['#f39c12', '#ffa502', '#e1b12c', '#f1c40f', '#fbad50', '#feca57', '#eccc68', '#ffeaa7', '#fdcb6e', '#ffd700', '#ff9f43', '#fed330', '#f7b731', '#ffc048', '#ffdd59', '#e67e22'] },
    { to: '#b8321f', from: ['#ff7675', '#e17055', '#fab1a0', '#ff6b6b', '#ff4757', '#f87171'] },
    { to: 'var(--text-muted)', from: ['#aaa', '#aaaaaa', '#bbb', '#ccc', '#b2bec3', '#95a5a6', '#a4b0be', '#7f8fa6', '#dfe6e9', '#bdc3c7', '#94a3b8', '#cbd5e1', '#7f8c8d', '#888', '#888888', '#999', '#999999'] },
    { to: 'var(--text-main)', from: ['#fff', '#ffffff', 'white', '#f5f6fa', '#ecf0f1', '#eee', '#ddd', '#e2e8f0', '#f1f5f9', '#f8fafc'] }
];

// Modo oscuro: textos oscuros escritos para fondo claro.
const DARK_TEXT_FIXES = [
    { to: 'var(--text-main)', from: ['#0f172a', '#34495e', '#2c3e50', '#2f3542', '#222', '#333', '#333333', '#2d3436', '#1e272e', '#111', '#000', 'black'] },
    { to: '#c39bff', from: ['#8e44ad', '#4338ca', '#6c5ce7'] },
    { to: '#ff7675', from: ['#d63031', '#c0392b'] }
];

const css = [];
css.push(`/* Generado por scripts/build-theme-legibility.js: no editar a mano.
   Capa de legibilidad para colores en línea (style="..."), en modo claro
   y oscuro. Se carga la última. */
`);

// .kick-btn pinta su propio fondo (con !important) encima del de la línea.
css.push(`/* --- Ambos modos: texto oscuro sobre fondos claros y saturados ----------- */
/* .kick-btn y .card pintan su propio fondo encima del de la línea. */
html body ${group(backgroundSelectors(BRIGHT))}:not(.kick-btn, .card) {
    color: #0f172a !important;
    text-shadow: none !important;
}

/* Sus hijos con texto blanco en línea, también oscuros. */
html body ${group(backgroundSelectors(BRIGHT))}:not(.kick-btn, .card) :is([style*="color:#fff" i], [style*="color: #fff" i], [style*="color:white" i], [style*="color: white" i], [style*="color: rgb(255, 255, 255)"]) {
    color: #0f172a !important;
    text-shadow: none !important;
}
`);

css.push(`@media (prefers-color-scheme: light) {
    /* Paneles oscuros escritos en línea: superficie clara como el resto
       (también los botones: antes se aclaraba el fondo pero el texto
       seguía en blanco). */
    html body ${group(backgroundSelectors(DARK_PANELS))}:not(.kick-btn)${OUTSIDE_MUS} {
        background: var(--glass-subsurface, #ffffff) !important;
        color: var(--text-main) !important;
        border-color: var(--border-card) !important;
    }
`);

for (const fix of LIGHT_TEXT_FIXES) {
    css.push(`    /* Texto → ${fix.to} */
    ${group(textSelectors(fix.from))}${NO_OWN_BACKGROUND}${OUTSIDE_MUS} {
        color: ${fix.to} !important;
        text-shadow: none !important;
    }
`);
}
css.push('}\n');

css.push('@media (prefers-color-scheme: dark) {\n');
for (const fix of DARK_TEXT_FIXES) {
    css.push(`    /* Texto → ${fix.to} */
    ${group(textSelectors(fix.from))}${NO_OWN_BACKGROUND} {
        color: ${fix.to} !important;
    }
`);
}
css.push('}\n');

const extra = path.join(__dirname, 'theme-legibility.extra.css');
if (fs.existsSync(extra)) css.push(fs.readFileSync(extra, 'utf8'));

fs.writeFileSync(OUT, css.join('\n'));
console.log(`${path.relative(process.cwd(), OUT)}: ${fs.statSync(OUT).size} bytes`);
