// A-X-F · vista. Funciones puras que convierten el estado que envía el
// servidor (más el estado local del móvil en UNIMÓVIL) en HTML. No tocan el
// DOM ni la red (eso lo hace axf.js), así que se pueden probar en Node.
// Todo texto que viene de jugadores o de la categoría LIBRE pasa por esc().
(function exposeAxfView(root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.AxfView = api;
})(typeof window !== 'undefined' ? window : globalThis, function factory() {
    'use strict';

    const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ENTITIES[character]);

    // Escala cromática 1-10: rojos → naranjas → amarillos → verdes →
    // turquesas. Cada par consecutivo se distingue a simple vista y cada
    // número tiene su color de texto con contraste suficiente.
    const NOTE_COLORS = Object.freeze([
        null,
        { bg: '#d7263d', ink: '#ffffff' },
        { bg: '#ef5b25', ink: '#ffffff' },
        { bg: '#f58b1f', ink: '#1a1206' },
        { bg: '#f9b61b', ink: '#1a1206' },
        { bg: '#f4dd2a', ink: '#1a1206' },
        { bg: '#b5d334', ink: '#13200a' },
        { bg: '#6cc04a', ink: '#0c1f08' },
        { bg: '#2e9e5b', ink: '#ffffff' },
        { bg: '#14a3a0', ink: '#ffffff' },
        { bg: '#1683c6', ink: '#ffffff' }
    ]);

    function noteColor(note) {
        return NOTE_COLORS[note] || { bg: '#64748b', ink: '#ffffff' };
    }

    // Solo variables CSS en línea (el color lo pone la hoja de estilos).
    function noteVars(note) {
        const color = noteColor(note);
        return `--axf-note-bg:${color.bg};--axf-note-ink:${color.ink}`;
    }

    function noAvatar() {
        return '';
    }

    function initials(name) {
        const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
        return (parts.length > 1 ? parts[0][0] + parts[1][0] : String(name || '?').slice(0, 2)).toUpperCase();
    }

    // Avatar del Arcade si lo hay; si no, iniciales (jugadores de UNIMÓVIL).
    function face(name, avatar, size = 32) {
        const html = (avatar || noAvatar)(name, size);
        return html || `<span class="axf-face" style="--axf-size:${size}px" aria-hidden="true">${esc(initials(name))}</span>`;
    }

    function formatNumber(value, digits = 1) {
        if (value === null || value === undefined || Number.isNaN(value)) return '—';
        const rounded = Number(value).toFixed(digits);
        return rounded.replace(/\.0+$/, '').replace('.', ',');
    }

    function signed(value) {
        if (value === null || value === undefined) return '—';
        return value > 0 ? `+${value}` : String(value);
    }

    function isHost(state) {
        return Boolean(state?.me?.isHost);
    }

    function isUnimovil(state) {
        return (state?.game?.mode || state?.settings?.mode) === 'unimovil';
    }

    // --- Pantalla actual -------------------------------------------------------------

    // local (solo UNIMÓVIL): { peek: { note, protagonistId } | null,
    //   actingId: string | null, saved: boolean }
    function screenOf(state, local = {}) {
        if (!state) return 'loading';
        if (state.phase === 'LOBBY') return 'lobby';
        const game = state.game;
        if (!game) return 'loading';
        if (game.phase === 'FINISHED') return 'final';
        if (game.phase === 'REVEAL') return game.practice ? 'practice' : 'reveal';
        if (game.phase === 'WAITING') return 'waiting';

        // GUESSING
        const turn = game.turn;
        if (game.practice) return 'practice';
        if (isUnimovil(state)) {
            if (!turn.interventionDone) return local.peek ? 'uni-note' : 'uni-pass';
            if (local.saved) return 'uni-saved';
            if (local.actingId) return 'uni-guess';
            return 'uni-pick';
        }
        if (turn.isProtagonist) return 'protagonist';
        if (turn.mustPredict) return 'guess';
        return 'watch';
    }

    // --- Piezas comunes -----------------------------------------------------------------

    function renderCategory(state) {
        const category = state?.game?.category || state?.settings?.category;
        if (!category) return '';
        return `<div class="axf-category" title="Categoría de la partida">
            <span class="axf-category__emoji" aria-hidden="true">${esc(category.emoji || '✍️')}</span>
            <span class="axf-category__label"><small>Categoría</small><strong>${esc(category.label)}</strong></span>
        </div>`;
    }

    function renderTurnInfo(state) {
        const game = state?.game;
        if (!game || game.phase === 'FINISHED') return '';
        const mode = game.mode === 'unimovil' ? 'UNIMÓVIL' : game.practice ? 'PRÁCTICA' : 'MULTIJUGADOR';
        return `<div class="axf-turninfo">
            <span>Turno <strong>${game.turnNumber}</strong> de ${game.totalTurns}</span>
            <span>Ronda ${game.turn?.round ?? '—'} de ${game.rounds}</span>
            <span class="axf-badge">${mode}</span>
        </div>`;
    }

    function renderTop(state) {
        if (!state?.game || state.phase === 'LOBBY') return '';
        return `<div class="axf-top">${renderCategory(state)}${renderTurnInfo(state)}</div>`;
    }

    function rewardBadge(state) {
        if (state.rewarded) return '<span class="axf-reward is-on">🪙 Da Xarcoins: 5 por participar y 5 más al ganador</span>';
        const reason = isUnimovil(state) ? 'UNIMÓVIL no da Xarcoins' : 'La práctica individual no da Xarcoins';
        return `<span class="axf-reward is-off">🚫 ${reason}</span>`;
    }

    // Escala 1-10 decorativa (logo, lobby).
    function renderScaleStrip() {
        let html = '';
        for (let note = 1; note <= 10; note++) html += `<i style="${noteVars(note)}">${note}</i>`;
        return `<div class="axf-strip" aria-hidden="true">${html}</div>`;
    }

    // --- Abanico de colores -----------------------------------------------------------------

    // Diez varillas desde un mismo eje, del 1 (izquierda) al 10 (derecha).
    function renderFan({ selected = null, locked = false, label = 'Elige la nota' } = {}) {
        let blades = '';
        for (let note = 1; note <= 10; note++) {
            const isSelected = selected === note;
            blades += `<button type="button" class="axf-blade${isSelected ? ' is-selected' : ''}"
                style="${noteVars(note)};--axf-i:${note - 1}"
                data-axf-action="pick" data-note="${note}"
                aria-label="Nota ${note}" aria-pressed="${isSelected}" ${locked ? 'disabled' : ''}>
                <span class="axf-blade__num">${note}</span>
            </button>`;
        }
        return `<div class="axf-fan${locked ? ' is-locked' : ''}${selected ? ' has-selection' : ''}" role="group" aria-label="${esc(label)}">
            ${blades}
            <span class="axf-fan__pivot" aria-hidden="true"></span>
        </div>`;
    }

    function renderProgress(state, { avatar } = {}) {
        const game = state.game;
        const turn = game?.turn;
        if (!turn) return '';
        const answered = new Set(turn.progress.answeredIds || []);
        const chips = game.players
            .filter(player => player.id !== turn.protagonistId)
            .map(player => `<li class="axf-chip${answered.has(player.id) ? ' is-done' : ''}${player.connected ? '' : ' is-away'}">
                ${face(player.name, avatar, 22)}<span>${esc(player.name)}</span>
                <b aria-label="${answered.has(player.id) ? 'Ha respondido' : 'Pendiente'}">${answered.has(player.id) ? '✓' : '…'}</b>
            </li>`).join('');
        return `<section class="axf-progress" aria-label="Progreso de las respuestas">
            <h3>Respuestas <strong>${turn.progress.answered}/${turn.progress.expected}</strong></h3>
            <ul>${chips}</ul>
        </section>`;
    }

    function renderHostBar(state) {
        if (!isHost(state) || !state.game) return '';
        const game = state.game;
        const turn = game.turn;
        const buttons = [];

        if (game.phase === 'WAITING') {
            buttons.push(`<button type="button" class="axf-btn axf-btn--primary" data-axf-action="startTurn">▶ Comenzar el turno</button>`);
            if (turn && !turn.protagonistConnected) {
                buttons.push(`<button type="button" class="axf-btn" data-axf-action="postpone">⏭ Pasar su turno al final</button>`);
            }
        } else if (game.phase === 'GUESSING') {
            if (!game.practice) {
                buttons.push(`<button type="button" class="axf-btn axf-btn--primary" data-axf-action="reveal" ${game.canReveal ? '' : 'disabled'}>
                    ✨ Revelar resultados</button>`);
            }
            if (turn && !turn.protagonistConnected && !game.practice && game.mode !== 'unimovil') {
                buttons.push(`<button type="button" class="axf-btn" data-axf-action="postpone">⏭ Pasar su turno al final</button>`);
            }
        } else if (game.phase === 'REVEAL' && !game.practice) {
            const last = game.remainingTurns <= 0;
            buttons.push(`<button type="button" class="axf-btn axf-btn--primary" data-axf-action="next">
                ${last ? '🏁 Ver la clasificación' : '➡ Siguiente turno'}</button>`);
        }
        if (game.phase !== 'FINISHED') {
            buttons.push(`<button type="button" class="axf-btn axf-btn--ghost" data-axf-action="finish">Terminar partida</button>`);
        }
        return buttons.length ? `<div class="axf-hostbar" role="group" aria-label="Controles del anfitrión">${buttons.join('')}</div>` : '';
    }

    // --- Lobby ---------------------------------------------------------------------------------

    // freeOpen: el anfitrión ha pulsado LIBRE y aún no ha guardado el texto.
    function renderLobby(state, { avatar, freeOpen = false } = {}) {
        const host = isHost(state);
        const settings = state.settings;
        const unimovil = settings.mode === 'unimovil';
        const disabled = host ? '' : 'disabled';

        const modes = state.options.modes.map(mode => `<button type="button" class="axf-seg${settings.mode === mode.id ? ' is-active' : ''}"
            data-axf-action="settings" data-key="mode" data-value="${esc(mode.id)}" aria-pressed="${settings.mode === mode.id}" ${disabled}>
            ${mode.id === 'unimovil' ? '📱' : '👥'} ${esc(mode.label)}</button>`).join('');

        const showFree = settings.categoryId === 'libre' || (host && freeOpen);
        const activeId = showFree ? 'libre' : settings.categoryId;
        const categories = state.options.categories.map(category => `<button type="button"
            class="axf-cat${activeId === category.id ? ' is-active' : ''}"
            data-axf-action="category" data-category="${esc(category.id)}" aria-pressed="${activeId === category.id}" ${disabled}>
            <span aria-hidden="true">${esc(category.emoji)}</span>${esc(category.id === 'libre' ? 'LIBRE' : category.label)}</button>`).join('');

        const free = showFree
            ? `<form class="axf-free" data-axf-form="free">
                <label for="axfFreeText">Tu categoría</label>
                <div><input id="axfFreeText" name="freeText" maxlength="${state.options.freeCategoryMaxLength}" autocomplete="off"
                    value="${esc(settings.freeText)}" placeholder="Por ejemplo: Series de los 90" ${disabled}>
                <button type="submit" class="axf-btn" ${disabled}>Guardar</button></div>
            </form>`
            : '';

        const people = unimovil
            ? `<ul class="axf-people">${state.localPlayers.map(player => `<li>${face(player.name, null, 30)}<span>${esc(player.name)}</span>
                    ${host ? `<button type="button" class="axf-x" data-axf-action="removeLocal" data-player="${esc(player.id)}" aria-label="Quitar a ${esc(player.name)}">✕</button>` : ''}</li>`).join('')
                    || '<li class="axf-empty">Añade a quienes van a jugar con este móvil.</li>'}</ul>
               ${host ? `<form class="axf-addlocal" data-axf-form="addLocal">
                    <input name="name" maxlength="20" autocomplete="off" placeholder="Nombre del jugador" aria-label="Nombre del jugador">
                    <button type="submit" class="axf-btn">➕ Añadir</button></form>` : ''}`
            : `<ul class="axf-people">${state.players.map(player => `<li class="${player.connected ? '' : 'is-away'}">
                    ${face(player.name, avatar, 30)}<span>${esc(player.name)}</span>
                    ${player.isHost ? '<em title="Anfitrión" aria-label="Anfitrión">👑</em>' : ''}
                    ${host && !player.isHost ? `<button type="button" class="axf-x" data-axf-action="kick" data-player="${esc(player.id)}" aria-label="Expulsar a ${esc(player.name)}">✕</button>` : ''}
                </li>`).join('')}</ul>`;

        const count = state.participantCount;
        const startHint = count === 0
            ? (unimovil ? 'Añade al menos un jugador.' : 'Esperando participantes…')
            : count === 1 ? 'Con una sola persona se juega en modo práctica (sin predicciones).' : `${count} participantes · ${count * settings.rounds} turnos`;

        return `<section class="axf-lobby">

            <div class="axf-card">
                <h3>${unimovil ? '📱 Jugadores de este móvil' : '👥 Participantes'} <small>${count}/${state.options.maxPlayers}</small></h3>
                ${people}
            </div>

            <div class="axf-card">
                <h3>Modalidad</h3>
                <div class="axf-segs">${modes}</div>
                <p class="axf-help">${unimovil
                    ? 'Un solo móvil que pasa de mano en mano: cada uno ve solo lo suyo.'
                    : 'Cada participante juega desde su propio dispositivo.'}</p>
                ${rewardBadge(state)}
            </div>

            <div class="axf-card">
                <h3>Categoría</h3>
                <div class="axf-cats">${categories}</div>
                ${free}
            </div>

            <div class="axf-card axf-rounds">
                <h3>Rondas <small>notas que transmitirá cada jugador</small></h3>
                <div class="axf-stepper">
                    <button type="button" class="axf-step" data-axf-action="settings" data-key="rounds" data-value="${settings.rounds - 1}"
                        aria-label="Menos rondas" ${host && settings.rounds > state.options.rounds.min ? '' : 'disabled'}>−</button>
                    <strong aria-live="polite">${settings.rounds}</strong>
                    <button type="button" class="axf-step" data-axf-action="settings" data-key="rounds" data-value="${settings.rounds + 1}"
                        aria-label="Más rondas" ${host && settings.rounds < state.options.rounds.max ? '' : 'disabled'}>+</button>
                </div>
            </div>

            <div class="axf-startbar">
                <span>${esc(startHint)}</span>
                ${host
                    ? `<button type="button" class="axf-btn axf-btn--primary axf-btn--big" data-axf-action="start" ${count ? '' : 'disabled'}>Empezar partida</button>`
                    : '<span class="axf-wait">El anfitrión empezará la partida.</span>'}
            </div>

            <div class="axf-hero">
                ${renderScaleStrip()}
                <p>Uno recibe una <strong>nota secreta del 1 al 10</strong> y dice en voz alta algo de la categoría que la transmita sin decir el número. Los demás adivinan la nota. Puntúa quien adivina… y quien se hace entender.</p>
            </div>
        </section>`;
    }

    // --- Turno -------------------------------------------------------------------------------------

    function renderWaiting(state, { avatar } = {}) {
        const turn = state.game.turn;
        const away = turn && !turn.protagonistConnected;
        return `<section class="axf-stage axf-waiting">
            <p class="axf-kicker">Siguiente protagonista</p>
            <div class="axf-protagonist">${face(turn?.protagonistName, avatar, 72)}<strong>${esc(turn?.protagonistName)}</strong></div>
            ${away ? '<p class="axf-warn">Se ha desconectado. Podemos esperar o pasar su turno al final.</p>' : ''}
            <p class="axf-help">${isHost(state) ? 'Comienza el turno cuando estéis listos.' : 'Esperando a que el anfitrión comience el turno.'}</p>
        </section>`;
    }

    function renderNoteCard(note, { covered = false, caption = 'Tu nota secreta' } = {}) {
        return `<div class="axf-notecard${covered ? ' is-covered' : ''}" style="${noteVars(note)}">
            <small>${esc(caption)}</small>
            <strong class="axf-notecard__num">${covered ? '?' : note}</strong>
            <span class="axf-notecard__scale">${covered ? 'Toca para verla' : `de 10`}</span>
        </div>`;
    }

    // Multijugador: el protagonista ve su nota (tapada hasta que la toca).
    function renderProtagonist(state, { shown = false, avatar } = {}) {
        const turn = state.game.turn;
        return `<section class="axf-stage axf-protagonist-view">
            <p class="axf-kicker">¡Te toca transmitir!</p>
            <button type="button" class="axf-notebtn" data-axf-action="toggleNote" aria-pressed="${shown}"
                aria-label="${shown ? 'Ocultar mi nota' : 'Ver mi nota'}">
                ${renderNoteCard(turn.note, { covered: !shown })}
            </button>
            <p class="axf-instruction">Di en voz alta algo de <strong>${esc(state.game.category.label)}</strong> que valga un <strong>${shown ? turn.note : '…'}</strong> sobre 10. Sin decir el número.</p>
            ${renderProgress(state, { avatar })}
        </section>`;
    }

    function renderGuess(state, { selection = null, avatar } = {}) {
        const turn = state.game.turn;
        return `<section class="axf-stage axf-guess">
            <div class="axf-protagonist is-small">${face(turn.protagonistName, avatar, 40)}
                <span><small>Habla</small><strong>${esc(turn.protagonistName)}</strong></span></div>
            <p class="axf-instruction">Escucha su intervención sobre <strong>${esc(state.game.category.label)}</strong>. ¿Qué nota crees que le ha tocado?</p>
            ${renderFan({ selected: selection })}
            <div class="axf-pickbar">
                <span class="axf-readout${selection ? '' : ' is-empty'}" style="${selection ? noteVars(selection) : ''}">${selection ? selection : '—'}</span>
                <button type="button" class="axf-btn axf-btn--primary axf-btn--big" data-axf-action="sendPrediction" ${selection ? '' : 'disabled'}>Enviar predicción</button>
            </div>
            ${renderProgress(state, { avatar })}
        </section>`;
    }

    function renderWatch(state, { avatar } = {}) {
        const turn = state.game.turn;
        const sent = turn.myPrediction;
        return `<section class="axf-stage axf-watch">
            ${sent ? `<div class="axf-sent" style="${noteVars(sent)}"><span>Tu predicción</span><strong>${sent}</strong><small>🔒 Enviada y bloqueada</small></div>`
                : `<div class="axf-protagonist">${face(turn.protagonistName, avatar, 56)}<strong>${esc(turn.protagonistName)}</strong></div>`}
            <p class="axf-help">${sent ? 'Esperando al resto…' : 'Escuchando la intervención.'}</p>
            ${renderProgress(state, { avatar })}
        </section>`;
    }

    // --- UNIMÓVIL ----------------------------------------------------------------------------------

    function renderUniPass(state) {
        const turn = state.game.turn;
        return `<section class="axf-stage axf-uni">
            <div class="axf-shield" aria-hidden="true">📱</div>
            <p class="axf-kicker">Pasa el móvil a</p>
            <h2 class="axf-bigname">${esc(turn.protagonistName)}</h2>
            <p class="axf-help">Que nadie más mire la pantalla.</p>
            <button type="button" class="axf-btn axf-btn--primary axf-btn--big" data-axf-action="peekNote">
                Soy ${esc(turn.protagonistName)}: ver mi nota</button>
        </section>`;
    }

    function renderUniNote(state, { note }) {
        const turn = state.game.turn;
        return `<section class="axf-stage axf-uni">
            <p class="axf-kicker">${esc(turn.protagonistName)}, tu nota es</p>
            ${renderNoteCard(note)}
            <p class="axf-instruction">Di en voz alta algo de <strong>${esc(state.game.category.label)}</strong> que valga un <strong>${note}</strong>. Cuando termines, oculta la nota.</p>
            <button type="button" class="axf-btn axf-btn--primary axf-btn--big" data-axf-action="hideNote">🙈 He terminado: ocultar la nota</button>
        </section>`;
    }

    function renderUniPick(state) {
        const game = state.game;
        const turn = game.turn;
        const answered = new Set(turn.progress.answeredIds || []);
        const pending = game.players.filter(player => player.id !== turn.protagonistId && !answered.has(player.id));
        const done = game.players.filter(player => answered.has(player.id));
        return `<section class="axf-stage axf-uni">
            <p class="axf-kicker">Predicciones ${turn.progress.answered}/${turn.progress.expected}</p>
            ${pending.length
                ? `<h2 class="axf-bigtitle">¿Quién tiene el móvil?</h2>
                   <div class="axf-whos">${pending.map(player => `<button type="button" class="axf-who" data-axf-action="actAs" data-player="${esc(player.id)}">
                        ${face(player.name, null, 40)}<span>${esc(player.name)}</span></button>`).join('')}</div>`
                : `<h2 class="axf-bigtitle">¡Todos han predicho!</h2><p class="axf-help">Revelad los resultados juntos.</p>`}
            ${done.length ? `<p class="axf-done">✓ Ya han respondido: ${done.map(player => esc(player.name)).join(', ')}</p>` : ''}
        </section>`;
    }

    function renderUniGuess(state, { actingId, selection = null }) {
        const game = state.game;
        const player = game.players.find(item => item.id === actingId);
        return `<section class="axf-stage axf-guess">
            <p class="axf-kicker">Turno de</p>
            <h2 class="axf-bigname">${esc(player?.name)}</h2>
            <p class="axf-instruction">¿Qué nota tenía <strong>${esc(game.turn.protagonistName)}</strong>?</p>
            ${renderFan({ selected: selection })}
            <div class="axf-pickbar">
                <span class="axf-readout${selection ? '' : ' is-empty'}" style="${selection ? noteVars(selection) : ''}">${selection ? selection : '—'}</span>
                <button type="button" class="axf-btn axf-btn--primary axf-btn--big" data-axf-action="sendPrediction" ${selection ? '' : 'disabled'}>Confirmar</button>
            </div>
            <button type="button" class="axf-btn axf-btn--ghost" data-axf-action="cancelActAs">No soy yo</button>
        </section>`;
    }

    function renderUniSaved() {
        return `<section class="axf-stage axf-uni">
            <div class="axf-shield" aria-hidden="true">🔒</div>
            <h2 class="axf-bigtitle">Predicción guardada</h2>
            <p class="axf-help">Nadie la verá hasta la revelación. Pasa el móvil.</p>
            <button type="button" class="axf-btn axf-btn--primary axf-btn--big" data-axf-action="passOn">Hecho, paso el móvil</button>
        </section>`;
    }

    // --- Práctica ---------------------------------------------------------------------------------

    function renderPractice(state, { shown = true } = {}) {
        const game = state.game;
        const note = game.phase === 'REVEAL' ? game.result?.note : game.turn?.note;
        const last = game.remainingTurns <= (game.phase === 'REVEAL' ? 0 : 1);
        return `<section class="axf-stage axf-practice">
            <p class="axf-kicker">Práctica individual · sin Xarcoins</p>
            <button type="button" class="axf-notebtn" data-axf-action="toggleNote" aria-pressed="${shown}">
                ${renderNoteCard(note, { covered: !shown, caption: 'Nota para practicar' })}
            </button>
            <p class="axf-instruction">Piensa algo de <strong>${esc(game.category.label)}</strong> que valga un <strong>${shown ? note : '…'}</strong> y dilo en voz alta.</p>
            <button type="button" class="axf-btn axf-btn--primary axf-btn--big" data-axf-action="practiceNext">${last ? 'Terminar práctica' : 'Otra nota'}</button>
        </section>`;
    }

    // --- Revelación -------------------------------------------------------------------------------

    // Escala con la nota real, la media y cada predicción.
    function renderScale(result) {
        const pos = value => `${((value - 1) / 9) * 100}%`;
        const ticks = Array.from({ length: 10 }, (_, i) => `<span style="${noteVars(i + 1)}">${i + 1}</span>`).join('');
        const dots = result.predictions.map((row, index) => `<i class="axf-dot" style="left:${pos(row.value)};--axf-stack:${result.predictions
            .slice(0, index).filter(other => other.value === row.value).length}" title="${esc(row.name)}: ${row.value}">${esc(initials(row.name))}</i>`).join('');
        return `<div class="axf-scale" aria-hidden="true">
            <div class="axf-scale__bar">${ticks}</div>
            <div class="axf-scale__marks">
                ${dots}
                ${result.mean !== null ? `<b class="axf-mean" style="left:${pos(result.mean)}">media ${formatNumber(result.mean, 2)}</b>` : ''}
                <b class="axf-real" style="left:${pos(result.note)}">▼</b>
            </div>
        </div>`;
    }

    function renderReveal(state, { avatar } = {}) {
        const result = state.game.result;
        const rows = [...result.predictions].sort((a, b) => b.points - a.points || a.distance - b.distance)
            .map(row => `<tr class="${row.exact ? 'is-exact' : ''}">
                <th scope="row">${face(row.name, avatar, 26)}<span>${esc(row.name)}</span></th>
                <td><span class="axf-pill" style="${noteVars(row.value)}">${row.value}</span></td>
                <td>${row.exact ? '🎯 exacto' : `a ${row.distance}`}</td>
                <td class="axf-pts">${signed(row.points)}</td>
            </tr>`).join('');
        return `<section class="axf-stage axf-reveal">
            <p class="axf-kicker">${esc(result.protagonistName)} tenía un…</p>
            <div class="axf-bignote" style="${noteVars(result.note)}"><strong>${result.note}</strong></div>
            ${renderScale(result)}
            <div class="axf-summary">
                <div><small>Media de las predicciones</small><strong>${formatNumber(result.mean, 2)}</strong></div>
                <div class="${(result.protagonistPoints ?? 0) < 0 ? 'is-negative' : ''}"><small>Puntos de ${esc(result.protagonistName)}</small>
                    <strong>${signed(result.protagonistPoints)}</strong></div>
            </div>
            ${rows ? `<table class="axf-table"><thead><tr><th scope="col">Jugador</th><th scope="col">Dijo</th><th scope="col">Distancia</th><th scope="col">Puntos</th></tr></thead>
                <tbody>${rows}</tbody></table>` : '<p class="axf-help">Nadie llegó a predecir en este turno.</p>'}
            <p class="axf-formula">Adivinar: 10 − 2 × distancia (mínimo 0). Protagonista: 10 − 2 × |media − nota|, redondeado.</p>
        </section>`;
    }

    // --- Final ---------------------------------------------------------------------------------------

    function renderFinal(state, { avatar } = {}) {
        const game = state.game;
        const standings = game.standings || [];
        const stats = game.stats || {};
        const winners = standings.filter(row => row.winner);
        const rewards = new Map((state.rewards || []).map(item => [item.player.toLowerCase(), item.points]));

        const rows = standings.map(row => `<tr class="${row.winner ? 'is-winner' : ''}">
            <td class="axf-place">${row.winner ? '👑' : row.place}</td>
            <th scope="row">${face(row.name, avatar, 30)}<span class="axf-who-name"><span>${esc(row.name)}</span>
                ${rewards.has(row.name.toLowerCase()) ? `<small class="axf-coins">+${rewards.get(row.name.toLowerCase())} 🪙</small>` : ''}</span></th>
            <td class="axf-pts">${row.totalPoints}</td>
            <td>${row.exactHits}</td>
            <td>${formatNumber(row.averageDistance, 2)}</td>
            <td>${row.protagonistTurns}</td>
            <td>${signed(row.protagonistPoints)}</td>
        </tr>`).join('');

        const stat = (label, value) => `<div class="axf-stat"><small>${label}</small><strong>${value}</strong></div>`;
        const best = stats.bestTurn;
        const agree = stats.greatestAgreement;

        return `<section class="axf-stage axf-final">
            ${game.practice
                ? '<h2 class="axf-bigtitle">Práctica terminada</h2>'
                : `<div class="axf-winner">${winners.map(row => `<div>${face(row.name, avatar, 72)}<strong>${esc(row.name)}</strong></div>`).join('')}
                    <p>${winners.length > 1 ? '¡Empate en cabeza!' : '¡Gana la partida!'}</p></div>`}
            ${game.practice ? '' : `<div class="axf-tablewrap"><table class="axf-table axf-standings">
                <thead><tr><th scope="col">#</th><th scope="col">Jugador</th><th scope="col">Puntos</th><th scope="col" title="Predicciones exactas">🎯</th>
                <th scope="col" title="Diferencia media">Dif.</th><th scope="col" title="Veces protagonista">Prot.</th><th scope="col" title="Puntos como protagonista">Pts prot.</th></tr></thead>
                <tbody>${rows}</tbody></table></div>`}
            <div class="axf-stats">
                ${stat('Nota media asignada', formatNumber(stats.averageNote, 2))}
                ${game.practice ? '' : stat('Nota media percibida', formatNumber(stats.averagePrediction, 2))}
                ${game.practice ? '' : stat('Error medio al transmitir', formatNumber(stats.transmissionError, 2))}
                ${game.practice ? '' : stat('Predicciones exactas', stats.exactPercent === null ? '—' : `${formatNumber(stats.exactPercent, 0)} %`)}
                ${game.practice ? '' : stat('Predicciones', stats.predictionCount ?? 0)}
                ${stat('Turnos jugados', stats.turnsPlayed ?? 0)}
            </div>
            ${best ? `<p class="axf-highlight">⭐ <strong>Mejor turno:</strong> ${esc(best.protagonistName)} transmitió un ${best.note} (media ${formatNumber(best.mean, 2)}, ${signed(best.protagonistPoints)}).</p>` : ''}
            ${agree ? `<p class="axf-highlight">🤝 <strong>Mayor coincidencia:</strong> con ${esc(agree.protagonistName)} (nota ${agree.note}) todos dijeron entre ${Math.min(...agree.values)} y ${Math.max(...agree.values)}.</p>` : ''}
            ${state.rewarded && !(state.rewards || []).length && !game.practice ? '<p class="axf-help">La partida terminó antes de tiempo: no hay Xarcoins.</p>' : ''}
            ${!state.rewarded ? `<p class="axf-help">${isUnimovil(state) ? 'UNIMÓVIL' : 'La práctica'} no da Xarcoins.</p>` : ''}
            ${isHost(state) ? '<button type="button" class="axf-btn axf-btn--primary axf-btn--big" data-axf-action="rematch">🔁 Otra partida</button>'
                : '<p class="axf-help">El anfitrión puede preparar otra partida.</p>'}
        </section>`;
    }

    return {
        NOTE_COLORS,
        escapeHtml: esc,
        noteColor,
        screenOf,
        renderTop,
        renderFan,
        renderLobby,
        renderWaiting,
        renderProtagonist,
        renderGuess,
        renderWatch,
        renderUniPass,
        renderUniNote,
        renderUniPick,
        renderUniGuess,
        renderUniSaved,
        renderPractice,
        renderReveal,
        renderFinal,
        renderHostBar,
        formatNumber
    };
});
