'use strict';

// Guerra 7 · dic 2026: botón «Retomar batalla». Las batallas se difunden
// cada 100 ms; el panel debe actualizar sus botones en su sitio (un toque
// no puede caer en un botón recién sustituido), no ofrecer la batalla que
// ya está abierta y, al retomar el mando, bloquearse mientras responde el
// servidor y recuperarse si lo rechaza. Se ejecuta el código real del
// cliente con un DOM mínimo.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'public', 'js', 'guerra7-campaign.js'), 'utf8');

function fakeElement(tag) {
    const node = {
        tagName: tag.toUpperCase(),
        children: [],
        parent: null,
        dataset: {},
        attributes: {},
        listeners: {},
        hidden: false,
        disabled: false,
        id: '',
        type: '',
        _text: '',
        className: '',
        classList: {
            set: new Set(),
            toggle(name, force) {
                const on = force === undefined ? !this.set.has(name) : Boolean(force);
                if (on) this.set.add(name); else this.set.delete(name);
                return on;
            },
            add(...names) { for (const name of names) this.set.add(name); },
            contains(name) { return this.set.has(name); }
        },
        get textContent() {
            return this.children.length ? this.children.map(child => child.textContent).join('') : this._text;
        },
        set textContent(value) { this.children = []; this._text = String(value); },
        append(...nodes) { for (const child of nodes) this.insertBefore(child, null); },
        prepend(child) { this.insertBefore(child, this.children[0] || null); },
        insertBefore(child, before) {
            if (child.parent) child.remove();
            const index = before ? this.children.indexOf(before) : -1;
            if (index < 0) this.children.push(child); else this.children.splice(index, 0, child);
            child.parent = this;
            node.mutations += 1;
            return child;
        },
        remove() {
            if (!this.parent) return;
            this.parent.children.splice(this.parent.children.indexOf(this), 1);
            this.parent.mutations += 1;
            this.parent = null;
        },
        setAttribute(name, value) { this.attributes[name] = String(value); },
        getAttribute(name) { return this.attributes[name] ?? null; },
        addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); },
        closest(selector) {
            let current = this;
            while (current) {
                if (selector === 'button[data-battle-id]' && current.tagName === 'BUTTON' && current.dataset.battleId) return current;
                current = current.parent;
            }
            return null;
        },
        mutations: 0
    };
    return node;
}

function loadPanel() {
    const start = source.indexOf('    const RESUME_PENDING_MS');
    const end = source.indexOf('    // Compara con lo último observado');
    assert.ok(start > 0 && end > start, 'bloque del panel de batallas');

    const ctx = {
        state: { teams: [{ playerId: 'me', nationId: 'redoria' }] },
        battles: [],
        currentOpenCampaignBattleId: null,
        sent: [],
        opened: [],
        feedbacks: [],
        host: fakeElement('div')
    };

    const factory = new Function('ctx', `
        const get = id => id === 'g7CampaignMapSlot' ? ctx.host : (id === 'g7CampaignBattleAccess' ? ctx.host.children.find(c => c.id === id) || null : null);
        const element = (tag, className, text) => { const node = ctx.makeElement(tag); node.className = className; for (const c of String(className).split(' ').filter(Boolean)) node.classList.toggle(c, true); node.textContent = text || ''; return node; };
        const myPlayer = () => ({ id: 'me' });
        const formatTime = ms => { const s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
        const send = action => ctx.sent.push(action);
        const feedback = (text, error) => ctx.feedbacks.push({ text, error });
        const openCampaignBattleFromMap = battle => { ctx.opened.push(battle.battleId); };
        let state, battles, currentOpenCampaignBattleId;
        const sync = () => { state = ctx.state; battles = ctx.battles; currentOpenCampaignBattleId = ctx.currentOpenCampaignBattleId; };
        ${source.slice(start, end)}
        return {
            render() { sync(); renderCampaignBattleAccess(); },
            panel() { return get('g7CampaignBattleAccess'); },
            click(button) { sync(); for (const handler of this.panel().listeners.click) handler({ target: button }); }
        };
    `);

    ctx.makeElement = fakeElement;
    return { ctx, ui: factory(ctx) };
}

const battle = (id, extra = {}) => ({
    battleId: id,
    status: 'ACTIVE',
    provinceName: `Provincia ${id}`,
    attackerNationId: 'redoria',
    mapProgress: 50,
    ...extra
});

test('retomar: los botones se actualizan en su sitio, sin rehacerse cada 100 ms', () => {
    const { ctx, ui } = loadPanel();
    ctx.battles = [battle('A', { viewerSide: 'attacker', snapshot: { progressByTeam: { attacker: 55 }, elapsedMs: 60000, maxDurationMs: 180000 } })];
    ui.render();

    const panel = ui.panel();
    assert.equal(panel.hidden, false);
    assert.equal(panel.children.length, 1);
    const button = panel.children[0];
    assert.match(button.textContent, /RETOMAR ATAQUE/);
    assert.match(button.textContent, /Provincia A55 %2:00/, 'provincia, avance y tiempo (los «·» los pone el CSS)');

    const mutations = panel.mutations;
    for (let i = 0; i < 10; i++) {
        ctx.battles = [battle('A', { viewerSide: 'attacker', snapshot: { progressByTeam: { attacker: 56 + i }, elapsedMs: 61000 + i * 100, maxDurationMs: 180000 } })];
        ui.render();
    }

    assert.equal(panel.children[0], button, 'el mismo botón');
    assert.equal(panel.mutations, mutations, 'sin quitar ni volver a poner nodos');
    assert.match(button.textContent, /65 %/);
});

test('retomar: no se ofrece la batalla abierta; defensa y peligro se distinguen', () => {
    const { ctx, ui } = loadPanel();
    ctx.battles = [
        battle('A', { viewerSide: 'attacker' }),
        battle('B', { viewerSide: 'defender', attackerNationId: 'verdalia', mapProgress: 70 })
    ];
    ctx.currentOpenCampaignBattleId = 'A';
    ui.render();

    const panel = ui.panel();
    assert.equal(panel.children.length, 1);
    const defense = panel.children[0];
    assert.match(defense.textContent, /RETOMAR DEFENSA/);
    assert.match(defense.textContent, /30 %/, 'avance desde el punto de vista del defensor');
    assert.ok(defense.classList.contains('is-danger'));
    assert.match(defense.getAttribute('aria-label'), /Retomar defensa: Provincia B, 30 % de avance/);

    ui.click(defense);
    assert.deepEqual(ctx.opened, ['B']);

    // Al acabar las batallas, el panel se vacía y se oculta.
    ctx.battles = [];
    ui.render();
    assert.equal(panel.children.length, 0);
    assert.equal(panel.hidden, true);
});

test('retomar mando: se bloquea al pulsar y se recupera si el servidor no responde', () => {
    const { ctx, ui } = loadPanel();
    ctx.battles = [battle('C', { attackerAutomatic: true, mapProgress: 62 })];
    ui.render();

    const button = ui.panel().children[0];
    assert.ok(button.classList.contains('is-automatic'));
    assert.match(button.textContent, /RETOMAR MANDO/);

    ui.click(button);
    assert.deepEqual(ctx.sent, [{ type: 'resumeAttack', battleId: 'C' }]);
    assert.equal(button.disabled, true);

    // Doble toque: no se envía dos veces.
    ui.click(button);
    assert.equal(ctx.sent.length, 1);

    // Las difusiones siguientes no lo desbloquean antes de tiempo...
    ui.render();
    assert.equal(button.disabled, true);

    // ...pero si el servidor lo rechaza, vuelve a estar disponible.
    button.dataset.pendingUntil = String(Date.now() - 1);
    ui.render();
    assert.equal(button.disabled, false);
});

test('tomar defensas: a la derecha de los ataques, con texto completo y resumido', () => {
    const { ctx, ui } = loadPanel();
    ctx.battles = [
        battle('E', { attackerNationId: 'verdalia', defenderNationId: 'redoria', provinceId: 'p-e', mapProgress: 45 }),
        battle('F', { attackerAutomatic: true }),
        battle('G', { attackerNationId: 'verdalia', defenderNationId: 'redoria', defenderPlayerId: 'otro' })
    ];
    ui.render();

    const panel = ui.panel();
    assert.equal(panel.children.length, 2, 'la defensa que ya dirige otro no se ofrece');
    const [attack, defense] = panel.children;
    assert.equal(attack.dataset.kind, 'auto');
    assert.ok(attack.classList.contains('is-attack'));
    assert.equal(defense.dataset.kind, 'defend');
    assert.ok(defense.classList.contains('is-defense'));
    assert.match(defense.textContent, /TOMAR MANDO DE LA DEFENSA/);
    assert.match(defense.textContent, /DEFENSA/);
    assert.match(defense.textContent, /55 %/, 'avance desde el punto de vista del defensor');

    ui.click(defense);
    assert.deepEqual(ctx.sent, [{ type: 'defendProvince', provinceId: 'p-e' }]);
    assert.equal(defense.disabled, true);
});

test('retomar: una batalla que acaba de terminar no se abre', () => {
    const { ctx, ui } = loadPanel();
    ctx.battles = [battle('D', { viewerSide: 'attacker' })];
    ui.render();
    const button = ui.panel().children[0];

    ctx.battles = [battle('D', { viewerSide: 'attacker', status: 'FINISHED' })];
    ui.click(button);

    assert.deepEqual(ctx.opened, []);
    assert.match(ctx.feedbacks[0].text, /terminado/);
    assert.equal(ui.panel().children.length, 0);
});

test('retomar: legible en modo claro y oscuro (gana a las reglas de botones del modo claro)', () => {
    const css = fs.readFileSync(path.join(root, 'public', 'css', 'guerra7.css'), 'utf8');
    const rule = css.match(/html body #guerra7Screen #g7CampaignEntry #g7CampaignBattleAccess \.g7-campaign-battle-resume \{[^}]*\}/);
    assert.ok(rule, 'regla con el id de la sala y el del panel');
    assert.match(rule[0], /color: #ffe9c4 !important/);
    assert.match(rule[0], /background: linear-gradient\(135deg, #3a2619, #1d1713\) !important/);
    assert.match(rule[0], /touch-action: manipulation/);
});
