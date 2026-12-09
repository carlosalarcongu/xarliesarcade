'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');

const {
    AVATAR_OPTIONS,
    AVATAR_ITEM_PRICES,
    getAvatarItemCost,
    ensureUserAvatarUnlocksTable,
    getUserAvatarUnlocks,
    unlockUserAvatarItem
} = require('../lib/userAvatars');

const {
    ensurePlayerPointsTable,
    awardPlayerPoints
} = require('../lib/playerPoints');

function fixture() {
    const db = new Database(':memory:');

    db.exec(`
        CREATE TABLE users (
            username TEXT PRIMARY KEY,
            account_id TEXT UNIQUE
        );

        INSERT INTO users VALUES ('carlos', 'account-carlos');

        CREATE TABLE user_avatars (
            username TEXT PRIMARY KEY,
            config TEXT,
            updatedAt TEXT
        );
    `);

    ensurePlayerPointsTable(db);
    ensureUserAvatarUnlocksTable(db);

    return db;
}

function paidItem() {
    for (const [field, values] of Object.entries(AVATAR_ITEM_PRICES)) {
        for (const value of Object.keys(values)) {
            if (
                getAvatarItemCost(field, value) > 0 &&
                AVATAR_OPTIONS[field]?.includes(value)
            ) {
                return { field, value, cost: getAvatarItemCost(field, value) };
            }
        }
    }
    throw new Error('No se encontró un artículo de pago para la prueba.');
}

test('la compra se descuenta del saldo de la cuenta', () => {
    const db = fixture();

    try {
        const item = paidItem();

        awardPlayerPoints(db, {
            player: 'carlos',
            accountId: 'account-carlos',
            points: 1000,
            source: 'manual'
        });

        const result = unlockUserAvatarItem(
            db, 'carlos', item.field, item.value, 'account-carlos'
        );

        assert.equal(result.alreadyUnlocked, false);
        assert.equal(result.cost, item.cost);
        assert.equal(result.totalPoints, 1000 - item.cost);

        const movement = db.prepare(`
            SELECT player, points, account_id
            FROM player_points
            WHERE reason LIKE 'Desbloqueo monigote:%'
        `).get();

        assert.equal(movement.account_id, 'account-carlos');
        assert.equal(movement.points, -item.cost);

        const unlock = db.prepare(`
            SELECT account_id, item_key
            FROM user_avatar_unlocks
        `).get();

        assert.equal(unlock.account_id, 'account-carlos');
        assert.equal(
            getUserAvatarUnlocks(db, 'carlos', 'account-carlos').includes(unlock.item_key),
            true
        );
    } finally {
        db.close();
    }
});

test('la cuenta conserva el desbloqueo después de cambiar de nombre', () => {
    const db = fixture();

    try {
        const item = paidItem();

        awardPlayerPoints(db, {
            player: 'carlos',
            accountId: 'account-carlos',
            points: 1000
        });

        unlockUserAvatarItem(
            db, 'carlos', item.field, item.value, 'account-carlos'
        );

        db.prepare(`
            UPDATE users SET username='nuevo_nombre'
            WHERE account_id='account-carlos'
        `).run();

        const unlocked = getUserAvatarUnlocks(
            db, 'nuevo_nombre', 'account-carlos'
        );

        assert.ok(unlocked.includes(`${item.field}:${item.value}`));
    } finally {
        db.close();
    }
});

test('los puntos independientes no permiten comprar artículos de una cuenta', () => {
    const db = fixture();

    try {
        const item = paidItem();

        awardPlayerPoints(db, {
            player: 'carlos',
            points: 1000,
            source: 'juego'
        });

        assert.throws(() => {
            unlockUserAvatarItem(
                db, 'carlos', item.field, item.value, 'account-carlos'
            );
        }, /Xarcoins insuficientes/);

        assert.equal(
            db.prepare(`
                SELECT COUNT(*) AS n FROM user_avatar_unlocks
            `).get().n,
            0
        );

        assert.equal(
            db.prepare(`
                SELECT SUM(points) AS total
                FROM player_points WHERE account_id IS NULL
            `).get().total,
            1000
        );
    } finally {
        db.close();
    }
});

test('los desbloqueos antiguos se asocian a una cuenta inequívoca', () => {
    const db = fixture();

    try {
        db.exec(`
            ALTER TABLE user_avatar_unlocks
            ADD COLUMN item_key_legacy TEXT
        `);
        db.prepare(`
            INSERT INTO user_avatar_unlocks
                (username, item_key, cost, unlockedAt)
            VALUES ('carlos', 'profileEffect:antiguo', 10, '2026-11-29')
        `).run();

        ensureUserAvatarUnlocksTable(db);

        const row = db.prepare(`
            SELECT account_id FROM user_avatar_unlocks
            WHERE item_key='profileEffect:antiguo'
        `).get();

        assert.equal(row.account_id, 'account-carlos');
    } finally {
        db.close();
    }
});

test('una cuenta nueva no hereda desbloqueos de una cuenta que reutilizó su antiguo nombre', () => {
    const db = fixture();

    try {
        const item = paidItem();

        awardPlayerPoints(db, {
            player: 'carlos',
            accountId: 'account-carlos',
            points: 1000
        });

        unlockUserAvatarItem(
            db, 'carlos', item.field, item.value, 'account-carlos'
        );

        db.prepare(`
            UPDATE users SET username='nuevo_nombre'
            WHERE account_id='account-carlos'
        `).run();

        db.prepare(`
            INSERT INTO users (username, account_id)
            VALUES ('carlos', 'account-otra-persona')
        `).run();

        const newUserUnlocks = getUserAvatarUnlocks(
            db, 'carlos', 'account-otra-persona'
        );

        assert.equal(
            newUserUnlocks.includes(`${item.field}:${item.value}`),
            false
        );

        const originalUnlocks = getUserAvatarUnlocks(
            db, 'nuevo_nombre', 'account-carlos'
        );

        assert.ok(originalUnlocks.includes(`${item.field}:${item.value}`));
    } finally {
        db.close();
    }
});
