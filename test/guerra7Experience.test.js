'use strict';

// Fase 4 — Detección de eventos de campaña y presentación (avisos, sonido,
// vibración, preferencias y tutorial).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Events = require('../public/js/guerra7-events');
const { createFeedback, STORAGE_KEYS } = require('../public/js/guerra7-feedback');

function baseState(overrides = {}) {
    return {
        roomId: 'G7-1',
        phase: 'ACTIVE',
        viewerId: 'me',
        finalResult: null,
        players: [{ id: 'me', isMe: true }, { id: 'rival', isMe: false }],
        teams: [
            { nationId: 'redoria', nationName: 'Redoria', zoneId: 'R', playerId: 'me' },
            { nationId: 'verdalia', nationName: 'Verdalia', zoneId: 'V', playerId: 'rival' },
            { nationId: 'solaria', nationName: 'Solaria', zoneId: 'S', playerId: null }
        ],
        provinces: [
            { id: 'r1', name: 'Rojal', ownerCountryId: 'R' },
            { id: 'v1', name: 'Verdel', ownerCountryId: 'V' },
            { id: 's1', name: 'Solar', ownerCountryId: 'S' }
        ],
        ...overrides
    };
}

function snap(state, battles = []) {
    return Events.observe(state, battles);
}

function owners(state, changes) {
    return {
        ...state,
        provinces: state.provinces.map(province => ({
            ...province,
            ownerCountryId: changes[province.id] || province.ownerCountryId
        }))
    };
}

test('avisa cuando atacan una provincia propia, no en la primera lectura', () => {
    const state = baseState();
    const battle = {
        battleId: 'b1', status: 'ACTIVE', provinceId: 'r1', provinceName: 'Rojal',
        attackerName: 'Verdalia', defenderNationId: 'redoria'
    };

    assert.deepEqual(Events.diffCampaign(null, snap(state, [battle])), []);

    const events = Events.diffCampaign(snap(state, []), snap(state, [battle]));
    assert.equal(events[0].type, 'under_attack');
    assert.equal(events[0].priority, 'alert');
    assert.match(events[0].message, /Verdalia ataca Rojal/);
});

test('distingue provincia perdida, conquistada y cambios ajenos', () => {
    const before = baseState();

    const lost = Events.diffCampaign(snap(before), snap(owners(before, { r1: 'V' })));
    assert.deepEqual(lost.map(item => item.type), ['province_lost']);

    const won = Events.diffCampaign(snap(before), snap(owners(before, { v1: 'R' })));
    assert.deepEqual(won.map(item => item.type), ['province_conquered']);

    const other = Events.diffCampaign(snap(before), snap(owners(before, { s1: 'V' })));
    assert.deepEqual(other.map(item => [item.type, item.priority]), [['province_changed', 'info']]);
});

test('las alertas van primero', () => {
    const before = baseState();
    const after = owners(before, { s1: 'V', r1: 'S', v1: 'R' });

    assert.deepEqual(
        Events.diffCampaign(snap(before), snap(after)).map(item => item.priority),
        ['alert', 'success', 'info']
    );
});

test('defensa resuelta, eliminación y resultado final', () => {
    const before = baseState();
    const active = [{ battleId: 'b1', status: 'ACTIVE', provinceId: 'r1', defenderNationId: 'redoria' }];
    const finished = [{ ...active[0], status: 'FINISHED', result: { outcome: 'defender_victory' } }];

    assert.deepEqual(
        Events.diffCampaign(snap(before, active), snap(before, finished)).map(item => item.type),
        ['defense_won']
    );

    const eliminated = baseState({
        teams: before.teams.map(team => team.nationId === 'redoria' ? { ...team, eliminated: true } : team)
    });
    assert.deepEqual(Events.diffCampaign(snap(before), snap(eliminated)).map(item => item.type), ['eliminated']);

    const finishedState = baseState({
        phase: 'FINISHED',
        finalResult: { reason: 'time', winner: { name: 'yo', nationId: 'redoria' } }
    });
    const types = Events.diffCampaign(snap(before), snap(finishedState)).map(item => item.type);
    assert.ok(types.includes('victory'));
    assert.ok(types.includes('campaign_finished'));
});

test('la revancha y el cambio de sala no generan avisos', () => {
    const finished = baseState({ phase: 'FINISHED' });
    const lobby = baseState({ phase: 'LOBBY', provinces: owners(finished, { v1: 'R' }).provinces });

    assert.deepEqual(Events.diffCampaign(snap(finished), snap(lobby)), []);
    assert.deepEqual(
        Events.diffCampaign(snap(finished), snap(owners(baseState({ roomId: 'G7-2' }), { r1: 'V' }))),
        []
    );
});

test('el aviso de tiempo se da una sola vez en el último minuto', () => {
    const state = baseState({ campaignEndsAt: 100000 });
    assert.equal(Events.shouldWarnLowTime(state, 30000, false), false);
    assert.equal(Events.shouldWarnLowTime(state, 45000, false), true);
    assert.equal(Events.shouldWarnLowTime(state, 45000, true), false);
    assert.equal(Events.shouldWarnLowTime({ ...state, phase: 'FINISHED' }, 45000, false), false);
});

// --- Presentación con un DOM mínimo -----------------------------------------

function fakeDom() {
    const nodes = new Map();

    function makeNode(id) {
        const listeners = {};
        const node = {
            id,
            hidden: false,
            dataset: {},
            attributes: {},
            textContent: '',
            className: '',
            children: [],
            classList: {
                set: new Set(),
                add(name) { this.set.add(name); },
                remove(name) { this.set.delete(name); },
                toggle(name, force) { force ? this.set.add(name) : this.set.delete(name); }
            },
            setAttribute(name, value) { this.attributes[name] = value; },
            getAttribute(name) { return this.attributes[name]; },
            addEventListener(event, handler) { listeners[event] = handler; },
            click() { listeners.click?.(); },
            prepend(child) { child.parent = node; node.children.unshift(child); },
            remove() {
                if (!node.parent) return;
                node.parent.children = node.parent.children.filter(item => item !== node);
            },
            get lastElementChild() { return node.children[node.children.length - 1]; }
        };
        return node;
    }

    return {
        nodes,
        getElementById(id) {
            if (!nodes.has(id)) nodes.set(id, makeNode(id));
            return nodes.get(id);
        },
        createElement() { return makeNode(null); }
    };
}

function withStorage(initial = {}) {
    const values = new Map(Object.entries(initial));
    globalThis.localStorage = {
        getItem: key => (values.has(key) ? values.get(key) : null),
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: key => values.delete(key)
    };
    return values;
}

test('preferencias: sonido y vibración activados por defecto y persistentes', () => {
    const values = withStorage();
    const doc = fakeDom();
    const vibrations = [];
    const feedback = createFeedback({ document: doc, navigator: { vibrate: pattern => vibrations.push(pattern) } });

    assert.deepEqual({ ...feedback.settings }, { sound: true, vibration: true });

    feedback.bindControls();
    doc.getElementById('g7ToggleSound').click();
    assert.equal(values.get(STORAGE_KEYS.sound), '0');
    assert.equal(doc.getElementById('g7ToggleSound').getAttribute('aria-pressed'), 'false');

    doc.getElementById('g7ToggleVibration').click();
    assert.equal(values.get(STORAGE_KEYS.vibration), '0');

    const restored = createFeedback({ document: doc, navigator: {} });
    assert.deepEqual({ ...restored.settings }, { sound: false, vibration: false });
});

test('la vibración solo actúa en avisos importantes y si está activada', () => {
    withStorage();
    const vibrations = [];
    const feedback = createFeedback({ document: fakeDom(), navigator: { vibrate: pattern => vibrations.push(pattern) } });

    feedback.notify([{ type: 'province_changed', priority: 'info', message: 'x' }]);
    assert.equal(vibrations.length, 0);

    feedback.notify([{ type: 'under_attack', priority: 'alert', message: 'x' }]);
    assert.equal(vibrations.length, 1);

    feedback.setSetting('vibration', false);
    feedback.notify([{ type: 'under_attack', priority: 'alert', message: 'x' }]);
    assert.equal(vibrations.length, 1);
});

test('sin soporte de vibración, el botón se oculta', () => {
    withStorage();
    const doc = fakeDom();
    createFeedback({ document: doc, navigator: {} }).bindControls();
    assert.equal(doc.getElementById('g7ToggleVibration').hidden, true);
});

test('los avisos no se acumulan: como máximo tres y los informativos se agrupan', () => {
    withStorage();
    const doc = fakeDom();
    const feedback = createFeedback({ document: doc, navigator: {} });

    feedback.notify([
        { type: 'province_changed', priority: 'info', message: 'a' },
        { type: 'province_changed', priority: 'info', message: 'b' },
        { type: 'province_changed', priority: 'info', message: 'c' },
        { type: 'province_changed', priority: 'info', message: 'd' }
    ]);

    const toasts = doc.getElementById('g7Toasts').children;
    assert.equal(toasts.length, 1);
    assert.match(toasts[0].textContent, /y 3 novedades más/);

    for (let i = 0; i < 5; i++) feedback.showToast(`alerta ${i}`, 'alert');
    assert.equal(doc.getElementById('g7Toasts').children.length, 3);
});

test('cada consejo del tutorial se muestra una vez y se puede reiniciar', () => {
    const values = withStorage();
    const doc = fakeDom();
    const feedback = createFeedback({ document: doc, navigator: {} });

    assert.equal(feedback.showTip('war'), true);
    feedback.dismissTip();
    assert.deepEqual(JSON.parse(values.get(STORAGE_KEYS.tutorial)), ['war']);

    assert.equal(createFeedback({ document: doc, navigator: {} }).showTip('war'), false);

    feedback.resetTutorial();
    assert.equal(feedback.showTip('war'), true);
});

test('sin Web Audio el sonido falla en silencio', () => {
    withStorage();
    const feedback = createFeedback({ document: fakeDom(), navigator: {} });
    assert.equal(feedback.playSound('alert'), false);
});

test('la vista incluye los controles y los scripts se cargan antes de la campaña', () => {
    const view = fs.readFileSync(path.join(__dirname, '..', 'views', 'games', 'guerra7.ejs'), 'utf8');
    const scripts = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', 'scripts.ejs'), 'utf8');

    for (const id of ['g7Toasts', 'g7ToggleSound', 'g7ToggleVibration', 'g7TutorialReset', 'g7Tip', 'g7TipText', 'g7TipClose']) {
        assert.ok(view.includes(`id="${id}"`), id);
    }

    assert.ok(!view.includes('\\n'), 'sin secuencias \\n literales en la vista');

    const order = ['guerra7-events.js', 'guerra7-feedback.js', 'guerra7-campaign.js'].map(name => scripts.indexOf(name));
    assert.ok(order.every(index => index >= 0));
    assert.deepEqual([...order].sort((a, b) => a - b), order);
});
