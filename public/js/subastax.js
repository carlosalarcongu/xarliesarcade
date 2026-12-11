// SUBASTAX · cliente. Recibe el estado del servidor (subastax:state), lo
// pinta con SubastaxView y envía las intenciones del jugador
// (subastax:action). No decide nada: el servidor valida pujas, empates,
// adjudicaciones, presupuestos y recompensas.
//
// UNICELULAR: el móvil guarda en memoria solo quién lo tiene y la cantidad
// marcada (hasta confirmar). Al confirmar o cancelar, la pantalla se rehace
// desde cero: en el DOM nunca queda la puja del jugador anterior, y el
// servidor tampoco la devuelve.
(function initSubastaxClient() {
    if (typeof window === 'undefined' || typeof socket === 'undefined') return;

    const View = window.SubastaxView;
    const SCREEN_ID = 'subastaxScreen';

    const sx = {
        state: null,
        stepKey: null,
        amount: 0,
        actingId: null,
        confirmed: false,
        saved: false,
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
        sx.amount = 0;
        sx.actingId = null;
        sx.confirmed = false;
        sx.saved = false;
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
        return { actingId: sx.actingId, saved: sx.saved, confirmed: sx.confirmed, amount: sx.amount };
    }

    function render() {
        const state = sx.state;
        if (!state) return;
        syncStep(state);
        const screen = View.screenOf(state, local());
        const root = $(SCREEN_ID);
        if (root) root.dataset.screen = screen;

        setHtml('subastaxRoomTag', state.roomId ? `Sala <strong>${View.escapeHtml(state.roomId)}</strong>` : '');
        const cardId = state.game?.auction?.card?.id || null;
        const fresh = Boolean(cardId && cardId !== sx.lastCard);
        const opts = { avatar, local: local(), fresh, spentAnim: sx.spentAnim };

        let main = '';
        switch (screen) {
            case 'lobby': main = View.renderLobby(state, opts); break;
            case 'table': main = View.renderTable(state, opts); break;
            case 'uni-bid': main = View.renderUniBid(state, local()); break;
            case 'uni-saved': main = View.renderUniSaved(); break;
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

    function pickerLimits() {
        const box = document.querySelector(`#${SCREEN_ID} .sx-bid`);
        return box ? { max: Number(box.dataset.sxMax) || 0, min: Number(box.dataset.sxMin) || 0 } : { max: 0, min: 0 };
    }

    function setAmount(value) {
        const { max, min } = pickerLimits();
        let next = Math.max(0, Math.min(max, value));
        // En el desempate solo valen 0 (retirarse) o más que la oferta anterior.
        if (min > 0 && next > 0 && next < min) next = value > sx.amount ? min : 0;
        if (min > max && next > 0) next = 0;
        sx.amount = next;
        vibrate(10);
        render();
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
            case 'reveal':
            case 'tiebreak':
            case 'confirm':
            case 'next':
            case 'rematch':
                send(action);
                return;
            case 'bidStep':
                setAmount(sx.amount + Number(button.dataset.step || 0));
                return;
            case 'bidSet':
                sx.amount = Number(button.dataset.value) || 0;
                setAmount(sx.amount);
                return;
            case 'sendBid': {
                const payload = { amount: sx.amount };
                if (sx.actingId) payload.playerId = sx.actingId;
                const reply = await send('bid', payload);
                // La cantidad se olvida pase lo que pase.
                sx.amount = 0;
                if (reply.ok && sx.actingId) {
                    sx.actingId = null;
                    sx.confirmed = false;
                    sx.saved = true;
                }
                wipe();
                render();
                return;
            }
            // --- UNICELULAR ---
            case 'actAs':
                sx.actingId = button.dataset.player;
                sx.confirmed = false;
                sx.amount = 0;
                wipe();
                render();
                return;
            case 'uniReady':
                sx.confirmed = true;
                wipe();
                render();
                return;
            case 'cancelActAs':
            case 'passOn':
                sx.actingId = null;
                sx.confirmed = false;
                sx.saved = false;
                sx.amount = 0;
                wipe();
                render();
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
        sx.actingId = null;
        sx.saved = false;
        sx.confirmed = false;
        sx.amount = 0;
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
