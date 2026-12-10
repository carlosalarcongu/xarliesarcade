'use strict';

// Guerra 7 · rendimiento en navegadores lentos o en ahorro (v1.2.3.6).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const Perf = require('../public/js/guerra7-perf.js');

const read = file => fs.readFileSync(file, 'utf8');

test('modo ligero: Firefox, reducir movimiento, ahorro de datos o lentitud previa', () => {
    const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
    const chrome = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

    assert.equal(Perf.detectLiteReason({ userAgent: firefox }), 'firefox');
    assert.equal(Perf.detectLiteReason({ userAgent: chrome }), null);
    assert.equal(Perf.detectLiteReason({ userAgent: chrome, reducedMotion: true }), 'reduced-motion');
    assert.equal(Perf.detectLiteReason({ userAgent: chrome, saveData: true }), 'save-data');
    assert.equal(Perf.detectLiteReason({ userAgent: chrome, sessionSlow: true }), 'slow');
    // Forzado a mano en ambos sentidos.
    assert.equal(Perf.detectLiteReason({ userAgent: firefox, override: 'off' }), null);
    assert.equal(Perf.detectLiteReason({ userAgent: chrome, override: 'on' }), 'manual');
});

test('la sonda de fotogramas detecta una batalla a tirones e ignora pausas', () => {
    const fast = Perf.createFrameProbe({ sampleFrames: 10 });
    let slow = false;
    for (let i = 0; i < 10; i += 1) slow = fast.add(16.7) || slow;
    assert.equal(slow, false, '60 fps no es lento');

    const sluggish = Perf.createFrameProbe({ sampleFrames: 10 });
    slow = false;
    for (let i = 0; i < 10; i += 1) slow = sluggish.add(40) || slow;
    assert.equal(slow, true, '25 fps sí');

    const paused = Perf.createFrameProbe({ sampleFrames: 10 });
    slow = false;
    paused.add(5000);
    for (let i = 0; i < 10; i += 1) slow = paused.add(16.7) || slow;
    assert.equal(slow, false, 'una pestaña oculta no cuenta');
});

test('en modo ligero la batalla se dibuja a unos 30 fps', () => {
    const classes = new Set();
    const win = {
        document: { documentElement: { classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) } } },
        navigator: { userAgent: 'Firefox/133.0' },
        localStorage: { getItem: () => null, setItem() {} },
        sessionStorage: { getItem: () => null, setItem() {} },
        matchMedia: () => ({ matches: false })
    };
    const perf = Perf.createBrowserPerf(win);
    assert.equal(perf.isLite(), true);
    assert.ok(classes.has('g7-lite'));

    let drawn = 0;
    for (let t = 0; t < 1000; t += 1000 / 60) if (perf.frame(t)) drawn += 1;
    assert.ok(drawn >= 28 && drawn <= 32, `fotogramas dibujados en 1 s: ${drawn}`);
});

test('las flechas y los tajos no usan filtros de desenfoque en cada fotograma', () => {
    const combat = read('public/js/guerra7-combat.js');
    const css = read('public/css/guerra7.css');
    const projectiles = combat.slice(combat.indexOf('function renderAnimatedProjectiles'), combat.indexOf('function createVictoryTroops'));
    assert.doesNotMatch(projectiles, /filter="url\(#g7ProjectileGlow\)"/);
    assert.doesNotMatch(projectiles, /g7-projectile-halo|feGaussianBlur/);
    assert.match(css, /\.g7-melee-swing \{[^}]*filter: none;/);
    assert.match(css, /\.g7-unit-sprite\.is-swinging \.g7-melee-swing \{\s*filter: drop-shadow/);
    // Sin escrituras repetidas en el DOM ni modo ligero olvidado.
    assert.match(combat, /if \(node\.g7Transform !== transform\)/);
    assert.match(combat, /window\.guerra7Perf\.frame\(performance\.now\(\)\)/);
    assert.match(css, /html\.g7-lite #guerra7Screen \*,[\s\S]*?filter: none !important;/);
    assert.doesNotMatch(css, /#g7CampaignMapSlot \.g7-map-controls button \{[^}]*backdrop-filter/);
});

test('el mapa volcánico usa una imagen ligera y el módulo se carga antes del combate', () => {
    const scripts = read('views/partials/scripts.ejs');
    const geometry = JSON.parse(read('volcanic_provinces.json'));
    assert.equal(geometry.image.file, 'volcanicMap.webp');
    assert.ok(fs.statSync('public/img/games/volcanicMap.webp').size < 400 * 1024);
    assert.ok(scripts.indexOf('guerra7-perf.js') >= 0);
    assert.ok(scripts.indexOf('guerra7-perf.js') < scripts.indexOf('guerra7-combat.js'));
});

test('las flechas son finas y trazan una parábola hacia su objetivo', () => {
    const combat = read('public/js/guerra7-combat.js');
    const projectiles = combat.slice(combat.indexOf('function renderAnimatedProjectiles'), combat.indexOf('function createVictoryTroops'));
    // Apunta a la posición actual de su objetivo y sube y baja (4·t·(1−t)).
    assert.match(projectiles, /unitXById\.get\(String\(projectile\.targetIdAtLaunch\)\)/);
    assert.match(projectiles, /lift = height \* 4 \* t \* \(1 - t\)/);
    assert.match(projectiles, /rotate\(\$\{angle\.toFixed\(1\)\}\)/);
    // Las balas van rectas y la roca del golem rueda.
    assert.match(projectiles, /if \(!rolling && !bullet\)/);
    // Flecha sin brillo y con trazo fino.
    assert.match(projectiles, /<path d="M -10 0 L 8 0" stroke="#d9c7a3" stroke-width="1\.4"/);
});
