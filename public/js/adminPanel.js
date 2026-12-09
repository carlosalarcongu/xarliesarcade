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
        const items = (response.games || []).map(game => {
            const enabled = !disabled.has(game.key);

            const label = doc.createElement('label');
            label.className = 'admin-game-toggle' + (enabled ? '' : ' is-off');

            const text = doc.createElement('span');
            text.textContent = game.label;
            const state = doc.createElement('small');
            state.textContent = enabled ? 'Visible en el hub' : 'Oculto';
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

            label.append(text, input);
            return label;
        });

        list.replaceChildren(...items);
    }

    function loadGames() {
        if (!root.socket) return;
        root.socket.emit('admin:getGameVisibility', renderGames);
    }

    function bind() {
        const container = wrap();
        if (!container) return;
        container.querySelectorAll('[data-admin-go]').forEach(button => {
            button.addEventListener('click', () => showTab(button.dataset.adminGo));
        });
        showTab(currentTab());
    }

    root.app = root.app || {};
    root.app.adminPanel = { showTab, setBadge, loadGames };

    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', bind, { once: true });
    else bind();
})(typeof window !== 'undefined' ? window : globalThis);
