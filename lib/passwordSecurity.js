'use strict';

const argon2 = require('argon2');

const ARGON2_OPTIONS = Object.freeze({
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
    hashLength: 32
});

function isValidPasswordInput(password) {
    return typeof password === 'string' &&
        password.length >= 1 &&
        password.length <= 256;
}

function isArgon2Hash(value) {
    return typeof value === 'string' && value.startsWith('$argon2');
}

function isArgon2idHash(value) {
    return typeof value === 'string' &&
        value.startsWith('$argon2id$');
}

async function hashPassword(password) {
    if (!isValidPasswordInput(password)) {
        throw new TypeError('Contraseña no válida.');
    }

    return argon2.hash(password, ARGON2_OPTIONS);
}

async function verifyPassword(candidate, stored) {
    if (!isValidPasswordInput(candidate) ||
        !isArgon2idHash(stored)) {
        return false;
    }

    try {
        return await argon2.verify(stored, candidate);
    } catch {
        return false;
    }
}

function needsRehash(stored) {
    if (!isArgon2idHash(stored)) return true;

    try {
        return argon2.needsRehash(stored, ARGON2_OPTIONS);
    } catch {
        return true;
    }
}

module.exports = {
    ARGON2_OPTIONS,
    isValidPasswordInput,
    isArgon2Hash,
    isArgon2idHash,
    hashPassword,
    verifyPassword,
    needsRehash
};
