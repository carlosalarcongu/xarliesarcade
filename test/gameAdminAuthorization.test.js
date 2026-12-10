'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadGameIsolated = require('./helpers/loadGameIsolated');
const { markSocketAuthenticated } = require('../lib/socketAuthorization');

class FakeSocket {
    constructor() { this.data = {}; this.handlers = new Map(); this.sent = []; }
    on(name, handler) { this.handlers.set(name, handler); }
    emit(name, payload) { this.sent.push({ name, payload }); }
    trigger(name, payload) { this.handlers.get(name)?.(payload); }
    latest(name) { return this.sent.filter((event) => event.name === name).at(-1)?.payload; }
}

function attach(game) {
    const socket = new FakeSocket();
    const io = { emit() {} };
    if (typeof game === 'function') game(io, socket);
    else game.handleSocket(io, socket);
    return socket;
}

test('Beber ignores spoofed admin payloads and allows verified administrators', () => {
    const beber = loadGameIsolated('beber');
    const forged = attach(beber);
    forged.trigger('beber_addWhitelist', { admin: 'xarlie', name: 'forged-entry' });
    forged.trigger('beber_requestData');
    assert.deepEqual(forged.latest('beber_data').whitelist, []);

    const verified = attach(beber);
    markSocketAuthenticated(verified, 'xarlie', true);
    verified.trigger('beber_addWhitelist', { admin: 'someone-else', name: 'verified-entry' });
    verified.trigger('beber_requestData');
    assert.deepEqual(verified.latest('beber_data').whitelist, ['verified-entry']);
});

test('Feedback deletion ignores a client-supplied administrator identity', () => {
    const feedback = loadGameIsolated('feedback');
    const guest = attach(feedback);
    guest.trigger('sendFeedback', { author: 'guest', type: 'bug', content: { text: 'keep this' } });
    assert.doesNotThrow(() => guest.trigger('sendFeedback', null));
    guest.trigger('sendFeedback', { author: 'guest', type: 'invalid', content: { text: 'must not save' } });

    const verifiedAdmin = attach(feedback);
    markSocketAuthenticated(verifiedAdmin, 'xarlie', true);
    verifiedAdmin.trigger('getFeedback');
    const [record] = verifiedAdmin.latest('feedbackHistory');
    assert.ok(record);

    guest.trigger('deleteFeedback', { id: record.id, user: 'xarlie' });
    verifiedAdmin.trigger('getFeedback');
    assert.equal(verifiedAdmin.latest('feedbackHistory').length, 1);
});

test('Feedback admin renderer treats stored text as text, not executable HTML', () => {
    const source = fs.readFileSync(path.join(__dirname, '../public/js/feedback.js'), 'utf8');
    const start = source.indexOf('renderAdminList:');
    const end = source.indexOf('deleteEntry:', start);
    const renderer = source.slice(start, end);
    assert.match(renderer, /textContent\s*=/);
    assert.doesNotMatch(renderer, /innerHTML\s*=.*\$\{/s);
    assert.match(renderer, /addEventListener\('click'/);
});

test('FIFA match deletion requires a verified admin principal, not action.user', () => {
    const fifa = loadGameIsolated('fifa');
    const guest = attach(fifa);
    // Fifero verificado (puede consultar), pero no admin de FIFA.
    guest.data.authenticatedUsername = 'guest';
    guest.data.tags = ['fifero'];
    guest.data.tagsUser = 'guest';
    guest.trigger('fifa_action', { type: 'addMatch', value: {
        roomId: 'Amistosos', p1: 'Equipo A', p2: '-', p3: 'Equipo B', p4: '-',
        s1: 1, s2: 0, addedBy: 'guest'
    } });
    guest.trigger('fifa_action', { type: 'getData' });
    const [match] = guest.latest('fifa_data').matches;
    assert.ok(match);

    guest.trigger('fifa_action', { type: 'deleteMatch', id: match.id, user: 'xarlie' });
    guest.trigger('fifa_action', { type: 'getData' });
    assert.equal(guest.latest('fifa_data').matches.length, 1);

    const verifiedAdmin = attach(fifa);
    markSocketAuthenticated(verifiedAdmin, 'fifero', true);
    verifiedAdmin.trigger('fifa_action', { type: 'deleteMatch', id: match.id, user: 'guest' });
    verifiedAdmin.trigger('fifa_action', { type: 'getData' });
    assert.equal(verifiedAdmin.latest('fifa_data').matches.length, 0);
});

test('Analytics ignores malformed or oversized public tracking payloads', () => {
    const analytics = loadGameIsolated('analytics');
    const socket = attach(analytics);
    assert.doesNotThrow(() => socket.trigger('registerVisit', { name: 'spoofed' }));
    assert.doesNotThrow(() => socket.trigger('joinRoom', null));
    assert.doesNotThrow(() => socket.trigger('registerRoomVisit', { name: 'a'.repeat(101), room: 'room' }));
});

test('Analytics and Tierlist do not grant admin actions from payload usernames', () => {
    let broadcastCount = 0;
    const io = { emit() { broadcastCount++; } };
    const analytics = loadGameIsolated('analytics');
    const analyticsGuest = new FakeSocket();
    analytics.handleSocket(io, analyticsGuest);
    analyticsGuest.trigger('analytics_deleteRecord', { admin: 'xarlie', type: 'all', name: 'target' });
    assert.equal(analyticsGuest.sent.length, 0);

    const tierlist = loadGameIsolated('tierlist');
    const tierlistGuest = new FakeSocket();
    tierlist.handleSocket(io, tierlistGuest);
    tierlistGuest.trigger('tierlist_action', { type: 'deleteQuote', user: 'xarlie', quoteId: 1 });
    assert.equal(broadcastCount, 0);
});
