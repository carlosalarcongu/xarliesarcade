'use strict';

// Xarlie's Arcade · panel de administración más sencillo.
//
// - Pestañas: en lugar de una lista larga de secciones desplegables, se ve una
//   sección cada vez (la última abierta se recuerda; por defecto,
//   Aprobaciones). Los contadores de las pestañas avisan de lo pendiente.
// - Juegos visibles: un interruptor por juego. Los cambios los valida el
//   servidor (solo admins verificados) y se aplican al hub de todos.

(function (root) {
    const doc = root.document;
    if (!doc) return;

    const TAB_KEY = 'arcade.admin.tab';
    const DEFAULT_TAB = 'aprobaciones';

    function wrap() {
        return doc.querySelector('#authAdminScreen .admin-panel-wrap');
    }

    function currentTab() {
        try {
            return root.localStorage?.getItem(TAB_KEY) || DEFAULT_TAB;
        } catch (_) {
            return DEFAULT_TAB;
        }
    }

    function showTab(key) {
        const container = wrap();
        if (!container) return;
        const sections = [...container.querySelectorAll('.admin-section[data-admin-tab]')];
        const target = sections.some(section => section.dataset.adminTab === key) ? key : DEFAULT_TAB;

        container.classList.add('is-tabbed');
        for (const section of sections) {
            const active = section.dataset.adminTab === target;
            section.classList.toggle('is-active-tab', active);
            if (active) section.open = true;
        }
        container.querySelectorAll('[data-admin-go]').forEach(button => {
            const active = button.dataset.adminGo === target;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', String(active));
        });

        try {
            root.localStorage?.setItem(TAB_KEY, target);
        } catch (_) {
            // Sin almacenamiento: se vuelve a la pestaña por defecto.
        }
        if (target === 'juegos') loadGames();
        if (target === 'fondo') loadBackground();
    }

    function setBadge(key, count) {
        const badge = doc.querySelector(`[data-admin-badge="${key}"]`);
        if (!badge) return;
        const value = Number(count) || 0;
        badge.textContent = String(value);
        badge.hidden = value <= 0;
    }

    // --- Juegos visibles ---------------------------------------------------

    function renderGames(response) {
        const list = doc.getElementById('adminGameVisibilityList');
        if (!list) return;
        if (!response || !response.success) {
            list.textContent = response?.error || 'No se ha podido cargar la lista de juegos.';
            return;
        }

        const disabled = new Set(response.disabled || []);
        const beta = new Set(response.beta || []);
        const items = (response.games || []).map(game => {
            const enabled = !disabled.has(game.key);
            const isBeta = enabled && beta.has(game.key);

            const label = doc.createElement('label');
            label.className = 'admin-game-toggle' + (enabled ? '' : ' is-off');

            const text = doc.createElement('span');
            text.textContent = game.label;
            const state = doc.createElement('small');
            state.textContent = !enabled ? 'Oculto' : isBeta ? '🧪 Beta: solo Whitelist' : 'Visible en el hub';
            text.appendChild(state);

            const input = doc.createElement('input');
            input.type = 'checkbox';
            input.checked = enabled;
            input.setAttribute('aria-label', `Mostrar ${game.label} en el hub`);
            input.addEventListener('change', () => {
                input.disabled = true;
                root.socket.emit('admin:setGameVisibility', { game: game.key, enabled: input.checked }, reply => {
                    if (!reply || !reply.success) {
                        input.checked = !input.checked;
                        input.disabled = false;
                        root.alert?.(reply?.error || 'No se ha podido guardar.');
                        return;
                    }
                    renderGames(reply);
                });
            });

            // Beta: acceso anticipado solo para Whitelist y Admin.
            const betaBtn = doc.createElement('button');
            betaBtn.type = 'button';
            betaBtn.className = 'admin-game-beta-btn' + (isBeta ? ' is-on' : '');
            betaBtn.textContent = isBeta ? '🧪 Quitar beta' : '🧪 Beta';
            betaBtn.disabled = !enabled;
            betaBtn.title = 'Solo Whitelist y Admin podrán verlo y entrar';
            betaBtn.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                betaBtn.disabled = true;
                root.socket.emit('admin:setGameBeta', { game: game.key, beta: !isBeta }, reply => {
                    if (!reply || !reply.success) {
                        betaBtn.disabled = false;
                        root.alert?.(reply?.error || 'No se ha podido guardar.');
                        return;
                    }
                    renderGames(reply);
                });
            });

            label.append(text, betaBtn, input);
            return label;
        });

        list.replaceChildren(...items);
    }

    function loadGames() {
        if (!root.socket) return;
        root.socket.emit('admin:getGameVisibility', renderGames);
    }

    // +10 pts a todas las cuentas conectadas. Un requestId por pulsación:
    // si no llega respuesta y se vuelve a pulsar, el servidor no paga dos veces.
    let pendingBonusId = null;
    function bonusOnline() {
        const btn = doc.getElementById('ptsBonusOnlineBtn');
        const status = doc.getElementById('ptsBonusOnlineStatus');
        if (!root.socket || (btn && btn.disabled)) return;
        if (!pendingBonusId && !root.confirm?.('¿Dar 10 xarcoins a todas las cuentas conectadas ahora mismo?')) return;
        pendingBonusId = pendingBonusId || (root.crypto?.randomUUID
            ? root.crypto.randomUUID().replace(/-/g, '')
            : Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
        if (btn) btn.disabled = true;
        if (status) status.textContent = 'Repartiendo xarcoins…';
        const sessionToken = root.localStorage?.getItem('arcade_session_token') || root.app?.sessionToken || '';
        root.socket.emit('points:bonusOnline', { requestId: pendingBonusId, sessionToken }, reply => {
            if (btn) btn.disabled = false;
            if (!reply || !reply.success) {
                if (status) status.textContent = reply?.error || 'No se pudieron dar los xarcoins.';
                return;
            }
            pendingBonusId = null;
            if (status) {
                status.textContent = reply.duplicate
                    ? 'Esa bonificación ya estaba hecha.'
                    : (reply.count
                        ? `🎁 +10 & para ${reply.count} ${reply.count === 1 ? 'cuenta' : 'cuentas'}: ${reply.recipients.join(', ')}`
                        : 'No hay ninguna cuenta con sesión iniciada conectada.');
            }
        });
    }

    // --- Fondo de pantalla general -----------------------------------------

    let backgroundPresets = [];
    let backgroundState = null;

    function renderBackground(reply) {
        const grid = doc.getElementById('adminBackgroundGrid');
        const status = doc.getElementById('adminBackgroundStatus');
        if (!grid) return;
        if (!reply || !reply.success) {
            if (status) status.textContent = reply?.error || 'No se ha podido cargar el fondo.';
            return;
        }
        backgroundPresets = reply.presets || backgroundPresets;
        backgroundState = { preset: reply.preset, color: reply.color };
        const colorInput = doc.getElementById('adminBackgroundColor');
        if (colorInput) colorInput.value = reply.color;
        grid.replaceChildren(...backgroundPresets.map(preset => {
            const button = doc.createElement('button');
            button.type = 'button';
            button.className = 'admin-bg-option' + (preset.id === reply.preset ? ' is-active' : '');
            button.setAttribute('aria-pressed', String(preset.id === reply.preset));
            button.textContent = preset.name;
            if (preset.id !== 'default') {
                // Muestra: la misma capa que pinta el fondo.
                button.style.setProperty('--app-bg-color', reply.color);
                button.dataset.preview = preset.id;
            }
            button.addEventListener('click', () => setBackground({ preset: preset.id, color: colorInput?.value || reply.color }));
            return button;
        }));
        if (status) status.textContent = `Fondo actual: ${backgroundPresets.find(p => p.id === reply.preset)?.name || reply.preset}.`;
    }

    function setBackground(data) {
        if (!root.socket) return;
        const status = doc.getElementById('adminBackgroundStatus');
        if (status) status.textContent = 'Guardando…';
        root.socket.emit('admin:setBackground', data, renderBackground);
    }

    function loadBackground() {
        if (!root.socket) return;
        root.socket.emit('admin:getBackground', renderBackground);
    }

    // Aplica el fondo que manda el servidor (al conectar y cuando cambia).
    function applyBackground(state) {
        const html = doc.documentElement;
        if (!state || state.preset === 'default') {
            delete html.dataset.appBg;
            html.style.removeProperty('--app-bg-color');
            return;
        }
        html.dataset.appBg = state.preset;
        html.style.setProperty('--app-bg-color', state.color);
    }

    function listenBackground() {
        if (!root.socket?.on) return;
        root.socket.on('app:background', state => {
            applyBackground(state);
            if (backgroundState && doc.getElementById('adminBackgroundGrid')?.childElementCount) {
                renderBackground({ success: true, ...state });
            }
        });
    }
    listenBackground();

    function bind() {
        const container = wrap();
        if (!container) return;
        container.querySelectorAll('[data-admin-go]').forEach(button => {
            button.addEventListener('click', () => showTab(button.dataset.adminGo));
        });
        doc.getElementById('adminBackgroundColor')?.addEventListener('change', event => {
            setBackground({ preset: 'color', color: event.target.value });
        });
        showTab(currentTab());
    }

    root.app = root.app || {};
    root.app.adminPanel = { showTab, setBadge, loadGames, bonusOnline, loadBackground, applyBackground };

    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', bind, { once: true });
    else bind();
})(typeof window !== 'undefined' ? window : globalThis);
