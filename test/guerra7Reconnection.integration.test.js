'use strict';

// Fase 0 — Reconexiones de Guerra 7 con sockets reales.
// Levanta un servidor Socket.IO en un puerto efímero con el módulo real
// games/guerra7.js sobre una SQLite temporal (nunca arcade.db) y conecta
// clientes WebSocket reales.

const { describe, before, after, test } = require('node:test');
const assert = require('node:assert/strict');

const {
    startGuerra7Server,
    tick,
    join,
    rejoin,
    syncState,
    action
} = require('./helpers/guerra7TestServer');

describe('Guerra 7 · reconexiones con sockets reales', () => {
    let server;

    before(async () => {
        server = await startGuerra7Server();
    });

    after(async () => {
        await server.close();
    });

    const connect = name => server.connect(name);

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
});
