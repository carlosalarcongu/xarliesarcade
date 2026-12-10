'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

function loadFinale() {
    const elements = new Map();
    const body = { children: [], appendChild(el) { this.children.push(el); elements.set(el.id, el); } };
    const document = {
        body,
        createElement: () => ({ id: '', className: '', dataset: {}, innerHTML: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {}, querySelector() { return null; } }),
        getElementById: id => elements.get(id) || null,
        addEventListener() {}
    };
    const window = {};
    vm.runInNewContext(read('public/js/roomFinale.js'), { window, document, setTimeout: () => 0 });
    return { RoomFinale: window.RoomFinale, el: () => elements.get('roomFinale') };
}

test('La pantalla final escapa nombres y textos, y separa anfitrión de invitados', () => {
    const { RoomFinale, el } = loadFinale();
    RoomFinale.show({
        game: 'tabu', title: '<img src=x onerror=alert(1)>', winners: ['<script>x</script>'],
        rows: [{ name: '"><b>', detail: '<i>', score: 3, highlight: true }],
        isHost: false, lobby: { label: 'Lobby', onClick() {} }
    });
    const html = el().innerHTML;
    assert.doesNotMatch(html, /<script>|<img src=x|"><b>|<i>/);
    assert.match(html, /&lt;script&gt;/);
    assert.match(html, /Esperando a que el anfitrión/);
    assert.doesNotMatch(html, /data-rf-action="lobby"/, 'el invitado no ve los botones del anfitrión');

    RoomFinale.show({ game: 'tabu', title: 'Fin', isHost: true, lobby: { label: 'Lobby', onClick() {} } });
    assert.match(el().innerHTML, /data-rf-action="lobby"/);
    assert.equal(el().dataset.game, 'tabu');

    RoomFinale.hideFor('lobo');
    assert.equal(RoomFinale.isOpen(), true, 'solo cierra el aviso de su juego');
    RoomFinale.hideFor('tabu');
    assert.equal(RoomFinale.isOpen(), false);
});

test('Las salas usan la pantalla final común y se carga en la app', () => {
    assert.match(read('views/partials/scripts.ejs'), /\/js\/roomFinale\.js\?v=/);
    for (const game of ['lobo', 'tabu', 'trivial', 'cifrasyletras', 'orden', 'torres', 'pinturilloImp']) {
        const client = read(`public/js/${game}.js`);
        assert.match(client, /window\.RoomFinale\.show\(\{\s*game: '/, game);
        assert.match(client, /RoomFinale\.hideFor\('/, `${game} cierra el aviso al volver al lobby`);
    }
    // Trivial: si el anfitrión acaba antes, gana quien más quesitos tenga.
    assert.match(read('games/trivial.js'), /room\.result = \{ winnerTeamId: leaders\.length === 1 && best > 0/);
    // Nombres escapados en los podios que antes se pintaban en crudo.
    assert.match(read('public/js/cifrasyletras.js'), /<span class="p-name">\$\{window\.escapeHtml\(p\.name\)\}<\/span>/);
    assert.match(read('public/js/orden.js'), /\$\{window\.escapeHtml\(item\.val\)\}/);
});
