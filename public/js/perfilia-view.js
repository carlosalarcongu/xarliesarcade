// PERFILIA · vista. Funciones puras que convierten el estado que envía el
// servidor en HTML. No tocan el DOM ni la red (eso lo hace perfilia.js), así
// que se pueden probar en Node. Todo texto que viene de jugadores o del mazo
// pasa por escapeHtml.
(function exposePerfiliaView(root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.PerfiliaView = api;
})(typeof window !== 'undefined' ? window : globalThis, function factory() {
    'use strict';

    const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ENTITIES[character]);

    const OPTIONS = ['A', 'B', 'C', 'D'];

    // Colores de ficha: vivos y distintos entre sí sobre fondo oscuro.
    const TOKEN_COLORS = ['#ff2d95', '#ffd60a', '#00e5ff', '#7cff4f', '#ff7a00', '#b388ff', '#ff4d4d', '#f5f5f5'];

    const TRACK_LABELS = { rapida: 'Rápida', normal: 'Normal', larga: 'Larga' };

    const REASON_LABELS = {
        hit: 'Acierto',
        sole_hit: 'Único en acertar',
        read_by_others: 'Te han leído',
        extreme_bonus: 'Dilema extremo',
        explosive_double: 'Modo explosivo ×2',
        explosive_miss: 'Explosivo: nadie te acertó',
        brick_bet_won: 'Apuesta del ladrillo ganada',
        brick_bet_lost: 'Apuesta del ladrillo perdida'
    };

    const ERROR_HINTS = {
        too_few_players: 'Hacen falta al menos 3 jugadores conectados.'
    };

    function noAvatar() {
        return '';
    }

    function playerColor(index) {
        return TOKEN_COLORS[((index % TOKEN_COLORS.length) + TOKEN_COLORS.length) % TOKEN_COLORS.length];
    }

    function initials(name) {
        const clean = String(name || '?').trim();
        const parts = clean.split(/\s+/).filter(Boolean);
        const text = parts.length > 1 ? parts[0][0] + parts[1][0] : clean.slice(0, 2);
        return text.toUpperCase();
    }

    function formatSeconds(ms) {
        const seconds = Math.max(0, Math.ceil(ms / 1000));
        return String(seconds);
    }

    // Tiempo restante según el reloj del servidor: offset = serverNow -
    // hora local al recibir el estado.
    function remainingMs(deadline, offset = 0, now = Date.now()) {
        if (!deadline) return 0;
        return Math.max(0, deadline - (now + offset));
    }

    function gamePlayers(state) {
        return state?.game?.players || [];
    }

    function nameOf(state, playerId) {
        const fromGame = gamePlayers(state).find(player => player.id === playerId);
        if (fromGame) return fromGame.name;
        const fromRoom = (state?.players || []).find(player => player.id === playerId);
        return fromRoom ? fromRoom.name : '¿?';
    }

    function colorOf(state, playerId) {
        const index = gamePlayers(state).findIndex(player => player.id === playerId);
        return playerColor(index >= 0 ? index : 0);
    }

    function tokenHtml(state, player, { small = false } = {}) {
        const index = gamePlayers(state).findIndex(item => item.id === player.id);
        const classes = ['pf-token'];
        if (small) classes.push('pf-token--small');
        if (player.explosive) classes.push('is-explosive');
        if (player.isProtagonist) classes.push('is-protagonist');
        if (!player.connected) classes.push('is-offline');
        if (state?.me?.id === player.id) classes.push('is-me');
        return `<span class="${classes.join(' ')}" style="--pf-color:${playerColor(index)}" title="${esc(player.name)}">${esc(initials(player.name))}</span>`;
    }

    // --- Tablero ----------------------------------------------------------------------

    // Recorrido en zigzag: de la salida (0) a la meta (trackLength), en
    // filas de `columns` casillas que alternan sentido.
    function boardLayout(trackLength, redLine, columns = 8) {
        const total = trackLength + 1;
        const cells = [];
        for (let index = 0; index < total; index += 1) {
            const row = Math.floor(index / columns);
            const offset = index % columns;
            const col = row % 2 === 0 ? offset : columns - 1 - offset;
            let kind = 'normal';
            if (index === 0) kind = 'start';
            else if (index === trackLength) kind = 'finish';
            else if (redLine && index >= redLine.start && index <= redLine.last) kind = 'line';
            cells.push({ index, row, col, kind });
        }
        return { cells, rows: Math.ceil(total / columns), columns };
    }

    function renderBoard(state, { columns = 8 } = {}) {
        const game = state?.game;
        if (!game) return '';
        const layout = boardLayout(game.trackLength, game.redLine, columns);
        const byCell = new Map();
        for (const player of game.players) {
            const list = byCell.get(player.position) || [];
            list.push(player);
            byCell.set(player.position, list);
        }

        const cells = layout.cells.map(cell => {
            const tokens = (byCell.get(cell.index) || []).map(player => tokenHtml(state, player, { small: true })).join('');
            let label = String(cell.index);
            if (cell.kind === 'start') label = 'SALIDA';
            if (cell.kind === 'finish') label = 'META';
            const lineStart = cell.kind === 'line' && cell.index === game.redLine.start;
            return `<div class="pf-cell pf-cell--${cell.kind}${lineStart ? ' pf-cell--line-start' : ''}${cell.row % 2 ? ' pf-cell--rev' : ''}" style="grid-row:${cell.row + 1};grid-column:${cell.col + 1}" data-cell="${cell.index}">
                <span class="pf-cell__label">${label}</span>
                <span class="pf-cell__tokens">${tokens}</span>
            </div>`;
        }).join('');

        return `<div class="pf-board" style="--pf-cols:${layout.columns};--pf-rows:${layout.rows}" aria-label="Tablero">
            ${cells}
        </div>
        <div class="pf-board__legend">
            <span class="pf-legend-line">${esc(game.redLine.name)}</span>
            <span>Casillas ${game.redLine.start}–${game.redLine.last}: para cruzar hay que acertar una predicción.</span>
        </div>`;
    }

    function playerBadges(state, player) {
        const badges = [];
        const game = state.game;
        if (player.isProtagonist && game.phase !== 'FINISHED') badges.push('<span class="pf-badge pf-badge--turn" title="Protagonista">🎯</span>');
        if (player.explosive) badges.push('<span class="pf-badge pf-badge--boom" title="Modo explosivo">💥</span>');
        if (player.lineState === 'stopped') badges.push(`<span class="pf-badge pf-badge--line" title="Detenido en la línea">🚧${player.lineMisses ? '×' + player.lineMisses : ''}</span>`);
        if (player.bricks > 0) badges.push('<span class="pf-badge" title="Tiene ladrillo">🧱</span>');
        if (game.phase === 'ANSWERING' && player.hasAnswered) badges.push('<span class="pf-badge pf-badge--ok" title="Ha respondido">✓</span>');
        if (!player.connected) badges.push('<span class="pf-badge pf-badge--off" title="Desconectado">⏸</span>');
        return badges.join('');
    }

    function renderPlayers(state, { avatar = noAvatar } = {}) {
        const game = state?.game;
        if (!game) return '';
        const sorted = [...game.players].sort((a, b) => b.position - a.position || a.turnOrder - b.turnOrder);
        return `<ul class="pf-players">${sorted.map(player => `
            <li class="pf-player${player.id === state.me?.id ? ' is-me' : ''}${player.isProtagonist ? ' is-protagonist' : ''}" style="--pf-color:${colorOf(state, player.id)}">
                ${tokenHtml(state, player)}
                <span class="pf-player__avatar">${avatar(player.name, 28)}</span>
                <span class="pf-player__name">${esc(player.name)}</span>
                <span class="pf-player__badges">${playerBadges(state, player)}</span>
                <span class="pf-player__pos">${player.position}<small>/${game.trackLength}</small></span>
            </li>`).join('')}
        </ul>`;
    }

    // --- Lobby --------------------------------------------------------------------------

    function renderSettings(state, { editable }) {
        const settings = state.settings;
        const options = state.options || {};
        const disabled = editable ? '' : ' disabled';

        const intensities = (options.intensities || []).map(level => `
            <button type="button" class="pf-chip${settings.intensity === level.id ? ' is-active' : ''}" data-pf-action="settings" data-key="intensity" data-value="${esc(level.id)}"${disabled}>
                ${esc(level.label)} <small>+${esc(level.minAge)}</small>
            </button>`).join('');

        const tracks = Object.entries(options.tracks || {}).map(([id, length]) => `
            <button type="button" class="pf-chip${settings.track === id ? ' is-active' : ''}" data-pf-action="settings" data-key="track" data-value="${esc(id)}"${disabled}>
                ${esc(TRACK_LABELS[id] || id)} <small>${esc(length)}</small>
            </button>`).join('');

        const times = (options.answerSeconds || []).map(seconds => `
            <button type="button" class="pf-chip${settings.answerSeconds === seconds ? ' is-active' : ''}" data-pf-action="settings" data-key="answerSeconds" data-value="${esc(seconds)}"${disabled}>
                ${esc(seconds)} s
            </button>`).join('');

        const level = (options.intensities || []).find(item => item.id === settings.intensity);
        const extremeAllowed = !level || level.allowsExtreme;

        return `<div class="pf-settings${editable ? '' : ' is-readonly'}">
            <div class="pf-setting"><span class="pf-setting__label">Intensidad</span><div class="pf-chips">${intensities}</div></div>
            <div class="pf-setting"><span class="pf-setting__label">Recorrido</span><div class="pf-chips">${tracks}</div></div>
            <div class="pf-setting"><span class="pf-setting__label">Tiempo para responder</span><div class="pf-chips">${times}</div></div>
            <div class="pf-setting"><span class="pf-setting__label">Categorías</span><div class="pf-chips">
                <button type="button" class="pf-chip${settings.categories.casual ? ' is-active' : ''}" data-pf-action="category" data-key="casual"${disabled}>Dilema casual</button>
                <button type="button" class="pf-chip pf-chip--danger${settings.categories.extreme && extremeAllowed ? ' is-active' : ''}" data-pf-action="category" data-key="extreme"${editable && extremeAllowed ? '' : ' disabled'}>Dilema extremo</button>
            </div>${extremeAllowed ? '' : '<p class="pf-note">El nivel Suave solo usa dilemas casuales.</p>'}</div>
        </div>`;
    }

    // --- UNIMÓVIL -------------------------------------------------------------------------

    function renderModePicker(state) {
        const modes = state.modes || [];
        if (!modes.length) return '';
        const editable = Boolean(state.me?.isHost);
        const buttons = modes.map(mode => `<button type="button" class="pf-chip${state.mode === mode.id ? ' is-active' : ''}" data-pf-action="mode" data-mode="${esc(mode.id)}"${editable ? '' : ' disabled'}>
                ${mode.id === 'unimovil' ? '📱' : '👥'} ${esc(mode.label)}</button>`).join('');
        return `<div class="pf-setting"><div class="pf-chips">${buttons}</div>
            <p class="pf-note">${state.mode === 'unimovil'
                ? 'Un solo móvil que pasa de mano en mano: cada uno ve solo lo suyo. No da puntos del Arcade.'
                : 'Cada jugador desde su propio móvil.'}</p></div>`;
    }

    function renderLocalPlayers(state) {
        const host = Boolean(state.me?.isHost);
        const list = (state.localPlayers || []).map(player => `
            <li class="pf-lobby-player">
                <span class="pf-lobby-player__avatar"><span class="pf-uni-face">${esc(initials(player.name))}</span></span>
                <span class="pf-lobby-player__name">${esc(player.name)}</span>
                ${host ? `<button type="button" class="pf-icon-btn" data-pf-action="removeLocal" data-player="${esc(player.id)}" title="Quitar" aria-label="Quitar a ${esc(player.name)}">✕</button>` : ''}
            </li>`).join('');
        return `<ul class="pf-lobby-players">${list || '<li class="pf-note">Añade a quienes van a jugar con este móvil.</li>'}</ul>
            ${host ? `<form class="pf-uni-add" data-pf-form="addLocal">
                <input name="name" maxlength="20" autocomplete="off" placeholder="Nombre del jugador" aria-label="Nombre del jugador">
                <button type="submit" class="pf-btn pf-btn--go">➕ Añadir</button>
            </form>` : ''}`;
    }

    // El estado tal como lo vería el jugador local que tiene el móvil: sirve
    // para reutilizar la pantalla de la ronda. No contiene nada secreto (el
    // servidor nunca manda respuestas antes de revelar).
    function actorState(state, actorId) {
        const game = state.game;
        const current = game?.current;
        if (!current) return state;
        const actor = game.players.find(player => player.id === actorId);
        const isProtagonist = current.protagonistId === actorId;
        return {
            ...state,
            me: { ...(state.me || {}), id: actorId, name: actor?.name || '' },
            game: {
                ...game,
                current: {
                    ...current,
                    myRole: isProtagonist ? 'protagonist' : 'guesser',
                    myAnswer: null,
                    canUseJoker: Boolean(isProtagonist && actor && actor.jokers > 0 && !actor.hasAnswered && !current.closed)
                }
            }
        };
    }

    function renderUniPass(state) {
        const game = state.game;
        const current = game.current;
        const protagonist = game.players.find(player => player.id === current.protagonistId);
        const pending = game.players.filter(player => !player.hasAnswered)
            .sort((a, b) => (b.id === current.protagonistId) - (a.id === current.protagonistId));
        const done = game.players.filter(player => player.hasAnswered);
        const buttons = pending.map(player => {
            const isProtagonist = player.id === current.protagonistId;
            return `<button type="button" class="pf-uni-who${isProtagonist ? ' is-protagonist' : ''}" data-pf-action="actAs" data-player="${esc(player.id)}">
                <span class="pf-dot" style="background:${colorOf(state, player.id)}"></span>
                <strong>${esc(player.name)}</strong>
                <small>${isProtagonist ? 'elige qué haría' : 'adivina'}</small>
            </button>`;
        }).join('');
        return `<section class="pf-panel pf-uni">
            <div class="pf-round__head">
                <span class="pf-round__num">Ronda ${game.round}<small>/${game.maxRounds}</small></span>
                ${categoryBadge(current.category, current.card.intensity)}
            </div>
            <div class="pf-dilemma">
                <div class="pf-dilemma__who">Dilema de <strong style="color:${colorOf(state, current.protagonistId)}">${esc(protagonist?.name)}</strong></div>
                <p class="pf-dilemma__prompt">${esc(current.card.prompt)}</p>
            </div>
            ${pending.length
                ? `<h3 class="pf-h3">📱 ¿Quién tiene el móvil?</h3><div class="pf-uni-whos">${buttons}</div>`
                : '<p class="pf-note">Han respondido todos.</p>'}
            ${done.length ? `<p class="pf-note">✔ Ya han respondido: ${done.map(player => esc(player.name)).join(', ')}</p>` : ''}
            ${state.me?.isHost && protagonist?.hasAnswered && pending.length
                ? '<button type="button" class="pf-btn pf-btn--ghost" data-pf-action="close">Cerrar la ronda ya (sin las que faltan)</button>'
                : ''}
        </section>`;
    }

    function renderUniRound(state, { actorId, pendingOption = null } = {}) {
        const actor = state.game.players.find(player => player.id === actorId);
        return `<div class="pf-uni-holder">📱 Tiene el móvil <strong>${esc(actor?.name)}</strong>
                <button type="button" class="pf-btn pf-btn--ghost" data-pf-action="cancelActAs">No soy yo</button></div>
            ${renderRound(actorState(state, actorId), { pendingOption })}`;
    }

    function renderUniSaved() {
        return `<section class="pf-panel pf-uni pf-uni-saved">
            <div class="pf-uni-lock" aria-hidden="true">🔒</div>
            <h3 class="pf-h3">Respuesta guardada</h3>
            <p class="pf-note">Nadie la verá hasta la revelación. Pasa el móvil.</p>
            <button type="button" class="pf-btn pf-btn--go" data-pf-action="passOn">Hecho, paso el móvil</button>
        </section>`;
    }

    function renderUniBreak(state, { throwerId = null } = {}) {
        const game = state.game;
        if (!game || game.phase !== 'REVEAL') return '';
        const targets = state.brickTargets || {};
        let brick = '';
        if (throwerId) {
            brick = `<div class="pf-brick">
                <p class="pf-brick__title">🧱 ${esc(nameOf(state, throwerId))} lanza su ladrillo a…</p>
                <div class="pf-chips">${(targets[throwerId] || []).map(id => `<button type="button" class="pf-chip pf-chip--brick" data-pf-action="brick" data-target="${esc(id)}">${esc(nameOf(state, id))}</button>`).join('')}</div>
                <button type="button" class="pf-btn pf-btn--ghost" data-pf-action="cancelBrick">Cancelar</button>
            </div>`;
        } else {
            const throwers = game.players.filter(player => player.bricks > 0 && (targets[player.id] || []).length);
            if (throwers.length) {
                brick = `<div class="pf-brick">
                    <p class="pf-brick__title">🧱 ¿Alguien lanza su ladrillo?</p>
                    <p class="pf-note">Su objetivo tendrá un dilema extremo con el doble de riesgo. Quien lo lanza apuesta: +2 si le acierta, −2 si falla.</p>
                    <div class="pf-chips">${throwers.map(player => `<button type="button" class="pf-chip pf-chip--brick" data-pf-action="brickAs" data-player="${esc(player.id)}">${esc(player.name)}</button>`).join('')}</div>
                </div>`;
            } else if (game.round + 1 < game.brick.firstRound) {
                brick = `<p class="pf-note">🧱 Los ladrillos se pueden lanzar a partir de la ronda ${esc(game.brick.firstRound)}.</p>`;
            }
        }
        return `<section class="pf-panel pf-break">
            ${brick}
            ${state.me?.isHost && !throwerId ? '<button type="button" class="pf-btn pf-btn--go" data-pf-action="next">Siguiente ronda</button>' : ''}
        </section>`;
    }

    function renderLobby(state, { avatar = noAvatar } = {}) {
        const me = state.me || {};
        const unimovil = state.mode === 'unimovil';
        const connected = unimovil ? (state.localPlayers || []).length : state.players.filter(player => player.connected).length;
        const canStart = me.isHost && connected >= state.limits.min && connected <= state.limits.max;

        const players = state.players.map(player => `
            <li class="pf-lobby-player${player.connected ? '' : ' is-offline'}">
                <span class="pf-lobby-player__avatar">${avatar(player.name, 40)}</span>
                <span class="pf-lobby-player__name">${esc(player.name)}${player.id === me.id ? ' <small>(tú)</small>' : ''}</span>
                ${player.isHost ? '<span class="pf-tag">Anfitrión</span>' : ''}
                ${!player.connected ? '<span class="pf-tag pf-tag--muted">desconectado</span>' : ''}
                ${me.isHost && player.id !== me.id ? `<button type="button" class="pf-icon-btn" data-pf-action="kick" data-player="${esc(player.id)}" title="Expulsar">✕</button>` : ''}
            </li>`).join('');

        return `<section class="pf-panel pf-lobby">
            <div class="pf-room-code">Sala <strong>${esc(state.roomId)}</strong></div>
            ${state.modes ? `<h3 class="pf-h3">Modalidad</h3>${renderModePicker(state)}` : ''}
            <h3 class="pf-h3">${unimovil ? 'Jugadores de este móvil' : 'Jugadores'} <span class="pf-count">${connected}/${state.limits.max}</span></h3>
            ${unimovil ? renderLocalPlayers(state) : `<ul class="pf-lobby-players">${players}</ul>`}
            <h3 class="pf-h3">Configuración</h3>
            ${renderSettings(state, { editable: Boolean(me.isHost) })}
            ${me.isHost
                ? `<button type="button" class="pf-btn pf-btn--go" data-pf-action="start"${canStart ? '' : ' disabled'}>Empezar partida</button>
                   ${canStart ? '' : `<p class="pf-note">${unimovil ? `Añade al menos ${esc(state.limits.min)} jugadores.` : esc(ERROR_HINTS.too_few_players)}</p>`}`
                : '<p class="pf-note">Esperando a que el anfitrión empiece la partida…</p>'}
            <p class="pf-intro pf-intro--below">Cada ronda, un <strong>protagonista</strong> elige en secreto qué haría ante un dilema. Los demás intentan adivinarlo. <strong>Gana quien mejor conoce a los demás</strong>: cada acierto te hace avanzar hacia la meta.</p>
        </section>`;
    }

    // --- Ronda ----------------------------------------------------------------------------

    function categoryBadge(category, intensity) {
        const extreme = category === 'extreme';
        const flames = '🔥'.repeat(Math.max(1, Math.min(3, Number(intensity) || 1)));
        return `<span class="pf-category pf-category--${extreme ? 'extreme' : 'casual'}">${extreme ? 'DILEMA EXTREMO' : 'DILEMA CASUAL'} <span class="pf-flames" aria-label="Intensidad ${esc(intensity)}">${flames}</span></span>`;
    }

    function renderRound(state, { pendingOption = null } = {}) {
        const game = state.game;
        const current = game.current;
        if (!current) return '';

        const protagonistName = nameOf(state, current.protagonistId);
        const role = current.myRole;
        const answered = Boolean(current.myAnswer);
        const selected = current.myAnswer || pendingOption;

        let banner;
        if (role === 'protagonist') {
            banner = `<div class="pf-role pf-role--protagonist">Te toca: elige en secreto lo que harías <strong>de verdad</strong>.</div>`;
        } else if (role === 'guesser') {
            banner = `<div class="pf-role">¿Qué elegirá <strong>${esc(protagonistName)}</strong>?</div>`;
        } else {
            banner = `<div class="pf-role pf-role--muted">Estás mirando: responde ${esc(protagonistName)}.</div>`;
        }

        const explosive = current.explosive
            ? `<div class="pf-explosive-banner">💥 MODO EXPLOSIVO · ladrillo de ${esc(nameOf(state, current.explosive.throwerId))}: si aciertan a ${esc(protagonistName)}, gana el doble; si nadie acierta, retrocede.</div>`
            : '';

        const cards = OPTIONS.map(option => {
            const classes = ['pf-answer'];
            if (selected === option) classes.push('is-selected');
            if (answered) classes.push('is-locked');
            const disabled = answered || role === 'spectator' ? ' disabled' : '';
            return `<button type="button" class="${classes.join(' ')}" data-pf-action="pick" data-option="${option}"${disabled}>
                <span class="pf-answer__letter">${option}</span>
                <span class="pf-answer__text">${esc(current.card.answers[option])}</span>
            </button>`;
        }).join('');

        let footer = '';
        if (role !== 'spectator') {
            if (answered) {
                footer = `<p class="pf-confirmed">${role === 'protagonist' ? 'Respuesta confirmada' : 'Predicción confirmada'}: <strong>${esc(current.myAnswer)}</strong>. Esperando al resto…</p>`;
            } else {
                footer = `<button type="button" class="pf-btn pf-btn--go" data-pf-action="confirm"${pendingOption ? '' : ' disabled'}>${pendingOption ? `Confirmar ${esc(pendingOption)}` : 'Elige una respuesta'}</button>`;
                if (current.canUseJoker) {
                    footer += '<button type="button" class="pf-btn pf-btn--ghost" data-pf-action="joker">🃏 Cambiar tarjeta (1 por partida)</button>';
                }
            }
        }

        const waiting = gamePlayers(state).filter(player => player.connected && !player.hasAnswered).map(player => esc(player.name));

        return `<section class="pf-panel pf-round${current.category === 'extreme' ? ' is-extreme' : ''}">
            <div class="pf-round__head">
                <span class="pf-round__num">Ronda ${game.round}<small>/${game.maxRounds}</small></span>
                ${categoryBadge(current.category, current.card.intensity)}
            </div>
            ${state.unimovil ? '' : `<div class="pf-timer" data-deadline="${esc(current.deadline)}"><div class="pf-timer__bar"></div><span class="pf-timer__text"></span></div>`}
            ${explosive}
            <div class="pf-dilemma">
                <div class="pf-dilemma__who">Dilema de <strong style="color:${colorOf(state, current.protagonistId)}">${esc(protagonistName)}</strong></div>
                <p class="pf-dilemma__prompt">${esc(current.card.prompt)}</p>
            </div>
            ${banner}
            <div class="pf-answers">${cards}</div>
            <div class="pf-round__footer">${footer}</div>
            ${waiting.length ? `<p class="pf-note">Faltan: ${waiting.join(', ')}</p>` : ''}
        </section>`;
    }

    // --- Revelación ---------------------------------------------------------------------

    function describeEvent(state, event) {
        const name = esc(nameOf(state, event.playerId));
        switch (event.type) {
            case 'line_stopped': return `🚧 ${name} frena en ${esc(state.game.redLine.name)}`;
            case 'line_miss': return `🚧 ${name} falla en la línea (−1)`;
            case 'line_crossed': return `🎉 ${name} cruza ${esc(state.game.redLine.name)}`;
            case 'line_forced': return `🚧 ${name} paga la línea y puede seguir`;
            case 'explosive_resolved': return event.read
                ? `💥 Explosión superada: a ${name} le han leído`
                : `💥 Explosión: nadie ha leído a ${name}`;
            default: return '';
        }
    }

    // Orden de la animación: primero la respuesta del protagonista, después
    // cada predicción y por último los movimientos.
    function revealSequence(state) {
        const result = state.game.lastResult;
        if (!result) return [];
        const guessers = gamePlayers(state).filter(player => player.id !== result.protagonistId);
        const steps = [{ kind: 'choice' }];
        for (const player of guessers) steps.push({ kind: 'prediction', playerId: player.id });
        steps.push({ kind: 'moves' });
        return steps;
    }

    function renderReveal(state, { stepMs = 650 } = {}) {
        const game = state.game;
        const result = game.lastResult;
        const current = game.current;
        if (!result || !current) return '';

        const protagonistName = nameOf(state, result.protagonistId);
        const steps = revealSequence(state);
        const delay = index => `style="animation-delay:${index * stepMs}ms"`;

        if (result.void) {
            return `<section class="pf-panel pf-reveal">
                <div class="pf-reveal__void">⏳ ${esc(protagonistName)} no ha respondido a tiempo: ronda anulada.</div>
                ${renderMovesList(state, result, steps.length, stepMs)}
            </section>`;
        }

        const predictions = steps.filter(step => step.kind === 'prediction').map((step, index) => {
            const option = result.predictions[step.playerId] || null;
            const hit = result.hits.includes(step.playerId);
            return `<li class="pf-prediction ${hit ? 'is-hit' : 'is-miss'}" ${delay(index + 1)}>
                <span class="pf-prediction__name" style="color:${colorOf(state, step.playerId)}">${esc(nameOf(state, step.playerId))}</span>
                <span class="pf-prediction__option">${option ? esc(option) : '—'}</span>
                <span class="pf-prediction__mark">${hit ? '✓' : '✗'}</span>
            </li>`;
        }).join('');

        return `<section class="pf-panel pf-reveal${result.category === 'extreme' ? ' is-extreme' : ''}">
            <div class="pf-reveal__head">${categoryBadge(result.category, current.card.intensity)}</div>
            <p class="pf-reveal__prompt">${esc(current.card.prompt)}</p>
            <div class="pf-reveal__choice" ${delay(0)}>
                <span class="pf-reveal__who">${esc(protagonistName)} eligió</span>
                <span class="pf-answer pf-answer--big is-selected">
                    <span class="pf-answer__letter">${esc(result.choice)}</span>
                    <span class="pf-answer__text">${esc(current.card.answers[result.choice])}</span>
                </span>
            </div>
            <ul class="pf-predictions">${predictions}</ul>
            ${result.soleHit ? `<p class="pf-highlight" ${delay(steps.length - 1)}>⭐ ${esc(nameOf(state, result.hits[0]))} es quien mejor conoce a ${esc(protagonistName)}</p>` : ''}
            ${renderMovesList(state, result, steps.length - 1, stepMs)}
        </section>`;
    }

    function renderMovesList(state, result, startStep, stepMs) {
        const moves = result.moves.filter(move => move.delta !== 0 || (result.reasons[move.playerId] || []).length);
        const events = (result.events || []).map(event => describeEvent(state, event)).filter(Boolean);
        if (!moves.length && !events.length) {
            return `<p class="pf-note pf-reveal__step" style="animation-delay:${startStep * stepMs}ms">Nadie se mueve esta ronda.</p>`;
        }

        const rows = moves.map(move => {
            const reasons = (result.reasons[move.playerId] || [])
                .map(item => `${esc(REASON_LABELS[item.reason] || item.reason)} ${item.amount > 0 ? '+' : ''}${esc(item.amount)}`)
                .join(' · ');
            const sign = move.delta > 0 ? '+' : '';
            return `<li class="pf-move ${move.delta > 0 ? 'is-up' : move.delta < 0 ? 'is-down' : ''}">
                <span class="pf-move__name" style="color:${colorOf(state, move.playerId)}">${esc(nameOf(state, move.playerId))}</span>
                <span class="pf-move__delta">${sign}${esc(move.delta)}</span>
                <span class="pf-move__reasons">${reasons}</span>
            </li>`;
        }).join('');

        return `<div class="pf-reveal__step" style="animation-delay:${startStep * stepMs}ms">
            <ul class="pf-moves">${rows}</ul>
            ${events.length ? `<ul class="pf-events">${events.map(text => `<li>${text}</li>`).join('')}</ul>` : ''}
        </div>`;
    }

    // Controles de la pausa: ladrillo y «Listo». Va aparte de la revelación
    // para que actualizarlo no reinicie la animación.
    function renderBreak(state) {
        const game = state.game;
        if (!game || game.phase !== 'REVEAL') return '';
        if (state.waiting) {
            return '<section class="pf-panel pf-break"><p class="pf-note">⏸ Faltan jugadores conectados. La partida sigue cuando vuelva alguien.</p></section>';
        }

        const me = gamePlayers(state).find(player => player.id === state.me?.id);
        const roomMe = (state.players || []).find(player => player.id === state.me?.id);
        const readyCount = (state.players || []).filter(player => player.inGame && player.connected && player.ready).length;
        const total = (state.players || []).filter(player => player.inGame && player.connected).length;

        let brick = '';
        if (me) {
            const targets = game.brick.targets || [];
            if (me.bricks > 0 && targets.length) {
                brick = `<div class="pf-brick">
                    <p class="pf-brick__title">🧱 Lanza tu ladrillo</p>
                    <p class="pf-note">En su próximo turno tendrá un dilema extremo con el doble de riesgo. Tú apuestas: +2 si le aciertas, −2 si fallas.</p>
                    <div class="pf-chips">${targets.map(id => `<button type="button" class="pf-chip pf-chip--brick" data-pf-action="brick" data-target="${esc(id)}">${esc(nameOf(state, id))}</button>`).join('')}</div>
                </div>`;
            } else if (me.bricks > 0 && game.round + 1 < game.brick.firstRound) {
                brick = `<p class="pf-note">🧱 Podrás lanzar tu ladrillo a partir de la ronda ${esc(game.brick.firstRound)}.</p>`;
            }
        }

        const ready = roomMe?.ready
            ? `<p class="pf-confirmed">Listo. Esperando al resto (${readyCount}/${total})…</p>`
            : (me ? `<button type="button" class="pf-btn pf-btn--go" data-pf-action="ready">Listo (${readyCount}/${total})</button>` : '');

        return `<section class="pf-panel pf-break">
            ${brick}
            ${ready}
            <p class="pf-note">Siguiente ronda en <span class="pf-countdown" data-deadline="${esc(state.breakEndsAt || 0)}"></span> s</p>
        </section>`;
    }

    // --- Final ------------------------------------------------------------------------------

    function renderFinal(state, { avatar = noAvatar } = {}) {
        const game = state.game;
        if (!game?.standings) return '';
        const me = state.me || {};
        const winners = game.standings.filter(item => item.winner);
        const reason = game.finishReason === 'round_limit'
            ? `Se ha llegado al límite de ${esc(game.maxRounds)} rondas: gana quien iba primero.`
            : 'Ha llegado a la meta.';

        const rows = game.standings.map(item => `
            <tr class="${item.winner ? 'is-winner' : ''}${item.playerId === me.id ? ' is-me' : ''}">
                <td class="pf-place">${esc(item.place)}º</td>
                <td class="pf-final-name"><span class="pf-dot" style="background:${colorOf(state, item.playerId)}"></span>${esc(item.name)}</td>
                <td>${esc(item.position)}</td>
                <td>${esc(item.stats.correctPredictions)}<small>/${esc(item.stats.predictionsMade)}</small></td>
                <td>${esc(item.stats.soleHits)}</td>
                <td>${esc(item.stats.timesReadByOthers)}</td>
                <td>${esc(item.stats.penalties)}</td>
                <td>${esc(item.stats.bricksThrown)}/${esc(item.stats.bricksReceived)}</td>
            </tr>`).join('');

        const accepted = (state.players || []).filter(player => player.rematch || player.isHost);
        const roomMe = (state.players || []).find(player => player.id === me.id);
        const enough = accepted.filter(player => player.connected).length >= state.limits.min;

        return `<section class="pf-panel pf-final">
            <div class="pf-podium">
                <div class="pf-podium__crown">🏆</div>
                <div class="pf-podium__avatars">${winners.map(item => `<span>${avatar(item.name, 72)}</span>`).join('')}</div>
                <h2 class="pf-podium__name">${winners.map(item => esc(item.name)).join(' y ')}</h2>
                <p class="pf-note">${reason}</p>
            </div>
            <div class="pf-table-wrap"><table class="pf-table">
                <thead><tr><th>#</th><th>Jugador</th><th>Casilla</th><th title="Predicciones acertadas / hechas">Aciertos</th><th title="Único en acertar">Únicos</th><th title="Rondas en que le acertaron como protagonista">Leído</th><th title="Penalizaciones">Penal.</th><th title="Ladrillos lanzados / recibidos">🧱</th></tr></thead>
                <tbody>${rows}</tbody>
            </table></div>
            ${state.unimovil ? `<div class="pf-rematch">
                <h3 class="pf-h3">¿Otra partida?</h3>
                ${me.isHost ? `<button type="button" class="pf-btn pf-btn--go" data-pf-action="start">Otra partida con los mismos</button>
                    <button type="button" class="pf-btn pf-btn--ghost" data-pf-action="mode" data-mode="unimovil">Volver al lobby (cambiar jugadores)</button>` : ''}
            </div>` : `<div class="pf-rematch">
                <h3 class="pf-h3">¿Revancha?</h3>
                <p class="pf-note">Aceptan: ${accepted.map(player => esc(player.name)).join(', ') || 'nadie todavía'}</p>
                ${roomMe && !roomMe.isHost
                    ? (roomMe.rematch
                        ? '<button type="button" class="pf-btn pf-btn--ghost" data-pf-action="rematch" data-accept="false">Ya no quiero revancha</button>'
                        : '<button type="button" class="pf-btn pf-btn--go" data-pf-action="rematch" data-accept="true">¡Quiero revancha!</button>')
                    : ''}
                ${me.isHost
                    ? `<button type="button" class="pf-btn pf-btn--go" data-pf-action="start"${enough ? '' : ' disabled'}>Empezar revancha</button>
                       ${enough ? '' : `<p class="pf-note">Hacen falta ${esc(state.limits.min)} jugadores que acepten.</p>`}`
                    : ''}
            </div>`}
        </section>`;
    }

    // Qué pantalla corresponde al estado.
    function screenOf(state) {
        if (!state) return 'none';
        if (state.phase === 'LOBBY' || !state.game) return 'lobby';
        if (state.phase === 'FINISHED') return 'final';
        if (state.game.phase === 'ANSWERING') return 'round';
        return 'reveal';
    }

    return {
        OPTIONS,
        TOKEN_COLORS,
        REASON_LABELS,
        escapeHtml: esc,
        playerColor,
        initials,
        formatSeconds,
        remainingMs,
        nameOf,
        boardLayout,
        renderBoard,
        renderPlayers,
        renderSettings,
        renderLobby,
        renderRound,
        revealSequence,
        renderReveal,
        renderBreak,
        renderFinal,
        renderModePicker,
        renderLocalPlayers,
        actorState,
        renderUniPass,
        renderUniRound,
        renderUniSaved,
        renderUniBreak,
        describeEvent,
        screenOf
    };
});
