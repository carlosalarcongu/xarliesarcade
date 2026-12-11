'use strict';

// SUBASTAX · etapa 8: registro en el servidor, el hub, el menú y las piezas
// compartidas del Arcade; recompensa fija de 5 Xarcoins por la vía central.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('el servidor carga el módulo y lo trata como juego con sala', () => {
    const server = read('server.js');
    assert.match(server, /subastax: require\('\.\/games\/subastax'\)/);
    assert.match(server, /'axf', 'subastax'(, '\w+')*\n\s*\]\);/, 'cuenta como sala creada (límite de anónimos)');
    assert.match(server, /subastax: 'subastax_'/, 'leaveGame saca el socket de su sala');
    assert.match(server, /subastax: 'SUBASTAX'/);
    const game = read('games/subastax.js');
    assert.match(game, /canSocketCreateRoom\(socket\)/);
    assert.match(game, /unregisterCreatedRoom\(GAME_KEY, roomId\)/);
});

test('Xarcoins: 5 fijos por partida completada, por activityRewards y una vez por partida', () => {
    const source = read('games/subastax.js');
    assert.match(source, /ARCADE_POINTS = Object\.freeze\(\{ completed: 5 \}\)/);
    assert.match(source, /room\.rewardedGameIds\.has\(room\.gameId\)/);
    assert.match(source, /activityRewards\.awardActivity\(/);
    assert.match(source, /if \(!host \|\| !seat \|\| !host\.accountId\) return \[\];/, 'UNICELULAR: solo la cuenta del dueño');
    assert.doesNotMatch(source, /playerPoints|accountPoints/);
    assert.doesNotMatch(source, /payload\.points|payload\.reward/, 'el cliente nunca fija la recompensa');
});

test('etiquetas, vista, CSS, scripts, hub, panel y beta', () => {
    assert.match(read('lib/arcadeNotifications.js'), /subastax: 'SUBASTAX'/);
    assert.match(read('lib/playerRoomStats.js'), /subastax: 'SUBASTAX'/);
    assert.match(read('public/js/analytics.js'), /subastax: 'SUBASTAX'/);
    assert.match(read('views/index.ejs'), /include\('games\/subastax'\)/);
    assert.match(read('views/partials/head.ejs'), /\/css\/subastax\.css\?v=/);
    const scripts = read('views/partials/scripts.ejs');
    const main = scripts.indexOf('/js/main.js');
    const view = scripts.indexOf('/js/subastax-view.js');
    const client = scripts.indexOf('/js/subastax.js');
    assert.ok(main >= 0 && view > main && client > view);
    const ejs = read('views/games/subastax.ejs');
    for (const id of ['subastaxScreen', 'subastaxMain', 'subastaxToasts', 'subastaxRoomTag']) assert.match(ejs, new RegExp(`id="${id}"`));
    const hub = read('views/partials/hub.ejs');
    assert.match(hub, /data-game="subastax" onclick="app\.selectRoom\('subastax'\)"/);
    assert.ok(fs.statSync(path.join(root, 'public/img/games/subastax.svg')).size > 500);
    assert.match(read('views/partials/admin.ejs'), /<option value="subastax">SUBASTAX<\/option>/);
    const { GAMES, DEFAULT_BETA } = require('../lib/gameVisibility');
    assert.ok(GAMES.some(game => game.key === 'subastax'));
    assert.ok(DEFAULT_BETA.includes('subastax'));
});

test('el menú abre la pantalla, recupera la sesión y muestra las reglas', () => {
    const main = read('public/js/main.js');
    assert.match(main, /'subastaxScreen'/);
    assert.match(main, /data\.room === 'subastax'[\s\S]{0,120}app\.showScreen\('subastaxScreen'\)[\s\S]{0,60}app\.subastax\?\.init\?\.\(\)/);
    assert.match(main, /const rooms = \[[^\]]*'subastax'(, '\w+')*\];/);
    assert.match(main, /subastax: `🔨 SUBASTAX/);
});
