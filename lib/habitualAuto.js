'use strict';

// Rango Habitual automático.
//
// Una cuenta registrada lo recibe sola al cumplir HABITUAL_GOAL
// (lib/rankPerks.js). El administrador puede darlo o quitarlo a mano en
// cualquier momento: si lo quita, se apunta en habitual_overrides y el
// sistema ya no lo vuelve a dar solo (hasta que el admin lo dé de nuevo).

const { habitualProgress } = require('./rankPerks');

function normalize(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function ensureSchema(db) {
    db.prepare('CREATE TABLE IF NOT EXISTS habitual_users (username TEXT PRIMARY KEY, granted_at TEXT)').run();
    db.prepare('CREATE TABLE IF NOT EXISTS habitual_overrides (username TEXT PRIMARY KEY, state TEXT NOT NULL, set_at TEXT, set_by TEXT)').run();
}

function isRevokedManually(db, username) {
    const user = normalize(username);
    return Boolean(user && db.prepare("SELECT 1 FROM habitual_overrides WHERE username = ? AND state = 'revoked'").get(user));
}

// Lo que hace el admin desde su panel. Devuelve false si la cuenta no existe.
function setManual(db, username, habitual, setBy = null, now = new Date()) {
    const user = normalize(username);
    if (!user) return false;
    const stamp = now.toISOString();
    const by = setBy ? String(setBy).slice(0, 64) : null;
    if (habitual) {
        if (!db.prepare('SELECT 1 FROM users WHERE LOWER(username) = ?').get(user)) return false;
        db.prepare('INSERT OR IGNORE INTO habitual_users (username, granted_at) VALUES (?, ?)').run(user, stamp);
        db.prepare('DELETE FROM habitual_overrides WHERE username = ?').run(user);
    } else {
        db.prepare('DELETE FROM habitual_users WHERE username = ?').run(user);
        db.prepare("INSERT INTO habitual_overrides (username, state, set_at, set_by) VALUES (?, 'revoked', ?, ?) ON CONFLICT(username) DO UPDATE SET state = 'revoked', set_at = excluded.set_at, set_by = excluded.set_by")
            .run(user, stamp, by);
    }
    return true;
}

// Da el rango si toca. skip(username) permite excluir a quien ya tiene un
// rango superior (Whitelist, Admin). Devuelve true si lo acaba de dar.
function maybeGrant(db, username, { skip = null, now = new Date() } = {}) {
    const user = normalize(username);
    if (!user) return false;
    try {
        if (typeof skip === 'function' && skip(user)) return false;
        if (db.prepare('SELECT 1 FROM habitual_users WHERE username = ?').get(user)) return false;
        if (isRevokedManually(db, user)) return false;
        const account = db.prepare('SELECT account_id FROM users WHERE LOWER(TRIM(username)) = ?').get(user);
        if (!account?.account_id) return false;
        if (!habitualProgress(db, account.account_id, now).ready) return false;
        db.prepare('INSERT OR IGNORE INTO habitual_users (username, granted_at) VALUES (?, ?)').run(user, now.toISOString());
        return true;
    } catch (_) {
        return false;
    }
}

function forget(db, username) {
    const user = normalize(username);
    if (user) db.prepare('DELETE FROM habitual_overrides WHERE username = ?').run(user);
}

function revokedList(db) {
    return db.prepare("SELECT username FROM habitual_overrides WHERE state = 'revoked' ORDER BY username").all().map(r => r.username);
}

module.exports = { ensureSchema, isRevokedManually, setManual, maybeGrant, forget, revokedList };
