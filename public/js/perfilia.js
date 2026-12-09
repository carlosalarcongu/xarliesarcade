// PERFILIA · cliente. Recibe el estado del servidor (perfilia:state), lo
// pinta con PerfiliaView y envía las intenciones del jugador
// (perfilia:action). No decide nada: el servidor valida cada acción.
(function initPerfiliaClient() {
    if (typeof window === 'undefined' || typeof socket === 'undefined') return;

    const View = window.PerfiliaView;
    const SCREEN_ID = 'perfiliaScreen';

    const pf = {
        state: null,
        offset: 0,
        pendingOption: null,
        pendingKey: null,
        lastScreen: null,
        lastRound: null,
        timer: null,
        cache: new Map()
    };

    const $ = id => document.getElementById(id);
    const avatar = (name, size) => (window.UserAvatar && name ? window.UserAvatar.render(name, size) : '');

    function isActive() {
        return window.app && app.currentRoom === 'perfilia';
    }

    function vibrate(pattern) {
        try {
            if (localStorage.getItem('perfilia.vibration') === 'off') return;
            navigator.vibrate?.(pattern);
        } catch (_) {}
    }

    // Solo reescribe un bloque si su HTML ha cambiado (así no se reinician
    // las animaciones ni se pierde el foco en cada actualización).
    function setHtml(id, html) {
        const el = $(id);
        if (!el) return;
        if (pf.cache.get(id) === html) return;
        pf.cache.set(id, html);
        el.innerHTML = html;
        el.classList.toggle('hidden', !html);
    }

    function toast(message, kind = 'info') {
        const box = $('pfToasts');
        if (!box) return;
        const item = document.createElement('div');
        item.className = `pf-toast pf-toast--${kind}`;
        item.textContent = message;
        box.appendChild(item);
        while (box.children.length > 3) box.firstChild.remove();
        setTimeout(() => item.remove(), 3800);
    }

    function act(type, payload = {}) {
        return new Promise(resolve => {
            socket.emit('perfilia:action', { ...payload, type }, response => {
                if (response && response.ok === false && response.error) toast(response.error, 'error');
                resolve(response || { ok: false });
            });
        });
    }

    function render() {
        const state = pf.state;
        if (!state) return;
        const screen = View.screenOf(state);
        const game = state.game;
        const root = $(SCREEN_ID);
        if (root) {
            root.dataset.screen = screen;
            root.classList.toggle('is-extreme', Boolean(game?.current?.category === 'extreme' && screen !== 'lobby' && screen !== 'final'));
        }

        // Una tarjeta nueva (ronda o comodín) borra la selección provisional.
        const key = game?.current ? `${game.round}:${game.current.card.id}` : null;
        if (key !== pf.pendingKey) {
            pf.pendingKey = key;
            pf.pendingOption = null;
        }

        setHtml('pfRoomTag', state.roomId ? `Sala <strong>${View.escapeHtml(state.roomId)}</strong>` : '');

        if (screen === 'lobby') {
            setHtml('pfBoardWrap', '');
            setHtml('pfPlayersWrap', '');
            setHtml('pfMain', View.renderLobby(state, { avatar }));
            setHtml('pfBreak', '');
        } else {
            const columns = window.matchMedia?.('(min-width: 900px)').matches ? 10 : 7;
            setHtml('pfBoardWrap', View.renderBoard(state, { columns }));
            setHtml('pfPlayersWrap', View.renderPlayers(state, { avatar }));
            if (screen === 'round') setHtml('pfMain', View.renderRound(state, { pendingOption: pf.pendingOption }));
            if (screen === 'reveal') setHtml('pfMain', View.renderReveal(state));
            if (screen === 'final') setHtml('pfMain', View.renderFinal(state, { avatar }));
            setHtml('pfBreak', screen === 'reveal' ? View.renderBreak(state) : '');
        }

        announce(screen, state);
        tick();
    }

    // Avisos al cambiar de fase (vibración y scroll al panel principal).
    function announce(screen, state) {
        const round = state.game?.round ?? null;
        const changed = screen !== pf.lastScreen || round !== pf.lastRound;
        if (!changed) return;
        pf.lastScreen = screen;
        pf.lastRound = round;

        if (screen === 'round' && state.game.current.myRole === 'protagonist') {
            vibrate([80, 60, 80]);
            toast('¡Eres el protagonista! Elige en secreto.', 'turn');
        } else if (screen === 'reveal') {
            vibrate(60);
        } else if (screen === 'final') {
            vibrate([100, 80, 100, 80, 200]);
        }
    }

    // Temporizadores con la hora del servidor.
    function tick() {
        const now = Date.now();
        document.querySelectorAll(`#${SCREEN_ID} .pf-timer`).forEach(el => {
            const deadline = Number(el.dataset.deadline);
            const left = View.remainingMs(deadline, pf.offset, now);
            const total = (pf.state?.game?.settings?.answerSeconds || 45) * 1000;
            const bar = el.querySelector('.pf-timer__bar');
            const text = el.querySelector('.pf-timer__text');
            if (bar) bar.style.width = `${Math.min(100, (left / total) * 100)}%`;
            if (text) text.textContent = `${View.formatSeconds(left)} s`;
            el.classList.toggle('is-urgent', left <= 10_000);
        });
        document.querySelectorAll(`#${SCREEN_ID} .pf-countdown`).forEach(el => {
            el.textContent = View.formatSeconds(View.remainingMs(Number(el.dataset.deadline), pf.offset, now));
        });
    }

    function startTimer() {
        if (pf.timer) return;
        pf.timer = setInterval(() => {
            if (!isActive()) return;
            tick();
        }, 250);
    }

    function nameOf(id) {
        return View.nameOf(pf.state, id);
    }

    function brickAnimation(payload) {
        const layer = $('pfBrickLayer');
        if (!layer) return;
        const node = document.createElement('div');
        node.className = 'pf-brick-fly';
        node.textContent = '🧱';
        layer.appendChild(node);
        setTimeout(() => node.remove(), 1400);
        const meTarget = payload.targetId === pf.state?.me?.id;
        if (meTarget) vibrate([200, 80, 200]);
        toast(`💥 ${nameOf(payload.throwerId)} lanza un ladrillo a ${meTarget ? 'ti' : nameOf(payload.targetId)}`, 'brick');
    }

    async function onClick(event) {
        const button = event.target.closest('[data-pf-action]');
        if (!button || button.disabled || !$(SCREEN_ID)?.contains(button)) return;
        const state = pf.state;
        if (!state) return;
        const action = button.dataset.pfAction;

        if (action === 'pick') {
            pf.pendingOption = button.dataset.option;
            vibrate(15);
            render();
            return;
        }
        if (action === 'confirm') {
            if (!pf.pendingOption) return;
            button.disabled = true;
            const response = await act('answer', { option: pf.pendingOption });
            if (response.ok) vibrate(30);
            return;
        }
        if (action === 'joker') {
            if (!confirm('¿Cambiar esta tarjeta por otra? Solo puedes hacerlo una vez por partida.')) return;
            act('joker');
            return;
        }
        if (action === 'settings') {
            const value = button.dataset.key === 'answerSeconds' ? Number(button.dataset.value) : button.dataset.value;
            act('settings', { settings: { [button.dataset.key]: value } });
            return;
        }
        if (action === 'category') {
            const key = button.dataset.key;
            const categories = { ...state.settings.categories, [key]: !state.settings.categories[key] };
            act('settings', { settings: { categories } });
            return;
        }
        if (action === 'start') {
            act('start');
            return;
        }
        if (action === 'ready') {
            button.disabled = true;
            act('ready');
            return;
        }
        if (action === 'brick') {
            if (!confirm(`¿Lanzar tu ladrillo a ${nameOf(button.dataset.target)}?`)) return;
            act('brick', { targetId: button.dataset.target });
            return;
        }
        if (action === 'rematch') {
            act('rematch', { accept: button.dataset.accept !== 'false' });
            return;
        }
        if (action === 'kick') {
            if (!confirm(`¿Expulsar a ${nameOf(button.dataset.player)}?`)) return;
            act('kick', { playerId: button.dataset.player });
        }
    }

    function toggleVibration() {
        const off = localStorage.getItem('perfilia.vibration') === 'off';
        localStorage.setItem('perfilia.vibration', off ? 'on' : 'off');
        const button = $('pfVibrationToggle');
        if (button) button.textContent = off ? '📳' : '📴';
        toast(off ? 'Vibración activada' : 'Vibración desactivada');
    }

    function init() {
        pf.cache.clear();
        pf.lastScreen = null;
        startTimer();
        const button = $('pfVibrationToggle');
        if (button) button.textContent = localStorage.getItem('perfilia.vibration') === 'off' ? '📴' : '📳';
        socket.emit('perfilia:sync', () => {});
    }

    socket.on('perfilia:state', state => {
        if (!isActive() || !state || typeof state !== 'object') return;
        pf.offset = Number(state.serverNow) - Date.now() || 0;
        pf.state = state;
        render();
    });

    socket.on('perfilia:brick', payload => {
        if (!isActive() || !payload) return;
        brickAnimation(payload);
    });

    socket.on('perfilia:replaced', payload => {
        if (!isActive()) return;
        alert(payload?.message || 'Tu partida se ha abierto en otra conexión.');
        app.currentRoom = null;
        app.showScreen('hubScreen');
    });

    document.addEventListener('click', event => {
        if (!isActive()) return;
        onClick(event);
    });

    window.addEventListener('resize', () => {
        if (!isActive() || !pf.state) return;
        pf.cache.delete('pfBoardWrap');
        render();
    });

    window.app = window.app || {};
    app.perfilia = { init, act, render, toggleVibration, _state: pf };
})();
