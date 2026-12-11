// SUBASTAX · vista. Funciones puras que convierten el estado del servidor
// (más el estado local del móvil en UNICELULAR) en HTML. No tocan el DOM ni
// la red (eso lo hace subastax.js), así que se prueban en Node.
// Todo texto de jugadores o de la temática LIBRE pasa por esc().
(function exposeSubastaxView(root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.SubastaxView = api;
})(typeof window !== 'undefined' ? window : globalThis, function factory() {
    'use strict';

    const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ENTITIES[character]);
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const COIN = '<span class="sx-coin-mini" aria-hidden="true"></span>';

    function isHost(state) {
        return Boolean(state.me?.isHost);
    }

    function isUni(state) {
        return (state.game?.mode || state.settings?.mode) === 'unicelular';
    }

    function playerById(state, id) {
        return state.game?.players.find(player => player.id === id) || null;
    }

    // --- Pantalla -----------------------------------------------------------------------

    // local: { actingId, saved } (solo UNICELULAR).
    function screenOf(state, local = {}) {
        if (!state) return 'loading';
        if (state.phase === 'LOBBY' || !state.game) return 'lobby';
        const game = state.game;
        if (game.phase === 'FINISHED') return 'final';
        if (isUni(state)) {
            if (local.saved) return 'uni-saved';
            if (local.actingId && (game.phase === 'BIDDING' || game.phase === 'TIEBREAK')) return 'uni-bid';
        }
        return 'table';
    }

    // --- Piezas comunes ----------------------------------------------------------------

    function themeBadge(theme, { big = false } = {}) {
        if (!theme) return '';
        return `<div class="sx-theme${big ? ' sx-theme--big' : ''}" style="--sx-theme:${esc(theme.color || '#6b5b95')}">
            <span class="sx-theme__icon" aria-hidden="true">${esc(theme.icon || '🃏')}</span>
            <span class="sx-theme__text"><small>Temática única</small><strong>${esc(theme.label)}</strong></span>
        </div>`;
    }

    function card(cardData, theme, { size = 'big', extra = '', price = null } = {}) {
        if (!cardData) return '';
        return `<article class="sx-card sx-card--${size}${extra ? ` ${extra}` : ''}" style="--sx-theme:${esc(theme?.color || '#6b5b95')}">
            <div class="sx-card__frame">
                <span class="sx-card__theme">${esc(theme?.label || '')}</span>
                <span class="sx-card__icon" aria-hidden="true">${esc(cardData.icon || '🃏')}</span>
                <strong class="sx-card__name">${esc(cardData.name)}</strong>
                ${cardData.text ? `<span class="sx-card__text">${esc(cardData.text)}</span>` : ''}
                ${price !== null ? `<span class="sx-card__price">${price} ${COIN}</span>` : ''}
            </div>
        </article>`;
    }

    function deck(game) {
        const remaining = Math.max(0, game.remaining);
        const layers = Math.min(6, Math.max(1, Math.ceil(remaining / 3)));
        return `<div class="sx-deck" aria-label="${plural(remaining, 'carta queda', 'cartas quedan')} en el mazo" style="--sx-theme:${esc(game.theme.color)}">
            <div class="sx-deck__stack">
                ${remaining ? Array.from({ length: layers }, (_, i) => `<span class="sx-deck__card" style="--i:${i}"></span>`).join('') : '<span class="sx-deck__empty">Mazo vacío</span>'}
                ${remaining ? `<span class="sx-deck__logo" style="--i:${layers - 1}" aria-hidden="true">${esc(game.theme.icon)}</span>` : ''}
            </div>
            <span class="sx-deck__count"><strong>${remaining}</strong> en el mazo</span>
        </div>`;
    }

    // 20 monedas: las que quedan, brillantes; las gastadas, en hueco.
    function coinRack(player, starting, { spentAnim = 0 } = {}) {
        const coins = [];
        for (let i = 0; i < starting; i += 1) {
            const has = i < player.coins;
            const leaving = !has && i < player.coins + spentAnim;
            coins.push(`<span class="sx-coin${has ? '' : ' is-spent'}${leaving ? ' is-leaving' : ''}" style="--i:${i}"></span>`);
        }
        return `<div class="sx-rack" role="img" aria-label="${plural(player.coins, 'moneda', 'monedas')} de ${starting}">${coins.join('')}</div>`;
    }

    function collection(player, theme, { full = false } = {}) {
        if (!player.collection.length) return '<p class="sx-lectern__empty">Sin artículos todavía</p>';
        return `<ul class="sx-collection${full ? ' sx-collection--full' : ''}">${player.collection.map(item => `
            <li>
                <details class="sx-mini">
                    <summary title="${esc(item.name)} · ${item.price} monedas"><span aria-hidden="true">${esc(item.icon)}</span><em>${esc(item.name)}</em><b>${item.price}</b></summary>
                    ${card(item, theme, { size: 'zoom', price: item.price })}
                </details>
            </li>`).join('')}</ul>`;
    }

    // Atril de un jugador: avatar, nombre, monedas, colección, gastado y ganadas.
    function lectern(state, player, opts = {}) {
        const game = state.game;
        const meId = isUni(state) ? null : state.me?.id;
        const auction = game.auction;
        const bidding = game.phase === 'BIDDING' || game.phase === 'TIEBREAK';
        const inBidding = bidding && auction?.bidders.includes(player.id);
        const done = inBidding && auction.submitted.includes(player.id);
        const status = player.left ? 'Se fue'
            : !player.connected && !isUni(state) ? 'Desconectado'
                : inBidding ? (done ? 'Puja lista 🔒' : 'Pensando…') : '';
        const winner = auction?.outcome?.type === 'win' && auction.outcome.winnerId === player.id;
        const classes = ['sx-lectern'];
        if (player.id === meId) classes.push('is-me');
        if (player.left) classes.push('is-left');
        if (winner && game.phase !== 'BIDDING') classes.push('is-winner');
        if (done) classes.push('is-ready');
        return `<section class="${classes.join(' ')}" data-player="${esc(player.id)}">
            <header class="sx-lectern__head">
                <span class="sx-lectern__avatar">${opts.avatar ? opts.avatar(player.name, 36) : ''}</span>
                <span class="sx-lectern__name"><strong>${esc(player.name)}</strong>${player.id === meId ? '<em>Tú</em>' : ''}</span>
                <span class="sx-lectern__coins" title="Monedas disponibles"><b>${player.coins}</b>${COIN}</span>
            </header>
            ${coinRack(player, game.startingCoins, { spentAnim: opts.spentAnim?.[player.id] || 0 })}
            <div class="sx-lectern__stats">
                <span>Gastado <b>${player.spent}</b></span>
                <span>Ganadas <b>${player.wins}</b></span>
                ${status ? `<span class="sx-lectern__status">${esc(status)}</span>` : ''}
            </div>
            <div class="sx-lectern__shelf">${collection(player, game.theme)}</div>
        </section>`;
    }

    function lecterns(state, opts) {
        const players = state.game.players;
        const meId = isUni(state) ? null : state.me?.id;
        // El atril propio primero en el móvil.
        const ordered = meId ? [...players.filter(p => p.id === meId), ...players.filter(p => p.id !== meId)] : players;
        return `<div class="sx-lecterns sx-lecterns--${players.length}">${ordered.map(player => lectern(state, player, opts)).join('')}</div>`;
    }

    function history(game) {
        if (!game.history.length) return '';
        return `<details class="sx-history">
            <summary>Subastas anteriores (${game.history.length})</summary>
            <ol>${game.history.map(item => `<li>
                <span aria-hidden="true">${esc(item.card.icon)}</span>
                <strong>${esc(item.card.name)}</strong>
                <em>${item.unsold ? 'sin adjudicar' : `${esc(item.winnerName)} · ${item.price} ${COIN}`}</em>
            </li>`).join('')}</ol>
        </details>`;
    }

    // --- Lobby ---------------------------------------------------------------------------

    function renderLobby(state, opts = {}) {
        const host = isHost(state);
        const s = state.settings;
        const o = state.options;
        const uni = s.mode === 'unicelular';
        const dis = host ? '' : ' disabled';

        const modes = o.modes.map(mode => `<button type="button" class="sx-chip${mode.id === s.mode ? ' is-on' : ''}" data-sx-action="settings" data-key="mode" data-value="${mode.id}"${dis}>${esc(mode.label)}</button>`).join('');

        const themes = o.themes.map(theme => `<button type="button" class="sx-theme-pick${theme.id === s.themeId ? ' is-on' : ''}" style="--sx-theme:${esc(theme.color)}" data-sx-action="settings" data-key="themeId" data-value="${esc(theme.id)}"${dis}>
            <span aria-hidden="true">${esc(theme.icon)}</span><strong>${esc(theme.label)}</strong>${theme.size ? `<small>${theme.size} cartas</small>` : '<small>Tu lista</small>'}
        </button>`).join('');

        const free = s.themeId === 'libre' ? `<form class="sx-free" data-sx-form="free">
            <label>Nombre de la temática
                <input name="freeLabel" maxlength="${o.freeLabelMaxLength}" value="${esc(s.freeLabel)}" placeholder="Por ejemplo: Quesos"${dis}>
            </label>
            ${host ? `<label>Artículos (uno por línea, al menos ${o.minDeckSize}, todos de esa temática)
                <textarea name="freeItems" rows="7" placeholder="Manchego&#10;Idiazábal&#10;Cabrales&#10;…">${esc(s.freeItems)}</textarea>
            </label>
            <div class="sx-free__foot">
                <span class="${s.themeReady ? 'sx-ok' : 'sx-warn'}">${s.freeItemCount ?? 0} / ${o.minDeckSize} artículos${s.themeReady ? ' · listo' : ''}</span>
                <button type="submit" class="sx-btn sx-btn--ghost">Guardar temática</button>
            </div>` : `<p class="sx-help">${s.themeReady ? `El anfitrión ha preparado ${s.freeItemCount} artículos.` : 'El anfitrión está escribiendo los artículos…'}</p>`}
            ${!s.themeReady && s.themeError ? `<p class="sx-warn">${esc(s.themeError)}</p>` : ''}
        </form>` : '';

        const people = uni
            ? `<ul class="sx-people">${state.participants.map(p => `<li><span>${opts.avatar ? opts.avatar(p.name, 28) : ''}</span><strong>${esc(p.name)}</strong>${p.hostSeat ? '<em>Dueño del móvil</em>' : host ? `<button type="button" class="sx-x" data-sx-action="removeLocal" data-player="${esc(p.id)}" aria-label="Quitar a ${esc(p.name)}">✕</button>` : ''}</li>`).join('')}</ul>
               ${host && state.participants.length < o.maxPlayers ? `<form class="sx-add" data-sx-form="addLocal"><input name="name" maxlength="20" placeholder="Nombre del siguiente jugador" autocomplete="off"><button type="submit" class="sx-btn sx-btn--ghost">Añadir</button></form>` : ''}`
            : `<ul class="sx-people">${state.players.map(p => `<li class="${p.connected ? '' : 'is-off'}"><span>${opts.avatar ? opts.avatar(p.name, 28) : ''}</span><strong>${esc(p.name)}</strong>${p.isHost ? '<em>Anfitrión</em>' : host ? `<button type="button" class="sx-x" data-sx-action="kick" data-player="${esc(p.id)}" aria-label="Expulsar a ${esc(p.name)}">✕</button>` : ''}</li>`).join('')}</ul>`;

        const count = state.participants.length;
        const canStart = host && s.themeReady && count >= o.minPlayers && count <= o.maxPlayers;
        const why = count < o.minPlayers ? (uni ? 'Añade al menos otro jugador.' : `Hacen falta al menos ${o.minPlayers} jugadores.`)
            : !s.themeReady ? (s.themeError || 'Completa la temática.') : '';

        return `<div class="sx-lobby">
            <section class="sx-panel sx-panel--hero">
                <div class="sx-hero-cards" aria-hidden="true"><span></span><span></span><span></span></div>
                <h2>Mesa de subastas</h2>
                <p>Todos empezáis con <b>${o.startingCoins} monedas</b>. Pujad en secreto por cartas de una única temática y construid vuestra colección. Aquí no hay un ganador: cada uno se lleva lo suyo.</p>
            </section>

            <section class="sx-panel">
                <h3>Modalidad</h3>
                <div class="sx-chips">${modes}</div>
                <p class="sx-help">${uni ? 'Un solo móvil que pasa de mano en mano. Cada puja se hace en una pantalla privada que se oculta antes de pasarlo.' : 'Cada jugador con su dispositivo, en esta misma sala.'}</p>
            </section>

            <section class="sx-panel">
                <h3>Temática <small>una sola para toda la partida</small></h3>
                <div class="sx-theme-grid">${themes}</div>
                ${free}
            </section>

            <section class="sx-panel sx-panel--row">
                <h3>Subastas</h3>
                <div class="sx-stepper">
                    <button type="button" class="sx-btn sx-btn--round" data-sx-action="settings" data-key="auctions" data-value="${s.auctions - 1}"${host && s.auctions > o.auctions.min ? '' : ' disabled'} aria-label="Menos subastas">−</button>
                    <strong>${s.auctions}</strong>
                    <button type="button" class="sx-btn sx-btn--round" data-sx-action="settings" data-key="auctions" data-value="${s.auctions + 1}"${host && s.auctions < o.auctions.max ? '' : ' disabled'} aria-label="Más subastas">+</button>
                </div>
                <span class="sx-help">entre ${o.auctions.min} y ${o.auctions.max} cartas</span>
            </section>

            <section class="sx-panel">
                <h3>Jugadores <small>${count} / ${o.maxPlayers}</small></h3>
                ${people}
            </section>

            <section class="sx-panel sx-panel--note">
                <p>🪙 ${esc(state.rewardNote)}</p>
            </section>

            <div class="sx-lobby__start">
                ${host ? `<button type="button" class="sx-btn sx-btn--gold sx-btn--wide" data-sx-action="start"${canStart ? '' : ' disabled'}>Empezar la subasta</button>${why ? `<p class="sx-help">${esc(why)}</p>` : ''}`
                    : '<p class="sx-help">Esperando a que el anfitrión empiece…</p>'}
            </div>

            ${renderRules(o)}
        </div>`;
    }

    function renderRules(o) {
        return `<details class="sx-panel sx-rules">
            <summary>¿Cómo se juega?</summary>
            <ol>
                <li>El anfitrión elige <b>una temática</b> y cuántas cartas se subastan.</li>
                <li>Sale una carta del mazo. Cada uno ofrece en secreto entre 0 (pasar) y sus monedas. La puja confirmada no se cambia.</li>
                <li>El anfitrión revela todas las pujas a la vez. Gana la más alta y paga exactamente lo que ofreció; los demás no pagan nada.</li>
                <li>Empate en cabeza: solo los empatados vuelven a pujar en secreto, superando su oferta. Si vuelven a empatar o nadie supera, la carta queda sin adjudicar.</li>
                <li>Si todos pasan, nadie la compra y nadie pierde monedas.</li>
                <li>Las ${o.startingCoins} monedas son solo de esta partida: no son Xarcoins.</li>
                <li>Al final no hay podio: cada uno enseña su colección.</li>
            </ol>
        </details>`;
    }

    // --- Mesa ---------------------------------------------------------------------------

    function bidPicker(max, { min = 0, value = 0, title = '', note = '' } = {}) {
        const v = Math.max(0, Math.min(max, value));
        const quick = [...new Set([0, Math.max(min, 1), Math.ceil(max / 4), Math.ceil(max / 2), max])].filter(n => n === 0 || (n >= min && n <= max)).sort((a, b) => a - b);
        return `<div class="sx-bid" data-sx-max="${max}" data-sx-min="${min}">
            ${title ? `<h3>${title}</h3>` : ''}
            ${note ? `<p class="sx-help">${note}</p>` : ''}
            <div class="sx-bid__value">
                <button type="button" class="sx-btn sx-btn--round" data-sx-action="bidStep" data-step="-1" aria-label="Una moneda menos"${v <= 0 ? ' disabled' : ''}>−</button>
                <output class="sx-bid__amount" aria-live="polite"><b>${v}</b><small>${v === 1 ? 'moneda' : 'monedas'}</small></output>
                <button type="button" class="sx-btn sx-btn--round" data-sx-action="bidStep" data-step="1" aria-label="Una moneda más"${v >= max ? ' disabled' : ''}>+</button>
            </div>
            <div class="sx-bid__risk" aria-hidden="true">${Array.from({ length: max }, (_, i) => `<span class="sx-coin${i < v ? ' is-risk' : ' is-safe'}"></span>`).join('')}</div>
            <div class="sx-chips sx-chips--center">${quick.map(n => `<button type="button" class="sx-chip${n === v ? ' is-on' : ''}" data-sx-action="bidSet" data-value="${n}">${n === 0 ? 'Paso' : n === max ? `Todo (${n})` : n}</button>`).join('')}</div>
            <button type="button" class="sx-btn sx-btn--gold sx-btn--wide" data-sx-action="sendBid"${v > 0 && v < min ? ' disabled' : ''}>${v === 0 ? 'Confirmar: paso' : `Confirmar puja de ${v}`}</button>
            <p class="sx-help">Una vez confirmada no se puede cambiar.</p>
        </div>`;
    }

    function outcomeBanner(state) {
        const auction = state.game.auction;
        const outcome = auction.outcome;
        if (!outcome) return '';
        const resolved = state.game.phase === 'RESOLVED';
        if (outcome.type === 'win') {
            return `<div class="sx-outcome sx-outcome--win">${resolved ? '🔨 Adjudicada a' : 'Puja más alta:'} <b>${esc(outcome.winnerName)}</b> por <b>${outcome.price}</b> ${COIN}${outcome.viaTiebreak ? ' <em>(desempate)</em>' : ''}</div>`;
        }
        if (outcome.type === 'tie') {
            const names = outcome.tied.map(id => esc(playerById(state, id)?.name || '')).join(', ');
            return `<div class="sx-outcome sx-outcome--tie">Empate a <b>${outcome.price}</b> entre ${names}. ${outcome.able.length < outcome.tied.length ? 'Quien no tiene saldo para superar queda fuera.' : ''}</div>`;
        }
        const text = outcome.reason === 'all_passed' ? 'Todos han pasado: nadie la compra.'
            : outcome.reason === 'tie_again' ? 'Nuevo empate: la carta queda sin adjudicar.'
                : 'Nadie puede superar la oferta: queda sin adjudicar.';
        return `<div class="sx-outcome sx-outcome--none">${text}</div>`;
    }

    function bidsBoard(state) {
        const auction = state.game.auction;
        if (!auction.bids) return '';
        const max = Math.max(0, ...auction.bids.map(item => item.amount));
        const row = (item, extra = '') => `<li class="${item.amount === max && max > 0 ? 'is-top' : ''}${extra}" style="--d:${0}"><span>${esc(item.name)}</span><b>${item.amount === 0 ? 'Paso' : `${item.amount} ${COIN}`}</b></li>`;
        const main = [...auction.bids].sort((a, b) => b.amount - a.amount);
        const tie = auction.tiebreak?.bids ? [...auction.tiebreak.bids].sort((a, b) => b.amount - a.amount) : null;
        return `<div class="sx-bids">
            <h4>Pujas</h4>
            <ol class="sx-bids__list">${main.map((item, i) => row(item).replace('--d:0', `--d:${i}`)).join('')}</ol>
            ${tie ? `<h4>Desempate</h4><ol class="sx-bids__list">${tie.map((item, i) => `<li style="--d:${i}"><span>${esc(item.name)}</span><b>${item.amount === 0 ? 'Se retira' : `${item.amount} ${COIN}`}</b></li>`).join('')}</ol>` : ''}
        </div>`;
    }

    function myBidArea(state, local) {
        const game = state.game;
        const auction = game.auction;
        if (isUni(state)) return uniPassPanel(state);
        const me = playerById(state, state.me?.id);
        if (!me || me.left) return '<p class="sx-help sx-center">Estás mirando la subasta.</p>';
        if (game.phase === 'BIDDING') {
            if (auction.myBids?.main !== null && auction.myBids?.main !== undefined) {
                return `<div class="sx-locked">🔒 Tu puja: <b>${auction.myBids.main === 0 ? 'paso' : `${auction.myBids.main} monedas`}</b><small>Esperando a los demás…</small></div>`;
            }
            return bidPicker(me.coins, { value: local.amount ?? 0, title: '¿Cuánto ofreces?' });
        }
        if (game.phase === 'TIEBREAK') {
            const tb = auction.tiebreak;
            if (!tb.ids.includes(me.id)) return '<p class="sx-help sx-center">Desempate en curso entre los empatados…</p>';
            if (auction.myBids?.tiebreak !== null && auction.myBids?.tiebreak !== undefined) {
                return `<div class="sx-locked">🔒 Tu desempate: <b>${auction.myBids.tiebreak === 0 ? 'te retiras' : `${auction.myBids.tiebreak} monedas`}</b><small>Esperando…</small></div>`;
            }
            return bidPicker(me.coins, { min: tb.previous + 1, value: local.amount ?? 0, title: 'Desempate', note: `Supera tu oferta de ${tb.previous} (como mucho ${me.coins}) o retírate con 0.` });
        }
        return '';
    }

    // UNICELULAR: lista de quién falta. Tocar tu nombre abre tu pantalla privada.
    function uniPassPanel(state) {
        const game = state.game;
        if (game.phase !== 'BIDDING' && game.phase !== 'TIEBREAK') return '';
        const auction = game.auction;
        const people = auction.bidders.map(id => playerById(state, id)).filter(Boolean);
        return `<div class="sx-pass">
            <h3>📱 Pasad el móvil</h3>
            <p class="sx-help">${game.phase === 'TIEBREAK' ? 'Desempate: solo pujan los empatados.' : 'Cada uno toca su nombre, puja en privado y devuelve el móvil.'}</p>
            <div class="sx-pass__list">${people.map(p => {
                const done = auction.submitted.includes(p.id);
                return `<button type="button" class="sx-pass__who${done ? ' is-done' : ''}" data-sx-action="actAs" data-player="${esc(p.id)}"${done ? ' disabled' : ''}>
                    <strong>${esc(p.name)}</strong><small>${done ? 'Puja guardada 🔒' : 'Toca para pujar'}</small>
                </button>`;
            }).join('')}</div>
        </div>`;
    }

    function hostBar(state) {
        if (!isHost(state)) return '';
        const game = state.game;
        const auction = game.auction;
        let main = '';
        if (game.phase === 'BIDDING' || game.phase === 'TIEBREAK') {
            const waiting = auction.pendingConnected.length;
            const offline = auction.pending.length - waiting;
            main = `<button type="button" class="sx-btn sx-btn--gold" data-sx-action="reveal"${waiting ? ' disabled' : ''}>Revelar pujas</button>
                <span class="sx-help">${waiting ? `Faltan ${waiting}` : 'Todos han pujado'}${offline ? ` · ${offline} sin conexión contará${offline === 1 ? '' : 'n'} como pase` : ''}</span>`;
        } else if (game.phase === 'REVEAL') {
            main = auction.outcome?.type === 'tie'
                ? '<button type="button" class="sx-btn sx-btn--gold" data-sx-action="tiebreak">Abrir desempate</button>'
                : `<button type="button" class="sx-btn sx-btn--gold" data-sx-action="confirm">${auction.outcome?.type === 'win' ? 'Confirmar adjudicación' : 'Marcar sin adjudicar'}</button>`;
        } else if (game.phase === 'RESOLVED') {
            main = `<button type="button" class="sx-btn sx-btn--gold" data-sx-action="next">${auction.number >= game.totalAuctions ? 'Ver colecciones finales' : 'Siguiente artículo'}</button>`;
        }
        return main ? `<div class="sx-hostbar"><span class="sx-hostbar__tag">Anfitrión</span>${main}</div>` : '';
    }

    function phaseLine(state) {
        const game = state.game;
        const auction = game.auction;
        const label = {
            BIDDING: 'Pujas abiertas',
            TIEBREAK: 'Desempate',
            REVEAL: 'Pujas reveladas',
            RESOLVED: auction.outcome?.type === 'win' ? 'Adjudicada' : 'Sin adjudicar'
        }[game.phase] || '';
        return `<div class="sx-phase"><span>Subasta <b>${auction.number}</b> de ${game.totalAuctions}</span><span class="sx-phase__tag sx-phase__tag--${game.phase.toLowerCase()}">${label}</span></div>`;
    }

    function renderTable(state, opts = {}) {
        const game = state.game;
        const auction = game.auction;
        const revealed = game.phase === 'REVEAL' || game.phase === 'RESOLVED';
        const sold = game.phase === 'RESOLVED' && auction.outcome?.type === 'win';
        return `<div class="sx-table">
            ${themeBadge(game.theme)}
            ${phaseLine(state)}
            <div class="sx-stage">
                ${deck(game)}
                <div class="sx-stage__card" data-sx-card="${esc(auction.card.id)}">
                    ${card(auction.card, game.theme, { extra: `${opts.fresh ? 'is-drawn' : ''}${sold ? ' is-sold' : ''}` })}
                </div>
            </div>
            ${revealed ? `<div class="sx-reveal">${outcomeBanner(state)}${bidsBoard(state)}</div>` : ''}
            <div class="sx-action">${myBidArea(state, opts.local || {})}</div>
            ${hostBar(state)}
            <h3 class="sx-section-title">Atriles</h3>
            ${lecterns(state, opts)}
            ${history(game)}
        </div>`;
    }

    // --- UNICELULAR: pantallas privadas ------------------------------------------------

    function renderUniBid(state, local = {}) {
        const game = state.game;
        const player = playerById(state, local.actingId);
        if (!player) return '';
        const tb = game.phase === 'TIEBREAK' ? game.auction.tiebreak : null;
        if (!local.confirmed) {
            return `<div class="sx-private sx-private--gate">
                <span class="sx-private__eye" aria-hidden="true">🙈</span>
                <h2>Turno de ${esc(player.name)}</h2>
                <p>Comprueba que nadie más mira la pantalla.</p>
                <button type="button" class="sx-btn sx-btn--gold sx-btn--wide" data-sx-action="uniReady">Soy ${esc(player.name)}: mostrar mi puja</button>
                <button type="button" class="sx-btn sx-btn--ghost" data-sx-action="cancelActAs">No soy yo</button>
            </div>`;
        }
        return `<div class="sx-private">
            <div class="sx-private__head"><strong>${esc(player.name)}</strong><span>${player.coins} ${COIN} disponibles</span></div>
            ${card(game.auction.card, game.theme, { size: 'mid' })}
            ${bidPicker(player.coins, tb
                ? { min: tb.previous + 1, value: local.amount ?? 0, title: 'Desempate', note: `Supera ${tb.previous} (como mucho ${player.coins}) o retírate con 0.` }
                : { value: local.amount ?? 0, title: '¿Cuánto ofreces?' })}
            <button type="button" class="sx-btn sx-btn--ghost" data-sx-action="cancelActAs">Volver sin pujar</button>
        </div>`;
    }

    function renderUniSaved() {
        return `<div class="sx-private sx-private--gate">
            <span class="sx-private__eye" aria-hidden="true">🔒</span>
            <h2>Puja guardada</h2>
            <p>Ya no se ve en esta pantalla. Pasa el móvil al siguiente jugador.</p>
            <button type="button" class="sx-btn sx-btn--gold sx-btn--wide" data-sx-action="passOn">Hecho: pasar el móvil</button>
        </div>`;
    }

    // --- Final -----------------------------------------------------------------------------

    function renderFinal(state, opts = {}) {
        const game = state.game;
        const sum = game.summary;
        const curious = sum ? sum.curiosities : {};
        const facts = [];
        const names = list => list.map(esc).join(', ');
        if (curious.mostItems) facts.push(['🧺', 'Más artículos', `${names(curious.mostItems.players)} (${curious.mostItems.value})`]);
        if (curious.highestBid) facts.push(['🔥', 'Puja más alta', `${names(curious.highestBid.players)} (${curious.highestBid.value})`]);
        if (curious.biggestPurchase) facts.push(['💎', 'Mayor inversión', `${esc(curious.biggestPurchase.player)}: ${esc(curious.biggestPurchase.card)} por ${curious.biggestPurchase.value}`]);
        if (curious.mostCoinsKept) facts.push(['🐷', 'Más monedas guardadas', `${names(curious.mostCoinsKept.players)} (${curious.mostCoinsKept.value})`]);
        if (curious.mostPasses) facts.push(['🙅', 'Más pases', `${names(curious.mostPasses.players)} (${curious.mostPasses.value})`]);
        facts.push(['📦', 'Sin adjudicar', String(curious.unsold ?? 0)]);

        const byId = new Map((sum?.players || []).map(item => [item.id, item]));
        const rewards = state.rewards || [];
        const shelves = game.players.map(player => {
            const extra = byId.get(player.id) || {};
            const fav = extra.favourite;
            return `<section class="sx-final-lectern" style="--sx-theme:${esc(game.theme.color)}">
                <header>
                    <span>${opts.avatar ? opts.avatar(player.name, 44) : ''}</span>
                    <strong>${esc(player.name)}</strong>
                    ${player.left ? '<em>Se fue</em>' : ''}
                </header>
                <div class="sx-final-lectern__nums">
                    <span><b>${player.collection.length}</b>artículos</span>
                    <span><b>${player.coins}</b>monedas</span>
                    <span><b>${player.spent}</b>gastadas</span>
                    <span><b>${extra.highestBid ?? 0}</b>puja máx.</span>
                </div>
                ${fav ? `<p class="sx-final-lectern__fav">Su gran apuesta: <b>${esc(fav.cardName)}</b> (${fav.amount}) ${fav.won ? '— ¡conseguida!' : '— se le escapó'}</p>` : '<p class="sx-final-lectern__fav">No pujó por nada: estrategia zen.</p>'}
                ${collection(player, game.theme, { full: true })}
            </section>`;
        }).join('');

        return `<div class="sx-final">
            ${themeBadge(game.theme, { big: true })}
            <h2 class="sx-final__title">Colecciones finales</h2>
            <p class="sx-help sx-center">Aquí no hay ganador: comparad lo que se ha llevado cada uno.</p>
            <div class="sx-final__grid">${shelves}</div>
            <section class="sx-panel">
                <h3>Curiosidades</h3>
                <ul class="sx-facts">${facts.map(([icon, label, value]) => `<li><span aria-hidden="true">${icon}</span><small>${label}</small><b>${value}</b></li>`).join('')}</ul>
            </section>
            <section class="sx-panel">
                <h3>Resumen de las subastas</h3>
                <ol class="sx-recap">${game.history.map(item => `<li><span aria-hidden="true">${esc(item.card.icon)}</span><strong>${esc(item.card.name)}</strong><em>${item.unsold ? 'sin adjudicar' : `${esc(item.winnerName)} · ${item.price}`}</em></li>`).join('')}</ol>
            </section>
            <section class="sx-panel sx-panel--note">
                ${rewards.length ? `<p>🪙 Xarcoins: ${rewards.map(item => `<b>${esc(item.player)}</b> +${item.points}`).join(' · ')}</p>`
                    : `<p>🪙 ${game.history.length === game.totalAuctions ? 'Esta partida no da Xarcoins a ninguna cuenta verificada.' : 'La partida terminó antes de tiempo: sin Xarcoins.'}</p>`}
            </section>
            ${isHost(state) ? '<button type="button" class="sx-btn sx-btn--gold sx-btn--wide" data-sx-action="rematch">Organizar otra partida</button>' : '<p class="sx-help sx-center">El anfitrión puede organizar otra partida en esta sala.</p>'}
        </div>`;
    }

    return {
        escapeHtml: esc,
        screenOf,
        renderLobby,
        renderTable,
        renderUniBid,
        renderUniSaved,
        renderFinal,
        themeBadge,
        coinRack
    };
});
