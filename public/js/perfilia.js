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
        // UNIMÓVIL: quién tiene el móvil, si acaba de guardar y quién lanza
        // un ladrillo. Solo en memoria; nunca contiene respuestas.
        actingId: null,
        saved: false,
        brickThrower: null,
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
            pf.actingId = null;
            pf.saved = false;
        }
        if (game?.phase !== 'REVEAL') pf.brickThrower = null;
        const uni = Boolean(state.unimovil);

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
            if (screen === 'round') {
                if (!uni) setHtml('pfMain', View.renderRound(state, { pendingOption: pf.pendingOption }));
                else if (pf.saved) setHtml('pfMain', View.renderUniSaved());
                else if (pf.actingId) setHtml('pfMain', View.renderUniRound(state, { actorId: pf.actingId, pendingOption: pf.pendingOption }));
                else setHtml('pfMain', View.renderUniPass(state));
            }
            if (screen === 'reveal') setHtml('pfMain', View.renderReveal(state));
            if (screen === 'final') setHtml('pfMain', View.renderFinal(state, { avatar }));
            const breakHtml = uni ? View.renderUniBreak(state, { throwerId: pf.brickThrower }) : View.renderBreak(state);
            setHtml('pfBreak', screen === 'reveal' ? breakHtml : '');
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

    // UNIMÓVIL: al pasar el móvil la pantalla se rehace desde cero (en el
    // DOM no queda nada de quien lo tenía antes).
    function wipe() {
        pf.cache.delete('pfMain');
        const main = $('pfMain');
        if (main) main.replaceChildren();
    }

    // En UNIMÓVIL cada acción de juego dice quién tiene el móvil.
    function actor(payload = {}) {
        return pf.state?.unimovil && pf.actingId ? { ...payload, actorId: pf.actingId } : payload;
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
            const response = await act('answer', actor({ option: pf.pendingOption }));
            if (response.ok) vibrate(30);
            if (response.ok && state.unimovil) {
                pf.actingId = null;
                pf.pendingOption = null;
                pf.saved = true;
                wipe();
                render();
            }
            return;
        }
        if (action === 'joker') {
            if (!confirm('¿Cambiar esta tarjeta por otra? Solo puedes hacerlo una vez por partida.')) return;
            const holder = pf.actingId;
            act('joker', actor()).then(reply => {
                // La tarjeta nueva reinicia la ronda, pero el móvil sigue en las mismas manos.
                if (reply.ok && state.unimovil && holder) {
                    pf.actingId = holder;
                    render();
                }
            });
            return;
        }
        if (action === 'actAs') {
            pf.actingId = button.dataset.player;
            pf.pendingOption = null;
            pf.saved = false;
            wipe();
            render();
            return;
        }
        if (action === 'cancelActAs' || action === 'passOn') {
            pf.actingId = null;
            pf.pendingOption = null;
            pf.saved = false;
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
        if (action === 'close') {
            if (confirm('¿Cerrar la ronda ya? Quien no haya respondido se queda sin predicción.')) act('close');
            return;
        }
        if (action === 'next') {
            act('next');
            return;
        }
        if (action === 'brickAs') {
            pf.brickThrower = button.dataset.player;
            render();
            return;
        }
        if (action === 'cancelBrick') {
            pf.brickThrower = null;
            render();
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
            if (state.unimovil) {
                const thrower = pf.brickThrower;
                if (!thrower || !confirm(`¿${nameOf(thrower)} lanza su ladrillo a ${nameOf(button.dataset.target)}?`)) return;
                pf.brickThrower = null;
                act('brick', { targetId: button.dataset.target, actorId: thrower });
                return;
            }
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

    function onSubmit(event) {
        const form = event.target.closest?.('[data-pf-form="addLocal"]');
        if (!form) return;
        event.preventDefault();
        const input = form.elements.name;
        const name = input.value.trim();
        if (!name) return;
        act('addLocal', { name }).then(reply => {
            if (!reply.ok) return;
            input.value = '';
            setTimeout(() => document.querySelector(`#${SCREEN_ID} [data-pf-form="addLocal"] input`)?.focus(), 30);
        });
    }

    function init() {
        pf.cache.clear();
        pf.lastScreen = null;
        pf.actingId = null;
        pf.saved = false;
        pf.brickThrower = null;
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
    document.addEventListener('submit', event => {
        if (isActive()) onSubmit(event);
    });

    window.addEventListener('resize', () => {
        if (!isActive() || !pf.state) return;
        pf.cache.delete('pfBoardWrap');
        render();
    });

    window.app = window.app || {};
    app.perfilia = { init, act, render, toggleVibration, _state: pf };
})();
