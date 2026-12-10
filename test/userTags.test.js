'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const UserTags = require('../lib/userTags');

function freshDb() {
    const db = new Database(':memory:');
    db.exec("CREATE TABLE mus_whitelist (username TEXT PRIMARY KEY); INSERT INTO mus_whitelist VALUES ('Vera'), ('pablo');");
    UserTags.ensureSchema(db);
    return db;
}

test('La migración da los tres sellos a la Whitelist una sola vez', () => {
    const db = freshDb();
    assert.equal(UserTags.migrateFromWhitelist(db), 6);
    assert.deepEqual(UserTags.tagsOf(db, 'vera'), ['fifero', 'musero', 'tierlistero']);

    // Quitar un sello no se deshace al volver a arrancar.
    UserTags.setTag(db, 'vera', 'musero', false);
    db.exec("INSERT INTO mus_whitelist VALUES ('nuevo')");
    assert.equal(UserTags.migrateFromWhitelist(db), 0);
    assert.deepEqual(UserTags.tagsOf(db, 'vera'), ['fifero', 'tierlistero']);
    assert.deepEqual(UserTags.tagsOf(db, 'nuevo'), [], 'entrar en la Whitelist después ya no da sellos');
});

test('Poner, quitar y validar sellos', () => {
    const db = freshDb();
    assert.equal(UserTags.setTag(db, ' Ana ', 'fifero', true, 'xarlie'), true);
    assert.equal(UserTags.hasTag(db, 'ana', 'fifero'), true);
    assert.equal(UserTags.setTag(db, 'ana', 'inventado', true), false);
    assert.equal(UserTags.setTag(db, 'ana', '__proto__', true), false);
    assert.deepEqual(UserTags.allTags(db), { ana: ['fifero'] });
    UserTags.removeAllTags(db, 'ANA');
    assert.deepEqual(UserTags.tagsOf(db, 'ana'), []);
    assert.deepEqual(UserTags.catalog().map(t => t.key), ['musero', 'fifero', 'tierlistero']);
});

test('El sello sale de la cuenta verificada y solo se envía a su socket', () => {
    const db = freshDb();
    UserTags.setTag(db, 'ana', 'musero', true);
    const sent = [];
    const socket = { data: { authenticatedUsername: 'ana' }, emit: (name, payload) => sent.push({ name, payload }) };
    assert.deepEqual(UserTags.syncSocketTags(db, socket), ['musero']);
    assert.deepEqual(sent, [{ name: 'tags:mine', payload: { tags: ['musero'] } }]);
    assert.equal(UserTags.socketHasTag(db, socket, 'musero'), true);

    // Copia en socket.data de otra cuenta, o sin sesión verificada: no cuenta.
    const forged = { data: { liveUsername: 'ana', tags: ['musero'], tagsUser: 'ana' } };
    assert.equal(UserTags.socketHasTag(db, forged, 'musero'), false);
    const stale = { data: { authenticatedUsername: 'pepe', tags: ['musero'], tagsUser: 'ana' } };
    assert.equal(UserTags.socketHasTag(db, stale, 'musero'), false);
});

test('Servidor: sellos solo para admin y nunca en la difusión pública', () => {
    const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(server, /socket\.on\('admin:setUserTag'[\s\S]{0,400}isSocketAdmin\(socket, AUTH_MANAGERS\)/);
    const ranks = server.slice(server.indexOf('function getPublicRanks'), server.indexOf('function getPublicRanks') + 1500);
    assert.doesNotMatch(ranks, /tags/i);
    assert.match(server, /UserTags\.removeAllTags\(db, target\)/);
    const avatar = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'avatar.js'), 'utf8');
    assert.doesNotMatch(avatar, /rankMarkHtml|ua-rank-mark/, 'sin símbolo de rango junto a los nombres');
});
