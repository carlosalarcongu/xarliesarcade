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
    // Estilo general del Arcade (el de Novedades) y sin innerHTML.
    assert.match(source, /'cl-overlay tb-overlay hidden'/);
    assert.doesNotMatch(source, /innerHTML/);
});
