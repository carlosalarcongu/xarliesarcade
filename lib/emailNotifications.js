'use strict';

const nodemailer = require('nodemailer');
const crypto = require('crypto');

const TIME_ZONE = 'Europe/Madrid';
const DAILY_REPORT_TIME = '20:00';
const PEAK_THRESHOLD = 5; // aviso si hay MÁS de 5 usuarios a la vez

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

        return Boolean(result.changes);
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
        // Crítico: se envía al momento, sin esperar al temporizador.
        processOutbox().catch(error => {
            console.error('[EmailNotifications] Error enviando solicitud:', error.message);
        });
    }

    // Informe único diario (20:00): xarcoins, accesos y seguridad desde el último informe.
    function processDailyReport(day) {
        const now = nowIso();
        const since = getState('daily_last_at') ||
            new Date(Date.now() - 86400000).toISOString();
        const cursor = Number(getState('points_cursor') || 0);

        const points = db.prepare(`
            SELECT rowid, player, points FROM player_points
            WHERE rowid > ? ORDER BY rowid ASC
        `).all(cursor);
        const totals = new Map();
        for (const row of points) {
            const player = String(row.player || 'Desconocido');
            const t = totals.get(player) || { earned: 0, spent: 0, count: 0 };
            const n = Number(row.points || 0);
            if (n > 0) t.earned += n; else t.spent += Math.abs(n);
            t.count++;
            totals.set(player, t);
        }

        const access = db.prepare(`
            SELECT username, authenticated,
                   COUNT(DISTINCT CASE WHEN session_key_hash <> '' THEN session_key_hash
                                       ELSE event_key END) AS visits,
                   COUNT(DISTINCT ip) AS ips
            FROM email_access_events
            WHERE created_at >= ? AND created_at < ?
            GROUP BY username, authenticated
            ORDER BY visits DESC, username
        `).all(since, now);

        const failed = db.prepare(`
            SELECT username, COUNT(*) AS total, COUNT(DISTINCT ip) AS ips
            FROM email_login_attempts
            WHERE success = 0 AND created_at >= ? AND created_at < ?
            GROUP BY username HAVING total >= 3
            ORDER BY total DESC LIMIT 20
        `).all(since, now);

        const lines = [
            `Informe diario de Xarlie's Arcade · ${day}`,
            `Periodo: ${since} → ${now}`,
            '',
            `ACCESOS (${access.reduce((a, r) => a + r.visits, 0)} visitas, ` +
            `${new Set(access.map(r => r.username)).size} usuarios)`
        ];
        if (!access.length) lines.push('  Sin accesos.');
        for (const r of access) {
            lines.push(`  ${r.username}${r.authenticated ? '' : ' (invitado)'}: ` +
                `${r.visits} visita(s)${r.ips >= 3 ? ` · ⚠ ${r.ips} IP distintas` : ''}`);
        }

        lines.push('', `XARCOINS (${points.length} movimientos)`);
        if (!totals.size) lines.push('  Sin movimientos.');
        const sorted = [...totals].sort((a, b) =>
            (b[1].earned - b[1].spent) - (a[1].earned - a[1].spent));
        for (const [player, t] of sorted) {
            const net = t.earned - t.spent;
            lines.push(`  ${player}: ${net >= 0 ? '+' : ''}${net} ` +
                `(+${t.earned} / -${t.spent}, ${t.count} mov.)`);
        }

        if (failed.length) {
            lines.push('', 'SEGURIDAD · intentos de acceso fallidos');
            for (const f of failed) {
                lines.push(`  ${f.username}: ${f.total} fallos desde ${f.ips} IP`);
            }
        }

        const tx = db.transaction(() => {
            queueEmail(
                'daily_report',
                `daily-report:${day}`,
                `[Xarlie's Arcade] Informe diario · ${day}`,
                lines.join('\n')
            );
            if (points.length) setState('points_cursor', points[points.length - 1].rowid);
            setState('daily_last_at', now);
            setState('daily_last_day', day);
        });
        tx();
    }

    // Picos de concurrencia: se muestrea cada 30 s y se avisa al cerrar la hora.
    let onlineUsersProvider = null;
    function setOnlineUsersProvider(fn) {
        onlineUsersProvider = typeof fn === 'function' ? fn : null;
    }

    function samplePeak(hourKey, at = new Date()) {
        if (!onlineUsersProvider) return;
        let list;
        try { list = onlineUsersProvider() || []; } catch (_) { return; }
        const names = new Set();
        for (const u of list) {
            const name = String(u?.username || '').trim().toLowerCase();
            const id = name && !['anónimo', 'anonimo'].includes(name)
                ? name : `anon:${u?.socketId || Math.random()}`;
            names.add(id);
        }
        const prev = JSON.parse(getState('peak_current') || 'null');
        if (prev && prev.hour !== hourKey) processPeakHour(prev);
        const cur = prev && prev.hour === hourKey ? prev : { hour: hourKey, max: 0 };
        if (names.size > cur.max) {
            cur.max = names.size;
            cur.at = madridTime(at).minute;
            cur.users = [...names].map(n => n.startsWith('anon:') ? 'anónimo' : n);
        }
        setState('peak_current', JSON.stringify(cur));
    }

    function processPeakHour(peak) {
        if (!peak || peak.max <= PEAK_THRESHOLD) return;
        const label = peak.hour.replace(/-(\d\d)$/, ' $1:00');
        queueEmail(
            'peak_hourly',
            `peak:${peak.hour}`,
            `[Xarlie's Arcade] Pico de acceso: ${peak.max} usuarios a la vez`,
            `Pico de ${peak.max} usuarios conectados simultáneamente ` +
            `en la hora ${label} (alcanzado a las ${peak.at}).\n\n` +
            `Usuarios: ${peak.users.join(', ')}`
        );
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
        samplePeak(time.hour);
        if (time.minute >= DAILY_REPORT_TIME && getState('daily_last_day') !== time.day) {
            processDailyReport(time.day);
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
        setOnlineUsersProvider,
        samplePeak,
        processPeakHour,
        processDailyReport
    };
}

module.exports = { createEmailNotifications };
