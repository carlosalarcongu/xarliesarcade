'use strict';

// A-X-F · etapa 8: tarjeta del hub, vista, CSS, scripts, menú y reglas.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('la vista, el CSS y los scripts se cargan en orden', () => {
    assert.match(read('views/index.ejs'), /include\('games\/axf'\)/);
    assert.match(read('views/partials/head.ejs'), /\/css\/axf\.css\?v=/);
    const scripts = read('views/partials/scripts.ejs');
    const main = scripts.indexOf('/js/main.js');
    const view = scripts.indexOf('/js/axf-view.js');
    const client = scripts.indexOf('/js/axf.js');
    assert.ok(main >= 0 && view > main && client > view, 'main.js, después la vista y después el controlador');
    const ejs = read('views/games/axf.ejs');
    for (const id of ['axfScreen', 'axfTop', 'axfMain', 'axfBottom', 'axfToasts', 'axfRoomTag']) assert.match(ejs, new RegExp(`id="${id}"`));
});

test('el hub tiene su tarjeta y el panel de administración la opción', () => {
    const hub = read('views/partials/hub.ejs');
    assert.match(hub, /data-game="axf" onclick="app\.selectRoom\('axf'\)"/);
    assert.match(hub, /src="\/img\/games\/axf\.png"/);
    assert.match(read('views/partials/admin.ejs'), /<option value="axf">A-X-F<\/option>/);
});

test('empieza en beta: solo Whitelist y Admin lo ven y entran', () => {
    const { GAMES, DEFAULT_BETA } = require('../lib/gameVisibility');
    assert.ok(GAMES.some(game => game.key === 'axf' && game.label === 'A-X-F'));
    assert.ok(DEFAULT_BETA.includes('axf'));
});

test('el menú abre la pantalla, recupera la sesión y muestra las reglas', () => {
    const main = read('public/js/main.js');
    assert.match(main, /'axfScreen'/);
    assert.match(main, /data\.room === 'axf'[\s\S]{0,120}app\.showScreen\('axfScreen'\)[\s\S]{0,60}app\.axf\?\.init\?\.\(\)/);
    assert.match(main, /const rooms = \[[^\]]*'axf'(, '\w+')*\];/, 'findActiveSession incluye A-X-F');
    assert.match(main, /axf: `🎨 A-X-F/);
    assert.match(main, /10 − 2 × distancia/);
    assert.match(read('public/js/analytics.js'), /axf: 'A-X-F'/);
});
