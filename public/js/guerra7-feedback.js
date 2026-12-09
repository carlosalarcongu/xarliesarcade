'use strict';

// Guerra 7 · avisos, sonido, vibración y tutorial (Fase 4).
//
// - Avisos: pila de mensajes breves (máx. 3 visibles) con aria-live.
// - Sonido: tonos sintetizados con Web Audio (sin archivos que descargar).
//   El contexto de audio se crea con el primer gesto del usuario.
// - Vibración: navigator.vibrate, solo en avisos importantes y si el
//   dispositivo lo admite.
// - Preferencias del usuario en localStorage (sonido y vibración).
// - Tutorial: consejos contextuales que se muestran una sola vez.
//
// Ningún efecto se ejecuta en bucle: todo responde a eventos puntuales,
// así que el coste en el móvil es nulo cuando no pasa nada.

(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.guerra7Feedback = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    const STORAGE_KEYS = Object.freeze({
        tutorial: 'guerra7.tutorialSeen'
    });

    const MAX_TOASTS = 3;
    const TOAST_MS = { alert: 6500, success: 4500, info: 3500 };

    // Patrones de vibración por tipo de evento (ms).
    const VIBRATION = Object.freeze({
        under_attack: [180, 90, 180],
        province_lost: [300],
        eliminated: [400, 120, 400],
        victory: [80, 60, 80, 60, 200]
    });

    // Tonos: [frecuencia Hz, duración s, retardo s].
    const SOUNDS = Object.freeze({
        alert: [[740, 0.12, 0], [740, 0.12, 0.18]],
        success: [[523, 0.1, 0], [659, 0.1, 0.1], [784, 0.16, 0.2]],
        info: [[600, 0.08, 0]],
        loss: [[392, 0.18, 0], [311, 0.28, 0.2]],
        victory: [[523, 0.12, 0], [659, 0.12, 0.13], [784, 0.12, 0.26], [1047, 0.32, 0.39]]
    });

    const SOUND_FOR_EVENT = Object.freeze({
        under_attack: 'alert',
        province_lost: 'loss',
        eliminated: 'loss',
        province_conquered: 'success',
        defense_won: 'success',
        victory: 'victory',
        war_started: 'info',
        low_time: 'alert'
    });

    // Avisos en el sistema global de notificaciones (arcadeNotify.js):
    // resumen de cinco palabras como máximo y tipo visual de cada evento.
    // La descripción es el mensaje completo de guerra7-events.js.
    const NOTIFY_FOR_EVENT = Object.freeze({
        // Resúmenes de máx. 3 palabras; el detalle va en la descripción.
        under_attack: { summary: '¡Te atacan!', type: 'attack' },
        province_lost: { summary: 'Provincia perdida', type: 'loss' },
        province_conquered: { summary: 'Provincia conquistada', type: 'conquest' },
        province_changed: { summary: 'Cambio en mapa', type: 'info' },
        defense_won: { summary: 'Defensa ganada', type: 'success' },
        attack_failed: { summary: 'Ataque fallido', type: 'battle' },
        battle_finished: { summary: 'Batalla terminada', type: 'battle' },
        eliminated: { summary: 'Nación caída', type: 'loss' },
        rival_eliminated: { summary: 'Nación eliminada', type: 'info' },
        war_started: { summary: '¡Guerra iniciada!', type: 'info' },
        campaign_finished: { summary: 'Campaña terminada', type: 'info' },
        campaign_result: { summary: 'Campaña decidida', type: 'info' },
        victory: { summary: '¡Victoria!', type: 'success' },
        low_time: { summary: '<1 min', type: 'attack' }
    });

    // Consejos del tutorial, en el orden en que suelen aparecer.
    const TIPS = Object.freeze({
        lobby: 'Elige un clan (define tus tropas) y, si la sala es manual, una nación. El anfitrión inicia la guerra cuando todos estén listos.',
        war: 'Tus provincias brillan en el mapa y tu nombre ondea en tu capital. Toca una provincia fronteriza y pulsa ⚔ para atacarla; las capitales están protegidas los tres primeros minutos.',
        under_attack: 'Te están atacando. Tu defensa es automática, pero si pulsas el 🛡 controlas tú las tropas y defiendes mejor.',
        battle: 'En batalla eliges carril y tropa. Cada tropa que llega al final empuja el frente un 2 %: gana quien llegue al 100 % o vaya por delante al acabar el tiempo.',
        finished: 'Al terminar se publica la clasificación y los xarcoins. El anfitrión puede pedir la revancha.'
    });

    function storage() {
        try {
            return root.localStorage || null;
        } catch (_) {
            return null;
        }
    }

    function readSeenTips() {
        try {
            const parsed = JSON.parse(storage()?.getItem(STORAGE_KEYS.tutorial) || '[]');
            return new Set(Array.isArray(parsed) ? parsed : []);
        } catch (_) {
            return new Set();
        }
    }

    function createFeedback(options = {}) {
        const doc = options.document || root.document;
        const nav = options.navigator || root.navigator;
        // Componente global de avisos; sin él (pruebas, página aislada) se
        // usa la pila propia g7Toasts.
        const notifier = Object.hasOwn(options, 'notifier') ? options.notifier : root.ArcadeNotify;
        let notifySequence = 0;

        // Sonido y vibración van siempre activados (no hay botones para
        // quitarlos); se ignora lo que quedara guardado de antes.
        const settings = Object.freeze({
            sound: true,
            vibration: true
        });

        const seenTips = readSeenTips();
        let audioContext = null;
        let lastSoundAt = 0;

        function canVibrate() {
            return typeof nav?.vibrate === 'function';
        }

        function getAudioContext() {
            if (audioContext) return audioContext;

            const AudioContextClass = root.AudioContext || root.webkitAudioContext;
            if (!AudioContextClass) return null;

            try {
                audioContext = new AudioContextClass();
            } catch (_) {
                audioContext = null;
            }

            return audioContext;
        }

        // Los navegadores móviles solo permiten audio tras un gesto.
        function unlockAudio() {
            const context = getAudioContext();
            if (context?.state === 'suspended') context.resume?.().catch?.(() => {});
        }

        function playSound(name) {
            if (!settings.sound) return false;

            const tones = SOUNDS[name];
            const context = getAudioContext();
            if (!tones || !context || context.state === 'suspended') return false;

            // Evita amontonar sonidos si llegan varios eventos a la vez.
            const now = Date.now();
            if (now - lastSoundAt < 250) return false;
            lastSoundAt = now;

            const start = context.currentTime;

            for (const [frequency, duration, delay] of tones) {
                const oscillator = context.createOscillator();
                const gain = context.createGain();

                oscillator.type = 'triangle';
                oscillator.frequency.value = frequency;

                gain.gain.setValueAtTime(0.0001, start + delay);
                gain.gain.exponentialRampToValueAtTime(0.18, start + delay + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, start + delay + duration);

                oscillator.connect(gain).connect(context.destination);
                oscillator.start(start + delay);
                oscillator.stop(start + delay + duration + 0.02);
            }

            return true;
        }

        function vibrate(type) {
            if (!settings.vibration || !canVibrate()) return false;

            const pattern = VIBRATION[type];
            if (!pattern) return false;

            try {
                return nav.vibrate(pattern) !== false;
            } catch (_) {
                return false;
            }
        }

        function toastContainer() {
            return doc?.getElementById?.('g7Toasts') || null;
        }

        function showToast(message, priority = 'info') {
            const container = toastContainer();
            if (!container || !message) return null;

            const toast = doc.createElement('div');
            toast.className = `g7-toast g7-toast-${priority}`;
            toast.setAttribute('role', priority === 'alert' ? 'alert' : 'status');
            toast.textContent = String(message);

            const close = () => toast.remove();
            toast.addEventListener?.('click', close);

            container.prepend(toast);

            while (container.children.length > MAX_TOASTS) {
                container.lastElementChild.remove();
            }

            setTimeout(close, TOAST_MS[priority] || TOAST_MS.info);
            return toast;
        }

        function eventId(item) {
            notifySequence += 1;
            const anchor = item.battleId || item.provinceId || 'g';
            return `g7:${item.type}:${anchor}:${Date.now().toString(36)}:${notifySequence}`
                .replace(/[^A-Za-z0-9:._-]/g, '_')
                .slice(0, 120);
        }

        function toGlobal(item, override = {}) {
            const meta = NOTIFY_FOR_EVENT[item.type] ||
                { summary: 'Novedad G7', type: item.priority === 'alert' ? 'attack' : 'info' };
            return notifier.show({
                // Los avisos ligados a una batalla tienen identificador estable:
                // una reconexión que repite el suceso no duplica el aviso.
                id: item.battleId ? `g7:${item.type}:${item.battleId}`.replace(/[^A-Za-z0-9:._-]/g, '_').slice(0, 120) : eventId(item),
                scope: 'current',
                game: 'guerra7',
                type: meta.type,
                summary: override.summary || meta.summary,
                description: override.description || item.message
            });
        }

        // Presenta una lista de eventos de guerra7-events.js. Para no
        // saturar, solo el evento más importante suena y vibra; los avisos
        // informativos se agrupan si hay muchos.
        function notify(events) {
            if (!Array.isArray(events) || !events.length) return;

            const lead = events[0];
            const sound = SOUND_FOR_EVENT[lead.type];
            if (sound) playSound(sound);
            vibrate(lead.type);

            if (notifier && typeof notifier.show === 'function') {
                const importantItems = events.filter(item => item.priority !== 'info');
                const infoItems = events.filter(item => item.priority === 'info');

                for (const item of importantItems) toGlobal(item);

                if (infoItems.length > 2) {
                    toGlobal(infoItems[0], {
                        summary: `${infoItems.length} novedades G7`,
                        description: infoItems.map(item => item.message).join(' ')
                    });
                } else {
                    for (const item of infoItems) toGlobal(item);
                }
                return;
            }

            const important = events.filter(item => item.priority !== 'info');
            const info = events.filter(item => item.priority === 'info');

            for (const item of important) showToast(item.message, item.priority);

            if (info.length > 2) {
                showToast(`${info[0].message} (y ${info.length - 1} novedades más)`, 'info');
            } else {
                for (const item of info) showToast(item.message, 'info');
            }
        }

        // Tutorial ---------------------------------------------------------

        function showTip(id) {
            if (!TIPS[id] || seenTips.has(id)) return false;

            const box = doc?.getElementById?.('g7Tip');
            const text = doc?.getElementById?.('g7TipText');
            if (!box || !text) return false;

            text.textContent = TIPS[id];
            box.dataset.tipId = id;
            box.hidden = false;
            box.classList.remove('hidden');
            return true;
        }

        function dismissTip() {
            const box = doc?.getElementById?.('g7Tip');
            if (!box) return;

            const id = box.dataset.tipId;
            if (id) {
                seenTips.add(id);
                try {
                    storage()?.setItem(STORAGE_KEYS.tutorial, JSON.stringify([...seenTips]));
                } catch (_) {
                    // Sin almacenamiento: el consejo vuelve en la próxima visita.
                }
            }

            box.hidden = true;
            box.classList.add('hidden');
        }

        function resetTutorial() {
            seenTips.clear();
            try {
                storage()?.removeItem(STORAGE_KEYS.tutorial);
            } catch (_) {
                // Nada que limpiar.
            }
        }

        function bindControls() {
            const on = (id, handler) => doc?.getElementById?.(id)?.addEventListener('click', handler);

            on('g7TipClose', dismissTip);
            on('g7TutorialReset', () => {
                resetTutorial();
                // Aviso en el widget, como el resto de notificaciones.
                if (notifier && typeof notifier.show === 'function') {
                    notifier.show({
                        id: `g7:tutorial:${Date.now().toString(36)}`,
                        scope: 'current',
                        game: 'guerra7',
                        type: 'info',
                        summary: 'Consejos reactivados',
                        description: 'Los consejos de Guerra 7 se mostrarán de nuevo, uno a uno.'
                    });
                } else {
                    showToast('Los consejos se mostrarán de nuevo.', 'info');
                }
            });

            // Primer gesto en la pantalla del juego: desbloquea el audio.
            doc?.getElementById?.('guerra7Screen')?.addEventListener('pointerdown', unlockAudio, { once: true });
        }

        return {
            settings,
            notify,
            showToast,
            playSound,
            vibrate,
            showTip,
            dismissTip,
            resetTutorial,
            bindControls,
            canVibrate,
            seenTips
        };
    }

    return { createFeedback, STORAGE_KEYS, TIPS, SOUNDS, VIBRATION, SOUND_FOR_EVENT, NOTIFY_FOR_EVENT };
});
