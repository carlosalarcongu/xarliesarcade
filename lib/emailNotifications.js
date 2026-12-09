'use strict';

const nodemailer = require('nodemailer');
const crypto = require('crypto');

const TIME_ZONE = 'Europe/Madrid';
const ALERT_THRESHOLD = 5;
const ALERT_WINDOW_MINUTES = 10;
const ALERT_COOLDOWN_MINUTES = 30;

function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;',
        '"': '&quot;', "'": '&#39;'
    })[ch]);
}

function madridTime(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(date);

    const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
    return {
        day: `${p.year}-${p.month}-${p.day}`,
        hour: `${p.year}-${p.month}-${p.day}-${p.hour}`,
        minute: `${p.hour}:${p.minute}`
    };
}

function createEmailNotifications(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS email_notification_outbox (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            dedupe_key TEXT NOT NULL UNIQUE,
            recipient TEXT DEFAULT '',
            subject TEXT NOT NULL,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            next_attempt_at TEXT NOT NULL,
            sent_at TEXT,
            last_error TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_email_outbox_pending
        ON email_notification_outbox(sent_at, next_attempt_at);

        CREATE TABLE IF NOT EXISTS email_notification_state (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS email_access_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_key TEXT NOT NULL UNIQUE,
            username TEXT NOT NULL,
            authenticated INTEGER NOT NULL DEFAULT 0,
            ip TEXT DEFAULT '',
            user_agent TEXT DEFAULT '',
            session_key_hash TEXT DEFAULT '',
            source TEXT DEFAULT '',
            local_date TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_email_access_date
        ON email_access_events(local_date);

        CREATE INDEX IF NOT EXISTS idx_email_access_user
        ON email_access_events(username, created_at);

        CREATE TABLE IF NOT EXISTS email_login_attempts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL,
            ip TEXT DEFAULT '',
            success INTEGER NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_email_login_attempts_date
        ON email_login_attempts(created_at);
    `);

    const accessColumns = db.prepare(
        'PRAGMA table_info(email_access_events)'
    ).all();
    if (!accessColumns.some(column => column.name === 'session_key_hash')) {
        db.exec("ALTER TABLE email_access_events ADD COLUMN session_key_hash TEXT DEFAULT ''");
    }

    const nowIso = () => new Date().toISOString();

    const getState = key => db.prepare(
        'SELECT value FROM email_notification_state WHERE key = ?'
    ).get(key)?.value ?? null;

    const setState = (key, value) => db.prepare(`
        INSERT INTO email_notification_state (key, value)
        VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, String(value));

    // Inicialmente solo se notifican movimientos nuevos.
    if (getState('points_cursor') === null) {
        const maxRow = db.prepare(
            'SELECT COALESCE(MAX(rowid), 0) AS id FROM player_points'
        ).get();
        setState('points_cursor', maxRow.id);
    }

    const enabled = String(
        process.env.EMAIL_NOTIFICATIONS_ENABLED || 'true'
    ).toLowerCase() !== 'false';

    const smtpHost = process.env.SMTP_HOST || '';
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    const smtpSecure = String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true';
    const smtpUser = process.env.SMTP_USER || '';
    const smtpPass = process.env.SMTP_PASS || '';
    const emailFrom = process.env.EMAIL_FROM || smtpUser;
    const emailTo = process.env.EMAIL_NOTIFY_TO || '';

    const canSend = enabled && smtpHost && smtpPort > 0 &&
        smtpUser && smtpPass && emailFrom && emailTo;

    const transporter = canSend
        ? nodemailer.createTransport({
            host: smtpHost,
            port: smtpPort,
            secure: smtpSecure,
            auth: { user: smtpUser, pass: smtpPass },
            connectionTimeout: 15000,
            greetingTimeout: 15000,
            socketTimeout: 20000
        })
        : null;

    if (!transporter) {
        console.warn(
            '[EmailNotifications] SMTP pendiente de configurar. Los avisos se conservarán en SQLite.'
        );
    } else {
        console.log('[EmailNotifications] SMTP configurado.');
    }

    function queueEmail(type, dedupeKey, subject, body) {
        if (!enabled) return;

        db.prepare(`
            INSERT OR IGNORE INTO email_notification_outbox
                (event_type, dedupe_key, recipient, subject, body,
                 created_at, next_attempt_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
            type,
            dedupeKey,
            '',
            subject,
            body,
            nowIso(),
            nowIso()
        );
    }

    function getSocketIp(socket) {
        const headers = socket?.handshake?.headers || {};

        // Cloudflare Tunnel proporciona esta cabecera al servidor de origen.
        // No confiamos en X-Forwarded-For enviado por clientes arbitrarios.
        const cfIp = headers['cf-connecting-ip'];
        const rawIp = typeof cfIp === 'string' && cfIp.trim()
            ? cfIp.trim()
            : (socket?.handshake?.address || '');

        return String(rawIp).replace(/^::ffff:/, '').slice(0, 80);
    }

    function recordAccess(username, socket, source, authenticated, sessionKey = '') {
        if (!enabled) return false;
        const cleanUser = String(username || '').trim().toLowerCase();
        if (!cleanUser || cleanUser.length > 100) return false;

        const ip = getSocketIp(socket);
        const now = new Date();
        const time = madridTime(now);
        const createdAt = now.toISOString();
        const userAgent = String(
            socket?.handshake?.headers?.['user-agent'] || ''
        ).slice(0, 300);
        const stableSessionKey = String(
            socket?.data?.clientUuid ||
            sessionKey ||
            socket?.data?.notificationSessionToken ||
            socket?.id ||
            ''
        );

        const sessionKeyHash = stableSessionKey
            ? crypto.createHash('sha256').update(stableSessionKey).digest('hex')
            : '';

        // Una visita por cuenta/nombre y navegador durante cada día.
        const eventKey = sessionKeyHash
            ? `${time.day}:${authenticated ? 'verified' : 'guest'}:${cleanUser}:${sessionKeyHash}:${ip}`
            : `${socket?.id || 'unknown'}:${authenticated ? 'verified' : 'guest'}:${cleanUser}:${ip}`;

        const result = db.prepare(`
            INSERT OR IGNORE INTO email_access_events
                (event_key, username, authenticated, ip, user_agent, session_key_hash,
                 source, local_date, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            eventKey,
            cleanUser,
            authenticated ? 1 : 0,
            ip,
            userAgent,
            sessionKeyHash,
            String(source || 'unknown').slice(0, 40),
            time.day,
            createdAt
        );

        if (!result.changes) return false;

        // Solo alertamos por acumulación de varias IP diferentes
        // en accesos autenticados durante las últimas 24 horas.
        if (authenticated && ip) {
            const since = new Date(
                Date.now() - 24 * 60 * 60 * 1000
            ).toISOString();

            const distinctIps = db.prepare(`
                SELECT COUNT(DISTINCT ip) AS total
                FROM email_access_events
                WHERE username = ?
                  AND authenticated = 1
                  AND ip <> ''
                  AND created_at >= ?
            `).get(cleanUser, since).total;

            if (distinctIps >= 3) {
                queueEmail(
                    'security',
                    `unusual-ips:${cleanUser}:${time.day}`,
                    `[Xarlie's Arcade] Actividad inusual: ${cleanUser}`,
                    `Se han registrado ${distinctIps} IP diferentes para la cuenta "${cleanUser}" durante las últimas 24 horas.\n\nFecha: ${createdAt}\nÚltima IP: ${ip}\n\nRevisa la actividad de la cuenta.`
                );
            }
        }

        return true;
    }

    function recordGuestVisit(socket, name) {
        if (!enabled) return;
        const cleanName = String(name || '').trim().toLowerCase();
        if (!cleanName || cleanName.length > 100 || ['anónimo', 'anonimo'].includes(cleanName)) return;

        // La identidad autenticada siempre prevalece sobre el nombre del cliente.
        const verified = socket?.data?.authenticatedUsername;
        if (typeof verified === 'string' && verified.trim()) {
            recordAccess(verified, socket, 'authenticated_visit', true,
                socket?.data?.notificationSessionToken || '');
            return;
        }

        // No registramos como invitado a una cuenta registrada sin autenticar.
        const registered = db.prepare(`
            SELECT 1 FROM users
            WHERE LOWER(TRIM(username)) = ?
        `).get(cleanName);

        if (registered) return;

        recordAccess(cleanName, socket, 'guest_visit', false);
    }

    function recordLoginAttempt({ username, success, socket }) {
        if (!enabled) return;
        const cleanUser = String(username || '').trim().toLowerCase().slice(0, 100);
        if (!cleanUser) return;

        const ip = getSocketIp(socket);
        const createdAt = nowIso();

        db.prepare(`
            INSERT INTO email_login_attempts
                (username, ip, success, created_at)
            VALUES (?, ?, ?, ?)
        `).run(cleanUser, ip, success ? 1 : 0, createdAt);

        if (success) return;

        const since = new Date(
            Date.now() - ALERT_WINDOW_MINUTES * 60 * 1000
        ).toISOString();

        const byIp = ip ? db.prepare(`
            SELECT COUNT(*) AS total
            FROM email_login_attempts
            WHERE ip = ? AND success = 0 AND created_at >= ?
        `).get(ip, since).total : 0;

        const byUser = db.prepare(`
            SELECT COUNT(*) AS total
            FROM email_login_attempts
            WHERE username = ? AND success = 0 AND created_at >= ?
        `).get(cleanUser, since).total;

        if (byIp < ALERT_THRESHOLD && byUser < ALERT_THRESHOLD) return;

        const bucket = Math.floor(
            Date.now() / (ALERT_COOLDOWN_MINUTES * 60 * 1000)
        );

        queueEmail(
            'security',
            `failed-login:${bucket}:${ip}:${cleanUser}`,
            '[Xarlie\'s Arcade] Alerta de intentos fallidos',
            `Se ha detectado una concentración de intentos de autenticación fallidos.\n\n` +
            `Usuario afectado: ${cleanUser}\n` +
            `IP de origen: ${ip || 'No disponible'}\n` +
            `Fallos desde esta IP en 10 minutos: ${byIp}\n` +
            `Fallos contra esta cuenta en 10 minutos: ${byUser}\n` +
            `Último intento: ${createdAt}\n\n` +
            `Comprueba si se trata de actividad no autorizada.`
        );
    }

    function notifyAccountRequest(request) {
        if (!request || typeof request !== 'object') return;

        const id = String(request.id || '');
        if (!id) return;

        const username = String(request.username || '').slice(0, 100);
        const email = String(request.email || '').slice(0, 200);
        const type = request.type === 'register'
            ? 'Registro de cuenta'
            : 'Recuperación de cuenta';

        // Nunca incluir password, tokens ni otros secretos.
        const body =
            `Se ha recibido una nueva solicitud en Xarlie's Arcade.\n\n` +
            `Tipo: ${type}\n` +
            `Usuario: ${username}\n` +
            `Correo facilitado: ${email || 'No facilitado'}\n` +
            `Fecha: ${request.date || nowIso()}\n\n` +
            `Entra en el panel de administración para revisarla.`;

        queueEmail(
            'account_request',
            `account-request:${id}`,
            `[Xarlie's Arcade] ${type}: ${username}`,
            body
        );
    }

    function processHourlyPoints(hourKey) {
        const cursor = Number(getState('points_cursor') || 0);
        const rows = db.prepare(`
            SELECT rowid, player, points, source, room, reason, createdAt
            FROM player_points
            WHERE rowid > ?
            ORDER BY rowid ASC
        `).all(cursor);

        const tx = db.transaction(() => {
            if (rows.length) {
                const totals = new Map();

                for (const row of rows) {
                    const player = String(row.player || 'Desconocido');
                    const current = totals.get(player) || {
                        earned: 0, spent: 0, count: 0, details: []
                    };

                    const points = Number(row.points || 0);
                    if (points > 0) current.earned += points;
                    else current.spent += Math.abs(points);

                    current.count++;
                    current.details.push(
                        `${points > 0 ? '+' : ''}${points} xarcoins · ${row.source || 'manual'} · ${row.reason || 'Sin descripción'}`
                    );
                    totals.set(player, current);
                }

                const lines = [
                    `Resumen de movimientos de xarcoins de la hora ${hourKey.replace(/-/g, ' ')}.`,
                    `Movimientos registrados: ${rows.length}`,
                    ''
                ];

                for (const [player, data] of totals) {
                    lines.push(
                        `${player}: +${data.earned} ganados · ${data.spent} gastados · ${data.count} movimientos`
                    );
                    for (const detail of data.details.slice(0, 20)) {
                        lines.push(`  - ${detail}`);
                    }
                    if (data.details.length > 20) {
                        lines.push(`  ... y ${data.details.length - 20} movimientos más.`);
                    }
                    lines.push('');
                }

                queueEmail(
                    'points_hourly',
                    `points-hourly:${hourKey}`,
                    `[Xarlie's Arcade] Resumen horario de xarcoins`,
                    lines.join('\n')
                );

                setState('points_cursor', rows[rows.length - 1].rowid);
            }

            setState('points_last_hour', hourKey);
        });

        tx();
    }

    function processDailyAccess(day) {
        const rows = db.prepare(`
            SELECT username, authenticated,
                   COUNT(DISTINCT CASE
                       WHEN session_key_hash <> '' THEN session_key_hash
                       ELSE event_key
                   END) AS visits,
                   MIN(created_at) AS first_access,
                   MAX(created_at) AS last_access
            FROM email_access_events
            WHERE local_date = ?
            GROUP BY username, authenticated
            ORDER BY visits DESC, username
        `).all(day);

        const total = rows.reduce((sum, row) => sum + row.visits, 0);
        const users = new Set(rows.map(row => row.username)).size;

        const lines = [
            `Informe diario de accesos a Xarlie's Arcade.`,
            `Fecha: ${day} (${TIME_ZONE})`,
            `Total de accesos registrados: ${total}`,
            `Usuarios/nombres distintos: ${users}`,
            '',
            'DETALLE'
        ];

        if (!rows.length) {
            lines.push('No se han registrado accesos durante el día.');
        } else {
            for (const row of rows) {
                lines.push(
                    `${row.username} (${row.authenticated ? 'cuenta autenticada' : 'invitado'}): ` +
                    `${row.visits} acceso(s) · primero: ${row.first_access} · último: ${row.last_access}`
                );
            }
        }

        queueEmail(
            'access_daily',
            `access-daily:${day}`,
            `[Xarlie's Arcade] Informe diario de accesos · ${day}`,
            lines.join('\n')
        );

        setState('access_last_daily', day);
    }

    let sending = false;

    async function processOutbox() {
        if (!transporter || sending) return;
        sending = true;

        try {
            const pending = db.prepare(`
                SELECT * FROM email_notification_outbox
                WHERE sent_at IS NULL
                  AND next_attempt_at <= ?
                ORDER BY id ASC
                LIMIT 10
            `).all(nowIso());

            for (const item of pending) {
                try {
                    await transporter.sendMail({
                        from: emailFrom,
                        to: item.recipient || emailTo,
                        subject: item.subject,
                        text: item.body
                    });

                    db.prepare(`
                        UPDATE email_notification_outbox
                        SET sent_at = ?, last_error = NULL
                        WHERE id = ?
                    `).run(nowIso(), item.id);
                } catch (error) {
                    const attempts = Number(item.attempts || 0) + 1;
                    const delaySeconds = Math.min(
                        3600, 30 * Math.pow(2, Math.min(attempts, 7))
                    );
                    const nextAttempt = new Date(
                        Date.now() + delaySeconds * 1000
                    ).toISOString();

                    db.prepare(`
                        UPDATE email_notification_outbox
                        SET attempts = ?,
                            next_attempt_at = ?,
                            last_error = ?
                        WHERE id = ?
                    `).run(
                        attempts,
                        nextAttempt,
                        String(error.message || error).slice(0, 500),
                        item.id
                    );

                    console.error(
                        '[EmailNotifications] Error SMTP:',
                        error.message || error
                    );
                }
            }
        } catch (error) {
            console.error('[EmailNotifications] Error de cola:', error.message);
        } finally {
            sending = false;
        }
    }


    function cleanupOldRecords(day) {
        if (getState('maintenance_last_day') === day) return;

        const accessCutoff = new Date(Date.now() - 90 * 86400000).toISOString();
        const attemptsCutoff = new Date(Date.now() - 30 * 86400000).toISOString();
        const sentCutoff = new Date(Date.now() - 90 * 86400000).toISOString();

        const tx = db.transaction(() => {
            db.prepare('DELETE FROM email_access_events WHERE created_at < ?').run(accessCutoff);
            db.prepare('DELETE FROM email_login_attempts WHERE created_at < ?').run(attemptsCutoff);
            db.prepare('DELETE FROM email_notification_outbox WHERE sent_at IS NOT NULL AND sent_at < ?').run(sentCutoff);
            setState('maintenance_last_day', day);
        });

        tx();
    }

    function schedulerTick() {
        if (!enabled) return;
        const time = madridTime();
        if (time.minute >= '03:00') cleanupOldRecords(time.day);

        if (time.minute.endsWith(':00') && getState('points_last_hour') !== time.hour) {
            processHourlyPoints(time.hour);
        }

        if (time.minute >= '21:00' && getState('access_last_daily') !== time.day) {
            processDailyAccess(time.day);
        }
    }

    // Procesa la cola y comprueba los horarios sin bloquear el servidor.
    const timer = setInterval(() => {
        schedulerTick();
        processOutbox().catch(error => {
            console.error('[EmailNotifications] Error:', error.message);
        });
    }, 30000);

    timer.unref?.();

    processOutbox().catch(error => {
        console.error('[EmailNotifications] Error inicial:', error.message);
    });

    console.log('[EmailNotifications] Módulo inicializado.');

    return {
        recordAccess,
        recordGuestVisit,
        recordLoginAttempt,
        notifyAccountRequest,
        processHourlyPoints,
        processDailyAccess
    };
}

module.exports = { createEmailNotifications };
