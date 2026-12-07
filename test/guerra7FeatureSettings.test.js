'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const {
    ensureGuerra7FeatureSettings,
    getGuerra7GameMode,
    setGuerra7GameMode,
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


test('Guerra 7: la modalidad campaña se guarda de forma persistente', t => {
    const db = new Database(':memory:');
    t.after(() => db.close());

    ensureGuerra7FeatureSettings(db);

    assert.equal(getGuerra7GameMode(db), 'simulation');

    assert.equal(
        setGuerra7GameMode(db, 'campaign'),
        'campaign'
    );

    assert.equal(getGuerra7GameMode(db), 'campaign');
    assert.equal(getGuerra7BattleSimulationEnabled(db), false);

    ensureGuerra7FeatureSettings(db);

    assert.equal(getGuerra7GameMode(db), 'campaign');
});

test('Guerra 7: las dos modalidades son seleccionables', t => {
    const db = new Database(':memory:');
    t.after(() => db.close());

    ensureGuerra7FeatureSettings(db);

    for (const mode of ['simulation', 'campaign']) {
        assert.equal(setGuerra7GameMode(db, mode), mode);
        assert.equal(getGuerra7GameMode(db), mode);
    }
});

test('Guerra 7: la migración respeta la configuración booleana anterior', t => {
    const db = new Database(':memory:');
    t.after(() => db.close());

    db.exec(`
        CREATE TABLE guerra7_feature_settings (
            setting_key TEXT PRIMARY KEY,
            setting_value TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        INSERT INTO guerra7_feature_settings
            (setting_key, setting_value)
        VALUES ('battle_simulation_enabled', '0');
    `);

    ensureGuerra7FeatureSettings(db);

    assert.equal(getGuerra7GameMode(db), 'simulation');

    assert.equal(
        setGuerra7GameMode(db, 'campaign'),
        'campaign'
    );

    assert.equal(getGuerra7GameMode(db), 'campaign');
});

test('Guerra 7: rechaza modalidades desconocidas', t => {
    const db = new Database(':memory:');
    t.after(() => db.close());

    ensureGuerra7FeatureSettings(db);

    assert.throws(
        () => setGuerra7GameMode(db, 'territorial'),
        /modalidad/
    );
});
