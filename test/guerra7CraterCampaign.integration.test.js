'use strict';

// Campaña sobre el mapa «El Cráter» con sockets reales: el anfitrión elige
// el mapa en el lobby, entran seis jugadores (el séptimo no), cada uno
// elige una nación distinta y la guerra reparte los doce países con las
// reglas de siempre (elegibles libres → IA de campaña existente; neutrales
// → IA defensiva). El volcánico sigue siendo el mapa por defecto.

const { describe, before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const {
    startGuerra7Server,
    join,
    syncState,
    action
} = require('./helpers/guerra7TestServer');
const CampaignBattles = require('../lib/guerra7/campaignBattleManager');
const MapRegistry = require('../lib/guerra7/mapRegistry');

const NAMES = ['ana', 'beto', 'carla', 'dani', 'eva', 'fede'];
// En una sala no se puede repetir clan.
const CLAN_IDS = ['cazador', 'colosal', 'cavernicola', 'clero', 'bosque', 'cielo'];

async function waitState(client, predicate, since = client.mark()) {
    return client.waitFor('guerra7CampaignState', predicate, { since, timeoutMs: 4000 });
}

describe('Guerra 7 · campaña en el mapa del Cráter', () => {
    let server;
    let clients = [];
    let roomId;

    before(async () => {
        server = await startGuerra7Server();
    });

    after(async () => {
        await server.close();
    });

    test('una sala nueva usa el mapa volcánico y ofrece el Cráter', async () => {
        const host = await server.connect(NAMES[0]);
        clients.push(host);
        const joined = await join(host, NAMES[0]);
        roomId = joined.roomId;

        const { state } = await syncState(host);
        assert.equal(state.mapId, 'volcanic');
        assert.equal(state.maxHumanPlayers, 4);
        assert.equal(state.nations.length, 6);
        assert.deepEqual(state.mapOptions.map(m => m.id), ['volcanic', 'crater']);
        assert.equal(state.mapOptions.find(m => m.id === 'crater').maxHumanPlayers, 6);
    });

    test('solo el anfitrión cambia el mapa y se borran las naciones elegidas', async () => {
        const host = clients[0];
        const guest = await server.connect(NAMES[1]);
        clients.push(guest);
        await join(guest, NAMES[1], roomId);

        let since = host.mark();
        action(host, { type: 'selectNation', nationId: 'redoria' });
        await waitState(host, s => s.players.some(p => p.nationId === 'redoria'), since);

        since = guest.mark();
        action(guest, { type: 'setMap', mapId: 'crater' });
        const error = await guest.waitFor('guerra7CampaignError', () => true, { since });
        assert.match(String(error), /anfitrión/);

        since = host.mark();
        action(host, { type: 'setMap', mapId: 'inexistente' });
        assert.match(String(await host.waitFor('guerra7CampaignError', () => true, { since })), /no disponible/);

        since = host.mark();
        action(host, { type: 'setMap', mapId: 'crater' });
        const state = await waitState(host, s => s.mapId === 'crater', since);

        assert.equal(state.maxHumanPlayers, 6);
        assert.equal(state.nations.length, 12);
        assert.equal(state.provinces.length, 40);
        assert.equal(state.playableNationIds.length, 8);
        assert.equal(state.nations.filter(n => !n.playable).length, 4);
        assert.ok(state.players.every(p => p.nationId === null), 'las naciones del volcánico se descartan');
    });

    test('caben seis participantes y el séptimo es rechazado', async () => {
        for (const name of NAMES.slice(2)) {
            const client = await server.connect(name);
            clients.push(client);
            await join(client, name, roomId);
        }

        const extra = await server.connect('gema');
        await assert.rejects(join(extra, 'gema', roomId), /6 participantes/);

        const { state } = await syncState(clients[0]);
        assert.equal(state.players.filter(p => !p.abandoned).length, 6);

        // Con seis jugadores ya no se puede volver al volcánico (máximo 4).
        const since = clients[0].mark();
        action(clients[0], { type: 'setMap', mapId: 'volcanic' });
        assert.match(String(await clients[0].waitFor('guerra7CampaignError', () => true, { since })), /máximo 4/);
    });

    test('cada jugador elige una nación diferente; las neutrales no se pueden elegir', async () => {
        const { state } = await syncState(clients[0]);
        const playable = state.nations.filter(n => n.playable);
        const neutral = state.nations.find(n => !n.playable);

        let since = clients[0].mark();
        action(clients[0], { type: 'selectNation', nationId: neutral.id });
        assert.match(String(await clients[0].waitFor('guerra7CampaignError', () => true, { since })), /no disponible/);

        for (let i = 0; i < 6; i++) {
            since = clients[i].mark();
            action(clients[i], { type: 'selectNation', nationId: playable[i].id });
            action(clients[i], { type: 'selectClan', clanId: CLAN_IDS[i] });
        }

        since = clients[1].mark();
        action(clients[1], { type: 'selectNation', nationId: playable[0].id });
        assert.match(String(await clients[1].waitFor('guerra7CampaignError', () => true, { since })), /ya está elegida/);

        const final = await waitState(
            clients[0],
            s => s.players.filter(p => p.nationId && p.clanId).length === 6,
            0
        );
        assert.equal(new Set(final.players.map(p => p.nationId)).size, 6);
    });

    test('al iniciar, 6 países humanos, 2 elegibles libres con la IA de siempre y 4 neutrales', async () => {
        const host = clients[0];
        const since = host.mark();
        action(host, { type: 'startWar' });
        const state = await host.waitFor('guerra7CampaignStarted', () => true, { since, timeoutMs: 4000 });

        assert.equal(state.mapId, 'crater');
        assert.equal(state.teams.length, 12);
        assert.equal(state.provinces.length, 40);

        const humans = state.teams.filter(t => t.playerId);
        const freePlayable = state.teams.filter(t => !t.playerId && !t.isNeutral);
        const neutrals = state.teams.filter(t => t.isNeutral);

        assert.equal(humans.length, 6);
        assert.equal(freePlayable.length, 2);
        assert.ok(freePlayable.every(t => t.isBot && t.botRole === 'campaign'), 'misma regla que en el volcánico');
        assert.equal(neutrals.length, 4);
        assert.ok(neutrals.every(t => t.isBot && t.botRole === 'defensive'));

        // Cada país empieza con sus provincias y su capital.
        for (const team of state.teams) {
            const expected = team.isNeutral ? 2 : 4;
            assert.equal(team.provinceCount, expected, team.nationName);
            const capital = state.provinces.find(p => p.id === team.capitalProvinceId);
            assert.equal(capital.ownerCountryId, team.zoneId);
            assert.equal(capital.capital, true);
        }
        assert.equal(state.provinces.filter(p => p.capital).length, 12);
    });
});

test('Cráter: los ataques usan las adyacencias del mapa de la sala', () => {
    const map = MapRegistry.getMap('crater');
    const attacker = map.nations.find(n => n.playable);
    const ownIds = new Set(attacker.provinceIds);

    const adjacentTarget = map.geometry.provinces.find(p =>
        !ownIds.has(p.id) && p.neighbors.some(id => ownIds.has(id)) && !p.capital);
    const farTarget = map.geometry.provinces.find(p =>
        !ownIds.has(p.id) && !p.neighbors.some(id => ownIds.has(id)) && !p.capital);
    assert.ok(adjacentTarget && farTarget);

    const room = {
        id: 'G7-UNIT-0001',
        mapId: 'crater',
        phase: 'ACTIVE',
        campaignStartedAt: Date.now() - 10 * 60 * 1000,
        players: [],
        activeBattles: [],
        teams: map.nations.map(n => ({
            nationId: n.id,
            nationName: n.name,
            zoneId: n.zoneId,
            isNeutral: !n.playable,
            isBot: true
        })),
        provinces: map.provinces.map(p => ({
            ...p,
            ownerCountryId: p.initialControllerCountryId,
            protectionUntil: 0
        }))
    };
    const team = room.teams.find(t => t.nationId === attacker.id);
    const province = id => room.provinces.find(p => p.id === id);

    assert.equal(CampaignBattles.getAttackBlockReason(room, team, province(adjacentTarget.id)), null);
    assert.match(String(CampaignBattles.getAttackBlockReason(room, team, province(farTarget.id))), /front|vecin|adyacen|conect/i);

    // La misma sala sin mapId sigue el mapa volcánico (comportamiento previo).
    const volcanic = MapRegistry.getMap('volcanic');
    assert.equal(volcanic.neighbors.size, 16);
});
