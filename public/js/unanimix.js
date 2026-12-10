// UNANIMIX · cliente. Recibe el estado del servidor (unanimix:state), lo
// pinta con UnanimixView y envía las intenciones del jugador
// (unanimix:action). No decide nada: el servidor valida cada acción, cierra
// las rondas y calcula los puntos.
(function initUnanimixClient() {
    if (typeof window === 'undefined' || typeof socket === 'undefined') return;

    const View = window.UnanimixView;
    const SCREEN_ID = 'unanimixScreen';
    const DRAFT_DELAY_MS = 700;

    const ux = {
        state: null,
        offset: 0,
        roundKey: null,
        draft: [],
        errors: {},
        stageKey: null,
        draftTimer: null,
        lastScreen: null,
        lastRound: null,
        timer: null,
        submitting: false,
        // UNIMÓVIL: quién tiene el móvil y si acaba de enviar. Lo escrito vive
        // solo en ux.draft y se borra al pasar el móvil.
        actingId: null,
        saved: false,
        cache: new Map()
    };

    const $ = id => document.getElementById(id);
    const avatar = (name, size) => (window.UserAvatar && name ? window.UserAvatar.render(name, size) : '');

    function isActive() {
        return window.app && app.currentRoom === 'unanimix';
    }

    function vibrate(pattern) {
        try {
            if (localStorage.getItem('unanimix.vibration') === 'off') return;
            navigator.vibrate?.(pattern);
        } catch (_) {}
    }

    // Solo reescribe un bloque si su HTML ha cambiado (así no se reinician
    // las animaciones en cada actualización).
    function setHtml(id, html) {
        const el = $(id);
        if (!el) return;
        if (ux.cache.get(id) === html) return;
        ux.cache.set(id, html);
        el.innerHTML = html;
        el.classList.toggle('hidden', !html);
    }

    function toast(message, kind = 'info') {
        const box = $('uxToasts');
        if (!box) return;
        const item = document.createElement('div');
        item.className = `ux-toast ux-toast--${kind}`;
        item.textContent = message;
        box.appendChild(item);
        while (box.children.length > 3) box.firstChild.remove();
        setTimeout(() => item.remove(), 3800);
    }

    function act(type, payload = {}, { quiet = false } = {}) {
        return new Promise(resolve => {
            socket.emit('unanimix:action', { ...payload, type }, response => {
                if (!quiet && response && response.ok === false && response.error && response.code !== 'invalid_words') {
                    toast(response.error, 'error');
                }
                resolve(response || { ok: false });
            });
        });
    }

    // --- Campos de la ronda ------------------------------------------------------------------

    function syncRound(state) {
        const game = state.game;
        const current = game?.phase === 'ANSWERING' ? game.current : null;
        const key = current ? `${state.roomId}:${state.gamesPlayed}:${game.round}` : null;
        const total = game?.wordsPerRound || 8;
        if (key !== ux.roundKey) {
            ux.roundKey = key;
            ux.errors = {};
            ux.stageKey = null;
            ux.submitting = false;
            clearTimeout(ux.draftTimer);
            ux.draft = Array.from({ length: total }, (_, index) => current?.my?.draft?.[index] || '');
            ux.actingId = null;
            ux.saved = false;
        } else if (current?.my?.draft && View.filledCount(ux.draft) === 0) {
            // Al reconectar, el servidor devuelve el borrador guardado.
            ux.draft = Array.from({ length: total }, (_, index) => current.my.draft[index] || '');
            ux.stageKey = null;
        }
    }

    function clearDraft() {
        ux.draft = Array.from({ length: ux.state?.game?.wordsPerRound || 8 }, () => '');
        ux.errors = {};
    }

    // UNIMÓVIL: al pasar el móvil la pantalla se rehace desde cero.
    function wipe() {
        ux.stageKey = null;
        ux.cache.delete('uxMain');
        const main = $('uxMain');
        if (main) main.replaceChildren();
    }

    function renderStage(state) {
        const current = state.game.current;
        const submitted = Boolean(current.my?.submitted);
        const key = `${ux.roundKey}|${ux.actingId || ''}|${submitted}|${JSON.stringify(ux.errors)}`;
        if (key === ux.stageKey) return;

        const focused = document.activeElement?.dataset?.uxIndex;
        const caret = document.activeElement?.selectionStart;
        ux.stageKey = key;
        ux.cache.set('uxMain', null);
        const main = $('uxMain');
        if (main) {
            const holder = state.unimovil && ux.actingId ? View.renderUniHolder(state, ux.actingId) : '';
            main.innerHTML = holder + View.renderRoundStage(state, { draft: ux.draft, errors: ux.errors });
            main.classList.remove('hidden');
        }
        updateLeft();
        if (focused !== undefined && !submitted) {
            const input = main?.querySelector(`[data-ux-index="${focused}"]`);
            if (input) {
                input.focus({ preventScroll: true });
                try { input.setSelectionRange(caret, caret); } catch (_) {}
            }
        }
    }

    function updateLeft() {
        const total = ux.draft.length || 8;
        const left = total - View.filledCount(ux.draft);
        const el = document.querySelector(`#${SCREEN_ID} [data-ux-left]`);
        if (el) el.textContent = left > 0 ? `Te ${left === 1 ? 'falta' : 'faltan'} ${left}` : '¡Las 8 listas!';
        const form = document.querySelector(`#${SCREEN_ID} [data-ux-form]`);
        if (form) form.classList.toggle('is-complete', left === 0);
    }

    function scheduleDraft() {
        clearTimeout(ux.draftTimer);
        if (ux.state?.unimovil) return;
        ux.draftTimer = setTimeout(() => {
            if (!isActive() || !ux.roundKey || ux.submitting) return;
            act('draft', { words: ux.draft }, { quiet: true });
        }, DRAFT_DELAY_MS);
    }

    function onInput(event) {
        const input = event.target.closest?.('[data-ux-index]');
        if (!input || !$(SCREEN_ID)?.contains(input)) return;
        const index = Number(input.dataset.uxIndex);
        ux.draft[index] = input.value;
        input.closest('.ux-field')?.classList.toggle('is-filled', Boolean(input.value.trim()));
        if (ux.errors[index] !== undefined) {
            input.closest('.ux-field')?.classList.remove('has-error');
        }
        updateLeft();
        scheduleDraft();
    }

    function focusField(index) {
        const input = document.querySelector(`#${SCREEN_ID} [data-ux-index="${index}"]`);
        if (input) input.focus();
        return Boolean(input);
    }

    function onKeyDown(event) {
        const input = event.target.closest?.('[data-ux-index]');
        if (!input || event.key !== 'Enter') return;
        event.preventDefault();
        const index = Number(input.dataset.uxIndex);
        // Enter salta al siguiente hueco vacío; en el último, envía.
        const total = ux.draft.length;
        for (let step = 1; step <= total; step += 1) {
            const next = (index + step) % total;
            if (!String(ux.draft[next] || '').trim()) {
                focusField(next);
                return;
            }
        }
        submit();
    }

    async function submit() {
        if (ux.submitting) return;
        const errors = View.localErrors(ux.draft, ux.state?.game?.maxWordLength || 24);
        if (Object.keys(errors).length) {
            ux.errors = errors;
            renderStage(ux.state);
            focusField(Number(Object.keys(errors)[0]));
            vibrate([40, 40, 40]);
            return;
        }
        ux.submitting = true;
        clearTimeout(ux.draftTimer);
        const payload = { words: ux.draft.map(value => String(value).trim()) };
        if (ux.state?.unimovil) payload.actorId = ux.actingId;
        const response = await act('submit', payload);
        ux.submitting = false;
        if (response.ok) {
            ux.errors = {};
            vibrate(40);
            if (ux.state?.unimovil) {
                clearDraft();
                ux.actingId = null;
                ux.saved = true;
                wipe();
                render();
                return;
            }
            toast('¡Enviado! Ahora a esperar a los demás.', 'ok');
            return;
        }
        if (Array.isArray(response.errors)) {
            ux.errors = {};
            for (const error of response.errors) if (error.index >= 0) ux.errors[error.index] = error.message;
            if (ux.state) renderStage(ux.state);
            const first = Object.keys(ux.errors)[0];
            if (first !== undefined) focusField(Number(first));
            toast(response.error || 'Revisa las palabras marcadas.', 'error');
        }
    }

    // --- Pintado --------------------------------------------------------------------------

    function render() {
        const state = ux.state;
        if (!state) return;
        const screen = View.screenOf(state);
        const root = $(SCREEN_ID);
        if (root) root.dataset.screen = screen;

        setHtml('uxRoomTag', state.roomId ? `Sala <strong>${View.escapeHtml(state.roomId)}</strong>` : '');
        syncRound(state);

        const uniRound = Boolean(state.unimovil && state.game?.phase === 'ANSWERING' && state.phase === 'PLAYING');
        if (uniRound) {
            // Mientras alguien escribe no se ve quién ha enviado ni hay controles.
            if (ux.actingId) {
                setHtml('uxTop', '');
                renderStage(state);
            } else {
                ux.stageKey = null;
                setHtml('uxTop', View.renderRoundStatus(state, { avatar }));
                setHtml('uxMain', ux.saved ? View.renderUniSaved() : View.renderUniPass(state));
            }
            setHtml('uxBottom', '');
        } else if (screen === 'round') {
            setHtml('uxTop', View.renderRoundStatus(state, { avatar }));
            renderStage(state);
            setHtml('uxBottom', '');
        } else {
            ux.stageKey = null;
            if (screen === 'lobby') {
                setHtml('uxTop', '');
                setHtml('uxMain', View.renderLobby(state, { avatar }));
                setHtml('uxBottom', '');
            } else if (screen === 'spectator') {
                setHtml('uxTop', View.renderRoundStatus(state, { avatar }));
                setHtml('uxMain', View.renderSpectator(state));
                setHtml('uxBottom', '');
            } else if (screen === 'waiting') {
                setHtml('uxTop', '');
                setHtml('uxMain', View.renderWaiting(state));
                setHtml('uxBottom', '');
            } else if (screen === 'reveal') {
                setHtml('uxTop', '');
                setHtml('uxMain', View.renderReveal(state, { avatar }));
                setHtml('uxBottom', View.renderBreak(state));
            } else if (screen === 'final') {
                setHtml('uxTop', '');
                setHtml('uxMain', View.renderFinal(state, { avatar }));
                setHtml('uxBottom', View.renderRematch(state, { avatar }));
            }
        }

        announce(screen, state);
        tick();
    }

    function announce(screen, state) {
        const round = state.game?.round ?? null;
        if (screen === ux.lastScreen && round === ux.lastRound) return;
        ux.lastScreen = screen;
        ux.lastRound = round;
        if (screen === 'round') {
            vibrate([60, 50, 60]);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            // En escritorio, directo al primer hueco; en el móvil no se abre
            // el teclado por sorpresa.
            if (window.matchMedia?.('(pointer: fine)').matches) {
                const first = ux.draft.findIndex(value => !String(value || '').trim());
                if (first >= 0) setTimeout(() => focusField(first), 50);
            }
        } else if (screen === 'reveal') {
            vibrate(80);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } else if (screen === 'final') {
            vibrate([100, 80, 100, 80, 200]);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    // Relojes con la hora del servidor.
    function tick() {
        const now = Date.now();
        document.querySelectorAll(`#${SCREEN_ID} .ux-timer`).forEach(el => {
            const left = View.remainingMs(Number(el.dataset.deadline), ux.offset, now);
            const total = Number(el.dataset.total) || 90_000;
            const bar = el.querySelector('.ux-timer__bar');
            const text = el.querySelector('.ux-timer__text');
            if (bar) bar.style.transform = `scaleX(${Math.min(1, left / total)})`;
            if (text) text.textContent = `${View.formatSeconds(left)} s`;
            el.classList.toggle('is-urgent', left <= 10_000);
        });
        document.querySelectorAll(`#${SCREEN_ID} .ux-countdown`).forEach(el => {
            el.textContent = View.formatSeconds(View.remainingMs(Number(el.dataset.deadline), ux.offset, now));
        });
    }

    function startTimer() {
        if (ux.timer) return;
        ux.timer = setInterval(() => {
            if (isActive()) tick();
        }, 250);
    }

    function nameOf(id) {
        return View.nameOf(ux.state, id);
    }

    function onClick(event) {
        const button = event.target.closest('[data-ux-action]');
        if (!button || button.disabled || !$(SCREEN_ID)?.contains(button)) return;
        const state = ux.state;
        if (!state) return;
        const action = button.dataset.uxAction;

        if (action === 'submit') {
            event.preventDefault();
            submit();
            return;
        }
        if (action === 'actAs') {
            clearDraft();
            ux.actingId = button.dataset.player;
            ux.saved = false;
            wipe();
            render();
            if (window.matchMedia?.('(pointer: fine)').matches) setTimeout(() => focusField(0), 50);
            return;
        }
        if (action === 'cancelActAs' || action === 'passOn') {
            clearDraft();
            ux.actingId = null;
            ux.saved = false;
            wipe();
            render();
            return;
        }
        if (action === 'mode') {
            act('mode', { mode: button.dataset.mode });
            return;
        }
        if (action === 'removeLocal') {
            act('removeLocal', { playerId: button.dataset.player });
            return;
        }
        if (action === 'settings') {
            act('settings', { settings: { [button.dataset.key]: Number(button.dataset.value) } });
            return;
        }
        if (action === 'resetDeck') {
            if (confirm('¿Barajar el mazo entero de nuevo? Pueden volver a salir temas ya jugados.')) act('resetDeck');
            return;
        }
        if (action === 'start' || action === 'next') {
            act(action);
            return;
        }
        if (action === 'close') {
            if (confirm('¿Cerrar la ronda ya? Contarán las palabras que cada uno tenga escritas.')) act('close');
            return;
        }
        if (action === 'end') {
            if (confirm('¿Terminar la partida ahora?')) act('end');
            return;
        }
        if (action === 'ready') {
            button.disabled = true;
            act('ready');
            return;
        }
        if (action === 'rematch') {
            act('rematch', { accept: button.dataset.accept !== 'false' });
            return;
        }
        if (action === 'kick') {
            if (confirm(`¿Expulsar a ${nameOf(button.dataset.player)}?`)) act('kick', { playerId: button.dataset.player });
        }
    }

    function toggleVibration() {
        const off = localStorage.getItem('unanimix.vibration') === 'off';
        localStorage.setItem('unanimix.vibration', off ? 'on' : 'off');
        const button = $('uxVibrationToggle');
        if (button) button.textContent = off ? '📳' : '📴';
        toast(off ? 'Vibración activada' : 'Vibración desactivada');
    }

    function endGame() {
        act('end');
    }

    function init() {
        ux.cache.clear();
        ux.stageKey = null;
        ux.actingId = null;
        ux.saved = false;
        ux.lastScreen = null;
        startTimer();
        const button = $('uxVibrationToggle');
        if (button) button.textContent = localStorage.getItem('unanimix.vibration') === 'off' ? '📴' : '📳';
        socket.emit('unanimix:sync', () => {});
    }

    socket.on('unanimix:state', state => {
        if (!isActive() || !state || typeof state !== 'object') return;
        ux.offset = Number(state.serverNow) - Date.now() || 0;
        ux.state = state;
        render();
    });

    socket.on('unanimix:replaced', payload => {
        if (!isActive()) return;
        alert(payload?.message || 'Tu partida se ha abierto en otra conexión.');
        app.currentRoom = null;
        app.showScreen('hubScreen');
    });

    document.addEventListener('click', event => {
        if (isActive()) onClick(event);
    });
    document.addEventListener('input', event => {
        if (isActive()) onInput(event);
    });
    document.addEventListener('keydown', event => {
        if (isActive()) onKeyDown(event);
    });
    document.addEventListener('submit', event => {
        const localForm = isActive() && event.target.closest?.('[data-ux-local-form]');
        if (localForm) {
            event.preventDefault();
            const input = localForm.elements.name;
            const name = input.value.trim();
            if (name) act('addLocal', { name }).then(reply => {
                if (!reply.ok) return;
                input.value = '';
                setTimeout(() => document.querySelector(`#${SCREEN_ID} [data-ux-local-form] input`)?.focus(), 30);
            });
            return;
        }
        if (!isActive() || !event.target.closest?.('[data-ux-form]')) return;
        event.preventDefault();
        submit();
    });
    // Al volver a la pestaña, pide el estado completo (el reloj puede
    // haberse dormido).
    document.addEventListener('visibilitychange', () => {
        if (isActive() && document.visibilityState === 'visible') socket.emit('unanimix:sync', () => {});
    });

    window.app = window.app || {};
    app.unanimix = { init, act, render, toggleVibration, endGame, _state: ux };
})();
