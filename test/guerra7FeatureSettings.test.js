'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const {
    ensureGuerra7FeatureSettings,
    getGuerra7BattleSimulationEnabled,
    setGuerra7BattleSimulationEnabled
} = require('../lib/guerra7/featureSettings');

test('Guerra 7: la simulación comienza visible por defecto', t => {
    const db = new Database(':memory:');
    t.after(() => db.close());

    ensureGuerra7FeatureSettings(db);

    assert.equal(getGuerra7BattleSimulationEnabled(db), true);
});

test('Guerra 7: la visibilidad se guarda y sobrevive a una nueva inicialización', t => {
    const db = new Database(':memory:');
    t.after(() => db.close());

    ensureGuerra7FeatureSettings(db);

    assert.equal(setGuerra7BattleSimulationEnabled(db, false), false);
    assert.equal(getGuerra7BattleSimulationEnabled(db), false);

    ensureGuerra7FeatureSettings(db);
    assert.equal(getGuerra7BattleSimulationEnabled(db), false);

    assert.equal(setGuerra7BattleSimulationEnabled(db, true), true);
});

test('Guerra 7: no permite guardar estados no booleanos', t => {
    const db = new Database(':memory:');
    t.after(() => db.close());

    ensureGuerra7FeatureSettings(db);

    assert.throws(
        () => setGuerra7BattleSimulationEnabled(db, 'visible'),
        /booleano/
    );
});
