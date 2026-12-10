'use strict';

// PERFILIA · etapa 7: el juego está registrado en todas las piezas del
// Arcade (servidor, hub, vista, scripts, menú, visibilidad y etiquetas).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('el servidor carga el módulo y lo trata como juego con sala', () => {
    const server = read('server.js');
    assert.match(server, /perfilia: require\('\.\/games\/perfilia'\)/);
    assert.match(server, /'torres', 'guerra7', 'perfilia'[^\]]*\]\);/, 'cuenta como sala creada (límite de anónimos)');
    assert.match(server, /perfilia: 'perfilia_'/, 'leaveGame saca el socket de su sala');
    assert.match(server, /perfilia: 'PERFILIA'/);
});

test('la vista, el CSS y los scripts se cargan en orden', () => {
    assert.match(read('views/index.ejs'), /include\('games\/perfilia'\)/);
    assert.match(read('views/partials/head.ejs'), /\/css\/perfilia\.css\?v=/);

    const scripts = read('views/partials/scripts.ejs');
    const main = scripts.indexOf('/js/main.js');
    const view = scripts.indexOf('/js/perfilia-view.js');
    const client = scripts.indexOf('/js/perfilia.js');
    assert.ok(main >= 0 && view > main && client > view, 'main.js, después la vista y después el controlador');
    assert.match(scripts, /perfilia-view\.js\?v=\d{8}-/);
    assert.match(scripts, /perfilia\.js\?v=\d{8}-/);
});

test('el hub tiene su tarjeta con un icono que existe', () => {
    const hub = read('views/partials/hub.ejs');
    assert.match(hub, /data-game="perfilia" onclick="app\.selectRoom\('perfilia'\)"/);
    assert.match(hub, /src="\/img\/games\/perfilia\.png"/);
    assert.ok(fs.statSync(path.join(root, 'public', 'img', 'games', 'perfilia.png')).size > 1000);
    assert.match(read('views/partials/admin.ejs'), /<option value="perfilia">PERFILIA<\/option>/);
});

test('el menú abre la pantalla, recupera la sesión y muestra las reglas', () => {
    const main = read('public/js/main.js');
    assert.match(main, /'perfiliaScreen'/);
    assert.match(main, /data\.room === 'perfilia'[\s\S]{0,120}app\.showScreen\('perfiliaScreen'\)[\s\S]{0,60}app\.perfilia\?\.init\?\.\(\)/);
    assert.match(main, /const rooms = \[[^\]]*'perfilia'[^\]]*\];/, 'findActiveSession incluye PERFILIA');
    assert.match(main, /perfilia: `💥 PERFILIA/);
    assert.match(main, /LA LÍNEA ROJA/);
    assert.match(main, /EL LADRILLO/);
    assert.ok(!/CROSS THE LINE/i.test(main), 'no se usa el nombre de la caja');
});

test('empieza en beta (solo Whitelist y Admin) y tiene etiqueta en estadísticas y avisos', () => {
    const { GAMES, DEFAULT_BETA } = require('../lib/gameVisibility');
    assert.ok(GAMES.some(game => game.key === 'perfilia'));
    assert.ok(DEFAULT_BETA.includes('perfilia'));
    assert.match(read('lib/arcadeNotifications.js'), /perfilia: 'PERFILIA'/);
    assert.match(read('lib/playerRoomStats.js'), /perfilia: 'PERFILIA'/);
    assert.match(read('public/js/analytics.js'), /perfilia: 'PERFILIA'/);
});

test('ningún archivo de PERFILIA usa el nombre comercial de la zona', () => {
    const files = [
        'games/perfilia.js', 'lib/perfilia/rules.js', 'lib/perfilia/engine.js', 'lib/perfilia/board.js',
        'public/js/perfilia.js', 'public/js/perfilia-view.js', 'public/css/perfilia.css', 'views/games/perfilia.ejs',
        'data/perfilia/cards.json'
    ];
    for (const file of files) assert.ok(!/CROSS THE LINE/i.test(read(file)), file);
});
