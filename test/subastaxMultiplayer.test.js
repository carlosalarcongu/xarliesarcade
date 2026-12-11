'use strict';

// SUBASTAX · etapas 4, 5 y 7: salas, temática única, subasta abierta,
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

// Juega una subasta: subidas en orden [[índiceCliente, paso], ...], el
// anfitrión cierra y pasa a la siguiente.
async function playAuction(setup, raises = []) {
    for (const [index, step] of raises) await ok(setup.clients[index], { type: 'raise', step });
    await ok(setup.host, { type: 'close' });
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

test('subasta abierta: cada subida llega a todos al momento, validada en el servidor', async () => {
    const setup = await setupRoom(3, 'puja');
    await ok(setup.host, { type: 'settings', settings: { auctions: 8 } });
    await ok(setup.host, { type: 'start' });

    assert.equal((await act(setup.clients[1], { type: 'raise', step: 5 })).code, 'invalid_step');
    assert.equal((await act(setup.clients[1], { type: 'raise', step: '1' })).code, 'invalid_step');
    // Otro jugador lo ve en su siguiente estado, sin pedir nada.
    const since = setup.clients[2].mark();
    await ok(setup.clients[1], { type: 'raise', step: 3, playerId: setup.sessions[2].playerId });
    const pushed = await setup.clients[2].waitFor('subastax:state', payload => payload.game?.auction?.highBid === 3, { since });
    assert.equal(pushed.game.auction.leaderId, setup.sessions[1].playerId, 'el id del mensaje se ignora: puja por sí mismo');
    assert.equal((await act(setup.clients[1], { type: 'raise', step: 1 })).code, 'already_leading');

    // Dos pulsaciones a la vez sobre la misma puja: la segunda se rechaza.
    await ok(setup.clients[2], { type: 'raise', step: 1, expected: 3 });
    assert.equal((await act(setup.host, { type: 'raise', step: 1, expected: 3 })).code, 'stale_bid');
    await ok(setup.host, { type: 'raise', step: 4, expected: 4 });

    assert.equal((await act(setup.clients[1], { type: 'close' })).code, 'not_host');
    let snapshot = await state(setup.clients[1]);
    assert.equal(snapshot.game.auction.highBid, 8);
    assert.deepEqual(snapshot.game.auction.log.map(item => item.amount), [3, 4, 8]);
    assert.equal(snapshot.game.players[0].coins, 20, 'pujar no cobra');

    await ok(setup.host, { type: 'close' });
    assert.equal((await act(setup.host, { type: 'close' })).code, 'not_bidding', 'no se adjudica dos veces');
    snapshot = await state(setup.clients[1]);
    assert.equal(snapshot.game.players[0].coins, 12);
    assert.equal(snapshot.game.players[0].collection.length, 1);
    assert.equal(snapshot.game.players[1].coins, 20);
});

test('nadie puede pujar por encima de sus monedas', async () => {
    const setup = await setupRoom(2, 'tope');
    await ok(setup.host, { type: 'start' });
    for (let i = 0; i < 5; i += 1) await ok(setup.clients[i % 2], { type: 'raise', step: 4 });
    assert.equal((await act(setup.clients[1], { type: 'raise', step: 1 })).code, 'over_budget');
});

test('acciones desconocidas, mal formadas o fuera de turno se rechazan', async () => {
    const setup = await setupRoom(2, 'evil');
    assert.equal((await act(setup.host, { type: 'giveCoins', amount: 99 })).code, 'invalid');
    assert.equal((await act(setup.host, { type: '__proto__' })).code, 'invalid');
    assert.equal((await act(setup.host, { type: 'raise', step: 1 })).code, 'not_now');
    assert.equal((await act(setup.clients[1], { type: 'start' })).code, 'not_host');
    await ok(setup.host, { type: 'start' });
    assert.equal((await act(setup.host, { type: 'next' })).code, 'not_resolved');
    assert.equal((await act(setup.host, { type: 'assign', playerId: null })).code, 'not_uni');
    assert.equal((await act(setup.clients[1], { type: 'kick', playerId: setup.sessions[0].playerId })).code, 'not_host');
    const outsider = await server.connect('evil-out');
    assert.equal((await act(outsider, { type: 'raise', step: 1 })).code, 'no_session');
});

// --- Reconexión -----------------------------------------------------------------------------

test('reconexión: conserva plaza, monedas, colección y la puja que llevaba', async () => {
    const setup = await setupRoom(2, 'recon');
    await ok(setup.host, { type: 'start' });
    await playAuction(setup, [[0, 3]]);
    await ok(setup.clients[1], { type: 'raise', step: 2 });

    setup.clients[1].terminate();
    await tick(80);
    const again = await server.connect('recon1-b');
    const result = await rejoin(again, setup.sessions[1]);
    assert.equal(result.ok, true);
    const snapshot = await state(again);
    assert.equal(snapshot.game.auction.number, 2);
    assert.equal(snapshot.game.auction.leaderId, setup.sessions[1].playerId);
    assert.equal(snapshot.game.auction.highBid, 2);
    assert.equal(snapshot.game.players[0].coins, 17);
    assert.equal(snapshot.game.players[0].collection.length, 1);
    assert.equal((await act(again, { type: 'raise', step: 1 })).code, 'already_leading');

    const thief = await server.connect('recon-thief');
    const stolen = await rejoin(thief, { ...setup.sessions[1], resumeToken: 'f'.repeat(64) });
    assert.equal(stolen.ok, false);
});

// --- Final, Xarcoins y nueva partida ------------------------------------------------------

test('partida completa: 5 Xarcoins para cada uno una sola vez, sin ganador, y nueva partida con 20 monedas', async () => {
    const setup = await setupRoom(3, 'fin');
    await ok(setup.host, { type: 'settings', settings: { auctions: 8, themeId: 'mus' } });
    await ok(setup.host, { type: 'start' });
    for (let i = 0; i < 8; i += 1) await playAuction(setup, i % 3 === 0 ? [[0, 2]] : i % 3 === 1 ? [[1, 2]] : []);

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

test('UNICELULAR: una pantalla para todos; el anfitrión asigna cada carta por el precio acordado', async () => {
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
    assert.equal((await act(device, { type: 'raise', step: 1 })).code, 'not_multi', 'en UNICELULAR no se sube pulsando');
    assert.equal((await act(device, { type: 'assign', playerId: ids[1], price: 21 })).code, 'over_budget');
    await ok(device, { type: 'assign', playerId: ids[1], price: 9 });
    assert.equal((await act(device, { type: 'assign', playerId: ids[2], price: 1 })).code, 'not_bidding');
    await ok(device, { type: 'next' });
    await ok(device, { type: 'assign', playerId: null });
    snapshot = await state(device);
    assert.deepEqual(snapshot.game.players.map(player => player.coins), [20, 11, 20]);
    assert.equal(snapshot.game.players[1].collection.length, 1);
    assert.equal(snapshot.game.history[1].unsold, true);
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
        await ok(owner, { type: 'assign', playerId: ids[i % 2], price: 1 });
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
    for (let i = 0; i < 8; i += 1) {
        await ok(anon.host, { type: 'assign', playerId: null });
        await ok(anon.host, { type: 'next' });
    }
    assert.deepEqual((await state(anon.host)).rewards, []);
});

test('la recompensa no se duplica aunque se repita el cierre', async () => {
    const setup = await setupRoom(2, 'dup');
    await ok(setup.host, { type: 'settings', settings: { auctions: 8 } });
    await ok(setup.host, { type: 'start' });
    for (let i = 0; i < 8; i += 1) await playAuction(setup);
    const room = roomOf(setup);
    // Forzar un segundo cierre de la misma partida.
    server.game._awardRewards(room);
    if (rewardsDbEnabled()) assert.equal(pointsFor(setup.roomId).length, 2);
});
