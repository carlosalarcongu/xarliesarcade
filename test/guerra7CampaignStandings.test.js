'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    buildCampaignStandings
} = require('../lib/guerra7/campaignStandings');

function makeRoom() {
    return {
        phase: 'FINISHED',
        activeBattles: [],
        players: [
            { id: 'p1', name: 'Ada', nationId: 'red' },
            { id: 'p2', name: 'Beto', nationId: 'blue' },
            { id: 'p3', name: 'Carlos', nationId: 'green' },
            { id: 'p4', name: 'Diana', nationId: 'yellow' }
        ],
        teams: [
            { playerId: 'p1', nationId: 'red', nationName: 'Rojo', zoneId: 'R', crowns: 1 },
            { playerId: 'p2', nationId: 'blue', nationName: 'Azul', zoneId: 'B', crowns: 0 },
            { playerId: 'p3', nationId: 'green', nationName: 'Verde', zoneId: 'G', crowns: 10 },
            { playerId: 'p4', nationId: 'yellow', nationName: 'Amarillo', zoneId: 'Y', crowns: 10 }
        ],
        provinces: [
            { id: 'r1', ownerCountryId: 'R', capital: true },
            { id: 'r2', ownerCountryId: 'R', capital: false },
            { id: 'b1', ownerCountryId: 'B', capital: true },
            { id: 'b2', ownerCountryId: 'B', capital: true },
            { id: 'g1', ownerCountryId: 'G', capital: true },
            { id: 'g2', ownerCountryId: 'G', capital: false },
            { id: 'y1', ownerCountryId: 'Y', capital: true },
            { id: 'y2', ownerCountryId: 'Y', capital: false }
        ]
    };
}

test('la clasificación no aparece antes de terminar la campaña', () => {
    const room = makeRoom();
    room.phase = 'ACTIVE';
    assert.equal(buildCampaignStandings(room), null);
});

test('la clasificación espera a que terminen las batallas pendientes', () => {
    const room = makeRoom();
    room.activeBattles = [{
        status: 'ACTIVE',
        engineBattle: { status: 'active' }
    }];
    assert.equal(buildCampaignStandings(room), null);
});

test('ordena por provincias, capitales, coronas y nombre', () => {
    const standings = buildCampaignStandings(makeRoom());

    assert.deepEqual(
        standings.map(item => item.name),
        ['Beto', 'Carlos', 'Diana', 'Ada']
    );

    assert.deepEqual(
        standings.map(item => item.position),
        [1, 2, 3, 4]
    );
});
