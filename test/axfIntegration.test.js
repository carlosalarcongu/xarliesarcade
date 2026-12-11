'use strict';

// A-X-F · etapa 8: el juego está registrado en el servidor y en las piezas
// compartidas del Arcade (etiquetas, salas con lobby) y
// los Xarcoins solo se dan en multijugador.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('el servidor carga el módulo y lo trata como juego con sala', () => {
    const server = read('server.js');
    assert.match(server, /axf: require\('\.\/games\/axf'\)/);
    assert.match(server, /'perfilia', 'unanimix', 'axf'(, '\w+')*\n\s*\]\);/, 'cuenta como sala creada (límite de anónimos)');
    assert.match(server, /axf: 'axf_'/, 'leaveGame saca el socket de su sala');
    assert.match(server, /axf: 'A-X-F'/);
    const game = read('games/axf.js');
    assert.match(game, /canSocketCreateRoom\(socket\)/);
    assert.match(game, /unregisterCreatedRoom\(GAME_KEY, roomId\)/);
});

test('tiene etiqueta en estadísticas y avisos', () => {
    assert.match(read('lib/arcadeNotifications.js'), /axf: 'A-X-F'/);
    assert.match(read('lib/playerRoomStats.js'), /axf: 'A-X-F'/);
});

test('Xarcoins: 5 por participar y 5 al ganador, solo multijugador y una vez por partida', () => {
    const source = read('games/axf.js');
    assert.match(source, /ARCADE_POINTS = Object\.freeze\(\{ participation: 5, winner: 5 \}\)/);
    assert.match(source, /if \(game\.mode !== MODES\.MULTI \|\| game\.practice\) return \[\];/);
    assert.match(source, /room\.rewardedGameIds\.has\(room\.gameId\)/);
    assert.match(source, /activityRewards\.awardActivity\(/);
    // Ninguna otra vía de puntos.
    assert.doesNotMatch(source, /playerPoints|accountPoints/);
});

test('el icono del hub existe y es propio', () => {
    assert.ok(fs.statSync(path.join(root, 'public', 'img', 'games', 'axf.png')).size > 1000);
});
