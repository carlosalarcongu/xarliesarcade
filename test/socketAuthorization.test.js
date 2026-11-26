'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { markSocketAuthenticated, isSocketAdmin } = require('../lib/socketAuthorization');

test('client supplied usernames do not grant administrative access', () => {
    const socket = { data: { user: 'musero', admin: 'musero' } };
    assert.equal(isSocketAdmin(socket), false);
});

test('only a verified socket principal in the allowlist is administrative', () => {
    const socket = { data: {} };
    assert.equal(markSocketAuthenticated(socket, '  MUSERO ', true), true);
    assert.equal(socket.data.authenticatedUsername, 'musero');
    assert.equal(isSocketAdmin(socket), true);
    assert.equal(isSocketAdmin({ data: { authenticatedUsername: 'ordinary-user' } }), false);
});

test('failed verification clears any previous principal', () => {
    const socket = { data: { authenticatedUsername: 'xarlie' } };
    assert.equal(markSocketAuthenticated(socket, 'xarlie', false), false);
    assert.equal(isSocketAdmin(socket), false);
});

test('server derives administrative authorization from password verification and not action payload names', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(source, /socket\.on\('verifyPassword'[\s\S]*?markSocketAuthenticated\(socket, lowerName, isValid\)/);
    assert.match(source, /socket\.on\('db_admin_action',[\s\S]*?isSocketAdmin\(socket\)/);
    assert.match(source, /socket\.on\('adminManageAnnouncements',[\s\S]*?isSocketAdmin\(socket\)/);
});
