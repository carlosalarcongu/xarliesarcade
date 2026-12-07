'use strict';

const SETTING_KEY = 'battle_simulation_enabled';
const MODE_SETTING_KEY = 'game_mode';

const GUERRA7_GAME_MODES = Object.freeze([
    'simulation',
    'campaign'
]);

function normalizeGameMode(mode) {
    if (mode === 'encyclopedia') return 'simulation';
    return GUERRA7_GAME_MODES.includes(mode) ? mode : null;
}

function isValidGuerra7GameMode(mode) {
    return GUERRA7_GAME_MODES.includes(mode);
}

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

    const stored = db.prepare(`
        SELECT setting_value
        FROM guerra7_feature_settings
        WHERE setting_key = ?
    `).get(MODE_SETTING_KEY);

    const mode = normalizeGameMode(stored?.setting_value) || 'simulation';

    db.prepare(`
        INSERT INTO guerra7_feature_settings
            (setting_key, setting_value, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(setting_key) DO UPDATE SET
            setting_value = excluded.setting_value,
            updated_at = CURRENT_TIMESTAMP
    `).run(MODE_SETTING_KEY, mode);

    db.prepare(`
        INSERT INTO guerra7_feature_settings
            (setting_key, setting_value, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(setting_key) DO UPDATE SET
            setting_value = excluded.setting_value,
            updated_at = CURRENT_TIMESTAMP
    `).run(SETTING_KEY, mode === 'simulation' ? '1' : '0');
}

function getGuerra7GameMode(db) {
    const row = db.prepare(`
        SELECT setting_value
        FROM guerra7_feature_settings
        WHERE setting_key = ?
    `).get(MODE_SETTING_KEY);

    return normalizeGameMode(row?.setting_value) || 'simulation';
}

function setGuerra7GameMode(db, mode) {
    if (!isValidGuerra7GameMode(mode)) {
        throw new TypeError(
            'La modalidad debe ser simulation o campaign.'
        );
    }

    const save = db.transaction(() => {
        db.prepare(`
            INSERT INTO guerra7_feature_settings
                (setting_key, setting_value, updated_at)
            VALUES (?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(setting_key) DO UPDATE SET
                setting_value = excluded.setting_value,
                updated_at = CURRENT_TIMESTAMP
        `).run(MODE_SETTING_KEY, mode);

        db.prepare(`
            INSERT INTO guerra7_feature_settings
                (setting_key, setting_value, updated_at)
            VALUES (?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(setting_key) DO UPDATE SET
                setting_value = excluded.setting_value,
                updated_at = CURRENT_TIMESTAMP
        `).run(SETTING_KEY, mode === 'simulation' ? '1' : '0');
    });

    save();
    return getGuerra7GameMode(db);
}

function getGuerra7BattleSimulationEnabled(db) {
    return getGuerra7GameMode(db) === 'simulation';
}

function setGuerra7BattleSimulationEnabled(db, enabled) {
    if (typeof enabled !== 'boolean') {
        throw new TypeError('El estado de simulación debe ser booleano.');
    }

    setGuerra7GameMode(db, enabled ? 'simulation' : 'campaign');
    return getGuerra7BattleSimulationEnabled(db);
}

module.exports = {
    GUERRA7_GAME_MODES,
    isValidGuerra7GameMode,
    ensureGuerra7FeatureSettings,
    getGuerra7GameMode,
    setGuerra7GameMode,
    getGuerra7BattleSimulationEnabled,
    setGuerra7BattleSimulationEnabled
};
