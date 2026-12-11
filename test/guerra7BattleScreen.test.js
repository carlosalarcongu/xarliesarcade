'use strict';

// Guerra 7: pantalla de batalla simplificada y resumen final.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const view = read('views/games/guerra7.ejs');
const combat = read('public/js/guerra7-combat.js');
const campaign = read('public/js/guerra7-campaign.js');
const css = read('public/css/guerra7.css');
const arena = view.slice(view.indexOf('<section id="g7CombatArena"'));

test('sin velocidad, sin «teatro de operaciones», sin números de tiempo ni pie de proyecto', () => {
    assert.doesNotMatch(view, /data-g7-speed|VELOCIDAD/);
    assert.doesNotMatch(view, /TEATRO DE OPERACIONES<\/span>\s*<h2 id="g7ArenaTitle"/);
    // El reloj general de la campaña (10:00) se mantiene; el de la batalla, sin números.
    assert.doesNotMatch(arena, /TIEMPO RESTANTE|id="g7BattleTime"/);
    assert.match(arena, /class="g7-arena-clock" role="img" aria-label="Tiempo restante"/);
    assert.doesNotMatch(view, /CARRILES|12 METROS/);
    assert.doesNotMatch(view, /ARCHIVO DE PROYECTO|NO DISTRIBUIR|class="g7-footer"/);
    assert.doesNotMatch(view + combat, /BattleStats|unidades desplegadas/);
});

test('atacante y defensor muestran el nombre del usuario', () => {
    assert.match(combat, /withUserName\(team\),/);
    assert.match(combat, /\? \(window\.app\?\.myPlayerName \|\| 'Tú'\)\s*: 'Rival CPU';/);
    assert.match(campaign, /attackerPlayerName: playerNameOf\(battle\.attackerNationId\),/);
    assert.match(campaign, /defenderPlayerName: playerNameOf\(battle\.defenderNationId\),/);
});

test('seis slots en 3×2 con el nombre completo y las stats de la seleccionada encima', () => {
    assert.match(view, /id="g7SelectedUnitInfo"[^>]*><\/div>\s*<div id="g7BattleUnitControls"/);
    assert.doesNotMatch(combat, /g7-battle-unit-full-name|<strong>\$\{escapeHtml\(getUnitShortName\(unit\)\)\}<\/strong>/);
    assert.match(combat, /<strong class="g7-selected-unit-name">\$\{escapeHtml\(selected\.name\)\}<\/strong>/);
    assert.match(css, /\.g7-battle-unit-controls \{\s*display: grid !important;\s*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;/);
});

test('el resumen final solo tiene ganador, bandos, coronas y la tropa a elegir con imagen', () => {
    assert.doesNotMatch(combat, /impactos en el frente|tropas desplegadas|% máximo/);
    assert.match(combat, /class="g7-campaign-result-crowns">\+\$\{crowns\} 👑/);
    assert.match(combat, /<span class="g7-campaign-shop-portrait">\$\{renderUnitPortrait\(unit\)\}<\/span>\s*<strong>\$\{escapeHtml\(unit\.name\)\}<\/strong>/);
    assert.doesNotMatch(combat, /formatTime\(snapshot\.elapsedMs\)/, 'sin duración en el resumen');
});

test('sin botones de «ver resultado»: solo se retoman batallas en curso', () => {
    assert.doesNotMatch(campaign, /VER RESULTADO/);
    assert.match(campaign, /\(battles \|\| \[\]\)\.filter\(battle => battle\.status === 'ACTIVE'\)/);
});

test('«Salir de Sala» siempre avisa al servidor y libera la plaza', () => {
    assert.match(campaign, /\/\/ Siempre se avisa:[^\n]*\n[^\n]*\n\s*socket\.emit\('guerra7_campaign_detach', \{/);
    assert.match(campaign, /Volver a entrar ocupa un hueco libre/);
});

test('el mapa no tiene la cabecera «Teatro de operaciones · Territorios conocidos»', () => {
    assert.doesNotMatch(view, /TEATRO DE OPERACIONES|Territorios conocidos/);
});

test('la batalla se juega en 4 carriles, en el servidor y en el cliente', () => {
    const { RULES } = require('../lib/guerra7/combatConfig');
    const View = require('../public/js/guerra7-combat-view.js');
    assert.equal(RULES.battlefield.laneCount, 4);
    assert.match(combat, /const LANE_COUNT = 4;/);
    assert.doesNotMatch(css, /repeat\(8, minmax\(0, 1fr\)\)/);
    assert.doesNotMatch(view, /ocho carriles/i);
    // El fondo ya no trae las 7 líneas pintadas de los 8 carriles.
    assert.doesNotMatch(css, /volcanicField\.png/);
    for (const geometry of [View.getBattlefieldGeometry({ compact: true }), View.getBattlefieldGeometry()]) {
        const lastLaneBottom = geometry.top + 3 * geometry.laneHeight + geometry.laneHeight * 0.42;
        assert.ok(lastLaneBottom <= geometry.height, 'el cuarto carril cabe en el campo');
        assert.ok(lastLaneBottom >= geometry.height * 0.85, 'los carriles ocupan todo el alto');
    }
});

test('«← Mapa» comparte línea con el título GUERRA 7', () => {
    const heading = arena.slice(arena.indexOf('class="g7-arena-heading"'), arena.indexOf('class="g7-arena-toolbar"'));
    assert.match(heading, /id="g7ArenaBack"[\s\S]*id="g7ArenaTitle"/);
    assert.match(combat, /\? '← Mapa'/);
    assert.doesNotMatch(combat, /← VOLVER AL MAPA/);
});

test('en modo claro el reloj de batalla conserva el aro del tiempo', () => {
    const light = css.slice(css.lastIndexOf('GUERRA 7 · BATALLA EN MODO CLARO'));
    assert.match(light, /prefers-color-scheme: light/);
    assert.match(light, /\.g7-arena-clock \{[\s\S]*conic-gradient\([\s\S]*var\(--g7-time-fill\)/);
});

test('las tropas, más grandes, caben en su carril', () => {
    const View = require('../public/js/guerra7-combat-view.js');
    // La figura va de y = -38 (arma) a y = 29 (barra de vida), sin escalar.
    for (const g of [View.getBattlefieldGeometry({ compact: true }), View.getBattlefieldGeometry()]) {
        const half = g.laneHeight * 0.42;
        assert.ok(38 * 1.08 * g.unitScale <= half, 'no se sale por arriba');
        assert.ok(29 * g.unitScale <= half, 'no se sale por abajo');
        assert.ok(38 * 1.08 * g.unitScale >= half * 0.85, 'llena el carril');
    }
});

test('mapa de la sala: sin leyenda ni rótulo de campaña, con selector de Arcadepedia', () => {
    assert.doesNotMatch(view, /g7-map-legend|País neutral<\/span>|CAMPAÑA MULTIJUGADOR · ELDORIA/);
    // Debajo del mapa: después del marco, dentro del panel del mapa.
    const panel = view.slice(view.indexOf('<section class="g7-map-panel"'), view.indexOf('</main>'));
    assert.match(panel, /id="g7MapViewport"[\s\S]*id="g7ArcadepediaToggle"[^>]*aria-pressed="true"/);
    assert.doesNotMatch(view, /g7-map-instruction|ARRASTRA PARA MOVER/);
    assert.match(combat, /const ARCADEPEDIA_KEY = 'guerra7\.arcadepedia';/);
    assert.match(combat, /aside\.classList\.toggle\('g7-arcadepedia-off', !\(on && selected\)\)/);
    assert.match(css, /#g7CampaignTerritoryInfo\.g7-arcadepedia-off \{\s*display: none !important;/);
});

test('«Consejos» va a la derecha de «Salir de Sala» y no hay botones de sonido ni vibración', () => {
    const actions = view.slice(view.indexOf('class="g7-header-actions"'), view.indexOf('class="g7-landing-summary"'));
    assert.match(actions, /Salir de Sala[\s\S]*id="g7TutorialReset"[^>]*>Consejos<\/button>/);
    assert.equal((view.match(/id="g7TutorialReset"/g) || []).length, 1);
    assert.doesNotMatch(view, /Ver tutorial/);
    assert.doesNotMatch(view, /g7ToggleSound|g7ToggleVibration|g7-experience-controls/);
});

test('modo claro de la sala: tarjetas claras y textos oscuros', () => {
    const light = css.slice(css.lastIndexOf('GUERRA 7 · SALA EN MODO CLARO'));
    assert.match(light, /prefers-color-scheme: light/);
    assert.match(light, /\.g7-campaign-shell \{[^}]*background: linear-gradient\(180deg, #fffdf8, #f4ecdf\)/);
    assert.match(light, /\.g7-info-card \.g7-tag \{[^}]*color: #3f3426/);
});

test('el nombre de cada nación aparece sobre su capital (lobby y guerra)', () => {
    const map = require('node:fs').readFileSync('public/js/guerra7.js', 'utf8');
    const css = require('node:fs').readFileSync('public/css/guerra7.css', 'utf8');
    assert.match(map, /class: 'g7-capital-nation'/);
    assert.match(map, /nationLabel\.textContent = capitalNationName\(province\.zoneId\)/);
    // Se actualiza con los nombres de la sala en cada estado.
    assert.match(map, /function applyCampaignPresentation\(\) \{[\s\S]*?#g7CapitalLayer \.g7-capital-nation/);
    assert.match(css, /\.g7-capital-nation \{[^}]*paint-order: stroke;/);
});

test('no se muestra el texto de premios de la dificultad de la IA', () => {
    assert.doesNotMatch(campaign, /difficultyRewardText|· premio|resto sin premio/);
});
