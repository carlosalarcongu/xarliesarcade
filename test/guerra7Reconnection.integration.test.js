'use strict';

// Fase 0 — Reconexiones de Guerra 7 con sockets reales.
// Levanta un servidor Socket.IO en un puerto efímero con el módulo real
// games/guerra7.js sobre una SQLite temporal (nunca arcade.db) y conecta
// clientes WebSocket reales.

process.env.GUERRA7_LOBBY_GRACE_MS = '300';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const NativeDatabase = require('better-sqlite3');
const { Server } = require('socket.io');

const loadGameIsolated = require('./helpers/loadGameIsolated');
const SocketIoWsClient = require('./helpers/socketIoWsClient');
const { markSocketAuthenticated } = require('../lib/socketAuthorization');

assert.notEqual(
    path.resolve(loadGameIsolated.databasePath),
    path.resolve(__dirname, '..', 'arcade.db'),
    'Los tests nunca deben utilizar la base de datos de producción'
);

// Cuentas registradas de prueba en la BD temporal.
const seedDb = new NativeDatabase(loadGameIsolated.databasePath);
seedDb.exec(`
    CREATE TABLE IF NOT EXISTS users (username TEXT, account_id TEXT);
    INSERT INTO users (username, account_id) VALUES ('alicia', 'acc-alicia'), ('bruno', 'acc-bruno');
`);
seedDb.close();

const game = loadGameIsolated('guerra7');

let httpServer;
let io;
let url;
const clients = [];

test.before(async () => {
    httpServer = http.createServer();

    // pingTimeout alto: un socket "muerto" que no se cierra sigue figurando
    // como conectado, igual que un móvil antes de que expire el ping.
    io = new Server(httpServer, { pingTimeout: 60000, pingInterval: 25000 });

    io.on('connection', socket => {
        // Equivalente a initSession en server.js (verificación ya superada).
        socket.on('testLogin', username => {
            markSocketAuthenticated(socket, username, true);
        });

        // Mismo reparto que server.js para joinRoom / rejoin.
        socket.on('joinRoom', data => {
            game.handleJoin(socket, data.name, data.roomId, data);
        });

        socket.on('rejoin', data => {
            game.handleRejoin(socket, data.savedId, data.savedRoomId, data);
        });

        game.handleSocket(io, socket);
    });

    await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));

    url = `ws://127.0.0.1:${httpServer.address().port}/socket.io/?EIO=4&transport=websocket`;
});

test.after(async () => {
    for (const client of clients) client.terminate();
    for (const room of game.getRooms()) game.forceCloseRoom(io, room.id);
    io.close();
    await new Promise(resolve => httpServer.close(resolve));
});

async function connect(name) {
    const client = new SocketIoWsClient(name, url);
    clients.push(client);
    await client.connect();
    return client;
}

const tick = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms));

async function join(client, name, roomId = 'NEW') {
    const since = client.mark();
    client.emit('joinRoom', { name, room: 'guerra7', roomId });

    return Promise.race([
        client.waitFor('joinedSuccess', () => true, { since }),
        client.waitFor('joinError', () => true, { since }).then(message => {
            throw new Error(`${client.name}: joinError ${message}`);
        })
    ]);
}

async function rejoin(client, session) {
    const since = client.mark();

    client.emit('rejoin', {
        savedId: session.playerId,
        savedRoom: 'guerra7',
        savedRoomId: session.roomId,
        resumeToken: session.resumeToken
    });

    return Promise.race([
        client.waitFor('joinedSuccess', () => true, { since })
            .then(payload => ({ ok: true, payload })),
        client.waitFor('sessionExpired', () => true, { since })
            .then(payload => ({ ok: false, payload }))
    ]);
}

async function syncState(client) {
    const since = client.mark();
    const ack = await client.emitAck('guerra7_campaign_sync');
    if (!ack?.ok) return { ack, state: null };
    const state = await client.waitFor('guerra7CampaignState', () => true, { since });
    return { ack, state };
}

function action(client, payload) {
    client.emit('guerra7_campaign_action', payload);
}

function findPlayer(state, playerId) {
    return state.players.find(player => player.id === playerId);
}

function closeAll(...list) {
    for (const client of list) client.terminate();
}

test('volver a la pestaña con el socket vivo no expulsa al jugador', async () => {
    const host = await connect('host-visible');
    const session = await join(host, 'visible');

    const result = await rejoin(host, session);

    assert.equal(result.ok, true, 'un rejoin con el mismo socket debe aceptarse');
    assert.equal(result.payload.isRejoin, true);
    assert.equal(result.payload.playerId, session.playerId);
    assert.equal(
        result.payload.resumeToken,
        undefined,
        'el mismo socket no rota el token: el cliente conserva el suyo'
    );

    // El token original sigue siendo válido.
    const again = await rejoin(host, session);
    assert.equal(again.ok, true);

    const { state } = await syncState(host);
    assert.equal(findPlayer(state, session.playerId).connected, true);

    closeAll(host);
});

test('reconectar con un socket nuevo antes de que el servidor detecte la caída recupera la plaza', async () => {
    const oldSocket = await connect('old-alive');
    const session = await join(oldSocket, 'zombi');

    action(oldSocket, { type: 'selectClan', clanId: 'cazador' });
    await tick();

    // El socket anterior NO se cierra: simula un móvil cuya conexión ha
    // muerto pero el servidor todavía no lo sabe.
    const fresh = await connect('fresh');
    const sinceOld = oldSocket.mark();
    const result = await rejoin(fresh, session);

    assert.equal(result.ok, true, 'el token válido debe recuperar la plaza');
    assert.match(result.payload.resumeToken, /^[a-f0-9]{64}$/);
    assert.notEqual(result.payload.resumeToken, session.resumeToken);

    // El socket anterior queda desvinculado y avisado.
    await oldSocket.waitFor('guerra7SessionReplaced', () => true, { since: sinceOld });
    const oldSync = await oldSocket.emitAck('guerra7_campaign_sync');
    assert.equal(oldSync.ok, false);

    // El nuevo socket controla la plaza y conserva el clan.
    const { state } = await syncState(fresh);
    const me = findPlayer(state, session.playerId);
    assert.equal(me.connected, true);
    assert.equal(me.clanId, 'cazador');
    assert.equal(state.players.length, 1, 'no se duplica la plaza');

    // El token antiguo ya no sirve después de la rotación.
    const replay = await rejoin(await connect('replay'), session);
    assert.equal(replay.ok, false);
    assert.equal(replay.payload.reason, 'INVALID_SESSION');
    assert.equal(replay.payload.recoverable, false);

    closeAll(oldSocket, fresh);
});

test('un corte abrupto marca la plaza como desconectada y el rejoin conserva país, clan y anfitrión', async () => {
    const host = await connect('host-cut');
    const hostSession = await join(host, 'anfitrion');
    const guest = await connect('guest-cut');
    const guestSession = await join(guest, 'invitado', hostSession.roomId);

    action(host, { type: 'selectClan', clanId: 'cazador' });
    action(guest, { type: 'selectClan', clanId: 'cazador' });
    await tick();

    const { state: lobby } = await syncState(host);
    const nationId = lobby.playableNationIds[1];
    action(guest, { type: 'selectNation', nationId });
    await tick();

    guest.terminate();
    await tick(100);

    const { state: afterCut } = await syncState(host);
    assert.equal(findPlayer(afterCut, guestSession.playerId).connected, false);
    assert.equal(afterCut.hostPlayerId, hostSession.playerId);

    const back = await connect('guest-back');
    const result = await rejoin(back, guestSession);
    assert.equal(result.ok, true);

    const { state } = await syncState(back);
    const me = findPlayer(state, guestSession.playerId);
    assert.equal(me.connected, true);
    assert.equal(me.nationId, nationId);
    assert.equal(me.clanId, 'cazador');
    assert.equal(state.players.length, 2);

    closeAll(host, back);
});

test('en el lobby, una plaza desconectada se libera tras el periodo de gracia', async () => {
    const host = await connect('host-grace');
    const hostSession = await join(host, 'jefe');
    const ghost = await connect('ghost');
    const ghostSession = await join(ghost, 'fantasma', hostSession.roomId);

    ghost.terminate();
    await tick(500);

    const { state } = await syncState(host);
    assert.equal(findPlayer(state, ghostSession.playerId), undefined);
    assert.equal(state.players.length, 1);

    // El fantasma ya no puede reclamar la plaza liberada.
    const late = await rejoin(await connect('ghost-late'), ghostSession);
    assert.equal(late.ok, false);
    assert.equal(late.payload.reason, 'INVALID_SESSION');

    closeAll(host);
});

test('si vuelve dentro del periodo de gracia, conserva la plaza', async () => {
    const host = await connect('host-grace-ok');
    const hostSession = await join(host, 'capitana');
    const guest = await connect('guest-grace-ok');
    const guestSession = await join(guest, 'rapido', hostSession.roomId);

    guest.terminate();
    await tick(100);

    const back = await connect('guest-grace-back');
    assert.equal((await rejoin(back, guestSession)).ok, true);

    await tick(400);

    const { state } = await syncState(host);
    assert.equal(findPlayer(state, guestSession.playerId)?.connected, true);

    closeAll(host, back);
});

test('un jugador desconectado sin clan no bloquea el inicio de la guerra', async () => {
    const host = await connect('host-start');
    const hostSession = await join(host, 'general');
    const idle = await connect('idle');
    await join(idle, 'dormido', hostSession.roomId);

    action(host, { type: 'selectClan', clanId: 'cazador' });
    action(host, { type: 'setSelectionMode', mode: 'random' });
    await tick();

    // Se desconecta sin elegir clan; el anfitrión inicia antes de que
    // venza el periodo de gracia.
    idle.terminate();
    await tick(50);

    const since = host.mark();
    action(host, { type: 'startWar' });

    const allocation = await host.waitFor('guerra7CampaignAllocation', () => true, { since });
    assert.equal(allocation.phase, 'ALLOCATING');
    assert.equal(allocation.players.length, 1);
    assert.equal(host.eventsSince(since, 'guerra7CampaignError').length, 0);

    closeAll(host);
});

test('durante la guerra, la reconexión conserva el control del ejército', async () => {
    const host = await connect('host-war');
    const hostSession = await join(host, 'mariscal');

    action(host, { type: 'selectClan', clanId: 'cazador' });
    action(host, { type: 'setSelectionMode', mode: 'random' });
    await tick();

    const sinceStart = host.mark();
    action(host, { type: 'startWar' });
    const allocation = await host.waitFor('guerra7CampaignAllocation', () => true, { since: sinceStart });

    const teamBefore = allocation.teams.find(team => team.playerId === hostSession.playerId);
    assert.ok(teamBefore, 'el anfitrión tiene nación asignada');

    host.terminate();

    const back = await connect('host-war-back');
    assert.equal((await rejoin(back, hostSession)).ok, true);

    const { state } = await syncState(back);
    const teamAfter = state.teams.find(team => team.playerId === hostSession.playerId);
    assert.equal(teamAfter.nationId, teamBefore.nationId);
    assert.equal(teamAfter.clanId, teamBefore.clanId);
    assert.deepEqual(teamAfter.selectedUnitIds, teamBefore.selectedUnitIds);

    // Sigue pudiendo dar órdenes a su ejército.
    const units = teamAfter.unlockedUnitIds.slice(0, 1);
    const since = back.mark();
    action(back, { type: 'setArmy', selectedUnitIds: units });
    const updated = await back.waitFor('guerra7CampaignArmyUpdated', () => true, { since });
    assert.deepEqual(updated.selectedUnitIds, units);

    closeAll(back);
});

test('una cuenta registrada recupera su plaza sin token y otra cuenta no puede usarla', async () => {
    const first = await connect('alicia-1');
    first.emit('testLogin', 'alicia');
    await tick();
    const session = await join(first, 'alicia');

    first.terminate();
    await tick();

    // Mismo usuario en otro dispositivo, sin token guardado.
    const second = await connect('alicia-2');
    second.emit('testLogin', 'alicia');
    await tick();
    const recovered = await join(second, 'alicia', session.roomId);
    assert.equal(recovered.isRejoin, true);
    assert.equal(recovered.playerId, session.playerId);

    const { state } = await syncState(second);
    assert.equal(state.players.length, 1);

    // Un anónimo no puede suplantar el nombre de la cuenta.
    const impostor = await connect('alicia-falsa');
    const since = impostor.mark();
    impostor.emit('joinRoom', { name: 'alicia', room: 'guerra7', roomId: session.roomId });
    const error = await impostor.waitFor('joinError', () => true, { since });
    assert.match(error, /cuenta registrada/i);

    // Otra cuenta con el token robado tampoco: motivo recuperable,
    // para no borrar credenciales legítimas antes de iniciar sesión.
    const other = await connect('bruno');
    other.emit('testLogin', 'bruno');
    await tick();
    const stolen = await rejoin(other, { ...session, resumeToken: recovered.resumeToken });
    assert.equal(stolen.ok, false);
    assert.equal(stolen.payload.reason, 'ACCOUNT_MISMATCH');

    closeAll(second, impostor, other);
});

test('una sala inexistente devuelve un motivo irrecuperable', async () => {
    const client = await connect('no-room');
    const result = await rejoin(client, {
        playerId: 'x',
        roomId: 'G7-NOEXISTE-0000',
        resumeToken: 'a'.repeat(64)
    });

    assert.equal(result.ok, false);
    assert.equal(result.payload.reason, 'ROOM_NOT_FOUND');
    assert.equal(result.payload.recoverable, false);

    closeAll(client);
});
