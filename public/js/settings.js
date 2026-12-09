// public/js/settings.js
// Ajustes del jugador (perfil → ⚙️ Ajustes). Se carga en el <head>, antes que
// el resto de scripts, para que el tema se aplique sin parpadeo y para que el
// sonido y la vibración se puedan cortar en todos los juegos a la vez:
//
// - theme: 'system' | 'light' | 'dark'. Manda sobre el ajuste del móvil o del
//   ordenador: reescribe las reglas @media (prefers-color-scheme) de todas las
//   hojas de estilo (también las que se añaden después) y window.matchMedia.
// - sound: false silencia <audio>/<video> y suspende los AudioContext.
// - vibration: false anula navigator.vibrate.
// - notifySpeed: 'slow' | 'normal' | 'fast' (tiempo y desplazamiento del
//   texto de los avisos del Arcade).
// - reduceMotion: quita animaciones y transiciones.
// «Mostrar que estoy conectado» se guarda en el servidor (lib/friends.js).

(function (root) {
    'use strict';

    const KEY = 'arcade_settings_v1';
    const DEFAULTS = Object.freeze({
        sound: true,
        vibration: true,
        notifySpeed: 'normal',
        theme: 'system',
        reduceMotion: false
    });
    const NOTIFY_TIMING = Object.freeze({
        slow: { ms: 8000, pxPerSecond: 15 },
        normal: { ms: 5000, pxPerSecond: 25 },
        fast: { ms: 3000, pxPerSecond: 40 }
    });
    const doc = root.document;

    function sanitize(raw) {
        const value = raw && typeof raw === 'object' ? raw : {};
        return {
            sound: value.sound !== false,
            vibration: value.vibration !== false,
            notifySpeed: NOTIFY_TIMING[value.notifySpeed] ? value.notifySpeed : DEFAULTS.notifySpeed,
            theme: ['system', 'light', 'dark'].includes(value.theme) ? value.theme : DEFAULTS.theme,
            reduceMotion: value.reduceMotion === true
        };
    }

    function read() {
        try {
            return sanitize(JSON.parse(root.localStorage?.getItem(KEY) || '{}'));
        } catch (_) {
            return sanitize({});
        }
    }

    let settings = read();
    const listeners = new Set();

    // --- Tema ------------------------------------------------------------------

    const COLOR_QUERY = /\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi;
    const ALWAYS = '(min-width: 0px)';
    const NEVER = '(max-width: -1px)';
    const originalMedia = new WeakMap();

    function forcedQuery(text, theme) {
        if (theme === 'system') return text;
        return text.replace(COLOR_QUERY, (_, scheme) => (scheme.toLowerCase() === theme ? ALWAYS : NEVER));
    }

    function rewriteRules(rules, theme) {
        if (!rules) return;
        for (const rule of Array.from(rules)) {
            if (rule.media && typeof rule.media.mediaText === 'string' && rule.cssRules) {
                const original = originalMedia.has(rule) ? originalMedia.get(rule) : rule.media.mediaText;
                if (/prefers-color-scheme/i.test(original)) {
                    originalMedia.set(rule, original);
                    const next = forcedQuery(original, theme);
                    if (rule.media.mediaText !== next) {
                        try { rule.media.mediaText = next; } catch (_) {}
                    }
                }
            }
            if (rule.cssRules) rewriteRules(rule.cssRules, theme);
        }
    }

    // Mientras siga en «según sistema» y nunca se haya forzado, no hay
    // ninguna regla que tocar.
    let everForced = false;

    function applyTheme() {
        if (!doc) return;
        const theme = settings.theme;
        if (theme !== 'system') everForced = true;
        const html = doc.documentElement;
        if (html) {
            html.dataset.arcadeTheme = theme;
            html.style.colorScheme = theme === 'system' ? '' : theme;
        }
        if (!everForced) return;
        for (const sheet of Array.from(doc.styleSheets || [])) {
            let rules = null;
            try { rules = sheet.cssRules; } catch (_) { continue; } // otras webs (fuentes)
            rewriteRules(rules, theme);
        }
    }

    // Hojas añadidas después (estilos de juegos, Mus, monigotes...).
    let rescanQueued = false;
    function queueRescan() {
        if (rescanQueued) return;
        rescanQueued = true;
        const run = () => { rescanQueued = false; applyTheme(); };
        if (typeof root.requestAnimationFrame === 'function') root.requestAnimationFrame(run);
        else setTimeout(run, 0);
    }

    if (doc && typeof root.MutationObserver === 'function') {
        const watchLink = link => {
            link.addEventListener?.('load', queueRescan, { once: true });
        };
        new root.MutationObserver(mutations => {
            let found = false;
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.nodeName === 'LINK') { watchLink(node); found = true; continue; }
                    if (node.nodeName === 'STYLE') { found = true; continue; }
                    // HTML pintado con innerHTML que trae su propio <style>.
                    if (node.firstElementChild && node.querySelector('style, link[rel="stylesheet"]')) {
                        node.querySelectorAll('link[rel="stylesheet"]').forEach(watchLink);
                        found = true;
                    }
                }
            }
            if (found) queueRescan();
        }).observe(doc.documentElement, { childList: true, subtree: true });
        root.addEventListener?.('load', queueRescan);
    }

    // matchMedia('(prefers-color-scheme: dark)') responde con el tema elegido.
    if (typeof root.matchMedia === 'function') {
        const nativeMatchMedia = root.matchMedia.bind(root);
        root.matchMedia = function (query) {
            return nativeMatchMedia(typeof query === 'string' ? forcedQuery(query, settings.theme) : query);
        };
    }

    // --- Sonido ----------------------------------------------------------------

    const audioContexts = new Set();
    for (const name of ['AudioContext', 'webkitAudioContext']) {
        const Native = root[name];
        if (typeof Native !== 'function') continue;
        const Patched = class extends Native {
            constructor(...args) {
                super(...args);
                audioContexts.add(this);
                if (!settings.sound) Native.prototype.suspend.call(this).catch?.(() => {});
            }
            resume() {
                if (!settings.sound) return Promise.resolve();
                return Native.prototype.resume.call(this);
            }
        };
        try { root[name] = Patched; } catch (_) {}
    }

    const mediaProto = root.HTMLMediaElement && root.HTMLMediaElement.prototype;
    if (mediaProto && typeof mediaProto.play === 'function') {
        const nativePlay = mediaProto.play;
        mediaProto.play = function (...args) {
            if (!settings.sound) return Promise.resolve();
            return nativePlay.apply(this, args);
        };
    }

    function applySound() {
        for (const context of audioContexts) {
            try {
                if (context.state === 'closed') { audioContexts.delete(context); continue; }
                if (!settings.sound && context.state === 'running') context.suspend();
            } catch (_) {}
        }
        if (!settings.sound && doc) {
            doc.querySelectorAll?.('audio, video').forEach(media => { try { media.pause(); } catch (_) {} });
        }
    }

    // --- Vibración -----------------------------------------------------------------

    const nav = root.navigator;
    if (nav && typeof nav.vibrate === 'function') {
        const nativeVibrate = nav.vibrate.bind(nav);
        const vibrate = pattern => (settings.vibration ? nativeVibrate(pattern) : false);
        try {
            Object.defineProperty(nav, 'vibrate', { value: vibrate, configurable: true, writable: true });
        } catch (_) {
            try { nav.vibrate = vibrate; } catch (__) {}
        }
    }

    // --- Movimiento ------------------------------------------------------------------

    function applyMotion() {
        doc?.documentElement?.classList.toggle('arcade-reduce-motion', settings.reduceMotion);
    }

    // --- API -----------------------------------------------------------------------------

    function applyAll() {
        applyTheme();
        applySound();
        applyMotion();
    }

    function set(patch) {
        settings = sanitize({ ...settings, ...(patch || {}) });
        try { root.localStorage?.setItem(KEY, JSON.stringify(settings)); } catch (_) {}
        applyAll();
        for (const listener of listeners) {
            try { listener({ ...settings }); } catch (_) {}
        }
        return { ...settings };
    }

    root.ArcadeSettings = {
        DEFAULTS,
        NOTIFY_TIMING,
        get: () => ({ ...settings }),
        set,
        onChange(listener) {
            if (typeof listener === 'function') listeners.add(listener);
            return () => listeners.delete(listener);
        },
        notifyTiming: () => NOTIFY_TIMING[settings.notifySpeed] || NOTIFY_TIMING.normal,
        forcedQuery: text => forcedQuery(text, settings.theme),
        applyTheme
    };

    // Otra pestaña cambió los ajustes.
    root.addEventListener?.('storage', event => {
        if (event.key !== KEY) return;
        settings = read();
        applyAll();
        for (const listener of listeners) {
            try { listener({ ...settings }); } catch (_) {}
        }
    });

    applyAll();
    if (doc && doc.readyState === 'loading') {
        doc.addEventListener('DOMContentLoaded', applyAll, { once: true });
    }
})(typeof window !== 'undefined' ? window : globalThis);
