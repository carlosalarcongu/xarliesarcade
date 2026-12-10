'use strict';

// Campaña en «España peninsular» con sockets reales: caben 10 jugadores (el
// undécimo no), los 8 clanes se reparten sin repetir y, cuando ya están
// todos elegidos, los dos últimos jugadores pueden repetir clan.

const { describe, before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const { startGuerra7Server, join, syncState, action } = require('./helpers/guerra7TestServer');
const { CLANS } = require('../lib/guerra7/combatConfig');

const NAMES = ['ana', 'beto', 'carla', 'dani', 'eva', 'fede', 'gema', 'hugo', 'ines', 'juan'];

async function waitState(client, predicate, since = client.mark()) {
    return client.waitFor('guerra7CampaignState', predicate, { since, timeoutMs: 5000 });
}

describe('Guerra 7 · campaña de 10 jugadores en España', () => {
    let server;
    const clients = [];
    let roomId;

    before(async () => {
        server = await startGuerra7Server();
    });

    after(async () => {
        await server.close();
    });

    test('el anfitrión elige España y caben diez participantes', async () => {
        const host = await server.connect(NAMES[0]);
        clients.push(host);
        roomId = (await join(host, NAMES[0])).roomId;

        const since = host.mark();
        action(host, { type: 'setMap', mapId: 'iberia' });
        const state = await waitState(host, s => s.mapId === 'iberia', since);
        assert.equal(state.maxHumanPlayers, 10);
        assert.equal(state.nations.length, 12);
        assert.equal(state.provinces.length, 47);
        assert.equal(state.playableNationIds.length, 10);

        for (const name of NAMES.slice(1)) {
            const client = await server.connect(name);
            clients.push(client);
            await join(client, name, roomId);
        }
        const extra = await server.connect('kiko');
        await assert.rejects(join(extra, 'kiko', roomId), /10 participantes/);

        const { state: full } = await syncState(host);
        assert.equal(full.players.filter(p => !p.abandoned).length, 10);
    });

    test('ocho clanes sin repetir; agotados, se puede repetir', async () => {
        const clanIds = Object.keys(CLANS);
        assert.equal(clanIds.length, 8);

        const { state } = await syncState(clients[0]);
        const playable = state.nations.filter(n => n.playable);

        for (let i = 0; i < 7; i++) {
            action(clients[i], { type: 'selectNation', nationId: playable[i].id });
            action(clients[i], { type: 'selectClan', clanId: clanIds[i] });
        }
        await waitState(clients[0], s => s.players.filter(p => p.clanId).length === 7, 0);

        // Mientras quede un clan libre no se puede repetir.
        action(clients[7], { type: 'selectNation', nationId: playable[7].id });
        let since = clients[7].mark();
        action(clients[7], { type: 'selectClan', clanId: clanIds[0] });
        assert.match(String(await clients[7].waitFor('guerra7CampaignError', () => true, { since })), /ya lo ha elegido/);
        action(clients[7], { type: 'selectClan', clanId: 'random' });
        const eight = await waitState(clients[0], s => s.players.filter(p => p.clanId).length === 8, 0);
        assert.equal(eight.players.find(p => p.name === 'hugo').clanId, clanIds[7], 'al azar elige el único libre');

        action(clients[8], { type: 'selectNation', nationId: playable[8].id });
        action(clients[9], { type: 'selectNation', nationId: playable[9].id });
        action(clients[8], { type: 'selectClan', clanId: clanIds[0] });
        action(clients[9], { type: 'selectClan', clanId: 'random' });

        const final = await waitState(
            clients[0],
            s => s.players.filter(p => p.nationId && p.clanId).length === 10,
            0
        );
        assert.equal(final.players.find(p => p.name === 'ines').clanId, clanIds[0]);
        assert.ok(clanIds.includes(final.players.find(p => p.name === 'juan').clanId));
        assert.equal(new Set(final.players.map(p => p.nationId)).size, 10);
    });

    test('al iniciar, diez países humanos y dos neutrales (La Corte y La Mancha)', async () => {
        const host = clients[0];
        const since = host.mark();
        action(host, { type: 'startWar' });
        const state = await host.waitFor('guerra7CampaignStarted', () => true, { since, timeoutMs: 5000 });

        assert.equal(state.mapId, 'iberia');
        assert.equal(state.teams.length, 12);
        assert.equal(state.teams.filter(t => t.playerId).length, 10);
        const neutrals = state.teams.filter(t => t.isNeutral);
        assert.deepEqual(neutrals.map(t => t.nationName).sort(), ['La Corte', 'La Mancha']);
        assert.ok(neutrals.every(t => t.isBot && t.botRole === 'defensive'));
        assert.equal(state.provinces.filter(p => p.capital).length, 12);
    });
});
