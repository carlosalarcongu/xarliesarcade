// public/js/friends.js
// Amigos: la píldora del hub abre los amigos en línea; la ficha propia
// (tu monigote) tiene el gestor completo (buscador, solicitudes y lista por
// puntos con última sala y última conexión); la ficha de cualquier otro
// jugador ofrece «Solicitar amistad». También da los nombres de amigos para
// resaltar sus salas. Todo el texto de
// usuario se escribe con textContent; el servidor (lib/friends.js) decide.

(function () {
    'use strict';

    const DARK_CARD_STYLES = new Set(['casino', 'espacial', 'medieval', 'arcade', 'sakura', 'diamante']);

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function button(label, className, onClick) {
        const b = el('button', 'fr-btn ' + (className || ''), label);
        b.type = 'button';
        b.addEventListener('click', (ev) => { ev.stopPropagation(); onClick(b); });
        return b;
    }

    function emit(event, payload) {
        return new Promise((resolve) => {
            if (!window.socket || !window.socket.connected) return resolve({ success: false, error: 'Sin conexión.' });
            const timer = setTimeout(() => resolve({ success: false, error: 'Sin respuesta del servidor.' }), 10000);
            window.socket.emit(event, payload || {}, (res) => { clearTimeout(timer); resolve(res || { success: false }); });
        });
    }

    function lastSeenText(friend) {
        if (friend.online) return '🟢 En línea';
        if (!friend.lastSeenAt) return 'Sin conexiones registradas';
        const seen = new Date(friend.lastSeenAt);
        if (Number.isNaN(seen.getTime())) return '';
        const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const days = Math.round((startOfDay(new Date()) - startOfDay(seen)) / 86400000);
        if (days <= 0) return 'Última conexión: hoy';
        if (days === 1) return 'Última conexión: ayer';
        if (days < 7) return `Última conexión: hace ${days} días`;
        return 'Última conexión: ' + seen.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
    }

    const friends = {
        data: { friends: [], incoming: [], outgoing: [] },
        names: new Set(),
        loadedAt: 0,
        loading: null,
        searchTimer: null,

        isLoggedIn: () => Boolean(window.app && app.isAuthenticatedUser),

        refresh: () => {
            if (!friends.isLoggedIn()) {
                friends.data = { friends: [], incoming: [], outgoing: [] };
                friends.names = new Set();
                friends.updateBadge();
                return Promise.resolve(null);
            }
            if (friends.loading) return friends.loading;
            friends.loading = emit('friends:list').then((res) => {
                friends.loading = null;
                if (!res || !res.success) return null;
                friends.data = { friends: res.friends || [], incoming: res.incoming || [], outgoing: res.outgoing || [] };
                friends.names = new Set(friends.data.friends.map(f => String(f.name).toLowerCase()));
                friends.loadedAt = Date.now();
                friends.updateBadge();
                friends.render();
                if (typeof window.renderGameActiveRooms === 'function') window.renderGameActiveRooms();
                return res;
            });
            return friends.loading;
        },

        // Para los listados de salas: carga la lista si hace falta (máx. 1/min).
        ensureLoaded: () => {
            if (friends.isLoggedIn() && Date.now() - friends.loadedAt > 60000) friends.refresh();
        },

        isFriend: (name) => friends.names.has(String(name || '').trim().toLowerCase()),

        // Clase y tono de la tarjeta de perfil del amigo (para su sala).
        cardStyleOf: (name) => {
            const api = window.UserAvatar;
            const cls = api && typeof api.getProfileCardClass === 'function' ? api.getProfileCardClass(name) : 'ua-card-clasica';
            const style = String(cls).replace(/^ua-card-/, '');
            return { className: cls, dark: DARK_CARD_STYLES.has(style) };
        },

        updateBadge: () => {
            const badge = document.getElementById('hubFriendsBadge');
            if (!badge) return;
            const count = friends.data.incoming.length;
            badge.textContent = count ? String(count) : '';
            badge.classList.toggle('hidden', !count);
            const online = document.getElementById('hubFriendsOnline');
            if (online) {
                const n = friends.data.friends.filter(f => f.online).length;
                online.textContent = n ? `· ${n}` : '';
                online.classList.toggle('hidden', !n);
            }
        },

        isMe: (name) => Boolean(window.app && app.myPlayerName) &&
            String(name || '').trim().toLowerCase() === String(app.myPlayerName).trim().toLowerCase(),

        // --- Ventana -----------------------------------------------------------

        ensureModal: () => {
            let modal = document.getElementById('friendsModal');
            if (modal) return modal;
            modal = el('div', 'modal-overlay hidden fr-modal');
            modal.id = 'friendsModal';
            modal.addEventListener('click', (ev) => { if (ev.target === modal) friends.close(); });

            const card = el('div', 'fr-card');
            card.setAttribute('role', 'dialog');
            card.setAttribute('aria-labelledby', 'friendsTitle');
            const close = button('✕', 'fr-close', () => friends.close());
            close.setAttribute('aria-label', 'Cerrar');
            const title = el('h2', 'fr-title', '👥 Amigos en línea');
            title.id = 'friendsTitle';
            const body = el('div', 'fr-body');
            body.id = 'friendsBody';

            card.append(close, title, body);
            modal.appendChild(card);
            document.body.appendChild(modal);
            return modal;
        },

        open: () => {
            const modal = friends.ensureModal();
            modal.classList.remove('hidden');
            friends.render();
            friends.refresh();
        },

        // La lista completa vive en la ficha propia.
        openMine: () => {
            friends.close();
            if (window.app && app.myPlayerName && typeof app.openPlayerProfile === 'function') {
                app.openPlayerProfile(app.myPlayerName);
            }
        },

        close: () => document.getElementById('friendsModal')?.classList.add('hidden'),

        section: (titleText) => {
            const box = el('div', 'fr-section');
            box.appendChild(el('h3', 'fr-section-title', titleText));
            return box;
        },

        personRow: (name, detail, actions) => {
            const row = el('div', 'fr-row');
            const avatar = el('span', 'fr-avatar');
            avatar.dataset.avatarUser = name;
            if (window.UserAvatar && typeof window.UserAvatar.render === 'function') {
                avatar.innerHTML = window.UserAvatar.render(name, 34); // genera y escapa el SVG
            } else {
                avatar.textContent = '👤';
            }
            const info = el('div', 'fr-info');
            info.appendChild(el('div', 'fr-name', name));
            if (detail) info.appendChild(el('div', 'fr-detail', detail));
            const buttons = el('div', 'fr-actions');
            actions.forEach(a => buttons.appendChild(a));
            row.append(avatar, info, buttons);
            return row;
        },

        detailOf: (f, withSeen) => [withSeen ? lastSeenText(f) : '', f.lastRoomLabel ? `Última sala: ${f.lastRoomLabel}` : '']
            .filter(Boolean).join(' · '),

        friendList: (rows, withSeen, emptyText) => {
            const list = el('div', 'fr-list');
            if (rows.length && window.ArcadeRankingCards) {
                const byName = new Map(rows.map(f => [f.name, f]));
                window.ArcadeRankingCards.render(list, rows.map(f => ({ name: f.name, pts: f.points })), {
                    unit: 'xarcoins',
                    detail: (row) => friends.detailOf(byName.get(row.name) || {}, withSeen)
                });
            } else {
                list.appendChild(el('p', 'fr-empty', emptyText));
            }
            return list;
        },

        incomingSection: () => {
            const { incoming } = friends.data;
            if (!incoming.length) return null;
            const box = friends.section(`📩 Solicitudes recibidas (${incoming.length})`);
            incoming.forEach(r => box.appendChild(friends.personRow(r.name, 'Quiere ser tu amigo', [
                button('Aceptar', 'is-primary', () => friends.respond(r.name, true)),
                button('Rechazar', 'is-muted', () => friends.respond(r.name, false))
            ])));
            return box;
        },

        render: () => {
            friends.renderOnlineModal();
            friends.renderManager();
        },

        // Ventana del hub: solo los amigos conectados (y solicitudes pendientes).
        renderOnlineModal: () => {
            const body = document.getElementById('friendsBody');
            if (!body) return;
            if (!friends.isLoggedIn()) {
                body.replaceChildren(el('p', 'fr-empty', 'Inicia sesión con tu cuenta para añadir amigos.'));
                return;
            }
            const parts = [];
            const online = friends.data.friends.filter(f => f.online);
            const box = friends.section(`🟢 Conectados (${online.length} de ${friends.data.friends.length})`);
            box.appendChild(friends.friendList(online, false,
                friends.data.friends.length ? 'Ninguno de tus amigos está conectado ahora.' : 'Aún no tienes amigos. Toca el monigote de alguien para pedirle amistad.'));
            parts.push(box);
            const pending = friends.data.incoming.length;
            parts.push(button(pending
                ? `📋 Ver todos mis amigos · ${pending} solicitud${pending === 1 ? '' : 'es'}`
                : '📋 Ver todos mis amigos', 'is-wide', () => friends.openMine()));
            body.replaceChildren(...parts);
        },

        // Ficha propia: buscador, solicitudes y lista completa.
        renderManager: () => {
            const box = document.getElementById('playerProfileFriendBox');
            if (!box || !friends.isMe(friends.profileTarget)) return;
            let manager = box.querySelector('.fr-manager');
            if (!manager) {
                manager = el('div', 'fr-manager');
                manager.appendChild(el('h3', 'fr-title', '👥 Mis amigos'));
                manager.appendChild(el('p', 'fr-hint', 'Cada amistad nueva: +20 & para los dos.'));
                const input = el('input', 'fr-search-input');
                input.id = 'friendsSearchInput';
                input.type = 'search';
                input.placeholder = 'Buscar usuario...';
                input.autocomplete = 'off';
                input.maxLength = 32;
                input.addEventListener('input', () => {
                    clearTimeout(friends.searchTimer);
                    friends.searchTimer = setTimeout(() => friends.search(input.value), 250);
                });
                const results = el('div', 'fr-results');
                results.id = 'friendsSearchResults';
                const lists = el('div', 'fr-body');
                lists.id = 'friendsManagerLists';
                manager.append(input, results, lists);
                // Dentro de la ficha el clic global en monigotes está desactivado:
                // aquí abre la ficha del amigo.
                manager.addEventListener('click', (ev) => {
                    const t = ev.target && ev.target.closest ? ev.target.closest('[data-avatar-user]') : null;
                    const user = t && t.getAttribute('data-avatar-user');
                    if (user && !friends.isMe(user) && typeof app.openPlayerProfile === 'function') app.openPlayerProfile(user);
                });
                box.replaceChildren(manager);
            }
            const lists = manager.querySelector('#friendsManagerLists');
            const parts = [];
            const listBox = friends.section(`⭐ Todos (${friends.data.friends.length})`);
            listBox.appendChild(friends.friendList(friends.data.friends, true,
                'Aún no tienes amigos. Búscalos arriba o toca el monigote de alguien.'));
            parts.push(listBox);
            const incoming = friends.incomingSection();
            if (incoming) parts.push(incoming);
            const { outgoing } = friends.data;
            if (outgoing.length) {
                const sent = friends.section(`📤 Solicitudes enviadas (${outgoing.length})`);
                outgoing.forEach(r => sent.appendChild(friends.personRow(r.name, 'Pendiente de respuesta', [])));
                parts.push(sent);
            }
            lists.replaceChildren(...parts);
        },

        // --- Acciones --------------------------------------------------------

        sentButton: () => {
            const b = el('button', 'fr-btn is-sent', 'Solicitud de amistad enviada');
            b.type = 'button';
            b.disabled = true;
            return b;
        },

        // inProfile: en tu ficha (donde se aceptan las solicitudes).
        actionsFor: (name, status, inProfile) => {
            switch (status) {
                case 'friends': return [el('span', 'fr-tag', '✓ Amigos')];
                case 'outgoing':
                case 'sent': return [friends.sentButton()];
                case 'incoming': return inProfile
                    ? [
                        button('Aceptar', 'is-primary', () => friends.respond(name, true)),
                        button('Rechazar', 'is-muted', () => friends.respond(name, false))
                    ]
                    : [el('span', 'fr-tag', '📩 Te ha pedido amistad'),
                        button('Ver en mi perfil', 'is-muted', () => friends.openMine())];
                case 'none': return [friends.requestButton(name)];
                default: return [];
            }
        },

        // Se cambia al momento para que no se pueda pulsar dos veces.
        requestButton: (name) => button('➕ Solicitar amistad', 'is-primary', (b) => {
            if (b.disabled) return;
            b.disabled = true;
            b.textContent = 'Solicitud de amistad enviada';
            b.className = 'fr-btn is-sent';
            friends.request(name);
        }),

        search: async (query) => {
            const results = document.getElementById('friendsSearchResults');
            if (!results) return;
            const q = String(query || '').trim();
            if (q.length < 2) { results.replaceChildren(); return; }
            const res = await emit('friends:search', { query: q });
            if (document.getElementById('friendsSearchInput')?.value.trim() !== q) return;
            if (!res.success) { results.replaceChildren(el('p', 'fr-empty', res.error || 'No se pudo buscar.')); return; }
            if (!res.results.length) { results.replaceChildren(el('p', 'fr-empty', 'Ningún usuario coincide.')); return; }
            results.replaceChildren(...res.results.map(r => friends.personRow(r.name, '', friends.actionsFor(r.name, r.status, true))));
        },

        after: (res) => {
            if (!res.success && res.status !== 'outgoing' && res.status !== 'sent') {
                window.ArcadeNotify?.show?.({
                    id: 'friends-err:' + Date.now().toString(36), scope: 'current', type: 'info',
                    summary: 'Amigos', description: res.error || 'No se pudo completar la acción.'
                });
            }
            friends.refresh();
            const input = document.getElementById('friendsSearchInput');
            if (input && input.value.trim().length >= 2) friends.search(input.value);
            if (!friends.isMe(friends.profileTarget)) friends.refreshProfileBox();
            return res;
        },

        request: async (name) => friends.after(await emit('friends:request', { username: name })),
        respond: async (name, accept) => friends.after(await emit('friends:respond', { username: name, accept: accept === true })),
        remove: async (name) => friends.after(await emit('friends:remove', { username: name })),

        // --- Ficha del jugador (monigote) -------------------------------------

        profileTarget: null,

        decorateProfile: (name) => {
            friends.profileTarget = String(name || '').trim().toLowerCase();
            friends.refreshProfileBox();
        },

        refreshProfileBox: async () => {
            const target = friends.profileTarget;
            const modal = document.getElementById('playerProfileModal');
            const body = document.getElementById('playerProfileBody');
            if (!target || !modal || !body) return;
            let box = document.getElementById('playerProfileFriendBox');
            if (!box) {
                box = el('div', 'fr-profile-box');
                box.id = 'playerProfileFriendBox';
                body.insertAdjacentElement('afterend', box);
            }
            if (!friends.isLoggedIn()) {
                box.replaceChildren(el('p', 'fr-login-hint', 'Inicia sesión con tu cuenta para añadir amigos.'));
                return;
            }
            if (friends.isMe(target)) {
                box.dataset.target = target;
                box.replaceChildren();
                friends.renderManager();
                friends.refresh();
                return;
            }
            // El botón sale en cuanto se abre la tarjeta; la respuesta del
            // servidor lo cambia si ya hay solicitud o amistad.
            // Al refrescar tras pulsar se deja lo que ya hay (evita parpadeo).
            if (box.dataset.target !== target || !box.firstChild || box.querySelector('.fr-manager')) {
                box.replaceChildren(friends.requestButton(target));
            }
            box.dataset.target = target;
            const res = await emit('friends:status', { username: target });
            if (friends.profileTarget !== target || !res.success) return;
            if (res.status === 'self' || res.status === 'unknown') { box.replaceChildren(); return; }
            const actions = res.status === 'friends'
                ? [el('span', 'fr-tag', '✓ Sois amigos'), button('Quitar amigo', 'is-muted', () => {
                    if (window.confirm(`¿Quitar a ${target} de tus amigos?`)) friends.remove(target);
                })]
                : friends.actionsFor(target, res.status, false);
            box.replaceChildren(...actions);
        }
    };

    window.app = window.app || {};
    window.app.friends = friends;

    function attach() {
        if (!window.socket) return setTimeout(attach, 200);
        window.socket.on('friends:changed', () => friends.refresh());
        window.socket.on('connect', () => { friends.loadedAt = 0; });
        // La píldora del hub muestra cuántos amigos hay en línea: carga la
        // lista al iniciar sesión y la vacía al cerrarla.
        setInterval(() => {
            if (friends.isLoggedIn()) { if (!friends.loadedAt) friends.refresh(); }
            else if (friends.loadedAt) { friends.loadedAt = 0; friends.refresh(); }
        }, 3000);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach);
    else attach();
})();
