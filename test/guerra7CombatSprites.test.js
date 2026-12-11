'use strict';

// Fase 5 — guerra7-combat-sprites.js reproduce exactamente el dibujo que
// hacía guerra7-combat.js antes de dividirse.
//
// test/fixtures/guerra7-sprites-golden.json contiene huellas SHA-256 de la
// salida de las funciones originales (commit 1394c4c) para todas las
// unidades, cuatro identificadores de equipo y tres posturas de ataque.
// Si un cambio de dibujo es intencionado, regenera la referencia.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const Sprites = require('../public/js/guerra7-combat-sprites');
const { UNITS } = require('../lib/guerra7/combatConfig');
const golden = require('./fixtures/guerra7-sprites-golden.json');

const sha = value => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 16);

const MOTIONS = [
    { lunge: 0, swing: 0 },
    { lunge: 7.5, swing: 12 },
    { lunge: -3, swing: -20 }
];

test('las figuras del campo de batalla no cambian', () => {
    for (const definition of Object.values(UNITS)) {
        for (const teamId of ['attacker', 'defender', 'player', 'cpu']) {
            MOTIONS.forEach((attackMotion, index) => {
                const unit = {
                    id: 'u',
                    unitTypeId: definition.id,
                    teamId,
                    currentHealth: definition.health / 2,
                    maxHealth: definition.health,
                    status: 'alive',
                    laneIndex: 2,
                    x: 5
                };

                const key = `sprite:${definition.id}:${teamId}:${index}`;
                assert.equal(
                    sha(Sprites.renderUnitSprite(unit, 120, 80, { type: definition, attackMotion })),
                    golden[key],
                    key
                );
            });
        }
    }
});

test('los retratos y nombres cortos no cambian', () => {
    for (const definition of Object.values(UNITS)) {
        assert.equal(sha(Sprites.renderUnitPortrait(definition)), golden[`portrait:${definition.id}`], definition.id);
        assert.equal(Sprites.getUnitShortName(definition), golden[`short:${definition.id}`], definition.id);
    }
});

test('el marcado escapa el texto del catálogo', () => {
    const hostile = { ...UNITS.warrior, name: '<img src=x onerror=alert(1)>' };
    const svg = Sprites.renderUnitSprite(
        { id: 'u', unitTypeId: 'warrior', teamId: 'attacker', currentHealth: 1, maxHealth: 1 },
        0,
        0,
        { type: hostile, attackMotion: MOTIONS[0] }
    );

    assert.equal(svg.includes('<img'), false);
});

test('el cliente de combate delega el dibujo y carga el módulo antes', () => {
    const fs = require('node:fs');
    const combat = fs.readFileSync('public/js/guerra7-combat.js', 'utf8');
    const scripts = fs.readFileSync('views/partials/scripts.ejs', 'utf8');

    assert.ok(combat.includes('const Sprites = window.guerra7CombatSprites;'));
    assert.ok(!combat.includes('G7_UNIT_SHORT_NAMES'), 'sin copia duplicada de los nombres cortos');
    assert.ok(scripts.indexOf('guerra7-combat-sprites.js') >= 0);
    assert.ok(scripts.indexOf('guerra7-combat-sprites.js') < scripts.indexOf('guerra7-combat.js?'));
});

test('las tropas no muestran la vida en el campo y tienen cuerpo animable', () => {
    for (const definition of Object.values(UNITS)) {
        const markup = Sprites.renderUnitSprite(
            { id: 'u', unitTypeId: definition.id, teamId: 'attacker', currentHealth: 1, maxHealth: definition.health, laneIndex: 0, x: 1 },
            50, 50, { type: definition, attackMotion: { lunge: 0, swing: 0 } }
        );
        assert.equal(/<rect/.test(markup), false, `${definition.id}: barra de vida`);
        assert.equal(/PV/.test(markup), false, `${definition.id}: vida en el título`);
        assert.match(markup, /class="g7-unit-body"/);
        assert.match(markup, /class="g7-unit-shadow"/);
    }
});

test('cada arma cuerpo a cuerpo tiene su propio golpe (dic 2026)', () => {
    assert.equal(Sprites.getMeleeStyle('warrior'), 'sword');
    assert.equal(Sprites.getMeleeStyle('mace_warrior'), 'mace');
    assert.equal(Sprites.getMeleeStyle('swordsman'), 'longsword');
    assert.equal(Sprites.getMeleeStyle('horse_warrior'), 'saber');
    assert.equal(Sprites.getMeleeStyle('archer'), null);

    const angle = (style, p) => Number(/rotate\((-?[\d.]+)/.exec(Sprites.meleeWeaponTransform(style, p, 0, 0))[1]);
    for (const style of ['sword', 'mace', 'longsword', 'saber']) {
        assert.equal(angle(style, 0), 0, `${style}: reposo`);
        assert.ok(angle(style, 0.25) < 0, `${style}: se echa atrás`);
        assert.ok(angle(style, 0.6) > 0, `${style}: golpea hacia delante`);
        assert.equal(angle(style, 1), 0, `${style}: vuelve`);
    }
    assert.ok(Sprites.meleeImpactOpacity('mace', 0.6) > 0, 'polvo al caer la maza');
    assert.equal(Sprites.meleeImpactOpacity('sword', 0.6), 0);

    for (const id of ['warrior', 'mace_warrior', 'swordsman', 'horse_warrior']) {
        const markup = Sprites.renderUnitSprite(
            { id: 'u', unitTypeId: id, teamId: 'attacker' }, 0, 0,
            { type: UNITS[id], attackMotion: { strike: 0.5 } }
        );
        assert.match(markup, /class="g7-weapon"/, id);
    }
});

test('los arqueros tensan el arco con la flecha montada (dic 2026)', () => {
    const relaxed = Sprites.bowGeometry(14, -16, 17, 10, 0);
    const drawn = Sprites.bowGeometry(14, -16, 17, 10, 1);
    assert.equal(relaxed.arrowOpacity, '0');
    assert.equal(drawn.arrowOpacity, '1');
    assert.match(relaxed.stringD, /L 14\.0 0\.5/);
    assert.match(drawn.stringD, /L 4\.0 0\.5/);

    for (const id of ['archer', 'shield_archer', 'horse_archer']) {
        const markup = Sprites.renderUnitSprite(
            { id: 'u', unitTypeId: id, teamId: 'attacker' }, 0, 0,
            { type: UNITS[id], attackMotion: { draw: 0.5 } }
        );
        assert.match(markup, /class="g7-bow-string"/, id);
        assert.match(markup, /class="g7-bow-arrow"[^>]*opacity="1"/, id);
    }
});
