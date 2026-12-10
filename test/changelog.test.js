'use strict';

// Novedades del hub: datos ordenados, una entrada por versión publicada y
// una pantalla que no inyecta HTML.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Changelog = require('../public/js/changelog.js');
const root = path.join(__dirname, '..');

test('las versiones van de la más reciente a la más antigua y sin repetir', () => {
    const versions = Changelog.CHANGELOG.map(entry => entry.version);
    assert.equal(new Set(versions).size, versions.length);
    for (let i = 1; i < versions.length; i += 1) {
        assert.equal(Changelog.compareVersions(versions[i - 1], versions[i]), 1, `${versions[i - 1]} > ${versions[i]}`);
    }
});

test('cada entrada tiene fecha y novedades breves', () => {
    for (const entry of Changelog.CHANGELOG) {
        assert.ok(Changelog.parseVersion(entry.version), entry.version);
        assert.match(entry.date, /^\d{1,2} de [a-z]+ de \d{4}$/);
        assert.ok(entry.items.length >= 1 && entry.items.length <= 8, entry.version);
        for (const item of entry.items) {
            assert.ok(item.length > 10 && item.length <= 200, item);
            assert.doesNotMatch(item, /socket|\bAPI\b|commit|refactor|\.js\b|servidor|endpoint/i, item);
        }
    }
});

test('la versión publicada tiene su entrada y es la primera que se ve', () => {
    const current = require('../package.json').version;
    const shown = Changelog.entriesFor(current);
    assert.equal(shown[0].version, current);
    assert.ok(shown.every(entry => Changelog.compareVersions(entry.version, current) <= 0));
    assert.equal(Changelog.entriesFor('1.0.0.5')[0].version, '1.0.0.5');
    assert.equal(Changelog.entriesFor('v1.1.0.1').length, Changelog.CHANGELOG.length - Changelog.CHANGELOG.findIndex(entry => entry.version === '1.1.0.1'));
    assert.equal(Changelog.entriesFor('').length, Changelog.CHANGELOG.length);
});

test('compareVersions compara por números, no por texto', () => {
    assert.equal(Changelog.compareVersions('1.2.10.0', '1.2.9.0'), 1);
    assert.equal(Changelog.compareVersions('v1.2.3.2', '1.2.3.2'), 0);
    assert.equal(Changelog.compareVersions('1.0.0.0', '1.0.1.0'), -1);
});

test('la versión del hub abre las novedades y la pantalla no usa innerHTML', () => {
    const hub = fs.readFileSync(path.join(root, 'views', 'partials', 'hub.ejs'), 'utf8');
    const badge = hub.slice(hub.indexOf('id="hubAppVersion"') - 8, hub.indexOf('</button>', hub.indexOf('id="hubAppVersion"')));
    assert.match(badge, /^<button /);
    assert.match(badge, /data-version="<%= typeof appVersion/);
    assert.match(badge, /ArcadeChangelog\.open\(\)/);
    const scripts = fs.readFileSync(path.join(root, 'views', 'partials', 'scripts.ejs'), 'utf8');
    assert.match(scripts, /\/js\/changelog\.js\?v=/);
    const head = fs.readFileSync(path.join(root, 'views', 'partials', 'head.ejs'), 'utf8');
    assert.match(head, /\/css\/changelog\.css\?v=/);
    const source = fs.readFileSync(path.join(root, 'public', 'js', 'changelog.js'), 'utf8');
    assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|eval\(|new Function/);
});
