'use strict';

// Xarlie's Arcade · centro de notificaciones del servidor.
//
// Solo el servidor genera notificaciones generales (puntos, recompensas) y
// decide quién las recibe:
//
// - Cuenta vinculada (account_id): solo los sockets autenticados con esa
//   cuenta. Se guardan en arcade_notifications para entregarlas también al
//   volver a conectar, hasta que el cliente confirma que las ha mostrado.
// - Jugador independiente (nombre sin cuenta): sockets sin sesión que usan
//   ese nombre. Si el nombre pertenece a una cuenta registrada, solo la
//   sesión verificada de esa cuenta lo recibe. No se guardan para reenvío.
//
// Cada notificación lleva un identificador derivado del suceso (p. ej. el id
// del apunte de puntos): repetir la operación no crea otra (INSERT OR IGNORE)
// y el cliente descarta los identificadores que ya mostró.

const {
    validateNotification,
    compactSummary
} = require('../public/js/arcadeNotifyCore');

const NOTIFICATION_EVENT = 'arcade:notification';
const ACK_EVENT = 'arcade:notificationAck';
const REPLAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const REPLAY_LIMIT = 10;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

let defaultCenter = null;

function ensureNotificationsSchema(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS arcade_notifications (
            event_id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL,
            scope TEXT NOT NULL,
            type TEXT NOT NULL,
            summary TEXT NOT NULL,
            description TEXT NOT NULL,
            game TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL,
            acked_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_arcade_notifications_pending
        ON arcade_notifications(account_id, acked_at, created_at);
    `);
}

function tableExists(db, table) {
    return Boolean(db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
    ).get(table));
}

function hasUsersAccountColumn(db) {
    return tableExists(db, 'users') &&
        db.pragma('table_info("users")').some(column => column.name === 'account_id');
}

function normalizeName(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function authenticatedName(socket) {
    return normalizeName(socket?.data?.authenticatedUsername);
}

function createNotificationCenter({ io, db, now = () => Date.now() } = {}) {
    if (!db || typeof db.prepare !== 'function') {
        throw new Error('El centro de notificaciones necesita una base de datos.');
    }
    ensureNotificationsSchema(db);

    function sockets() {
        const list = io?.sockets?.sockets;
        if (!list) return [];
        return typeof list.values === 'function' ? [...list.values()] : Object.values(list);
    }

    function usernameForAccount(accountId) {
        if (!accountId || !hasUsersAccountColumn(db)) return '';
        const row = db.prepare('SELECT username FROM users WHERE account_id = ?').get(accountId);
        return normalizeName(row?.username);
    }

    function accountForUsername(username) {
        if (!username || !hasUsersAccountColumn(db)) return null;
        const row = db.prepare(
            'SELECT account_id FROM users WHERE LOWER(TRIM(username)) = ?'
        ).get(username);
        return row?.account_id || null;
    }

    function isRegisteredName(name) {
        if (!name || !tableExists(db, 'users')) return false;
        return Boolean(db.prepare(
            'SELECT 1 FROM users WHERE LOWER(TRIM(username)) = ?'
        ).get(name));
    }

    // Sockets que pueden ver un aviso dirigido a { accountId } o { player }.
    function recipientSockets({ accountId = null, player = '' } = {}) {
        if (accountId) {
            const username = usernameForAccount(accountId);
            if (!username) return [];
            return sockets().filter(socket => authenticatedName(socket) === username);
        }

        const name = normalizeName(player);
        if (!name || name === 'anónimo' || name === 'anonimo') return [];

        // Un nombre protegido solo lo representa su sesión verificada.
        if (isRegisteredName(name)) {
            return sockets().filter(socket => authenticatedName(socket) === name);
        }

        return sockets().filter(socket =>
            !authenticatedName(socket) && normalizeName(socket?.data?.liveUsername) === name
        );
    }

    function deliver(targets, notification) {
        for (const socket of targets) {
            try {
                socket.emit(NOTIFICATION_EVENT, notification);
            } catch (error) {
                console.error('[arcadeNotifications] Error enviando aviso:', error);
            }
        }
        return targets.length;
    }

    // Aviso general para un jugador. Devuelve la notificación enviada o null
    // si no es válida o ya existía (operación repetida).
    function publishGeneral({ accountId = null, player = '', ...input }) {
        let notification;
        try {
            notification = validateNotification({ ...input, scope: 'general', createdAt: now() });
        } catch (error) {
            console.error('[arcadeNotifications] Aviso rechazado:', error.message);
            return null;
        }

        const account = accountId || accountForUsername(normalizeName(player));

        if (account) {
            const inserted = db.prepare(`
                INSERT OR IGNORE INTO arcade_notifications
                    (event_id, account_id, scope, type, summary, description, game, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                notification.id, account, notification.scope, notification.type,
                notification.summary, notification.description, notification.game,
                notification.createdAt
            );
            if (inserted.changes !== 1) return null;
            deliver(recipientSockets({ accountId: account }), notification);
            return notification;
        }

        deliver(recipientSockets({ player }), notification);
        return notification;
    }

    // Aviso de partida para sockets concretos que el juego ya ha validado.
    function publishCurrent(targets, input) {
        let notification;
        try {
            notification = validateNotification({ ...input, scope: 'current', createdAt: now() });
        } catch (error) {
            console.error('[arcadeNotifications] Aviso rechazado:', error.message);
            return null;
        }
        deliver((targets || []).filter(Boolean), notification);
        return notification;
    }

    // Avisos pendientes de la cuenta del socket (tras iniciar sesión o
    // reconectar). Solo para sesiones verificadas.
    function replayPending(socket) {
        const username = authenticatedName(socket);
        const account = accountForUsername(username);
        if (!account) return 0;

        const since = now() - REPLAY_WINDOW_MS;
        const rows = db.prepare(`
            SELECT event_id, scope, type, summary, description, game, created_at
            FROM arcade_notifications
            WHERE account_id = ? AND acked_at IS NULL AND created_at >= ?
            ORDER BY created_at ASC
            LIMIT ?
        `).all(account, since, REPLAY_LIMIT);

        for (const row of rows) {
            socket.emit(NOTIFICATION_EVENT, {
                id: row.event_id,
                scope: row.scope,
                type: row.type,
                // Avisos guardados antes del límite de 3 palabras.
                summary: compactSummary(row.summary, row.type),
                description: row.description,
                game: row.game,
                createdAt: row.created_at
            });
        }
        return rows.length;
    }

    // El cliente confirma lo que ya mostró. Solo puede confirmar avisos de su
    // propia cuenta.
    function acknowledge(socket, ids) {
        const account = accountForUsername(authenticatedName(socket));
        if (!account || !Array.isArray(ids)) return 0;

        const update = db.prepare(`
            UPDATE arcade_notifications SET acked_at = ?
            WHERE event_id = ? AND account_id = ? AND acked_at IS NULL
        `);
        let changed = 0;
        for (const id of ids.slice(0, 50)) {
            if (typeof id !== 'string' || id.length > 120) continue;
            changed += update.run(now(), id, account).changes;
        }
        return changed;
    }

    function purgeOld() {
        return db.prepare('DELETE FROM arcade_notifications WHERE created_at < ?')
            .run(now() - RETENTION_MS).changes;
    }

    function attachSocket(socket) {
        socket.on(ACK_EVENT, payload => {
            const ids = Array.isArray(payload?.ids) ? payload.ids : [];
            try {
                acknowledge(socket, ids);
            } catch (error) {
                console.error('[arcadeNotifications] Error confirmando avisos:', error);
            }
        });
    }

    return {
        publishGeneral,
        publishCurrent,
        replayPending,
        acknowledge,
        purgeOld,
        attachSocket,
        recipientSockets
    };
}

const GAME_LABELS = Object.freeze({
    impostor: 'El Impostor', lobo: 'El Lobo', anecdotas: 'Anécdotas', elmas: 'El MÁS...',
    tabu: 'Tabú', pinturilloimp: 'El Falso Artista', cifrasyletras: 'Cifras y Letras',
    orden: 'Orden', contexto: 'Contexto', sudoku: 'Sudoku', trivial: 'Trivial',
    torres: 'Torres', guerra7: 'Guerra 7', mus: 'Mus', torneos: 'Torneos', fifa: 'FIFA',
    perfilia: 'PERFILIA', unanimix: 'UNANIMIX', axf: 'A-X-F', subastax: 'SUBASTAX'
});

function gameLabel(game) {
    return GAME_LABELS[String(game || '').toLowerCase()] || '';
}

function formatPoints(points) {
    return `${points} ${Math.abs(points) === 1 ? 'xarcoin' : 'xarcoins'}`;
}

// Aviso estándar de puntos recibidos a partir de un apunte de player_points.
function notifyPointsAwarded(center, {
    entry, accountId = null, game = '', label = '', description = '', summary = '', type = 'points'
} = {}) {
    if (!center || !entry || !(Number(entry.points) > 0) || !entry.id) return null;

    const points = Number(entry.points);
    const reason = String(entry.reason || '').trim();

    return center.publishGeneral({
        id: 'points:' + entry.id,
        accountId,
        player: entry.player,
        type,
        game: game || entry.room || '',
        // Resumen de máx. 3 palabras: «+20 &».
        summary: summary || `+${points} &`,
        description: description ||
            `Has recibido ${formatPoints(points)}${label ? ' en ' + label : ''}` +
            (reason ? `. Motivo: ${reason}.` : '.')
    });
}

function setDefaultNotificationCenter(center) {
    defaultCenter = center || null;
}

function getDefaultNotificationCenter() {
    return defaultCenter;
}

module.exports = {
    NOTIFICATION_EVENT,
    ACK_EVENT,
    REPLAY_WINDOW_MS,
    ensureNotificationsSchema,
    createNotificationCenter,
    notifyPointsAwarded,
    formatPoints,
    gameLabel,
    setDefaultNotificationCenter,
    getDefaultNotificationCenter
};
