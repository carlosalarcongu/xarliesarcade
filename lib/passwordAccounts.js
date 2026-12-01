'use strict';

const crypto = require('node:crypto');

const {
    verifyPassword,
    isArgon2idHash
} = require('./passwordSecurity');

function validUsername(username) {
    return typeof username === 'string' &&
        /^[a-z0-9 ]{1,32}$/i.test(username);
}

function validStoredHash(value) {
    return typeof value === 'string' &&
        value.length <= 512 &&
        /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/.test(value);
}

async function verifyUserPassword(db, username, candidate) {
    if (!validUsername(username) ||
        typeof candidate !== 'string' ||
        candidate.length < 1 ||
        candidate.length > 256) {
        return false;
    }

    const user = db.prepare(
        'SELECT password FROM users WHERE username = ?'
    ).get(username);

    if (!user || !isArgon2idHash(user.password)) {
        return false;
    }

    return verifyPassword(candidate, user.password);
}

async function applyPasswordRequest(db, request) {
    if (!request || typeof request !== 'object' ||
        !['register', 'forgot'].includes(request.type)) {
        return { success: false, error: 'invalid_request' };
    }

    const username = typeof request.username === 'string'
        ? request.username.trim().toLowerCase()
        : '';

    if (!validUsername(username) ||
        typeof request.password !== 'string' ||
        !validStoredHash(request.password)) {
        return { success: false, error: 'invalid_credential' };
    }

    if (request.type === 'register') {
        const result = db.prepare(`
            INSERT INTO users (username, password, email, account_id)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(username) DO NOTHING
        `).run(
            username,
            request.password,
            typeof request.email === 'string' ? request.email : '',
            crypto.randomUUID()
        );

        if (result.changes !== 1) {
            return { success: false, error: 'account_exists' };
        }

        return { success: true, operation: 'registered' };
    }

    const updateAndRevokeSessions = db.transaction(() => {
        const result = db.prepare(
            'UPDATE users SET password = ? WHERE username = ?'
        ).run(request.password, username);

        if (result.changes !== 1) {
            return { success: false, error: 'account_not_found' };
        }

        const revoked = db.prepare(
            'DELETE FROM sessions WHERE username = ?'
        ).run(username);

        return {
            success: true,
            operation: 'password_updated',
            revokedSessions: revoked.changes
        };
    });

    return updateAndRevokeSessions();
}

module.exports = {
    verifyUserPassword,
    applyPasswordRequest,
    validStoredHash
};
