'use strict';

// Tabú: nueva tarjeta de juego (palabra objetivo protagonista y prohibidas
// en tarjetas). Ejecuta el cliente real en una VM con un DOM mínimo.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const escapeHtml = require('../public/js/htmlSafety');

class FakeElement {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase();
        this.children = [];
        this.className = '';
        this.textContent = '';
        this.innerHTML = '';
        this.style = {};
        const classes = new Set();
        this.classList = {
            add: (...names) => names.forEach(name => classes.add(name)),
            remove: (...names) => names.forEach(name => classes.delete(name)),
            toggle: () => {},
            contains: name => classes.has(name)
        };
    }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(node) { this.children.push(node); return node; }
    find(className) {
        if (this.className.split(' ').includes(className)) return this;
        for (const child of this.children) {
            const found = child.find?.(className);
            if (found) return found;
        }
        return null;
    }
    findAll(className, out = []) {
        if (this.className.split(' ').includes(className)) out.push(this);
        for (const child of this.children) child.findAll?.(className, out);
        return out;
    }
}

function loadTabuClient() {
    const nodes = new Map();
    const handlers = new Map();
    const document = {
        getElementById: id => {
            if (!nodes.has(id)) nodes.set(id, new FakeElement('div'));
            return nodes.get(id);
        },
        createElement: tag => new FakeElement(tag),
        addEventListener() {}
    };
    const app = { currentRoom: 'tabu', myPlayerId: 'p1', showScreen() {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tabu.js'), 'utf8'), {
        app,
        window: { escapeHtml },
        document,
        socket: { on: (event, handler) => handlers.set(event, handler), emit() {} },
        alert() {},
        confirm: () => false,
        setTimeout,
        clearTimeout
    });
    return { app, handlers, document };
}

const CARD = { word: 'Guitarra', forbidden: ['Cuerdas', 'Música', 'Tocar', '<img src=x onerror=alert(1)>'] };

function playingState(overrides = {}) {
    return {
        players: [
            { id: 'p1', name: 'Ana', team: 'BLUE', isAdmin: true },
            { id: 'p2', name: '<b>Bea</b>', team: 'BLUE' },
            { id: 'p3', name: 'Carla', team: 'RED' }
        ],
        gameInProgress: true,
        isPaused: false,
        settings: { totalRounds: 3 },
        turnData: {
            status: 'PLAYING', currentTeam: 'BLUE', describerId: 'p1', currentCard: CARD,
            score: { BLUE: 2, RED: 1 }, roundNumber: 1, timer: 45, skipsRemaining: 2
        },
        ...overrides
    };
}

test('la palabra objetivo va en una tarjeta destacada y cada prohibida en la suya', () => {
    const { app } = loadTabuClient();
    const stage = app.tabu.buildCard(CARD);

    const target = stage.find('tabu-target-card');
    assert.ok(target);
    assert.equal(target.find('tabu-target-word').textContent, 'Guitarra');

    const tiles = stage.findAll('tabu-forbidden-card');
    assert.equal(tiles.length, 4);
    assert.deepEqual(tiles.map(tile => tile.textContent), CARD.forbidden);
    // El texto se escribe como texto: no se interpreta HTML.
    assert.ok(tiles.every(tile => tile.innerHTML === ''));
});

test('el describidor ve la nueva tarjeta y los botones; sin línea horizontal', () => {
    const { handlers, document } = loadTabuClient();
    handlers.get('updateTabuState')(playingState());

    const area = document.getElementById('tabuCardArea');
    assert.doesNotMatch(area.innerHTML, /<hr/);
    assert.match(area.innerHTML, /&lt;b&gt;Bea&lt;\/b&gt;/, 'los nombres se escapan');
    const stage = area.children.at(-1);
    assert.equal(stage.className, 'tabu-card-stage');
    assert.equal(stage.findAll('tabu-forbidden-card').length, 4);
    assert.equal(document.getElementById('tabuActionButtons').classList.contains('hidden'), false);
});

test('los turnos y equipos no cambian: quien adivina no ve la tarjeta', () => {
    const { app, handlers, document } = loadTabuClient();
    app.myPlayerId = 'p2'; // mismo equipo, no describe
    handlers.get('updateTabuState')(playingState());
    const area = document.getElementById('tabuCardArea');
    assert.equal(area.children.length, 0);
    assert.match(area.innerHTML, /¡ADIVINA!/);
    assert.doesNotMatch(area.innerHTML, /Guitarra/);

    // El equipo rival vigila la tarjeta pero no tiene botones.
    const rival = loadTabuClient();
    rival.app.myPlayerId = 'p3';
    rival.handlers.get('updateTabuState')(playingState());
    assert.equal(rival.document.getElementById('tabuCardArea').children.at(-1).className, 'tabu-card-stage');
    assert.equal(rival.document.getElementById('tabuActionButtons').classList.contains('hidden'), true);
});

test('los estilos agrandan la tipografía y se adaptan a móvil y escritorio', () => {
    const view = fs.readFileSync(path.join(__dirname, '..', 'views', 'games', 'tabu.ejs'), 'utf8');
    assert.match(view, /\.tabu-target-word \{[^}]*font-size: clamp\(2\.4rem, 11vw, 4rem\)/);
    assert.match(view, /\.tabu-forbidden-card \{[^}]*font-size: clamp\(1\.2rem, 5\.4vw, 1\.6rem\)/);
    assert.match(view, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
    assert.match(view, /@media \(min-width: 720px\)/);
    assert.match(view, /#tabuCardArea \{ padding-bottom: 120px; \}/, 'no queda bajo los botones fijos');
});
