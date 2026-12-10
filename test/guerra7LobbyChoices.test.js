'use strict';

// Lobby de Guerra 7: solo quedan tres mapas (volcánico, España y
// Archipiélago), el mapa se elige en un desplegable con vista previa, los
// selectores de duración y dificultad tienen ancho fijo y los clanes se
// muestran en tarjetas cuadradas con sus tropas y su ventaja.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const MapRegistry = require('../lib/guerra7/mapRegistry');
const { CLANS } = require('../lib/guerra7/combatConfig');

test('solo quedan el volcánico, España y el Archipiélago; los borrados no dejan archivos', () => {
    assert.deepEqual(MapRegistry.MAP_IDS, ['volcanic', 'iberia', 'mareas']);
    for (const id of ['crater', 'gelida', 'solano']) {
        assert.equal(MapRegistry.isValidMapId(id), false, id);
        assert.equal(fs.existsSync(path.join(root, 'data/guerra7', id)), false, id);
        assert.equal(fs.existsSync(path.join(root, `public/img/games/${id}Map.svg`)), false, id);
    }
    assert.equal(fs.existsSync(path.join(root, 'scripts/guerra7/crater-map')), false);
    // Una sala antigua con un mapa borrado vuelve al volcánico.
    assert.equal(MapRegistry.getMap('crater').id, 'volcanic');
});

test('cada mapa ofrece una vista previa que existe', () => {
    for (const option of MapRegistry.listMapOptions()) {
        assert.match(option.previewImage, /^\/img\/games\/\w+Map\.(png|svg|webp)$/, option.id);
        assert.ok(fs.existsSync(path.join(root, 'public', option.previewImage)), option.previewImage);
    }
});

test('el mapa se elige en un desplegable con vista previa de todos', () => {
    const source = read('public/js/guerra7-campaign.js');
    assert.match(source, /'toggle-map-menu'/);
    assert.match(source, /aria-haspopup', 'listbox'/);
    assert.match(source, /option\.previewImage/);
    assert.match(source, /event\.key === 'Escape' && mapMenuOpen/);
    const css = read('public/css/guerra7.css');
    assert.match(css, /\.g7-map-menu\[hidden\]/);
});

test('las flechas de duración y dificultad no se mueven al cambiar el valor', () => {
    const css = read('public/css/guerra7.css');
    assert.match(css, /\.g7-campaign-stepper \.g7-campaign-duration-chip \{[^}]*width: 6\.2em/);
    assert.match(css, /\.g7-campaign-stepper \.g7-campaign-difficulty-chip \{[^}]*width: 8\.4em/);
    // En los extremos la flecha se desactiva, no se oculta (no cambia el ancho).
    assert.match(read('public/js/guerra7-campaign.js'), /button\.disabled = !enabled \|\| index < 0/);
});

test('tarjetas de clan algo más altas que anchas con retratos de sus tropas y un resumen corto', () => {
    for (const clan of Object.values(CLANS)) {
        assert.ok(clan.doctrine.summary && clan.doctrine.summary.length <= 30, clan.id);
    }
    assert.match(read('lib/guerra7/combatApi.js'), /summary: clan\.doctrine\.summary/);
    const source = read('public/js/guerra7-campaign.js');
    assert.match(source, /renderUnitPortrait/);
    assert.match(source, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(source, /'g7-clan-perk', clan\.doctrine\?\.summary/);
    const css = read('public/css/guerra7.css');
    assert.match(css, /\.g7-campaign-clan-button \{[^}]*aspect-ratio: 4 \/ 5;[^}]*border-radius: 16px/);
});
