'use strict';

// UNANIMIX · etapa 5: el juego está registrado en todas las piezas del
// Arcade (servidor, hub, vista, scripts, menú, visibilidad y etiquetas).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('el servidor carga el módulo y lo trata como juego con sala', () => {
    const server = read('server.js');
    assert.match(server, /unanimix: require\('\.\/games\/unanimix'\)/);
    assert.match(server, /'guerra7', 'perfilia', 'unanimix'(, '\w+')*\n\s*\]\);/, 'cuenta como sala creada (límite de anónimos)');
    assert.match(server, /unanimix: 'unanimix_'/, 'leaveGame saca el socket de su sala');
    assert.match(server, /unanimix: 'UNANIMIX'/);
});

test('la vista, el CSS y los scripts se cargan en orden', () => {
    assert.match(read('views/index.ejs'), /include\('games\/unanimix'\)/);
    assert.match(read('views/partials/head.ejs'), /\/css\/unanimix\.css\?v=/);
    const scripts = read('views/partials/scripts.ejs');
    const main = scripts.indexOf('/js/main.js');
    const view = scripts.indexOf('/js/unanimix-view.js');
    const client = scripts.indexOf('/js/unanimix.js');
    assert.ok(main >= 0 && view > main && client > view, 'main.js, después la vista y después el controlador');
    const ejs = read('views/games/unanimix.ejs');
    for (const id of ['unanimixScreen', 'uxTop', 'uxMain', 'uxBottom', 'uxToasts', 'uxRoomTag']) assert.match(ejs, new RegExp(`id="${id}"`));
});

test('el hub tiene su tarjeta con un icono propio', () => {
    const hub = read('views/partials/hub.ejs');
    assert.match(hub, /data-game="unanimix" onclick="app\.selectRoom\('unanimix'\)"/);
    assert.match(hub, /src="\/img\/games\/unanimix\.png"/);
    assert.ok(fs.statSync(path.join(root, 'public', 'img', 'games', 'unanimix.png')).size > 1000);
    assert.match(read('views/partials/admin.ejs'), /<option value="unanimix">UNANIMIX<\/option>/);
});

test('el menú abre la pantalla, recupera la sesión y muestra las reglas', () => {
    const main = read('public/js/main.js');
    assert.match(main, /'unanimixScreen'/);
    assert.match(main, /data\.room === 'unanimix'[\s\S]{0,120}app\.showScreen\('unanimixScreen'\)[\s\S]{0,60}app\.unanimix\?\.init\?\.\(\)/);
    assert.match(main, /const rooms = \[[^\]]*'unanimix'(, '\w+')*\];/, 'findActiveSession incluye UNANIMIX');
    assert.match(main, /unanimix: `🟢 UNANIMIX/);
    assert.match(main, /OTRO jugador/);
});

test('empieza en beta (solo Whitelist y Admin) y tiene etiqueta en estadísticas y avisos', () => {
    const { GAMES, DEFAULT_BETA } = require('../lib/gameVisibility');
    assert.ok(GAMES.some(game => game.key === 'unanimix'));
    assert.ok(DEFAULT_BETA.includes('unanimix'));
    assert.match(read('lib/arcadeNotifications.js'), /unanimix: 'UNANIMIX'/);
    assert.match(read('lib/playerRoomStats.js'), /unanimix: 'UNANIMIX'/);
    assert.match(read('public/js/analytics.js'), /unanimix: 'UNANIMIX'/);
});

test('no da puntos del Arcade: la puntuación es interna de la partida', () => {
    const source = read('games/unanimix.js');
    assert.ok(!/activityRewards|awardActivity|playerPoints|accountPoints/.test(source));
});
