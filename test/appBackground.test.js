'use strict';

// Fondo de pantalla general (lib/appBackground.js): solo admins lo cambian,
// se guarda en un JSON temporal (nunca el de producción) y se difunde.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createAppBackground, BACKGROUND_EVENT, DEFAULT_BACKGROUND } = require('../lib/appBackground');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

class FakeSocket {
    constructor(admin) { this.admin = admin; this.data = { authenticatedUsername: admin ? 'xarlie' : 'ana' }; this.handlers = new Map(); this.sent = []; }
    on(event, handler) { this.handlers.set(event, handler); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    call(event, ...args) { return new Promise(resolve => this.handlers.get(event)(...args, resolve)); }
}

function setup() {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'appbg-')), 'app_background.json');
    const io = { events: [], emit(event, payload) { this.events.push({ event, payload }); } };
    const bg = createAppBackground({ file, io, isAdmin: s => s.admin === true });
    return { file, io, bg };
}

test('por defecto, fondo clásico; se envía al conectar', () => {
    const { bg } = setup();
    const socket = new FakeSocket(false);
    bg.attachSocket(socket);
    assert.deepEqual(socket.sent[0], { event: BACKGROUND_EVENT, payload: { ...DEFAULT_BACKGROUND } });
});

test('solo un admin lo cambia; se guarda, se difunde y sobrevive a reiniciar', async () => {
    const { file, io, bg } = setup();
    const user = new FakeSocket(false);
    const admin = new FakeSocket(true);
    bg.attachSocket(user);
    bg.attachSocket(admin);

    assert.equal((await user.call('admin:setBackground', { preset: 'bosque' })).success, false);
    assert.equal(io.events.length, 0);

    const reply = await admin.call('admin:setBackground', { preset: 'bosque' });
    assert.equal(reply.success, true);
    assert.equal(reply.preset, 'bosque');
    assert.deepEqual(io.events.at(-1), { event: BACKGROUND_EVENT, payload: { preset: 'bosque', color: DEFAULT_BACKGROUND.color } });
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).updatedBy, 'xarlie');

    const again = createAppBackground({ file });
    assert.equal(again.payload().preset, 'bosque');
});

test('rechaza fondos y colores no válidos', async () => {
    const { bg } = setup();
    const admin = new FakeSocket(true);
    bg.attachSocket(admin);
    assert.equal((await admin.call('admin:setBackground', { preset: 'url(javascript:x)' })).success, false);
    assert.equal((await admin.call('admin:setBackground', { preset: 'color', color: 'red;}' })).success, false);
    const ok = await admin.call('admin:setBackground', { preset: 'color', color: '#FF8800' });
    assert.equal(ok.color, '#ff8800');
});

test('servidor, panel y estilos están enlazados', () => {
    assert.match(read('server.js'), /appBackground\.attachSocket\(socket\)/);
    assert.match(read('views/partials/admin.ejs'), /data-admin-go="fondo"[\s\S]*data-admin-tab="fondo"|data-admin-tab="fondo"/);
    assert.match(read('public/js/adminPanel.js'), /socket\.on\('app:background'/);
    for (const preset of ['aurora', 'atardecer', 'bosque', 'oceano', 'noche', 'liso', 'color']) {
        assert.match(read('public/css/style.css'), new RegExp(`html\\[data-app-bg="${preset}"\\]`));
    }
    assert.match(read('.gitignore'), /^app_background\.json$/m);
});
