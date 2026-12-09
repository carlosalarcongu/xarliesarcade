'use strict';

// Barras de volver compactas en todas las salas, ranking de Contexto (top 5
// + fila propia) y tema oscuro de Contexto.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('main.js compacta las barras de volver de todas las salas al arrancar', () => {
    const main = read('public/js/main.js');
    assert.match(main, /app\.initFloatingWidget\(\);\s*app\.compactBackNavs\(\);/);
    assert.match(main, /root\.querySelectorAll\('\.back-nav'\)/);
    assert.match(main, /button\.setAttribute\('aria-label', name\)/, 'el texto pasa a aria-label');
    assert.match(main, /nav\.classList\.add\(floating \? 'nav-compact' : 'nav-inline-compact'\)/);
    assert.match(main, /\['⬅', '←', '◀', '❌', '🚪'\]\.includes\(icon\)\) button\.classList\.add\('nav-btn-exit'\)/);
});

test('las barras compactas no ocupan fila: van en la esquina y el título comparte línea', () => {
    const css = read('public/css/compact-nav.css');
    assert.match(css, /\.back-nav\.nav-compact \{[^}]*position: fixed !important;\s*top: 10px;\s*left: 10px;/);
    assert.match(css, /button\.nav-btn-icon \{[^}]*width: 40px !important/);
    assert.match(css, /\.nav-follow-heading \{[^}]*text-align: center !important/);
    assert.match(css, /\.back-nav\.nav-compact \{[^}]*flex-direction: column !important/, 'iconos en vertical');
    assert.match(css, /\.nav-follow-heading \{[^}]*margin-top: 0 !important;[^}]*min-height: var\(--nav-stack/, 'el título va arriba, en la franja de los iconos');
    assert.match(css, /\.nav-follow-heading \{[^}]*padding: 2px 124px 0 !important;/, 'mismo hueco a ambos lados: centrado');
    assert.match(css, /\.nav-follow-heading \{[^}]*align-items: flex-start;/, 'arriba del todo');
    assert.match(css, /button\.nav-btn-exit \{\s*order: -1;/, 'salir encima de la ayuda');
    assert.match(css, /body:has\(\.modal-overlay:not\(\.hidden\)\) \.back-nav\.nav-compact \{\s*visibility: hidden;/, 'sin iconos en las clasificaciones y demás ventanas');
    assert.doesNotMatch(css, /has-compact-nav/, 'no cambia el posicionamiento de las pantallas');
    const head = read('views/partials/head.ejs');
    assert.match(head, /compact-nav\.css\?v=/);
});

test('todas las barras de volver de las vistas tienen icono que compactar', () => {
    const dirs = ['views/games', 'views/partials'];
    const navButtons = [];
    for (const dir of dirs) {
        for (const file of fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.ejs'))) {
            const html = read(path.join(dir, file));
            const re = /<div class="back-nav[^"]*"[^>]*>([\s\S]*?)<\/div>/g;
            let match;
            while ((match = re.exec(html))) {
                for (const btn of match[1].matchAll(/<button[^>]*>([^<]*)<\/button>/g)) {
                    navButtons.push({ file, label: btn[1].trim() });
                }
            }
        }
    }
    assert.ok(navButtons.length > 30);
    const icon = /^(\p{Extended_Pictographic}|[⬅←◀])/u;
    // El conmutador «All» de Tier List no es navegación: va dentro de su barra de herramientas.
    const missing = navButtons.filter(b => !icon.test(b.label) && !(b.file === 'tierlist.ejs' && b.label === 'All'));
    assert.deepEqual(missing, []);
});

test('Guerra 7: «Salir de Sala» con texto y el volver al mapa como icono', () => {
    const view = read('views/games/guerra7.ejs');
    assert.match(view, /class="g7-back-button g7-exit-button"[\s\S]*?>\s*Salir de Sala\s*<\/button>/);
    assert.match(view, /id="g7PreparationBack" class="g7-combat-back g7-back-icon" aria-label="Volver al mapa"/);
});

test('ranking de Contexto: top 5 y la fila propia si se está fuera', () => {
    const { buildRankingView } = require('../games/contexto');
    const data = { Ana: 50, Bea: 40, Carla: 30, Dani: 20, Eva: 10, Fran: 5, Gema: 1 };

    const outsider = buildRankingView(data, 'gema');
    assert.deepEqual(outsider.map(e => e.name), ['Ana', 'Bea', 'Carla', 'Dani', 'Eva', 'Gema']);
    assert.deepEqual(outsider.at(-1), { name: 'Gema', pts: 1, rank: 7, isMe: true });
    assert.equal(outsider.filter(e => e.isMe).length, 1);

    const insider = buildRankingView(data, 'Carla');
    assert.equal(insider.length, 5);
    assert.equal(insider.find(e => e.isMe).name, 'Carla');

    assert.equal(buildRankingView(data, '').length, 5, 'sin sesión: solo el top 5');
    assert.equal(buildRankingView(data, 'NoExiste').length, 5);
    assert.deepEqual(buildRankingView({}, 'Ana'), []);
});

test('ranking de Contexto: la fila propia sale de la sesión verificada, no del cliente', () => {
    const contexto = require('../games/contexto');
    const ranking = {};
    for (let i = 0; i < 8; i++) ranking[`J${i}`] = 100 - i;
    const view = (socketData, action) => {
        const handlers = new Map();
        const sent = [];
        const socket = { id: `s${Math.random()}`, data: socketData, on: (e, h) => handlers.set(e, h), emit: (e, p) => sent.push({ e, p }) };
        const fsMod = require('node:fs');
        const realRead = fsMod.readFileSync;
        const realExists = fsMod.existsSync;
        fsMod.existsSync = f => String(f).endsWith('ranking_contexto.json') ? true : realExists(f);
        fsMod.readFileSync = (f, ...rest) => String(f).endsWith('ranking_contexto.json') ? JSON.stringify(ranking) : realRead(f, ...rest);
        try {
            contexto.handleSocket({}, socket);
            handlers.get('contexto_action')(action);
        } finally {
            fsMod.readFileSync = realRead;
            fsMod.existsSync = realExists;
        }
        return sent.find(item => item.e === 'contextoRankingData')?.p;
    };

    const spoofed = view({}, { type: 'getRanking', playerName: 'J7', user: 'J7' });
    assert.equal(spoofed.length, 5);
    assert.equal(spoofed.some(e => e.isMe), false);

    const verified = view({ authenticatedUsername: 'J7' }, { type: 'getRanking' });
    assert.equal(verified.length, 6);
    assert.deepEqual(verified.at(-1), { name: 'J7', pts: 93, rank: 8, isMe: true });
});

test('Contexto tiene tema oscuro que sigue al sistema, como el resto del Arcade', () => {
    const css = read('public/css/contexto.css');
    const dark = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'));
    assert.ok(dark.length > 100);
    for (const selector of ['body:has(#contextoScreen:not(.hidden))', '.ctx-panel', '.ctx-input', '.ctx-card', '.ctx-modal .ctx-modal-card']) {
        assert.ok(dark.includes(selector), selector);
    }
    const client = read('public/js/contexto.js');
    assert.match(client, /ArcadeRankingCards\.render/);
});

function loadRankingCards(userAvatar) {
    const vm = require('node:vm');
    class El {
        constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.className = ''; this.textContent = ''; this.innerHTML = ''; this.dataset = {}; this.isConnected = true;
            const set = new Set(); this.classList = { add: c => set.add(c), contains: c => set.has(c) }; }
        append(...n) { this.children.push(...n); }
        appendChild(n) { this.children.push(n); return n; }
        replaceChildren() { this.children = []; }
    }
    const window = { UserAvatar: userAvatar };
    vm.runInNewContext(read('public/js/rankingCards.js'), { window, document: { createElement: tag => new El(tag) }, globalThis: window });
    return { api: window.ArcadeRankingCards, El };
}

test('tarjetas de ranking: monigote, nombre personalizado, estilo de tarjeta y fila propia', () => {
    const calls = [];
    const { api, El } = loadRankingCards({
        render: (name, size) => { calls.push([name, size]); return `<svg data-n="${name}"></svg>`; },
        renderName: name => `<span class="ua-name">${name.replace(/</g, '&lt;')}</span>`,
        getProfileCardClass: name => (name === 'Ana' ? 'ua-card-dorada' : 'ua-card-clasica'),
        onChange() {}
    });
    const list = new El('div');
    api.render(list, [
        { name: 'Ana', pts: 50, rank: 1 },
        { name: 'Bea', pts: 40, rank: 2 },
        { name: 'Yo', pts: 3, rank: 9, isMe: true }
    ]);
    const [ana, bea, gap, me] = list.children;
    assert.match(ana.className, /arc-rank-card ua-profile-card ua-card-dorada is-top1/);
    assert.equal(ana.dataset.avatarUser, 'Ana', 'abre el perfil al pulsar');
    assert.equal(ana.children[1].innerHTML, '<svg data-n="Ana"></svg>');
    assert.equal(ana.children[2].children[0].innerHTML, '<span class="ua-name">Ana</span>');
    assert.equal(ana.children[3].textContent, '50 pts');
    assert.match(bea.className, /is-top2/);
    assert.equal(gap.className, 'arc-rank-gap');
    assert.match(me.className, /is-me/);
    assert.equal(me.children[0].textContent, '#9');
    assert.deepEqual(calls.map(c => c[1]), [40, 40, 40]);
});

test('tarjetas de ranking: sin UserAvatar el nombre se escribe como texto', () => {
    const { api, El } = loadRankingCards(undefined);
    const list = new El('div');
    api.render(list, [{ name: '<img src=x onerror=alert(1)>', pts: 1 }]);
    const name = list.children[0].children[2].children[0];
    assert.equal(name.textContent, '<img src=x onerror=alert(1)>');
    assert.equal(name.innerHTML, '');
    api.render(list, [], { emptyText: 'Vacío' });
    assert.equal(list.children[0].textContent, 'Vacío');
});

test('Contexto y Sudoku usan las tarjetas de ranking', () => {
    assert.match(read('public/js/sudoku.js'), /window\.ArcadeRankingCards\.render\(container, list,/);
    assert.match(read('views/partials/scripts.ejs'), /avatar\.js[^\n]*\n<script defer src="\/js\/rankingCards\.js\?v=/);
    assert.match(read('views/partials/head.ejs'), /ranking-cards\.css\?v=/);
});

test('Contexto no tiene botón de volver y su fila superior no queda bajo el widget', () => {
    const view = read('views/games/contexto.ejs');
    assert.doesNotMatch(view, /back-nav|goBackToHub/);
    const css = read('public/css/contexto.css');
    // Aprovecha la franja superior: arriba del todo, dejando libre el widget.
    // Fila superior arriba del todo, centrada y a todo el ancho.
    assert.match(css, /\.ctx-topbar \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto minmax\(0, 1fr\);[^}]*margin: 0 0 14px;/);
    assert.doesNotMatch(css, /padding-right: 118px/);
    assert.match(view, /<span class="ctx-btn-short"> Cómo jugar<\/span>/);
    assert.match(view, /aria-label="Contexto: Cómo jugar"/);
    assert.match(view, /aria-label="Contexto: Ranking"/);
});

test('salas multijugador: el nombre va en una tarjeta y en una sola línea', () => {
    const main = read('public/js/main.js');
    const css = read('public/css/compact-nav.css');
    assert.match(main, /MULTI_ROOM_SCREENS: \['loginScreen', 'consejoScreen', 'fiestaScreen'\]/);
    assert.match(main, /\/\(Lobby\|Game\)\$\/\.test\(host\.id\)[^\n]*\n\s*next\.classList\.add\('nav-title-card'\)/);
    assert.match(main, /while \(size > 13 && textWidth\(\) > room\)/, 'la letra se ajusta para caber');
    assert.match(main, /const max = window\.innerWidth >= 820 \? 52 : 38;/, 'grande');
    assert.match(css, /\.nav-title-card \{[^}]*font-family: 'Bebas Neue', 'Oswald'/, 'fuente de cartel alta y estrecha');
    assert.match(read('views/partials/head.ejs'), /family=Bebas\+Neue/);
    // Arriba, centrada y ajustada a la altura de la letra.
    assert.match(css, /\.nav-follow-heading\.nav-title-card \{[^}]*height: auto;[^}]*margin: 0 64px 16px !important;/, 'arriba, centrada y baja');
    assert.match(main, /card\.style\.setProperty\('margin-bottom', `\$\{gap\}px`, 'important'\);/, 'no queda bajo los iconos');
    assert.match(css, /\.nav-follow-heading\.nav-title-card \{[^}]*border-radius: 14px;[^}]*white-space: nowrap;/);
});

test('cada sala usa los colores de la carta de su juego', () => {
    const css = read('public/css/compact-nav.css');
    const main = read('public/js/main.js');
    for (const game of ['impostor', 'lobo', 'anecdotas', 'elmas', 'tabu', 'cifrasyletras', 'orden', 'pinturilloImp', 'torres', 'fiesta', 'consejo', 'guerra7']) {
        assert.match(css, new RegExp(`\\.nav-title-card\\[data-game="${game}"\\] \\{ --g-bg: #[0-9a-f]{6}; --g-accent: #[0-9a-f]{6}; \\}`), game);
    }
    assert.match(css, /\.nav-title-card \{[^}]*border: 2px solid var\(--g-accent\) !important;[^}]*color: var\(--g-accent\) !important;/);
    assert.match(main, /if \(host\.id !== 'loginScreen'\) next\.dataset\.game = gameKey;/);
    assert.match(main, /if \(room\) titleEl\.dataset\.game = room;/, 'la pantalla de entrada toma el juego elegido');
});

test('Contexto: el «Cómo jugar» muestra cada punto como texto normal', () => {
    const css = read('public/css/contexto.css');
    assert.match(css, /\.ctx-modal \.ctx-help-list li \{\s*display: block !important;/, 'anula el li flexible general');
    assert.match(css, /\.ctx-modal \.ctx-help-list \{[^}]*padding: 0;\s*list-style: none;/);
});

test('las salas multijugador no llevan botón de cómo jugar', () => {
    for (const view of ['games/elmas', 'games/impostor', 'games/cyl', 'games/pinturillo', 'games/anecdotas', 'games/torres', 'games/orden', 'games/tabu', 'games/lobo', 'partials/login']) {
        assert.doesNotMatch(read(`views/${view}.ejs`), /onclick="app\.showRules\(\)"/, view);
    }
});

test('Sudoku usa la misma fila superior que Contexto', () => {
    const view = read('views/games/sudoku.ejs');
    const css = read('public/css/contexto.css');
    const js = read('public/js/sudoku.js');
    assert.match(view, /<div class="ctx-topbar">[\s\S]*class="ctx-help-btn" onclick="app\.sudoku\.showHelp\(\)"[\s\S]*class="ctx-day-picker"[\s\S]*class="ctx-ranking-btn" onclick="app\.sudoku\.showRanking\(\)"/);
    assert.doesNotMatch(view, /sudoku-top-nav/);
    assert.match(view, /id="sudokuHelpModal" class="hidden modal-overlay ctx-modal"/);
    assert.match(css, /#contextoScreen \.ctx-topbar,\s*#sudokuScreen \.ctx-topbar \{/);
    assert.match(css, /#sudokuScreen \.ctx-help-btn,\s*#sudokuScreen \.ctx-ranking-btn \{/);
    assert.match(js, /nextDay: \(\) => \{[\s\S]*?dayNumber >= app\.sudoku\.todayDayNumber\) return;/, 'nunca un Sudoku futuro');
    assert.match(read('views/partials/head.ejs'), /contexto\.css\?v=20261208-ctx8/);
    assert.match(read('views/partials/scripts.ejs'), /sudoku\.js\?v=20261209-rangos1/);
});

test('Sudoku no tiene el desplegable de días', () => {
    const view = read('views/games/sudoku.ejs');
    assert.doesNotMatch(view, /<details|<select|sudoku-archive/);
    assert.match(view, /class="sudoku-day-status"[\s\S]*id="sudokuCurrentSummary"[\s\S]*id="sudokuMyPoints"/);
    assert.doesNotMatch(read('public/js/sudoku.js'), /sudokuDaySelect|sudokuArchiveDetails/);
});
