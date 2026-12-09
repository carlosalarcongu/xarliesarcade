'use strict';

// Guerra 7: al entrar en una sala se va directo al lobby de la campaña, no
// al campo de entrenamiento, sea cual sea la modalidad global del panel.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('la vista del mapa muestra el lobby si el jugador está en una sala', () => {
    const combat = read('public/js/guerra7-combat.js');
    assert.match(combat, /let inCampaignRoom = false;/);
    assert.match(combat, /const showCampaign = inCampaignRoom \|\| gameMode === 'campaign';/);
    assert.match(combat, /get\('g7CombatEntry'\),\s*!isMap \|\| showCampaign \|\| gameMode !== 'simulation'/);
    assert.match(combat, /get\('g7CampaignEntry'\),\s*!isMap \|\| !showCampaign/);
    assert.match(combat, /setCampaignRoom,\s*openCampaignBattle/);
});

test('la campaña lo activa al entrar y lo desactiva al salir', () => {
    const campaign = read('public/js/guerra7-campaign.js');
    assert.match(campaign, /function init\(\) \{\s*\/\/[^\n]*\n\s*window\.guerra7Combat\?\.setCampaignRoom\?\.\(true\);/);
    assert.match(campaign, /window\.guerra7Combat\?\.setCampaignRoom\?\.\(false\);\s*window\.guerra7Combat\?\.openMap\?\.\(\);/);
});

test('los scripts de Guerra 7 cambian de versión para no usar la caché', () => {
    const scripts = read('views/partials/scripts.ejs');
    assert.match(scripts, /guerra7-combat\.js\?v=20261209-guerra2/);
    assert.match(scripts, /guerra7-campaign\.js\?v=20261209-guerra2/);
});

test('el lobby no tiene cintas de obra y es compacto, con listas a dos columnas', () => {
    const combat = read('public/js/guerra7-combat.js');
    const css = read('public/css/guerra7.css');
    const view = read('views/games/guerra7.ejs');
    assert.doesNotMatch(combat, /g7-works-tape/, 'ya no se crean las cintas');
    assert.match(css, /\.g7-works-tapes \{ display: none !important; \}/);
    assert.doesNotMatch(view, /g7-campaign-heading-compact/, 'la duración va dentro de la franja de la sala');
    assert.match(view, /class="g7-campaign-room-bar">[\s\S]*g7-campaign-duration-chip[\s\S]*id="g7CampaignCopyRoom"/);
    assert.match(css, /#g7CampaignEntry \.g7-campaign-nations,\s*html body #guerra7Screen #g7CampaignEntry \.g7-campaign-clans \{\s*display: grid !important;\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) !important;/);
    assert.match(read('views/partials/head.ejs'), /guerra7\.css\?v=20261209-guerra2/);
});

test('el lobby muestra el título en carta, sin avisos de sincronización ni naciones neutrales', () => {
    const view = read('views/games/guerra7.ejs');
    const campaign = read('public/js/guerra7-campaign.js');
    const css = read('public/css/guerra7.css');
    assert.match(view, /<h1 id="g7Title" class="g7-title-card">GUERRA 7<\/h1>/);
    assert.match(css, /#g7Title\.g7-title-card \{[^}]*font-family: 'Bebas Neue'/);
    assert.doesNotMatch(campaign, /Sala sincronizada correctamente/);
    assert.doesNotMatch(campaign, /La guerra ha comenzado\. ¡Defiende tu nación/);
    assert.match(campaign, /for \(const nation of state\.nations\.filter\(item => item\.playable\)\)/);
});

test('en la sala, tocar el mapa muestra la ficha del país y la provincia', () => {
    const combat = read('public/js/guerra7-combat.js');
    const map = read('public/js/guerra7.js');
    assert.match(combat, /placeTerritoryInfo\(showCampaign\);/);
    assert.match(combat, /roomAside\.id = 'g7CampaignTerritoryInfo';/);
    assert.match(map, /<span class="g7-section-kicker">PROVINCIA<\/span>/);
    assert.match(map, /<section class="g7-province-country">/);
    assert.match(map, /campaignState\.provinces\.filter\(item => item\.ownerCountryId === ownerZoneId\)/, 'provincias actuales del dueño');
});

test('el mapa se mueve con un dedo y se amplía con el pellizco', () => {
    const map = read('public/js/guerra7.js');
    const css = read('public/css/guerra7.css');
    assert.match(map, /if \(pointers\.size === 2\) \{\s*startPinch\(\);/);
    assert.match(map, /pinch\.width \* pinch\.distance \/ distance/);
    // Una sola escala para los dos ejes: el mapa sigue al dedo aunque no
    // llene el recuadro (preserveAspectRatio «meet»).
    assert.match(map, /screenDx \* panStart\.scale/);
    assert.match(map, /screenDy \* panStart\.scale/);
    // La captura solo al empezar a arrastrar, para que el toque llegue a la provincia.
    assert.doesNotMatch(map, /svg\.setPointerCapture\(event\.pointerId\);\s*\}\);/);
    assert.match(css, /#g7MapSvg \{\s*touch-action: none !important;/);
});

