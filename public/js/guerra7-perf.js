// Guerra 7 · modo ligero (dic 2026).
//
// En Firefox, con «reducir movimiento», con ahorro de datos o si la batalla
// va a tirones, se activa la clase `g7-lite` en <html>: el CSS quita filtros,
// desenfoques y animaciones decorativas, y el campo de batalla se redibuja a
// unos 30 fotogramas por segundo en lugar de 60. La partida es la misma; solo
// cambia cuánto trabaja el navegador.
//
// Forzarlo a mano: localStorage['guerra7.lite'] = 'on' | 'off'.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root && root.document) root.guerra7Perf = api.createBrowserPerf(root);
}(typeof window !== 'undefined' ? window : null, function () {
    'use strict';

    const OVERRIDE_KEY = 'guerra7.lite';
    const SESSION_KEY = 'guerra7.lite.auto';
    const LITE_FRAME_MS = 33;
    // Media de fotograma que se considera lenta (≈ menos de 36 fps).
    const SLOW_FRAME_MS = 28;
    const SAMPLE_FRAMES = 90;
    // Pausas largas (pestaña oculta, depurador) no cuentan.
    const MAX_COUNTED_FRAME_MS = 250;

    // Motivo para empezar en modo ligero, o null.
    function detectLiteReason({ userAgent = '', reducedMotion = false, saveData = false, override = null, sessionSlow = false } = {}) {
        if (override === 'off') return null;
        if (override === 'on') return 'manual';
        if (/\bFirefox\//.test(userAgent) && !/Seamonkey/i.test(userAgent)) return 'firefox';
        if (reducedMotion) return 'reduced-motion';
        if (saveData) return 'save-data';
        if (sessionSlow) return 'slow';
        return null;
    }

    // Mide la duración media de los fotogramas y dice si va lento.
    function createFrameProbe({ slowFrameMs = SLOW_FRAME_MS, sampleFrames = SAMPLE_FRAMES } = {}) {
        let total = 0;
        let count = 0;
        return {
            add(frameMs) {
                if (!(frameMs > 0) || frameMs > MAX_COUNTED_FRAME_MS) return false;
                total += frameMs;
                count += 1;
                if (count < sampleFrames) return false;
                const slow = total / count > slowFrameMs;
                total = 0;
                count = 0;
                return slow;
            },
            reset() {
                total = 0;
                count = 0;
            }
        };
    }

    function createBrowserPerf(win) {
        const doc = win.document;
        const read = (storage, key) => {
            try { return win[storage]?.getItem(key) ?? null; } catch (_) { return null; }
        };
        const write = (storage, key, value) => {
            try { win[storage]?.setItem(key, value); } catch (_) { /* sin almacenamiento */ }
        };

        const override = read('localStorage', OVERRIDE_KEY);
        let reason = detectLiteReason({
            userAgent: win.navigator?.userAgent || '',
            reducedMotion: Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches),
            saveData: Boolean(win.navigator?.connection?.saveData),
            override,
            sessionSlow: read('sessionStorage', SESSION_KEY) === '1'
        });

        const probe = createFrameProbe();
        let lastFrameAt = 0;
        let lastRenderAt = 0;

        function apply() {
            doc.documentElement.classList.toggle('g7-lite', Boolean(reason));
        }

        apply();

        return {
            isLite: () => Boolean(reason),
            reason: () => reason,
            enable(why = 'manual') {
                if (reason) return;
                reason = why;
                if (why === 'slow') write('sessionStorage', SESSION_KEY, '1');
                apply();
            },
            // Se llama en cada requestAnimationFrame de la batalla. Devuelve
            // si toca dibujar este fotograma.
            frame(now) {
                const delta = lastFrameAt ? now - lastFrameAt : 0;
                lastFrameAt = now;

                if (!reason && override !== 'off' && probe.add(delta)) {
                    this.enable('slow');
                }

                if (!reason) return true;
                if (now - lastRenderAt < LITE_FRAME_MS - 4) return false;
                lastRenderAt = now;
                return true;
            },
            // Al empezar otra batalla: no se mezclan medidas.
            resetProbe() {
                probe.reset();
                lastFrameAt = 0;
            }
        };
    }

    return { detectLiteReason, createFrameProbe, createBrowserPerf, LITE_FRAME_MS, SLOW_FRAME_MS };
}));
