'use strict';

// Fase 1 — Tráfico de batallas de campaña: qué recibe cada jugador.

const test = require('node:test');
const assert = require('node:assert/strict');

const manager = require('../lib/guerra7/campaignBattleManager');
const Simulator = require('../lib/guerra7/combatSimulator');
const { compactSnapshot, WIRE_UNIT_FIELDS, WIRE_EVENT_WINDOW_MS } = require('../lib/guerra7/battleWire');
const scenario = require('../guerra7_scenario.json');

function nationId(name) {
    return name.normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '');
}

function makeRoom() {
    const players = [
        { id: 'player-red', name: 'red', connected: true, abandoned: false },
        { id: 'player-green', name: 'green', connected: true, abandoned: false },
        { id: 'player-blue', name: 'blue', connected: true, abandoned: false }
    ];

    const owners = { redoria: 'player-red', verdalia: 'player-green' };

    const teams = scenario.countryStates.map(country => {
        const id = nationId(country.formalName);
        const player = players.find(item => item.id === owners[id]);

        return {
            nationId: id,
            nationName: country.formalName,
            zoneId: country.countryId,
            provinceIds: [...country.provinceIds],
            capitalProvinceId: country.capitalProvinceId,
            playerId: player?.id || null,
            playerName: player?.name || `IA · ${country.formalName}`,
            clanId: player ? 'cazador' : null,
            isBot: !player,
            isNeutral: country.type === 'neutral'
        };
    });

    return {
        id: 'G7-NET',
        phase: 'ACTIVE',
        players,
        teams,
        campaignStartedAt: Date.now() - 240000,
        provinces: scenario.provinceStates.map(province => ({
            id: province.provinceId,
            name: province.name,
            homeCountryId: province.homeCountryId,
            initialControllerCountryId: province.initialControllerCountryId,
            capital: Boolean(province.capital),
            ownerCountryId: province.initialControllerCountryId,
            previousOwnerCountryId: null,
            protectedAgainstCountryId: null,
            protectionUntil: 0,
            conquestCount: 0
        })),
        activeBattles: []
    };
}

const viewers = [
    { playerId: 'player-red', socketId: 'sock-red' },
    { playerId: 'player-green', socketId: 'sock-green' },
    { playerId: 'player-blue', socketId: 'sock-blue' }
];

function startBattle(room) {
    const record = manager.startAttack(
        room,
        room.players.find(item => item.id === 'player-red'),
        'province_06'
    );

    // Avanza unos segundos para que haya unidades y combates.
    let now = Date.now();
    for (let i = 0; i < 80; i++) {
        now += 250;
        manager.advanceRoom(room, 250, now);
    }

    return record;
}

function finishBattle(room) {
    let now = Date.now();

    for (let i = 0; i < 4000 && room.activeBattles.some(item => item.status === 'ACTIVE'); i++) {
        now += 250;
        manager.advanceRoom(room, 250, now);
    }

    const record = room.activeBattles[0];
    assert.equal(record.status, 'FINISHED');
    return now;
}

test('solo los participantes reciben el snapshot; el resto, un resumen', () => {
    const room = makeRoom();
    const record = startBattle(room);

    const states = manager.buildViewerBattleStates(room, viewers);

    const attacker = states.get('sock-red')[0];
    const defender = states.get('sock-green')[0];
    const spectator = states.get('sock-blue')[0];

    assert.equal(attacker.battleId, record.id);
    assert.equal(attacker.viewerSide, 'attacker');
    assert.ok(attacker.snapshot, 'el atacante recibe el snapshot');

    // El dueño de la provincia atacada no controla la defensa hasta que
    // la reclama: solo ve el resumen mientras la batalla está activa.
    assert.equal(defender.viewerSide, null);
    assert.equal(defender.snapshot, undefined);

    assert.equal(spectator.viewerSide, null);
    assert.equal(spectator.snapshot, undefined);

    for (const field of ['battleId', 'status', 'provinceId', 'provinceName', 'attackerName', 'defenderName']) {
        assert.ok(spectator[field] !== undefined, `el resumen incluye ${field}`);
    }
});

test('el snapshot de campaña es compacto y se calcula una vez por batalla', () => {
    const room = makeRoom();
    startBattle(room);

    let snapshots = 0;
    const original = Simulator.getBattleSnapshot;
    Simulator.getBattleSnapshot = battle => {
        snapshots++;
        return original(battle);
    };

    try {
        const states = manager.buildViewerBattleStates(room, [
            viewers[0],
            { playerId: 'player-red', socketId: 'sock-red-2' }
        ]);

        assert.equal(snapshots, 1);

        const snapshot = states.get('sock-red')[0].snapshot;
        assert.equal(snapshot, states.get('sock-red-2')[0].snapshot);
        assert.ok(snapshot.units.length > 0);

        for (const unit of snapshot.units) {
            for (const key of Object.keys(unit)) {
                assert.ok(WIRE_UNIT_FIELDS.includes(key), `campo no esperado en la unidad: ${key}`);
            }
        }

        for (const event of snapshot.recentEvents) {
            assert.ok(['melee_attack', 'projectile_launched'].includes(event.type));
            assert.ok(event.atMs >= snapshot.elapsedMs - WIRE_EVENT_WINDOW_MS);
        }

        // Los equipos se conservan completos (cooldowns, Espartaco...).
        assert.ok(Array.isArray(snapshot.teams[0].launchCooldowns) || snapshot.teams[0].launchCooldowns);
    } finally {
        Simulator.getBattleSnapshot = original;
    }
});

test('compactSnapshot no modifica el snapshot completo del simulador', () => {
    const room = makeRoom();
    const record = startBattle(room);

    const full = Simulator.getBattleSnapshot(record.engineBattle);
    const before = JSON.stringify(full);
    const compact = compactSnapshot(full);

    assert.equal(JSON.stringify(full), before);
    assert.ok(Object.keys(full.units[0]).length > Object.keys(compact.units[0]).length);
    assert.ok(
        Buffer.byteLength(JSON.stringify(compact)) < Buffer.byteLength(JSON.stringify(full)) / 2,
        'el snapshot compacto ocupa menos de la mitad'
    );
});

test('el snapshot final de una batalla terminada se envía una vez por socket', () => {
    const room = makeRoom();
    startBattle(room);
    const now = finishBattle(room);

    const first = manager.buildViewerBattleStates(room, viewers, { now });
    assert.ok(first.get('sock-red')[0].snapshot, 'primer envío con el resultado');

    const second = manager.buildViewerBattleStates(room, viewers, { now });
    assert.equal(second.get('sock-red')[0].snapshot, undefined, 'no se repite');
    assert.equal(second.get('sock-red')[0].status, 'FINISHED');
    assert.ok(second.get('sock-red')[0].result, 'el resumen conserva el resultado');

    // Un socket nuevo (reconexión) sí lo recibe.
    const reconnected = manager.buildViewerBattleStates(
        room,
        [{ playerId: 'player-red', socketId: 'sock-red-new' }],
        { now }
    );
    assert.ok(reconnected.get('sock-red-new')[0].snapshot);

    // Una sincronización explícita lo reenvía.
    const forced = manager.buildViewerBattleStates(room, [viewers[0]], { now, forceSnapshots: true });
    assert.ok(forced.get('sock-red')[0].snapshot);
});

test('getPublicBattles mantiene el contrato completo para otros consumidores', () => {
    const room = makeRoom();
    startBattle(room);

    const [battle] = manager.getPublicBattles(room, 'player-blue');
    assert.ok(battle.snapshot, 'getPublicBattles sigue incluyendo el snapshot completo');
    assert.ok(battle.snapshot.units[0].abilities !== undefined || battle.snapshot.units[0].capabilities !== undefined);
});
