'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Campaign = require('../lib/guerra7/campaignBattleManager');
const { getInitialUnitIdsForClan } = require('../lib/guerra7/combatConfig');

function fixture() {
    const player = {
        id: 'player-winner',
        connected: true,
        abandoned: false
    };

    const winner = {
        playerId: player.id,
        nationId: 'winner-nation',
        nationName: 'Nación vencedora',
        zoneId: 'WINNER',
        clanId: 'colosal',
        crowns: 77,
        isNeutral: false,
        unlockedUnitIds: getInitialUnitIdsForClan('colosal'),
        selectedUnitIds: ['warrior'],
        selectedUnitId: 'warrior'
    };

    const loser = {
        playerId: 'player-loser',
        nationId: 'loser-nation',
        nationName: 'Nación derrotada',
        zoneId: 'LOSER',
        clanId: 'cazador',
        crowns: 31,
        isNeutral: false,
        unlockedUnitIds: getInitialUnitIdsForClan('cazador'),
        selectedUnitIds: ['warrior'],
        selectedUnitId: 'warrior'
    };

    const record = {
        id: 'battle-reward-test',
        status: 'FINISHED',
        attackerPlayerId: player.id,
        defenderPlayerId: null,
        attackerZoneId: 'WINNER',
        defenderZoneId: 'LOSER',
        result: {
            winnerTeamId: 'attacker',
            outcome: 'attacker_victory',
            unitUnlock: {
                clanId: 'cazador',
                clanName: 'Clan Cazador',
                unitIds: ['shield_archer', 'spiked_squire'],
                claimedUnitId: null,
                claimedByPlayerId: null,
                claimedAt: null
            }
        }
    };

    return {
        room: {
            phase: 'ACTIVE',
            teams: [winner, loser],
            provinces: [],
            activeBattles: [record]
        },
        player,
        winner,
        loser,
        record
    };
}

test('el vencedor recibe gratis una tropa del clan derrotado', () => {
    const { room, player, winner, loser, record } = fixture();
    const loserBefore = [...loser.unlockedUnitIds];

    const result = Campaign.purchaseUnitUnlock(
        room,
        player,
        record.id,
        'shield_archer'
    );

    assert.equal(result.cost, 0);
    assert.equal(winner.crowns, 77);
    assert.equal(result.crowns, 77);
    assert.ok(winner.unlockedUnitIds.includes('shield_archer'));
    assert.deepEqual(loser.unlockedUnitIds, loserBefore);
    assert.equal(record.result.unitUnlock.claimedUnitId, 'shield_archer');
});

test('no permite elegir unidades de otro clan', () => {
    const { room, player, winner, record } = fixture();

    assert.throws(
        () => Campaign.purchaseUnitUnlock(
            room,
            player,
            record.id,
            'mage'
        ),
        /clan derrotado|disponible/i
    );

    assert.equal(winner.crowns, 77);
    assert.equal(record.result.unitUnlock.claimedUnitId, null);
});

test('cada batalla concede como máximo un desbloqueo', () => {
    const { room, player, record } = fixture();

    Campaign.purchaseUnitUnlock(
        room,
        player,
        record.id,
        'shield_archer'
    );

    assert.throws(
        () => Campaign.purchaseUnitUnlock(
            room,
            player,
            record.id,
            'spiked_squire'
        ),
        /ya ha sido reclamada/i
    );
});

test('la interfaz de batalla muestra las tropas gratuitas del clan derrotado', () => {
    const fs = require('node:fs');
    const client = fs.readFileSync('public/js/guerra7-combat.js', 'utf8');

    assert.ok(client.includes('campaignAdapter.result?.unitUnlock'));
    assert.ok(client.includes('RECLAMAR GRATIS'));
    assert.ok(!client.includes('Cada unidad cuesta'));
});
