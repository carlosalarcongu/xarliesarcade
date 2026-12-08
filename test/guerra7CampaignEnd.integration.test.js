'use strict';

// Fase 3 · F5/F6/F7 — Fin de campaña con sockets reales: resultado final,
// puntos del arcade (una sola vez por campaña) y revancha.

const { describe, before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const NativeDatabase = require('better-sqlite3');

const {
    startGuerra7Server,
    tick,
    join,
    syncState,
    action
} = require('./helpers/guerra7TestServer');
const loadGameIsolated = require('./helpers/loadGameIsolated');

const CAMPAIGN_MS = 400;

// Con XARLIESARCADE_TEST=1 (runner de un solo proceso), activityRewards se
// niega a escribir en cualquier BD: se comprueba el resultado, no la BD.
const rewardsDbEnabled = () => process.env.XARLIESARCADE_TEST !== '1';

function pointsOf(roomId) {
    const db = new NativeDatabase(loadGameIsolated.databasePath, { readonly: true });
    try {
        return db.prepare(`
            SELECT player, points, reason FROM player_points
            WHERE room = ? ORDER BY player, createdAt
        `).all(roomId);
    } finally {
        db.close();
    }
}

describe('Guerra 7 · fin de campaña, recompensas y revancha', () => {
    let server;
    let host;
    let guest;
    let roomId;
    let previousCampaignMs;

    async function playCampaign() {
        const since = host.mark();
        action(host, { type: 'startWar' });
        await host.waitFor('guerra7CampaignStarted', () => true, { since });

        return host.waitFor(
            'guerra7CampaignState',
            state => state.phase === 'FINISHED' && state.finalResult,
            { since, timeoutMs: 5000 }
        );
    }

    before(async () => {
        previousCampaignMs = process.env.GUERRA7_CAMPAIGN_MS;
        process.env.GUERRA7_CAMPAIGN_MS = String(CAMPAIGN_MS);

        server = await startGuerra7Server();

        host = await server.connect('alicia');
        host.emit('testLogin', 'alicia');
        const session = await join(host, 'alicia');
        roomId = session.roomId;

        guest = await server.connect('bruno');
        guest.emit('testLogin', 'bruno');
        await join(guest, 'bruno', roomId);

        action(host, { type: 'selectClan', clanId: 'cazador' });
        action(guest, { type: 'selectClan', clanId: 'bosque' });
        action(host, { type: 'setSelectionMode', mode: 'random' });
        await tick();
    });

    after(async () => {
        if (previousCampaignMs === undefined) delete process.env.GUERRA7_CAMPAIGN_MS;
        else process.env.GUERRA7_CAMPAIGN_MS = previousCampaignMs;
        await server.close();
    });

    test('al acabar el tiempo se publica vencedor, clasificación y puntos', async () => {
        const state = await playCampaign();

        assert.equal(state.finalResult.reason, 'time');
        assert.ok(state.finalResult.winner, 'hay vencedor');
        assert.equal(state.standings.length, 2);
        assert.equal(state.standings[0].name, state.finalResult.winner.name);

        for (const row of state.standings) {
            assert.ok('conquests' in row && 'defenses' in row && 'eliminated' in row);
        }

        const rewards = Object.fromEntries(state.finalResult.rewards.map(item => [item.name, item.points]));
        assert.equal(rewards[state.standings[0].name], 20 + 15);
        assert.equal(rewards[state.standings[1].name], 20 + 8);

        if (!rewardsDbEnabled()) return;

        const rows = pointsOf(roomId);
        assert.deepEqual(
            rows.map(row => [row.player, row.points]).sort(),
            [[state.standings[0].name, 35], [state.standings[1].name, 28]].sort()
        );
    });

    test('sincronizar o reconectar no vuelve a conceder puntos', async () => {
        await syncState(host);
        await syncState(guest);
        await tick(200);

        if (!rewardsDbEnabled()) return;
        assert.equal(pointsOf(roomId).length, 2);
    });

    test('solo el anfitrión puede pedir la revancha', async () => {
        const since = guest.mark();
        action(guest, { type: 'rematch' });
        const error = await guest.waitFor('guerra7CampaignError', () => true, { since });
        assert.match(error, /anfitrión/);
    });

    test('la revancha vuelve al lobby conservando jugadores y clanes', async () => {
        const since = guest.mark();
        action(host, { type: 'rematch' });
        const state = await guest.waitFor('guerra7CampaignRematch', () => true, { since });

        assert.equal(state.phase, 'LOBBY');
        assert.equal(state.roomId, roomId);
        assert.equal(state.finalResult, null);
        assert.equal(state.standings, null);
        assert.deepEqual(state.players.map(player => player.name).sort(), ['alicia', 'bruno']);
        assert.ok(state.provinces.every(province =>
            province.ownerCountryId === province.initialControllerCountryId
        ));
    });

    test('la segunda campaña concede sus propios puntos, también una sola vez', async () => {
        const state = await playCampaign();
        assert.equal(state.finalResult.reason, 'time');

        await syncState(host);
        await tick(200);

        if (!rewardsDbEnabled()) return;
        const rows = pointsOf(roomId);
        assert.equal(rows.length, 4, 'dos campañas × dos jugadores');
        for (const name of ['alicia', 'bruno']) {
            assert.equal(rows.filter(row => row.player === name).length, 2);
        }
    });
});
