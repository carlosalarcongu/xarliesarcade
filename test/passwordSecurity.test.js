'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    hashPassword,
    verifyPassword,
    isArgon2idHash,
    needsRehash
} = require('../lib/passwordSecurity');

test('genera hashes Argon2id con la configuración esperada', async () => {
    const hash = await hashPassword('Clave-de-prueba-2026');

    assert.equal(isArgon2idHash(hash), true);
    assert.match(hash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    assert.equal(needsRehash(hash), false);
});

test('dos hashes de la misma contraseña son diferentes', async () => {
    const a = await hashPassword('Clave-de-prueba-2026');
    const b = await hashPassword('Clave-de-prueba-2026');

    assert.notEqual(a, b);
});

test('verifica correctamente contraseñas Argon2id', async () => {
    const hash = await hashPassword('Clave-de-prueba-2026');

    assert.equal(await verifyPassword('Clave-de-prueba-2026', hash), true);
    assert.equal(await verifyPassword('Otra-clave', hash), false);
});

test('rechaza siempre contraseñas en texto plano', async () => {
    assert.equal(
        await verifyPassword('clave-antigua', 'clave-antigua'),
        false
    );

    // Una opción antigua tampoco debe reactivar la autenticación en texto plano.
    assert.equal(
        await verifyPassword('clave-antigua', 'clave-antigua', {
            allowLegacyPlaintext: true
        }),
        false
    );
});

test('rechaza hashes malformados y algoritmos distintos de Argon2id', async () => {
    assert.equal(await verifyPassword('clave', '$argon2id$invalido'), false);
    assert.equal(await verifyPassword('clave', '$argon2d$invalido'), false);
    assert.equal(await verifyPassword('clave', '$2b$hash'), false);
});

test('rechaza contraseñas vacías o demasiado largas', async () => {
    await assert.rejects(() => hashPassword(''), TypeError);
    await assert.rejects(() => hashPassword('a'.repeat(257)), TypeError);

    assert.equal(await verifyPassword('', '$argon2id$invalido'), false);
    assert.equal(
        await verifyPassword('a'.repeat(257), 'clave', {
            allowLegacyPlaintext: true
        }),
        false
    );
});
