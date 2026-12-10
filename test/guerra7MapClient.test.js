'use strict';

// Cliente del mapa (public/js/guerra7.js) con varios mapas (volcánico y España peninsular):
// se ejecuta el archivo real en una VM con un DOM mínimo y un fetch que
// sirve los JSON del repositorio. Comprueba la representación SVG, la
// selección de provincias y el cambio de mapa según la sala.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const readJson = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

class FakeClassList {
    constructor() { this.set = new Set(); }
    add(...names) { names.forEach(n => this.set.add(n)); }
    remove(...names) { names.forEach(n => this.set.delete(n)); }
    contains(name) { return this.set.has(name); }
    toggle(name, force) {
        const on = force === undefined ? !this.set.has(name) : Boolean(force);
        if (on) this.set.add(name); else this.set.delete(name);
        return on;
    }
}

class FakeElement {
    constructor(tag, doc) {
        this.tagName = tag;
        this.ownerDocument = doc;
        this.children = [];
        this.parentNode = null;
        this.attributes = {};
        this.dataset = {};
        this.classList = new FakeClassList();
        this.listeners = {};
        this.style = {};
        this._text = '';
        this.innerHTML = '';
    }
    setAttribute(name, value) {
        const text = String(value);
        this.attributes[name] = text;
        if (name === 'id') this.ownerDocument.byId.set(text, this);
        if (name === 'class') {
            this.classList = new FakeClassList();
            text.split(/\s+/).filter(Boolean).forEach(c => this.classList.add(c));
        }
        if (name.startsWith('data-')) {
            const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            this.dataset[key] = text;
        }
    }
    getAttribute(name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null; }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    append(...nodes) { nodes.forEach(n => this.appendChild(n)); }
    replaceChildren(...nodes) { this.children = []; nodes.forEach(n => this.appendChild(n)); }
    addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); }
    dispatch(type, extra = {}) {
        const event = { type, target: this, preventDefault() {}, stopPropagation() {}, ...extra };
        for (const handler of this.listeners[type] || []) handler(event);
        return event;
    }
    querySelectorAll() { return []; }
    insertAdjacentHTML(_, html) { this.innerHTML += html; }
    scrollIntoView() {}
    getBBox() { return { x: 0, y: 0, width: 1, height: 1 }; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 700, height: 700 }; }
    setPointerCapture() {}
    get textContent() { return this._text; }
    set textContent(value) { this._text = String(value); }
    descendants() {
        const out = [];
        const walk = node => node.children.forEach(child => { out.push(child); walk(child); });
        walk(this);
        return out;
    }
}

function createEnvironment() {
    const doc = {
        byId: new Map(),
        getElementById(id) { return this.byId.get(id) || null; },
        createElementNS(_, tag) { return new FakeElement(tag, doc); },
        querySelectorAll(selector) {
            const match = selector.match(/^#(\S+) \.(\S+)$/);
            if (!match) return [];
            const parent = this.byId.get(match[1]);
            return parent ? parent.descendants().filter(n => n.classList.contains(match[2])) : [];
        }
    };

    const make = (id, tag = 'div') => {
        const node = new FakeElement(tag, doc);
        node.setAttribute('id', id);
        return node;
    };

    const svg = make('g7MapSvg', 'svg');
    for (const id of ['g7MapImage', 'g7MapOverlay']) svg.appendChild(make(id, 'image'));
    for (const id of ['g7ProvinceLayer', 'g7NeutralHatchLayer', 'g7CampaignWarLayer', 'g7LabelLayer', 'g7CapitalLayer',
        'g7CampaignBannerLayer', 'g7CampaignWarBarLayer', 'g7CampaignActionLayer']) {
        svg.appendChild(make(id, 'g'));
    }
    for (const id of ['g7MapViewport', 'g7MapRibbon', 'g7ProvinceInfo', 'g7CountryList', 'g7ProvinceCount',
        'g7CountryCount', 'g7CapitalCount', 'g7TopologyStatus', 'g7ScenarioStatus']) {
        make(id);
    }

    const files = {
        '/api/maps/volcanic': 'volcanic_provinces.json',
        '/api/guerra7/world': 'guerra7_world.json',
        '/api/guerra7/scenario': 'guerra7_scenario.json',
        '/api/guerra7/maps/iberia/geometry': 'data/guerra7/iberia/geometry.json',
        '/api/guerra7/maps/iberia/world': 'data/guerra7/iberia/world.json',
        '/api/guerra7/maps/iberia/scenario': 'data/guerra7/iberia/scenario.json'
    };
    const requested = [];
    const fetch = async url => {
        requested.push(url);
        const file = files[url];
        if (!file) return { ok: false, status: 404, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => readJson(file) };
    };

    const window = { innerWidth: 1200 };
    const context = vm.createContext({
        window,
        document: doc,
        fetch,
        console: { ...console, error() {}, warn() {} },
        setTimeout,
        clearTimeout,
        Date,
        Map,
        Set
    });
    vm.runInContext(fs.readFileSync(path.join(root, 'public/js/guerra7.js'), 'utf8'), context);

    return { api: window.guerra7, doc, svg, requested };
}

const iberia = readJson('data/guerra7/iberia/geometry.json');
const iberiaWorld = readJson('data/guerra7/iberia/world.json');

test('cliente: carga el mapa volcánico por defecto', async () => {
    const env = createEnvironment();
    await env.api.init();

    assert.equal(env.api.getActiveMapId(), 'volcanic');
    assert.equal(env.doc.getElementById('g7ProvinceLayer').children.length, 16);
    assert.equal(env.doc.getElementById('g7MapImage').getAttribute('href'), '/img/games/volcanicMap.webp');
    assert.equal(env.doc.getElementById('g7MapOverlay').getAttribute('display'), 'none');
    assert.equal(env.doc.getElementById('g7NeutralHatchLayer').children.length, 0);
    assert.ok(!env.requested.some(url => url.includes('/maps/iberia')), 'no descarga España si no se usa');
});

test('cliente: genera la representación SVG de España', async () => {
    const env = createEnvironment();
    assert.equal(await env.api.activateMap('iberia'), true);

    const layer = env.doc.getElementById('g7ProvinceLayer');
    const polygons = layer.children;
    assert.equal(polygons.length, 47);
    assert.equal(env.doc.getElementById('g7ProvinceCount').textContent, '47');
    assert.equal(env.doc.getElementById('g7CountryCount').textContent, '12');
    assert.equal(env.doc.getElementById('g7CapitalCount').textContent, '12');

    // Cada polígono es seleccionable, lleva su color de país y puntos válidos.
    const colors = new Map(iberiaWorld.countries.map(c => [c.id, c.color]));
    for (const polygon of polygons) {
        const province = iberia.provinces.find(p => p.id === polygon.dataset.provinceId);
        assert.ok(province);
        assert.equal(polygon.getAttribute('role'), 'button');
        assert.equal(polygon.getAttribute('tabindex'), '0');
        assert.equal(polygon.getAttribute('fill'), colors.get(province.zoneId));
        const points = polygon.getAttribute('points').split(' ');
        assert.equal(points.length, province.polygon.length);
        assert.ok(points.every(pair => /^\d+(\.\d+)?,\d+(\.\d+)?$/.test(pair)));
    }

    assert.equal(env.doc.getElementById('g7LabelLayer').children.length, 47);
    assert.equal(env.doc.getElementById('g7CapitalLayer').children.length, 12);

    const hatches = env.doc.getElementById('g7NeutralHatchLayer').children;
    assert.equal(hatches.length, 47);
    assert.equal(hatches.filter(h => h.getAttribute('display') === 'inline').length, 7);

    assert.equal(env.svg.getAttribute('viewBox'), '0 0 1400 1400');
    assert.ok(env.svg.classList.contains('g7-map-theme-vector'));
    assert.equal(env.doc.getElementById('g7MapImage').getAttribute('href'), '/img/games/iberiaMap.svg');
    assert.equal(env.doc.getElementById('g7MapOverlay').getAttribute('href'), '/img/games/iberiaMap-overlay.svg');
    assert.equal(env.doc.getElementById('g7MapOverlay').getAttribute('display'), 'inline');
    assert.equal(env.doc.getElementById('g7MapViewport').style.aspectRatio, '1400 / 1400');
    assert.match(env.doc.getElementById('g7MapRibbon').textContent, /ESPAÑA PENINSULAR/);
});

test('cliente: un clic selecciona la provincia de España y muestra su ficha', async () => {
    const env = createEnvironment();
    await env.api.activateMap('iberia');

    const target = iberia.provinces.find(p => p.capital && !p.neutral);
    const polygons = env.doc.getElementById('g7ProvinceLayer').children;
    const node = polygons.find(p => p.dataset.provinceId === target.id);

    node.dispatch('click');

    assert.ok(node.classList.contains('g7-selected'));
    assert.equal(node.getAttribute('aria-pressed'), 'true');
    assert.equal(polygons.filter(p => p.classList.contains('g7-selected')).length, 1);

    const sameCountry = polygons.filter(p => p.classList.contains('g7-country-highlight'));
    assert.equal(sameCountry.length, 3, 'resalta las otras tres provincias de su país');
    assert.ok(sameCountry.every(p => p.dataset.zoneId === target.zoneId));

    const info = env.doc.getElementById('g7ProvinceInfo').innerHTML;
    const country = iberiaWorld.countries.find(c => c.id === target.zoneId);
    assert.match(info, new RegExp(target.name));
    assert.match(info, /Capital del país/);
    assert.match(info, new RegExp(country.displayName));
    assert.match(info, new RegExp(`PROVINCIAS CONECTADAS \\(${target.neighbors.length}\\)`));
    for (const id of target.neighbors) {
        assert.match(info, new RegExp(`data-g7-neighbor="${id}"`));
    }

    // Con el teclado también se selecciona.
    const neutral = iberia.provinces.find(p => p.neutral);
    const neutralNode = polygons.find(p => p.dataset.provinceId === neutral.id);
    neutralNode.dispatch('keydown', { key: 'Enter' });
    assert.ok(neutralNode.classList.contains('g7-selected'));
    assert.ok(!node.classList.contains('g7-selected'));
    assert.match(env.doc.getElementById('g7ProvinceInfo').innerHTML, /País neutral/);
});

test('cliente: la sala cambia el mapa y la campaña colorea por propietario', async () => {
    const env = createEnvironment();
    await env.api.init();
    assert.equal(env.api.getActiveMapId(), 'volcanic');

    const scenario = readJson('data/guerra7/iberia/scenario.json');
    const conquered = iberia.provinces.find(p => p.neutral);
    const conqueror = iberiaWorld.countries.find(c => c.type === 'player');
    const state = {
        roomId: 'G7-TEST-0001',
        mapId: 'iberia',
        phase: 'ACTIVE',
        viewerId: 'p1',
        players: [{ id: 'p1', name: 'alicia', isMe: true }],
        teams: iberiaWorld.countries.map(c => ({
            zoneId: c.id,
            nationId: c.formalName.toLowerCase(),
            playerId: c.id === conqueror.id ? 'p1' : null,
            isNeutral: c.type === 'neutral',
            isBot: c.id !== conqueror.id
        })),
        provinces: scenario.provinceStates.map(p => ({
            id: p.provinceId,
            ownerCountryId: p.provinceId === conquered.id ? conqueror.id : p.homeCountryId,
            capital: p.capital
        }))
    };

    env.api.setCampaignState(state, [], null);
    for (let i = 0; i < 20 && env.api.getActiveMapId() !== 'iberia'; i++) {
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    await new Promise(resolve => setTimeout(resolve, 5));

    assert.equal(env.api.getActiveMapId(), 'iberia');
    const polygons = env.doc.getElementById('g7ProvinceLayer').children;
    assert.equal(polygons.length, 47);
    const node = polygons.find(p => p.dataset.provinceId === conquered.id);
    assert.equal(node.getAttribute('fill'), conqueror.color);
    assert.equal(node.dataset.ownerZoneId, conqueror.id);

    // La provincia conquistada deja de mostrarse rayada como neutral.
    const hatch = env.doc.getElementById('g7NeutralHatchLayer').children.find(h => h.dataset.provinceId === conquered.id);
    assert.equal(hatch.getAttribute('display'), 'none');

    // Volver a una sala volcánica restaura las 16 provincias.
    env.api.setCampaignState({ ...state, mapId: 'volcanic', roomId: 'G7-TEST-0002', provinces: [], teams: [] }, [], null);
    for (let i = 0; i < 20 && env.api.getActiveMapId() !== 'volcanic'; i++) {
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.equal(env.doc.getElementById('g7ProvinceLayer').children.length, 16);
    assert.ok(!env.svg.classList.contains('g7-map-theme-vector'));
});

test('cliente: espadas solo al seleccionar, estandartes con el nombre y guerras con flechas y barra', async () => {
    const env = createEnvironment();
    await env.api.init();

    const scenario = readJson('data/guerra7/iberia/scenario.json');
    const mine = iberiaWorld.countries.find(c => c.type === 'player');
    const rival = iberiaWorld.countries.find(c => c.type === 'player' && c.id !== mine.id);
    const capitalOf = id => scenario.provinceStates.find(p => p.homeCountryId === id && p.capital).provinceId;
    const owner = new Map(scenario.provinceStates.map(p => [p.provinceId, p.homeCountryId]));

    const frontier = iberia.provinces.find(p =>
        owner.get(p.id) !== mine.id && !p.capital &&
        p.neighbors.some(id => owner.get(id) === mine.id));
    assert.ok(frontier);

    const state = {
        roomId: 'G7-TEST-0003',
        mapId: 'iberia',
        phase: 'ACTIVE',
        viewerId: 'p1',
        campaignStartedAt: Date.now() - 600000,
        players: [{ id: 'p1', name: 'alicia', isMe: true }, { id: 'p2', name: 'bruno' }],
        teams: iberiaWorld.countries.map(c => ({
            zoneId: c.id,
            nationId: c.id,
            playerId: c.id === mine.id ? 'p1' : c.id === rival.id ? 'p2' : null,
            playerName: c.id === mine.id ? 'alicia' : c.id === rival.id ? 'bruno' : `IA · ${c.id}`,
            bannerProvinceId: capitalOf(c.id),
            isNeutral: c.type === 'neutral',
            isBot: c.id !== mine.id && c.id !== rival.id
        })),
        provinces: scenario.provinceStates.map(p => ({
            id: p.provinceId,
            ownerCountryId: p.homeCountryId,
            initialControllerCountryId: p.homeCountryId,
            capital: p.capital
        }))
    };

    const wait = () => new Promise(resolve => setTimeout(resolve, 5));
    env.api.setCampaignState(state, [], null);
    for (let i = 0; i < 20 && env.api.getActiveMapId() !== 'iberia'; i++) await wait();
    await wait();

    const layer = id => env.doc.getElementById(id);
    const attackMarkers = () => layer('g7CampaignActionLayer').children
        .filter(node => String(node.getAttribute('class')).includes('g7-campaign-action-marker-attack'));

    // Sin selección no hay espadas.
    assert.equal(attackMarkers().length, 0);

    // Estandartes de los jugadores humanos, el propio resaltado.
    const banners = layer('g7CampaignBannerLayer').children;
    assert.equal(banners.length, 2);
    const own = banners.find(node => String(node.getAttribute('class')).includes('is-own'));
    assert.ok(own, 'el estandarte propio se resalta');
    assert.ok(JSON.stringify(own, (key, value) => key === 'ownerDocument' || key === 'parentNode' ? undefined : value).includes('alicia'));

    // Al seleccionar una provincia fronteriza aparecen sus espadas, y solo las suyas.
    const polygon = layer('g7ProvinceLayer').children.find(p => p.dataset.provinceId === frontier.id);
    polygon.dispatch('click');
    assert.equal(attackMarkers().length, 1);
    assert.match(String(attackMarkers()[0].getAttribute('aria-label')), new RegExp(frontier.name));

    // Con un ataque del propio país en curso: flechas, barra y sin espadas.
    const source = frontier.neighbors.find(id => owner.get(id) === mine.id);
    const battles = [{
        battleId: 'b1',
        status: 'ACTIVE',
        provinceId: frontier.id,
        sourceProvinceId: source,
        attackerNationId: mine.id,
        attackerZoneId: mine.id,
        defenderZoneId: owner.get(frontier.id),
        attackerAutomatic: true,
        viewerSide: null,
        mapProgress: 62
    }];
    env.api.setCampaignState(state, battles, null);
    await wait();

    assert.equal(layer('g7CampaignWarLayer').children.length, 1, 'un grupo de flechas');
    assert.equal(layer('g7CampaignWarBarLayer').children.length, 1, 'una barra de progreso');
    const barText = JSON.stringify(layer('g7CampaignWarBarLayer').children[0], (key, value) =>
        key === 'ownerDocument' || key === 'parentNode' ? undefined : value);
    assert.match(barText, /62 %/);
    assert.equal(attackMarkers().length, 0, 'el país ya tiene un ataque en curso');
});
