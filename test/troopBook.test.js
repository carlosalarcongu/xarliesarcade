'use strict';

// Libro de tropas de Guerra 7 (pantalla previa a la sala).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const Book = require('../public/js/troopBook.js');
const { UNITS, CLANS } = require('../lib/guerra7/combatConfig');

const active = Object.values(UNITS).filter(unit => !unit.retired);

test('cada tropa en juego tiene su definición y ninguna retirada aparece', () => {
    for (const unit of active) assert.ok(Book.DEFINITIONS[unit.id], unit.id);
    for (const id of Object.keys(Book.DEFINITIONS)) assert.equal(UNITS[id].retired, false, id);
});

test('las páginas salen del catálogo: nombre, grupo y cifras', () => {
    const units = active.map(unit => ({ ...unit, capitalReward: unit.capabilities?.capitalReward === true }));
    const pages = Book.buildPages({ units, clans: Object.values(CLANS) });

    assert.equal(pages.length, active.length);
    assert.equal(pages[0].id, 'warrior');
    const trapper = pages.find(page => page.id === 'trapper');
    assert.equal(trapper.group, CLANS.cazador.name);
    assert.deepEqual(trapper.stats.find(([label]) => label === 'Vida'), ['Vida', String(UNITS.trapper.health)]);
    assert.equal(pages.find(page => page.id === 'battering_ram').group, 'Recompensa de capital');
    assert.equal(pages.find(page => page.id === 'squire').stats.find(([label]) => label === 'Ataque')[1], 'No ataca');
    assert.equal(Book.speedLabel(0), 'Inmóvil');
    assert.equal(Book.speedLabel(3), 'Muy rápida');
});

test('el libro se abre desde la pantalla previa a la sala, solo en Guerra 7', () => {
    const login = fs.readFileSync('views/partials/login.ejs', 'utf8');
    const main = fs.readFileSync('public/js/main.js', 'utf8');
    const scripts = fs.readFileSync('views/partials/scripts.ejs', 'utf8');
    const source = fs.readFileSync('public/js/troopBook.js', 'utf8');

    assert.match(login, /id="loginTroopBook"[^>]*class="[^"]*hidden[^"]*"[\s\S]*?ArcadeTroopBook\.open\(\)/);
    assert.match(main, /getElementById\('loginTroopBook'\)\?\.classList\.toggle\('hidden', room !== 'guerra7'\)/);
    assert.match(scripts, /\/js\/troopBook\.js\?v=/);
    // Estilo propio de libro (troopBook.css) y sin innerHTML.
    assert.match(source, /'tb-overlay hidden'/);
    assert.match(fs.readFileSync('views/partials/head.ejs', 'utf8'), /\/css\/troopBook\.css\?v=/);
    assert.doesNotMatch(source, /innerHTML/);
});

test('cada clan tiene su página: emblema, ventajas, desventajas y cómo jugarlo', () => {
    assert.deepEqual([...Book.CLAN_ORDER].sort(), Object.keys(CLANS).sort());

    for (const id of Book.CLAN_ORDER) {
        const guide = Book.CLAN_GUIDES[id];
        assert.ok(guide.emblem, id);
        assert.ok(guide.pros.length >= 2 && guide.cons.length >= 2, id);
        assert.ok(guide.howTo.length > 40, id);
    }

    const pages = Book.buildClanPages({ units: active, clans: Object.values(CLANS) });
    assert.equal(pages.length, Object.keys(CLANS).length);

    const montana = pages.find(page => page.id === 'montana');
    assert.equal(montana.doctrine.name, CLANS.montana.doctrine.name);
    assert.deepEqual(montana.troops.map(unit => unit.id), CLANS.montana.exclusiveUnitIds);

    // Clanes sin tropas propias: se dice con qué tropas juegan.
    const rayo = pages.find(page => page.id === 'rayo');
    assert.equal(rayo.troops.length, 0);
    assert.deepEqual(rayo.commonTroops, ['warrior', 'archer', 'squire'].map(unitId => UNITS[unitId].name));
});

test('las guías nombran las tropas como el juego', () => {
    const text = JSON.stringify(Book.CLAN_GUIDES);
    for (const wrong of ['Portaestandarte', 'Gólem', 'a caballo']) {
        assert.ok(!text.includes(wrong), wrong);
    }
});
