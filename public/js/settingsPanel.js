// public/js/settingsPanel.js
// Ventana «⚙️ Ajustes» del perfil. Los valores se guardan con
// window.ArcadeSettings (public/js/settings.js); «Mostrar que estoy conectado»
// se guarda en el servidor (settings:presence / settings:setPresence).
// Todo son controles nativos (radio y checkbox): se manejan con teclado y
// lector de pantalla sin código extra. Esc cierra y el foco vuelve al botón.

(function (root) {
    'use strict';

    const doc = root.document;
    let overlay = null;
    let returnFocus = null;

    const THEMES = [
        ['system', 'Según sistema', 'Sigue el modo claro u oscuro del móvil u ordenador'],
        ['light', 'Claro', 'Siempre claro'],
        ['dark', 'Oscuro', 'Siempre oscuro']
    ];
    const SPEEDS = [
        ['slow', 'Lenta', '8 s'],
        ['normal', 'Normal', '5 s'],
        ['fast', 'Rápida', '3 s']
    ];

    function el(tag, attrs = {}, children = []) {
        const node = doc.createElement(tag);
        for (const [key, value] of Object.entries(attrs)) {
            if (value === null || value === undefined || value === false) continue;
            if (key === 'text') node.textContent = value;
            else if (key === 'className') node.className = value;
            else node.setAttribute(key, value === true ? '' : String(value));
        }
        for (const child of [].concat(children)) {
            if (child) node.appendChild(typeof child === 'string' ? doc.createTextNode(child) : child);
        }
        return node;
    }

    function radioGroup(name, legend, options, current, onPick) {
        const set = el('fieldset', { className: 'arcade-settings-group' }, [
            el('legend', { text: legend })
        ]);
        const row = el('div', { className: 'arcade-settings-choices' });
        for (const [value, label, hint] of options) {
            const id = `arcadeSetting-${name}-${value}`;
            const input = el('input', { type: 'radio', name: `arcadeSetting-${name}`, id, value, checked: value === current });
            input.addEventListener('change', () => { if (input.checked) onPick(value); });
            row.appendChild(el('label', { className: 'arcade-settings-choice', for: id, title: hint }, [
                input,
                el('span', { text: label })
            ]));
        }
        set.appendChild(row);
        return set;
    }

    function toggle(id, label, hint, checked, onToggle, options = {}) {
        const input = el('input', {
            type: 'checkbox',
            role: 'switch',
            id,
            checked,
            disabled: options.disabled,
            'aria-describedby': `${id}-hint`
        });
        input.addEventListener('change', () => onToggle(input.checked, input));
        return el('div', { className: 'arcade-settings-row' }, [
            el('label', { for: id, className: 'arcade-settings-label' }, [
                el('strong', { text: label }),
                el('small', { id: `${id}-hint`, text: hint })
            ]),
            el('span', { className: 'arcade-settings-switch' }, [input, el('span', { 'aria-hidden': 'true' })])
        ]);
    }

    function presenceRow() {
        const loggedIn = root.app?.isAuthenticatedUser === true;
        const socket = root.socket;
        const row = toggle(
            'arcadeSetting-online',
            'Mostrar que estoy conectado',
            loggedIn
                ? 'Si lo desactivas, tus amigos te verán desconectado y no sabrán en qué sala estás'
                : 'Inicia sesión con tu cuenta para elegirlo',
            true,
            (checked, input) => {
                if (!socket) return;
                input.disabled = true;
                socket.emit('settings:setPresence', { showOnline: checked }, res => {
                    input.disabled = false;
                    if (!res || !res.success) {
                        input.checked = !checked;
                        announce(res?.error || 'No se pudo guardar.');
                        return;
                    }
                    input.checked = res.showOnline;
                    announce(res.showOnline ? 'Ahora tus amigos te ven conectado.' : 'Ahora apareces desconectado.');
                });
            },
            { disabled: !loggedIn || !socket }
        );
        if (loggedIn && socket) {
            const input = row.querySelector('input');
            input.disabled = true;
            socket.emit('settings:presence', {}, res => {
                if (!res || !res.success) return;
                input.checked = res.showOnline;
                input.disabled = false;
            });
        }
        return row;
    }

    let liveRegion = null;
    function announce(text) {
        if (liveRegion) liveRegion.textContent = text;
    }

    function save(patch, message) {
        root.ArcadeSettings?.set(patch);
        if (message) announce(message);
    }

    function testNotification() {
        root.ArcadeNotify?.show({
            id: `settings:test:${Date.now()}`,
            scope: 'current',
            type: 'info',
            summary: 'Aviso de prueba',
            description: 'Así se verán los avisos del Arcade con la velocidad elegida.'
        });
    }

    function build() {
        const current = root.ArcadeSettings?.get() || {};
        const canVibrate = typeof root.navigator?.vibrate === 'function';

        const close = el('button', { type: 'button', className: 'arcade-settings-close', 'aria-label': 'Cerrar ajustes', text: '✕' });
        close.addEventListener('click', closePanel);

        const testButton = el('button', { type: 'button', className: 'arcade-settings-test', text: 'Probar aviso' });
        testButton.addEventListener('click', testNotification);

        liveRegion = el('p', { className: 'arcade-settings-live', role: 'status', 'aria-live': 'polite' });

        const box = el('div', {
            className: 'arcade-settings',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-labelledby': 'arcadeSettingsTitle'
        }, [
            el('div', { className: 'arcade-settings-head' }, [
                el('h2', { id: 'arcadeSettingsTitle', text: '⚙️ Ajustes' }),
                close
            ]),
            radioGroup('theme', 'Color de la aplicación', THEMES, current.theme,
                value => save({ theme: value }, `Tema: ${THEMES.find(t => t[0] === value)[1]}.`)),
            el('p', { className: 'arcade-settings-note', text: 'Manda sobre el modo claro u oscuro del dispositivo, salvo con «Según sistema».' }),
            toggle('arcadeSetting-sound', 'Sonido', 'Efectos y música de los juegos', current.sound !== false,
                checked => save({ sound: checked }, checked ? 'Sonido activado.' : 'Sonido desactivado.')),
            toggle('arcadeSetting-vibration', 'Vibración',
                canVibrate ? 'Vibración del móvil en los juegos' : 'Este dispositivo o navegador no vibra',
                current.vibration !== false,
                checked => save({ vibration: checked }, checked ? 'Vibración activada.' : 'Vibración desactivada.'),
                { disabled: !canVibrate }),
            radioGroup('notify', 'Velocidad del texto de las notificaciones', SPEEDS, current.notifySpeed,
                value => save({ notifySpeed: value }, `Notificaciones: ${SPEEDS.find(s => s[0] === value)[1].toLowerCase()}.`)),
            testButton,
            presenceRow(),
            toggle('arcadeSetting-motion', 'Reducir animaciones', 'Quita movimientos y transiciones de la interfaz', current.reduceMotion === true,
                checked => save({ reduceMotion: checked }, checked ? 'Animaciones reducidas.' : 'Animaciones normales.')),
            el('p', { className: 'arcade-settings-note', text: 'Atajos en el ordenador: Tab y Mayús+Tab para moverte, Intro o Espacio para pulsar y Esc para cerrar ventanas.' }),
            liveRegion
        ]);

        const shade = el('div', { className: 'arcade-settings-overlay' }, [box]);
        shade.addEventListener('mousedown', event => { if (event.target === shade) closePanel(); });
        return shade;
    }

    function focusables() {
        return overlay
            ? [...overlay.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])')].filter(n => !n.disabled)
            : [];
    }

    function onKey(event) {
        if (!overlay) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closePanel();
            return;
        }
        if (event.key === 'Tab') {
            const items = focusables();
            if (!items.length) return;
            const first = items[0];
            const last = items[items.length - 1];
            if (event.shiftKey && doc.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
            else if (!overlay.contains(doc.activeElement)) { event.preventDefault(); first.focus(); }
        }
    }

    function openPanel() {
        if (overlay) return;
        returnFocus = doc.activeElement;
        overlay = build();
        doc.body.appendChild(overlay);
        doc.addEventListener('keydown', onKey, true);
        (overlay.querySelector('input:checked') || overlay.querySelector('button'))?.focus();
    }

    function closePanel() {
        if (!overlay) return;
        doc.removeEventListener('keydown', onKey, true);
        overlay.remove();
        overlay = null;
        liveRegion = null;
        if (returnFocus && typeof returnFocus.focus === 'function' && doc.contains(returnFocus)) returnFocus.focus();
        returnFocus = null;
    }

    root.ArcadeSettingsPanel = { open: openPanel, close: closePanel };
})(typeof window !== 'undefined' ? window : globalThis);
