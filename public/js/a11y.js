// public/js/a11y.js
// Accesibilidad con teclado y lector de pantalla, sobre todo en el ordenador.
// El Arcade se pensó para el móvil y muchas «tarjetas» son <div onclick>:
//
// - Los elementos con onclick que no son controles nativos se pueden alcanzar
//   con Tab (tabindex=0, role=button) y se pulsan con Intro o Espacio.
// - Botones de solo icono: toman su title como nombre accesible.
// - Imágenes sin alt: alt = title o vacío (decorativa).
// - Esc cierra la ventana superpuesta visible (busca su botón de cerrar).
// - Enlace «Saltar al contenido» y foco a la pantalla nueva cuando el botón
//   pulsado desaparece (si no, el foco se queda perdido en <body>).

(function (root) {
    'use strict';

    const doc = root.document;
    if (!doc) return;

    const NATIVE = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'SUMMARY', 'OPTION', 'BODY', 'HTML', 'CANVAS', 'VIDEO', 'AUDIO']);
    const CLOSE_TEXT = /^(✕|✖|×|x|cerrar|close|volver)$/i;

    // Fondos de ventanas que se cierran al pulsar fuera: no son botones.
    function isBackdrop(node) {
        const code = node.getAttribute('onclick') || '';
        return /event\.target\s*===?\s*this/.test(code) || node.classList.contains('modal-overlay');
    }

    function isClickable(node) {
        return node && node.nodeType === 1 &&
            !NATIVE.has(node.nodeName) &&
            node.hasAttribute('onclick') &&
            !isBackdrop(node) &&
            !node.closest('button, a[href]');
    }

    function enhance(scope) {
        const base = scope && scope.querySelectorAll ? scope : doc;
        const nodes = base === doc ? [] : [base];
        nodes.push(...base.querySelectorAll('[onclick], button[title], a[title], img:not([alt])'));
        for (const node of nodes) {
            if (node.nodeType !== 1) continue;
            if (node.nodeName === 'IMG') {
                if (!node.hasAttribute('alt')) node.setAttribute('alt', node.getAttribute('title') || '');
                continue;
            }
            if (isClickable(node)) {
                if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '0');
                if (!node.hasAttribute('role')) node.setAttribute('role', 'button');
            }
            if ((node.nodeName === 'BUTTON' || node.nodeName === 'A' || node.getAttribute('role') === 'button') &&
                !node.hasAttribute('aria-label') && node.title) {
                const text = (node.textContent || '').replace(/[\p{Extended_Pictographic}️‍\s]/gu, '');
                if (text.length < 2) node.setAttribute('aria-label', node.title);
            }
        }
    }

    // Intro / Espacio sobre un elemento con onclick que no es un botón.
    doc.addEventListener('keydown', event => {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
        const target = event.target;
        if (event.key === 'Escape') return closeTopOverlay(event);
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (!isClickable(target) || target.getAttribute('role') !== 'button') return;
        event.preventDefault();
        target.click();
    });

    // --- Esc ----------------------------------------------------------------------

    function isShown(node) {
        if (node.classList.contains('hidden')) return false;
        const style = root.getComputedStyle(node);
        return style.display !== 'none' && style.visibility !== 'hidden';
    }

    function closeTopOverlay(event) {
        if (event.defaultPrevented) return;
        // Dentro de un campo, Esc es del campo (p. ej. borrar una búsqueda).
        const active = doc.activeElement;
        if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.nodeName) && active.value) return;

        const overlays = [...doc.querySelectorAll('.modal-overlay, [role="dialog"], [aria-modal="true"]')]
            .filter(isShown);
        if (!overlays.length) return;
        overlays.sort((a, b) => (Number(root.getComputedStyle(b).zIndex) || 0) - (Number(root.getComputedStyle(a).zIndex) || 0));

        for (const overlay of overlays) {
            const closer = [...overlay.querySelectorAll('button, [role="button"], [onclick]')].find(node => {
                if (!isShown(node)) return false;
                const label = (node.getAttribute('aria-label') || node.title || node.textContent || '').trim();
                return CLOSE_TEXT.test(label) || /\b(close|cerrar)\b/i.test(node.className) || /^cerrar\b/i.test(label);
            });
            if (closer) {
                event.preventDefault();
                closer.click();
                return;
            }
            // Fondo que se cierra al pulsar fuera.
            if (isBackdrop(overlay) && overlay.hasAttribute('onclick')) {
                event.preventDefault();
                overlay.dispatchEvent(new root.MouseEvent('click', { bubbles: true }));
                return;
            }
        }
    }

    // --- Saltar al contenido y foco al cambiar de pantalla --------------------------

    function currentScreen() {
        const id = root.app?.currentScreenId;
        const screen = id ? doc.getElementById(id) : null;
        return screen && !screen.classList.contains('hidden') ? screen : null;
    }

    function focusScreen(screen) {
        if (!screen) return;
        const heading = screen.querySelector('h1, h2, h3');
        const target = heading && isShown(heading) ? heading : screen;
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
    }

    function addSkipLink() {
        if (doc.getElementById('arcadeSkipLink')) return;
        const link = doc.createElement('a');
        link.id = 'arcadeSkipLink';
        link.className = 'arcade-skip-link';
        link.href = '#';
        link.textContent = 'Saltar al contenido';
        link.addEventListener('click', event => {
            event.preventDefault();
            focusScreen(currentScreen());
        });
        doc.body.insertBefore(link, doc.body.firstChild);
    }

    function wrapShowScreen() {
        const app = root.app;
        if (!app || typeof app.showScreen !== 'function' || app.showScreen.__a11y) return;
        const original = app.showScreen;
        const wrapped = function (...args) {
            const result = original.apply(this, args);
            const active = doc.activeElement;
            // Solo si el foco se ha quedado perdido (el botón pulsado ya no se ve).
            if (!active || active === doc.body || !active.offsetParent) {
                focusScreen(currentScreen());
            }
            return result;
        };
        wrapped.__a11y = true;
        app.showScreen = wrapped;
    }

    // --- Arranque y cambios en el DOM ----------------------------------------------------

    let pending = new Set();
    let queued = false;
    function flush() {
        queued = false;
        const scopes = pending;
        pending = new Set();
        for (const scope of scopes) {
            if (scope.isConnected) enhance(scope);
        }
    }

    function start() {
        addSkipLink();
        enhance(doc);
        wrapShowScreen();
        new root.MutationObserver(mutations => {
            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.nodeType === 1) pending.add(node);
                }
                if (mutation.type === 'attributes' && mutation.target.nodeType === 1) pending.add(mutation.target);
            }
            if (pending.size && !queued) {
                queued = true;
                root.requestAnimationFrame(flush);
            }
        }).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['onclick', 'title'] });
    }

    root.ArcadeA11y = { enhance, focusScreen };

    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
    // main.js crea window.app con defer: se envuelve cuando ya existe.
    root.addEventListener('load', wrapShowScreen, { once: true });
})(typeof window !== 'undefined' ? window : globalThis);
