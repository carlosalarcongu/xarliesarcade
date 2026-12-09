'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const manager = require('../lib/guerra7/campaignBattleManager');
const { RULES } = require('../lib/guerra7/combatConfig');
const { getInitialUnitIdsForClan } = require('../lib/guerra7/combatConfig');
const scenario = require('../guerra7_scenario.json');

function nationId(name) {
    return name.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '');
}

function makeRoom({
    phase = 'ACTIVE',
    campaignAgeMs = 240000
} = {}) {
    const now = Date.now();

    const players = [
        {
            id: 'player-red',
            name: 'red',
            connected: true,
            abandoned: false
        },
        {
            id: 'player-green',
            name: 'green',
            connected: true,
            abandoned: false
        }
    ];

    const teams = scenario.countryStates.map(country => {
        const id = nationId(country.formalName);

        const player = players.find(item =>
            (id === 'redoria' && item.id === 'player-red') ||
            (id === 'verdalia' && item.id === 'player-green')
        );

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
        id: 'G7-TEST',
        phase,
        players,
        teams,
        campaignStartedAt: now - campaignAgeMs,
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

function player(room, id) {
    return room.players.find(item => item.id === id);
}

test('Guerra 7: solo permite atacar provincias fronterizas de otro país', () => {
    const room = makeRoom();

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    assert.equal(record.status, 'ACTIVE');
    assert.equal(record.attackerNationId, 'redoria');
    assert.equal(record.defenderNationId, 'verdalia');
    assert.equal(record.provinceId, 'province_06');
    assert.equal(room.activeBattles.length, 1);

    assert.throws(
        () => manager.startAttack(
            room,
            player(room, 'player-red'),
            'vm_blue_capital'
        ),
        /conectadas/
    );
});

test('Guerra 7: protege las seis capitales iniciales durante los primeros tres minutos', () => {
    const room = makeRoom({ campaignAgeMs: 60000 });

    assert.equal(
        room.provinces.filter(province => province.capital).length,
        6
    );

    assert.throws(
        () => manager.startAttack(
            room,
            player(room, 'player-green'),
            'vm_red_capital'
        ),
        /capital está protegida/
    );

    assert.throws(
        () => manager.startAttack(
            room,
            player(room, 'player-red'),
            'vm_blue_capital'
        ),
        /conectadas/
    );
});

test('Guerra 7: las naciones neutrales no pueden iniciar ataques', () => {
    const room = makeRoom();

    const neutral = room.teams.find(team => team.isNeutral);

    room.players.push({
        id: 'neutral-player',
        connected: true,
        abandoned: false
    });

    neutral.playerId = 'neutral-player';
    neutral.isBot = false;

    assert.throws(
        () => manager.startAttack(
            room,
            player(room, 'neutral-player'),
            'province_06'
        ),
        /neutrales/
    );
});

test('Guerra 7: cada jugador solo puede controlar una batalla simultánea', () => {
    const room = makeRoom();

    manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    assert.throws(
        () => manager.startAttack(
            room,
            player(room, 'player-red'),
            'vm_orange_capital'
        ),
        /batalla|ataques simultáneos|ataque en curso/
    );
});

test('Guerra 7: crea dos ejércitos reales y asigna control humano o CPU correctamente', () => {
    const room = makeRoom();

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    const snapshot = manager.getPublicBattle(record, 'player-red');

    assert.equal(snapshot.viewerSide, 'attacker');
    assert.equal(snapshot.snapshot.teams.length, 2);

    const attacker = snapshot.snapshot.teams.find(
        team => team.id === 'attacker'
    );

    const defender = snapshot.snapshot.teams.find(
        team => team.id === 'defender'
    );

    assert.ok(attacker.selectedUnitIds.length >= 1);
    assert.ok(defender.selectedUnitIds.length >= 1);
    assert.equal(attacker.isCpu, false);
    assert.equal(defender.isCpu, true);

    assert.equal(
        manager.getPublicBattle(record, 'player-green').viewerSide,
        null
    );

    assert.equal(
        manager.getPublicBattle(record, 'spectator').viewerSide,
        null
    );
});


test('Guerra 7: permite configurar el ejército y utiliza la composición guardada en nuevos ataques', () => {
    const room = makeRoom();

    const available = getInitialUnitIdsForClan('cazador');
    const selected = available.slice(0, 2);

    const result = manager.setArmySelection(
        room,
        player(room, 'player-red'),
        selected
    );

    assert.deepEqual(result.selectedUnitIds, selected);

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    const attacker = record.engineBattle.teams.find(
        team => team.id === 'attacker'
    );

    assert.deepEqual(attacker.selectedUnitIds, selected);

    assert.throws(
        () => manager.setArmySelection(
            room,
            player(room, 'player-red'),
            ['unidad-que-no-existe']
        ),
        /ejército|unidad|desbloqueada|desconocida/i
    );
});

test('Guerra 7: el propietario puede asumir la defensa automática mediante control humano', () => {
    const room = makeRoom();

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    const defender = record.engineBattle.teams.find(
        team => team.id === 'defender'
    );

    assert.equal(defender.isCpu, true);
    assert.equal(record.defenderPlayerId, null);

    assert.throws(
        () => manager.startDefense(
            room,
            player(room, 'player-red'),
            'province_06'
        ),
        /controlas|defensiva|provincia/i
    );

    const result = manager.startDefense(
        room,
        player(room, 'player-green'),
        'province_06'
    );

    assert.equal(result.id, record.id);
    assert.equal(record.defenderPlayerId, 'player-green');
    assert.equal(defender.isCpu, false);

    assert.equal(
        manager.getPublicBattle(record, 'player-green').viewerSide,
        'defender'
    );

    assert.throws(
        () => manager.startDefense(
            room,
            player(room, 'player-green'),
            'province_06'
        ),
        /control humano|participando|control/
    );
});

test('Guerra 7: impide que un espectador controle un ejército', () => {
    const room = makeRoom();

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    assert.throws(
        () => manager.handleBattleAction(
            room,
            { id: 'spectator', connected: true, abandoned: false },
            {
                battleId: record.id,
                command: 'launch',
                laneIndex: 0
            }
        ),
        /permiso/
    );
});

test('Guerra 7: permite cambiar unidad y carril solo al participante autorizado', () => {
    const room = makeRoom();

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    const attacker = record.engineBattle.teams.find(
        team => team.id === 'attacker'
    );

    const alternative = attacker.selectedUnitIds.find(
        id => id !== attacker.selectedUnitId
    );

    const selected = manager.handleBattleAction(
        room,
        player(room, 'player-red'),
        {
            battleId: record.id,
            command: 'select',
            unitTypeId: alternative
        }
    );

    assert.equal(selected.result.selected, true);
    assert.equal(attacker.selectedUnitId, alternative);

    const lane = manager.handleBattleAction(
        room,
        player(room, 'player-red'),
        {
            battleId: record.id,
            command: 'lane',
            laneIndex: 3
        }
    );

    assert.equal(lane.result, 3);
    assert.equal(attacker.selectedLaneIndex, 3);
});

test('Guerra 7: al vencer el atacante cambia el propietario de la provincia', () => {
    const room = makeRoom();

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    const province = room.provinces.find(
        item => item.id === 'province_06'
    );

    assert.equal(province.ownerCountryId, 'zone_02');

    record.engineBattle.progressPercent = 100;

    const now = Date.now();

    const result = manager.advanceRoom(room, 50, now);

    assert.equal(result.finished.length, 1);
    assert.equal(record.status, 'FINISHED');
    assert.equal(province.ownerCountryId, 'zone_01');
    assert.equal(province.previousOwnerCountryId, 'zone_02');
    assert.equal(province.protectedAgainstCountryId, 'zone_02');
    assert.equal(province.protectionUntil, now + 60000);
    assert.equal(province.conquestCount, 1);
    assert.equal(record.result.outcome, 'attacker_victory');
});

test('Guerra 7: los empates no cambian la propiedad territorial', () => {
    const room = makeRoom();

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    const province = room.provinces.find(
        item => item.id === 'province_06'
    );

    record.engineBattle.progressPercent = 50;
    record.engineBattle.elapsedMs = 179950;

    manager.advanceRoom(room, 50, Date.now());

    assert.equal(record.status, 'FINISHED');
    assert.equal(record.result.outcome, 'draw');
    assert.equal(province.ownerCountryId, 'zone_02');
    assert.equal(province.conquestCount, 0);
});

test('Guerra 7: no permite iniciar ataques fuera de la fase activa', () => {
    const room = makeRoom({ phase: 'LOBBY' });

    assert.throws(
        () => manager.startAttack(
            room,
            player(room, 'player-red'),
            'province_06'
        ),
        /campaña activa/
    );

    assert.equal(room.activeBattles.length, 0);
});

test('Guerra 7: las órdenes rechazan batallas inexistentes o terminadas', () => {
    const room = makeRoom();

    assert.throws(
        () => manager.handleBattleAction(
            room,
            player(room, 'player-red'),
            {
                battleId: 'no-existe',
                command: 'launch',
                laneIndex: 0
            }
        ),
        /no está disponible/
    );
});


test('Guerra 7: la expansión territorial sigue las 22 conexiones reales del mapa', () => {
    const room = makeRoom({ campaignAgeMs: 240000 });

    const conquestPath = [
        'province_06',
        'vm_green_capital',
        'province_05',
        'vm_blue_capital'
    ];

    for (const provinceId of conquestPath) {
        const province = room.provinces.find(
            item => item.id === provinceId
        );

        assert.ok(province, `Debe existir la provincia ${provinceId}`);
        assert.notEqual(
            province.ownerCountryId,
            'zone_01',
            `${provinceId} debe pertenecer inicialmente a otra nación`
        );

        const record = manager.startAttack(
            room,
            player(room, 'player-red'),
            provinceId
        );

        assert.equal(record.status, 'ACTIVE');

        record.engineBattle.progressPercent = 100;

        const result = manager.advanceRoom(
            room,
            50,
            Date.now()
        );

        assert.equal(
            result.finished.length,
            1,
            `La conquista de ${provinceId} debe finalizar`
        );

        assert.equal(
            province.ownerCountryId,
            'zone_01',
            `Redoria debe controlar ${provinceId} tras conquistarla`
        );

        assert.equal(record.result.outcome, 'attacker_victory');
    }

    const redTerritory = room.provinces.filter(
        province => province.ownerCountryId === 'zone_01'
    );

    assert.equal(redTerritory.length, 7);
});


test('Guerra 7: no permite cambiar la velocidad en batallas multijugador', () => {
    const room = makeRoom();

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    assert.throws(
        () => manager.handleBattleAction(
            room,
            player(room, 'player-red'),
            {
                battleId: record.id,
                command: 'speed',
                multiplier: 2
            }
        ),
        /Orden de combate desconocida/
    );
});


test('Guerra 7: registra estadísticas, paga coronas y conserva las tropas del derrotado', () => {
    const room = makeRoom();

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    const attackerTeam = room.teams.find(
        team => team.playerId === 'player-red'
    );

    const defenderTeam = room.teams.find(
        team => team.nationId === record.defenderNationId
    );

    const defenderRosterBefore = [...(defenderTeam.unlockedUnitIds || [])];

    record.maxProgressByTeam.attacker = 82;
    record.maxProgressByTeam.defender = 67;

    const result = manager.applyBattleResult(
        room,
        record,
        { winnerTeamId: 'attacker', reason: 'test' },
        Date.now()
    );

    const province = room.provinces.find(
        item => item.id === record.provinceId
    );

    const expectedReward = RULES.rewards.conquest + (
        province.capital
            ? RULES.rewards.controlledCapital
            : RULES.rewards.controlledNormalProvince
    );

    assert.equal(result.outcome, 'attacker_victory');
    assert.equal(attackerTeam.crowns, expectedReward);
    assert.equal(result.crownsAwarded.attacker, expectedReward);
    assert.equal(result.statistics.attacker.maxVictoryPercent, 82);
    assert.equal(result.statistics.defender.maxVictoryPercent, 67);
    assert.deepEqual(
        defenderTeam.unlockedUnitIds || [],
        defenderRosterBefore
    );
    assert.equal(province.ownerCountryId, record.attackerZoneId);
});

test('Guerra 7: solo el vencedor reclama gratis una tropa del clan derrotado', () => {
    const room = makeRoom();

    // Los dos participantes deben pertenecer a clanes diferentes
    // para que el atacante pueda desbloquear tropas del defensor.
    const defendingPlayerTeam = room.teams.find(
        team => team.playerId === 'player-green'
    );

    assert.ok(defendingPlayerTeam);
    defendingPlayerTeam.clanId = 'colosal';

    const record = manager.startAttack(
        room,
        player(room, 'player-red'),
        'province_06'
    );

    manager.applyBattleResult(
        room,
        record,
        { winnerTeamId: 'attacker', reason: 'test' },
        Date.now()
    );

    const attackerTeam = room.teams.find(
        team => team.playerId === 'player-red'
    );

    const defenderTeam = room.teams.find(
        team => team.zoneId === record.defenderZoneId
    );

    const reward = record.result.unitUnlock;

    assert.ok(defenderTeam);
    assert.ok(reward);
    assert.equal(reward.clanId, defenderTeam.clanId);
    assert.ok(reward.unitIds.length > 0);

    const unitId = reward.unitIds[0];
    const balanceBefore = attackerTeam.crowns;
    const defenderRosterBefore = [...(defenderTeam.unlockedUnitIds || [])];

    const purchase = manager.purchaseUnitUnlock(
        room,
        player(room, 'player-red'),
        record.id,
        unitId
    );

    assert.equal(purchase.unitId, unitId);
    assert.equal(purchase.cost, 0);
    assert.equal(attackerTeam.crowns, balanceBefore);
    assert.ok(attackerTeam.unlockedUnitIds.includes(unitId));
    assert.deepEqual(
        defenderTeam.unlockedUnitIds || [],
        defenderRosterBefore
    );
    assert.equal(reward.claimedUnitId, unitId);

    assert.throws(
        () => manager.purchaseUnitUnlock(
            room,
            player(room, 'player-red'),
            record.id,
            reward.unitIds.find(id => id !== unitId) || unitId
        ),
        /ya ha sido reclamada/i
    );
});
