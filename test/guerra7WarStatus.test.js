'use strict';

// Dic 2026: durante la guerra, franja con país, clan y puesto actual;
// fila única de botones de mando (ataques a la izquierda, defensas a la
// derecha) y Arcadepedia incrustada en el mapa.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('la vista tiene la franja de estado bajo la sala y Arcadepedia dentro del mapa', () => {
    const view = read('views/games/guerra7.ejs');
    assert.match(view, /g7-campaign-room-bar[\s\S]*id="g7CampaignMyStatus"[\s\S]*id="g7CampaignFeedback"/);
    for (const id of ['g7MyStatusNation', 'g7MyStatusClan', 'g7MyStatusRank']) {
        assert.match(view, new RegExp(`id="${id}"`));
    }

    // El botón está dentro del marco del mapa, no debajo.
    const frame = view.slice(view.indexOf('class="g7-map-frame"'), view.indexOf('</section>', view.indexOf('class="g7-map-frame"')));
    assert.match(frame, /id="g7ArcadepediaToggle"/);
    assert.equal(view.match(/id="g7ArcadepediaToggle"/g).length, 1);
});

test('los botones de mando ofrecen retomar ataques y tomar defensas en una sola línea', () => {
    const client = read('public/js/guerra7-campaign.js');
    assert.match(client, /kind: 'defend'/);
    assert.match(client, /type: 'defendProvince', provinceId: battle\.provinceId/);
    assert.match(client, /\[\.\.\.attacks, \.\.\.defenses\]/);
    assert.match(client, /renderMyStatus\(\)/);

    const css = read('public/css/guerra7.css');
    assert.match(css, /#g7CampaignBattleAccess \{\s*display: flex;\s*flex-wrap: nowrap;/);
    assert.match(css, /container-type: inline-size;/);
    assert.match(css, /@container \(max-width: 205px\)/);
    assert.match(css, /\.g7-map-frame #g7ArcadepediaToggle \{\s*position: absolute;/);
});

test('sala: durante la guerra cada jugador recibe su puesto actual', async () => {
    const { startGuerra7Server, join, action } = require('./helpers/guerra7TestServer');
    const server = await startGuerra7Server();

    try {
        const host = await server.connect('ana');
        const guest = await server.connect('beto');
        const { roomId } = await join(host, 'ana');
        await join(guest, 'beto', roomId);

        const waitState = (client, predicate, since) =>
            client.waitFor('guerra7CampaignState', predicate, { since, timeoutMs: 4000 });

        let since = host.mark();
        action(host, { type: 'setClanSelectionMode', mode: 'random' });
        await waitState(host, s => s.clanSelectionMode === 'random', since);

        since = guest.mark();
        action(host, { type: 'selectNation', nationId: 'redoria' });
        action(guest, { type: 'selectNation', nationId: 'verdalia' });
        const lobby = await waitState(guest, s => s.players.filter(p => p.nationId).length === 2, since);
        assert.equal(lobby.viewerPosition, null, 'en el lobby no hay puesto');

        const hostSince = host.mark();
        const guestSince = guest.mark();
        action(host, { type: 'startWar' });

        // El estado completo de la guerra llega con guerra7CampaignStarted.
        const waitStarted = (client, since) =>
            client.waitFor('guerra7CampaignStarted', s => s.phase === 'ACTIVE', { since, timeoutMs: 6000 });
        const [hostState, guestState] = await Promise.all([
            waitStarted(host, hostSince),
            waitStarted(guest, guestSince)
        ]);

        assert.deepEqual(
            [hostState.viewerPosition, guestState.viewerPosition].sort(),
            [1, 2]
        );
    } finally {
        await server.close();
    }
});
