'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const map = fs.readFileSync('public/js/guerra7.js', 'utf8');
const server = fs.readFileSync('games/guerra7.js', 'utf8');
const campaign = fs.readFileSync('public/js/guerra7-campaign.js', 'utf8');
const css = fs.readFileSync('public/css/guerra7.css', 'utf8');
const scripts = fs.readFileSync('views/partials/scripts.ejs', 'utf8');
const head = fs.readFileSync('views/partials/head.ejs', 'utf8');
const hub = fs.readFileSync('views/partials/hub.ejs', 'utf8');

test('Guerra 7: el hub abre directamente la modalidad activa', () => {
    const fs = require('node:fs');
    const path = require('node:path');

    const hub = fs.readFileSync(
        path.join(__dirname, '../views/partials/hub.ejs'),
        'utf8'
    );

    assert.match(hub, /app\.selectRoom\('guerra7'\)/);
    assert.doesNotMatch(hub, /VISTA PREVIA DEL MAPA/);
    assert.doesNotMatch(hub, /window\.guerra7\.open\(\)/);
});

test('Guerra 7: el mapa admite sincronización del propietario territorial', () => {
    assert.match(map, /function setCampaignState/);
    assert.match(map, /ownerCountryId/);
    assert.match(map, /applyCampaignPresentation/);
    assert.match(map, /g7-campaign-owned/);
});

test('Guerra 7: el mapa identifica fronteras atacables y batallas activas', () => {
    assert.match(map, /isFrontier/);
    assert.match(map, /g7-campaign-attackable/);
    assert.match(map, /g7-campaign-under-attack/);
    assert.match(map, /battle\.status === 'ACTIVE'/);
});

test('Guerra 7: la campaña recibe estados de batalla y ordena ataques', () => {
    assert.match(campaign, /guerra7CampaignBattleState/);
    assert.match(campaign, /guerra7CampaignAttackCreated/);
    assert.match(campaign, /type: 'attackProvince'/);
    assert.match(campaign, /renderProvinceAction/);
    assert.match(map, /provinceId: province\.id/);
});

test('Guerra 7: el listado territorial utiliza el propietario actual', () => {
    assert.match(
        campaign,
        /province\.ownerCountryId === team\.zoneId/
    );
});

test('Guerra 7: los objetivos y órdenes tienen estilos diferenciados', () => {
    assert.match(css, /g7-campaign-attackable/);
    assert.match(css, /g7-campaign-under-attack/);
    assert.match(css, /g7-campaign-attack-button/);
});

test('Guerra 7: sincroniza la sala sin esperar a la cartografía', () => {
    const initStart = campaign.indexOf('    function init() {');
    const initEnd = campaign.indexOf(
        '    window.guerra7Campaign = {',
        initStart
    );

    assert.ok(initStart >= 0 && initEnd > initStart);

    const initBlock = campaign.slice(initStart, initEnd);

    assert.ok(
        campaign.includes('if (!state || !catalog || !world) return;'),
        'El renderizado debe esperar a los datos de campaña'
    );

    const syncPosition = initBlock.indexOf('requestCampaignSync();');
    const sourcesPosition = initBlock.indexOf('loadSources()');
    const mapPosition = initBlock.indexOf('window.guerra7.init()');

    assert.ok(syncPosition >= 0, 'Debe solicitar la sincronización');
    assert.ok(sourcesPosition > syncPosition);
    assert.ok(mapPosition > syncPosition);

    assert.ok(
        !initBlock.includes('Promise.all([loadSources(), mapInitialization])'),
        'La sincronización no debe depender de ambas cargas'
    );
});


test('Guerra 7: invalida la caché de los recursos modificados', () => {
    const mapVersion = '20261208-lobby3';
    const campaignVersion = '20261209-xarcoins1';

    assert.ok(scripts.includes('/js/guerra7.js?v=' + mapVersion));
    assert.ok(scripts.includes('/js/guerra7-campaign.js?v=' + campaignVersion));
    assert.ok(head.includes('/css/guerra7.css?v=20261209-notify2'));
});


test('Guerra 7: sincronización devuelve un error si no encuentra la sala', () => {
    assert.match(server, /guerra7CampaignSyncError/);
    assert.match(server, /ROOM_NOT_FOUND/);
    assert.match(server, /Object\.hasOwn\(rooms, roomId\)/);
});

test('Guerra 7: sincronización valida que el socket pertenezca a la sala', () => {
    assert.match(server, /getPlayerForSocket\(room, socket\)/);
    assert.match(server, /PLAYER_NOT_FOUND/);
    assert.match(server, /guerra7CampaignSyncReady/);
});

test('Guerra 7: el cliente limita la espera y reintenta al reconectar', () => {
    assert.match(campaign, /function requestCampaignSync/);
    assert.match(campaign, /setTimeout\(\(\) =>/);
    assert.match(campaign, /guerra7CampaignSyncError/);
    assert.match(campaign, /socket\.once\('connect'/);
    assert.match(campaign, /requestCampaignSync\(\)/);
});

test('Guerra 7 Fase 3A: muestra países compactos, mapa, ejército y acciones territoriales', () => {
    const fs = require('node:fs');

    const view = fs.readFileSync(
        'views/games/guerra7.ejs',
        'utf8'
    );

    const client = fs.readFileSync(
        'public/js/guerra7-campaign.js',
        'utf8'
    );

    const mapClient = fs.readFileSync(
        'public/js/guerra7.js',
        'utf8'
    );

    const server = fs.readFileSync(
        'games/guerra7.js',
        'utf8'
    );

    const manager = fs.readFileSync(
        'lib/guerra7/campaignBattleManager.js',
        'utf8'
    );

    assert.ok(view.includes('g7CampaignTeams'));
    assert.ok(view.includes('g7CampaignMapSlot'));
    assert.ok(view.includes('g7CampaignArmyChoices'));
    assert.ok(view.includes('g7CampaignActionLayer'));

    assert.ok(client.includes('renderArmy'));
    assert.ok(client.includes('setArmy'));
    assert.ok(client.includes('defendProvince'));
    assert.ok(mapClient.includes('g7-campaign-action-marker'));

    assert.ok(server.includes("action.type === 'setArmy'"));
    assert.ok(server.includes("action.type === 'defendProvince'"));

    assert.ok(manager.includes('function setArmySelection'));
    assert.ok(manager.includes('function startDefense'));
});
