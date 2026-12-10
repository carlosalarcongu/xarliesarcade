// UNANIMIX · vista. Funciones puras que convierten el estado que envía el
// servidor en HTML. No tocan el DOM ni la red (eso lo hace unanimix.js), así
// que se pueden probar en Node. Todo texto que viene de jugadores o del mazo
// pasa por escapeHtml.
(function exposeUnanimixView(root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.UnanimixView = api;
})(typeof window !== 'undefined' ? window : globalThis, function factory() {
    'use strict';

    const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ENTITIES[character]);

    // Colores de jugador: vivos y distintos entre sí sobre fondo oscuro.
    const PLAYER_COLORS = ['#2ef2c5', '#ff6b6b', '#ffd166', '#4cc9f0', '#c77dff', '#ff9f1c', '#80ed99', '#f15bb5'];

    const REASONS = {
        complete: 'Todos han enviado',
        timeout: 'Se acabó el tiempo',
        host: 'El anfitrión cerró la ronda',
        ended: 'Partida terminada por el anfitrión'
    };

    function noAvatar() {
        return '';
    }

    function playerColor(index) {
        const size = PLAYER_COLORS.length;
        return PLAYER_COLORS[((index % size) + size) % size];
    }

    function initials(name) {
        const clean = String(name || '?').trim();
        const parts = clean.split(/\s+/).filter(Boolean);
        const text = parts.length > 1 ? parts[0][0] + parts[1][0] : clean.slice(0, 2);
        return text.toUpperCase();
    }

    function formatSeconds(ms) {
        return String(Math.max(0, Math.ceil(ms / 1000)));
    }

    // Tiempo restante con el reloj del servidor: offset = serverNow - hora
    // local al recibir el estado.
    function remainingMs(deadline, offset = 0, now = Date.now()) {
        if (!deadline) return 0;
        return Math.max(0, deadline - (now + offset));
    }

    // Duración orientativa: tiempo de escritura (se suele cerrar antes) +
    // revelación, más un par de minutos de lobby y final.
    function estimateMinutes(settings) {
        const rounds = Number(settings?.rounds) || 8;
        const answer = Number(settings?.answerSeconds) || 90;
        return Math.round((rounds * (answer * 0.85 + 40)) / 60 + 2);
    }

    // Misma comparación que el servidor (lib/unanimix/normalize.js). Solo
    // sirve para avisar antes de enviar: quien decide es el servidor.
    function normalizeKey(value) {
        return String(value || '')
            .toLocaleLowerCase('es')
            .replace(/ñ/g, '\u0001')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\u0001/g, 'ñ')
            .replace(/-/g, ' ')
            .replace(/[.,;:!?¡¿'’"()/&]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    // Avisos locales por campo: { índice: mensaje }.
    function localErrors(words, maxLength = 24) {
        const errors = {};
        const seen = new Map();
        (words || []).forEach((value, index) => {
            const text = String(value || '').replace(/\s+/g, ' ').trim();
            if (!text) {
                errors[index] = 'Falta esta palabra.';
                return;
            }
            if (text.length > maxLength) {
                errors[index] = `Máximo ${maxLength} caracteres.`;
                return;
            }
            if (/[<>{}\\`]/.test(text)) {
                errors[index] = 'Usa solo letras y números.';
                return;
            }
            const key = normalizeKey(text);
            if (!key) {
                errors[index] = 'Tiene que tener letras.';
                return;
            }
            if (seen.has(key)) errors[index] = `Repetida (como la ${seen.get(key) + 1}).`;
            else seen.set(key, index);
        });
        return errors;
    }

    function filledCount(words) {
        return (words || []).filter(value => String(value || '').trim()).length;
    }

    function gamePlayers(state) {
        return state?.game?.players || [];
    }

    function playerIndex(state, playerId) {
        const fromGame = gamePlayers(state).findIndex(player => player.id === playerId);
        if (fromGame >= 0) return fromGame;
        return Math.max(0, (state?.players || []).findIndex(player => player.id === playerId));
    }

    function nameOf(state, playerId) {
        const fromGame = gamePlayers(state).find(player => player.id === playerId);
        if (fromGame) return fromGame.name;
        const fromRoom = (state?.players || []).find(player => player.id === playerId);
        return fromRoom ? fromRoom.name : '¿?';
    }

    // Avatar del Arcade si existe; si no, iniciales sobre el color del jugador.
    function face(state, playerId, avatar = noAvatar, size = 32) {
        const name = nameOf(state, playerId);
        const color = playerColor(playerIndex(state, playerId));
        const art = avatar(name, size);
        const inner = art || `<span class="ux-initials">${esc(initials(name))}</span>`;
        return `<span class="ux-face${state?.me?.id === playerId ? ' is-me' : ''}" style="--ux-color:${color};--ux-size:${size}px" title="${esc(name)}">${inner}</span>`;
    }

    function screenOf(state) {
        if (!state) return 'none';
        if (state.phase === 'LOBBY') return 'lobby';
        if (state.phase === 'FINISHED') return 'final';
        const game = state.game;
        if (!game) return 'lobby';
        if (state.waiting) return 'waiting';
        if (game.phase === 'ANSWERING') return state.me?.inGame ? 'round' : 'spectator';
        if (game.phase === 'REVEAL') return 'reveal';
        return 'final';
    }

    function deltaBadge(delta) {
        if (delta === null || delta === undefined) return '<span class="ux-delta is-new">·</span>';
        if (delta > 0) return `<span class="ux-delta is-up" title="Sube ${delta}">▲${delta}</span>`;
        if (delta < 0) return `<span class="ux-delta is-down" title="Baja ${-delta}">▼${-delta}</span>`;
        return '<span class="ux-delta is-same" title="Igual">=</span>';
    }

    // --- Lobby ---------------------------------------------------------------------------

    function chip(action, key, value, label, selected, editable) {
        return `<button type="button" class="ux-chip${selected ? ' is-selected' : ''}" data-ux-action="${action}" data-key="${esc(key)}" data-value="${esc(value)}"${editable ? '' : ' disabled'}>${esc(label)}</button>`;
    }

    function renderSettings(state, { editable = false } = {}) {
        const settings = state.settings || {};
        const rounds = (state.options?.rounds || []).map(value =>
            chip('settings', 'rounds', value, `${value} rondas`, value === settings.rounds, editable)).join('');
        const seconds = (state.options?.answerSeconds || []).map(value =>
            chip('settings', 'answerSeconds', value, `${value} s`, value === settings.answerSeconds, editable)).join('');
        const deck = state.deck
            ? `<div class="ux-setting-row"><span class="ux-setting-label">Mazo</span>
                <span class="ux-deck-info">${esc(state.deck.remaining)} de ${esc(state.deck.total)} tarjetas sin jugar</span>
                ${editable ? '<button type="button" class="ux-chip ux-chip--ghost" data-ux-action="resetDeck">Barajar de nuevo</button>' : ''}
               </div>`
            : '';
        return `<div class="ux-settings">
            <div class="ux-setting-row"><span class="ux-setting-label">Rondas</span><div class="ux-chips">${rounds}</div></div>
            <div class="ux-setting-row"><span class="ux-setting-label">Tiempo</span><div class="ux-chips">${seconds}</div></div>
            ${deck}
            <p class="ux-note">Duración aproximada: <strong>${esc(estimateMinutes(settings))} min</strong></p>
        </div>`;
    }

    function howTo() {
        return `<ol class="ux-steps">
            <li><span class="ux-step-n">1</span><span>Todos recibís el <strong>mismo tema</strong>.</span></li>
            <li><span class="ux-step-n">2</span><span>Escribe en secreto las <strong>8 palabras</strong> que crees que pondrán los demás.</span></li>
            <li><span class="ux-step-n">3</span><span>Cada palabra suma <strong>1 punto por cada persona</strong> que haya escrito lo mismo.</span></li>
        </ol>`;
    }

    // --- UNIMÓVIL -------------------------------------------------------------------------

    function renderModePicker(state) {
        const modes = state.modes || [];
        if (!modes.length) return '';
        const editable = Boolean(state.me?.canManage);
        const buttons = modes.map(mode => `<button type="button" class="ux-chip${state.mode === mode.id ? ' is-active' : ''}" data-ux-action="mode" data-mode="${esc(mode.id)}"${editable ? '' : ' disabled'}>
                ${mode.id === 'unimovil' ? '📱' : '👥'} ${esc(mode.label)}</button>`).join('');
        return `<div class="ux-chips">${buttons}</div>
            <p class="ux-note">${state.mode === 'unimovil'
                ? 'Un solo móvil que pasa de mano en mano: cada uno escribe sus palabras sin que los demás las vean.'
                : 'Cada jugador desde su propio móvil.'}</p>`;
    }

    function renderLocalPlayers(state) {
        const manage = Boolean(state.me?.canManage);
        const list = (state.localPlayers || []).map((player, index) => `
            <div class="ux-lobby-player">
                <span class="ux-face" style="--ux-color:${playerColor(index)};--ux-size:44px"><span class="ux-initials">${esc(initials(player.name))}</span></span>
                <span class="ux-lobby-player__name">${esc(player.name)}</span>
                ${manage ? `<button type="button" class="ux-icon-btn ux-kick" data-ux-action="removeLocal" data-player="${esc(player.id)}" title="Quitar" aria-label="Quitar a ${esc(player.name)}">✕</button>` : ''}
            </div>`).join('');
        return `<div class="ux-lobby-players">${list || '<p class="ux-note">Añade a quienes van a jugar con este móvil.</p>'}</div>
            ${manage ? `<form class="ux-uni-add" data-ux-local-form>
                <input name="name" maxlength="20" autocomplete="off" placeholder="Nombre del jugador" aria-label="Nombre del jugador">
                <button type="submit" class="ux-btn">➕ Añadir</button>
            </form>` : ''}`;
    }

    function renderUniPass(state) {
        const game = state.game;
        const current = game.current;
        const active = game.players.filter(player => !player.left);
        const pending = active.filter(player => !player.submitted);
        const done = active.filter(player => player.submitted);
        return `<section class="ux-stage ux-uni">
            ${current ? renderCard(current.card, { round: game.round, totalRounds: game.totalRounds }) : ''}
            ${pending.length
                ? `<h3 class="ux-h3">📱 ¿Quién tiene el móvil?</h3>
                   <div class="ux-uni-whos">${pending.map(player => `<button type="button" class="ux-uni-who" data-ux-action="actAs" data-player="${esc(player.id)}">
                        ${face(state, player.id, noAvatar, 34)}<span>${esc(player.name)}</span></button>`).join('')}</div>`
                : '<p class="ux-note">Han escrito todos.</p>'}
            ${done.length ? `<p class="ux-note">✔ Ya han escrito: ${done.map(player => esc(player.name)).join(', ')}</p>` : ''}
        </section>`;
    }

    function renderUniHolder(state, actorId) {
        const actor = state.game.players.find(player => player.id === actorId);
        return `<div class="ux-uni-holder">📱 Escribe <strong>${esc(actor?.name)}</strong>
            <button type="button" class="ux-chip ux-chip--ghost" data-ux-action="cancelActAs">No soy yo</button></div>`;
    }

    function renderUniSaved() {
        return `<section class="ux-panel ux-uni ux-uni-saved">
            <div class="ux-uni-lock" aria-hidden="true">🔒</div>
            <h3 class="ux-h3">Palabras guardadas</h3>
            <p class="ux-note">Nadie las verá hasta la revelación. Pasa el móvil.</p>
            <button type="button" class="ux-btn ux-btn--go" data-ux-action="passOn">Hecho, paso el móvil</button>
        </section>`;
    }

    function renderLobby(state, { avatar = noAvatar } = {}) {
        const me = state.me || {};
        const finished = state.phase === 'FINISHED';
        const unimovil = state.mode === 'unimovil';
        const connected = unimovil ? (state.localPlayers || []).length : state.players.filter(player => player.connected).length;
        const canStart = me.canManage && connected >= state.limits.min && connected <= state.limits.max;

        const players = state.players.map(player => `
            <div class="ux-lobby-player${player.connected ? '' : ' is-offline'}">
                ${face(state, player.id, avatar, 44)}
                <span class="ux-lobby-player__name">${esc(player.name)}${player.id === me.id ? ' <small>(tú)</small>' : ''}</span>
                ${player.isHost ? '<span class="ux-tag ux-tag--host" title="Anfitrión">👑</span>' : ''}
                ${!player.connected ? '<span class="ux-tag ux-tag--muted">sin conexión</span>' : '<span class="ux-tag ux-tag--ok">listo</span>'}
                ${me.canManage && player.id !== me.id && !finished ? `<button type="button" class="ux-icon-btn ux-kick" data-ux-action="kick" data-player="${esc(player.id)}" title="Expulsar" aria-label="Expulsar a ${esc(player.name)}">✕</button>` : ''}
            </div>`).join('');

        const empty = Math.max(0, state.limits.min - state.players.length);
        const placeholders = Array.from({ length: empty }, () =>
            '<div class="ux-lobby-player is-placeholder"><span class="ux-face ux-face--empty">?</span><span class="ux-lobby-player__name">Esperando…</span></div>').join('');

        return `<section class="ux-panel ux-lobby">
            <div class="ux-room-code">Código de sala <strong>${esc(state.roomId)}</strong></div>
            ${state.modes ? `<h3 class="ux-h3">Modalidad</h3>${renderModePicker(state)}` : ''}
            <h3 class="ux-h3">${unimovil ? 'Jugadores de este móvil' : 'Jugadores'} <span class="ux-count">${connected}/${state.limits.max}</span> <small>mínimo ${state.limits.min}</small></h3>
            ${unimovil ? renderLocalPlayers(state) : `<div class="ux-lobby-players">${players}${placeholders}</div>`}
            <h3 class="ux-h3">Configuración</h3>
            ${renderSettings(state, { editable: Boolean(me.canManage) })}
            ${me.canManage
                ? `<button type="button" class="ux-btn ux-btn--go" data-ux-action="start"${canStart ? '' : ' disabled'}>Empezar partida</button>
                   ${canStart ? '' : `<p class="ux-note">${unimovil ? `Añade al menos ${state.limits.min} jugadores.` : `Hacen falta al menos ${state.limits.min} jugadores conectados.`}</p>`}`
                : '<p class="ux-note ux-wait">Esperando a que el anfitrión empiece la partida…</p>'}
            <div class="ux-howto-below">
                <p class="ux-tagline">No gana quien es más original, sino quien <strong>conecta mejor</strong> con los demás.</p>
                ${howTo()}
            </div>
        </section>`;
    }

    // --- Tarjeta y ronda -------------------------------------------------------------------

    function renderCard(card, { round, totalRounds, compact = false } = {}) {
        if (!card) return '';
        const art = card.kind === 'illustrated' && card.illustration
            ? `<div class="ux-card__scene" role="img" aria-label="${esc(card.illustration.alt)}">${card.illustration.scene.map((glyph, index) =>
                `<span style="--i:${index}">${esc(glyph)}</span>`).join('')}</div>`
            : `<div class="ux-card__icon" aria-hidden="true">${esc(card.icon || '💬')}</div>`;
        return `<div class="ux-card ux-card--${esc(card.kind)}${compact ? ' is-compact' : ''}" data-family="${esc(card.family || '')}">
            <div class="ux-card__meta">${round ? `Ronda <strong>${esc(round)}</strong> de ${esc(totalRounds)}` : ''}${card.kind === 'illustrated' ? '<span class="ux-card__badge">Ilustrada</span>' : ''}</div>
            ${art}
            <h2 class="ux-card__theme">${esc(card.theme)}</h2>
        </div>`;
    }

    function renderTimer(current) {
        return `<div class="ux-timer" data-deadline="${esc(current.deadline)}" data-total="${esc(current.answerMs)}">
            <div class="ux-timer__bar"></div><span class="ux-timer__text"></span>
        </div>`;
    }

    // Campos (solo cambian al empezar la ronda, al enviar o al marcar
    // errores, para no perder el foco mientras se escribe).
    function renderFields(state, { draft = [], errors = {} } = {}) {
        const game = state.game;
        const current = game.current;
        const my = current.my || {};
        const total = game.wordsPerRound || 8;
        const max = game.maxWordLength || 24;

        if (my.submitted) {
            const words = (my.words || []).map((word, index) =>
                `<div class="ux-locked-word" style="--i:${index}"><span class="ux-field__n">${index + 1}</span>${esc(word)}</div>`).join('');
            return `<div class="ux-sent">
                <div class="ux-sent__title">✔ Palabras enviadas</div>
                <div class="ux-locked">${words}</div>
                <p class="ux-note">Se revelarán cuando todos terminen o se acabe el tiempo.</p>
            </div>`;
        }

        const fields = Array.from({ length: total }, (_, index) => {
            const value = draft[index] ?? '';
            const error = errors[index];
            return `<label class="ux-field${error ? ' has-error' : ''}${String(value).trim() ? ' is-filled' : ''}">
                <span class="ux-field__n" aria-hidden="true">${index + 1}</span>
                <input type="text" class="ux-input" data-ux-index="${index}" value="${esc(value)}" maxlength="${max}"
                    autocomplete="off" autocorrect="off" autocapitalize="sentences" spellcheck="false"
                    enterkeyhint="${index === total - 1 ? 'done' : 'next'}" aria-label="Palabra ${index + 1}"${error ? ` aria-invalid="true"` : ''}>
                ${error ? `<span class="ux-field__error">${esc(error)}</span>` : ''}
            </label>`;
        }).join('');

        return `<form class="ux-form" data-ux-form autocomplete="off" novalidate>
            <div class="ux-fields">${fields}</div>
            <div class="ux-form__footer">
                <span class="ux-left" data-ux-left></span>
                <button type="submit" class="ux-btn ux-btn--go" data-ux-action="submit">Enviar mis ${total}</button>
            </div>
        </form>`;
    }

    function renderRoundStage(state, options = {}) {
        const game = state.game;
        const current = game.current;
        if (!current) return '';
        return `<section class="ux-stage">
            ${renderCard(current.card, { round: game.round, totalRounds: game.totalRounds })}
            ${state.unimovil ? '' : renderTimer(current)}
            ${renderFields(state, options)}
        </section>`;
    }

    // Quién ha enviado (nunca qué) y botón de cierre para el anfitrión.
    function renderRoundStatus(state, { avatar = noAvatar } = {}) {
        const game = state.game;
        const current = game.current;
        if (!current) return '';
        const people = game.players.filter(player => !player.left).map(player => `
            <div class="ux-sender${player.submitted ? ' is-done' : ''}${player.connected ? '' : ' is-offline'}" title="${esc(player.name)}">
                ${face(state, player.id, avatar, 34)}
                <span class="ux-sender__mark">${player.submitted ? '✔' : '✎'}</span>
            </div>`).join('');
        return `<div class="ux-status">
            <div class="ux-status__label"><strong>${esc(current.submittedCount)}</strong>/${esc(current.activeCount)} han enviado</div>
            <div class="ux-senders">${people}</div>
            ${state.me?.canManage ? '<div class="ux-host-tools"><button type="button" class="ux-chip ux-chip--ghost" data-ux-action="close">Cerrar ronda ya</button><button type="button" class="ux-chip ux-chip--ghost ux-chip--danger" data-ux-action="end">Terminar partida</button></div>' : ''}
        </div>`;
    }

    function renderSpectator(state) {
        const current = state.game?.current;
        return `<section class="ux-stage">
            ${current ? renderCard(current.card, { round: state.game.round, totalRounds: state.game.totalRounds }) : ''}
            ${current ? renderTimer(current) : ''}
            <p class="ux-note ux-wait">Estás mirando esta partida. Entrarás en la próxima.</p>
        </section>`;
    }

    function renderWaiting() {
        return '<section class="ux-panel"><p class="ux-note ux-wait">La partida está en pausa hasta que vuelva a conectarse alguien.</p></section>';
    }

    // --- Revelación -------------------------------------------------------------------------

    function tierOf(group, contributors) {
        if (group.unanimous) return 'unanimix';
        if (group.count >= 4 || (contributors > 2 && group.count >= Math.ceil(contributors * 0.6))) return 'big';
        if (group.count >= 2) return 'match';
        return 'solo';
    }

    function renderGroups(state, round, { avatar = noAvatar } = {}) {
        const shared = round.groups.filter(group => group.count > 1);
        const solo = round.groups.filter(group => group.count === 1);
        const maxCount = Math.max(2, ...shared.map(group => group.count));

        const bubbles = shared.map((group, index) => {
            const tier = tierOf(group, round.contributors);
            const scale = 0.85 + (group.count / maxCount) * 0.5;
            const mine = group.playerIds.includes(state.me?.id);
            return `<div class="ux-bubble ux-bubble--${tier}${mine ? ' is-mine' : ''}" style="--i:${index};--scale:${scale.toFixed(2)}">
                ${tier === 'unanimix' ? '<span class="ux-bubble__crown">¡UNANIMIX!</span>' : ''}
                <span class="ux-bubble__word">${esc(group.display)}</span>
                <span class="ux-bubble__count">×${esc(group.count)}</span>
                <span class="ux-bubble__points">+${esc(group.points)} c/u</span>
                <span class="ux-bubble__who">${group.playerIds.map(id => face(state, id, avatar, 24)).join('')}</span>
            </div>`;
        }).join('');

        const lonely = solo.map(group => `<span class="ux-solo${group.playerIds.includes(state.me?.id) ? ' is-mine' : ''}" title="${esc(nameOf(state, group.playerIds[0]))}">${esc(group.display)}</span>`).join('');

        return `<div class="ux-bubbles">${bubbles || '<p class="ux-note">Nadie ha coincidido en esta ronda… ¡mentes muy distintas!</p>'}</div>
            ${lonely ? `<details class="ux-solo-box"><summary>Palabras solitarias (${solo.length}) · 0 puntos</summary><div class="ux-solos">${lonely}</div></details>` : ''}`;
    }

    function renderMyWords(state, round) {
        const mine = round.players?.[state.me?.id];
        if (!mine) return '';
        const words = mine.words.map((word, index) => `
            <div class="ux-myword${word.count > 1 ? ' is-match' : ''}" style="--i:${index}">
                <span class="ux-myword__text">${esc(word.display)}</span>
                <span class="ux-myword__count" title="Personas que la escribieron">${word.count > 1 ? `👥 ${esc(word.count)}` : '—'}</span>
                <span class="ux-myword__pts">+${esc(word.points)}</span>
            </div>`).join('');
        const note = mine.source === 'draft'
            ? '<p class="ux-note">No llegaste a enviar: cuentan las palabras válidas que tenías escritas.</p>'
            : mine.source === 'none' ? '<p class="ux-note">No escribiste ninguna palabra válida en esta ronda.</p>' : '';
        return `<div class="ux-mine">
            <div class="ux-mine__head"><span>Tus palabras</span><span class="ux-mine__total">+${esc(mine.total)} <small>pts</small></span></div>
            ${note}
            <div class="ux-mywords">${words}</div>
        </div>`;
    }

    function renderStandings(state, { avatar = noAvatar, limit = 0, title = 'Clasificación' } = {}) {
        const list = state.game?.standings || [];
        const rows = (limit ? list.slice(0, limit) : list).map((item, index) => `
            <div class="ux-rank${item.id === state.me?.id ? ' is-me' : ''}${item.left ? ' is-left' : ''}" style="--i:${index}">
                <span class="ux-rank__pos">${esc(item.place)}º</span>
                ${face(state, item.id, avatar, 32)}
                <span class="ux-rank__name">${esc(item.name)}${item.left ? ' <small>(salió)</small>' : ''}</span>
                ${deltaBadge(item.delta)}
                <span class="ux-rank__pts">${esc(item.total)}</span>
            </div>`).join('');
        return `<div class="ux-standings"><h3 class="ux-h3">${esc(title)}</h3>${rows}</div>`;
    }

    function renderReveal(state, { avatar = noAvatar } = {}) {
        const game = state.game;
        const round = game.history[game.history.length - 1];
        if (!round) return '';
        return `<section class="ux-reveal">
            ${renderCard(round.card, { round: round.round, totalRounds: game.totalRounds, compact: true })}
            <p class="ux-reason">${esc(REASONS[round.reason] || '')}</p>
            ${renderGroups(state, round, { avatar })}
            <div class="ux-reveal__grid">
                ${renderMyWords(state, round)}
                ${renderStandings(state, { avatar, title: game.isLastRound ? 'Clasificación final' : 'Clasificación provisional' })}
            </div>
        </section>`;
    }

    // Barra de la pausa (cambia a menudo: va aparte para no reiniciar las
    // animaciones de la revelación).
    function renderBreak(state) {
        const game = state.game;
        if (!game || game.phase !== 'REVEAL') return '';
        const me = state.me || {};
        const ready = state.players.find(player => player.id === me.id)?.ready;
        const readyCount = state.players.filter(player => player.ready).length;
        const connectedInGame = state.players.filter(player => player.connected && player.inGame).length;
        const last = game.isLastRound;
        if (state.unimovil) {
            return `<div class="ux-break">
                ${me.canManage ? `<button type="button" class="ux-btn ux-btn--go" data-ux-action="next">${last ? 'Ver resultado final' : 'Siguiente ronda'}</button>${last ? '' : '<button type="button" class="ux-chip ux-chip--ghost ux-chip--danger" data-ux-action="end">Terminar</button>'}` : ''}
            </div>`;
        }
        return `<div class="ux-break">
            <span class="ux-break__timer">${last ? 'Resultado final en' : 'Siguiente ronda en'} <span class="ux-countdown" data-deadline="${esc(state.breakEndsAt || 0)}"></span> s</span>
            ${me.inGame ? `<button type="button" class="ux-btn${ready ? ' is-done' : ' ux-btn--go'}" data-ux-action="ready"${ready ? ' disabled' : ''}>${ready ? `Listo (${readyCount}/${connectedInGame})` : 'Estoy listo'}</button>` : ''}
            ${me.canManage ? `<button type="button" class="ux-chip ux-chip--ghost" data-ux-action="next">${last ? 'Ver resultado final' : 'Saltar'}</button>${last ? '' : '<button type="button" class="ux-chip ux-chip--ghost ux-chip--danger" data-ux-action="end">Terminar</button>'}` : ''}
        </div>`;
    }

    // --- Final -----------------------------------------------------------------------------

    function renderSummary(state) {
        const summary = state.game?.summary;
        if (!summary) return '';
        const pair = summary.bestPair
            ? `<div class="ux-stat"><span class="ux-stat__big">${esc(summary.bestPair.shared)}</span><span>coincidencias entre <strong>${esc(nameOf(state, summary.bestPair.ids[0]))}</strong> y <strong>${esc(nameOf(state, summary.bestPair.ids[1]))}</strong>: la pareja con más sintonía</span></div>`
            : '';
        const biggest = summary.biggest
            ? `<div class="ux-stat"><span class="ux-stat__big">×${esc(summary.biggest.count)}</span><span>la mayor coincidencia: «<strong>${esc(summary.biggest.display)}</strong>» en ${esc(summary.biggest.theme)}</span></div>`
            : '';
        const top = summary.topWords.length
            ? `<div class="ux-topwords">${summary.topWords.map(word => `<span class="ux-topword" title="Ronda ${esc(word.round)}">${esc(word.display)} <small>×${esc(word.count)}${word.theme ? ` · ${esc(word.theme)}` : ''}</small></span>`).join('')}</div>`
            : '';
        return `<div class="ux-summary">
            <h3 class="ux-h3">Estadísticas</h3>
            <div class="ux-stats">
                <div class="ux-stat"><span class="ux-stat__big">${esc(summary.matches)}</span><span>palabras compartidas en ${esc(summary.rounds)} rondas</span></div>
                <div class="ux-stat"><span class="ux-stat__big">${esc(summary.unanimix)}</span><span>¡UNANIMIX! (todos la misma palabra)</span></div>
                ${biggest}
                ${pair}
            </div>
            ${top}
        </div>`;
    }

    function renderHistory(state, { avatar = noAvatar } = {}) {
        const history = state.game?.history || [];
        if (!history.length) return '';
        const rounds = history.map(round => {
            const mine = round.players?.[state.me?.id];
            return `<details class="ux-round-log">
                <summary><span>Ronda ${esc(round.round)} · <strong>${esc(round.card?.theme || '')}</strong></span>${mine ? `<span class="ux-round-log__pts">+${esc(mine.total)}</span>` : ''}</summary>
                ${renderGroups(state, round, { avatar })}
            </details>`;
        }).join('');
        return `<div class="ux-history"><h3 class="ux-h3">Rondas</h3>${rounds}</div>`;
    }

    function renderFinal(state, { avatar = noAvatar } = {}) {
        const game = state.game;
        const me = state.me || {};
        if (!game) return renderLobby(state, { avatar });
        const winners = game.winnerIds || [];
        const standings = game.standings || [];
        const podium = standings.filter(item => item.place <= 3).slice(0, 3).map(item => `
            <div class="ux-podium__step ux-podium__step--${esc(item.place)}">
                ${winners.includes(item.id) ? '<span class="ux-podium__crown">👑</span>' : ''}
                ${face(state, item.id, avatar, item.place === 1 ? 64 : 48)}
                <span class="ux-podium__name">${esc(item.name)}</span>
                <span class="ux-podium__pts">${esc(item.total)} pts</span>
                <span class="ux-podium__block">${esc(item.place)}º</span>
            </div>`).join('');

        let headline;
        if (!winners.length) headline = 'Nadie ha coincidido… ¡revancha!';
        else if (winners.length > 1) headline = `¡Empate! ${winners.map(id => esc(nameOf(state, id))).join(' y ')}`;
        else headline = `¡${esc(nameOf(state, winners[0]))} gana!`;

        return `<section class="ux-final">
            <h2 class="ux-final__title">${headline}</h2>
            <p class="ux-note">${game.finishReason === 'host' ? 'Partida terminada por el anfitrión.' : `${esc(game.history.length)} rondas jugadas.`}</p>
            <div class="ux-podium">${podium}</div>
            ${renderStandings(state, { avatar, title: 'Clasificación final' })}
            ${renderSummary(state)}
            ${renderHistory(state, { avatar })}
        </section>`;
    }

    function renderRematch(state, { avatar = noAvatar } = {}) {
        const me = state.me || {};
        if (state.unimovil) {
            return `<div class="ux-panel ux-rematch">
                <h3 class="ux-h3">¿Otra partida?</h3>
                ${me.canManage ? `${renderSettings(state, { editable: true })}
                    <button type="button" class="ux-btn ux-btn--go" data-ux-action="start">Otra partida con los mismos</button>
                    <button type="button" class="ux-chip ux-chip--ghost" data-ux-action="mode" data-mode="unimovil">Volver al lobby (cambiar jugadores)</button>` : ''}
            </div>`;
        }
        const accepted = state.players.filter(player => player.connected && (player.rematch || player.isHost || (player.id === me.id && me.canManage))).length;
        const myRematch = state.players.find(player => player.id === me.id)?.rematch;
        const rematch = me.canManage
            ? `<button type="button" class="ux-btn ux-btn--go" data-ux-action="start"${accepted >= state.limits.min ? '' : ' disabled'}>Empezar revancha (${accepted})</button>
               <p class="ux-note">Juegan los que acepten la revancha (mínimo ${state.limits.min}). Puedes cambiar la configuración antes.</p>`
            : `<button type="button" class="ux-btn${myRematch ? ' is-done' : ' ux-btn--go'}" data-ux-action="rematch" data-accept="${myRematch ? 'false' : 'true'}">${myRematch ? '✔ Me apunto (pulsa para retirarte)' : 'Me apunto a la revancha'}</button>`;

        return `<div class="ux-panel ux-rematch">
                <h3 class="ux-h3">¿Otra partida?</h3>
                <div class="ux-rematch__people">${state.players.map(player => `<span class="ux-rematch__p${player.rematch || player.isHost ? ' is-in' : ''}">${face(state, player.id, avatar, 28)}${esc(player.name)}</span>`).join('')}</div>
                ${me.canManage ? renderSettings(state, { editable: true }) : ''}
                ${rematch}
            </div>`;
    }

    return {
        escapeHtml: esc,
        PLAYER_COLORS,
        playerColor,
        initials,
        formatSeconds,
        remainingMs,
        estimateMinutes,
        normalizeKey,
        localErrors,
        filledCount,
        nameOf,
        screenOf,
        renderLobby,
        renderModePicker,
        renderLocalPlayers,
        renderUniPass,
        renderUniHolder,
        renderUniSaved,
        renderSettings,
        renderCard,
        renderRoundStage,
        renderFields,
        renderRoundStatus,
        renderSpectator,
        renderWaiting,
        renderReveal,
        renderBreak,
        renderRematch,
        renderStandings,
        renderFinal
    };
});
