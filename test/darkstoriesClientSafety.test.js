'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const escapeHtml = require('../public/js/htmlSafety');

test('Dark Stories escapes catalog text and identifiers in generated HTML', () => {
    const nodes = new Map();
    const getNode = (id) => {
        if (!nodes.has(id)) nodes.set(id, { innerHTML: '', innerText: '', style: {}, classList: { add() {}, remove() {} } });
        return nodes.get(id);
    };
    const app = { showScreen() {} };
    const context = {
        app, window: { app, escapeHtml }, socket: { on() {}, emit() {} },
        document: { getElementById: getNode }, localStorage: { getItem() {}, setItem() {} },
        alert() {}, confirm() { return false; }, Math
    };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'darkstories.js'), 'utf8'), context);
    const story = {
        id_unitario: `id'\"><img src=x onerror=alert(1)>`, dificultad: 'EASY',
        categoria: `<img src=x onerror=alert(1)>`, nombre: `<svg onload=alert(1)>`,
        enunciado: `<script>alert(1)</script>`, texto: `<img src=x onerror=alert(1)>`
    };
    app.darkstories.fullCatalog = [story];
    app.darkstories.progress = { acertadas: [story.id_unitario], aburridas: [] };
    app.darkstories.setDifficulty('ALL');
    assert.equal(getNode('dsCategoryGrid').innerHTML.includes(story.categoria), false);
    assert.match(getNode('dsCategoryGrid').innerHTML, /data-ds-category="&lt;img/);

    app.darkstories.currentCard = story;
    app.darkstories.isFlipped = true;
    app.darkstories.renderCard();
    assert.equal(getNode('dsCardContent').innerHTML.includes(story.enunciado), false);
    assert.equal(getNode('dsCardContent').innerHTML.includes(story.texto), false);

    app.darkstories.renderCompletedList();
    assert.equal(getNode('dsCompletedList').innerHTML.includes(story.nombre), false);
    assert.match(getNode('dsCompletedList').innerHTML, /data-story-id="id&#39;&quot;&gt;&lt;img/);
});
