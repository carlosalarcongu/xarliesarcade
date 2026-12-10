// A-X-F · cliente. Recibe el estado del servidor (axf:state), lo pinta con
// AxfView y envía las intenciones del jugador (axf:action). No decide nada:
// el servidor sortea la nota, valida cada predicción y calcula los puntos.
//
// UNIMÓVIL: el móvil guarda en memoria solo la nota consultada (hasta que el
// protagonista la oculta), quién tiene el móvil y lo marcado en el abanico
// (hasta confirmar). Al pasar el móvil, la pantalla se rehace desde cero, de
// modo que en el DOM nunca queda una nota ni una predicción anterior.
(function initAxfClient() {
    if (typeof window === 'undefined' || typeof socket === 'undefined') return;

    const View = window.AxfView;
    const SCREEN_ID = 'axfScreen';

    const axf = {
        state: null,
        turnKey: null,
        // Selección del abanico (aún sin enviar).
        selection: null,
        // Lobby: campo de LIBRE abierto sin guardar.
        freeOpen: false,
        // Multijugador y práctica: ¿la nota está destapada?
        noteShown: false,
        // UNIMÓVIL.
        peek: null,
        actingId: null,
        saved: false,
        lastScreen: null,
        busy: false,
        cache: new Map()
    };

    const $ = id => document.getElementById(id);
    const avatar = (name, size) => (window.UserAvatar && name ? window.UserAvatar.render(name, size) : '');

    function isActive() {
        return window.app && app.currentRoom === 'axf';
    }

    function vibrate(pattern) {
        try {
            navigator.vibrate?.(pattern);
        } catch (_) {}
    }

    function setHtml(id, html) {
        const el = $(id);
        if (!el) return;
        if (axf.cache.get(id) === html) return;
        axf.cache.set(id, html);
        el.innerHTML = html;
        el.classList.toggle('hidden', !html);
    }

    // Borra la pantalla y su copia en memoria (paso del móvil en UNIMÓVIL).
    function wipe() {
        axf.cache.clear();
        for (const id of ['axfTop', 'axfMain', 'axfBottom']) {
            const el = $(id);
            if (el) el.innerHTML = '';
        }
    }

    function toast(message, kind = 'info') {
        const box = $('axfToasts');
        if (!box) return;
        const item = document.createElement('div');
        item.className = `axf-toast axf-toast--${kind}`;
        item.textContent = message;
        box.appendChild(item);
        while (box.children.length > 3) box.firstChild.remove();
        setTimeout(() => item.remove(), 3800);
    }

    function act(type, payload = {}) {
        return new Promise(resolve => {
            socket.emit('axf:action', { ...payload, type }, response => {
                if (response && response.ok === false && response.error) toast(response.error, 'error');
                resolve(response || { ok: false });
            });
        });
    }

    // Al cambiar de turno o de fase se olvida todo lo local.
    function syncTurn(state) {
        const game = state.game;
        const key = game ? `${state.roomId}:${game.turnNumber}:${game.turn?.id || ''}:${game.phase}` : null;
        if (key === axf.turnKey) return;
        const changedTurn = !axf.turnKey || !key || axf.turnKey.split(':').slice(0, 3).join(':') !== key.split(':').slice(0, 3).join(':');
        axf.turnKey = key;
        axf.selection = null;
        axf.actingId = null;
        axf.saved = false;
        if (changedTurn) axf.noteShown = Boolean(game?.practice);
        if (game?.phase !== 'GUESSING' || game?.turn?.interventionDone) axf.peek = null;
        wipe();
    }

    function local() {
        return { peek: axf.peek, actingId: axf.actingId, saved: axf.saved };
    }

    function render() {
        const state = axf.state;
        if (!state) return;
        syncTurn(state);
        const screen = View.screenOf(state, local());
        const root = $(SCREEN_ID);
        if (root) root.dataset.screen = screen;

        setHtml('axfRoomTag', state.roomId ? `Sala <strong>${View.escapeHtml(state.roomId)}</strong>` : '');
        setHtml('axfTop', View.renderTop(state));
        if (state.phase !== 'LOBBY' || state.settings.categoryId === 'libre') axf.freeOpen = false;
        const opts = { avatar, selection: axf.selection, shown: axf.noteShown, freeOpen: axf.freeOpen };

        let main = '';
        switch (screen) {
            case 'lobby': main = View.renderLobby(state, opts); break;
            case 'waiting': main = View.renderWaiting(state, opts); break;
            case 'protagonist': main = View.renderProtagonist(state, opts); break;
            case 'guess': main = View.renderGuess(state, opts); break;
            case 'watch': main = View.renderWatch(state, opts); break;
            case 'practice': main = View.renderPractice(state, opts); break;
            case 'reveal': main = View.renderReveal(state, opts); break;
            case 'final': main = View.renderFinal(state, opts); break;
            case 'uni-pass': main = View.renderUniPass(state); break;
            case 'uni-note': main = View.renderUniNote(state, axf.peek); break;
            case 'uni-pick': main = View.renderUniPick(state); break;
            case 'uni-guess': main = View.renderUniGuess(state, { actingId: axf.actingId, selection: axf.selection }); break;
            case 'uni-saved': main = View.renderUniSaved(); break;
            default: main = '<p class="axf-help">Cargando…</p>';
        }
        setHtml('axfMain', main);
        // En las pantallas privadas de UNIMÓVIL no se muestran controles
        // (quien tiene el móvil no debe poder revelar por error).
        const privateScreen = ['uni-note', 'uni-guess', 'uni-saved'].includes(screen);
        setHtml('axfBottom', screen === 'lobby' || screen === 'final' || privateScreen ? '' : View.renderHostBar(state));
        announce(screen);
    }

    function announce(screen) {
        if (screen === axf.lastScreen) return;
        axf.lastScreen = screen;
        if (screen === 'protagonist' || screen === 'uni-pass') vibrate([60, 50, 60]);
        else if (screen === 'reveal') vibrate(120);
        else if (screen === 'final') vibrate([100, 80, 200]);
        if (screen !== 'lobby') window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    async function send(type, payload) {
        if (axf.busy) return { ok: false };
        axf.busy = true;
        try {
            return await act(type, payload);
        } finally {
            axf.busy = false;
        }
    }

    async function onClick(event) {
        const button = event.target.closest('[data-axf-action]');
        if (!button || button.disabled || !$(SCREEN_ID)?.contains(button)) return;
        const state = axf.state;
        if (!state) return;
        const action = button.dataset.axfAction;

        switch (action) {
            case 'settings': {
                const value = button.dataset.key === 'rounds' ? Number(button.dataset.value) : button.dataset.value;
                send('settings', { settings: { [button.dataset.key]: value } });
                return;
            }
            case 'category': {
                const id = button.dataset.category;
                if (id === 'libre') {
                    // Se guarda al enviar el texto (lo valida el servidor).
                    axf.freeOpen = true;
                    render();
                    setTimeout(() => $('axfFreeText')?.focus(), 30);
                    return;
                }
                axf.freeOpen = false;
                send('settings', { settings: { categoryId: id } });
                return;
            }
            case 'removeLocal':
                send('removeLocal', { playerId: button.dataset.player });
                return;
            case 'kick':
                if (confirm('¿Expulsar a este jugador?')) send('kick', { playerId: button.dataset.player });
                return;
            case 'start':
            case 'startTurn':
            case 'reveal':
            case 'next':
            case 'postpone':
            case 'rematch':
                send(action);
                return;
            case 'finish':
                if (confirm('¿Terminar la partida ahora? Se verá la clasificación, pero sin Xarcoins.')) send('finish');
                return;
            case 'toggleNote':
                axf.noteShown = !axf.noteShown;
                render();
                return;
            case 'pick': {
                const note = Number(button.dataset.note);
                axf.selection = note >= 1 && note <= 10 ? note : null;
                vibrate(15);
                render();
                return;
            }
            case 'sendPrediction': {
                if (!axf.selection) return;
                const payload = { value: axf.selection };
                if (axf.actingId) payload.playerId = axf.actingId;
                const reply = await send('predict', payload);
                if (reply.ok && axf.actingId) {
                    axf.actingId = null;
                    axf.saved = true;
                }
                axf.selection = null;
                wipe();
                render();
                return;
            }
            case 'practiceNext': {
                const game = state.game;
                if (game.phase === 'GUESSING') await send('reveal');
                const reply = await send('next');
                if (reply.ok && axf.state?.game?.phase === 'WAITING') send('startTurn');
                return;
            }
            // --- UNIMÓVIL ---
            case 'peekNote': {
                const reply = await send('peekNote');
                if (reply.ok) {
                    axf.peek = { note: reply.note, protagonistId: reply.protagonistId };
                    wipe();
                    render();
                }
                return;
            }
            case 'hideNote': {
                axf.peek = null;
                wipe();
                render();
                send('hideNote');
                return;
            }
            case 'actAs':
                axf.actingId = button.dataset.player;
                axf.selection = null;
                wipe();
                render();
                return;
            case 'cancelActAs':
            case 'passOn':
                axf.actingId = null;
                axf.saved = false;
                axf.selection = null;
                wipe();
                render();
                return;
            default:
        }
    }

    function onSubmit(event) {
        const form = event.target.closest?.('[data-axf-form]');
        if (!form) return;
        event.preventDefault();
        const kind = form.dataset.axfForm;
        if (kind === 'free') {
            const text = form.elements.freeText.value.trim();
            send('settings', { settings: { categoryId: 'libre', freeText: text } });
        } else if (kind === 'addLocal') {
            const input = form.elements.name;
            const name = input.value.trim();
            if (!name) return;
            send('addLocal', { name }).then(reply => {
                if (reply.ok) {
                    input.value = '';
                    // El lobby se reescribe con el estado nuevo: devuelve el foco.
                    setTimeout(() => document.querySelector(`#${SCREEN_ID} [data-axf-form="addLocal"] input`)?.focus(), 30);
                }
            });
        }
    }

    function init() {
        axf.cache.clear();
        axf.turnKey = null;
        axf.lastScreen = null;
        axf.peek = null;
        axf.actingId = null;
        axf.saved = false;
        axf.selection = null;
        socket.emit('axf:sync', () => {});
    }

    socket.on('axf:state', state => {
        if (!isActive() || !state || typeof state !== 'object') return;
        axf.state = state;
        // Mientras se escribe en el lobby no se pisa el campo.
        const typing = document.activeElement?.closest?.(`#${SCREEN_ID} [data-axf-form]`);
        if (typing && state.phase === 'LOBBY' && axf.state?.phase === 'LOBBY') {
            const value = document.activeElement.value;
            render();
            const again = document.querySelector(`#${SCREEN_ID} [data-axf-form="${typing.dataset.axfForm}"] input`);
            if (again && again !== document.activeElement) {
                again.value = value;
                again.focus();
            }
            return;
        }
        render();
    });

    socket.on('axf:replaced', payload => {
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
        if (isActive() && document.visibilityState === 'visible') socket.emit('axf:sync', () => {});
    });

    window.app = window.app || {};
    app.axf = { init, act, render, _state: axf };
})();
