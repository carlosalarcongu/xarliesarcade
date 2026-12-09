'use strict';

// Ajustes del perfil (public/js/settings.js): tema que manda sobre el del
// dispositivo, sonido, vibración y velocidad de las notificaciones.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SOURCE = fs.readFileSync(path.join(__dirname, '../public/js/settings.js'), 'utf8');

function mediaRule(text, inner = []) {
    return { media: { mediaText: text }, cssRules: inner };
}

function load(stored = null) {
    const storage = new Map(stored ? [['arcade_settings_v1', JSON.stringify(stored)]] : []);
    const vibrations = [];
    const played = [];
    const darkRule = mediaRule('(prefers-color-scheme: dark)');
    const lightRule = mediaRule('screen and (prefers-color-scheme: light)');
    const plainRule = mediaRule('(max-width: 600px)');
    const html = { dataset: {}, style: {}, classList: { toggle(name, on) { html.classes[name] = on; } }, classes: {} };
    class Media { play() { played.push(this); return Promise.resolve('played'); } pause() {} }
    const window = {
        localStorage: {
            getItem: k => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, v)
        },
        document: {
            readyState: 'complete',
            documentElement: html,
            styleSheets: [{ cssRules: [darkRule, lightRule, plainRule] }],
            querySelectorAll: () => ({ forEach() {} })
        },
        navigator: { vibrate: p => { vibrations.push(p); return true; } },
        matchMedia: q => ({ media: q, matches: /min-width: 0px/.test(q) }),
        HTMLMediaElement: Media,
        addEventListener() {}
    };
    vm.runInNewContext(SOURCE, { window, globalThis: window, Promise, JSON, Object, Array, Set, WeakMap, setTimeout });
    return { window, storage, vibrations, played, darkRule, lightRule, plainRule, html, Media };
}

test('por defecto sigue al sistema y no toca las reglas', () => {
    const { window, darkRule, html } = load();
    assert.deepEqual({ ...window.ArcadeSettings.get() }, {
        sound: true, vibration: true, notifySpeed: 'normal', theme: 'system', reduceMotion: false
    });
    assert.equal(darkRule.media.mediaText, '(prefers-color-scheme: dark)');
    assert.equal(html.dataset.arcadeTheme, 'system');
});

test('el tema elegido manda sobre el del dispositivo y se puede volver a «según sistema»', () => {
    const { window, darkRule, lightRule, plainRule, html, storage } = load();
    window.ArcadeSettings.set({ theme: 'light' });
    assert.equal(darkRule.media.mediaText, '(max-width: -1px)');
    assert.equal(lightRule.media.mediaText, 'screen and (min-width: 0px)');
    assert.equal(plainRule.media.mediaText, '(max-width: 600px)');
    assert.equal(html.style.colorScheme, 'light');
    assert.equal(window.matchMedia('(prefers-color-scheme: dark)').matches, false);
    assert.equal(window.matchMedia('(prefers-color-scheme: light)').matches, true);

    window.ArcadeSettings.set({ theme: 'dark' });
    assert.equal(darkRule.media.mediaText, '(min-width: 0px)');
    assert.equal(window.matchMedia('(prefers-color-scheme: dark)').matches, true);

    window.ArcadeSettings.set({ theme: 'system' });
    assert.equal(darkRule.media.mediaText, '(prefers-color-scheme: dark)');
    assert.equal(lightRule.media.mediaText, 'screen and (prefers-color-scheme: light)');
    assert.equal(JSON.parse(storage.get('arcade_settings_v1')).theme, 'system');
});

test('el tema guardado se aplica al cargar', () => {
    const { darkRule } = load({ theme: 'dark' });
    assert.equal(darkRule.media.mediaText, '(min-width: 0px)');
});

test('sin sonido no se reproduce nada y sin vibración no vibra', async () => {
    const { window, vibrations, played, Media } = load();
    const media = new Media();
    await window.HTMLMediaElement.prototype.play.call(media);
    window.navigator.vibrate(50);
    assert.equal(played.length, 1);
    assert.equal(vibrations.length, 1);

    window.ArcadeSettings.set({ sound: false, vibration: false });
    await window.HTMLMediaElement.prototype.play.call(media);
    assert.equal(window.navigator.vibrate(50), false);
    assert.equal(played.length, 1);
    assert.equal(vibrations.length, 1);
});

test('velocidad de notificaciones y valores no válidos', () => {
    const { window, html } = load({ notifySpeed: 'rapidísima', theme: 'azul', reduceMotion: true });
    assert.equal(window.ArcadeSettings.get().notifySpeed, 'normal');
    assert.equal(window.ArcadeSettings.get().theme, 'system');
    assert.equal(html.classes['arcade-reduce-motion'], true);
    assert.equal(window.ArcadeSettings.notifyTiming().ms, 5000);
    window.ArcadeSettings.set({ notifySpeed: 'slow' });
    assert.equal(window.ArcadeSettings.notifyTiming().ms, 8000);
    window.ArcadeSettings.set({ notifySpeed: 'fast' });
    assert.equal(window.ArcadeSettings.notifyTiming().ms, 3000);
});

test('la cola de avisos usa la duración elegida', () => {
    const Core = require('../public/js/arcadeNotifyCore.js');
    let ms = 8000;
    const timers = [];
    const queue = Core.createNotifyQueue({
        compactMs: () => ms,
        setTimeout: (fn, delay) => { timers.push(delay); return timers.length; },
        clearTimeout() {}
    });
    queue.push({ id: 'a', scope: 'current', type: 'info', summary: 'Hola' });
    ms = 3000;
    queue.push({ id: 'b', scope: 'current', type: 'info', summary: 'Adiós' });
    queue.dismiss('a');
    assert.deepEqual(timers, [8000, 3000]);
});

test('la página carga los ajustes antes que el resto y el perfil tiene el botón', () => {
    const head = fs.readFileSync(path.join(__dirname, '../views/partials/head.ejs'), 'utf8');
    const scripts = fs.readFileSync(path.join(__dirname, '../views/partials/scripts.ejs'), 'utf8');
    const main = fs.readFileSync(path.join(__dirname, '../public/js/main.js'), 'utf8');
    assert.match(head, /<script src="\/js\/settings\.js\?v=[^"]+"><\/script>/);
    assert.ok(head.indexOf('settings.js') > head.lastIndexOf('rel="stylesheet"'), 'tras las hojas de estilo');
    assert.match(scripts, /settingsPanel\.js\?v=/);
    assert.match(scripts, /a11y\.js\?v=/);
    assert.match(main, /ArcadeSettingsPanel\.open\(\)/);
});
