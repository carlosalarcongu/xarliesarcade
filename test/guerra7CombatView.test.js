'use strict';

// Fase 5 — Utilidades de presentación del combate (guerra7-combat-view.js).
// Tests de comportamiento: sustituyen comprobaciones por texto del cliente.

const test = require('node:test');
const assert = require('node:assert/strict');

const View = require('../public/js/guerra7-combat-view');
const { UNITS } = require('../lib/guerra7/combatConfig');

test('formatTime redondea hacia arriba y nunca es negativo', () => {
    assert.equal(View.formatTime(-5), '00:00');
    assert.equal(View.formatTime(1), '00:01');
    assert.equal(View.formatTime(60000), '01:00');
    assert.equal(View.formatTime(179999), '03:00');
});

test('el nombre de equipo evita los genéricos y se limita a 40 caracteres', () => {
    assert.equal(View.getTeamDisplayName({ name: 'Jugador' }, { name: 'Bosque' }, 'X'), 'Bosque');
    assert.equal(View.getTeamDisplayName({ displayName: 'Rival automático', name: 'Ana' }, null, 'X'), 'Ana');
    assert.equal(View.getTeamDisplayName({ playerName: '  Ana  ' }, null, 'X'), 'Ana');
    assert.equal(View.getTeamDisplayName({ username: 'x'.repeat(60) }, null, 'X').length, 40);
    assert.equal(View.getTeamDisplayName({}, null, 'Rival'), 'Rival');
});

test('la etiqueta territorial combina provincia y país', () => {
    assert.equal(View.getTeamTerritoryLabel({ territory: { provinceName: 'Rojal', country: { displayName: 'Redoria' } } }), 'Rojal, Redoria');
    assert.equal(View.getTeamTerritoryLabel({ province: { name: 'Solar' } }), 'Solar');
    assert.equal(View.getTeamTerritoryLabel({}), '');
});

test('getAbilityIds acepta listas, textos y objetos', () => {
    assert.deepEqual(View.getAbilityIds(['a', { id: 'b' }, null]), ['a', 'b']);
    assert.deepEqual(View.getAbilityIds('x'), ['x']);
    assert.deepEqual(View.getAbilityIds({ a: true, b: false }), ['a']);
    assert.deepEqual(View.getAbilityIds(null), []);
});

test('la geometría del campo cambia en pantallas estrechas', () => {
    assert.deepEqual(
        [View.getBattlefieldGeometry({ compact: true }).width, View.getBattlefieldGeometry().width],
        [1000, 1600]
    );
});

test('dos cuerpo a cuerpo en contacto no se superponen visualmente', () => {
    const unit = { id: 'a', x: 6, direction: 1, laneIndex: 1, teamId: 'A', targetId: 'b' };
    const snapshot = { units: [unit, { id: 'b', x: 6.3, laneIndex: 1, teamId: 'B' }] };

    assert.equal(
        View.getVisualUnitX(unit, snapshot, { definition: UNITS.warrior, fieldLengthM: 12 }),
        6.3 - 0.23
    );

    // Un arquero no se acerca; un objetivo lejano tampoco cambia la posición.
    assert.equal(View.getVisualUnitX(unit, snapshot, { definition: UNITS.archer }), 6);
    const far = { units: [unit, { id: 'b', x: 7.5, laneIndex: 1, teamId: 'B' }] };
    assert.equal(View.getVisualUnitX(unit, far, { definition: UNITS.warrior }), 6);
});
