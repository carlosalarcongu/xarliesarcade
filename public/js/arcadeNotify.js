'use strict';

// Xarlie's Arcade · notificaciones globales en el widget flotante.
//
// - Escucha 'arcade:notification' (avisos generales que decide el servidor)
//   y expone window.ArcadeNotify.show() para avisos de partida que un juego
//   ya ha recibido del servidor (p. ej. Guerra 7).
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

        // Si el widget se ha arrastrado a la mitad inferior, los avisos se
        // abren hacia arriba para no salirse de la pantalla.
        if (widgetVisible) {
            const rect = widget.getBoundingClientRect();
            tray.classList.toggle('opens-up', rect.top > root.innerHeight * 0.55);
        } else {
            tray.classList.remove('opens-up');
        }
    }

    function renderCard(item) {
        const meta = Core.TYPES[item.type] || Core.TYPES.info;

        const card = doc.createElement('div');
        card.className = `arcade-notify arcade-notify-${meta.tone} arcade-notify-${item.scope}` +
            (item.expanded ? ' is-expanded' : '');
        card.dataset.id = item.id;
        card.setAttribute('role', item.type === 'attack' || item.type === 'loss' ? 'alert' : 'status');

        const head = doc.createElement('button');
        head.type = 'button';
        head.className = 'arcade-notify-head';
        head.setAttribute('aria-expanded', String(item.expanded));
        head.title = item.expanded ? '' : 'Pulsa para ver el detalle';

        const icon = doc.createElement('span');
        icon.className = 'arcade-notify-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = meta.icon;

        const summary = doc.createElement('span');
        summary.className = 'arcade-notify-summary';
        summary.textContent = item.summary;

        head.append(icon, summary);
        head.addEventListener('click', () => queue.expand(item.id));
        card.appendChild(head);

        if (item.expanded) {
            const close = doc.createElement('button');
            close.type = 'button';
            close.className = 'arcade-notify-close';
            close.setAttribute('aria-label', 'Cerrar notificación');
            close.textContent = '✕';
            close.addEventListener('click', () => queue.dismiss(item.id));
            card.appendChild(close);

            const body = doc.createElement('p');
            body.className = 'arcade-notify-body';
            body.textContent = item.description;
            card.appendChild(body);
        } else {
            const bar = doc.createElement('span');
            bar.className = 'arcade-notify-timer';
            bar.style.animationDuration = `${Core.COMPACT_MS}ms`;
            // La barra continúa donde iba aunque la bandeja se vuelva a pintar.
            bar.style.animationDelay = `-${Math.max(0, Date.now() - (item.shownAt || Date.now()))}ms`;
            card.appendChild(bar);
        }

        return card;
    }

    function render(state) {
        const container = ensureTray();
        placeTray();

        const cards = state.visible.map(renderCard);
        if (state.waiting > 0) {
            const more = doc.createElement('div');
            more.className = 'arcade-notify-more';
            more.textContent = `+${state.waiting} en espera`;
            cards.push(more);
        }
        container.replaceChildren(...cards);
        container.hidden = cards.length === 0;
    }

    const queue = Core.createNotifyQueue({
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

    root.ArcadeNotify = { show, queue, placeTray };

    if (!bindSocket()) {
        root.addEventListener?.('DOMContentLoaded', bindSocket, { once: true });
    }
    root.addEventListener?.('resize', placeTray);
})(typeof window !== 'undefined' ? window : globalThis);
