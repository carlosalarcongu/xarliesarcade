// SUBASTAX · cliente. Recibe el estado del servidor (subastax:state), lo
// pinta con SubastaxView y envía las intenciones del jugador
// (subastax:action). No decide nada: el servidor valida cada subida,
// adjudicación, presupuesto y recompensa. La subasta es abierta: cada
// subida llega a todos al momento.
//
// UNICELULAR: una pantalla para todos. Solo se guarda en local a quién va a
// asignar el anfitrión la carta y por cuánto (hasta adjudicarla).
(function initSubastaxClient() {
    if (typeof window === 'undefined' || typeof socket === 'undefined') return;

    const View = window.SubastaxView;
    const SCREEN_ID = 'subastaxScreen';

    const sx = {
        state: null,
        stepKey: null,
        assignId: null,
        price: 1,
        lastBid: null,
        lastCard: null,
        lastCoins: new Map(),
        spentAnim: {},
        lastScreen: null,
        busy: false,
        cache: new Map()
    };

    const $ = id => document.getElementById(id);
    const avatar = (name, size) => (window.UserAvatar && name ? window.UserAvatar.render(name, size) : '');

    function isActive() {
        return window.app && app.currentRoom === 'subastax';
    }

    function vibrate(pattern) {
        try {
            navigator.vibrate?.(pattern);
        } catch (_) {}
    }

    function setHtml(id, html) {
        const el = $(id);
        if (!el) return;
        if (sx.cache.get(id) === html) return;
        sx.cache.set(id, html);
        el.innerHTML = html;
        el.classList.toggle('hidden', !html);
    }

    // Borra la pantalla y su copia en memoria (paso del móvil).
    function wipe() {
        sx.cache.clear();
        for (const id of ['subastaxTop', 'subastaxMain']) {
            const el = $(id);
            if (el) el.innerHTML = '';
        }
    }

    function toast(message, kind = 'info') {
        const box = $('subastaxToasts');
        if (!box) return;
        const item = document.createElement('div');
        item.className = `sx-toast sx-toast--${kind}`;
        item.textContent = message;
        box.appendChild(item);
        while (box.children.length > 3) box.firstChild.remove();
        setTimeout(() => item.remove(), 3800);
    }

    function act(type, payload = {}) {
        return new Promise(resolve => {
            socket.emit('subastax:action', { ...payload, type }, response => {
                if (response && response.ok === false && response.error) toast(response.error, 'error');
                resolve(response || { ok: false });
            });
        });
    }

    // Cada fase de cada subasta empieza de cero en local.
    function syncStep(state) {
        const game = state.game;
        const key = game ? `${state.roomId}:${game.auction?.number}:${game.phase}` : `${state.roomId}:lobby`;
        if (key === sx.stepKey) return;
        sx.stepKey = key;
        sx.assignId = null;
        sx.price = 1;
        wipe();
    }

    // Animación de monedas: cuánto ha bajado cada atril desde el último estado.
    function trackCoins(state) {
        sx.spentAnim = {};
        for (const player of state.game?.players || []) {
            const before = sx.lastCoins.get(player.id);
            if (before !== undefined && player.coins < before) sx.spentAnim[player.id] = before - player.coins;
            sx.lastCoins.set(player.id, player.coins);
        }
        if (!state.game) sx.lastCoins.clear();
    }

    function local() {
        return { assignId: sx.assignId, price: sx.price };
    }

    function render() {
        const state = sx.state;
        if (!state) return;
        syncStep(state);
        const screen = View.screenOf(state);
        const root = $(SCREEN_ID);
        if (root) root.dataset.screen = screen;

        setHtml('subastaxRoomTag', state.roomId ? `Sala <strong>${View.escapeHtml(state.roomId)}</strong>` : '');
        const cardId = state.game?.auction?.card?.id || null;
        const fresh = Boolean(cardId && cardId !== sx.lastCard);
        // Pulso del marcador cuando cambia la puja.
        const bidKey = state.game?.auction ? `${cardId}:${state.game.auction.highBid}:${state.game.auction.leaderId}` : null;
        const bump = Boolean(bidKey && sx.lastBid && bidKey !== sx.lastBid && state.game.auction.leaderId);
        if (bump) vibrate(15);
        sx.lastBid = bidKey;
        const opts = { avatar, local: local(), fresh, bump, spentAnim: sx.spentAnim };

        let main = '';
        switch (screen) {
            case 'lobby': main = View.renderLobby(state, opts); break;
            case 'table': main = View.renderTable(state, opts); break;
            case 'final': main = View.renderFinal(state, opts); break;
            default: main = '<p class="sx-help">Cargando…</p>';
        }
        setHtml('subastaxMain', main);
        if (screen === 'table') sx.lastCard = cardId;
        announce(screen, fresh);
    }

    function announce(screen, fresh) {
        if (fresh) vibrate(40);
        if (screen === sx.lastScreen) return;
        sx.lastScreen = screen;
        if (screen === 'final') vibrate([100, 80, 200]);
        if (screen !== 'lobby') window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    async function send(type, payload) {
        if (sx.busy) return { ok: false };
        sx.busy = true;
        try {
            return await act(type, payload);
        } finally {
            sx.busy = false;
        }
    }

    async function onClick(event) {
        const button = event.target.closest('[data-sx-action]');
        if (!button || button.disabled || !$(SCREEN_ID)?.contains(button)) return;
        const state = sx.state;
        if (!state) return;
        const action = button.dataset.sxAction;

        switch (action) {
            case 'settings': {
                const key = button.dataset.key;
                const value = key === 'auctions' ? Number(button.dataset.value) : button.dataset.value;
                send('settings', { settings: { [key]: value } });
                return;
            }
            case 'removeLocal':
                send('removeLocal', { playerId: button.dataset.player });
                return;
            case 'kick':
                if (confirm('¿Expulsar a este jugador?')) send('kick', { playerId: button.dataset.player });
                return;
            case 'start':
            case 'close':
            case 'next':
            case 'rematch':
                send(action);
                return;
            // Subir la puja: se manda la puja que se veía para no subir de
            // más si otro ha pujado justo antes.
            case 'raise': {
                const step = Number(button.dataset.step);
                const expected = Number(button.dataset.expected);
                const reply = await act('raise', { step, expected });
                if (reply.ok) vibrate(20);
                return;
            }
            // --- UNICELULAR ---
            case 'pickWinner':
                sx.assignId = button.dataset.player;
                sx.price = 1;
                render();
                return;
            case 'priceStep': {
                const player = state.game?.players.find(item => item.id === sx.assignId);
                if (!player) return;
                sx.price = Math.max(1, Math.min(player.coins, sx.price + Number(button.dataset.step || 0)));
                render();
                return;
            }
            case 'assign': {
                if (!sx.assignId) return;
                const player = state.game?.players.find(item => item.id === sx.assignId);
                if (!player) return;
                const price = Math.max(1, Math.min(player.coins, sx.price));
                if (!confirm(`¿Adjudicar «${state.game.auction.card.name}» a ${player.name} por ${price}?`)) return;
                send('assign', { playerId: sx.assignId, price });
                return;
            }
            case 'assignNone':
                if (confirm('¿Dejar la carta sin adjudicar?')) send('assign', { playerId: null });
                return;
            default:
        }
    }

    function onSubmit(event) {
        const form = event.target.closest?.('[data-sx-form]');
        if (!form) return;
        event.preventDefault();
        const kind = form.dataset.sxForm;
        if (kind === 'free') {
            const settings = { themeId: 'libre', freeLabel: form.elements.freeLabel.value };
            if (form.elements.freeItems) settings.freeItems = form.elements.freeItems.value;
            send('settings', { settings });
        } else if (kind === 'addLocal') {
            const input = form.elements.name;
            const name = input.value.trim();
            if (!name) return;
            send('addLocal', { name }).then(reply => {
                if (reply.ok) {
                    input.value = '';
                    setTimeout(() => document.querySelector(`#${SCREEN_ID} [data-sx-form="addLocal"] input`)?.focus(), 30);
                }
            });
        }
    }

    function init() {
        sx.cache.clear();
        sx.stepKey = null;
        sx.lastScreen = null;
        sx.assignId = null;
        sx.price = 1;
        sx.lastBid = null;
        sx.lastCard = null;
        sx.lastCoins.clear();
        socket.emit('subastax:sync', () => {});
    }

    socket.on('subastax:state', state => {
        if (!isActive() || !state || typeof state !== 'object') return;
        // Mientras se escribe en el lobby (LIBRE, nombres) no se pisa el campo.
        const field = document.activeElement?.closest?.(`#${SCREEN_ID} [data-sx-form]`) ? document.activeElement : null;
        const saved = field ? { form: field.closest('[data-sx-form]').dataset.sxForm, name: field.name, value: field.value } : null;
        sx.state = state;
        trackCoins(state);
        render();
        if (saved && state.phase === 'LOBBY') {
            const again = document.querySelector(`#${SCREEN_ID} [data-sx-form="${saved.form}"] [name="${saved.name}"]`);
            if (again) {
                again.value = saved.value;
                again.focus();
            }
        }
    });

    socket.on('subastax:replaced', payload => {
        if (!isActive()) return;
        alert(payload?.message || 'Tu partida se ha abierto en otra conexión.');
        app.currentRoom = null;
        app.showScreen('hubScreen');
    });

    document.addEventListener('click', event => {
        if (isActive()) onClick(event);
    });
    document.addEventListener('submit', event => {
        if (isActive()) onSubmit(event);
    });
    document.addEventListener('visibilitychange', () => {
        if (isActive() && document.visibilityState === 'visible') socket.emit('subastax:sync', () => {});
    });

    window.app = window.app || {};
    app.subastax = { init, act, render, _state: sx };
})();
