'use strict';

// Xarlie's Arcade · amigos.
//
// - Solo cuentas verificadas. Todo se guarda por account_id (sobrevive a los
//   cambios de nombre); los nombres se leen de users en cada consulta.
// - Peticiones: friend_requests (de → para). Si las dos cuentas se piden
//   amistad, se acepta sola. Cada cuenta puede pedírsela a otra una sola vez
//   (friend_request_log): ni repetir, ni volver a pedir tras un rechazo o tras
//   cancelar. Solo se olvida si llegan a ser amigos y luego se quitan.
// - Amistades: friendships con account_a < account_b (una fila por pareja).
// - Presencia: user_presence guarda la última conexión y la última sala.
// - Único aviso de amigos: «amigo conectado», en directo (no se guarda para
//   reenvío) y como mucho una vez cada ONLINE_NOTIFY_COOLDOWN_MS por cuenta.
// - Al aceptarse una amistad, las dos cuentas reciben FRIENDSHIP_REWARD (20)
//   puntos, una sola vez por pareja (friend_rewards): borrar y volver a añadir
//   no vuelve a pagar.

const { getAccountPointsTotal } = require('./accountPoints');
const { awardPlayerPoints } = require('./playerPoints');
const { notifyPointsAwarded } = require('./arcadeNotifications');
const { perksFor, rankForAccount } = require('./rankPerks');

const ONLINE_NOTIFY_COOLDOWN_MS = 30 * 60 * 1000;
const FRIENDSHIP_REWARD = 20;
const SEARCH_LIMIT = 10;
const MAX_FRIENDS = 200;

function ensureFriendsSchema(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS friend_requests (
            from_account TEXT NOT NULL,
            to_account TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (from_account, to_account)
        );
        CREATE INDEX IF NOT EXISTS idx_friend_requests_to ON friend_requests(to_account);

        CREATE TABLE IF NOT EXISTS friend_request_log (
            from_account TEXT NOT NULL,
            to_account TEXT NOT NULL,
            sent_at TEXT NOT NULL,
            PRIMARY KEY (from_account, to_account)
        );

        CREATE TABLE IF NOT EXISTS friendships (
            account_a TEXT NOT NULL,
            account_b TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (account_a, account_b)
        );
        CREATE INDEX IF NOT EXISTS idx_friendships_b ON friendships(account_b);

        CREATE TABLE IF NOT EXISTS friend_rewards (
            account_a TEXT NOT NULL,
            account_b TEXT NOT NULL,
            points INTEGER NOT NULL,
            rewarded_at TEXT NOT NULL,
            PRIMARY KEY (account_a, account_b)
        );

        CREATE TABLE IF NOT EXISTS user_presence (
            account_id TEXT PRIMARY KEY,
            last_seen_at TEXT,
            last_room TEXT,
            last_room_at TEXT
        );
    `);
    // Ajuste «Mostrar que estoy conectado» (perfil → Ajustes).
    const presenceColumns = db.prepare('PRAGMA table_info(user_presence)').all().map(c => c.name);
    if (!presenceColumns.includes('hide_online')) {
        db.exec('ALTER TABLE user_presence ADD COLUMN hide_online INTEGER NOT NULL DEFAULT 0');
    }
}

function pair(a, b) {
    return a < b ? [a, b] : [b, a];
}

function cleanName(value) {
    return typeof value === 'string' ? value.trim().toLowerCase().slice(0, 80) : '';
}

function createFriends({ db, io, center = null, now = () => Date.now(), roomLabel = g => g } = {}) {
    if (!db) throw new Error('Los amigos necesitan una base de datos.');
    ensureFriendsSchema(db);

    const lastOnlineNotify = new Map();

    function sockets() {
        const list = io?.sockets?.sockets;
        if (!list) return [];
        return typeof list.values === 'function' ? [...list.values()] : Object.values(list);
    }

    function socketUser(socket) {
        return cleanName(socket?.data?.authenticatedUsername);
    }

    function accountOf(username) {
        if (!username) return null;
        const row = db.prepare('SELECT account_id FROM users WHERE LOWER(TRIM(username)) = ?').get(username);
        return row?.account_id ? String(row.account_id) : null;
    }

    function nameOf(accountId) {
        const row = db.prepare('SELECT username FROM users WHERE account_id = ?').get(accountId);
        return row ? cleanName(row.username) : '';
    }

    function onlineNames() {
        const names = new Set();
        for (const s of sockets()) {
            const name = socketUser(s);
            if (name) names.add(name);
        }
        return names;
    }

    function socketsOfAccount(accountId) {
        const name = nameOf(accountId);
        if (!name) return [];
        return sockets().filter(s => socketUser(s) === name);
    }

    function friendIds(accountId) {
        return db.prepare(`
            SELECT account_b AS id FROM friendships WHERE account_a = ?
            UNION
            SELECT account_a AS id FROM friendships WHERE account_b = ?
        `).all(accountId, accountId).map(r => r.id);
    }

    function areFriends(a, b) {
        const [x, y] = pair(a, b);
        return Boolean(db.prepare('SELECT 1 FROM friendships WHERE account_a = ? AND account_b = ?').get(x, y));
    }

    // Límite de amigos por rango: Registrado 50, Habitual 100, Whitelist 200.
    function friendLimitOf(accountId) {
        const limit = perksFor(rankForAccount(db, accountId)).maxFriends;
        return limit > 0 ? Math.min(limit, MAX_FRIENDS) : 50;
    }

    function limitError(accountId, own) {
        if (friendIds(accountId).length < friendLimitOf(accountId)) return null;
        return own
            ? `Has llegado a tu límite de ${friendLimitOf(accountId)} amigos. Sube de rango para tener más.`
            : 'Esa persona ya ha llegado a su límite de amigos.';
    }

    function hasRequest(from, to) {
        return Boolean(db.prepare('SELECT 1 FROM friend_requests WHERE from_account = ? AND to_account = ?').get(from, to));
    }

    function alreadySent(from, to) {
        return Boolean(db.prepare('SELECT 1 FROM friend_request_log WHERE from_account = ? AND to_account = ?').get(from, to));
    }

    function statusBetween(me, other) {
        if (!me) return 'guest';
        if (!other) return 'unknown';
        if (me === other) return 'self';
        if (areFriends(me, other)) return 'friends';
        if (hasRequest(me, other)) return 'outgoing';
        if (hasRequest(other, me)) return 'incoming';
        if (alreadySent(me, other)) return 'sent';
        return 'none';
    }

    // Avisa a las dos cuentas para que refresquen su lista.
    function notifyChanged(...accountIds) {
        for (const id of accountIds) {
            for (const s of socketsOfAccount(id)) {
                try { s.emit('friends:changed'); } catch (_) {}
            }
        }
    }

    // Crea la amistad (dentro de una transacción) y, si la pareja nunca
    // había cobrado, apunta los 20 puntos de cada uno. Devuelve los apuntes.
    function befriend(me, other, createdAt) {
        const [a, b] = pair(me, other);
        const inserted = db.prepare('INSERT OR IGNORE INTO friendships (account_a, account_b, created_at) VALUES (?, ?, ?)')
            .run(a, b, createdAt).changes > 0;
        if (!inserted) return [];
        const firstTime = db.prepare(`
            INSERT OR IGNORE INTO friend_rewards (account_a, account_b, points, rewarded_at) VALUES (?, ?, ?, ?)
        `).run(a, b, FRIENDSHIP_REWARD, createdAt).changes > 0;
        if (!firstTime) return [];
        return [[me, other], [other, me]].map(([accountId, friendId]) => {
            const player = nameOf(accountId);
            const friendName = nameOf(friendId);
            const res = awardPlayerPoints(db, {
                player,
                accountId,
                points: FRIENDSHIP_REWARD,
                source: 'bonus',
                room: 'amigos',
                reason: `Nuevo amigo: ${friendName}`
            });
            return { accountId, friendName, ...res };
        });
    }

    function payOut(awards) {
        for (const award of awards) {
            try {
                io?.emit?.('points:updated', { player: award.entry.player, totalPoints: award.totalPoints, entry: award.entry });
            } catch (_) {}
            try {
                notifyPointsAwarded(center, {
                    entry: award.entry,
                    accountId: award.accountId,
                    game: 'amigos',
                    type: 'bonus',
                    description: `Ahora eres amigo de ${award.friendName}: +${FRIENDSHIP_REWARD} xarcoins para cada uno.`
                });
            } catch (_) {}
        }
    }

    // --- Operaciones -------------------------------------------------------

    function listFor(accountId) {
        const online = onlineNames();
        const friends = friendIds(accountId).map(id => {
            const name = nameOf(id);
            if (!name) return null;
            const presence = db.prepare('SELECT last_seen_at, last_room, hide_online FROM user_presence WHERE account_id = ?').get(id) || {};
            // Quien oculta su conexión aparece desconectado y sin última sala.
            const hidden = presence.hide_online === 1;
            return {
                name,
                points: getAccountPointsTotal(db, id),
                online: !hidden && online.has(name),
                lastSeenAt: hidden ? null : (presence.last_seen_at || null),
                lastRoom: hidden ? null : (presence.last_room || null),
                lastRoomLabel: !hidden && presence.last_room ? roomLabel(presence.last_room) : null
            };
        }).filter(Boolean);
        friends.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name, 'es'));

        const requestRows = (sql) => db.prepare(sql).all(accountId)
            .map(r => ({ name: nameOf(r.id), createdAt: r.created_at }))
            .filter(r => r.name);
        return {
            friends,
            incoming: requestRows('SELECT from_account AS id, created_at FROM friend_requests WHERE to_account = ? ORDER BY created_at DESC'),
            outgoing: requestRows('SELECT to_account AS id, created_at FROM friend_requests WHERE from_account = ? ORDER BY created_at DESC')
        };
    }

    function search(accountId, query) {
        const q = cleanName(query).slice(0, 32);
        if (q.length < 2) return [];
        const escaped = q.replace(/[\\%_]/g, m => '\\' + m);
        const rows = db.prepare(`
            SELECT username, account_id FROM users
            WHERE account_id IS NOT NULL AND account_id != ?
              AND LOWER(TRIM(username)) LIKE ? ESCAPE '\\'
            ORDER BY (LOWER(TRIM(username)) LIKE ? ESCAPE '\\') DESC, LOWER(TRIM(username)) ASC
            LIMIT ?
        `).all(accountId, `%${escaped}%`, `${escaped}%`, SEARCH_LIMIT);
        return rows.map(r => ({ name: cleanName(r.username), status: statusBetween(accountId, r.account_id) }));
    }

    function request(me, targetName) {
        const other = accountOf(cleanName(targetName));
        if (!other) return { success: false, error: 'Ese usuario no existe.' };
        if (other === me) return { success: false, error: 'No puedes añadirte a ti mismo.' };
        if (areFriends(me, other)) return { success: true, status: 'friends' };
        const ownLimit = limitError(me, true);
        if (ownLimit) return { success: false, error: ownLimit };
        if (hasRequest(other, me)) {
            const otherLimit = limitError(other, false);
            if (otherLimit) return { success: false, error: otherLimit };
        }

        const createdAt = new Date(now()).toISOString();
        const { status, awards, duplicate } = db.transaction(() => {
            // Si el otro ya me lo había pedido, se acepta directamente.
            if (hasRequest(other, me)) {
                db.prepare('DELETE FROM friend_requests WHERE from_account = ? AND to_account = ?').run(other, me);
                return { status: 'friends', awards: befriend(me, other, createdAt) };
            }
            if (hasRequest(me, other)) return { status: 'outgoing', awards: [], duplicate: true };
            if (alreadySent(me, other)) return { status: 'sent', awards: [], duplicate: true };
            db.prepare('INSERT INTO friend_requests (from_account, to_account, created_at) VALUES (?, ?, ?)').run(me, other, createdAt);
            db.prepare('INSERT OR IGNORE INTO friend_request_log (from_account, to_account, sent_at) VALUES (?, ?, ?)').run(me, other, createdAt);
            return { status: 'outgoing', awards: [] };
        }).immediate();
        if (duplicate) return { success: false, status, error: 'Ya le enviaste una solicitud de amistad.' };
        payOut(awards);
        notifyChanged(me, other);
        return { success: true, status, reward: awards.length ? FRIENDSHIP_REWARD : 0 };
    }

    function respond(me, fromName, accept) {
        const other = accountOf(cleanName(fromName));
        if (!other || !hasRequest(other, me)) return { success: false, error: 'Esa solicitud ya no existe.' };
        if (accept) {
            const full = limitError(me, true) || limitError(other, false);
            if (full) return { success: false, error: full };
        }
        const awards = db.transaction(() => {
            db.prepare('DELETE FROM friend_requests WHERE from_account = ? AND to_account = ?').run(other, me);
            return accept ? befriend(me, other, new Date(now()).toISOString()) : [];
        }).immediate();
        payOut(awards);
        notifyChanged(me, other);
        return { success: true, status: accept ? 'friends' : 'none', reward: awards.length ? FRIENDSHIP_REWARD : 0 };
    }

    // Cancela mi solicitud o borra la amistad.
    function remove(me, targetName) {
        const other = accountOf(cleanName(targetName));
        if (!other) return { success: false, error: 'Ese usuario no existe.' };
        const [a, b] = pair(me, other);
        const status = db.transaction(() => {
            db.prepare('DELETE FROM friend_requests WHERE from_account = ? AND to_account = ?').run(me, other);
            const unfriended = db.prepare('DELETE FROM friendships WHERE account_a = ? AND account_b = ?').run(a, b).changes > 0;
            // Al romper una amistad, los dos pueden volver a pedírsela.
            if (unfriended) {
                db.prepare('DELETE FROM friend_request_log WHERE (from_account = ? AND to_account = ?) OR (from_account = ? AND to_account = ?)').run(me, other, other, me);
            }
            return unfriended || !alreadySent(me, other) ? 'none' : 'sent';
        })();
        notifyChanged(me, other);
        return { success: true, status };
    }

    // --- Presencia ----------------------------------------------------------

    function touchSeen(accountId) {
        db.prepare(`
            INSERT INTO user_presence (account_id, last_seen_at) VALUES (?, ?)
            ON CONFLICT(account_id) DO UPDATE SET last_seen_at = excluded.last_seen_at
        `).run(accountId, new Date(now()).toISOString());
    }

    function recordRoom(socket, game) {
        const name = socketUser(socket);
        const key = typeof game === 'string' ? game.trim().slice(0, 40) : '';
        if (!name || !key) return;
        try {
            const accountId = accountOf(name);
            if (!accountId) return;
            const at = new Date(now()).toISOString();
            db.prepare(`
                INSERT INTO user_presence (account_id, last_seen_at, last_room, last_room_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(account_id) DO UPDATE SET
                    last_seen_at = excluded.last_seen_at,
                    last_room = excluded.last_room,
                    last_room_at = excluded.last_room_at
            `).run(accountId, at, key, at);
        } catch (err) {
            console.error('[Amigos] Error guardando la última sala:', err.message);
        }
    }

    function summaryFor(name) {
        const candidate = `${name} conectado`;
        const words = candidate.split(/\s+/).filter(Boolean).length;
        return candidate.length <= 32 && words <= 3 ? candidate : 'Amigo conectado';
    }

    function isHidden(accountId) {
        const row = db.prepare('SELECT hide_online FROM user_presence WHERE account_id = ?').get(accountId);
        return row?.hide_online === 1;
    }

    function getPresenceSettings(accountId) {
        return { showOnline: !isHidden(accountId) };
    }

    function notifyFriendsChanged(accountId) {
        for (const friendId of friendIds(accountId)) {
            for (const s of socketsOfAccount(friendId)) {
                try { s.emit('friends:changed'); } catch (_) {}
            }
        }
    }

    function setShowOnline(accountId, showOnline) {
        db.prepare(`
            INSERT INTO user_presence (account_id, hide_online) VALUES (?, ?)
            ON CONFLICT(account_id) DO UPDATE SET hide_online = excluded.hide_online
        `).run(accountId, showOnline ? 0 : 1);
        notifyFriendsChanged(accountId);
        return { success: true, ...getPresenceSettings(accountId) };
    }

    // Tras verificar la sesión: guarda la conexión y avisa a los amigos
    // conectados si es la primera pestaña de la cuenta.
    function onLogin(socket) {
        const name = socketUser(socket);
        if (!name) return;
        try {
            const accountId = accountOf(name);
            if (!accountId) return;
            const alreadyOnline = sockets().some(s => s !== socket && socketUser(s) === name);
            touchSeen(accountId);
            if (alreadyOnline || isHidden(accountId)) return;

            const last = lastOnlineNotify.get(accountId) || 0;
            if (now() - last < ONLINE_NOTIFY_COOLDOWN_MS) return;
            lastOnlineNotify.set(accountId, now());

            const stamp = now();
            for (const friendId of friendIds(accountId)) {
                const targets = socketsOfAccount(friendId);
                if (!targets.length) continue;
                for (const s of targets) {
                    try { s.emit('friends:changed'); } catch (_) {}
                }
                center?.publishCurrent?.(targets, {
                    id: `friend:online:${accountId}:${stamp}`,
                    type: 'friend',
                    summary: summaryFor(name),
                    description: `Tu amigo ${name} se acaba de conectar al Arcade.`
                });
            }
        } catch (err) {
            console.error('[Amigos] Error al conectar:', err.message);
        }
    }

    function onDisconnect(socket) {
        const name = socketUser(socket);
        if (!name) return;
        try {
            const accountId = accountOf(name);
            if (!accountId) return;
            touchSeen(accountId);
            const stillOnline = sockets().some(s => s !== socket && socketUser(s) === name);
            if (!stillOnline && !isHidden(accountId)) notifyFriendsChanged(accountId);
        } catch (err) {
            console.error('[Amigos] Error al desconectar:', err.message);
        }
    }

    // --- Socket -------------------------------------------------------------

    function attachSocket(socket) {
        const handle = (event, fn) => {
            socket.on(event, (data, callback) => {
                const cb = typeof data === 'function' ? data : callback;
                const reply = (res) => { if (typeof cb === 'function') cb(res); };
                const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
                const name = socketUser(socket);
                const me = name ? accountOf(name) : null;
                if (!me) return reply({ success: false, guest: true, error: 'Inicia sesión con tu cuenta para usar los amigos.' });
                try {
                    reply(fn(me, payload));
                } catch (err) {
                    console.error(`[Amigos] Error en ${event}:`, err.message);
                    reply({ success: false, error: 'No se pudo completar la acción.' });
                }
            });
        };

        handle('friends:list', (me) => ({ success: true, ...listFor(me) }));
        handle('friends:search', (me, p) => ({ success: true, results: search(me, p.query) }));
        handle('friends:status', (me, p) => ({ success: true, status: statusBetween(me, accountOf(cleanName(p.username))) }));
        handle('friends:request', (me, p) => request(me, p.username));
        handle('friends:respond', (me, p) => respond(me, p.username, p.accept === true));
        handle('friends:remove', (me, p) => remove(me, p.username));
        handle('settings:presence', (me) => ({ success: true, ...getPresenceSettings(me) }));
        handle('settings:setPresence', (me, p) => setShowOnline(me, p.showOnline !== false));
    }

    return {
        attachSocket,
        onLogin,
        onDisconnect,
        recordRoom,
        listFor,
        search,
        request,
        respond,
        remove,
        statusBetween,
        accountOf,
        getPresenceSettings,
        setShowOnline
    };
}

module.exports = {
    ensureFriendsSchema,
    createFriends,
    ONLINE_NOTIFY_COOLDOWN_MS,
    FRIENDSHIP_REWARD
};
