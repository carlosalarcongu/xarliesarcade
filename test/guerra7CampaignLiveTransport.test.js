'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const game = fs.readFileSync('games/guerra7.js', 'utf8');
const combat = fs.readFileSync('public/js/guerra7-combat.js', 'utf8');

test('el estado general de campaña se sanea antes de emitirse', () => {
    assert.match(
        game,
        /toSocketPayload\(\s*getPublicState\(room, player\.id\)\s*\)/
    );
});

test('el estado de batalla se sanea antes de emitirse', () => {
    assert.match(
        game,
        /const payload = toSocketPayload\(\s*\{\s*battles:\s*CampaignBattles\.getPublicBattles/s
    );
    assert.match(
        game,
        /socket\.emit\('guerra7CampaignBattleState', payload\)/
    );
});

test('el cliente reconoce la finalización pública de campaña', () => {
    assert.match(
        combat,
        /publicBattle\.status === 'FINISHED'/
    );
    assert.match(
        combat,
        /next\.status = 'finished'/
    );
    assert.match(
        combat,
        /winnerTeamId:\s*finalResult\?\.winnerTeamId/
    );
});

test('las actualizaciones en vivo no reconstruyen el campo SVG', () => {
    assert.match(
        combat,
        /function renderArena\(options = \{\}\)/
    );

    assert.match(
        combat,
        /options\.preserveBattlefield !== true/
    );

    const start = combat.indexOf('function updateCampaignBattle(publicBattle)');
    const end = combat.indexOf('function closeCampaignBattle()', start);
    const update = combat.slice(start, end);

    assert.ok(start >= 0 && end > start);
    assert.match(
        update,
        /renderArena\(\{\s*preserveBattlefield:\s*true\s*\}\)/
    );
});

test('la interfaz distingue las fases activas para compactar su cabecera', () => {
    const campaign = fs.readFileSync(
        'public/js/guerra7-campaign.js',
        'utf8'
    );

    const css = fs.readFileSync('public/css/guerra7.css', 'utf8');

    assert.match(campaign, /g7-is-war/);
    assert.match(css, /g7CampaignEntry\.g7-is-war/);
    assert.match(css, /\.g7-campaign-war-heading p/);
});

test('el marcador y el botón de ataque tienen dimensiones reforzadas', () => {
    const css = fs.readFileSync('public/css/guerra7.css', 'utf8');

    assert.match(css, /\.g7-campaign-action-marker/);
    assert.match(css, /width:\s*70px\s*!important/);
    assert.match(css, /min-height:\s*72px\s*!important/);
});
