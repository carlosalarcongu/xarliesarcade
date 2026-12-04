'use strict';

const SETTING_KEY = 'battle_simulation_enabled';

function ensureGuerra7FeatureSettings(db) {
    if (!db || typeof db.exec !== 'function') {
        throw new TypeError('Se necesita una conexión SQLite válida.');
    }

    db.exec(`
        CREATE TABLE IF NOT EXISTS guerra7_feature_settings (
            setting_key TEXT PRIMARY KEY,
            setting_value TEXT NOT NULL,
            updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);

    db.prepare(`
        INSERT OR IGNORE INTO guerra7_feature_settings
            (setting_key, setting_value)
        VALUES (?, '1')
    `).run(SETTING_KEY);
}

function getGuerra7BattleSimulationEnabled(db) {
    const row = db.prepare(`
        SELECT setting_value
        FROM guerra7_feature_settings
        WHERE setting_key = ?
    `).get(SETTING_KEY);

    return row ? row.setting_value === '1' : true;
}

function setGuerra7BattleSimulationEnabled(db, enabled) {
    if (typeof enabled !== 'boolean') {
        throw new TypeError('El estado de simulación debe ser booleano.');
    }

    db.prepare(`
        INSERT INTO guerra7_feature_settings
            (setting_key, setting_value, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(setting_key) DO UPDATE SET
            setting_value = excluded.setting_value,
            updated_at = CURRENT_TIMESTAMP
    `).run(SETTING_KEY, enabled ? '1' : '0');

    return getGuerra7BattleSimulationEnabled(db);
}

module.exports = {
    ensureGuerra7FeatureSettings,
    getGuerra7BattleSimulationEnabled,
    setGuerra7BattleSimulationEnabled
};
