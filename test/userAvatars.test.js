'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Database = require('better-sqlite3');
const { AVATAR_OPTIONS, AVATAR_ITEM_PRICES, AVATAR_ITEM_LABELS, DEFAULT_AVATAR_CONFIG, sanitizeAvatarConfig, getAllUserAvatars, getAvatarItemCost } = require('../lib/userAvatars');

test('el modelo canónico conserva opciones antiguas y valida las nuevas dimensiones', () => {
    const db = new Database(':memory:');
    db.exec('CREATE TABLE user_avatars (username TEXT PRIMARY KEY, config TEXT, updatedAt TEXT)');
    const cfg = sanitizeAvatarConfig({ hairLength:'muy_largo',hairTexture:'rastas',hairColor:'plateado',beard:'frondosa',glasses:true,faceShape:'cuadrado',eyeSize:'grande',hairStyle:'librito',expression:'morritos',glassesStyle:'redondas',piercing:'septum',tattoo:'corazon',tattooPosition:'frente',makeup:'colorete',headwear:'casco_moto',backgroundColor:'#123abc',backgroundPattern:'puntos' });
    for (const k of Object.keys(AVATAR_OPTIONS)) assert.ok(AVATAR_OPTIONS[k].includes(cfg[k]), `opción válida ${k}`);
    assert.equal(cfg.glasses, true); assert.equal(cfg.backgroundColor, '#123abc');
    db.prepare('INSERT INTO user_avatars VALUES (?, ?, ?)').run('carlos', JSON.stringify(cfg), new Date().toISOString());
    assert.equal(getAllUserAvatars(db).carlos.expression, 'morritos');
    db.close();
});

test('la sanitización rechaza enums, colores y textos no permitidos y admite configuraciones antiguas', () => {
    const old = sanitizeAvatarConfig({ hairLength:'largo', glasses:true });
    assert.equal(old.hairLength, 'largo'); assert.equal(old.glasses, true); assert.equal(old.expression, DEFAULT_AVATAR_CONFIG.expression);
    const bad = sanitizeAvatarConfig({ expression:'alien', glassesStyle:'x', glassesColor:'red', backgroundColor:'url(javascript:1)', backgroundText:'<script>' });
    assert.equal(bad.expression, 'sonriente'); assert.equal(bad.glassesStyle, 'clasicas');
    assert.equal(bad.glassesColor, DEFAULT_AVATAR_CONFIG.glassesColor); assert.equal(bad.backgroundColor, 'transparent');
    assert.equal(bad.backgroundText, 'MUS');
});

test('el renderizador global genera un monigote SVG caricaturesco con capas nuevas', () => {
    const context = { window:{}, document:{readyState:'complete',addEventListener(){},getElementById(){return null;},createElement(){return {style:{},classList:{add(){},remove(){}}};},body:{appendChild(){}}}, console, setTimeout, Boolean, String, Object, Array };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','public','js','avatar.js'),'utf8'), context);
    const avatar = context.window.UserAvatar; assert.ok(avatar);
    assert.deepEqual(Array.from(avatar.options.hairLength), ['muy_corto','corto','medio','largo','muy_largo']);
    assert.deepEqual(Array.from(avatar.options.expression), ['sonriente','seria','morritos','guino','sorprendida','gamberra','enfadada','estrellas']);
    const svg = avatar.render('Carlos', 100, {glasses:true,glassesStyle:'redondas',piercing:'septum',tattoo:'corazon',makeup:'colorete',headwear:'gorra',expression:'morritos',backgroundColor:'#123456'});
    assert.match(svg, /<svg/); assert.match(svg, /#123456/); assert.match(svg, /<ellipse/); assert.match(svg, /#8e44ad/);
    assert.match(avatar.render('Carlos', 40, {expression:'seria'}), /M42 70H58/);
});


test('el catálogo de efectos contiene 150 artículos únicos, etiquetados y comprables', () => {
    const effects = AVATAR_OPTIONS.profileEffect.filter(value => value !== 'ninguno');
    assert.equal(effects.length, 150);
    assert.equal(new Set(effects).size, 150);

    for (const value of effects) {
        assert.ok(getAvatarItemCost('profileEffect', value) > 0, 'precio válido para ' + value);
        assert.ok(AVATAR_ITEM_LABELS['profileEffect:' + value], 'etiqueta para ' + value);
        assert.ok(Object.hasOwn(AVATAR_ITEM_PRICES.profileEffect, value));
    }

    assert.equal(sanitizeAvatarConfig({ profileEffect: effects[0] }).profileEffect, effects[0]);
    assert.equal(sanitizeAvatarConfig({ profileEffect: 'efecto_inventado' }).profileEffect, 'ninguno');
});
