// Novedades · al tocar la versión del hub se abre una pantalla con los
// cambios de cada versión, en lenguaje sencillo y sin detalles técnicos.
// Se navega con «Anterior» y «Siguiente» (también con las flechas del
// teclado). Para una versión nueva basta añadir una entrada al principio de
// CHANGELOG; las versiones posteriores a la publicada no se muestran.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.ArcadeChangelog = Object.assign(root.ArcadeChangelog || {}, api);
}(typeof window !== 'undefined' ? window : null, function () {
    'use strict';

    // De la más reciente a la más antigua.
    const CHANGELOG = Object.freeze([
        {
            version: '1.3.1.0',
            date: '11 de diciembre de 2026',
            items: [
                '🔨 SUBASTAX ahora es una subasta abierta: todos veis en directo la puja ganadora y quién la lleva.',
                '⬆️ Sube la puja con el botón grande (+1) o con los pequeños (+2, +3, +4). El anfitrión adjudica cuando nadie sube más.',
                '📱 Modo UNICELULAR: una sola pantalla para todos. Pujáis hablando y el anfitrión asigna cada carta al ganador por el precio acordado.'
            ]
        },
        {
            version: '1.3.0.0',
            date: '11 de diciembre de 2026',
            items: [
                '🔨 Nuevo juego: SUBASTAX. Todos empezáis con 20 monedas y pujáis en secreto por cartas de una única temática. Gana la puja más alta y paga lo que ofreció.',
                '🃏 15 temáticas con más de 20 cartas cada una (manos de mus, tipos de gol, coches, películas, videojuegos…) y LIBRE, con vuestra propia lista.',
                '📱 Modo UNICELULAR: un solo móvil que pasa de mano en mano, con una pantalla privada para cada puja.',
                '🪙 No hay un ganador: cada uno se lleva su colección, y todos ganáis 5 Xarcoins al completar la partida.'
            ]
        },
        {
            version: '1.2.3.15',
            date: '11 de diciembre de 2026',
            items: [
                '🤖 Guerra 7: «AUTO» junto al nombre de un jugador en batalla solo aparece cuando la IA lleva su ejército, no por tener el lanzamiento automático.'
            ]
        },
        {
            version: '1.2.3.14',
            date: '11 de diciembre de 2026',
            items: [
                '⚔️ Guerra 7: las espadas de ataque aparecen grandes y animadas en el centro de la provincia, y las flechas de las guerras son más pequeñas.',
                '🎨 En batalla cada ejército lleva el color de su nación y el campo se tiñe del color del país que defiende.',
                '🏹 Las tropas a distancia disparan 1 metro más lejos, y en el cuerpo a cuerpo las tropas ya no se solapan.',
                '🪖 El ejército bajo el mapa muestra la imagen de cada soldado, y en batalla «AUTO» indica qué jugador tiene a la IA al mando.'
            ]
        },
        {
            version: '1.2.3.13',
            date: '11 de diciembre de 2026',
            items: [
                '📧 Avisos por correo más simples: las solicitudes de cuenta llegan al momento, y los accesos y xarcoins en un único resumen diario a las 20:00.',
                '📈 Nuevo aviso cuando hay más de 5 usuarios conectados a la vez (como mucho uno por hora).'
            ]
        },
        {
            version: '1.2.3.12',
            date: '11 de diciembre de 2026',
            items: [
                '📖 El libro de Guerra 7 ahora parece un libro de verdad: tapa de cuero, páginas de pergamino y, en pantallas grandes, dos páginas abiertas.',
                '🛡️ Nueva sección de clanes en el libro: la doctrina, las tropas propias, las ventajas, las desventajas y cómo jugar cada clan.'
            ]
        },
        {
            version: '1.2.3.11',
            date: '11 de diciembre de 2026',
            items: [
                '🏆 En plena guerra de Guerra 7 ves bajo la sala tu país, tu clan y tu puesto actual en la clasificación.',
                '🛡️ Nuevos botones para tomar el mando de tus defensas, a la derecha de los de retomar ataques, todos en una sola línea que se adapta a la pantalla.',
                '🗺️ El interruptor de la Arcadepedia ahora está dentro del mapa, más pequeño.'
            ]
        },
        {
            version: '1.2.3.10',
            date: '11 de diciembre de 2026',
            items: [
                '⚡ Dos clanes nuevos sin tropas propias: el Clan del Rayo recluta, avanza y ataca más deprisa, y el Clan Titán tiene mucha más vida y daño, pero es más lento en todo.',
                '🎲 El clan al azar ya no es un botón: el anfitrión elige en la sala si los clanes se escogen a mano o se reparten al azar, igual que las naciones.',
                '🏹 Los arqueros tensan el arco y cargan la flecha antes de cada disparo.',
                '⚔️ Cada soldado cuerpo a cuerpo golpea con su arma: tajo de espada, mazazo con polvo, espada larga o sable a caballo.'
            ]
        },
        {
            version: '1.2.3.9',
            date: '11 de diciembre de 2026',
            items: [
                '🎲 Al ganar un ataque o una defensa puede tocarte una tropa por suerte: el Espadachín o el Caballo mareado.',
                '⚔️ El Espadachín ataca más rápido cuanto más le pegan; el Caballo mareado cruza a los enemigos golpeando a todos.',
                '🏹 El Arquero dispara más lejos, pero aguanta menos.',
                '✨ Los ataques de área del Mago y la Catapulta hacen destellar a todos los enemigos alcanzados.',
                '📖 El Libro de tropas ahora muestra el alcance de las tropas que atacan a distancia.'
            ]
        },
        {
            version: '1.2.3.8',
            date: '10 de diciembre de 2026',
            items: [
                '📖 Guerra 7 estrena el Libro de tropas: antes de entrar en una sala puedes ver qué hace cada tropa, con su dibujo, su vida, su daño y su velocidad.'
            ]
        },
        {
            version: '1.2.3.7',
            date: '10 de diciembre de 2026',
            items: [
                '🏹 Guerra 7: las flechas son más finas, sin brillo, y vuelan en parábola.',
                '🎯 Cada flecha, piedra o hechizo va a por un único objetivo: si ese objetivo cae antes, el disparo se pierde y no da a otro que pase por ahí.'
            ]
        },
        {
            version: '1.2.3.6',
            date: '10 de diciembre de 2026',
            items: [
                '🚀 Guerra 7 va más fluida, sobre todo en Firefox y con el ahorro de batería.',
                '🪶 Nuevo modo ligero automático: si el juego va a tirones, quita efectos de brillo y animaciones de adorno para que las batallas no se atasquen.',
                '🗺️ El mapa volcánico carga mucho antes (pesa casi diez veces menos).'
            ]
        },
        {
            version: '1.2.3.5',
            date: '10 de diciembre de 2026',
            items: [
                '🦅 Guerra 7 estrena tropas: el Halcón (Cielo) y el Trampero (Cazador) cazan Liebres y Palomas, el Hondero (Cavernícola) lanza piedras y el Abanderado (Clero) anima a los suyos a pegar más fuerte.',
                '🐏 Nueva recompensa de capital: el Ariete, lento pero que golpea el frente por dos.',
                '👋 Se despiden Judas, el Curandero, el Escudero con clavos y el Guerrero sin escudo.',
                '⚖️ Clanes más igualados: ninguno arrasa ni se queda atrás.',
                '🚪 «Salir de sala» ahora te saca de verdad y deja tu hueco libre; si vuelves, entras si queda sitio. «Consejos» está justo a su derecha.',
                '🗺️ El nombre de cada nación aparece sobre su capital en el mapa.'
            ]
        },
        {
            version: '1.2.3.4',
            date: '10 de diciembre de 2026',
            items: [
                '⚔️ Guerra 7 más equilibrada: Liebres y Palomas tardan más en reclutarse, y el Golem y la Catapulta de la Montaña por fin pintan algo.',
                '🛡️ El Arquero con escudo pierde un poco de vida.',
                '🤖 En automático ya no se manda por defecto a una Liebre o una Paloma, y la IA más difícil juega mejor.'
            ]
        },
        {
            version: '1.2.3.3',
            date: '10 de diciembre de 2026',
            items: [
                '👫 PERFILIA, UNANIMIX y A-X-F ya se pueden jugar solo entre dos, cada uno desde su móvil.',
                '📰 ¡Esta pantalla! Toca la versión del menú para ver las novedades de cada versión.'
            ]
        },
        {
            version: '1.2.3.2',
            date: '10 de diciembre de 2026',
            items: [
                '🎨 Nuevo juego A-X-F (beta): alguien recibe una nota secreta del 1 al 10 y la da a entender con una pista; los demás intentan adivinarla.',
                '📱 Modo UNIMÓVIL en PERFILIA y UNANIMIX: jugad todos con un solo móvil, pasándolo de mano en mano.',
                '📖 En los juegos nuevos, la explicación aparece ahora debajo de la configuración de la sala.',
                '⚔️ Guerra 7: sala de espera más compacta y tarjetas de clan más claras.'
            ]
        },
        {
            version: '1.2.3.1',
            date: '10 de diciembre de 2026',
            items: [
                '🟢 Nuevo juego UNANIMIX (beta): escribe 8 palabras sobre un tema y suma puntos por cada una que coincida con las de los demás.',
                '🏆 Al terminar una partida se anuncia al ganador con su podio.',
                '🗣️ Tabú: nuevo modo con un solo teléfono que va pasando de mano en mano.',
                '⚔️ Guerra 7: mapas de España y del Archipiélago, cuatro niveles de dificultad y nuevas tropas al conquistar capitales.',
                '🌗 Todo se lee mejor en modo claro y en modo oscuro, y hay fondos de pantalla nuevos.'
            ]
        },
        {
            version: '1.2.3.0',
            date: '9 de diciembre de 2026',
            items: [
                '💥 Nuevo juego PERFILIA (beta): ¿cuánto conoces a tus amigos? Adivina qué elegirían ante cada dilema y llega el primero a la meta.'
            ]
        },
        {
            version: '1.2.2.0',
            date: '9 de diciembre de 2026',
            items: [
                '👥 Amigos: añade a tus amigos y mira quién está conectado.',
                '🪙 Llegan los Xarcoins y el rango Habitual, con ventajas para quienes más juegan.',
                '🏆 Torneos con premio.',
                '📅 +5 puntos por resolver retos de días anteriores en Contexto, Wordle y Sudoku.',
                '⚙️ Más opciones en tu perfil y mejor manejo desde el ordenador.',
                '⚔️ Guerra 7 va más fluida.'
            ]
        },
        {
            version: '1.2.1.0',
            date: '9 de diciembre de 2026',
            items: [
                '🟩 Nuevo Wordle diario, con pistas y ranking semanal.',
                '🔔 Avisos y notificaciones en el botón flotante.',
                '🔍 Contexto renovado: pistas, premios diarios, ranking de los 5 mejores y modo oscuro.',
                '🕵️ El Impostor: el anfitrión decide quién gana la ronda. Tabú, con tarjetas más claras.',
                '⚔️ Guerra 7: campaña completa con premios, revancha, tutorial, sonido y vibración.',
                '⭐ Puntos en más salas, podio en El MÁS... y un botón de volver más cómodo en todas las salas.'
            ]
        },
        {
            version: '1.1.0.2',
            date: '7 de diciembre de 2026',
            items: [
                '⚔️ Guerra 7 estrena su campaña: conquista el mapa con tu clan frente a otros jugadores y la máquina.'
            ]
        },
        {
            version: '1.1.0.1',
            date: '4 de diciembre de 2026',
            items: [
                '⚔️ Guerra 7: batallas completas, con tropas, habilidades y un campo de pruebas.'
            ]
        },
        {
            version: '1.1.0.0',
            date: '4 de diciembre de 2026',
            items: [
                '⚔️ Primeros pasos de Guerra 7, el juego de estrategia por clanes.',
                '✨ Mejoras generales en todo el Arcade.'
            ]
        },
        {
            version: '1.0.1.1',
            date: '3 de diciembre de 2026',
            items: [
                '🔧 Arreglos en los accesos a Tier List, Mus y FIFA.'
            ]
        },
        {
            version: '1.0.1.0',
            date: '3 de diciembre de 2026',
            items: [
                '🪪 Perfil renovado: escribe algo sobre ti y mira cuál es tu sala más jugada.',
                '⭐ Mejoras en los puntos y los avatares.'
            ]
        },
        {
            version: '1.0.0.5',
            date: '2 de diciembre de 2026',
            items: [
                '📖 Dark Stories: 18 historias nuevas, 63 en total.'
            ]
        },
        {
            version: '1.0.0.4',
            date: '2 de diciembre de 2026',
            items: [
                '🌗 Ajustes del modo claro y oscuro.',
                '📖 Dark Stories y Torneos, renovados.'
            ]
        },
        {
            version: '1.0.0.0',
            date: '2 de diciembre de 2026',
            items: [
                '🎉 Primera versión numerada del Arcade.',
                '🔢 Nuevo Sudoku diario, con ranking y premio para el primero en resolverlo.',
                '🪪 Pasaporte de jugador según tu rango.'
            ]
        }
    ].map(entry => Object.freeze({ ...entry, items: Object.freeze([...entry.items]) })));

    function parseVersion(value) {
        const parts = String(value || '').trim().replace(/^v/i, '').split('.').map(part => Number.parseInt(part, 10));
        return parts.length && parts.every(Number.isFinite) ? parts : null;
    }

    function compareVersions(a, b) {
        const left = parseVersion(a) || [];
        const right = parseVersion(b) || [];
        for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
            const diff = (left[i] || 0) - (right[i] || 0);
            if (diff) return Math.sign(diff);
        }
        return 0;
    }

    // Las entradas visibles con la versión publicada (de la más reciente a
    // la más antigua). Sin versión conocida, todas.
    function entriesFor(currentVersion, list = CHANGELOG) {
        if (!parseVersion(currentVersion)) return list.slice();
        return list.filter(entry => compareVersions(entry.version, currentVersion) <= 0);
    }

    // --- Pantalla ---------------------------------------------------------------------------

    const state = { entries: [], index: 0, overlay: null, lastFocus: null };

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function currentVersion() {
        const badge = document.getElementById('hubAppVersion');
        return badge?.dataset.version || badge?.textContent || '';
    }

    function build() {
        const overlay = el('div', 'cl-overlay hidden');
        overlay.id = 'changelogModal';
        overlay.addEventListener('click', event => { if (event.target === overlay) close(); });

        const dialog = el('div', 'cl-dialog');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-labelledby', 'clTitle');

        const head = el('div', 'cl-head');
        const title = el('h2', 'cl-title', '📰 Novedades');
        title.id = 'clTitle';
        const closeBtn = el('button', 'cl-close', '✕');
        closeBtn.type = 'button';
        closeBtn.setAttribute('aria-label', 'Cerrar');
        closeBtn.addEventListener('click', close);
        head.append(title, closeBtn);

        const meta = el('div', 'cl-meta');
        meta.setAttribute('aria-live', 'polite');
        const version = el('span', 'cl-version');
        const badge = el('span', 'cl-badge', 'Tu versión');
        const date = el('span', 'cl-date');
        meta.append(version, badge, date);

        const list = el('ul', 'cl-list');

        const nav = el('div', 'cl-nav');
        const prev = el('button', 'cl-btn', '◀ Anterior');
        prev.type = 'button';
        prev.title = 'Versión anterior';
        prev.addEventListener('click', () => go(1));
        const count = el('span', 'cl-count');
        const next = el('button', 'cl-btn', 'Siguiente ▶');
        next.type = 'button';
        next.title = 'Versión siguiente';
        next.addEventListener('click', () => go(-1));
        nav.append(prev, count, next);

        dialog.append(head, meta, list, nav);
        overlay.append(dialog);
        overlay.addEventListener('keydown', event => {
            if (event.key === 'Escape') close();
            else if (event.key === 'ArrowLeft') go(1);
            else if (event.key === 'ArrowRight') go(-1);
        });
        document.body.append(overlay);
        Object.assign(state, { overlay, version, badge, date, list, prev, next, count, closeBtn });
        return overlay;
    }

    function paint() {
        const entry = state.entries[state.index];
        if (!entry) return;
        state.version.textContent = `v${entry.version}`;
        state.badge.classList.toggle('hidden', state.index !== 0);
        state.date.textContent = entry.date;
        state.list.replaceChildren(...entry.items.map(item => el('li', 'cl-item', item)));
        // El índice 0 es la más reciente: «Anterior» va hacia atrás en el tiempo.
        state.prev.disabled = state.index >= state.entries.length - 1;
        state.next.disabled = state.index <= 0;
        state.count.textContent = `${state.entries.length - state.index} / ${state.entries.length}`;
        state.list.scrollTop = 0;
    }

    function go(step) {
        const target = state.index + step;
        if (target < 0 || target >= state.entries.length) return;
        state.index = target;
        paint();
    }

    function open() {
        if (typeof document === 'undefined') return;
        state.entries = entriesFor(currentVersion());
        if (!state.entries.length) return;
        state.index = 0;
        if (!state.overlay) build();
        paint();
        state.lastFocus = document.activeElement;
        state.overlay.classList.remove('hidden');
        state.closeBtn.focus();
    }

    function close() {
        if (!state.overlay) return;
        state.overlay.classList.add('hidden');
        if (state.lastFocus && typeof state.lastFocus.focus === 'function') state.lastFocus.focus();
    }

    return { CHANGELOG, parseVersion, compareVersions, entriesFor, open, close };
}));
