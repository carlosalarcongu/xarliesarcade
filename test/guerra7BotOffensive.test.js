'use strict';

// Fase 3 · F1 — Ataques territoriales de las naciones de CPU.

const test = require('node:test');
const assert = require('node:assert/strict');

const manager = require('../lib/guerra7/campaignBattleManager');
const scenario = require('../guerra7_scenario.json');

function nationId(name) {
    return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

// Redoria es humana; el resto de naciones jugables son de CPU.
function makeRoom({ startedMsAgo = 240000, humans = ['redoria'] } = {}) {
    const players = humans.map(id => ({ id: `player-${id}`, name: id, nationId: id, connected: true, abandoned: false }));

    return {
        id: 'G7-BOTS',
        phase: 'ACTIVE',
        players,
        campaignStartedAt: Date.now() - startedMsAgo,
        teams: scenario.countryStates.map(country => {
            const id = nationId(country.formalName);
            const human = humans.includes(id);
            const neutral = country.type === 'neutral';
            return {
                nationId: id,
                nationName: country.formalName,
                zoneId: country.countryId,
                provinceIds: [...country.provinceIds],
                capitalProvinceId: country.capitalProvinceId,
                playerId: human ? `player-${id}` : null,
                playerName: human ? id : `IA · ${country.formalName}`,
                clanId: 'cazador',
                isBot: !human,
                isNeutral: neutral
            };
        }),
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

const always = () => 0;
const never = () => 0.999;

function botTeams(room) {
    return room.teams.filter(team => team.isBot && !team.isNeutral);
}

test('con probabilidad cumplida, cada nación de CPU con frontera lanza un ataque', () => {
    const room = makeRoom();
    const created = manager.startBotOffensives(room, { random: always });

    assert.ok(created.length > 0);

    const attackers = created.map(record => record.attackerNationId);
    assert.equal(new Set(attackers).size, attackers.length, 'como máximo uno por nación');

    for (const record of created) {
        const team = room.teams.find(item => item.nationId === record.attackerNationId);
        assert.ok(team.isBot && !team.isNeutral, 'solo atacan naciones de CPU no neutrales');
        assert.equal(record.attackerPlayerId, null);
        assert.equal(record.engineBattle.teams.find(side => side.id === 'attacker').isCpu, true);
    }
});

test('si no se cumple la probabilidad, nadie ataca', () => {
    assert.deepEqual(manager.startBotOffensives(makeRoom(), { random: never }), []);
});

test('no lanza un segundo ataque mientras el primero sigue en curso', () => {
    const room = makeRoom();
    const first = manager.startBotOffensives(room, { random: always });
    const second = manager.startBotOffensives(room, { random: always });

    const busy = new Set(first.map(record => record.attackerNationId));
    assert.ok(second.every(record => !busy.has(record.attackerNationId)));
});

test('respeta la protección inicial de las capitales', () => {
    const room = makeRoom({ startedMsAgo: 10000 });
    const created = manager.startBotOffensives(room, { random: always });

    for (const record of created) {
        const province = room.provinces.find(item => item.id === record.provinceId);
        assert.notEqual(province.capital, true, `${record.provinceId} es una capital protegida`);
    }
});

test('prefiere atacar al jugador líder antes que a otra CPU', () => {
    const room = makeRoom();
    const human = room.teams.find(team => team.nationId === 'redoria');
    const now = Date.now();

    // Qué podía atacar cada CPU antes de que empezara ninguna batalla.
    const humanTargetsBefore = new Map(botTeams(room).map(team => [
        team.nationId,
        room.provinces.filter(province =>
            province.ownerCountryId === human.zoneId &&
            !manager.getAttackBlockReason(room, team, province, now)
        ).map(province => province.id)
    ]));

    const created = manager.startBotOffensives(room, { random: always, now });
    let checked = 0;

    for (const record of created) {
        const options = humanTargetsBefore.get(record.attackerNationId);
        const stillFree = options.filter(id =>
            !created.some(other => other !== record && other.provinceId === id && other.createdAt <= record.createdAt)
        );

        if (stillFree.length) {
            assert.equal(record.defenderZoneId, human.zoneId, `${record.attackerName} ataca al líder`);
            checked += 1;
        }
    }

    assert.ok(checked > 0, 'al menos una CPU tiene frontera con el jugador');
});

test('las naciones eliminadas y las controladas por jugadores no atacan', () => {
    const room = makeRoom();
    for (const team of botTeams(room)) team.eliminatedAt = Date.now();

    assert.deepEqual(manager.startBotOffensives(room, { random: always }), []);
});

test('fuera de la fase activa no hay ataques', () => {
    const room = makeRoom();
    room.phase = 'FINISHED';
    assert.deepEqual(manager.startBotOffensives(room, { random: always }), []);
});

test('el ataque de un jugador sigue validándose igual', () => {
    const room = makeRoom({ startedMsAgo: 10000 });
    const player = room.players[0];

    const capital = room.provinces.find(province =>
        province.capital && province.ownerCountryId !== 'zone_01' &&
        manager.getAttackBlockReason(room, room.teams[0], province, Date.now())?.includes('protegida')
    );

    if (capital) {
        assert.throws(() => manager.startAttack(room, player, capital.id), /protegida/);
    }

    assert.throws(() => manager.startAttack(room, player, 'vm_red_capital'), /ya pertenece/);
});
