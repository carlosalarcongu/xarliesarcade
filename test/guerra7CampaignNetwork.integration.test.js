'use strict';

// Fase 1 — Tráfico de campaña con sockets reales: qué llega a cada jugador
// durante una batalla, tras una orden de combate y tras una sincronización.

const { describe, before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const {
    startGuerra7Server,
    tick,
    join,
    syncState,
    action
} = require('./helpers/guerra7TestServer');
const { WIRE_UNIT_FIELDS } = require('../lib/guerra7/battleWire');

describe('Guerra 7 · tráfico de campaña con sockets reales', () => {
    let server;
    let attacker;
    let observer;
    let battleId;

    before(async () => {
        server = await startGuerra7Server();

        attacker = await server.connect('atacante');
        const session = await join(attacker, 'atacante');
        observer = await server.connect('observador');
        await join(observer, 'observador', session.roomId);

        action(attacker, { type: 'selectClan', clanId: 'cazador' });
        action(observer, { type: 'selectClan', clanId: 'cazador' });
        action(attacker, { type: 'setSelectionMode', mode: 'random' });
        await tick();

        const since = attacker.mark();
        action(attacker, { type: 'startWar' });
        const started = await attacker.waitFor('guerra7CampaignStarted', () => true, { since });

        // Las capitales están protegidas al principio: se prueba cada provincia
        // hasta que el servidor acepte el ataque.
        for (const province of started.provinces) {
            const before = attacker.mark();
            action(attacker, { type: 'attackProvince', provinceId: province.id });
            await tick(20);

            const created = attacker.eventsSince(before, 'guerra7CampaignAttackCreated')[0];
            if (created) {
                battleId = created.battleId;
                break;
            }
        }

        assert.ok(battleId, 'el atacante ha iniciado una batalla');
    });

    after(async () => {
        await server.close();
    });

    function battleFrom(payload) {
        return (payload?.battles || []).find(battle => battle.battleId === battleId);
    }

    test('el participante recibe el snapshot compacto y el observador solo el resumen', async () => {
        const sinceA = attacker.mark();
        const sinceO = observer.mark();
        await tick(800);

        const forAttacker = attacker.eventsSince(sinceA, 'guerra7CampaignBattleState').map(battleFrom).filter(Boolean);
        const forObserver = observer.eventsSince(sinceO, 'guerra7CampaignBattleState').map(battleFrom).filter(Boolean);

        assert.ok(forAttacker.length >= 2, 'el atacante recibe actualizaciones periódicas');
        assert.ok(forObserver.length >= 1, 'el observador ve la batalla en el mapa');

        for (const battle of forAttacker) {
            assert.equal(battle.viewerSide, 'attacker');
            assert.ok(battle.snapshot);

            for (const unit of battle.snapshot.units) {
                for (const key of Object.keys(unit)) {
                    assert.ok(WIRE_UNIT_FIELDS.includes(key), `campo no esperado: ${key}`);
                }
            }
        }

        for (const battle of forObserver) {
            assert.equal(battle.snapshot, undefined, 'el observador no recibe el snapshot');
            assert.equal(battle.status, 'ACTIVE');
        }
    });

    test('las actualizaciones periódicas no repiten las provincias', async () => {
        const since = observer.mark();
        await tick(600);

        const updates = observer.eventsSince(since, 'guerra7CampaignBattleState');
        assert.ok(updates.length >= 1);

        // Mientras ninguna batalla termina, la propiedad no cambia.
        for (const payload of updates) {
            if (payload.battles.some(battle => battle.status === 'FINISHED')) continue;
            assert.equal(payload.provinces, undefined);
        }
    });

    test('una orden de combate responde por ACK y no emite un evento duplicado', async () => {
        const since = attacker.mark();

        const response = await attacker.emitAck('guerra7_campaign_battle_action', {
            battleId,
            command: 'auto',
            enabled: true
        });

        assert.equal(response.ok, true);
        assert.ok(response.snapshot, 'el ACK incluye el snapshot para pintar al momento');
        assert.ok(Object.keys(response.snapshot.units[0] || {}).every(key => WIRE_UNIT_FIELDS.includes(key)));

        await tick(100);
        assert.equal(attacker.eventsSince(since, 'guerra7CampaignBattleActionResult').length, 0);
    });

    test('sincronizar entrega provincias y snapshot solo a quien lo pide', async () => {
        const sinceA = attacker.mark();
        const sinceO = observer.mark();

        const { ack } = await syncState(attacker);
        assert.equal(ack.ok, true);

        const synced = await attacker.waitFor(
            'guerra7CampaignBattleState',
            payload => Array.isArray(payload.provinces),
            { since: sinceA }
        );

        assert.equal(synced.provinces.length, 16);
        assert.ok(battleFrom(synced)?.snapshot);

        await tick(150);

        const observerWithProvinces = observer
            .eventsSince(sinceO, 'guerra7CampaignBattleState')
            .filter(payload => Array.isArray(payload.provinces));

        assert.equal(
            observerWithProvinces.length,
            0,
            'la sincronización de otro jugador no genera envíos al observador'
        );
    });
});
