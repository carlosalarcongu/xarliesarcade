'use strict';

// Podio final de El MÁS / Anécdotas y visibilidad del aviso de puntos.
//
// - Un jugador desconectado guarda un temporizador (Timeout) en su objeto:
//   enviarlo por socket desbordaba la pila al serializar y el podio no
//   llegaba (y el proceso caía). El podio solo lleva nombre y puntos.
// - El podio de El MÁS viaja con el estado para que showScreen (que cierra
//   los modales) no lo oculte.
// - El aviso queda por encima de la ventana de resultados mientras dura.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('el podio de El MÁS solo envía nombre y puntos de los 3 primeros', () => {
    const src = read('games/elmas.js');
    assert.match(src, /function podiumOf\(room\)/);
    assert.match(src, /\.slice\(0, 3\)\s*\.map\(p => \(\{ name: p\.name, score: p\.score \}\)\)/);
    assert.match(src, /podium: room\.roundStage === 'PODIUM' \? podiumOf\(room\) : null/);
    // Lo que se envía en showPodium es ese podio limpio.
    assert.match(src, /const sorted = podiumOf\(room\);/);

    // Un objeto con temporizador activo no se puede serializar; el podio sí.
    const timer = setTimeout(() => {}, 60_000);
    const player = { name: 'ana', score: 4, timeout: timer };
    const podium = [player].map(p => ({ name: p.name, score: p.score }));
    clearTimeout(timer);
    assert.deepEqual(JSON.parse(JSON.stringify(podium)), [{ name: 'ana', score: 4 }]);
});

test('Anécdotas tampoco envía los objetos internos en el podio', () => {
    const src = read('games/anecdotas.js');
    assert.doesNotMatch(src, /emit\('showPodium', sorted\)/);
    assert.match(src, /sorted\.map\(p => \(\{ name: p\.name, score: p\.score \}\)\)/);
});

test('el cliente de El MÁS pinta el podio desde el estado de la sala', () => {
    const src = read('public/js/elmas.js');
    assert.match(src, /app\.elmas\.renderPodium = /);
    assert.match(src, /roundStage === 'PODIUM' && data\.podium\) app\.elmas\.renderPodium\(data\.podium\)/);
});

test('el aviso se ve sobre la ventana de resultados y sin barra vertical', () => {
    const css = read('public/css/arcade-notify.css');
    assert.match(css, /#floatingUserWidget\.has-notification \{\s*z-index: 100002 !important;/);
    assert.doesNotMatch(css, /border-left:/);
    // La barra horizontal que se acorta se mantiene.
    assert.match(css, /\.arcade-notify-timer \{[^}]*animation-name: arcade-notify-countdown;/);
});
