'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Database = require('better-sqlite3');
const { AVATAR_OPTIONS, sanitizeAvatarConfig, getAllUserAvatars } = require('../lib/userAvatars');
const escapeHtml = require('../public/js/htmlSafety');

test('UserAvatar library validates all customization dimensions and persists in SQLite', () => {
    const db = new Database(':memory:');
    db.exec('CREATE TABLE user_avatars (username TEXT PRIMARY KEY, config TEXT, updatedAt TEXT)');

    for (const hairLength of AVATAR_OPTIONS.hairLength) {
        for (const hairTexture of AVATAR_OPTIONS.hairTexture) {
            const cfg = sanitizeAvatarConfig({
                hairLength,
                hairTexture,
                hairColor: 'plateado',
                beard: 'frondosa',
                glasses: true,
                faceShape: 'en_v',
                eyeSize: 'grande',
                hairStyle: 'librito'
            });
            assert.equal(cfg.hairLength, hairLength);
            assert.equal(cfg.hairTexture, hairTexture);
            assert.equal(cfg.hairColor, 'plateado');
            assert.equal(cfg.beard, 'frondosa');
            assert.equal(cfg.glasses, true);
            assert.equal(cfg.faceShape, 'en_v');
            assert.equal(cfg.eyeSize, 'grande');
            assert.equal(cfg.hairStyle, 'librito');
        }
    }

    const sanitizedInvalid = sanitizeAvatarConfig({
        hairLength: 'invalid',
        hairTexture: 'invalid',
        hairColor: 'neon_pink',
        beard: 'wizard',
        glasses: 'yes',
        faceShape: 'triangle',
        eyeSize: 'huge',
        hairStyle: 'mohawk'
    });
    assert.equal(sanitizedInvalid.hairLength, 'corto');
    assert.equal(sanitizedInvalid.hairTexture, 'liso');
    assert.equal(sanitizedInvalid.hairColor, 'castano_oscuro');
    assert.equal(sanitizedInvalid.beard, 'sin_barba');
    assert.equal(sanitizedInvalid.glasses, true);
    assert.equal(sanitizedInvalid.faceShape, 'ovalado');
    assert.equal(sanitizedInvalid.eyeSize, 'mediano');
    assert.equal(sanitizedInvalid.hairStyle, 'normal');

    db.prepare('INSERT INTO user_avatars (username, config, updatedAt) VALUES (?, ?, ?)')
      .run('carlos', JSON.stringify(sanitizedInvalid), new Date().toISOString());
    const map = getAllUserAvatars(db);
    assert.ok(map.carlos);
    assert.equal(map.carlos.glasses, true);
    db.close();
});

test('Global UserAvatar SVG renderer draws solid dot eyes without iris/pupils and exposes all options', () => {
    const context = {
        window: { escapeHtml },
        escapeHtml,
        document: {
            addEventListener() {},
            getElementById() { return null; },
            createElement() { return { style: {}, classList: { add() {}, remove() {} } }; },
            body: { appendChild() {} }
        },
        setTimeout,
        console,
        Boolean, String, Object, Array
    };
    context.window.socket = { on() {}, emit() {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'avatar.js'), 'utf8'), context);

    const UserAvatar = context.window.UserAvatar;
    assert.ok(UserAvatar);
    assert.deepEqual(UserAvatar.options.hairLength.map(x => x.value), ['muy_corto', 'corto', 'medio', 'largo', 'muy_largo']);
    assert.deepEqual(UserAvatar.options.hairTexture.map(x => x.value), ['liso', 'ondulado', 'rizado', 'rastas']);
    assert.deepEqual(UserAvatar.options.hairColor.map(x => x.value), ['moreno', 'castano_oscuro', 'castano_claro', 'rubio_oscuro', 'rubio_claro', 'plateado']);
    assert.deepEqual(UserAvatar.options.beard.map(x => x.value), ['sin_barba', 'tres_dias', 'barba', 'frondosa']);
    assert.deepEqual(UserAvatar.options.glasses.map(x => x.value), [false, true]);
    assert.deepEqual(UserAvatar.options.faceShape.map(x => x.value), ['ovalado', 'alargado', 'cuadrado', 'en_v', 'redondo']);
    assert.deepEqual(UserAvatar.options.eyeSize.map(x => x.value), ['pequeno', 'mediano', 'grande']);
    assert.deepEqual(UserAvatar.options.hairStyle.map(x => x.value), ['normal', 'alante', 'atras', 'izquierda', 'derecha', 'librito']);

    for (const eyeSize of ['pequeno', 'mediano', 'grande']) {
        const html = UserAvatar.render('Carlos', 19, {
            hairLength: 'largo',
            hairTexture: 'rastas',
            hairColor: 'rubio_claro',
            beard: 'barba',
            glasses: true,
            faceShape: 'cuadrado',
            eyeSize,
            hairStyle: 'librito'
        });
        assert.match(html, /<svg /);
        const eyeCircles = html.match(/<circle cx="(26|38)" cy="31\.5" r="[0-9.]+" fill="#111827" \/>/g) || [];
        assert.equal(eyeCircles.length, 2);
        assert.equal(html.includes('fill="#ffffff"'), false);
    }
});
