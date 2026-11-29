'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createIncomingEventGuard } = require('../lib/socketEventGuard');

function callGuard(guard, packet) {
    let error;
    guard(packet, (nextError) => { error = nextError; });
    return error;
}

test('Socket.IO guard rejects oversized serialized event packets before dispatch', () => {
    const guard = createIncomingEventGuard({ maxPayloadBytes: 32 });

    assert.equal(callGuard(guard, ['chat', 'hello']), undefined);
    assert.equal(callGuard(guard, ['chat', 'x'.repeat(40)]).message, 'payload_too_large');
});

test('Socket.IO guard enforces a burst limit and refills at the configured rate', () => {
    let time = 1000;
    const guard = createIncomingEventGuard({
        burstCapacity: 2,
        eventsPerSecond: 2,
        now: () => time
    });

    assert.equal(callGuard(guard, ['action', {}]), undefined);
    assert.equal(callGuard(guard, ['action', {}]), undefined);
    assert.equal(callGuard(guard, ['action', {}]).message, 'event_rate_limited');

    time += 500;
    assert.equal(callGuard(guard, ['action', {}]), undefined);
});

test('Socket.IO guard state is isolated per connection', () => {
    const createGuard = () => createIncomingEventGuard({ burstCapacity: 1, eventsPerSecond: 0 });
    const firstConnection = createGuard();
    const secondConnection = createGuard();

    assert.equal(callGuard(firstConnection, ['event']), undefined);
    assert.equal(callGuard(firstConnection, ['event']).message, 'event_rate_limited');
    assert.equal(callGuard(secondConnection, ['event']), undefined);
});

test('Socket.IO guard rejects packets it cannot safely serialize', () => {
    const guard = createIncomingEventGuard();
    const cyclic = ['event'];
    cyclic.push(cyclic);

    assert.equal(callGuard(guard, cyclic).message, 'invalid_payload');
});
