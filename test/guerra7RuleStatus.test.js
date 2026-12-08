'use strict';

// Fase 5 — Toda regla de RULES tiene consumidores o figura en RULE_STATUS
// (documental o no implementada). Así una regla nueva sin uso no pasa
// desapercibida y una no implementada no se confunde con una activa.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { RULES, RULE_STATUS } = require('../lib/guerra7/combatConfig');

const root = path.join(__dirname, '..');

function leaves(object, prefix = '') {
    return Object.entries(object).flatMap(([key, value]) => {
        const name = prefix ? `${prefix}.${key}` : key;
        return value && typeof value === 'object' && !Array.isArray(value)
            ? leaves(value, name)
            : [name];
    });
}

function sources() {
    const files = [path.join(root, 'server.js')];

    for (const dir of ['lib', 'games', path.join('public', 'js')]) {
        const walk = folder => {
            for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
                const full = path.join(folder, entry.name);
                if (entry.isDirectory()) walk(full);
                else if (entry.name.endsWith('.js') && entry.name !== 'combatConfig.js') files.push(full);
            }
        };
        walk(path.join(root, dir));
    }

    return files.map(file => fs.readFileSync(file, 'utf8')).join('\n');
}

test('toda regla sin consumidores está registrada en RULE_STATUS', () => {
    const code = sources();
    const registered = new Set([...RULE_STATUS.documented, ...RULE_STATUS.notImplemented]);

    const unregistered = leaves(RULES).filter(rule => {
        const key = rule.split('.').pop();
        const used = new RegExp(`\\b${key}\\b`).test(code);
        return !used && !registered.has(rule);
    });

    assert.deepEqual(unregistered, []);
});

test('RULE_STATUS solo nombra reglas que existen, sin repetir', () => {
    const all = new Set(leaves(RULES));
    const listed = [...RULE_STATUS.documented, ...RULE_STATUS.notImplemented];

    assert.deepEqual(listed.filter(rule => !all.has(rule)), []);
    assert.equal(new Set(listed).size, listed.length);
});

test('la protección inicial de capitales llega al cliente desde las reglas', () => {
    const map = fs.readFileSync(path.join(root, 'public', 'js', 'guerra7.js'), 'utf8');
    const game = fs.readFileSync(path.join(root, 'games', 'guerra7.js'), 'utf8');

    assert.match(game, /initialCapitalProtectionMs: RULES\.territory\.initialCapitalProtectionMs/);
    assert.match(map, /campaignState\.initialCapitalProtectionMs/);
});
