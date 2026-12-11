'use strict';

// SUBASTAX · etapas 4, 5 y 7: salas, temática única, privacidad de pujas,
// control del anfitrión, UNICELULAR, reconexión, Xarcoins y nueva partida,
// con un servidor Socket.IO real y una SQLite temporal (nunca arcade.db).

const test = require('node:test');
const assert = require('node:assert/strict');
const NativeDatabase = require('better-sqlite3');

const {
    startSubastaxServer,
    tick,
    join,
    joinError,
    rejoin,
    act,
    state,
    databasePath
} = require('./helpers/subastaxTestServer');

const rewardsDbEnabled = () => process.env.XARLIESARCADE_TEST !== '1';

let server;
test.before(async () => { server = await startSubastaxServer(); });
test.after(async () => { await server.close(); });

async function setupRoom(count, prefix) {
    const clients = [];
    const sessions = [];
    for (let i = 0; i < count; i += 1) {
        const client = await server.connect(`${prefix}${i}`);
        const session = await join(client, `${prefix}${i}`, i === 0 ? 'NEW' : sessions[0].roomId);
        clients.push(client);
        sessions.push(session);
    }
    return { clients, sessions, roomId: sessions[0].roomId, host: clients[0] };
}

const roomOf = setup => server.game._rooms[setup.roomId];

async function ok(client, payload) {
    const reply = await act(client, payload);
    assert.equal(reply.ok, true, `${payload.type}: ${reply.error}`);
    return reply;
}

function pointsFor(roomId) {
    const database = new NativeDatabase(databasePath, { readonly: true });
    try {
        return database.prepare('SELECT player, points FROM player_points WHERE room = ? ORDER BY player').all(roomId);
    } catch (_) {
        return [];
    } finally {
        database.close();
    }
}

// Juega una subasta completa: pujas según amounts[i] (o 0), revela,
// confirma y pasa a la siguiente.
async function playAuction(setup, amounts) {
    for (let i = 0; i < setup.clients.length; i += 1) {
        await ok(setup.clients[i], { type: 'bid', amount: amounts[i] ?? 0 });
    }
    await ok(setup.host, { type: 'reveal' });
    await ok(setup.host, { type: 'confirm' });
    await ok(setup.host, { type: 'next' });
}

// --- Sala y temática ---------------------------------------------------------------------

test('mínimo 2 y máximo 6 jugadores conectados', async () => {
    const solo = await setupRoom(1, 'min');
    assert.equal((await act(solo.host, { type: 'start' })).code, 'too_few_players');

    const full = await setupRoom(6, 'max');
    const seventh = await server.connect('max-extra');
    assert.match(await joinError(seventh, 'max6', full.roomId), /6 jugadores/);
    await ok(full.host, { type: 'start' });
    assert.equal(roomOf(full).game.players.length, 6);
});

test('una única temática por partida, bloqueada al empezar y con cartas solo suyas', async () => {
    const setup = await setupRoom(2, 'tema');
    assert.equal((await act(setup.host, { type: 'settings', settings: { themeId: 'mezcla' } })).code, 'invalid_theme');
    assert.equal((await act(setup.clients[1], { type: 'settings', settings: { themeId: 'animales' } })).code, 'not_host');
    await ok(setup.host, { type: 'settings', settings: { themeId: 'animales', auctions: 8 } });

    let snapshot = await state(setup.clients[1]);
    assert.equal(snapshot.settings.theme.label, 'Animales', 'todos ven la misma temática');
    await ok(setup.host, { type: 'start' });

    assert.equal((await act(setup.host, { type: 'settings', settings: { themeId: 'coches' } })).code, 'not_now');
    const game = roomOf(setup).game;
    assert.equal(game.theme.id, 'animales');
    assert.ok(game.drawPile.every(card => card.categoryId === 'animales'));
    assert.equal(new Set(game.drawPile.map(card => card.id)).size, 8);

    snapshot = await state(setup.clients[1]);
    assert.equal(snapshot.game.theme.label, 'Animales');
    assert.ok(snapshot.game.auction.card.id.startsWith('animales:'));
});

test('LIBRE: no se puede empezar sin nombre y 20 artículos', async () => {
    const setup = await setupRoom(2, 'libre');
    await ok(setup.host, { type: 'settings', settings: { themeId: 'libre', freeLabel: 'Quesos', freeItems: 'Manchego\nIdiazábal' } });
    const snapshot = await state(setup.host);
    assert.equal(snapshot.settings.themeReady, false);
    assert.equal(snapshot.settings.freeItemCount, 2);
    assert.equal((await act(setup.host, { type: 'start' })).code, 'theme_not_ready');

    const items = Array.from({ length: 20 }, (_, i) => `Queso ${i + 1}`).join('\n');
    await ok(setup.host, { type: 'settings', settings: { freeItems: items } });
    // Los demás no reciben la lista (solo quien la edita).
    assert.equal((await state(setup.clients[1])).settings.freeItems, '');
    await ok(setup.host, { type: 'start' });
    const game = roomOf(setup).game;
    assert.equal(game.theme.label, 'Quesos');
    assert.ok(game.drawPile.every(card => card.categoryId === 'libre' && /^Queso \d+$/.test(card.name)));
});

// --- Pujas ---------------------------------------------------------------------------------

test('pujas privadas, bloqueadas y validadas en el servidor; revelación simultánea', async () => {
    const setup = await setupRoom(3, 'puja');
    await ok(setup.host, { type: 'settings', settings: { auctions: 8 } });
    await ok(setup.host, { type: 'start' });

    assert.equal((await act(setup.clients[1], { type: 'bid', amount: 21 })).code, 'over_budget');
    assert.equal((await act(setup.clients[1], { type: 'bid', amount: '3' })).code, 'invalid_bid');
    // Pujar por otro no sirve en multijugador: se ignora el id y cuenta como propia.
    const reply = await ok(setup.clients[1], { type: 'bid', amount: 7, playerId: setup.sessions[2].playerId });
    assert.equal(reply.amount, undefined, 'la respuesta no repite la cantidad');
    assert.equal((await act(setup.clients[1], { type: 'bid', amount: 2 })).code, 'already_bid');

    const other = await state(setup.clients[2]);
    assert.doesNotMatch(JSON.stringify(other.game), /"amount"/, 'nadie ve pujas ajenas antes de revelar');
    assert.deepEqual(other.game.auction.submitted, [setup.sessions[1].playerId]);
    assert.equal((await state(setup.clients[1])).game.auction.myBids.main, 7);

    assert.equal((await act(setup.clients[1], { type: 'reveal' })).code, 'not_host');
    assert.equal((await act(setup.host, { type: 'reveal' })).code, 'missing_bids');
    await ok(setup.host, { type: 'bid', amount: 0 });
    await ok(setup.clients[2], { type: 'bid', amount: 20 });
    await ok(setup.host, { type: 'reveal' });

    const revealed = await state(setup.clients[1]);
    assert.equal(revealed.game.auction.bids.length, 3);
    assert.equal(revealed.game.auction.outcome.winnerId, setup.sessions[2].playerId);
    assert.equal(revealed.game.players[2].coins, 20, 'revelar no cobra');

    await ok(setup.host, { type: 'confirm' });
    assert.equal((await act(setup.host, { type: 'confirm' })).code, 'not_revealed', 'no se adjudica dos veces');
    const after = await state(setup.clients[1]);
    assert.equal(after.game.players[2].coins, 0);
    assert.equal(after.game.players[2].collection.length, 1);
    assert.equal(after.game.players[1].coins, 20);
});

test('empate: desempate solo entre los empatados', async () => {
    const setup = await setupRoom(3, 'tie');
    await ok(setup.host, { type: 'start' });
    await ok(setup.host, { type: 'bid', amount: 4 });
    await ok(setup.clients[1], { type: 'bid', amount: 4 });
    await ok(setup.clients[2], { type: 'bid', amount: 1 });
    await ok(setup.host, { type: 'reveal' });
    assert.equal((await state(setup.host)).game.auction.outcome.type, 'tie');
    await ok(setup.host, { type: 'tiebreak' });
    assert.equal((await act(setup.clients[2], { type: 'bid', amount: 9 })).code, 'not_in_tiebreak');
    assert.equal((await act(setup.host, { type: 'bid', amount: 4 })).code, 'tiebreak_low');
    await ok(setup.host, { type: 'bid', amount: 6 });
    await ok(setup.clients[1], { type: 'bid', amount: 0 });
    await ok(setup.host, { type: 'reveal' });
    await ok(setup.host, { type: 'confirm' });
    const snapshot = await state(setup.host);
    assert.equal(snapshot.game.players[0].coins, 14);
    assert.equal(snapshot.game.players[0].collection.length, 1);
});

test('acciones desconocidas, mal formadas o fuera de turno se rechazan', async () => {
    const setup = await setupRoom(2, 'evil');
    assert.equal((await act(setup.host, { type: 'giveCoins', amount: 99 })).code, 'invalid');
    assert.equal((await act(setup.host, { type: '__proto__' })).code, 'invalid');
    assert.equal((await act(setup.host, { type: 'bid', amount: 3 })).code, 'not_now');
    assert.equal((await act(setup.clients[1], { type: 'start' })).code, 'not_host');
    await ok(setup.host, { type: 'start' });
    assert.equal((await act(setup.host, { type: 'next' })).code, 'not_resolved');
    assert.equal((await act(setup.host, { type: 'confirm' })).code, 'not_revealed');
    assert.equal((await act(setup.clients[1], { type: 'kick', playerId: setup.sessions[0].playerId })).code, 'not_host');
    const outsider = await server.connect('evil-out');
    assert.equal((await act(outsider, { type: 'bid', amount: 1 })).code, 'no_session');
});

// --- Reconexión -----------------------------------------------------------------------------

test('reconexión: conserva plaza, monedas, colección y puja confirmada (sin poder cambiarla)', async () => {
    const setup = await setupRoom(2, 'recon');
    await ok(setup.host, { type: 'start' });
    await playAuction(setup, [3, 0]);
    await ok(setup.clients[1], { type: 'bid', amount: 5 });

    setup.clients[1].terminate();
    await tick(80);
    // El anfitrión no puede revelar sin él... salvo que siga desconectado:
    // su puja ya está, así que solo falta la del anfitrión.
    const again = await server.connect('recon1-b');
    const result = await rejoin(again, setup.sessions[1]);
    assert.equal(result.ok, true);
    const snapshot = await state(again);
    assert.equal(snapshot.game.auction.number, 2);
    assert.equal(snapshot.game.auction.myBids.main, 5);
    assert.equal((await act(again, { type: 'bid', amount: 1 })).code, 'already_bid');
    assert.equal(snapshot.game.players[0].coins, 17);
    assert.equal(snapshot.game.players[0].collection.length, 1);

    // Un token falso no recupera la plaza.
    const thief = await server.connect('recon-thief');
    const stolen = await rejoin(thief, { ...setup.sessions[1], resumeToken: 'f'.repeat(64) });
    assert.equal(stolen.ok, false);
});

// --- Final, Xarcoins y nueva partida ------------------------------------------------------

test('partida completa: 5 Xarcoins para cada uno una sola vez, sin ganador, y nueva partida con 20 monedas', async () => {
    const setup = await setupRoom(3, 'fin');
    await ok(setup.host, { type: 'settings', settings: { auctions: 8, themeId: 'mus' } });
    await ok(setup.host, { type: 'start' });
    for (let i = 0; i < 8; i += 1) await playAuction(setup, [i % 3 === 0 ? 2 : 0, i % 3 === 1 ? 2 : 0, 0]);

    const snapshot = await state(setup.host);
    assert.equal(snapshot.phase, 'FINISHED');
    assert.equal(snapshot.game.summary.players.length, 3);
    assert.deepEqual(snapshot.rewards.map(item => item.points), [5, 5, 5]);
    if (rewardsDbEnabled()) {
        assert.deepEqual(pointsFor(setup.roomId).map(row => [row.player, row.points]), [['fin0', 5], ['fin1', 5], ['fin2', 5]]);
    }

    // Más acciones no vuelven a pagar.
    assert.equal((await act(setup.host, { type: 'next' })).code, 'not_now');
    await ok(setup.host, { type: 'rematch' });
    await ok(setup.host, { type: 'settings', settings: { themeId: 'videojuegos' } });
    await ok(setup.host, { type: 'start' });
    const second = await state(setup.clients[1]);
    assert.equal(second.game.theme.label, 'Videojuegos');
    assert.ok(second.game.players.every(player => player.coins === 20 && player.collection.length === 0));
    if (rewardsDbEnabled()) assert.equal(pointsFor(setup.roomId).length, 3, 'la nueva partida aún no ha pagado');
});

test('si se quedan menos de dos jugadores la partida se cierra sin Xarcoins', async () => {
    const setup = await setupRoom(2, 'aban');
    await ok(setup.host, { type: 'start' });
    setup.clients[1].emit('leaveGame', { playerId: setup.sessions[1].playerId, roomId: setup.roomId });
    await tick(80);
    const snapshot = await state(setup.host);
    assert.equal(snapshot.phase, 'FINISHED');
    assert.deepEqual(snapshot.rewards, []);
});

// --- UNICELULAR -------------------------------------------------------------------------------

test('UNICELULAR: un móvil, pujas que nunca vuelven al dispositivo y colecciones separadas', async () => {
    const setup = await setupRoom(1, 'uni');
    const device = setup.host;
    await ok(device, { type: 'settings', settings: { mode: 'unicelular', auctions: 8 } });
    for (const name of ['Ana', 'Beto']) await ok(device, { type: 'addLocal', name });
    assert.equal((await act(device, { type: 'addLocal', name: 'ana' })).code, 'duplicate_name');
    assert.equal((await act(device, { type: 'addLocal', name: 'uni0' })).code, 'duplicate_name', 'el anfitrión ya tiene plaza');

    const other = await server.connect('uni-other');
    assert.match(await joinError(other, 'otro', setup.roomId), /UNICELULAR/);

    let snapshot = await state(device);
    assert.deepEqual(snapshot.participants.map(item => item.name), ['uni0', 'Ana', 'Beto']);
    assert.equal(snapshot.participants[0].hostSeat, true);
    await ok(device, { type: 'start' });

    const ids = roomOf(setup).game.players.map(player => player.id);
    assert.equal((await act(device, { type: 'bid', amount: 3 })).code, 'invalid_player', 'hay que decir quién puja');
    const reply = await ok(device, { type: 'bid', amount: 9, playerId: ids[1] });
    assert.deepEqual(Object.keys(reply), ['ok']);
    snapshot = await state(device);
    assert.equal(snapshot.game.auction.myBids, null);
    assert.doesNotMatch(JSON.stringify(snapshot.game), /"amount"/, 'la puja de Ana no vuelve al móvil');
    assert.deepEqual(snapshot.game.auction.submitted, [ids[1]]);
    assert.equal((await act(device, { type: 'bid', amount: 1, playerId: ids[1] })).code, 'already_bid');

    await ok(device, { type: 'bid', amount: 2, playerId: ids[0] });
    await ok(device, { type: 'bid', amount: 0, playerId: ids[2] });
    await ok(device, { type: 'reveal' });
    await ok(device, { type: 'confirm' });
    snapshot = await state(device);
    assert.deepEqual(snapshot.game.players.map(player => player.coins), [20, 11, 20]);
    assert.equal(snapshot.game.players[1].collection.length, 1);
});

test('UNICELULAR: solo la plaza del dueño del móvil cobra, y solo con cuenta', async () => {
    // Dueño con cuenta verificada.
    const owner = await server.connect('uni-acc');
    owner.emit('testLogin', 'alicia');
    await tick(30);
    const session = await join(owner, 'alicia');
    const setup = { clients: [owner], sessions: [session], roomId: session.roomId, host: owner };
    await ok(owner, { type: 'settings', settings: { mode: 'unicelular', auctions: 8 } });
    await ok(owner, { type: 'addLocal', name: 'Invitado' });
    await ok(owner, { type: 'start' });
    const ids = roomOf(setup).game.players.map(player => player.id);
    for (let i = 0; i < 8; i += 1) {
        await ok(owner, { type: 'bid', amount: 1, playerId: ids[0] });
        await ok(owner, { type: 'bid', amount: 0, playerId: ids[1] });
        await ok(owner, { type: 'reveal' });
        await ok(owner, { type: 'confirm' });
        await ok(owner, { type: 'next' });
    }
    const snapshot = await state(owner);
    assert.deepEqual(snapshot.rewards, [{ player: 'alicia', points: 5 }]);
    if (rewardsDbEnabled()) assert.deepEqual(pointsFor(setup.roomId).map(row => row.player), ['alicia']);

    // Sin cuenta: nadie cobra.
    const anon = await setupRoom(1, 'unianon');
    await ok(anon.host, { type: 'settings', settings: { mode: 'unicelular', auctions: 8 } });
    await ok(anon.host, { type: 'addLocal', name: 'Pepe' });
    await ok(anon.host, { type: 'start' });
    const anonIds = roomOf(anon).game.players.map(player => player.id);
    for (let i = 0; i < 8; i += 1) {
        for (const id of anonIds) await ok(anon.host, { type: 'bid', amount: 0, playerId: id });
        await ok(anon.host, { type: 'reveal' });
        await ok(anon.host, { type: 'confirm' });
        await ok(anon.host, { type: 'next' });
    }
    assert.deepEqual((await state(anon.host)).rewards, []);
});

test('la recompensa no se duplica aunque se repita el cierre', async () => {
    const setup = await setupRoom(2, 'dup');
    await ok(setup.host, { type: 'settings', settings: { auctions: 8 } });
    await ok(setup.host, { type: 'start' });
    for (let i = 0; i < 8; i += 1) await playAuction(setup, [0, 0]);
    const room = roomOf(setup);
    // Forzar un segundo cierre de la misma partida.
    server.game._awardRewards(room);
    if (rewardsDbEnabled()) assert.equal(pointsFor(setup.roomId).length, 2);
});
