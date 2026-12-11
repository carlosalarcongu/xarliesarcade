// Libro de guerra de Guerra 7: se abre desde la pantalla previa a la sala
// («📖 Libro de tropas y clanes»). Tiene aspecto de libro (tapa de cuero,
// páginas de pergamino y, en pantallas anchas, dos páginas enfrentadas) y
// dos secciones con marcapáginas: Tropas (una página por tropa) y Clanes
// (doctrina, tropas propias, ventajas, desventajas y cómo jugarlo). Se
// navega con «Anterior»/«Siguiente», el índice y las flechas del teclado.
// Las cifras salen del catálogo del juego, así que se mantienen al día
// solas; aquí solo van los textos.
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

    // Guía de cada clan: emblema, ventajas, desventajas y cómo jugarlo. La
    // doctrina, el lema y las tropas propias salen del catálogo.
    const CLAN_GUIDES = Object.freeze({
        cazador: {
            emblem: '🏹',
            pros: [
                'Sus tiradores disparan medio metro más lejos que los de cualquier otro clan.',
                'El Trampero deja quietos a sus objetivos y va primero a por Liebres y Palomas.',
                'El Arquero con escudo aguanta bastante más que un arquero normal.'
            ],
            cons: [
                'Flojo cuerpo a cuerpo: necesita que algo aguante delante de sus tiradores.',
                'El Arquero con escudo tarda más en reclutarse.',
                'El Trampero hace muy poco daño por sí solo.'
            ],
            howTo: 'Pon Escuderos delante para que el enemigo se detenga justo donde tus tiradores le alcanzan, y dispara desde atrás. Guarda un Trampero para el carril por el que se cuelan Liebres o Palomas.'
        },
        colosal: {
            emblem: '🛡️',
            pros: [
                'Sus tropas con escudo tienen un 25 % más de vida: sus escuderos son casi imposibles de tumbar.',
                'El Escudero pesado cierra un carril él solo durante mucho tiempo.',
                'La Liebre empuja el frente si consigue colarse hasta el final.'
            ],
            cons: [
                'Sus dos tropas propias no hacen daño: el daño lo ponen Guerreros y Arqueros.',
                'El Escudero pesado es lentísimo y tarda mucho en reclutarse.',
                'La Liebre cae con cualquier golpe, y Tramperos y Halcones la cazan.'
            ],
            howTo: 'Juega a la defensa: cierra el carril más peligroso con un Escudero pesado y pon Arqueros detrás. Cuando el rival se quede sin tropas en un carril, suelta Liebres para empujar el frente.'
        },
        cavernicola: {
            emblem: '🪨',
            pros: [
                'Su cuerpo a cuerpo hace un 15 % más de daño, también el de sus Guerreros.',
                'El Guerrero con maza pega como nadie: cada mazazo es devastador.',
                'El Hondero aguanta más que un arquero normal.'
            ],
            cons: [
                'El Guerrero con maza es lento y frágil: si cae antes de llegar, se pierde.',
                'El Hondero tiene poco alcance y menos daño que un arquero.',
                'Sufre contra rivales que disparan desde lejos.'
            ],
            howTo: 'Abre camino con Escuderos y Guerreros, y manda detrás al Guerrero con maza para que llegue entero al choque. Los Honderos, en segunda fila, rematan a lo que se acerque.'
        },
        clero: {
            emblem: '✨',
            pros: [
                'Todas sus tropas tienen un 10 % más de vida.',
                'El Mago daña a su objetivo y también a los enemigos que tiene al lado.',
                'El Abanderado hace que los aliados que tiene cerca peguen más fuerte.'
            ],
            cons: [
                'Sus tropas propias hacen poco daño solas; el Abanderado ni siquiera ataca.',
                'Su ventaja es pequeña y repartida: le cuesta romper un frente bien defendido.',
                'Es uno de los clanes más difíciles de llevar.'
            ],
            howTo: 'Concentra fuerzas en un solo carril: Guerreros delante, el Abanderado justo detrás y Magos para castigar cuando el rival amontone tropas. Un grupo bendecido gana a tropas sueltas.'
        },
        bosque: {
            emblem: '🌲',
            pros: [
                'Todas sus tropas avanzan un 10 % más deprisa.',
                'El Guerrero con caballo llega antes al combate y aguanta más que uno a pie.',
                'Reacciona rápido: llega a tiempo de tapar un carril que se está perdiendo.'
            ],
            cons: [
                'Sus jinetes tardan más en reclutarse que un Guerrero.',
                'El Arquero con caballo alcanza menos que el Arquero normal.',
                'Contra un muro de Escuderos, la velocidad sirve de poco.'
            ],
            howTo: 'Usa la velocidad para llegar primero: ataca los carriles vacíos y, cuando un carril se hunda, manda jinetes a taparlo antes de que el frente retroceda.'
        },
        cielo: {
            emblem: '🕊️',
            pros: [
                'Recluta tropas un 10 % más rápido que los demás.',
                'La Paloma vuela rápido, atraviesa a los enemigos y empuja el frente si llega al final.',
                'El Halcón caza Liebres y Palomas enemigas antes que nada.'
            ],
            cons: [
                'La Paloma cae con cualquier golpe y el Halcón tiene poca vida.',
                'Los Tramperos y los Halcones del rival lo frenan mucho.',
                'Sus tropas propias no aguantan un choque frontal.'
            ],
            howTo: 'Satura el campo: recluta sin parar y ten siempre tropas en todos los carriles. Suelta Palomas cuando un carril del rival quede vacío y deja los Halcones para limpiar las tropas rápidas enemigas.'
        },
        ilusionista: {
            emblem: '🎭',
            pros: [
                'Todas sus tropas hacen un 10 % más de daño.',
                'Engaña al rival: su Guerrero parece un arquero y su Paloma parece un jinete.',
                'Sus tropas propias se reclutan muy deprisa.'
            ],
            cons: [
                'Sus tropas propias tienen las cifras de las normales: si el rival descubre el truco, pierde la sorpresa.',
                'Su Paloma disfrazada cae con cualquier golpe.',
                'No tiene ninguna tropa especialmente resistente.'
            ],
            howTo: 'Juega con la sorpresa: manda Guerreros con aspecto de arquero donde el rival espere arqueros, y Palomas con aspecto de jinete por carriles que crea cubiertos. Cambia de carril a menudo para que no te lea.'
        },
        montana: {
            emblem: '⛰️',
            pros: [
                'Todas sus tropas tienen un 15 % más de vida.',
                'La roca del Golem rueda por todo el carril, golpea a cada enemigo y lo empuja hacia atrás.',
                'La Catapulta castiga grupos de enemigos desde muy lejos.'
            ],
            cons: [
                'El Golem y la Catapulta tardan muchísimo en reclutarse.',
                'Es lento: las Liebres y las Palomas se le cuelan.',
                'La Catapulta no se mueve de su sitio.'
            ],
            howTo: 'Ten paciencia: aguanta con Escuderos y Guerreros mientras llegan el Golem y la Catapulta, y colócalos en el carril más cargado. Una sola roca bien lanzada deshace un ataque entero.'
        },
        rayo: {
            emblem: '⚡',
            pros: [
                'Todo es más rápido: recluta, avanza y ataca un 6 % más deprisa.',
                'No tiene puntos débiles: la mejora sirve para cualquier tropa.',
                'Las tropas que ganes en capitales o por suerte también se aprovechan de la mejora.'
            ],
            cons: [
                'No tiene tropas propias: empieza solo con Guerrero, Arquero y Escudero.',
                'La mejora es pequeña: no gana choques por sí sola.',
                'Al principio, el rival sabe exactamente con qué juegas.'
            ],
            howTo: 'Presión constante: saca más tropas por minuto que tu rival y gana los carriles por número. Llega antes a los choques y no dejes ningún carril vacío.'
        },
        titan: {
            emblem: '🗿',
            pros: [
                'Todas sus tropas tienen un 50 % más de vida y hacen un 40 % más de daño.',
                'Gana casi cualquier choque de uno contra uno.',
                'Sus Escuderos aguantan muchísimo.'
            ],
            cons: [
                'Recluta, avanza y ataca un 10 % más despacio.',
                'No tiene tropas propias: empieza solo con Guerrero, Arquero y Escudero.',
                'Saca menos tropas: las Liebres y las Palomas se cuelan por los carriles vacíos.'
            ],
            howTo: 'No te disperses: elige bien los carriles y gana los choques con tropas más fuertes. Si el rival manda tropas rápidas, guarda un Arquero en cada carril para frenarlas.'
        }
    });

    const CLAN_ORDER = Object.freeze(Object.keys(CLAN_GUIDES));

    // Páginas de clanes a partir del catálogo de la API.
    function buildClanPages(catalog) {
        const units = new Map((catalog?.units || []).map(unit => [unit.id, unit]));
        const clans = new Map((catalog?.clans || []).map(clan => [clan.id, clan]));
        const common = (catalog?.rules?.commonUnitIds || ['warrior', 'archer', 'squire'])
            .map(id => units.get(id)?.name)
            .filter(Boolean);

        return CLAN_ORDER.filter(id => clans.has(id)).map(id => {
            const clan = clans.get(id);
            const guide = CLAN_GUIDES[id];
            return {
                id,
                name: clan.name,
                motto: clan.motto || '',
                emblem: guide.emblem,
                doctrine: clan.doctrine || null,
                troops: (clan.exclusiveUnitIds || []).map(unitId => units.get(unitId)).filter(Boolean),
                commonTroops: common,
                pros: guide.pros,
                cons: guide.cons,
                howTo: guide.howTo
            };
        });
    }

    const SECTIONS = Object.freeze({
        troops: { label: 'Tropas', kicker: 'TOMO I · TROPAS' },
        clans: { label: 'Clanes', kicker: 'TOMO II · CLANES' }
    });

    const state = {
        pages: { troops: [], clans: [] },
        section: 'troops',
        index: 0,
        overlay: null,
        loading: null,
        loaded: false
    };

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function button(className, text) {
        const node = el('button', className, text);
        node.type = 'button';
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
        const overlay = el('div', 'tb-overlay hidden');
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'tbTitle');

        // Tapa de cuero con el lomo a la izquierda y, dentro, el pergamino.
        const book = el('div', 'tb-book');
        const paper = el('div', 'tb-paper');

        const head = el('header', 'tb-head');
        const titles = el('div', 'tb-titles');
        const kicker = el('span', 'tb-kicker', '');
        const title = el('h2', 'tb-title', 'Libro de guerra');
        title.id = 'tbTitle';
        titles.append(kicker, title);
        const closeBtn = button('tb-close', '✕');
        closeBtn.setAttribute('aria-label', 'Cerrar el libro');
        head.append(titles, closeBtn);

        // Marcapáginas de las dos secciones.
        const tabs = el('div', 'tb-tabs');
        tabs.setAttribute('role', 'tablist');
        tabs.setAttribute('aria-label', 'Secciones del libro');
        const tabButtons = {};
        for (const [id, section] of Object.entries(SECTIONS)) {
            const tab = button(`tb-tab tb-tab-${id}`, section.label);
            tab.setAttribute('role', 'tab');
            tab.dataset.section = id;
            tab.addEventListener('click', () => showSection(id));
            tabButtons[id] = tab;
            tabs.append(tab);
        }

        const index = el('select', 'tb-index');
        index.setAttribute('aria-label', 'Ir a una página');

        const page = el('div', 'tb-page');
        page.setAttribute('role', 'tabpanel');
        page.setAttribute('aria-live', 'polite');

        const nav = el('nav', 'tb-nav');
        nav.setAttribute('aria-label', 'Pasar página');
        const prev = button('tb-btn', '◀ Anterior');
        const count = el('span', 'tb-count');
        const next = button('tb-btn', 'Siguiente ▶');
        nav.append(prev, count, next);

        paper.append(head, tabs, index, page, nav);
        book.append(paper);
        overlay.append(book);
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

        Object.assign(state, { overlay, closeBtn, kicker, tabButtons, indexSelect: index, page, prev, next, count });
    }

    // Una página doble: izquierda (retrato y nombre) y derecha (texto).
    function spread(left, right) {
        const leftLeaf = el('section', 'tb-leaf tb-leaf-left');
        const rightLeaf = el('section', 'tb-leaf tb-leaf-right');
        leftLeaf.append(...left);
        rightLeaf.append(...right);
        return [leftLeaf, rightLeaf];
    }

    function troopSpread(entry) {
        const figure = el('div', 'tb-medallion');
        const portrait = portraitFor(entry.unit);
        if (portrait) figure.append(portrait);

        const stats = el('dl', 'tb-stats');
        for (const [label, value] of entry.stats) {
            const item = el('div', 'tb-stat');
            item.append(el('dt', null, label), el('dd', null, value));
            stats.append(item);
        }

        return spread(
            [figure, el('h3', 'tb-name', entry.name), el('span', 'tb-ribbon', entry.group)],
            [el('p', 'tb-prose tb-dropcap', entry.definition), el('h4', 'tb-subhead', 'Cifras'), stats]
        );
    }

    function list(className, items) {
        const node = el('ul', `tb-list ${className}`);
        for (const item of items) node.append(el('li', null, item));
        return node;
    }

    function clanSpread(entry) {
        const crest = el('div', 'tb-medallion tb-crest', entry.emblem);
        crest.setAttribute('aria-hidden', 'true');

        const doctrine = el('div', 'tb-doctrine');
        if (entry.doctrine) {
            doctrine.append(
                el('span', 'tb-doctrine-label', `Doctrina · ${entry.doctrine.name}`),
                el('p', null, entry.doctrine.description)
            );
        }

        const troops = el('div', 'tb-troops');
        if (entry.troops.length) {
            for (const unit of entry.troops) {
                const troop = el('div', 'tb-troop');
                const frame = el('span', 'tb-troop-portrait');
                const portrait = portraitFor(unit);
                if (portrait) frame.append(portrait);
                troop.append(frame, el('small', null, unit.name));
                troops.append(troop);
            }
        } else {
            const names = entry.commonTroops;
            const listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : names.join('');
            troops.append(el('p', 'tb-no-troops', `Sin tropas propias: juega con ${listed}.`));
        }

        return spread(
            [
                crest,
                el('h3', 'tb-name', entry.name),
                el('p', 'tb-motto', entry.motto ? `«${entry.motto}»` : ''),
                doctrine,
                el('h4', 'tb-subhead', 'Tropas propias'),
                troops
            ],
            [
                el('h4', 'tb-subhead tb-subhead-pro', 'Ventajas'),
                list('tb-pros', entry.pros),
                el('h4', 'tb-subhead tb-subhead-con', 'Desventajas'),
                list('tb-cons', entry.cons),
                el('h4', 'tb-subhead', 'Cómo jugarlo'),
                el('p', 'tb-prose tb-dropcap', entry.howTo)
            ]
        );
    }

    function currentPages() {
        return state.pages[state.section] || [];
    }

    function paint(direction = 0) {
        const { page, indexSelect: index, prev, next, count, kicker, tabButtons } = state;
        const pages = currentPages();

        kicker.textContent = SECTIONS[state.section].kicker;
        for (const [id, tab] of Object.entries(tabButtons)) {
            const active = id === state.section;
            tab.classList.toggle('is-active', active);
            tab.setAttribute('aria-selected', String(active));
        }

        page.replaceChildren();
        page.classList.remove('tb-turn-next', 'tb-turn-prev');

        if (!pages.length) {
            page.append(el('p', 'tb-prose', 'No se ha podido cargar el libro. Inténtalo de nuevo en un momento.'));
            index.replaceChildren();
            prev.disabled = true;
            next.disabled = true;
            count.textContent = '';
            return;
        }

        const entry = pages[state.index];
        page.append(...(state.section === 'clans' ? clanSpread(entry) : troopSpread(entry)));
        page.scrollTop = 0;

        // Animación de pasar página (el CSS la quita si se reduce el movimiento).
        if (direction) {
            void page.offsetWidth;
            page.classList.add(direction > 0 ? 'tb-turn-next' : 'tb-turn-prev');
        }

        if (index.dataset.section !== state.section) {
            index.replaceChildren(...pages.map((item, i) => {
                const label = state.section === 'clans'
                    ? `${item.name} · ${item.doctrine?.name || ''}`
                    : `${item.name} · ${item.group}`;
                const option = el('option', null, label);
                option.value = String(i);
                return option;
            }));
            index.dataset.section = state.section;
        }
        index.value = String(state.index);
        prev.disabled = state.index <= 0;
        next.disabled = state.index >= pages.length - 1;
        count.textContent = `${state.index + 1} / ${pages.length}`;
    }

    function go(position) {
        const pages = currentPages();
        if (!pages.length) return;
        const target = Math.max(0, Math.min(pages.length - 1, position));
        if (target === state.index) return;
        const direction = Math.sign(target - state.index);
        state.index = target;
        paint(direction);
    }

    function showSection(section) {
        if (!SECTIONS[section] || section === state.section) return;
        state.section = section;
        state.index = 0;
        paint(1);
    }

    async function load() {
        if (state.loaded) return;
        state.loading ||= fetch('/api/guerra7/battles/catalog')
            .then(response => (response.ok ? response.json() : null))
            .then(catalog => {
                state.pages = { troops: buildPages(catalog), clans: buildClanPages(catalog) };
                state.loaded = state.pages.troops.length > 0;
            })
            .catch(() => { state.pages = { troops: [], clans: [] }; })
            .finally(() => { state.loading = null; });
        await state.loading;
    }

    async function open(section = 'troops') {
        if (typeof document === 'undefined') return;
        if (!state.overlay) build();
        state.lastFocus = document.activeElement;
        state.section = SECTIONS[section] ? section : 'troops';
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

    return { DEFINITIONS, ORDER, CLAN_GUIDES, CLAN_ORDER, buildPages, buildClanPages, speedLabel, open, close };
}));
