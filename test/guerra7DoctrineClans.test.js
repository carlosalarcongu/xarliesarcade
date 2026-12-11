'use strict';

// Dic 2026 (v1.2.3.10): clanes de doctrina pura (Rayo y Titán) y reparto
// de clanes al azar configurado en el lobby (sin botón «Al azar»).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const Simulator = require('../lib/guerra7/combatSimulator');
const {
    CLANS,
    UNITS,
    COMMON_UNIT_IDS,
    applyDoctrineToStat
} = require('../lib/guerra7/combatConfig');

test('Rayo y Titán no traen tropas propias, solo las tres comunes', () => {
    for (const id of ['rayo', 'titan']) {
        assert.deepEqual(CLANS[id].exclusiveUnitIds, []);
        assert.deepEqual(CLANS[id].initialUnitIds, COMMON_UNIT_IDS);
        assert.ok(CLANS[id].doctrine.summary.length <= 30, id);
    }
});

test('Rayo recluta, avanza y ataca más deprisa', () => {
    const base = UNITS.warrior;
    assert.ok(applyDoctrineToStat('rayo', 'warrior', 'launchCooldownMs', base.launchCooldownMs) < base.launchCooldownMs);
    assert.ok(applyDoctrineToStat('rayo', 'warrior', 'speedMps', base.speedMps) > base.speedMps);
    assert.ok(applyDoctrineToStat('rayo', 'archer', 'attackCooldownMs', 1000) < 1000);
    assert.equal(applyDoctrineToStat('rayo', 'warrior', 'health', base.health), base.health);
    assert.equal(applyDoctrineToStat('rayo', 'warrior', 'damage', base.damage), base.damage);
});

test('Titán tiene más vida y daño, pero recluta, avanza y ataca más despacio', () => {
    const base = UNITS.warrior;
    assert.ok(applyDoctrineToStat('titan', 'warrior', 'health', base.health) > base.health);
    assert.ok(applyDoctrineToStat('titan', 'warrior', 'damage', base.damage) > base.damage);
    assert.ok(applyDoctrineToStat('titan', 'warrior', 'launchCooldownMs', base.launchCooldownMs) > base.launchCooldownMs);
    assert.ok(applyDoctrineToStat('titan', 'warrior', 'speedMps', base.speedMps) < base.speedMps);
    assert.ok(applyDoctrineToStat('titan', 'archer', 'attackCooldownMs', 1000) > 1000);
});

test('en batalla, la doctrina cambia la velocidad de ataque de cada tropa', () => {
    const battle = Simulator.createBattle({
        battleId: 'doctrinas',
        laneSpacingM: 1,
        randomSeed: 1,
        applyClanDoctrines: true,
        teams: [
            { id: 'attacker', clanId: 'rayo', isCpu: false },
            { id: 'defender', clanId: 'titan', isCpu: false }
        ]
    });

    Simulator.launchUnit(battle, 'attacker', { unitTypeId: 'archer' });
    Simulator.launchUnit(battle, 'defender', { unitTypeId: 'archer' });

    const rayo = battle.units.find(unit => unit.teamId === 'attacker');
    const titan = battle.units.find(unit => unit.teamId === 'defender');
    assert.ok(rayo && titan, 'se lanzaron las dos tropas');

    assert.ok(rayo.attack.cooldownMs < UNITS.archer.attack.cooldownMs, 'el Rayo dispara más deprisa');
    assert.ok(titan.attack.cooldownMs > UNITS.archer.attack.cooldownMs, 'el Titán dispara más despacio');
    assert.ok(titan.maxHealth > UNITS.archer.health);
    assert.ok(titan.damage > UNITS.archer.damage);
    assert.ok(rayo.speedMps > titan.speedMps);
    // La definición del catálogo no se toca.
    assert.equal(UNITS.archer.attack.cooldownMs, 1000);
});

test('el lobby ya no tiene botón «Al azar»: hay un ajuste de asignación de clanes', () => {
    const client = fs.readFileSync('public/js/guerra7-campaign.js', 'utf8');
    const view = fs.readFileSync('views/games/guerra7.ejs', 'utf8');
    assert.doesNotMatch(client, /clanId = 'random'/);
    assert.doesNotMatch(client, /'Al azar'/);
    assert.match(view, /Asignación de clanes/);
    assert.match(view, /data-g7-action="set-clan-mode" data-mode="manual"/);
    assert.match(view, /data-g7-action="set-clan-mode" data-mode="random"/);
    assert.match(client, /type: 'setClanSelectionMode'/);
});

test('sala: reparto de clanes aleatorio que fija el anfitrión', async () => {
    const { startGuerra7Server, join, syncState, action } = require('./helpers/guerra7TestServer');
    const server = await startGuerra7Server();

    try {
        const host = await server.connect('ana');
        const guest = await server.connect('beto');
        const { roomId } = await join(host, 'ana');
        await join(guest, 'beto', roomId);

        const waitState = (client, predicate, since) =>
            client.waitFor('guerra7CampaignState', predicate, { since, timeoutMs: 4000 });
        const waitError = (client, since) =>
            client.waitFor('guerra7CampaignError', () => true, { since, timeoutMs: 4000 });

        const { state } = await syncState(host);
        assert.equal(state.clanSelectionMode, 'manual');

        let since = host.mark();
        action(host, { type: 'selectClan', clanId: 'montana' });
        await waitState(host, s => s.players.some(p => p.name === 'ana' && p.clanId === 'montana'), since);

        // Solo el anfitrión cambia el ajuste.
        since = guest.mark();
        action(guest, { type: 'setClanSelectionMode', mode: 'random' });
        assert.match(String(await waitError(guest, since)), /anfitrión/);

        since = host.mark();
        action(host, { type: 'setClanSelectionMode', mode: 'nada' });
        assert.match(String(await waitError(host, since)), /no válida/);

        // Al pasar a aleatorio se borran los clanes elegidos y nadie elige.
        since = host.mark();
        action(host, { type: 'setClanSelectionMode', mode: 'random' });
        await waitState(host, s => s.clanSelectionMode === 'random' && s.players.every(p => !p.clanId), since);

        since = guest.mark();
        action(guest, { type: 'selectClan', clanId: 'cielo' });
        assert.match(String(await waitError(guest, since)), /al azar/);

        since = guest.mark();
        action(host, { type: 'selectNation', nationId: 'redoria' });
        action(guest, { type: 'selectNation', nationId: 'verdalia' });
        await waitState(guest, s => s.players.filter(p => p.nationId).length === 2, since);

        // Sin clanes elegidos se puede empezar: se reparten sin repetir.
        since = host.mark();
        action(host, { type: 'startWar' });
        const started = await host.waitFor('guerra7CampaignStarted', () => true, { since, timeoutMs: 4000 });
        const humans = started.teams.filter(t => t.playerId);
        assert.equal(humans.length, 2);
        assert.ok(humans.every(t => Object.hasOwn(CLANS, t.clanId)), JSON.stringify(humans.map(t => t.clanId)));
        const clans = started.teams.filter(t => !t.isNeutral).map(t => t.clanId).filter(Boolean);
        assert.equal(new Set(clans).size, clans.length, `clanes repetidos: ${clans}`);
    } finally {
        await server.close();
    }
});
