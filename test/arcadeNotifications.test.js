'use strict';

// Notificaciones globales: contrato, cola de presentación, entrega
// autorizada, deduplicación y reconexiones. Siempre con SQLite en memoria.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

process.env.XARLIESARCADE_TEST = '1';

const Core = require('../public/js/arcadeNotifyCore');
const {
    createNotificationCenter,
    notifyPointsAwarded,
    setDefaultNotificationCenter,
    NOTIFICATION_EVENT
} = require('../lib/arcadeNotifications');
const { awardActivity } = require('../lib/activityRewards');
const { ensureAccountPointsSchema } = require('../lib/accountPoints');
const { NOTIFY_FOR_EVENT, createFeedback } = require('../public/js/guerra7-feedback');

function valid(overrides = {}) {
    return {
        id: 'n1', scope: 'general', type: 'points',
        summary: '+20 pts',
        description: 'Has recibido 20 puntos por participar en esta partida de Tabú.',
        ...overrides
    };
}

// Reloj y temporizadores manuales.
function fakeClock() {
    let now = 1000;
    let nextId = 1;
    const timers = new Map();
    return {
        now: () => now,
        setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, at: now + ms }); return id; },
        clearTimeout: id => timers.delete(id),
        advance(ms) {
            now += ms;
            for (const [id, timer] of [...timers]) {
                if (timer.at <= now) { timers.delete(id); timer.fn(); }
            }
        }
    };
}

class FakeSocket {
    constructor(id, data = {}) {
        this.id = id;
        this.data = data;
        this.sent = [];
        this.handlers = new Map();
    }
    emit(event, payload) { this.sent.push({ event, payload }); }
    on(event, handler) { this.handlers.set(event, handler); }
    notifications() { return this.sent.filter(item => item.event === NOTIFICATION_EVENT).map(item => item.payload); }
}

function fakeIo(sockets) {
    return { sockets: { sockets: new Map(sockets.map(socket => [socket.id, socket])) }, emit() {} };
}

function accountsDb() {
    const db = new Database(':memory:');
    db.exec(`
        CREATE TABLE users (username TEXT PRIMARY KEY, password TEXT, account_id TEXT);
        INSERT INTO users VALUES ('carlos', 'x', 'acc-carlos'), ('lucia', 'x', 'acc-lucia');
    `);
    return db;
}

// --- Contrato -------------------------------------------------------------

test('el resumen admite como máximo tres palabras: se valida, no se recorta', () => {
    assert.equal(Core.MAX_SUMMARY_WORDS, 3);
    assert.equal(Core.countWords('  Has   ganado 20 puntos '), 4);
    assert.ok(Core.validateNotification(valid({ summary: '🥇 1.º Contexto' })));
    assert.ok(Core.validateNotification(valid({ summary: '+20 pts' })));
    assert.throws(() => Core.validateNotification(valid({ summary: 'Primer acertante del día' })), /3 palabras/);
    assert.throws(() => Core.validateNotification(valid({ summary: 'Supercalifragilísticoespialidoso x' })), /caracteres/);
    assert.throws(() => Core.validateNotification(valid({ summary: '   ' })), /palabras/);
});

test('los avisos antiguos de más de tres palabras usan el resumen de su tipo', () => {
    assert.equal(Core.compactSummary('Has ganado 20 puntos', 'points'), 'Puntos recibidos');
    assert.equal(Core.compactSummary('+20 pts', 'points'), '+20 pts');
    for (const [type, summary] of Object.entries(Core.FALLBACK_SUMMARIES)) {
        assert.ok(Object.hasOwn(Core.TYPES, type), type);
        assert.ok(Core.isValidSummary(summary), type);
    }
});

test('el contrato exige identificador, ámbito y tipo conocidos', () => {
    assert.throws(() => Core.validateNotification(valid({ id: '' })), /identificador/);
    assert.throws(() => Core.validateNotification(valid({ id: 'a b<script>' })), /identificador/);
    assert.throws(() => Core.validateNotification(valid({ scope: 'global' })), /Ámbito/);
    assert.throws(() => Core.validateNotification(valid({ type: 'html' })), /Tipo/);

    const clean = Core.validateNotification(valid({ description: 'linea\u0000 con\ncontrol', game: 'Tabu!' }));
    assert.equal(clean.description, 'linea con control');
    assert.equal(clean.game, 'tabu');
});

// --- Cola de presentación -------------------------------------------------

test('el resumen desaparece a los cinco segundos si no se pulsa', () => {
    const clock = fakeClock();
    const queue = Core.createNotifyQueue(clock);

    queue.push(valid());
    assert.equal(queue.snapshot().visible.length, 1);

    clock.advance(4999);
    assert.equal(queue.snapshot().visible.length, 1);
    clock.advance(1);
    assert.equal(queue.snapshot().visible.length, 0);
});

test('al pulsar durante los cinco segundos sale del widget para abrirse en la ventana', () => {
    const clock = fakeClock();
    const queue = Core.createNotifyQueue(clock);

    queue.push(valid());
    queue.push(valid({ id: 'n2' }));
    clock.advance(3000);

    const opened = queue.open('n1');
    assert.equal(opened.id, 'n1');
    assert.equal(opened.description, valid().description);
    assert.deepEqual(queue.snapshot().visible.map(item => item.id), ['n2']);
    assert.equal(queue.open('n1'), null, 'una vez abierta ya no está en el widget');

    clock.advance(2000);
    assert.equal(queue.open('n2'), null, 'pasados los cinco segundos ya no se puede abrir');
});

test('varias notificaciones a la vez no se pierden: esperan turno', () => {
    const clock = fakeClock();
    const queue = Core.createNotifyQueue(clock);

    for (let i = 1; i <= 5; i++) queue.push(valid({ id: `n${i}` }));
    let state = queue.snapshot();
    assert.deepEqual(state.visible.map(item => item.id), ['n1', 'n2', 'n3']);
    assert.equal(state.waiting, 2);

    // Las que esperan tienen sus propios cinco segundos al aparecer.
    clock.advance(5000);
    state = queue.snapshot();
    assert.deepEqual(state.visible.map(item => item.id), ['n4', 'n5']);
    clock.advance(4999);
    assert.equal(queue.snapshot().visible.length, 2);
    clock.advance(1);
    assert.equal(queue.snapshot().visible.length, 0);
});

test('un identificador repetido (reconexión, otra pestaña) no se vuelve a mostrar', () => {
    const clock = fakeClock();
    const first = Core.createNotifyQueue(clock);
    assert.equal(first.push(valid()), true);
    assert.equal(first.push(valid()), false);

    // Los ya vistos sobreviven a recargar la cola (sessionStorage en el navegador).
    const restored = Core.createNotifyQueue({ ...clock, seenIds: first.seenIds() });
    assert.equal(restored.push(valid()), false);
    assert.equal(restored.push(valid({ id: 'n2' })), true);
});

test('una notificación inválida se descarta sin romper la cola', () => {
    const errors = [];
    const queue = Core.createNotifyQueue({ ...fakeClock(), onInvalid: error => errors.push(error) });
    assert.equal(queue.push(valid({ summary: 'uno dos tres cuatro' })), false);
    assert.equal(errors.length, 1);
    assert.equal(queue.snapshot().visible.length, 0);
});

// --- Entrega en el servidor ----------------------------------------------

test('un aviso de cuenta solo llega a las sesiones verificadas de esa cuenta', () => {
    const db = accountsDb();
    const owner = new FakeSocket('s1', { authenticatedUsername: 'carlos' });
    const ownerTab = new FakeSocket('s2', { authenticatedUsername: 'carlos' });
    const impostor = new FakeSocket('s3', { liveUsername: 'carlos' }); // sin contraseña
    const other = new FakeSocket('s4', { authenticatedUsername: 'lucia' });
    const center = createNotificationCenter({ io: fakeIo([owner, ownerTab, impostor, other]), db });

    const sent = center.publishGeneral({ ...valid(), accountId: 'acc-carlos' });
    assert.ok(sent);
    assert.equal(owner.notifications().length, 1);
    assert.equal(ownerTab.notifications().length, 1);
    assert.equal(impostor.notifications().length, 0, 'conocer el nombre no da acceso');
    assert.equal(other.notifications().length, 0);
});

test('un nombre protegido sin account_id explícito sigue yendo solo a su sesión', () => {
    const db = accountsDb();
    const owner = new FakeSocket('s1', { authenticatedUsername: 'lucia' });
    const guest = new FakeSocket('s2', { liveUsername: 'Lucia' });
    const center = createNotificationCenter({ io: fakeIo([owner, guest]), db });

    center.publishGeneral({ ...valid(), player: 'lucia' });
    assert.equal(owner.notifications().length, 1);
    assert.equal(guest.notifications().length, 0);
});

test('un jugador independiente recibe sus avisos en las sesiones con su nombre', () => {
    const db = accountsDb();
    const player = new FakeSocket('s1', { liveUsername: 'Pepe' });
    const someoneElse = new FakeSocket('s2', { liveUsername: 'otro' });
    const center = createNotificationCenter({ io: fakeIo([player, someoneElse]), db });

    center.publishGeneral({ ...valid(), player: 'pepe' });
    assert.equal(player.notifications().length, 1);
    assert.equal(someoneElse.notifications().length, 0);
    assert.equal(center.publishGeneral({ ...valid(), player: 'Anónimo' }) !== null, true);
    assert.equal(player.notifications().length, 1, 'Anónimo no es una identidad');
});

test('repetir la misma operación no duplica el aviso', () => {
    const db = accountsDb();
    const owner = new FakeSocket('s1', { authenticatedUsername: 'carlos' });
    const center = createNotificationCenter({ io: fakeIo([owner]), db });

    assert.ok(center.publishGeneral({ ...valid(), accountId: 'acc-carlos' }));
    assert.equal(center.publishGeneral({ ...valid(), accountId: 'acc-carlos' }), null);
    assert.equal(owner.notifications().length, 1);
});

test('el servidor rechaza resúmenes de más de tres palabras', () => {
    const db = accountsDb();
    const owner = new FakeSocket('s1', { authenticatedUsername: 'carlos' });
    const center = createNotificationCenter({ io: fakeIo([owner]), db });
    const original = console.error;
    console.error = () => {};
    try {
        assert.equal(center.publishGeneral({
            ...valid({ summary: 'Esto tiene cuatro palabras' }),
            accountId: 'acc-carlos'
        }), null);
    } finally {
        console.error = original;
    }
    assert.equal(owner.notifications().length, 0);
});

test('al reconectar se entregan los avisos pendientes una sola vez', () => {
    const db = accountsDb();
    let now = 10_000_000;
    const io = fakeIo([]);
    const center = createNotificationCenter({ io, db, now: () => now });

    // El usuario no está conectado cuando gana los puntos.
    center.publishGeneral({ ...valid(), accountId: 'acc-carlos' });

    const reconnected = new FakeSocket('s9', { authenticatedUsername: 'carlos' });
    center.attachSocket(reconnected);
    assert.equal(center.replayPending(reconnected), 1);
    assert.equal(reconnected.notifications()[0].id, 'n1');

    // El cliente confirma que lo ha mostrado: no se vuelve a enviar.
    reconnected.handlers.get('arcade:notificationAck')({ ids: ['n1'] });
    assert.equal(center.replayPending(reconnected), 0);

    // Los avisos antiguos (más de 24 h) no se reenvían.
    center.publishGeneral({ ...valid({ id: 'viejo' }), accountId: 'acc-carlos' });
    now += 25 * 60 * 60 * 1000;
    assert.equal(center.replayPending(reconnected), 0);
});

test('un socket no puede confirmar ni recibir avisos de otra cuenta', () => {
    const db = accountsDb();
    const center = createNotificationCenter({ io: fakeIo([]), db });
    center.publishGeneral({ ...valid(), accountId: 'acc-carlos' });

    const lucia = new FakeSocket('s1', { authenticatedUsername: 'lucia' });
    assert.equal(center.acknowledge(lucia, ['n1']), 0);
    assert.equal(center.replayPending(lucia), 0);

    const guest = new FakeSocket('s2', { liveUsername: 'carlos' });
    assert.equal(center.replayPending(guest), 0);

    const carlos = new FakeSocket('s3', { authenticatedUsername: 'carlos' });
    assert.equal(center.replayPending(carlos), 1);
});

// --- Integración con la capa central de recompensas ------------------------

function rewardsDb() {
    const db = accountsDb();
    db.exec(`
        CREATE TABLE player_points (id TEXT PRIMARY KEY, player TEXT NOT NULL, points INTEGER NOT NULL,
            source TEXT, room TEXT, reason TEXT, createdAt TEXT);
        CREATE TABLE activity_point_rewards (event_key TEXT NOT NULL, player_key TEXT NOT NULL,
            entry_id TEXT NOT NULL UNIQUE, createdAt TEXT NOT NULL, PRIMARY KEY(event_key, player_key));
        CREATE TABLE account_game_identities (account_id TEXT NOT NULL, game TEXT NOT NULL,
            player_key TEXT NOT NULL, linked_at TEXT NOT NULL, linked_by TEXT, PRIMARY KEY(account_id, game));
        INSERT INTO account_game_identities VALUES ('acc-carlos', 'tabu', 'carlitos', '2026-12-01', 'admin');
    `);
    ensureAccountPointsSchema(db);
    return db;
}

test('cualquier recompensa de activityRewards genera un aviso general, una sola vez', () => {
    const db = rewardsDb();
    const carlos = new FakeSocket('s1', { authenticatedUsername: 'carlos' });
    const ana = new FakeSocket('s2', { liveUsername: 'ana' });
    const center = createNotificationCenter({ io: fakeIo([carlos, ana]), db });
    setDefaultNotificationCenter(center);

    const payload = {
        game: 'tabu',
        roomId: 'MADRID',
        activityId: 'match:1',
        rewards: [
            { player: 'carlitos', points: 20, reason: 'Victoria' },
            { player: 'ana', points: 5, reason: 'Participación' }
        ]
    };

    try {
        awardActivity({ emit() {} }, payload, db);
        awardActivity({ emit() {} }, payload, db); // repetición: ni puntos ni avisos

        const [toCarlos] = carlos.notifications();
        assert.equal(carlos.notifications().length, 1);
        assert.equal(toCarlos.scope, 'general');
        assert.equal(toCarlos.summary, '+20 pts');
        assert.match(toCarlos.description, /Tabú/);
        assert.match(toCarlos.description, /Victoria/);

        assert.equal(ana.notifications().length, 1);
        assert.equal(ana.notifications()[0].summary, '+5 pts');
    } finally {
        setDefaultNotificationCenter(null);
    }
});

test('notifyPointsAwarded ignora cargos y apuntes sin identificador', () => {
    const calls = [];
    const center = { publishGeneral: input => { calls.push(input); return input; } };
    assert.equal(notifyPointsAwarded(center, { entry: { id: 'x', points: -2, player: 'a' } }), null);
    assert.equal(notifyPointsAwarded(center, { entry: { points: 5, player: 'a' } }), null);
    assert.equal(notifyPointsAwarded(null, { entry: { id: 'x', points: 5, player: 'a' } }), null);
    notifyPointsAwarded(center, { entry: { id: 'x', points: 1, player: 'a' } });
    assert.equal(calls[0].summary, '+1 pts');
    assert.equal(calls[0].id, 'points:x');
});

// --- Guerra 7 y seguridad del cliente --------------------------------------

test('todos los avisos de Guerra 7 cumplen el contrato de tres palabras', () => {
    for (const [event, meta] of Object.entries(NOTIFY_FOR_EVENT)) {
        assert.ok(Core.isValidSummary(meta.summary), event);
        assert.ok(Object.hasOwn(Core.TYPES, meta.type), event);
    }
});

test('Guerra 7 usa el componente global y los ataques tienen id estable por batalla', () => {
    const shown = [];
    const notifier = { show: item => { shown.push(item); return true; } };
    const feedback = createFeedback({ document: null, navigator: {}, notifier });

    feedback.notify([
        { type: 'under_attack', priority: 'alert', message: 'Carlos ataca Eldoria.', battleId: 'b-7' },
        { type: 'province_changed', priority: 'info', message: 'a' },
        { type: 'province_changed', priority: 'info', message: 'b' },
        { type: 'province_changed', priority: 'info', message: 'c' }
    ]);

    assert.equal(shown.length, 2, 'los informativos se agrupan');
    assert.equal(shown[0].summary, '¡Te atacan!');
    assert.equal(shown[0].description, 'Carlos ataca Eldoria.');
    assert.equal(shown[0].scope, 'current');
    assert.equal(shown[0].id, 'g7:under_attack:b-7');
    assert.ok(shown.every(item => Core.validateNotification(item)));
});

test('el renderizado del cliente no usa innerHTML ni inserta HTML', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'arcadeNotify.js'), 'utf8');
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
    assert.match(source, /summary\.textContent = item\.summary/);
    assert.match(source, /body\.textContent = item\.description/);
});

test('el detalle se abre en una ventana centrada que se cierra con la ✕ o tocando fuera', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'arcadeNotify.js'), 'utf8');
    assert.match(source, /const data = queue\.open\(item\.id\);\s*if \(data\) openDialog\(data\);/);
    assert.match(source, /if \(event\.target === overlay\) closeDialog\(\);/);
    assert.match(source, /close\.addEventListener\('click', closeDialog\)/);
    assert.match(source, /setAttribute\('aria-modal', 'true'\)/);
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'arcade-notify.css'), 'utf8');
    assert.match(css, /\.arcade-notify-overlay \{[^}]*position: fixed;[^}]*align-items: center;[^}]*justify-content: center;/);
    assert.match(css, /\.arcade-notify-close \{[^}]*top: 10px;[^}]*right: 10px;/);
});

test('los resúmenes del servidor y de los juegos tienen como máximo tres palabras', () => {
    const files = ['server.js', 'games/contexto.js', 'games/sudoku.js', 'lib/arcadeNotifications.js', 'public/js/guerra7-feedback.js'];
    for (const file of files) {
        const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
        for (const match of source.matchAll(/summary:\s*(?:summary \|\| )?(['`])((?:(?!\1).)*)\1/g)) {
            // Las plantillas se prueban con un número cualquiera.
            const sample = match[2].replace(/\$\{[^}]+\}/g, '20');
            if (!sample) continue;
            assert.ok(Core.isValidSummary(sample), `${file}: «${match[2]}»`);
        }
    }
});

test('los avisos entran en el widget con destello', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'arcadeNotify.js'), 'utf8');
    assert.match(source, /\(isNew \? ' is-entering' : ''\)/);
    assert.match(source, /if \(isNew\) flash\(meta\.tone\);/);
    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'arcade-notify.css'), 'utf8');
    assert.match(css, /\.arcade-notify\.is-entering::after/);
    assert.match(css, /\.arcade-notify-flash::before/);
});

test('las vistas cargan el núcleo antes del componente y la hoja de estilos', () => {
    const scripts = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', 'scripts.ejs'), 'utf8');
    const head = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', 'head.ejs'), 'utf8');
    const order = ['main.js', 'arcadeNotifyCore.js', 'arcadeNotify.js', 'guerra7-feedback.js'].map(name => scripts.indexOf(name));
    assert.ok(order.every(index => index >= 0));
    assert.deepEqual([...order].sort((a, b) => a - b), order);
    assert.match(head, /arcade-notify\.css/);

    const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'arcade-notify.css'), 'utf8');
    assert.doesNotMatch(css, /\.arcade-notify-tray\s*\{[^}]*position:\s*fixed[^}]*inset/, 'la bandeja no cubre la pantalla');
});

test('bienvenida diaria: «HOLA!» con su texto largo, una vez al día por jugador', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'arcadeNotify.js'), 'utf8');
    assert.match(source, /summary: 'HOLA!',\s*description: "Gracias por jugar un día más a Xarlie's Arcade\."/);
    assert.match(source, /if \(greeted\[player\] === day\) return false;/);
    assert.ok(Core.validateNotification({
        id: 'welcome:2026-12-09:carlos', scope: 'general', type: 'welcome',
        summary: 'HOLA!', description: "Gracias por jugar un día más a Xarlie's Arcade."
    }));
});
