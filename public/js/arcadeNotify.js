'use strict';

// Xarlie's Arcade · notificaciones globales en el widget flotante.
//
// - Escucha 'arcade:notification' (avisos generales que decide el servidor)
//   y expone window.ArcadeNotify.show() para avisos de partida que un juego
//   ya ha recibido del servidor (p. ej. Guerra 7).
// - El resumen (máx. 3 palabras) se ve 5 s dentro del widget y entra con un
//   destello; al pulsarlo se abre el detalle en una ventana centrada.
// - La lógica de cola, tiempos y deduplicación está en arcadeNotifyCore.js;
//   aquí solo se pinta. Todo el texto se escribe con textContent.
// - Las bandejas no bloquean el juego: solo sus tarjetas reciben toques.

(function (root) {
    const Core = root.ArcadeNotifyCore;
    if (!Core || !root.document) return;

    const doc = root.document;
    const SEEN_KEY = 'arcade.notify.seen';
    const ACK_EVENT = 'arcade:notificationAck';

    function readSeen() {
        try {
            const parsed = JSON.parse(root.sessionStorage?.getItem(SEEN_KEY) || '[]');
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    function writeSeen(ids) {
        try {
            root.sessionStorage?.setItem(SEEN_KEY, JSON.stringify(ids.slice(-200)));
        } catch (_) {
            // Sin almacenamiento: la deduplicación dura lo que la pestaña.
        }
    }

    let tray = null;

    function ensureTray() {
        if (tray && tray.isConnected) return tray;

        tray = doc.createElement('div');
        tray.id = 'arcadeNotifyTray';
        tray.className = 'arcade-notify-tray';
        tray.setAttribute('aria-live', 'polite');
        tray.setAttribute('aria-label', 'Notificaciones');

        // Los toques en la bandeja no deben arrastrar el widget ni abrir el perfil.
        for (const type of ['pointerdown', 'touchstart', 'mousedown', 'click']) {
            tray.addEventListener(type, event => event.stopPropagation(), { passive: true });
        }

        placeTray();
        return tray;
    }

    // Dentro del widget flotante si está visible; si una pantalla lo oculta
    // (p. ej. Mus), en una bandeja fija con la misma apariencia.
    function placeTray() {
        if (!tray) return;
        const widget = doc.getElementById('floatingUserWidget');
        const widgetVisible = widget &&
            !widget.classList.contains('hidden') &&
            root.getComputedStyle(widget).display !== 'none';

        const parent = widgetVisible ? widget : doc.body;
        if (tray.parentNode !== parent) parent.appendChild(tray);
        tray.classList.toggle('is-standalone', !widgetVisible);

        // Mientras hay aviso, sustituye al nombre, rango y monigote del widget
        // sin cambiar su tamaño (el contenido se oculta pero ocupa su sitio).
        if (widget) widget.classList.toggle('has-notification', widgetVisible && !tray.hidden);
    }

    // Velocidad del texto (perfil → Ajustes, public/js/settings.js).
    function notifyTiming() {
        const timing = root.ArcadeSettings?.notifyTiming?.();
        return timing && timing.ms > 0 ? timing : { ms: Core.COMPACT_MS, pxPerSecond: 25 };
    }

    // Si el resumen no cabe en el widget, se desliza lentamente (≈ 25 px/s)
    // para leerlo entero dentro de sus cinco segundos.
    function fitSummary(chip) {
        const viewport = chip.querySelector('.arcade-notify-text');
        const text = chip.querySelector('.arcade-notify-summary');
        if (!viewport || !text) return;
        const overflow = text.scrollWidth - viewport.clientWidth;
        if (overflow > 2) {
            text.style.setProperty('--notify-scroll', `${-overflow}px`);
            const timing = notifyTiming();
            text.style.animationDuration = `${Math.max(2, Math.min(timing.ms / 1000, overflow / timing.pxPerSecond + 1.5))}s`;
            text.classList.add('is-scrolling');
        }
    }

    // Destello del widget (o de la bandeja suelta) al llegar un aviso.
    let flashTimer = null;
    function flash(tone) {
        const target = tray?.classList.contains('is-standalone')
            ? tray
            : doc.getElementById('floatingUserWidget');
        if (!target) return;
        target.classList.remove('arcade-notify-flash');
        // Fuerza el reinicio de la animación si llegan dos seguidos.
        void target.offsetWidth;
        target.style.setProperty('--notify-flash', TONE_COLORS[tone] || TONE_COLORS.blue);
        target.classList.add('arcade-notify-flash');
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => target.classList.remove('arcade-notify-flash'), 1100);
    }

    const TONE_COLORS = {
        gold: '#f59e0b',
        violet: '#8b5cf6',
        red: '#ef4444',
        green: '#16a34a',
        blue: '#3b82f6'
    };

    // Resúmenes ya pintados: solo los nuevos entran con destello.
    const rendered = new Set();

    function renderChip(item) {
        const meta = Core.TYPES[item.type] || Core.TYPES.info;
        const isNew = !rendered.has(item.id);

        const chip = doc.createElement('button');
        chip.type = 'button';
        chip.className = `arcade-notify arcade-notify-${meta.tone} arcade-notify-${item.scope}` +
            (isNew ? ' is-entering' : '');
        chip.dataset.id = item.id;
        chip.setAttribute('role', item.type === 'attack' || item.type === 'loss' ? 'alert' : 'status');
        chip.setAttribute('aria-haspopup', 'dialog');
        chip.title = 'Pulsa para ver el detalle';

        const icon = doc.createElement('span');
        icon.className = 'arcade-notify-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = meta.icon;

        const summary = doc.createElement('span');
        summary.className = 'arcade-notify-summary';
        summary.textContent = item.summary;

        const textBox = doc.createElement('span');
        textBox.className = 'arcade-notify-text';
        textBox.appendChild(summary);

        const bar = doc.createElement('span');
        bar.className = 'arcade-notify-timer';
        bar.style.animationDuration = `${notifyTiming().ms}ms`;
        // La barra continúa donde iba aunque la bandeja se vuelva a pintar.
        bar.style.animationDelay = `-${Math.max(0, Date.now() - (item.shownAt || Date.now()))}ms`;

        chip.append(icon, textBox, bar);
        chip.addEventListener('click', () => {
            const data = queue.open(item.id);
            if (data) openDialog(data);
        });

        if (isNew) flash(meta.tone);
        return chip;
    }

    function render(state) {
        const container = ensureTray();
        placeTray();

        const ids = new Set(state.visible.map(item => item.id));
        const chips = state.visible.map(renderChip);
        for (const id of [...rendered]) if (!ids.has(id)) rendered.delete(id);
        for (const id of ids) rendered.add(id);

        if (state.waiting > 0) {
            const more = doc.createElement('div');
            more.className = 'arcade-notify-more';
            more.textContent = `+${state.waiting}`;
            more.title = `${state.waiting} en espera`;
            chips.push(more);
        }
        container.replaceChildren(...chips);
        container.hidden = chips.length === 0;
        placeTray();
        container.querySelectorAll('.arcade-notify').forEach(fitSummary);
    }

    // Ventana centrada con el detalle. Se cierra con la ✕ (arriba a la
    // derecha), tocando fuera del cuadro o con Escape.
    let dialog = null;
    let lastFocus = null;

    function closeDialog() {
        if (!dialog) return;
        dialog.remove();
        dialog = null;
        doc.removeEventListener('keydown', onDialogKey, true);
        if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
        lastFocus = null;
    }

    function onDialogKey(event) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            closeDialog();
        }
    }

    function openDialog(item) {
        closeDialog();
        const meta = Core.TYPES[item.type] || Core.TYPES.info;
        lastFocus = doc.activeElement;

        const overlay = doc.createElement('div');
        overlay.id = 'arcadeNotifyDialog';
        overlay.className = 'arcade-notify-overlay';
        overlay.addEventListener('click', event => {
            if (event.target === overlay) closeDialog();
        });

        const box = doc.createElement('div');
        box.className = `arcade-notify-dialog arcade-notify-${meta.tone}`;
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
        box.setAttribute('aria-labelledby', 'arcadeNotifyDialogTitle');

        const close = doc.createElement('button');
        close.type = 'button';
        close.className = 'arcade-notify-close';
        close.setAttribute('aria-label', 'Cerrar notificación');
        close.textContent = '✕';
        close.addEventListener('click', closeDialog);

        const head = doc.createElement('div');
        head.className = 'arcade-notify-dialog-head';

        const icon = doc.createElement('span');
        icon.className = 'arcade-notify-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = meta.icon;

        const title = doc.createElement('strong');
        title.id = 'arcadeNotifyDialogTitle';
        title.className = 'arcade-notify-summary';
        title.textContent = item.summary;

        head.append(icon, title);

        const body = doc.createElement('p');
        body.className = 'arcade-notify-body';
        body.textContent = item.description;

        box.append(close, head, body);
        overlay.appendChild(box);
        doc.body.appendChild(overlay);
        dialog = overlay;
        doc.addEventListener('keydown', onDialogKey, true);
        close.focus?.();
    }

    const queue = Core.createNotifyQueue({
        // En el widget cabe un aviso: el resto espera su turno.
        maxVisible: 1,
        compactMs: () => notifyTiming().ms,
        seenIds: readSeen(),
        onChange: state => {
            render(state);
            writeSeen(queue.seenIds());
        },
        onInvalid: error => console.warn('[ArcadeNotify]', error.message)
    });

    function show(input) {
        return queue.push(input);
    }

    const pendingAcks = new Set();
    let ackTimer = null;

    function acknowledge(id) {
        const socket = root.socket;
        if (!socket || typeof socket.emit !== 'function') return;
        pendingAcks.add(id);
        clearTimeout(ackTimer);
        ackTimer = setTimeout(() => {
            socket.emit(ACK_EVENT, { ids: [...pendingAcks] });
            pendingAcks.clear();
        }, 400);
    }

    function bindSocket() {
        const socket = root.socket;
        if (!socket || typeof socket.on !== 'function') return false;

        socket.on('arcade:notification', payload => {
            const id = payload && typeof payload.id === 'string' ? payload.id : '';
            if (!id) return;
            // Se confirma aunque ya se hubiera mostrado (otra pestaña, reconexión).
            if (payload.scope === 'general') acknowledge(id);
            show(payload);
        });
        return true;
    }

    // Bienvenida diaria: una vez al día por jugador en este navegador (día
    // local; el jugador es el nombre con el que juega, o «invitado»).
    const WELCOME_KEY = 'arcade.notify.welcome';
    const WELCOME = Object.freeze({
        summary: 'HOLA!',
        description: "Gracias por jugar un día más a Xarlie's Arcade."
    });

    function localDay(date = new Date()) {
        const pad = value => String(value).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    }

    function welcomePlayer() {
        const name = String(root.app?.myPlayerName || '').trim().toLowerCase();
        return name || 'invitado';
    }

    function showDailyWelcome(date = new Date()) {
        const day = localDay(date);
        const player = welcomePlayer();
        let greeted = {};
        try {
            greeted = JSON.parse(root.localStorage?.getItem(WELCOME_KEY) || '{}') || {};
        } catch (_) {
            greeted = {};
        }
        if (greeted[player] === day) return false;

        const shown = show({
            id: `welcome:${day}:${player}`.replace(/[^A-Za-z0-9:._-]/g, '_').slice(0, 120),
            scope: 'general',
            type: 'welcome',
            summary: WELCOME.summary,
            description: WELCOME.description
        });

        // Solo se guardan los saludos de hoy (no crece con el tiempo).
        const next = {};
        for (const [key, value] of Object.entries(greeted)) if (value === day) next[key] = value;
        next[player] = day;
        try {
            root.localStorage?.setItem(WELCOME_KEY, JSON.stringify(next));
        } catch (_) {
            // Sin almacenamiento: puede volver a saludar en la próxima visita.
        }
        return shown;
    }

    // Tras cargar, con margen para que el widget esté listo; si se está
    // restaurando la sesión, espera al nombre (hasta 4 s) para saludar al
    // jugador y no a «invitado».
    function scheduleWelcome() {
        const started = Date.now();
        const attempt = () => {
            const named = Boolean(String(root.app?.myPlayerName || '').trim());
            if (named || Date.now() - started >= 4000) showDailyWelcome();
            else setTimeout(attempt, 500);
        };
        setTimeout(attempt, 1500);
    }

    root.ArcadeNotify = { show, queue, placeTray, openDialog, closeDialog, showDailyWelcome, WELCOME };

    if (!bindSocket()) {
        root.addEventListener?.('DOMContentLoaded', bindSocket, { once: true });
    }
    root.addEventListener?.('resize', placeTray);

    if (doc.readyState === 'loading') {
        root.addEventListener?.('DOMContentLoaded', scheduleWelcome, { once: true });
    } else {
        scheduleWelcome();
    }
})(typeof window !== 'undefined' ? window : globalThis);
