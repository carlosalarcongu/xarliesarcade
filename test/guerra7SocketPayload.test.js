'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    toSocketPayload
} = require('../lib/guerra7/socketPayload');

test('el transporte conserva los datos JSON normales', () => {
    const input = {
        battle: {
            status: 'ACTIVE',
            units: [{ id: 'u1', x: 2.5 }]
        },
        provinces: [{ id: 'p1', capital: true }]
    };

    assert.deepEqual(toSocketPayload(input), input);
});

test('el transporte elimina referencias circulares', () => {
    const input = {
        id: 'room-1',
        province: { id: 'p1' }
    };

    input.province.room = input;
    input.self = input;

    const output = toSocketPayload(input);

    assert.equal(output.id, 'room-1');
    assert.equal(output.province.id, 'p1');
    assert.equal(output.province.room, null);
    assert.equal(output.self, null);

    assert.doesNotThrow(() => JSON.stringify(output));
});

test('el transporte conserva referencias compartidas sin crear ciclos', () => {
    const shared = { id: 'shared', value: 10 };
    const input = { first: shared, second: shared };

    const output = toSocketPayload(input);

    assert.deepEqual(output.first, output.second);
    assert.notEqual(output.first, output.second);
});

test('el transporte limita la profundidad de objetos', () => {
    const input = {};
    let current = input;

    for (let i = 0; i < 60; i++) {
        current.child = {};
        current = current.child;
    }

    const output = toSocketPayload(input);
    current = output;

    for (let i = 0; i < 40; i++) {
        current = current.child;
    }

    assert.equal(current.child, null);
});

test('el transporte convierte fechas y números no finitos', () => {
    const output = toSocketPayload({
        date: new Date('2026-12-07T00:00:00Z'),
        invalid: Infinity
    });

    assert.equal(output.date, '2026-12-07T00:00:00.000Z');
    assert.equal(output.invalid, null);
});
