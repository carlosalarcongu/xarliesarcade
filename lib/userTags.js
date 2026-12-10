'use strict';

// Sellos privados de cada cuenta (musero, fifero, tierlistero…).
//
// No son rangos: los cuatro rangos (Registrado, Habitual, Whitelist, Admin)
// siguen igual. Un sello da acceso a una sección concreta y solo lo ven la
// propia cuenta y el administrador; nunca se difunde a los demás jugadores.
// Los pone y los quita el administrador desde su panel.
//
// Para añadir un sello nuevo basta con una entrada en TAGS.

const TAGS = Object.freeze({
    musero: Object.freeze({ label: 'Musero', emoji: '🃏', grants: 'mus', description: 'Estadísticas y salas de Mus' }),
    fifero: Object.freeze({ label: 'Fifero', emoji: '⚽', grants: 'fifa', description: 'Estadísticas de la Liga FIFA' }),
    tierlistero: Object.freeze({ label: 'Tierlistero', emoji: '📊', grants: 'tierlist', description: 'Tier List colaborativa' })
});

const TAG_KEYS = Object.freeze(Object.keys(TAGS));

// Al estrenar los sellos, quien tenía acceso por estar en la Whitelist lo
// conserva: recibe los tres sellos una sola vez. Después, quitar un sello
// no se deshace al reiniciar.
const MIGRATION_ID = 'user-tags-from-whitelist-2026-12';

function normalizeUsername(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isTag(tag) {
    return typeof tag === 'string' && Object.hasOwn(TAGS, tag);
}

function ensureSchema(db) {
    db.prepare(`
        CREATE TABLE IF NOT EXISTS user_tags (
            username TEXT NOT NULL,
            tag TEXT NOT NULL,
            granted_at TEXT,
            granted_by TEXT,
            PRIMARY KEY (username, tag)
        )
    `).run();
    db.prepare('CREATE TABLE IF NOT EXISTS app_migrations (id TEXT PRIMARY KEY, applied_at TEXT)').run();
}

function migrateFromWhitelist(db, now = new Date()) {
    if (db.prepare('SELECT 1 FROM app_migrations WHERE id = ?').get(MIGRATION_ID)) return 0;
    let granted = 0;
    const run = db.transaction(() => {
        let rows = [];
        try {
            rows = db.prepare('SELECT username FROM mus_whitelist').all();
        } catch (_) {
            rows = [];
        }
        const insert = db.prepare('INSERT OR IGNORE INTO user_tags (username, tag, granted_at, granted_by) VALUES (?, ?, ?, ?)');
        for (const row of rows) {
            const username = normalizeUsername(row.username);
            if (!username) continue;
            for (const tag of TAG_KEYS) granted += insert.run(username, tag, now.toISOString(), 'migración whitelist').changes;
        }
        db.prepare('INSERT INTO app_migrations (id, applied_at) VALUES (?, ?)').run(MIGRATION_ID, now.toISOString());
    });
    run();
    return granted;
}

function tagsOf(db, username) {
    const user = normalizeUsername(username);
    if (!user) return [];
    try {
        return db.prepare('SELECT tag FROM user_tags WHERE username = ? ORDER BY tag').all(user)
            .map(row => row.tag)
            .filter(isTag);
    } catch (_) {
        return [];
    }
}

function hasTag(db, username, tag) {
    const user = normalizeUsername(username);
    if (!user || !isTag(tag)) return false;
    try {
        return Boolean(db.prepare('SELECT 1 FROM user_tags WHERE username = ? AND tag = ?').get(user, tag));
    } catch (_) {
        return false;
    }
}

// Sello del socket: sale de la cuenta verificada (nunca del mensaje). Usa la
// copia en socket.data si el servidor la ha cargado y, si no, la BD.
function socketHasTag(db, socket, tag) {
    const user = normalizeUsername(socket?.data?.authenticatedUsername);
    if (!user || !isTag(tag)) return false;
    if (Array.isArray(socket.data.tags) && socket.data.tagsUser === user) return socket.data.tags.includes(tag);
    return hasTag(db, user, tag);
}

function setTag(db, username, tag, enabled, grantedBy = null, now = new Date()) {
    const user = normalizeUsername(username);
    if (!user || !isTag(tag)) return false;
    if (enabled) {
        db.prepare('INSERT OR IGNORE INTO user_tags (username, tag, granted_at, granted_by) VALUES (?, ?, ?, ?)')
            .run(user, tag, now.toISOString(), grantedBy ? String(grantedBy).slice(0, 64) : null);
    } else {
        db.prepare('DELETE FROM user_tags WHERE username = ? AND tag = ?').run(user, tag);
    }
    return true;
}

function removeAllTags(db, username) {
    const user = normalizeUsername(username);
    if (user) db.prepare('DELETE FROM user_tags WHERE username = ?').run(user);
}

// Solo para el panel de admin: { usuario: [sellos] }.
function allTags(db) {
    const map = {};
    for (const row of db.prepare('SELECT username, tag FROM user_tags ORDER BY username, tag').all()) {
        if (!isTag(row.tag)) continue;
        (map[row.username] ||= []).push(row.tag);
    }
    return map;
}

function catalog() {
    return TAG_KEYS.map(key => ({ key, label: TAGS[key].label, emoji: TAGS[key].emoji, description: TAGS[key].description }));
}

// Carga los sellos de la cuenta en el socket y se los envía solo a él.
function syncSocketTags(db, socket) {
    if (!socket?.data) return [];
    const user = normalizeUsername(socket.data.authenticatedUsername);
    const tags = user ? tagsOf(db, user) : [];
    socket.data.tags = tags;
    socket.data.tagsUser = user;
    try {
        socket.emit('tags:mine', { tags });
    } catch (_) {}
    return tags;
}

module.exports = {
    TAGS,
    TAG_KEYS,
    MIGRATION_ID,
    isTag,
    ensureSchema,
    migrateFromWhitelist,
    tagsOf,
    hasTag,
    socketHasTag,
    setTag,
    removeAllTags,
    allTags,
    catalog,
    syncSocketTags
};
