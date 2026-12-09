'use strict';

// Amigos: peticiones, lista ordenada por puntos, +20 por amistad (una vez por
// pareja), aviso de «amigo conectado» y última sala. SQLite en memoria.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { createFriends, FRIENDSHIP_REWARD } = require('../lib/friends');
const { ensurePlayerPointsTable, awardPlayerPoints } = require('../lib/playerPoints');
const { ensureAccountPointsSchema } = require('../lib/accountPoints');

function fakeSocket(id, user) {
    const handlers = {};
    const emitted = [];
    return {
        id,
        data: user ? { authenticatedUsername: user } : {},
        emitted,
        on: (event, fn) => { handlers[event] = fn; },
        emit: (event, payload) => emitted.push({ event, payload }),
        call: (event, data) => new Promise(resolve => handlers[event](data, resolve))
    };
}

function setup() {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, account_id TEXT);
        INSERT INTO users VALUES ('ana', 'h', 'acc-ana'), ('bea', 'h', 'acc-bea'),
                                 ('carla', 'h', 'acc-carla'), ('dani', 'h', 'acc-dani');
    `);
    ensurePlayerPointsTable(db);
    ensureAccountPointsSchema(db);
    const sockets = new Map();
    const io = { sockets: { sockets }, emit: () => {} };
    const published = [];
    const center = {
        publishCurrent: (targets, n) => { published.push({ targets, n }); return n; },
        publishGeneral: (n) => { published.push({ n }); return n; }
    };
    let clock = Date.parse('2026-12-09T12:00:00Z');
    const friends = createFriends({ db, io, center, now: () => clock, roomLabel: g => g.toUpperCase() });
    const connect = (id, user) => {
        const s = fakeSocket(id, user);
        sockets.set(id, s);
        friends.attachSocket(s);
        return s;
    };
    const disconnect = (s) => { sockets.delete(s.id); friends.onDisconnect(s); };
    return { db, friends, connect, disconnect, published, advance: ms => { clock += ms; } };
}

const total = (db, accountId) =>
    db.prepare('SELECT COALESCE(SUM(points),0) AS t FROM player_points WHERE account_id = ?').get(accountId).t;

test('solicitud, aceptación y +20 para los dos una sola vez por pareja', async () => {
    const { db, connect } = setup();
    const ana = connect('s1', 'ana');
    const bea = connect('s2', 'bea');

    assert.equal((await ana.call('friends:request', { username: 'bea' })).status, 'outgoing');
    assert.equal((await bea.call('friends:status', { username: 'ana' })).status, 'incoming');
    assert.ok(bea.emitted.some(e => e.event === 'friends:changed'));

    const accepted = await bea.call('friends:respond', { username: 'ana', accept: true });
    assert.equal(accepted.status, 'friends');
    assert.equal(accepted.reward, FRIENDSHIP_REWARD);
    assert.equal(total(db, 'acc-ana'), 20);
    assert.equal(total(db, 'acc-bea'), 20);

    // Borrar y volver a añadir no vuelve a pagar.
    await ana.call('friends:remove', { username: 'bea' });
    assert.equal((await ana.call('friends:status', { username: 'bea' })).status, 'none');
    await ana.call('friends:request', { username: 'bea' });
    const again = await bea.call('friends:respond', { username: 'ana', accept: true });
    assert.equal(again.status, 'friends');
    assert.equal(again.reward, 0);
    assert.equal(total(db, 'acc-ana'), 20);
});

test('peticiones cruzadas se aceptan solas; rechazar no paga', async () => {
    const { db, connect } = setup();
    const ana = connect('s1', 'ana');
    const carla = connect('s2', 'carla');
    const dani = connect('s3', 'dani');

    await ana.call('friends:request', { username: 'carla' });
    const crossed = await carla.call('friends:request', { username: 'ana' });
    assert.equal(crossed.status, 'friends');
    assert.equal(total(db, 'acc-carla'), 20);

    await dani.call('friends:request', { username: 'ana' });
    const rejected = await ana.call('friends:respond', { username: 'dani', accept: false });
    assert.equal(rejected.status, 'none');
    assert.equal(total(db, 'acc-dani'), 0);
    assert.equal((await ana.call('friends:respond', { username: 'dani', accept: true })).success, false);
});

test('invitados no pueden usar los amigos y nadie se añade a sí mismo', async () => {
    const { connect } = setup();
    const guest = connect('s1', null);
    const res = await guest.call('friends:list', {});
    assert.equal(res.success, false);
    assert.equal(res.guest, true);

    const ana = connect('s2', 'ana');
    assert.equal((await ana.call('friends:request', { username: 'ana' })).success, false);
    assert.equal((await ana.call('friends:request', { username: 'nadie' })).success, false);
});

test('la lista va ordenada por puntos e incluye última sala y conexión', async () => {
    const { db, friends, connect, disconnect } = setup();
    const ana = connect('s1', 'ana');
    for (const name of ['bea', 'carla']) {
        await ana.call('friends:request', { username: name });
        await connect('t-' + name, name).call('friends:respond', { username: 'ana', accept: true });
    }
    awardPlayerPoints(db, { player: 'carla', accountId: 'acc-carla', points: 50, source: 'juego' });

    const carlaSocket = connect('s9', 'carla');
    friends.recordRoom(carlaSocket, 'wordle');
    disconnect(carlaSocket);

    const list = await ana.call('friends:list', {});
    assert.deepEqual(list.friends.map(f => f.name), ['carla', 'bea']);
    const carla = list.friends[0];
    assert.equal(carla.points, 70);
    assert.equal(carla.lastRoom, 'wordle');
    assert.equal(carla.lastRoomLabel, 'WORDLE');
    assert.ok(carla.lastSeenAt);
});

test('el buscador devuelve el estado de cada usuario y no se incluye a uno mismo', async () => {
    const { connect } = setup();
    const ana = connect('s1', 'ana');
    await ana.call('friends:request', { username: 'bea' });
    const res = await ana.call('friends:search', { query: 'a' });
    assert.deepEqual(res.results, []);
    const found = await ana.call('friends:search', { query: 'ea' });
    assert.deepEqual(found.results, [{ name: 'bea', status: 'outgoing' }]);
    const all = await ana.call('friends:search', { query: '%_' });
    assert.deepEqual(all.results, []);
});

test('avisa a los amigos conectados cuando alguien se conecta, sin repetirlo en 30 min', async () => {
    const { friends, connect, disconnect, published, advance } = setup();
    const ana = connect('s1', 'ana');
    await ana.call('friends:request', { username: 'bea' });
    const bea1 = connect('s2', 'bea');
    await bea1.call('friends:respond', { username: 'ana', accept: true });
    published.length = 0;

    const bea2 = connect('s3', 'bea');
    friends.onLogin(bea2); // bea ya tenía otra pestaña: no avisa
    assert.equal(published.length, 0);

    disconnect(bea2);
    disconnect(bea1);
    const bea3 = connect('s4', 'bea');
    friends.onLogin(bea3);
    assert.equal(published.length, 1);
    assert.equal(published[0].n.type, 'friend');
    assert.equal(published[0].n.summary, 'bea conectado');
    assert.deepEqual(published[0].targets, [ana]);

    disconnect(bea3);
    advance(10 * 60 * 1000);
    friends.onLogin(connect('s5', 'bea'));
    assert.equal(published.length, 1);
});

test('el cliente de amigos escapa los nombres y la vista está enlazada', () => {
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'friends.js'), 'utf8');
    assert.doesNotMatch(js, /innerHTML\s*=\s*`[^`]*\$\{(?!esc\()/);
    const scripts = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', 'scripts.ejs'), 'utf8');
    assert.match(scripts, /\/js\/friends\.js\?v=/);
});

test('la píldora del hub une Amigos y online bajo el título', () => {
    const hub = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', 'hub.ejs'), 'utf8');
    const h1 = hub.indexOf('<h1');
    const pill = hub.indexOf('id="hubPresencePill"');
    assert.ok(h1 > -1 && pill > h1, 'la píldora va después del título');
    const pillHtml = hub.slice(pill, hub.indexOf('id="hubAppVersion"'));
    assert.match(pillHtml, /id="btnHubFriends"/);
    assert.match(pillHtml, /id="hubOnlineBadge"/);
    assert.match(pillHtml, /id="hubOnlineCountText"/);
    // El listado de conectados sigue reservado a administradores.
    const main = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'main.js'), 'utf8');
    assert.match(main, /if \(!res \|\| !res\.success \|\| !app\.liveAdmin\.isAdmin\) return;/);
    const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'friends.js'), 'utf8');
    assert.match(js, /Solicitar amistad/);
    assert.match(js, /Ver todos mis amigos/);
});

test('solo se puede pedir amistad una vez a la misma cuenta', async () => {
    const { db, connect } = setup();
    const ana = connect('s1', 'ana');
    const bea = connect('s2', 'bea');

    assert.equal((await ana.call('friends:request', { username: 'bea' })).success, true);
    const again = await ana.call('friends:request', { username: 'bea' });
    assert.equal(again.success, false);
    assert.equal(again.status, 'outgoing');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM friend_requests').get().n, 1);

    // Tras un rechazo sigue contando como enviada y no se puede repetir.
    await bea.call('friends:respond', { username: 'ana', accept: false });
    assert.equal((await ana.call('friends:status', { username: 'bea' })).status, 'sent');
    const afterReject = await ana.call('friends:request', { username: 'bea' });
    assert.equal(afterReject.success, false);
    assert.equal(afterReject.status, 'sent');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM friend_requests').get().n, 0);

    // Cancelar tampoco permite volver a enviarla.
    await ana.call('friends:request', { username: 'carla' });
    await ana.call('friends:remove', { username: 'carla' });
    assert.equal((await ana.call('friends:request', { username: 'carla' })).success, false);

    // La otra cuenta sí puede pedirla, y se aceptan al momento.
    const back = await bea.call('friends:request', { username: 'ana' });
    assert.equal(back.status, 'outgoing');
    assert.equal((await ana.call('friends:respond', { username: 'bea', accept: true })).status, 'friends');

    // Si dejan de ser amigos, se puede volver a empezar.
    await ana.call('friends:remove', { username: 'bea' });
    assert.equal((await ana.call('friends:request', { username: 'bea' })).success, true);
});

test('ajuste «mostrar que estoy conectado»: oculto aparece desconectado y no avisa', async () => {
    const { friends, connect, published } = setup();
    const ana = connect('s1', 'ana');
    const bea = connect('s2', 'bea');
    await ana.call('friends:request', { username: 'bea' });
    await bea.call('friends:respond', { username: 'ana', accept: true });
    friends.recordRoom(bea, 'tabu');

    assert.equal((await bea.call('settings:presence', {})).showOnline, true);
    let listed = (await ana.call('friends:list', {})).friends.find(f => f.name === 'bea');
    assert.equal(listed.online, true);
    assert.equal(listed.lastRoom, 'tabu');

    const saved = await bea.call('settings:setPresence', { showOnline: false });
    assert.equal(saved.showOnline, false);
    assert.ok(ana.emitted.some(e => e.event === 'friends:changed'));
    listed = (await ana.call('friends:list', {})).friends.find(f => f.name === 'bea');
    assert.equal(listed.online, false);
    assert.equal(listed.lastSeenAt, null);
    assert.equal(listed.lastRoom, null);

    // Al volver a conectarse oculta no se avisa a sus amigos.
    const before = published.length;
    const bea2 = connect('s3', 'bea');
    friends.onLogin(bea2);
    assert.equal(published.length, before);

    await bea.call('settings:setPresence', { showOnline: true });
    listed = (await ana.call('friends:list', {})).friends.find(f => f.name === 'bea');
    assert.equal(listed.online, true);
});

test('ajustes de presencia: un invitado no puede cambiarlos', async () => {
    const { connect } = setup();
    const guest = connect('g1', null);
    const res = await guest.call('settings:setPresence', { showOnline: false });
    assert.equal(res.success, false);
});
