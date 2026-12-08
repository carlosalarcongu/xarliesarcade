'use strict';

// Fase 3 · F2/F3 — Victoria, eliminación y clasificación final.

const test = require('node:test');
const assert = require('node:assert/strict');

const Outcome = require('../lib/guerra7/campaignOutcome');

// Cuatro naciones jugables (dos humanas, dos de CPU) y una neutral.
function makeRoom() {
    return {
        phase: 'ACTIVE',
        activeBattles: [],
        players: [
            { id: 'p1', name: 'Ada', nationId: 'red' },
            { id: 'p2', name: 'Beto', nationId: 'green' }
        ],
        teams: [
            { playerId: 'p1', nationId: 'red', nationName: 'Rojo', zoneId: 'R', capitalProvinceId: 'r1', crowns: 0 },
            { playerId: 'p2', nationId: 'green', nationName: 'Verde', zoneId: 'G', capitalProvinceId: 'g1', crowns: 0 },
            { playerId: null, nationId: 'yellow', nationName: 'Amarillo', zoneId: 'Y', capitalProvinceId: 'y1', isBot: true },
            { playerId: null, nationId: 'orange', nationName: 'Naranja', zoneId: 'O', capitalProvinceId: 'o1', isBot: true },
            { playerId: null, nationId: 'blue', nationName: 'Azul', zoneId: 'B', capitalProvinceId: null, isNeutral: true }
        ],
        provinces: [
            { id: 'r1', ownerCountryId: 'R', capital: true },
            { id: 'r2', ownerCountryId: 'R', capital: false },
            { id: 'g1', ownerCountryId: 'G', capital: true },
            { id: 'g2', ownerCountryId: 'G', capital: false },
            { id: 'y1', ownerCountryId: 'Y', capital: true },
            { id: 'o1', ownerCountryId: 'O', capital: true },
            { id: 'b1', ownerCountryId: 'B', capital: false }
        ]
    };
}

function give(room, provinceId, zoneId) {
    room.provinces.find(province => province.id === provinceId).ownerCountryId = zoneId;
}

test('una nación sin provincias queda eliminada una sola vez, en orden', () => {
    const room = makeRoom();

    give(room, 'y1', 'R');
    const first = Outcome.updateEliminations(room, 1000);
    assert.deepEqual(first.map(item => item.nationId), ['yellow']);
    assert.equal(first[0].playerId, null);

    give(room, 'g1', 'R');
    give(room, 'g2', 'R');
    const second = Outcome.updateEliminations(room, 2000);
    assert.deepEqual(second.map(item => [item.nationId, item.order]), [['green', 2]]);

    assert.deepEqual(Outcome.updateEliminations(room, 3000), []);
    assert.equal(room.teams[1].eliminatedPlayer.name, 'Beto');
});

test('las naciones neutrales nunca se eliminan', () => {
    const room = makeRoom();
    give(room, 'b1', 'R');
    assert.deepEqual(Outcome.updateEliminations(room).map(item => item.nationId), []);
});

test('dominación: controlar las capitales de los demás jugadores', () => {
    const room = makeRoom();
    assert.equal(Outcome.checkEarlyFinish(room), null);

    // Las capitales de CPU no cuentan cuando hay otros jugadores.
    give(room, 'y1', 'R');
    give(room, 'o1', 'R');
    assert.equal(Outcome.checkEarlyFinish(room), null);

    give(room, 'g1', 'R');
    assert.deepEqual(Outcome.checkEarlyFinish(room), {
        reason: Outcome.REASONS.DOMINATION,
        winnerNationId: 'red'
    });
});

test('con un único jugador, sus rivales son las naciones de CPU', () => {
    const room = makeRoom();
    room.players.pop();
    room.teams[1].playerId = null;

    give(room, 'g1', 'R');
    give(room, 'y1', 'R');
    assert.equal(Outcome.checkEarlyFinish(room), null);

    give(room, 'o1', 'R');
    assert.equal(Outcome.checkEarlyFinish(room).winnerNationId, 'red');
});

test('si todos los jugadores caen, la campaña termina sin vencedor', () => {
    const room = makeRoom();
    for (const id of ['r1', 'r2', 'g1', 'g2']) give(room, id, 'Y');

    Outcome.updateEliminations(room);
    assert.deepEqual(Outcome.checkEarlyFinish(room), {
        reason: Outcome.REASONS.ALL_ELIMINATED,
        winnerNationId: null
    });

    const result = Outcome.buildFinalResult(room, { reason: Outcome.REASONS.ALL_ELIMINATED });
    assert.equal(result.winner, null);
});

test('al terminar el tiempo gana el primero; los eliminados van detrás', () => {
    const room = makeRoom();

    give(room, 'g2', 'R');
    give(room, 'g1', 'Y');
    Outcome.updateEliminations(room);

    room.phase = 'FINISHED';
    const result = Outcome.buildFinalResult(room, { reason: Outcome.REASONS.TIME });

    assert.equal(result.winner.name, 'Ada');
    assert.deepEqual(result.standings.map(row => [row.position, row.name, row.eliminated]), [
        [1, 'Ada', false],
        [2, 'Beto', true]
    ]);
});

test('el último eliminado queda por delante de los anteriores', () => {
    const room = makeRoom();
    room.players.push({ id: 'p3', name: 'Carla', nationId: 'yellow' });
    room.teams[2].playerId = 'p3';

    give(room, 'y1', 'R');
    Outcome.updateEliminations(room);
    give(room, 'g1', 'R');
    give(room, 'g2', 'R');
    Outcome.updateEliminations(room);

    const standings = Outcome.buildStandings(room);
    assert.deepEqual(standings.map(row => row.name), ['Ada', 'Beto', 'Carla']);
});

test('el vencedor por dominación es primero aunque tenga menos provincias', () => {
    const room = makeRoom();
    give(room, 'y1', 'G');
    give(room, 'o1', 'G');

    const result = Outcome.buildFinalResult(room, {
        reason: Outcome.REASONS.DOMINATION,
        winnerNationId: 'red'
    });

    assert.equal(result.winner.nationId, 'red');
    assert.equal(result.standings[0].name, 'Ada');
});

test('un eliminado que sale de la sala conserva su puesto', () => {
    const room = makeRoom();
    give(room, 'g1', 'R');
    give(room, 'g2', 'R');
    Outcome.updateEliminations(room);

    // handleLeave: la plaza se marca abandonada y la nación pasa a la CPU.
    room.players[1].abandoned = true;
    room.teams[1].playerId = null;

    const standings = Outcome.buildStandings(room);
    assert.deepEqual(standings.map(row => [row.name, row.eliminated]), [['Ada', false], ['Beto', true]]);
});

test('un jugador que abandona sin estar eliminado no aparece', () => {
    const room = makeRoom();
    room.players[1].abandoned = true;
    room.teams[1].playerId = null;

    assert.deepEqual(Outcome.buildStandings(room).map(row => row.name), ['Ada']);
});
