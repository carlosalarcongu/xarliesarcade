// public/js/rankingCards.js
// Tarjetas de ranking con monigote y personalizaciones (estilo de tarjeta,
// estilo de nombre, insignia, título...). Las usan Contexto y Sudoku.
// El monigote y el nombre los genera UserAvatar (que ya escapa el nombre);
// el resto se escribe con textContent.

(function (root) {
    'use strict';

    const MEDALS = { 1: '🥇', 2: '🥈', 3: '🥉' };

    function avatarApi() {
        return root.UserAvatar && typeof root.UserAvatar.render === 'function' ? root.UserAvatar : null;
    }

    function buildCard(row, index, options = {}) {
        const name = String(row.name ?? '');
        const rank = Number(row.rank) || index + 1;
        const myName = String(options.myName || '').trim().toLowerCase();
        const isMe = row.isMe === true || (myName !== '' && name.trim().toLowerCase() === myName);
        const api = avatarApi();

        const card = document.createElement('div');
        const cardStyle = api && typeof api.getProfileCardClass === 'function' ? api.getProfileCardClass(name) : '';
        // Marco por rango: Whitelist (animado) y Admin.
        const userRank = api && typeof api.rankOf === 'function' ? api.rankOf(name) : null;
        const rankFrame = userRank === 'WHITELIST' ? 'ua-rank-frame-whitelist' : userRank === 'ADMIN' ? 'ua-rank-frame-admin' : '';
        card.className = ['arc-rank-card', 'ua-profile-card', cardStyle, rankFrame,
            rank <= 3 ? `is-top${rank}` : '', isMe ? 'is-me' : ''].filter(Boolean).join(' ');
        card.dataset.avatarUser = name;

        const position = document.createElement('span');
        position.className = 'arc-rank-pos';
        position.textContent = MEDALS[rank] || `#${rank}`;

        const avatar = document.createElement('span');
        avatar.className = 'arc-rank-avatar';
        if (api) avatar.innerHTML = api.render(name, options.avatarSize || 40);
        else avatar.textContent = '👤';

        const info = document.createElement('div');
        info.className = 'arc-rank-info';
        const nameEl = document.createElement('div');
        nameEl.className = 'arc-rank-name';
        if (api && typeof api.renderName === 'function') nameEl.innerHTML = api.renderName(name);
        else nameEl.textContent = name;
        info.appendChild(nameEl);
        if (isMe || options.detail) {
            const detail = document.createElement('div');
            detail.className = 'arc-rank-detail';
            detail.textContent = [isMe ? 'Tú' : '', options.detail ? options.detail(row) : '']
                .filter(Boolean).join(' · ');
            if (detail.textContent) info.appendChild(detail);
        }

        const points = document.createElement('span');
        points.className = 'arc-rank-points';
        points.textContent = `${Number(row.pts) || 0} ${options.unit || 'pts'}`;

        card.append(position, avatar, info, points);
        return card;
    }

    // rows: [{ name, pts, rank?, isMe? }]. Si hay saltos de puesto (la fila
    // propia fuera del top), se marca con «⋯».
    const rendered = new Map();
    let listening = false;

    function render(container, rows, options = {}) {
        if (!container) return;
        rendered.set(container, { rows, options });
        // Si llegan después los monigotes de otros jugadores, se redibuja.
        const api = avatarApi();
        if (!listening && api && typeof api.onChange === 'function') {
            listening = true;
            api.onChange(() => rendered.forEach((args, el) => {
                if (el.isConnected) draw(el, args.rows, args.options);
                else rendered.delete(el);
            }));
        }
        draw(container, rows, options);
    }

    function draw(container, rows, options) {
        container.replaceChildren();
        container.classList.add('arc-rank-list');
        if (!Array.isArray(rows) || rows.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'arc-rank-empty';
            empty.textContent = options.emptyText || 'Aún no hay puntuaciones.';
            container.appendChild(empty);
            return;
        }
        rows.forEach((row, index) => {
            const rank = Number(row.rank) || index + 1;
            const previous = index > 0 ? (Number(rows[index - 1].rank) || index) : 0;
            if (index > 0 && rank > previous + 1) {
                const gap = document.createElement('div');
                gap.className = 'arc-rank-gap';
                gap.textContent = '⋯';
                container.appendChild(gap);
            }
            container.appendChild(buildCard(row, index, options));
        });
    }

    root.ArcadeRankingCards = { render, buildCard };
})(typeof window !== 'undefined' ? window : globalThis);
