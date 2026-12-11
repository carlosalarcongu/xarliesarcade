'use strict';

// Guerra 7 · dic 2026: golem y catapulta, doctrinas de clan, IA táctica
// de carriles y reglas de ataque (automático al salir, un ataque por país,
// varias defensas, progreso para el mapa cada 15 s).

const test = require('node:test');
const assert = require('node:assert/strict');

const Simulator = require('../lib/guerra7/combatSimulator');
const BattleAi = require('../lib/guerra7/battleAi');
const manager = require('../lib/guerra7/campaignBattleManager');
const MapRegistry = require('../lib/guerra7/mapRegistry');
const {
    CLANS,
    UNITS,
    RULES,
    getInitialUnitIdsForClan,
    applyDoctrineToStat
} = require('../lib/guerra7/combatConfig');
const scenario = require('../guerra7_scenario.json');

function battleWith(attacker, defender, { doctrines = true, seed = 7 } = {}) {
    const side = (id, { clanId, units, isCpu = false }) => ({
        id,
        clanId,
        isCpu,
        unlockedUnitIds: units,
        selectedUnitIds: units,
        selectedUnitId: units[0]
    });

    return Simulator.createBattle({
        battleId: 'dic2026',
        laneSpacingM: 1,
        randomSeed: seed,
        applyClanDoctrines: doctrines,
        teams: [side('attacker', attacker), side('defender', defender)]
    });
}

// --- Tropas nuevas --------------------------------------------------------

test('el Clan de la Montaña trae el golem y la catapulta', () => {
    assert.equal(Object.keys(CLANS).length, 10);
    assert.deepEqual(CLANS.montana.exclusiveUnitIds, ['golem', 'catapult']);
    assert.deepEqual(getInitialUnitIdsForClan('montana'), ['warrior', 'archer', 'squire', 'golem', 'catapult']);

    const golem = UNITS.golem;
    assert.ok(golem.speedMps <= 0.4, 'el golem es lento');
    assert.ok(golem.damage < UNITS.warrior.damage, 'y hace poco daño');
    assert.equal(golem.attack.mode, 'boulder');
    assert.equal(golem.abilities[0].parameters.knockbackM, 5);

    const catapult = UNITS.catapult;
    assert.equal(catapult.speedMps, 0);
    assert.equal(catapult.capabilities.deployOffsetM, 1);
    assert.equal(catapult.attack.cooldownMs, 5000);
    assert.equal(catapult.abilities[0].parameters.radiusM, 2);
    assert.equal(catapult.abilities[0].parameters.secondaryDamageMultiplier, 1);
});

test('la catapulta se despliega a 1 m de su base y nunca avanza', () => {
    const battle = battleWith(
        { clanId: 'montana', units: ['catapult'] },
        { clanId: 'montana', units: ['catapult'] },
        { doctrines: false }
    );

    Simulator.advanceBattle(battle, 20000);

    const catapults = battle.units.filter(unit => unit.unitTypeId === 'catapult');
    assert.ok(catapults.length >= 4);

    for (const unit of catapults) {
        const expected = unit.direction === 1 ? 1 : RULES.battlefield.laneLengthM - 1;
        assert.ok(Math.abs(unit.x - expected) < 1e-9, `catapulta en ${unit.x}`);
    }
});

test('la piedra de la catapulta hace todo su daño en 2 m alrededor del impacto', () => {
    const battle = battleWith(
        { clanId: 'montana', units: ['catapult'] },
        { clanId: 'cazador', units: ['squire'] },
        { doctrines: false }
    );

    // Campo vacío (sin las tropas iniciales de cada bando).
    battle.units.length = 0;
    battle.projectiles.length = 0;

    // Tres escuderos enemigos: dos juntos (a 1,5 m) y uno lejos (a 4 m).
    const team = battle.teams[1];
    const make = x => {
        const unit = Simulator.launchUnit(battle, team.id, { laneIndex: 0 }).unit;
        unit.x = x;
        unit.speedMps = 0;
        team.launchCooldowns.squire = 0;
        return unit;
    };
    team.launchCooldowns.squire = 0;
    const near = make(7);
    const close = make(8.5);
    const far = make(11);

    // Sin lanzamientos automáticos que añadan más tropas o disparos.
    Simulator.setAutoLaunch(battle, 'attacker', false);
    Simulator.setAutoLaunch(battle, 'defender', false);

    battle.teams[0].launchCooldowns.catapult = 0;
    Simulator.launchUnit(battle, 'attacker', { laneIndex: 0 });

    Simulator.advanceBattle(battle, 2600);

    const damage = unit => unit.maxHealth - unit.currentHealth;
    assert.equal(damage(near), UNITS.catapult.damage);
    assert.equal(damage(close), UNITS.catapult.damage, 'a 1,5 m recibe el daño completo');
    assert.equal(damage(far), 0, 'a 4 m no le alcanza');
});

test('la roca del golem recorre el carril y empuja 5 m a cada enemigo una sola vez', () => {
    const battle = battleWith(
        { clanId: 'cavernicola', units: ['warrior'] },
        { clanId: 'montana', units: ['golem'] },
        { doctrines: false }
    );

    Simulator.advanceBattle(battle, 25000);

    const hits = battle.eventHistory.filter(event => event.type === 'boulder_hit');
    assert.ok(hits.length > 0, 'el golem lanza rocas');

    const byProjectile = new Map();
    for (const hit of hits) {
        const list = byProjectile.get(hit.projectileId) || [];
        assert.ok(!list.includes(hit.targetUnitId), 'una roca no golpea dos veces a la misma tropa');
        list.push(hit.targetUnitId);
        byProjectile.set(hit.projectileId, list);
    }

    assert.ok(
        [...byProjectile.values()].some(list => list.length >= 2),
        'una misma roca alcanza a varias tropas del carril'
    );

    for (const hit of hits) {
        assert.ok(hit.pushedToX >= 0 && hit.pushedToX <= RULES.battlefield.laneLengthM);
    }
});

test('una tropa empujada no puede volver a serlo durante 5 s', () => {
    const battle = battleWith(
        { clanId: 'cavernicola', units: ['warrior'] },
        { clanId: 'montana', units: ['golem'] },
        { doctrines: false }
    );

    Simulator.advanceBattle(battle, 60000);

    const pushes = battle.eventHistory.filter(event =>
        event.type === 'boulder_hit' && event.knockedBack
    );
    const immunity = UNITS.golem.abilities[0].parameters.knockbackImmunityMs;
    const lastPushAt = new Map();

    assert.ok(pushes.length > 0);
    assert.ok(
        battle.eventHistory.some(event => event.type === 'boulder_hit' && !event.knockedBack),
        'hay golpes que no empujan por la inmunidad'
    );

    for (const event of pushes) {
        const previous = lastPushAt.get(event.targetUnitId);
        if (previous !== undefined) {
            assert.ok(event.atMs - previous >= immunity - 1, `empujes a ${event.atMs - previous} ms`);
        }
        lastPushAt.set(event.targetUnitId, event.atMs);
    }
});

// --- Doctrinas --------------------------------------------------------------

test('cada clan tiene una doctrina que se aplica solo en campaña', () => {
    for (const clan of Object.values(CLANS)) {
        assert.ok(clan.doctrine?.name, `${clan.id} sin doctrina`);
        assert.ok(clan.doctrine.description);
        assert.ok(clan.doctrine.modifiers.length > 0);
    }

    assert.equal(applyDoctrineToStat('colosal', 'heavy_squire', 'health', 300), 375);
    assert.equal(applyDoctrineToStat('colosal', 'warrior', 'health', 50), 50, 'sin escudo no cambia');
    assert.equal(applyDoctrineToStat('cazador', 'archer', 'rangeM', 3), 3.5);
    assert.equal(applyDoctrineToStat('cazador', 'warrior', 'rangeM', 0), 0);

    const withDoctrine = battleWith(
        { clanId: 'montana', units: ['warrior'] },
        { clanId: 'colosal', units: ['heavy_squire'] }
    );
    const without = battleWith(
        { clanId: 'montana', units: ['warrior'] },
        { clanId: 'colosal', units: ['heavy_squire'] },
        { doctrines: false }
    );

    Simulator.advanceBattle(withDoctrine, 100);
    Simulator.advanceBattle(without, 100);

    const health = (battle, type) => battle.units.find(unit => unit.unitTypeId === type).maxHealth;
    assert.equal(health(withDoctrine, 'warrior'), Math.round(50 * 1.15));
    assert.equal(health(withDoctrine, 'heavy_squire'), 375);
    assert.equal(health(without, 'warrior'), 50);
    assert.equal(health(without, 'heavy_squire'), 300);
});

test('el Clan del Cielo recluta un 10 % más rápido', () => {
    const battle = battleWith(
        { clanId: 'cielo', units: ['warrior'] },
        { clanId: 'cazador', units: ['warrior'] }
    );

    Simulator.launchUnit(battle, 'attacker');
    Simulator.launchUnit(battle, 'defender');

    assert.equal(battle.teams[0].launchCooldowns.warrior, Math.round(UNITS.warrior.launchCooldownMs * 0.9));
    assert.equal(battle.teams[1].launchCooldowns.warrior, UNITS.warrior.launchCooldownMs);
});

// --- IA táctica -------------------------------------------------------------

test('la campaña usa la IA táctica', () => {
    assert.equal(RULES.bots.battleAiDifficulty, 'tactical');
    assert.ok(BattleAi.DIFFICULTIES.tactical.tactical);
});

test('la IA táctica no defiende con corredores y responde según el carril', () => {
    const lane = (enemyTypes, extra = {}) => ({
        index: 0,
        enemyCount: enemyTypes.length,
        enemyThreat: 100,
        enemyTypes: new Map(enemyTypes.map(id => [id, 1])),
        ownCount: 0,
        ownStrength: 0,
        maxCloseness: 0.8,
        ...extra
    });

    const sky = getInitialUnitIdsForClan('cielo');
    const choice = BattleAi.bestUnitForLane(sky, lane(['warrior', 'warrior']), { defending: true });
    assert.notEqual(choice, 'dove', 'una paloma no frena a nadie');

    const mountain = getInitialUnitIdsForClan('montana');
    const swarm = lane(['warrior', 'warrior', 'unshielded_warrior', 'warrior']);
    assert.ok(
        ['golem', 'catapult'].includes(BattleAi.bestUnitForLane(mountain, swarm, { defending: true })),
        'contra un grupo, golem o catapulta'
    );

    // En ataque, la catapulta (que no avanza) no se elige para un carril libre.
    const free = lane([], { enemyThreat: 0, maxCloseness: 0 });
    assert.notEqual(BattleAi.bestUnitForLane(mountain, free, { defending: false }), 'catapult');
});

test('la IA táctica no envía siempre la misma tropa', () => {
    const units = getInitialUnitIdsForClan('cielo');
    const battle = Simulator.createBattle({
        battleId: 'variety',
        laneSpacingM: 1,
        randomSeed: 3,
        applyClanDoctrines: true,
        teams: [
            { id: 'attacker', clanId: 'cavernicola', isCpu: true },
            { id: 'defender', clanId: 'cielo', isCpu: true, unlockedUnitIds: units, selectedUnitIds: units }
        ]
    });

    const attackerAi = BattleAi.createBattleAi({ difficulty: 'normal' });
    const defenderAi = BattleAi.createBattleAi({ difficulty: 'tactical' });
    const launched = new Set();

    for (let elapsed = 0; elapsed < 60000 && battle.status === 'active'; elapsed += 250) {
        attackerAi.decide(battle, 'attacker');
        defenderAi.decide(battle, 'defender');
        Simulator.advanceBattle(battle, 250);
    }

    for (const unit of battle.units) {
        if (unit.teamId === 'defender') launched.add(unit.unitTypeId);
    }

    assert.ok(launched.size >= 3, `solo lanzó ${[...launched].join(', ')}`);
    const doves = battle.units.filter(unit => unit.teamId === 'defender' && unit.unitTypeId === 'dove').length;
    const total = battle.units.filter(unit => unit.teamId === 'defender').length;
    assert.ok(doves < total / 2, 'la defensa no es casi todo palomas');
});

test('la defensa táctica aguanta bastantes más batallas que la de antes', () => {
    const clans = ['cielo', 'cazador', 'colosal', 'montana'];
    const wins = { easy: 0, tactical: 0 };

    for (const difficulty of Object.keys(wins)) {
        for (const attackerClan of clans) {
            for (const defenderClan of clans) {
                const battle = Simulator.createBattle({
                    battleId: `${difficulty}-${attackerClan}-${defenderClan}`,
                    laneSpacingM: 1,
                    randomSeed: 11,
                    applyClanDoctrines: true,
                    teams: [
                        { id: 'attacker', clanId: attackerClan, isCpu: true },
                        { id: 'defender', clanId: defenderClan, isCpu: true }
                    ]
                });

                const attackerAi = BattleAi.createBattleAi({ difficulty: 'normal' });
                const defenderAi = BattleAi.createBattleAi({ difficulty });

                while (battle.status === 'active') {
                    attackerAi.decide(battle, 'attacker');
                    defenderAi.decide(battle, 'defender');
                    Simulator.advanceBattle(battle, 250);
                }

                // Cuenta toda batalla que la defensa no pierde: desde que cada
                // proyectil va solo a por su blanco (v1.2.3.7) hay más tablas
                // por tiempo y menos victorias claras.
                if (battle.result.winnerTeamId !== 'attacker') wins[difficulty] += 1;
            }
        }
    }

    assert.ok(wins.tactical >= wins.easy + 4, JSON.stringify(wins));
});

// --- Reglas de ataque en campaña -------------------------------------------

function nationId(name) {
    return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function makeRoom() {
    const now = Date.now();
    const players = [
        { id: 'player-red', name: 'red', connected: true, abandoned: false },
        { id: 'player-green', name: 'green', connected: true, abandoned: false }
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
            clanId: player ? (id === 'redoria' ? 'cazador' : 'montana') : 'clero',
            isBot: !player,
            isNeutral: country.type === 'neutral'
        };
    });

    return {
        id: 'G7-DIC',
        phase: 'ACTIVE',
        players,
        teams,
        campaignStartedAt: now - 240000,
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

const player = (room, id) => room.players.find(item => item.id === id);
const team = (room, playerId) => room.teams.find(item => item.playerId === playerId);

// Provincias de `target` atacables desde el territorio de `attacker`.
function frontier(room, attackerPlayerId, targetZoneId = null) {
    const attacker = team(room, attackerPlayerId);
    const neighbors = MapRegistry.getRoomMap(room).neighbors;

    return room.provinces.filter(province =>
        province.ownerCountryId !== attacker.zoneId &&
        (!targetZoneId || province.ownerCountryId === targetZoneId) &&
        !(province.capital && province.ownerCountryId === province.initialControllerCountryId) &&
        (neighbors.get(province.id) || []).some(id =>
            room.provinces.find(item => item.id === id)?.ownerCountryId === attacker.zoneId
        )
    );
}

test('cada ataque recuerda la provincia propia desde la que sale', () => {
    const room = makeRoom();
    const target = frontier(room, 'player-red')[0];
    const record = manager.startAttack(room, player(room, 'player-red'), target.id);

    const source = room.provinces.find(province => province.id === record.sourceProvinceId);
    assert.equal(source.ownerCountryId, team(room, 'player-red').zoneId);
    assert.ok(MapRegistry.getRoomMap(room).neighbors.get(target.id).includes(source.id));

    const summary = manager.getBattleSummary(record, 'player-green', room);
    assert.equal(summary.sourceProvinceId, source.id);
    assert.equal(summary.attackerZoneId, team(room, 'player-red').zoneId);
    assert.equal(summary.mapProgress, 50);
});

test('al salir del ataque sigue en automático y el país no puede lanzar otro', () => {
    const room = makeRoom();
    const red = player(room, 'player-red');
    const [first, second] = frontier(room, 'player-red');
    const record = manager.startAttack(room, red, first.id);

    manager.releaseBattle(room, red, record.id);

    assert.equal(record.attackerAutomatic, true);
    assert.equal(record.attackerPlayerId, red.id, 'el ataque sigue siendo del jugador');
    assert.equal(record.engineBattle.teams[0].isCpu, true, 'lo lleva la IA');
    assert.equal(manager.getBattleSummary(record, red.id, room).viewerSide, null);

    assert.throws(
        () => manager.handleBattleAction(room, red, { battleId: record.id, command: 'auto', enabled: true }),
        /permiso/
    );

    assert.throws(
        () => manager.startAttack(room, red, second.id),
        /ya tiene un ataque en curso/
    );

    // La batalla sigue avanzando sola.
    const before = record.engineBattle.elapsedMs;
    manager.advanceRoom(room, 1000);
    assert.ok(record.engineBattle.elapsedMs > before);
    assert.ok(record.engineBattle.units.some(unit => unit.teamId === 'attacker'));
});

test('el jugador puede retomar el mando de su ataque automático', () => {
    const room = makeRoom();
    const red = player(room, 'player-red');
    const record = manager.startAttack(room, red, frontier(room, 'player-red')[0].id);

    assert.throws(() => manager.resumeAttack(room, red, record.id), /control humano/);

    manager.releaseBattle(room, red, record.id);
    assert.throws(
        () => manager.resumeAttack(room, player(room, 'player-green'), record.id),
        /no es de tu país/
    );

    manager.resumeAttack(room, red, record.id);
    assert.equal(record.attackerAutomatic, false);
    assert.equal(record.engineBattle.teams[0].isCpu, false);
    assert.equal(manager.getBattleSummary(record, red.id, room).viewerSide, 'attacker');
});

test('si el jugador se va, sus batallas siguen con la IA y puede retomar el ataque', () => {
    const room = makeRoom();
    const red = player(room, 'player-red');
    const attack = manager.startAttack(room, red, frontier(room, 'player-red')[0].id);

    // Defensa dirigida por red frente a un ataque de la IA.
    const botAttack = manager.startBotOffensives(room, { random: () => 0 })
        .find(record => record.defenderNationId === 'redoria');

    assert.deepEqual(manager.releasePlayerBattles(room, 'player-green'), []);

    red.connected = false;
    const released = manager.releasePlayerBattles(room, red.id);
    assert.deepEqual(released.map(record => record.id), [attack.id]);
    assert.equal(attack.attackerAutomatic, true);
    assert.equal(attack.attackerPlayerId, red.id, 'el ataque sigue siendo suyo');
    assert.equal(attack.engineBattle.teams[0].isCpu, true);
    assert.deepEqual(manager.releasePlayerBattles(room, red.id), [], 'solo una vez');

    // Al volver, «Retomar mando».
    red.connected = true;
    manager.resumeAttack(room, red, attack.id);
    assert.equal(attack.engineBattle.teams[0].isCpu, false);

    assert.ok(botAttack, 'la IA ataca a red (líder)');
    {
        manager.releaseBattle(room, red, attack.id);
        manager.startDefense(room, red, botAttack.provinceId);
        assert.equal(botAttack.defenderPlayerId, red.id);

        manager.releasePlayerBattles(room, red.id);
        assert.equal(botAttack.defenderPlayerId, null, 'la defensa vuelve a ser automática');
        assert.equal(botAttack.engineBattle.teams[1].isCpu, true);
    }

    // El servidor lo aplica al abandonar y tras una desconexión prolongada.
    const game = require('node:fs').readFileSync(require.resolve('../games/guerra7.js'), 'utf8');
    assert.match(game, /function markPlayerDisconnected[\s\S]*?scheduleBattleRelease\(io, room, player\);/);
    assert.match(game, /if \(!latest \|\| latest\.connected \|\| current\.phase !== 'ACTIVE'\) return;/);
    assert.match(game, /function handleLeave[\s\S]*?CampaignBattles\.releasePlayerBattles\(room, player\.id\)/);
});

test('con el ataque en automático se pueden defender varias provincias, de una en una', () => {
    const room = makeRoom();
    const red = player(room, 'player-red');
    const redZone = team(room, 'player-red').zoneId;

    // Rojo ataca y deja su ataque en automático.
    const attack = manager.startAttack(room, red, frontier(room, 'player-red')[0].id);
    manager.releaseBattle(room, red, attack.id);

    // Dos países distintos atacan provincias de Rojo (con jugadores de
    // prueba que dejan su ataque en automático).
    const neighbors = MapRegistry.getRoomMap(room).neighbors;
    const attacks = [];

    for (const other of room.teams.filter(item => !item.isNeutral && item.zoneId !== redZone)) {
        if (attacks.length === 2) break;

        const target = room.provinces.find(province =>
            province.ownerCountryId === redZone &&
            !(province.capital && province.ownerCountryId === province.initialControllerCountryId) &&
            !room.activeBattles.some(record => record.provinceId === province.id) &&
            (neighbors.get(province.id) || []).some(id =>
                room.provinces.find(item => item.id === id)?.ownerCountryId === other.zoneId
            )
        );
        if (!target) continue;

        const fake = { id: `fake-${other.nationId}`, name: other.nationId, connected: true, abandoned: false };
        room.players.push(fake);
        const previous = other.playerId;
        other.playerId = fake.id;
        const record = manager.startAttack(room, fake, target.id);
        manager.releaseBattle(room, fake, record.id);
        other.playerId = previous;
        attacks.push(record);
    }

    assert.equal(attacks.length, 2, 'hacen falta dos ataques contra Rojo');

    // Rojo asume una defensa aunque tiene su ataque en automático...
    manager.startDefense(room, red, attacks[0].provinceId);
    assert.equal(attacks[0].defenderPlayerId, red.id);

    // ...pero no dos a la vez.
    assert.throws(() => manager.startDefense(room, red, attacks[1].provinceId), /otra batalla/);

    // Al salir, la defensa vuelve a la IA y puede tomar la otra.
    manager.releaseBattle(room, red, attacks[0].id);
    assert.equal(attacks[0].defenderPlayerId, null);
    assert.equal(attacks[0].engineBattle.teams[1].isCpu, true);

    manager.startDefense(room, red, attacks[1].provinceId);
    assert.equal(attacks[1].defenderPlayerId, red.id);

    // Las tres batallas siguen en curso a la vez.
    assert.equal(room.activeBattles.filter(record => record.status === 'ACTIVE').length, 3);
});

test('el mapa recibe el progreso de cada guerra como mucho cada 15 s', () => {
    const room = makeRoom();
    const red = player(room, 'player-red');
    const record = manager.startAttack(room, red, frontier(room, 'player-red')[0].id);
    const start = record.createdAt;

    record.engineBattle.progressPercent = 80;
    manager.advanceRoom(room, 50, start + 5000);
    assert.equal(record.mapProgress, 50, 'a los 5 s todavía no cambia');

    const result = manager.advanceRoom(room, 50, start + RULES.campaign.mapProgressIntervalMs);
    assert.equal(record.mapProgress, 80);
    assert.equal(result.mapProgressChanged, true);

    record.engineBattle.progressPercent = 30;
    manager.advanceRoom(room, 50, start + RULES.campaign.mapProgressIntervalMs + 1000);
    assert.equal(record.mapProgress, 80, 'no se actualiza antes de otros 15 s');
});

// --- Estandarte con el nombre del jugador ------------------------------------

test('el estandarte va en la capital o, sin ella, en la provincia que más tiempo se conserva', () => {
    const { getBannerProvinceId } = require('../games/guerra7');
    const room = makeRoom();
    const red = team(room, 'player-red');
    const province = id => room.provinces.find(item => item.id === id);

    assert.equal(getBannerProvinceId(room, red), red.capitalProvinceId);

    // Pierde la capital: va a la provincia propia más antigua.
    const others = red.provinceIds.filter(id => id !== red.capitalProvinceId);
    province(red.capitalProvinceId).ownerCountryId = 'otro';
    const conquered = room.provinces.find(item => item.ownerCountryId !== red.zoneId && item.ownerCountryId !== 'otro');
    conquered.ownerCountryId = red.zoneId;
    conquered.lastConqueredAt = Date.now() - 1000;

    const banner = getBannerProvinceId(room, red);
    assert.ok(others.includes(banner), 'antes una provincia que nunca perdió que una recién conquistada');

    // Solo le queda la conquistada.
    for (const id of others) province(id).ownerCountryId = 'otro';
    assert.equal(getBannerProvinceId(room, red), conquered.id);

    conquered.ownerCountryId = 'otro';
    assert.equal(getBannerProvinceId(room, red), null);
});

// --- Sala: duración y clanes -------------------------------------------------

test('sala: duración ajustable, clanes únicos y estandartes', async () => {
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

        let { state } = await syncState(host);
        assert.equal(state.campaignDurationMinutes, 10);
        assert.deepEqual(state.campaignDurationOptions, [7, 10, 13, 16, 19, 22, 25, 28, 31, 34, 37, 40]);

        let since = guest.mark();
        action(guest, { type: 'setDuration', minutes: 13 });
        assert.match(String(await waitError(guest, since)), /anfitrión/);

        for (const minutes of [5, 11, 43, 'x']) {
            since = host.mark();
            action(host, { type: 'setDuration', minutes });
            assert.match(String(await waitError(host, since)), /duraci/i);
        }

        since = host.mark();
        action(host, { type: 'setDuration', minutes: 40 });
        state = await waitState(host, s => s.campaignDurationMinutes === 40, since);

        // Clanes: no se repiten.
        since = host.mark();
        action(host, { type: 'selectClan', clanId: 'montana' });
        await waitState(host, s => s.players.some(p => p.name === 'ana' && p.clanId === 'montana'), since);

        since = guest.mark();
        action(guest, { type: 'selectClan', clanId: 'montana' });
        assert.match(String(await waitError(guest, since)), /ya lo ha elegido/);

        // Ya no existe el clan «al azar» como botón.
        since = guest.mark();
        action(guest, { type: 'selectClan', clanId: 'random' });
        assert.match(String(await waitError(guest, since)), /no existe/);

        since = guest.mark();
        action(guest, { type: 'selectClan', clanId: 'cielo' });
        await waitState(guest, s => s.players.some(p => p.name === 'beto' && p.clanId === 'cielo'), since);

        // Al empezar: cada país lleva su estandarte y las IA no repiten clan
        // mientras queden libres.
        since = guest.mark();
        action(host, { type: 'selectNation', nationId: 'redoria' });
        action(guest, { type: 'selectNation', nationId: 'verdalia' });
        await waitState(guest, s => s.players.filter(p => p.nationId).length === 2, since);

        since = host.mark();
        action(host, { type: 'startWar' });
        const started = await host.waitFor('guerra7CampaignStarted', () => true, { since, timeoutMs: 4000 });
        assert.equal(started.campaignDurationMinutes, 40);

        const live = started.teams.filter(t => !t.isNeutral);
        const clans = live.map(t => t.clanId).filter(Boolean);
        assert.equal(new Set(clans).size, clans.length, `clanes repetidos: ${clans}`);

        for (const t of live) {
            assert.equal(t.bannerProvinceId, t.capitalProvinceId, t.nationName);
        }

        const remainingMs = Number(started.campaignEndsAt) - Number(started.campaignStartedAt);
        if (Number.isFinite(remainingMs) && !process.env.GUERRA7_CAMPAIGN_MS) {
            assert.equal(remainingMs, 40 * 60 * 1000);
        }

        // En plena guerra ya no se cambia la duración.
        since = host.mark();
        action(host, { type: 'setDuration', minutes: 7 });
        assert.match(String(await waitError(host, since)), /cerrada/);
    } finally {
        await server.close();
    }
});
