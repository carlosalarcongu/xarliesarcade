'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const { hashPassword, isArgon2idHash, verifyPassword } =
    require('../lib/passwordSecurity');

const {
    verifyUserPassword,
    applyPasswordRequest,
    validStoredHash
} = require('../lib/passwordAccounts');

function createDatabase() {
    const db = new Database(':memory:');

    db.exec(`
        CREATE TABLE users (
            username TEXT PRIMARY KEY,
            password TEXT,
            email TEXT,
            account_id TEXT
        );

        CREATE TABLE sessions (
            token TEXT PRIMARY KEY,
            username TEXT,
            is_authenticated INTEGER,
            last_seen DATETIME
        );
    `);

    return db;
}

test('login rechaza contraseñas antiguas sin modificar el registro', async () => {
    const db = createDatabase();
    try {
        db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run(
            'usuario', 'clave-antigua', 'usuario@test.invalid', 'account-1'
        );

        assert.equal(
            await verifyUserPassword(db, 'usuario', 'clave-antigua'),
            false
        );

        const user = db.prepare(
            'SELECT * FROM users WHERE username = ?'
        ).get('usuario');

        assert.equal(user.password, 'clave-antigua');
        assert.equal(user.email, 'usuario@test.invalid');
        assert.equal(user.account_id, 'account-1');
    } finally {
        db.close();
    }
});

test('una contraseña incorrecta no modifica el registro', async () => {
    const db = createDatabase();
    try {
        const hash = await hashPassword('clave-correcta');

        db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run(
            'usuario', hash, 'mail@test.invalid', 'account-2'
        );

        assert.equal(
            await verifyUserPassword(db, 'usuario', 'incorrecta'),
            false
        );

        assert.equal(
            db.prepare('SELECT password FROM users WHERE username = ?')
                .get('usuario').password,
            hash
        );
    } finally {
        db.close();
    }
});

test('login verifica hashes Argon2id sin reemplazarlos', async () => {
    const db = createDatabase();
    try {
        const hash = await hashPassword('clave-segura');

        db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run(
            'usuario', hash, 'mail@test.invalid', 'account-3'
        );

        assert.equal(
            await verifyUserPassword(db, 'usuario', 'clave-segura'),
            true
        );

        assert.equal(
            db.prepare('SELECT password FROM users WHERE username = ?')
                .get('usuario').password,
            hash
        );
    } finally {
        db.close();
    }
});

test('registro aprobado crea una cuenta nueva con Argon2id', async () => {
    const db = createDatabase();
    try {
        const hash = await hashPassword('clave-nueva');

        const result = await applyPasswordRequest(db, {
            type: 'register',
            username: 'nuevo',
            password: hash,
            email: 'nuevo@test.invalid'
        });

        assert.equal(result.success, true);

        const user = db.prepare(
            'SELECT * FROM users WHERE username = ?'
        ).get('nuevo');

        assert.equal(isArgon2idHash(user.password), true);
        assert.equal(user.email, 'nuevo@test.invalid');
        assert.ok(user.account_id);
    } finally {
        db.close();
    }
});

test('registro no sobrescribe una cuenta existente', async () => {
    const db = createDatabase();
    try {
        db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run(
            'usuario', 'hash-original', 'original@test.invalid', 'account-original'
        );

        const hash = await hashPassword('otra-clave');

        const result = await applyPasswordRequest(db, {
            type: 'register',
            username: 'usuario',
            password: hash,
            email: 'nuevo@test.invalid'
        });

        assert.equal(result.success, false);
        assert.equal(result.error, 'account_exists');

        const user = db.prepare(
            'SELECT * FROM users WHERE username = ?'
        ).get('usuario');

        assert.equal(user.password, 'hash-original');
        assert.equal(user.email, 'original@test.invalid');
        assert.equal(user.account_id, 'account-original');
    } finally {
        db.close();
    }
});

test('recuperación actualiza password, conserva cuenta y revoca todas sus sesiones', async () => {
    const db = createDatabase();
    try {
        db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run(
            'usuario', 'hash-antiguo', 'correo-original@test.invalid', 'account-original'
        );

        const insertSession = db.prepare(
            'INSERT INTO sessions VALUES (?, ?, ?, CURRENT_TIMESTAMP)'
        );

        insertSession.run('token-original', 'usuario', 1);
        insertSession.run('token-secundario', 'usuario', 1);
        insertSession.run('token-otro-usuario', 'otro-usuario', 1);

        const newHash = await hashPassword('nueva-clave');

        const result = await applyPasswordRequest(db, {
            type: 'forgot',
            username: 'usuario',
            password: newHash,
            email: ''
        });

        assert.equal(result.success, true);
        assert.equal(result.operation, 'password_updated');
        assert.equal(result.revokedSessions, 2);

        const user = db.prepare(
            'SELECT * FROM users WHERE username = ?'
        ).get('usuario');

        assert.equal(user.password, newHash);
        assert.equal(user.email, 'correo-original@test.invalid');
        assert.equal(user.account_id, 'account-original');

        assert.equal(
            db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE username = ?')
                .get('usuario').n,
            0
        );

        assert.equal(
            db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE username = ?')
                .get('otro-usuario').n,
            1
        );
    } finally {
        db.close();
    }
});

test('recuperación no crea usuarios inexistentes', async () => {
    const db = createDatabase();
    try {
        const hash = await hashPassword('nueva-clave');

        const result = await applyPasswordRequest(db, {
            type: 'forgot',
            username: 'inexistente',
            password: hash
        });

        assert.equal(result.success, false);
        assert.equal(result.error, 'account_not_found');

        assert.equal(
            db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
            0
        );
    } finally {
        db.close();
    }
});

test('aprobación rechaza contraseñas en texto plano y hashes inválidos', async () => {
    const db = createDatabase();
    try {
        const plain = await applyPasswordRequest(db, {
            type: 'register',
            username: 'usuario',
            password: 'clave-en-texto-plano'
        });

        const malformed = await applyPasswordRequest(db, {
            type: 'register',
            username: 'usuario',
            password: '$argon2id$invalido'
        });

        assert.equal(plain.success, false);
        assert.equal(malformed.success, false);
        assert.equal(
            db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
            0
        );
    } finally {
        db.close();
    }
});

test('solo acepta hashes Argon2id con los parámetros configurados', async () => {
    const hash = await hashPassword('clave-de-prueba');

    assert.equal(validStoredHash(hash), true);
    assert.equal(validStoredHash(hash.replace('m=19456', 'm=19457')), false);
    assert.equal(validStoredHash(hash.replace('t=2', 't=3')), false);
    assert.equal(validStoredHash(hash.replace('p=1', 'p=2')), false);
    assert.equal(validStoredHash('clave-en-texto-plano'), false);
});
