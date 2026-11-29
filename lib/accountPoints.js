'use strict';

function tableExists(db, table) {
    return Boolean(db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
    ).get(table));
}

function hasColumn(db, table, column) {
    return tableExists(db, table) &&
        db.pragma(`table_info("${table}")`).some(item => item.name === column);
}

function ensureAccountPointsSchema(db) {
    if (tableExists(db, 'player_points')) {
        if (!hasColumn(db, 'player_points', 'account_id')) {
            db.exec('ALTER TABLE player_points ADD COLUMN account_id TEXT');
        }

        db.exec(`
            CREATE INDEX IF NOT EXISTS idx_player_points_account
            ON player_points(account_id, createdAt)
            WHERE account_id IS NOT NULL;
        `);
    }

    if (tableExists(db, 'activity_point_rewards')) {
        if (!hasColumn(db, 'activity_point_rewards', 'account_id')) {
            db.exec('ALTER TABLE activity_point_rewards ADD COLUMN account_id TEXT');
        }

        db.exec(`
            CREATE INDEX IF NOT EXISTS idx_activity_rewards_account
            ON activity_point_rewards(account_id)
            WHERE account_id IS NOT NULL;

            CREATE UNIQUE INDEX IF NOT EXISTS idx_activity_rewards_account_event
            ON activity_point_rewards(event_key, account_id)
            WHERE account_id IS NOT NULL AND account_id <> '';
        `);
    }
}

function resolveAccountIdForGamePlayer(db, game, playerKey) {
    if (!tableExists(db, 'account_game_identities')) return null;

    const cleanGame = String(game || '').trim().toLowerCase();
    const cleanPlayer = String(playerKey || '').trim().toLowerCase();

    if (!cleanGame || !cleanPlayer) return null;

    const row = db.prepare(`
        SELECT account_id
        FROM account_game_identities
        WHERE LOWER(TRIM(game)) = ?
          AND LOWER(TRIM(player_key)) = ?
    `).get(cleanGame, cleanPlayer);

    return row?.account_id || null;
}

function getAccountPointsTotal(db, accountId) {
    if (!accountId || !tableExists(db, 'player_points')) return 0;

    ensureAccountPointsSchema(db);

    const row = db.prepare(`
        SELECT COALESCE(SUM(points), 0) AS total
        FROM player_points
        WHERE account_id = ?
    `).get(accountId);

    return Number(row?.total || 0);
}

function getLegacyPlayerPointsTotal(db, player) {
    if (!player || !tableExists(db, 'player_points')) return 0;

    ensureAccountPointsSchema(db);

    const row = db.prepare(`
        SELECT COALESCE(SUM(points), 0) AS total
        FROM player_points
        WHERE account_id IS NULL
          AND LOWER(TRIM(player)) = LOWER(TRIM(?))
    `).get(String(player));

    return Number(row?.total || 0);
}

module.exports = {
    ensureAccountPointsSchema,
    resolveAccountIdForGamePlayer,
    getAccountPointsTotal,
    getLegacyPlayerPointsTotal
};
