'use strict';

// Barras de volver compactas en todas las salas, ranking de Contexto (top 5
// + fila propia) y tema oscuro de Contexto.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('main.js compacta las barras de volver de todas las salas al arrancar', () => {
    const main = read('public/js/main.js');
    assert.match(main, /app\.initFloatingWidget\(\);\s*app\.compactBackNavs\(\);/);
    assert.match(main, /root\.querySelectorAll\('\.back-nav'\)/);
    assert.match(main, /button\.setAttribute\('aria-label', name\)/, 'el texto pasa a aria-label');
    assert.match(main, /nav\.classList\.add\(floating \? 'nav-compact' : 'nav-inline-compact'\)/);
});

test('las barras compactas no ocupan fila: van en la esquina y el título comparte línea', () => {
    const css = read('public/css/compact-nav.css');
    assert.match(css, /\.back-nav\.nav-compact \{[^}]*position: absolute !important/);
    assert.match(css, /button\.nav-btn-icon \{[^}]*width: 36px !important/);
    assert.match(css, /\.nav-follow-heading \{[^}]*padding-left: var\(--nav-space/);
    const head = read('views/partials/head.ejs');
    assert.match(head, /compact-nav\.css\?v=/);
});

test('todas las barras de volver de las vistas tienen icono que compactar', () => {
    const dirs = ['views/games', 'views/partials'];
    const navButtons = [];
    for (const dir of dirs) {
        for (const file of fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.ejs'))) {
            const html = read(path.join(dir, file));
            const re = /<div class="back-nav[^"]*"[^>]*>([\s\S]*?)<\/div>/g;
            let match;
            while ((match = re.exec(html))) {
                for (const btn of match[1].matchAll(/<button[^>]*>([^<]*)<\/button>/g)) {
                    navButtons.push({ file, label: btn[1].trim() });
                }
            }
        }
    }
    assert.ok(navButtons.length > 30);
    const icon = /^(\p{Extended_Pictographic}|[⬅←◀])/u;
    // El conmutador «All» de Tier List no es navegación: va dentro de su barra de herramientas.
    const missing = navButtons.filter(b => !icon.test(b.label) && !(b.file === 'tierlist.ejs' && b.label === 'All'));
    assert.deepEqual(missing, []);
});

test('Guerra 7: los botones de volver de cabecera son iconos con nombre accesible', () => {
    const view = read('views/games/guerra7.ejs');
    assert.match(view, /class="g7-back-button g7-back-icon" aria-label="Volver al hub"/);
    assert.match(view, /id="g7PreparationBack" class="g7-combat-back g7-back-icon" aria-label="Volver al mapa"/);
});

test('ranking de Contexto: top 5 y la fila propia si se está fuera', () => {
    const { buildRankingView } = require('../games/contexto');
    const data = { Ana: 50, Bea: 40, Carla: 30, Dani: 20, Eva: 10, Fran: 5, Gema: 1 };

    const outsider = buildRankingView(data, 'gema');
    assert.deepEqual(outsider.map(e => e.name), ['Ana', 'Bea', 'Carla', 'Dani', 'Eva', 'Gema']);
    assert.deepEqual(outsider.at(-1), { name: 'Gema', pts: 1, rank: 7, isMe: true });
    assert.equal(outsider.filter(e => e.isMe).length, 1);

    const insider = buildRankingView(data, 'Carla');
    assert.equal(insider.length, 5);
    assert.equal(insider.find(e => e.isMe).name, 'Carla');

    assert.equal(buildRankingView(data, '').length, 5, 'sin sesión: solo el top 5');
    assert.equal(buildRankingView(data, 'NoExiste').length, 5);
    assert.deepEqual(buildRankingView({}, 'Ana'), []);
});

test('ranking de Contexto: la fila propia sale de la sesión verificada, no del cliente', () => {
    const contexto = require('../games/contexto');
    const ranking = {};
    for (let i = 0; i < 8; i++) ranking[`J${i}`] = 100 - i;
    const view = (socketData, action) => {
        const handlers = new Map();
        const sent = [];
        const socket = { id: `s${Math.random()}`, data: socketData, on: (e, h) => handlers.set(e, h), emit: (e, p) => sent.push({ e, p }) };
        const fsMod = require('node:fs');
        const realRead = fsMod.readFileSync;
        const realExists = fsMod.existsSync;
        fsMod.existsSync = f => String(f).endsWith('ranking_contexto.json') ? true : realExists(f);
        fsMod.readFileSync = (f, ...rest) => String(f).endsWith('ranking_contexto.json') ? JSON.stringify(ranking) : realRead(f, ...rest);
        try {
            contexto.handleSocket({}, socket);
            handlers.get('contexto_action')(action);
        } finally {
            fsMod.readFileSync = realRead;
            fsMod.existsSync = realExists;
        }
        return sent.find(item => item.e === 'contextoRankingData')?.p;
    };

    const spoofed = view({}, { type: 'getRanking', playerName: 'J7', user: 'J7' });
    assert.equal(spoofed.length, 5);
    assert.equal(spoofed.some(e => e.isMe), false);

    const verified = view({ authenticatedUsername: 'J7' }, { type: 'getRanking' });
    assert.equal(verified.length, 6);
    assert.deepEqual(verified.at(-1), { name: 'J7', pts: 93, rank: 8, isMe: true });
});

test('Contexto tiene tema oscuro que sigue al sistema, como el resto del Arcade', () => {
    const css = read('public/css/contexto.css');
    const dark = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
    assert.ok(dark.length > 100);
    for (const selector of ['body:has(#contextoScreen:not(.hidden))', '.ctx-panel', '.ctx-input', '.ctx-card', '.ctx-modal .ctx-modal-card']) {
        assert.ok(dark.includes(selector), selector);
    }
    const client = read('public/js/contexto.js');
    assert.match(client, /row\.className = 'ctx-ranking-row'/);
    assert.match(client, /\(tú\)/);
});
