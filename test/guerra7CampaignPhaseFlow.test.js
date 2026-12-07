'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

const campaign = fs.readFileSync(
    path.join(root, 'public/js/guerra7-campaign.js'),
    'utf8'
);

const template = fs.readFileSync(
    path.join(root, 'views/games/guerra7.ejs'),
    'utf8'
);

test('Guerra 7: la fase de batalla utiliza el método real del simulador', () => {
    assert.ok(
        campaign.includes('window.guerra7Combat?.openCampaignBattle'),
        'Debe utilizar openCampaignBattle'
    );

    assert.ok(
        campaign.includes("typeof window.guerra7Combat?.openCampaignBattle !== 'function'"),
        'Debe comprobar que el simulador está disponible'
    );

    assert.equal(
        campaign.includes('openCampaignBattlee'),
        false,
        'No debe quedar la errata openCampaignBattlee'
    );
});

test('Guerra 7: ataque y defensa abren la batalla al recibir su estado', () => {
    for (const [eventName, nextEventName] of [
        ['guerra7CampaignAttackCreated', 'guerra7CampaignDefenseStarted'],
        ['guerra7CampaignDefenseStarted', 'guerra7CampaignBattleError']
    ]) {
        const start = campaign.indexOf(`socket.on('${eventName}'`);
        assert.ok(start >= 0, `Falta el evento ${eventName}`);

        const end = campaign.indexOf(`socket.on('${nextEventName}'`, start);
        assert.ok(end > start, `No se encuentra el final de ${eventName}`);

        const handler = campaign.slice(start, end);

        assert.ok(
            handler.includes('tryOpenPendingCampaignBattle();'),
            `${eventName} debe intentar abrir la batalla pendiente`
        );
    }

    assert.ok(
        campaign.includes('function tryOpenPendingCampaignBattle()'),
        'Debe existir el gestor de transición'
    );

    assert.ok(
        campaign.includes('tryOpenPendingCampaignBattle();'),
        'El estado de batalla debe intentar resolver la transición pendiente'
    );
});

test('Guerra 7: durante la guerra se ocultan las tarjetas de países y provincias', () => {
    const start = campaign.indexOf('function renderWar()');
    const end = campaign.indexOf('function renderAvailableNations()', start);

    assert.ok(start >= 0 && end > start);

    const renderWar = campaign.slice(start, end);

    assert.ok(renderWar.includes("get('g7CampaignTeams')"));
    assert.ok(renderWar.includes("get('g7CampaignTerritories')"));
    assert.ok(renderWar.includes("classList.add('hidden')"));

    assert.ok(
        template.includes(
            'id="g7CampaignTeams"\n                    class="g7-campaign-teams hidden"\n                    hidden'
        ),
        'Las tarjetas de países deben estar ocultas inicialmente'
    );

    assert.ok(
        template.includes(
            'id="g7CampaignTerritories"\n                    class="g7-campaign-territories hidden"'
        ),
        'El listado territorial debe estar oculto inicialmente'
    );
});
