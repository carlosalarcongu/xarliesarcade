// Libro de tropas de Guerra 7: se abre desde la pantalla previa a la sala
// («📖 Libro de tropas»). Una página por tropa, con «Anterior»/«Siguiente»,
// índice y flechas del teclado; usa el estilo general del Arcade (el de
// Novedades). Las cifras salen del catálogo del juego, así que se mantienen
// al día solas; aquí solo van las definiciones.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.ArcadeTroopBook = Object.assign(root.ArcadeTroopBook || {}, api);
}(typeof window !== 'undefined' ? window : null, function () {
    'use strict';

    // Orden del libro: comunes, las de cada clan y las de capital.
    const DEFINITIONS = Object.freeze({
        warrior: 'El soldado de siempre: avanza por su carril y lucha cuerpo a cuerpo con el primer enemigo que encuentra. Barato y rápido de reclutar.',
        archer: 'Dispara flechas desde lejos, pero aguanta poco. Cada flecha va a por un enemigo concreto; si ese enemigo cae antes, la flecha se pierde.',
        squire: 'Un muro con patas: no ataca, pero aguanta muchísimo y frena a los enemigos mientras los tuyos les pegan.',
        shield_archer: 'Arquero que lleva escudo: recibe menos daño que un arquero normal, a cambio de tardar algo más en reclutarse.',
        trapper: 'Lanza redes que dejan a su objetivo quieto un momento. Va primero a por Liebres y Palomas, para que no se cuelen.',
        heavy_squire: 'Escudero enorme y lentísimo. No ataca, pero es casi imposible de tumbar: ideal para cerrar un carril.',
        hare: 'Corre muy deprisa, no ataca y atraviesa a los enemigos. Si llega al final, empuja el frente. Frágil: cualquier golpe la tumba.',
        slinger: 'Lanza piedras desde lejos con su honda. Menos daño que un arquero, pero algo más resistente.',
        mace_warrior: 'Lento y frágil, pero cada mazazo hace el doble de daño que un guerrero normal.',
        mage: 'Lanza orbes mágicos que dañan a su objetivo y un poco a los enemigos que tiene al lado.',
        standard_bearer: 'No ataca: anima a los suyos. Los aliados que tiene cerca en su carril pegan más fuerte mientras siga en pie.',
        horse_warrior: 'Guerrero a caballo: llega antes al combate y aguanta algo más que un guerrero a pie.',
        horse_archer: 'Arquero a caballo: se coloca deprisa y dispara como un arquero normal.',
        dove: 'Como la Liebre, pero del Cielo: vuela rápido, no ataca y atraviesa a los enemigos para empujar el frente.',
        falcon: 'Ave de presa muy rápida. Ataca a distancia y va primero a por Liebres y Palomas.',
        illusionist_warrior: 'Parece un arquero, pero es un guerrero: engaña al rival, que no sabe a qué se enfrenta hasta que choca con él.',
        illusionist_dove: 'Parece un guerrero a caballo, pero es una paloma: corre, atraviesa a los enemigos y empuja el frente.',
        golem: 'Gigante de piedra, lento y durísimo. Lanza una roca que rueda por todo el carril, golpea a cada enemigo y lo empuja hacia atrás.',
        catapult: 'Se queda quieta al principio del carril y lanza piedras lejos que dañan a todos los enemigos de alrededor del impacto.',
        machine_gunner: 'Recompensa de capital. Dispara ráfagas muy rápidas, pero si se queda sin enemigos a los que disparar, cae.',
        dove_trainer: 'Recompensa de capital. No ataca: suelta palomas que corren hacia el frente.',
        battering_ram: 'Recompensa de capital. Lento y resistente, no ataca; si llega al final, empuja el frente el doble que cualquier otra tropa.',
        swordsman: 'Tropa aleatoria: puede tocarte al ganar un ataque o una defensa. Pega flojo, pero cada golpe que recibe le hace atacar un 20 % más rápido.',
        dizzy_horse: 'Tropa aleatoria: puede tocarte al ganar un ataque o una defensa. Corre sin frenar, atraviesa a los enemigos y hace 6 de daño a cada uno con el que se cruza.'
    });

    const ORDER = Object.freeze(Object.keys(DEFINITIONS));

    function speedLabel(speed) {
        const value = Number(speed) || 0;
        if (value === 0) return 'Inmóvil';
        if (value < 0.75) return 'Lenta';
        if (value <= 1.25) return 'Normal';
        if (value <= 2) return 'Rápida';
        return 'Muy rápida';
    }

    function attackLabel(unit) {
        const attack = unit.attack;
        if (!attack) return 'No ataca';
        if (attack.mode === 'melee') return 'Cuerpo a cuerpo';
        if (attack.mode === 'boulder') return 'Roca por todo el carril';
        return 'A distancia';
    }

    function seconds(ms) {
        const value = Math.round((Number(ms) || 0) / 100) / 10;
        return `${String(value).replace('.', ',')} s`;
    }

    // Páginas del libro a partir del catálogo de la API (solo tropas en juego).
    function buildPages(catalog) {
        const units = new Map((catalog?.units || []).map(unit => [unit.id, unit]));
        const clans = new Map((catalog?.clans || []).map(clan => [clan.id, clan]));
        const common = new Set(catalog?.rules?.commonUnitIds || ['warrior', 'archer', 'squire']);

        return ORDER.filter(id => units.has(id)).map(id => {
            const unit = units.get(id);
            const group = unit.capitalReward
                ? 'Recompensa de capital'
                : unit.randomReward
                    ? 'Tropa aleatoria'
                : common.has(id) || unit.shared
                    ? 'Común a todos los clanes'
                    : clans.get(unit.clanId)?.name || 'Tropa de clan';

            return {
                id,
                name: unit.name,
                group,
                definition: DEFINITIONS[id],
                unit,
                stats: [
                    ['Vida', String(unit.health).replace('.', ',')],
                    ['Daño', unit.damage > 0 ? String(unit.damage) : '—'],
                    ['Ataque', attackLabel(unit)],
                    // Alcance: solo para las que atacan a distancia.
                    ...(unit.attack && unit.attack.mode !== 'melee' && Number(unit.attack.rangeM) > 0
                        ? [['Alcance', `${String(unit.attack.rangeM).replace('.', ',')} m`]]
                        : []),
                    ['Velocidad', speedLabel(unit.speedMps)],
                    ['Recluta cada', seconds(unit.launchCooldownMs)]
                ]
            };
        });
    }

    const state = { pages: [], index: 0, overlay: null, loading: null };

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function portraitFor(unit) {
        const sprites = typeof window !== 'undefined' ? window.guerra7CombatSprites : null;
        if (!sprites?.renderUnitPortrait || typeof DOMParser === 'undefined') return null;
        // El retrato lo genera el propio juego (sin texto de usuarios).
        let markup = sprites.renderUnitPortrait(unit).trim();
        if (!/xmlns=/.test(markup.slice(0, 200))) {
            markup = markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
        }
        const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
        const svg = doc.documentElement;
        if (!svg || svg.nodeName.toLowerCase() !== 'svg') return null;
        return document.importNode(svg, true);
    }

    function build() {
        const overlay = el('div', 'cl-overlay tb-overlay hidden');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'tbTitle');

        const dialog = el('div', 'cl-dialog tb-dialog');
        const head = el('div', 'cl-head');
        const title = el('h2', 'cl-title', '📖 Libro de tropas');
        title.id = 'tbTitle';
        const closeBtn = el('button', 'cl-close', '✕');
        closeBtn.type = 'button';
        closeBtn.setAttribute('aria-label', 'Cerrar');
        head.append(title, closeBtn);

        const index = el('select', 'tb-index');
        index.setAttribute('aria-label', 'Ir a una tropa');

        const page = el('div', 'tb-page');
        const nav = el('div', 'cl-nav');
        const prev = el('button', 'cl-btn', '◀ Anterior');
        prev.type = 'button';
        const count = el('span', 'cl-count');
        const next = el('button', 'cl-btn', 'Siguiente ▶');
        next.type = 'button';
        nav.append(prev, count, next);

        dialog.append(head, index, page, nav);
        overlay.append(dialog);
        document.body.append(overlay);

        closeBtn.addEventListener('click', close);
        prev.addEventListener('click', () => go(state.index - 1));
        next.addEventListener('click', () => go(state.index + 1));
        index.addEventListener('change', () => go(Number(index.value)));
        overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
        overlay.addEventListener('keydown', event => {
            if (event.key === 'Escape') close();
            else if (event.key === 'ArrowLeft' && event.target !== index) go(state.index - 1);
            else if (event.key === 'ArrowRight' && event.target !== index) go(state.index + 1);
        });

        Object.assign(state, { overlay, closeBtn, indexSelect: index, page, prev, next, count });
    }

    function paint() {
        const { page, indexSelect: index, prev, next, count, pages } = state;
        page.replaceChildren();

        if (!pages.length) {
            page.append(el('p', 'tb-definition', 'No se ha podido cargar el libro. Inténtalo de nuevo en un momento.'));
            prev.disabled = true;
            next.disabled = true;
            count.textContent = '';
            return;
        }

        const entry = pages[state.index];
        const top = el('div', 'tb-top');
        const figure = el('div', 'tb-portrait');
        const portrait = portraitFor(entry.unit);
        if (portrait) figure.append(portrait);
        const heading = el('div', 'tb-heading');
        heading.append(el('div', 'cl-version tb-name', entry.name), el('span', 'cl-badge tb-group', entry.group));
        top.append(figure, heading);

        const stats = el('dl', 'tb-stats');
        for (const [label, value] of entry.stats) {
            const item = el('div', 'tb-stat');
            item.append(el('dt', null, label), el('dd', null, value));
            stats.append(item);
        }

        page.append(top, el('p', 'cl-item tb-definition', entry.definition), stats);

        if (index.options.length !== pages.length) {
            index.replaceChildren(...pages.map((item, i) => {
                const option = el('option', null, `${item.name} · ${item.group}`);
                option.value = String(i);
                return option;
            }));
        }
        index.value = String(state.index);
        prev.disabled = state.index <= 0;
        next.disabled = state.index >= pages.length - 1;
        count.textContent = `${state.index + 1} / ${pages.length}`;
    }

    function go(position) {
        if (!state.pages.length) return;
        state.index = Math.max(0, Math.min(state.pages.length - 1, position));
        paint();
    }

    async function load() {
        if (state.pages.length) return;
        state.loading ||= fetch('/api/guerra7/battles/catalog')
            .then(response => (response.ok ? response.json() : null))
            .then(catalog => { state.pages = buildPages(catalog); })
            .catch(() => { state.pages = []; })
            .finally(() => { state.loading = null; });
        await state.loading;
    }

    async function open() {
        if (typeof document === 'undefined') return;
        if (!state.overlay) build();
        state.lastFocus = document.activeElement;
        state.index = 0;
        await load();
        paint();
        state.overlay.classList.remove('hidden');
        state.closeBtn.focus();
    }

    function close() {
        if (!state.overlay) return;
        state.overlay.classList.add('hidden');
        if (state.lastFocus && typeof state.lastFocus.focus === 'function') state.lastFocus.focus();
    }

    return { DEFINITIONS, ORDER, buildPages, speedLabel, open, close };
}));
