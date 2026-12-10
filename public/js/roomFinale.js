// public/js/roomFinale.js
// Pantalla de final común a todas las salas: quién gana, el resumen de la
// partida y qué hacer después. El anfitrión ve «Otra partida» y «Volver al
// lobby»; el resto ve a quién esperar y puede cerrar el aviso.
//
// RoomFinale.show({
//   game: 'lobo',                     // sala a la que pertenece (se cierra al salir)
//   emoji: '🐺', title: '¡GANAN LOS LOBOS!', subtitle: 'Texto opcional',
//   tone: 'gold' | 'red' | 'blue' | 'green' | 'purple' | 'neutral',
//   winners: ['ana', 'pepe'],         // nombres destacados (con monigote)
//   rowsTitle: 'Resumen', rows: [{ name, detail, score, highlight, struck }],
//   isHost: true,
//   rematch: { label: 'Otra partida', onClick },   // solo anfitrión
//   lobby:   { label: 'Volver al lobby', onClick }, // solo anfitrión
//   waitingText: 'Esperando al anfitrión...'
// });
// RoomFinale.hide();
(function () {
    'use strict';

    const TONES = new Set(['gold', 'red', 'blue', 'green', 'purple', 'neutral']);
    let current = null;

    function esc(value) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(String(value == null ? '' : value));
        return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function nameHtml(name, size) {
        const avatar = window.UserAvatar && typeof window.UserAvatar.render === 'function' ? window.UserAvatar.render(name, size) : '';
        const label = window.UserAvatar && typeof window.UserAvatar.renderName === 'function' ? window.UserAvatar.renderName(name) : esc(name);
        return `${avatar}<span class="rf-name">${label}</span>`;
    }

    function ensureRoot() {
        let root = document.getElementById('roomFinale');
        if (root) return root;
        root = document.createElement('div');
        root.id = 'roomFinale';
        root.className = 'room-finale hidden';
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-labelledby', 'roomFinaleTitle');
        document.body.appendChild(root);
        root.addEventListener('click', (event) => {
            const action = event.target.closest('[data-rf-action]');
            if (!action || !current) return;
            const kind = action.dataset.rfAction;
            if (kind === 'close') return hide();
            const handler = current[kind] && current[kind].onClick;
            if (typeof handler === 'function') {
                action.disabled = true;
                try { handler(); } finally { setTimeout(() => { action.disabled = false; }, 800); }
            }
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && current) hide();
        });
        return root;
    }

    function confettiHtml() {
        const colors = ['#f59e0b', '#ef4444', '#3b82f6', '#22c55e', '#a855f7', '#ec4899'];
        let out = '';
        for (let i = 0; i < 28; i++) {
            const left = (i * 37) % 100;
            const delay = ((i * 13) % 20) / 10;
            const color = colors[i % colors.length];
            out += `<i style="left:${left}%;animation-delay:${delay}s;background:${color}"></i>`;
        }
        return `<div class="rf-confetti" aria-hidden="true">${out}</div>`;
    }

    function show(options) {
        const o = options && typeof options === 'object' ? options : {};
        current = o;
        const root = ensureRoot();
        const tone = TONES.has(o.tone) ? o.tone : 'gold';
        const winners = Array.isArray(o.winners) ? o.winners.filter(Boolean).slice(0, 24) : [];
        const rows = Array.isArray(o.rows) ? o.rows.slice(0, 40) : [];
        const host = o.isHost === true;

        const winnersHtml = winners.length
            ? `<div class="rf-winners">${winners.map(n => `<div class="rf-winner">${nameHtml(n, 34)}</div>`).join('')}</div>`
            : '';
        const rowsHtml = rows.length
            ? `<div class="rf-summary">
                ${o.rowsTitle ? `<h3 class="rf-summary-title">${esc(o.rowsTitle)}</h3>` : ''}
                <ol class="rf-rows">${rows.map((r, i) => `
                    <li class="rf-row${r.highlight ? ' is-top' : ''}${r.struck ? ' is-struck' : ''}">
                        <span class="rf-pos">${r.highlight && i < 3 ? ['🥇', '🥈', '🥉'][i] : (i + 1)}</span>
                        <span class="rf-who">${nameHtml(r.name, 22)}</span>
                        ${r.detail ? `<span class="rf-detail">${esc(r.detail)}</span>` : ''}
                        ${r.score != null && r.score !== '' ? `<span class="rf-score">${esc(r.score)}</span>` : ''}
                    </li>`).join('')}</ol>
              </div>`
            : '';
        const hostButtons = host
            ? `${o.rematch ? `<button type="button" class="rf-btn rf-primary" data-rf-action="rematch">${esc(o.rematch.label || '🔁 Otra partida')}</button>` : ''}
               ${o.lobby ? `<button type="button" class="rf-btn rf-secondary" data-rf-action="lobby">${esc(o.lobby.label || '⚙️ Volver al lobby')}</button>` : ''}`
            : `<p class="rf-wait">${esc(o.waitingText || '⏳ Esperando a que el anfitrión decida la siguiente partida...')}</p>`;

        root.className = `room-finale tone-${tone}`;
        root.dataset.game = o.game || '';
        root.innerHTML = `
            <div class="rf-card">
                ${tone !== 'neutral' ? confettiHtml() : ''}
                <div class="rf-trophy" aria-hidden="true">${esc(o.emoji || '🏆')}</div>
                <h2 id="roomFinaleTitle" class="rf-title">${esc(o.title || '¡Fin de la partida!')}</h2>
                ${o.subtitle ? `<p class="rf-subtitle">${esc(o.subtitle)}</p>` : ''}
                ${winnersHtml}
                ${rowsHtml}
                <div class="rf-actions">
                    ${hostButtons}
                    <button type="button" class="rf-btn rf-ghost" data-rf-action="close">Ver la sala</button>
                </div>
            </div>`;
        const first = root.querySelector('.rf-primary') || root.querySelector('[data-rf-action="close"]');
        if (first) setTimeout(() => first.focus({ preventScroll: true }), 50);
    }

    function hide() {
        current = null;
        const root = document.getElementById('roomFinale');
        if (root) { root.className = 'room-finale hidden'; root.innerHTML = ''; }
    }

    // La sala vuelve al lobby: se cierra el aviso de ese juego (y solo ese).
    function hideFor(game) {
        const root = document.getElementById('roomFinale');
        if (current && root && root.dataset.game === game) hide();
    }

    window.RoomFinale = { show, hide, hideFor, isOpen: () => Boolean(current) };
})();
