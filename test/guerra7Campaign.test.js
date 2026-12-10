'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const gamePath = require.resolve('../games/guerra7');
delete require.cache[gamePath];

const originalLoad = Module._load;

const fakeUtils = {
    notifyHubRoomsChanged() {},
    setSocketGameRoom(socket, game, roomId) {
        socket.data.gameRooms ||= {};
        socket.data.gameRooms[game] = roomId || null;
    },
    getSocketGameRoom(socket, game) {
        return socket.data.gameRooms?.[game] || null;
    }
};

const fakeAuthorization = {
    isSocketAdmin() { return false; },
    canSocketCreateRoom(socket) { return socket.allowCreateRoom !== false; },
    unregisterCreatedRoom() {}
};

const fakeActivityRewards = {
    awarded: [],
    beginActivitySession() { return ''; },
    awardActivity(io, options) { this.awarded.push(options); return []; }
};

class FakeDatabase {
    prepare() {
        return { get() { return null; } };
    }
}

Module._load = function (request, parent, isMain) {
    if (parent?.filename === gamePath) {
        if (request === 'better-sqlite3') return FakeDatabase;
        if (request === './utils') return fakeUtils;
        if (request === '../lib/socketAuthorization') return fakeAuthorization;
        // Nunca escribir puntos en arcade.db desde estos tests.
        if (request === '../lib/activityRewards') return fakeActivityRewards;
    }
    return originalLoad.call(this, request, parent, isMain);
};

let game;
try {
    game = require('../games/guerra7');
} finally {
    Module._load = originalLoad;
}

function createIo() {
    const emitted = [];
    return {
        emitted,
        sockets: { sockets: new Map() },
        to(room) {
            return {
                emit(event, payload) {
                    emitted.push({ room, event, payload });
                }
            };
        }
    };
}

function createSocket(id, io, options = {}) {
    const handlers = new Map();
    const emitted = [];
    const joinedRooms = new Set();

    const socket = {
        id,
        data: { enforceRegisteredRoomCreation: true },
        allowCreateRoom: options.allowCreateRoom !== false,
        handlers,
        emitted,
        joinedRooms,
        server: io,
        on(event, handler) { handlers.set(event, handler); },
        emit(event, payload) { emitted.push({ event, payload }); },
        join(room) { joinedRooms.add(room); },
        leave(room) { joinedRooms.delete(room); }
    };

    io.sockets.sockets.set(id, socket);
    return socket;
}

function lastEvent(socket, event) {
    return socket.emitted.filter(item => item.event === event).at(-1);
}

function sendAction(socket, action) {
    const handler = socket.handlers.get('guerra7_campaign_action');
    assert.equal(typeof handler, 'function');
    handler(action);
}

test('Guerra 7: permisos, sala, cuatro plazas, clanes y seis naciones', () => {
    const io = createIo();

    const denied = createSocket('denied', io, { allowCreateRoom: false });
    game.handleJoin(denied, 'invitado', 'NEW', {});
    assert.match(lastEvent(denied, 'joinError')?.payload || '', /permiso|registrada/i);
    assert.equal(game.getRooms().length, 0);

    const deniedNamed = createSocket('denied-named', io, { allowCreateRoom: false });
    game.handleJoin(deniedNamed, 'invitado2', 'G7-EXTERNA', {});
    assert.match(lastEvent(deniedNamed, 'joinError')?.payload || '', /permiso|registrada/i);

    const host = createSocket('host', io);
    game.handleSocket(io, host);
    game.handleJoin(host, 'capitan', 'NEW', {});

    const joined = lastEvent(host, 'joinedSuccess')?.payload;
    assert.ok(joined?.roomId);
    assert.equal(joined.room, 'guerra7');
    assert.match(joined.resumeToken, /^[a-f0-9]{64}$/);

    const roomId = joined.roomId;

    const sync = host.handlers.get('guerra7_campaign_sync');
    assert.equal(typeof sync, 'function');
    sync();
    assert.ok(lastEvent(host, 'guerra7CampaignState'));

    sendAction(host, { type: 'selectClan', clanId: 'inventado' });
    assert.match(lastEvent(host, 'guerra7CampaignError')?.payload || '', /clan/i);

    sendAction(host, { type: 'selectClan', clanId: 'cazador' });
    sendAction(host, { type: 'selectNation', nationId: 'redoria' });
    sendAction(host, { type: 'startWar' });

    // La asignación ahora se emite individualmente a cada participante.
    const allocation = lastEvent(host, 'guerra7CampaignAllocation')?.payload;

    assert.ok(allocation);
    assert.equal(allocation.phase, 'ALLOCATING');
    assert.equal(allocation.nations.length, 6);
    assert.equal(allocation.provinces.length, 16);
    assert.equal(allocation.countryConnections.length, 10);
    assert.equal(allocation.teams.length, 6);

    const neutralTeams = allocation.teams.filter(team => team.isNeutral);
    assert.equal(neutralTeams.length, 2);
    assert.ok(neutralTeams.every(team => team.isBot && team.botRole === 'defensive'));

    const playableBots = allocation.teams.filter(team => !team.isNeutral && team.isBot);
    assert.equal(playableBots.length, 3);

    const humanTeams = allocation.teams.filter(team => !team.isNeutral && !team.isBot);
    assert.equal(humanTeams.length, 1);
    assert.equal(humanTeams[0].clanId, 'cazador');

    assert.equal(allocation.provinces.filter(province => province.capital).length, 6);

    assert.ok(allocation.teams.some(
        team => team.nationId === 'brumaria' &&
            team.capitalProvinceId === 'vm_blue_capital'
    ));

    assert.ok(allocation.teams.some(
        team => team.nationId === 'vienzia' &&
            team.capitalProvinceId === 'vm_violet_capital'
    ));

    game.forceCloseRoom(io, roomId);
    assert.equal(game.getRooms().some(room => room.id === roomId), false);

    const capacityHost = createSocket('capacity-host', io);
    game.handleJoin(capacityHost, 'jugador1', 'NEW', {});
    const capacityRoomId = lastEvent(capacityHost, 'joinedSuccess')?.payload?.roomId;
    assert.ok(capacityRoomId);

    for (let i = 2; i <= 4; i++) {
        const player = createSocket(`capacity-${i}`, io);
        game.handleJoin(player, `jugador${i}`, capacityRoomId, {});
        assert.ok(lastEvent(player, 'joinedSuccess'));
    }

    const fifth = createSocket('capacity-5', io);
    game.handleJoin(fifth, 'jugador5', capacityRoomId, {});
    assert.match(lastEvent(fifth, 'joinError')?.payload || '', /cuatro|4 participantes/i);

    game.forceCloseRoom(io, capacityRoomId);
    assert.equal(game.getRooms().some(room => room.id === capacityRoomId), false);
});


test('Guerra 7: «Salir de Sala» libera la plaza y quien vuelve entra como nuevo', () => {
    const io = createIo();
    const host = createSocket('detach-host', io);
    game.handleSocket(io, host);
    game.handleJoin(host, 'anfitrion', 'NEW', {});
    const roomId = lastEvent(host, 'joinedSuccess')?.payload?.roomId;

    const first = createSocket('detach-first', io);
    game.handleSocket(io, first);
    game.handleJoin(first, 'capitan', roomId, {});
    const joined = lastEvent(first, 'joinedSuccess')?.payload;
    assert.ok(joined?.playerId);

    first.handlers.get('guerra7_campaign_detach')({ playerId: joined.playerId, roomId });

    assert.equal(lastEvent(first, 'guerra7CampaignDetached')?.payload?.success, true);
    assert.equal(first.joinedRooms.has('guerra7_' + roomId), false);

    host.handlers.get('guerra7_campaign_sync')();
    const state = lastEvent(host, 'guerra7CampaignState')?.payload;
    assert.equal(state.players.some(item => item.id === joined.playerId), false, 'ya no está en la sala');

    // La plaza antigua no se puede recuperar...
    const second = createSocket('detach-second', io);
    game.handleSocket(io, second);
    game.handleRejoin(second, joined.playerId, roomId, { resumeToken: joined.resumeToken });
    assert.notEqual(lastEvent(second, 'joinedSuccess')?.payload?.isRejoin, true);

    // ...pero puede volver a unirse si hay hueco.
    game.handleJoin(second, 'capitan', roomId, {});
    const again = lastEvent(second, 'joinedSuccess')?.payload;
    assert.equal(again?.roomId, roomId);
    assert.notEqual(again?.playerId, joined.playerId);

    game.forceCloseRoom(io, roomId);
});

test('Guerra 7: salir en plena guerra deja la nación a la IA para quien llegue', async () => {
    const io = createIo();
    const host = createSocket('leave-host', io);
    game.handleSocket(io, host);
    game.handleJoin(host, 'anfitrion', 'NEW', {});
    const roomId = lastEvent(host, 'joinedSuccess')?.payload?.roomId;

    const quitter = createSocket('leave-quitter', io);
    game.handleSocket(io, quitter);
    game.handleJoin(quitter, 'desertor', roomId, {});
    const joined = lastEvent(quitter, 'joinedSuccess')?.payload;

    sendAction(host, { type: 'selectClan', clanId: 'cazador' });
    sendAction(host, { type: 'selectNation', nationId: 'redoria' });
    sendAction(quitter, { type: 'selectClan', clanId: 'cielo' });
    sendAction(quitter, { type: 'selectNation', nationId: 'verdalia' });
    sendAction(host, { type: 'startWar' });
    await new Promise(resolve => setTimeout(resolve, 5100));

    host.handlers.get('guerra7_campaign_sync')();
    const before = lastEvent(host, 'guerra7CampaignState')?.payload;
    const quitterTeam = before.teams.find(team => team.playerId === joined.playerId);
    assert.ok(quitterTeam, 'el desertor tiene nación');

    quitter.handlers.get('guerra7_campaign_detach')({ playerId: joined.playerId, roomId });

    host.handlers.get('guerra7_campaign_sync')();
    const after = lastEvent(host, 'guerra7CampaignState')?.payload;
    const freed = after.teams.find(team => team.nationId === quitterTeam.nationId);
    assert.equal(freed.isBot, true);
    assert.equal(freed.playerId, null);

    const newcomer = createSocket('leave-newcomer', io);
    game.handleSocket(io, newcomer);
    game.handleJoin(newcomer, 'relevo', roomId, {});
    const late = lastEvent(newcomer, 'joinedSuccess')?.payload;
    assert.ok(late?.playerId);
    sendAction(newcomer, { type: 'claimNation', nationId: quitterTeam.nationId });
    newcomer.handlers.get('guerra7_campaign_sync')();
    const claimed = lastEvent(newcomer, 'guerra7CampaignState')?.payload
        .teams.find(team => team.nationId === quitterTeam.nationId);
    assert.equal(claimed.playerId, late.playerId);

    game.forceCloseRoom(io, roomId);
});

test('Guerra 7: un participante puede reclamar una nación de IA tras comenzar la guerra', async () => {
    const io = createIo();
    const host = createSocket('late-host', io);

    game.handleSocket(io, host);
    game.handleJoin(host, 'capitan', 'NEW', {});

    const joinedHost = lastEvent(host, 'joinedSuccess')?.payload;
    const roomId = joinedHost.roomId;

    sendAction(host, {
        type: 'selectClan',
        clanId: 'cazador'
    });

    sendAction(host, {
        type: 'selectNation',
        nationId: 'redoria'
    });

    sendAction(host, { type: 'startWar' });

    // Espera a que termine el reparto inicial de cinco segundos.
    await new Promise(resolve => setTimeout(resolve, 5100));

    const latePlayer = createSocket('late-player', io);
    game.handleSocket(io, latePlayer);

    game.handleJoin(latePlayer, 'refuerzo', roomId, {});

    const joinedLate = lastEvent(latePlayer, 'joinedSuccess')?.payload;

    assert.ok(joinedLate?.playerId);
    assert.equal(joinedLate.roomId, roomId);

    const sync = latePlayer.handlers.get('guerra7_campaign_sync');
    sync();

    const initialState = lastEvent(
        latePlayer,
        'guerra7CampaignState'
    )?.payload;

    assert.equal(initialState.phase, 'ACTIVE');

    const available = initialState.teams.find(team =>
        team.isBot && !team.isNeutral && !team.playerId
    );

    assert.ok(available, 'Debe existir una nación jugable controlada por IA.');

    sendAction(latePlayer, {
        type: 'claimNation',
        nationId: available.nationId
    });

    sync();

    const updatedState = lastEvent(
        latePlayer,
        'guerra7CampaignState'
    )?.payload;

    const claimed = updatedState.teams.find(
        team => team.nationId === available.nationId
    );

    const player = updatedState.players.find(
        item => item.id === joinedLate.playerId
    );

    assert.equal(claimed.isBot, false);
    assert.equal(claimed.playerId, joinedLate.playerId);
    assert.equal(claimed.playerName, 'refuerzo');
    assert.equal(player.nationId, available.nationId);

    game.forceCloseRoom(io, roomId);
});

test('Guerra 7: el cliente olvida las credenciales al salir de la sala', () => {
    const client = require('node:fs').readFileSync('public/js/guerra7-campaign.js', 'utf8');
    assert.match(client, /guerra7_campaign_detach/);
    assert.match(client, /localStorage\.removeItem\('guerra7' \+ suffix\)/);
    assert.match(client, /claim-nation/);
});


test('Guerra 7: cada participante recibe su propio estado de lobby', () => {
    const io = createIo();

    const host = createSocket('identity-host', io);
    game.handleSocket(io, host);
    game.handleJoin(host, 'anfitrion', 'NEW', {});

    const roomId = lastEvent(host, 'joinedSuccess')?.payload?.roomId;
    assert.ok(roomId);

    const guest = createSocket('identity-guest', io);
    game.handleSocket(io, guest);
    game.handleJoin(guest, 'invitado', roomId, {});

    sendAction(host, {
        type: 'selectClan',
        clanId: 'cazador'
    });

    const hostState = lastEvent(host, 'guerra7CampaignState')?.payload;
    const guestState = lastEvent(guest, 'guerra7CampaignState')?.payload;

    assert.ok(hostState, 'El anfitrión debe recibir el estado del lobby');
    assert.ok(guestState, 'El invitado debe recibir el estado del lobby');

    const hostMe = hostState.players.find(player => player.isMe);
    const guestMe = guestState.players.find(player => player.isMe);

    assert.ok(hostMe, 'El estado del anfitrión debe identificarlo como isMe');
    assert.ok(guestMe, 'El estado del invitado debe identificarlo como isMe');

    assert.equal(hostState.viewerId, hostMe.id);
    assert.equal(guestState.viewerId, guestMe.id);
    assert.notEqual(hostState.viewerId, guestState.viewerId);

    assert.equal(hostMe.clanId, 'cazador');

    sendAction(host, {
        type: 'selectNation',
        nationId: 'redoria'
    });

    const updatedHostState =
        lastEvent(host, 'guerra7CampaignState')?.payload;

    const updatedHostMe =
        updatedHostState?.players.find(player => player.isMe);

    assert.equal(updatedHostMe?.nationId, 'redoria');
    assert.equal(updatedHostState?.viewerId, hostMe.id);
});
