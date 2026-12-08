'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const escapeHtml = require('../public/js/htmlSafety');

test('escapes all HTML-sensitive characters and handles missing values', () => {
    assert.equal(escapeHtml(`<script title="x">x & 'y'</script>`), '&lt;script title=&quot;x&quot;&gt;x &amp; &#39;y&#39;&lt;/script&gt;');
    assert.equal(escapeHtml(null), '');
});

test('shared HTML escaper loads before the game clients that use it', () => {
    const scripts = fs.readFileSync(path.join(__dirname, '..', 'views', 'partials', 'scripts.ejs'), 'utf8');
    assert.ok(scripts.indexOf('/js/htmlSafety.js') < scripts.indexOf('/js/impostor.js'));
    assert.ok(scripts.indexOf('/js/htmlSafety.js') < scripts.indexOf('/js/contexto.js'));
});

test('name and chat templates escape untrusted text in games using HTML templates', () => {
    for (const [file, marker] of [
        ['elmas.js', 'window.escapeHtml(p.name)'],
        ['anecdotas.js', 'window.escapeHtml(p.name)'],
        ['impostor.js', 'window.escapeHtml(msg.text)'],
        ['pinturilloImp.js', 'window.escapeHtml(p.name)'],
        ['contexto.js', 'word.textContent = String(g.word'],
        ['lobo.js', 'window.escapeHtml(p.name)'],
        ['tabu.js', 'window.escapeHtml(p.name)'],
        ['torneos.js', 'window.escapeHtml(t.name)'],
        ['orden.js', 'window.escapeHtml(p.name)'],
        ['torres.js', 'window.escapeHtml(msg.text)'],
        ['trivial.js', 'window.escapeHtml(m.name)']
    ]) {
        const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', file), 'utf8');
        assert.ok(source.includes(marker), `${file} should escape dynamic text`);
    }
});

test('Trivial escapes team and game-log values before building HTML', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'trivial.js'), 'utf8');
    assert.ok(source.includes('window.escapeHtml(t.name)'));
    assert.ok(source.includes("window.escapeHtml(l.text)"));
    assert.ok(source.includes("window.escapeHtml(t.id)"));
});
