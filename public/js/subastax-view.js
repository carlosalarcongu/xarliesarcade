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

    function screenOf(state) {
        if (!state) return 'loading';
        if (state.phase === 'LOBBY' || !state.game) return 'lobby';
        const game = state.game;
        if (game.phase === 'FINISHED') return 'final';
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
        const leading = game.phase === 'BIDDING' && auction?.leaderId === player.id;
        const status = player.left ? 'Se fue'
            : !player.connected && !isUni(state) ? 'Desconectado'
                : leading ? `Gana con ${auction.highBid}` : '';
        const winner = auction?.outcome?.type === 'win' && auction.outcome.winnerId === player.id;
        const classes = ['sx-lectern'];
        if (player.id === meId) classes.push('is-me');
        if (player.left) classes.push('is-left');
        if (winner && game.phase === 'RESOLVED') classes.push('is-winner');
        if (leading) classes.push('is-leading');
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
                <p>Todos empezáis con <b>${o.startingCoins} monedas</b>. Pujad en directo por cartas de una única temática y construid vuestra colección. Aquí no hay un ganador: cada uno se lleva lo suyo.</p>
            </section>

            <section class="sx-panel">
                <h3>Modalidad</h3>
                <div class="sx-chips">${modes}</div>
                <p class="sx-help">${uni ? 'Una sola pantalla para todos: pujáis hablando y el anfitrión asigna cada carta al ganador.' : 'Cada jugador con su dispositivo: la puja se sube en directo desde cada móvil.'}</p>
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
                <li>Sale una carta del mazo y la puja es abierta: todos veis en directo cuánto va y quién la lleva.</li>
                <li>Multijugador: sube la puja con el botón grande (+1) o los pequeños (+2, +3, +4), sin pasarte de tus monedas. El anfitrión la cierra cuando nadie sube más.</li>
                <li>Unicelular: una sola pantalla para todos. Pujáis en voz alta y el anfitrión asigna la carta al ganador por el precio acordado.</li>
                <li>Quien gana paga su puja; los demás no pagan nada. Si nadie puja, la carta queda sin adjudicar.</li>
                <li>Las ${o.startingCoins} monedas son solo de esta partida: no son Xarcoins.</li>
                <li>Al final no hay podio: cada uno enseña su colección.</li>
            </ol>
        </details>`;
    }

    // --- Mesa ---------------------------------------------------------------------------

    // Marcador de la puja en directo.
    function liveBid(state) {
        const auction = state.game.auction;
        const sold = state.game.phase === 'RESOLVED';
        const outcome = auction.outcome;
        if (sold) {
            return outcome?.type === 'win'
                ? `<div class="sx-live sx-live--sold"><small>🔨 Adjudicada</small><strong>${esc(outcome.winnerName)}</strong><b>${outcome.price} ${COIN}</b></div>`
                : '<div class="sx-live sx-live--none"><small>Sin adjudicar</small><strong>Nadie se la ha llevado</strong></div>';
        }
        if (!auction.leaderId) {
            return `<div class="sx-live sx-live--empty"><small>Puja actual</small><strong>Sin pujas</strong><span>${isUni(state) ? 'Pujad en voz alta' : 'Abre la puja con 1 moneda o más'}</span></div>`;
        }
        const meLeads = !isUni(state) && auction.leaderId === state.me?.id;
        return `<div class="sx-live${meLeads ? ' is-mine' : ''}" data-sx-bid="${auction.highBid}:${esc(auction.leaderId)}">
            <small>Puja actual</small>
            <b class="sx-live__amount">${auction.highBid} ${COIN}</b>
            <strong>${meLeads ? 'La llevas tú' : esc(auction.leaderName)}</strong>
        </div>`;
    }

    function bidLog(state) {
        const log = state.game.auction.log;
        if (!log.length || state.game.mode === 'unicelular') return '';
        return `<ol class="sx-log" aria-label="Últimas pujas">${[...log].reverse().map((item, i) => `<li class="${i === 0 ? 'is-top' : ''}"><span>${esc(item.name)}</span><b>${item.amount}</b></li>`).join('')}</ol>`;
    }

    // MULTIJUGADOR: botón grande +1 y pequeños +2, +3, +4.
    function raisePanel(state) {
        const game = state.game;
        if (game.phase !== 'BIDDING') return '';
        const me = playerById(state, state.me?.id);
        const steps = game.auction.canRaise;
        if (!me || me.left || !steps) return '<p class="sx-help sx-center">Estás mirando la subasta.</p>';
        const [first, ...rest] = steps;
        const leading = game.auction.leaderId === me.id;
        const hint = leading ? 'Vas ganando: espera a que alguien te supere.'
            : !first.ok ? `No te llega para pujar ${first.amount} (tienes ${me.coins}).`
                : `Tienes ${me.coins} monedas.`;
        return `<div class="sx-raise">
            <button type="button" class="sx-btn sx-btn--gold sx-raise__main" data-sx-action="raise" data-step="1" data-expected="${game.auction.highBid}"${first.ok ? '' : ' disabled'}>
                <span>Subir 1</span><b>Pujar ${first.amount} ${COIN}</b>
            </button>
            <div class="sx-raise__more">${rest.map(item => `<button type="button" class="sx-btn sx-raise__small" data-sx-action="raise" data-step="${item.step}" data-expected="${game.auction.highBid}"${item.ok ? '' : ' disabled'}>+${item.step}<small>${item.amount}</small></button>`).join('')}</div>
            <p class="sx-help sx-center">${esc(hint)}</p>
        </div>`;
    }

    // UNICELULAR: una pantalla para todos; se puja hablando y el anfitrión
    // asigna la carta. local: { assignId, price }.
    function assignPanel(state, local = {}) {
        const game = state.game;
        if (game.phase !== 'BIDDING') return '';
        if (!isHost(state)) return '<p class="sx-help sx-center">El anfitrión asigna la carta cuando acabéis de pujar.</p>';
        const players = game.players.filter(player => !player.left);
        const chosen = players.find(player => player.id === local.assignId) || null;
        const max = chosen ? chosen.coins : 0;
        const price = chosen ? Math.max(1, Math.min(max, local.price || 1)) : 0;
        return `<div class="sx-assign">
            <h3>¿Quién se la lleva?</h3>
            <p class="sx-help">Pujad en voz alta. Cuando nadie suba más, elegid al ganador y su precio.</p>
            <div class="sx-assign__who">${players.map(player => `<button type="button" class="sx-assign__player${player.id === local.assignId ? ' is-on' : ''}" data-sx-action="pickWinner" data-player="${esc(player.id)}"${player.coins < 1 ? ' disabled' : ''}>
                <strong>${esc(player.name)}</strong><small>${player.coins} ${COIN}</small>
            </button>`).join('')}</div>
            ${chosen ? `<div class="sx-bid__value">
                <button type="button" class="sx-btn sx-btn--round" data-sx-action="priceStep" data-step="-1" aria-label="Una moneda menos"${price <= 1 ? ' disabled' : ''}>−</button>
                <output class="sx-bid__amount" aria-live="polite"><b>${price}</b><small>${price === 1 ? 'moneda' : 'monedas'}</small></output>
                <button type="button" class="sx-btn sx-btn--round" data-sx-action="priceStep" data-step="1" aria-label="Una moneda más"${price >= max ? ' disabled' : ''}>+</button>
            </div>
            <button type="button" class="sx-btn sx-btn--gold sx-btn--wide" data-sx-action="assign">Adjudicar a ${esc(chosen.name)} por ${price}</button>` : ''}
            <button type="button" class="sx-btn sx-btn--ghost sx-btn--wide" data-sx-action="assignNone">Nadie la quiere: sin adjudicar</button>
        </div>`;
    }

    function hostBar(state) {
        if (!isHost(state)) return '';
        const game = state.game;
        const auction = game.auction;
        let main = '';
        if (game.phase === 'BIDDING' && game.mode !== 'unicelular') {
            main = auction.leaderId
                ? `<button type="button" class="sx-btn sx-btn--gold" data-sx-action="close">🔨 Adjudicar a ${esc(auction.leaderName)} por ${auction.highBid}</button>`
                : '<button type="button" class="sx-btn" data-sx-action="close">Cerrar sin pujas</button>';
        } else if (game.phase === 'RESOLVED') {
            main = `<button type="button" class="sx-btn sx-btn--gold" data-sx-action="next">${auction.number >= game.totalAuctions ? 'Ver colecciones finales' : 'Siguiente artículo'}</button>`;
        }
        return main ? `<div class="sx-hostbar"><span class="sx-hostbar__tag">Anfitrión</span>${main}</div>` : '';
    }

    function phaseLine(state) {
        const game = state.game;
        const auction = game.auction;
        const label = game.phase === 'BIDDING' ? 'Puja abierta'
            : auction.outcome?.type === 'win' ? 'Adjudicada' : 'Sin adjudicar';
        return `<div class="sx-phase"><span>Subasta <b>${auction.number}</b> de ${game.totalAuctions}</span><span class="sx-phase__tag sx-phase__tag--${game.phase.toLowerCase()}">${label}</span></div>`;
    }

    function renderTable(state, opts = {}) {
        const game = state.game;
        const auction = game.auction;
        const sold = game.phase === 'RESOLVED' && auction.outcome?.type === 'win';
        const uni = isUni(state);
        return `<div class="sx-table">
            ${themeBadge(game.theme)}
            ${phaseLine(state)}
            <div class="sx-stage">
                ${deck(game)}
                <div class="sx-stage__card" data-sx-card="${esc(auction.card.id)}">
                    ${card(auction.card, game.theme, { extra: `${opts.fresh ? 'is-drawn' : ''}${sold ? ' is-sold' : ''}` })}
                </div>
            </div>
            <div class="sx-livebox${opts.bump ? ' is-bump' : ''}">${liveBid(state)}${bidLog(state)}</div>
            <div class="sx-action">${uni ? assignPanel(state, opts.local || {}) : raisePanel(state)}</div>
            ${hostBar(state)}
            <h3 class="sx-section-title">Atriles</h3>
            ${lecterns(state, opts)}
            ${history(game)}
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
        if (curious.hottest) facts.push(['⚔️', 'Carta más disputada', `${esc(curious.hottest.card)} (${curious.hottest.raises} pujas)`]);
        if (curious.mostPasses) facts.push(['🙅', 'Más veces sin pujar', `${names(curious.mostPasses.players)} (${curious.mostPasses.value})`]);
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
        renderFinal,
        themeBadge,
        coinRack
    };
});
