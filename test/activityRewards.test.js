'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');

// Carga Tabú a través del helper para que activityRewards utilice
// la misma SQLite temporal que los demás tests aislados.
const loadGameIsolated = require('./helpers/loadGameIsolated');
loadGameIsolated('tabu');

const activityRewards = require('../lib/activityRewards');
const databasePath = loadGameIsolated.databasePath;
const db = new Database(databasePath);

assert.notEqual(
    path.resolve(databasePath),
    path.resolve(__dirname, '..', 'arcade.db'),
    'Los tests nunca deben utilizar la base de datos de producción'
);

const { ensurePlayerPointsTable } = require('../lib/playerPoints');
ensurePlayerPointsTable(db);

db.exec(`
    CREATE TABLE IF NOT EXISTS activity_point_rewards (
        event_key TEXT NOT NULL,
        player_key TEXT NOT NULL,
        entry_id TEXT NOT NULL UNIQUE,
        createdAt TEXT NOT NULL,
        PRIMARY KEY (event_key, player_key)
    )
`);

test.beforeEach(() => {
    db.exec(`
        DELETE FROM activity_point_rewards;
        DELETE FROM player_points;
    `);
});

function counts() {
    return {
        movements: db.prepare(
            'SELECT COUNT(*) AS n FROM player_points'
        ).get().n,
        rewards: db.prepare(
            'SELECT COUNT(*) AS n FROM activity_point_rewards'
        ).get().n
    };
}

function fakeIo() {
    const events = [];
    return {
        events,
        emit(name, payload) {
            events.push({ name, payload });
        }
    };
}

test('la sesión genera identificadores únicos y los conserva en la sala', () => {
    const room = {};

    const first = activityRewards.beginActivitySession(room, 'elmas', 'room-a');
    const stored = room.__pointsActivitySession;

    assert.match(first, /^[0-9a-f-]{36}$/i);
    assert.equal(stored.id, first);
    assert.equal(stored.game, 'elmas');
    assert.equal(stored.roomId, 'room-a');

    const second = activityRewards.beginActivitySession(room, 'elmas', 'room-a');
    assert.notEqual(first, second);
});

test('concede participación y agrega varias recompensas del mismo jugador', () => {
    const io = fakeIo();

    const result = activityRewards.awardActivity(io, {
        game: 'elmas',
        roomId: 'room-a',
        activityId: 'partida-1',
        rewards: [
            { player: ' Alice ', points: 5, reason: 'Participación' },
            { player: 'ALICE', points: 8, reason: 'Primer puesto' },
            { player: 'Bob', points: 5, reason: 'Participación' }
        ]
    });

    assert.equal(result.length, 2);

    const alice = result.find(item => item.entry.player === 'alice');
    const bob = result.find(item => item.entry.player === 'bob');

    assert.equal(alice.entry.points, 13);
    assert.equal(alice.totalPoints, 13);
    assert.equal(bob.entry.points, 5);
    assert.equal(bob.totalPoints, 5);

    assert.equal(counts().movements, 2);
    assert.equal(counts().rewards, 2);
    assert.equal(io.events.length, 2);

    assert.ok(io.events.every(event => event.name === 'points:updated'));
});

test('repetir el mismo resultado no vuelve a conceder puntos', () => {
    const io = fakeIo();

    const payload = {
        game: 'torres',
        roomId: 'room-b',
        activityId: 'partida-duplicada',
        rewards: [
            { player: 'Carlos', points: 10, reason: 'Participación y victoria' },
            { player: 'Ana', points: 5, reason: 'Participación' }
        ]
    };

    const first = activityRewards.awardActivity(io, payload);
    const second = activityRewards.awardActivity(io, payload);

    assert.equal(first.length, 2);
    assert.deepEqual(second, []);
    assert.deepEqual(counts(), { movements: 2, rewards: 2 });
    assert.equal(io.events.length, 2);
});

test('un resultado diferente de la misma sala sí concede otra recompensa', () => {
    const io = fakeIo();

    activityRewards.awardActivity(io, {
        game: 'lobo',
        roomId: 'room-c',
        activityId: 'partida-1',
        rewards: [{ player: 'Ana', points: 5 }]
    });

    activityRewards.awardActivity(io, {
        game: 'lobo',
        roomId: 'room-c',
        activityId: 'partida-2',
        rewards: [{ player: 'Ana', points: 10 }]
    });

    const row = db.prepare(`
        SELECT SUM(points) AS total, COUNT(*) AS movements
        FROM player_points
        WHERE player = 'ana'
    `).get();

    assert.equal(row.total, 15);
    assert.equal(row.movements, 2);
});

test('rechaza jugadores anónimos, cantidades inválidas y nombres no válidos', () => {
    const io = fakeIo();

    const result = activityRewards.awardActivity(io, {
        game: 'tabu',
        roomId: 'room-d',
        activityId: 'invalidos',
        rewards: [
            { player: 'Anónimo', points: 5 },
            { player: '   ', points: 5 },
            { player: 'Jugador', points: 0 },
            { player: 'Jugador', points: -5 },
            { player: 'Jugador', points: 1.5 },
            { player: 'Jugador', points: 10001 },
            { player: 'x'.repeat(81), points: 5 },
            { player: 123, points: 5 }
        ]
    });

    assert.deepEqual(result, []);
    assert.deepEqual(counts(), { movements: 0, rewards: 0 });
    assert.equal(io.events.length, 0);
});

test('un fallo notificando por Socket.IO no revierte la recompensa', () => {
    const io = {
        emit() {
            throw new Error('Error simulado de Socket.IO');
        }
    };

    const originalError = console.error;
    console.error = () => {};

    try {
        const result = activityRewards.awardActivity(io, {
            game: 'tabu',
            roomId: 'room-e',
            activityId: 'notificacion-fallida',
            rewards: [{ player: 'Jugador', points: 5 }]
        });

        assert.equal(result.length, 1);
        assert.equal(result[0].entry.points, 5);
        assert.equal(counts().movements, 1);
    } finally {
        console.error = originalError;
    }
});

const contracts = [
    {
        file: 'tabu.js',
        game: 'tabu',
        formula: /points:\s*5\s*\+\s*\(won\s*\?\s*5\s*:\s*0\)\s*\+\s*\(mvp\s*\?\s*3\s*:\s*0\)/
    },
    {
        file: 'elmas.js',
        game: 'elmas',
        formula: /points:\s*5\s*\+\s*\(first\s*\?\s*8\s*:\s*0\)/
    },
    {
        file: 'anecdotas.js',
        game: 'anecdotas',
        formula: /points:\s*5\s*\+\s*\(first\s*\?\s*8\s*:\s*0\)/
    },
    {
        file: 'lobo.js',
        game: 'lobo',
        formula: /points:\s*5\s*\+\s*\(won\s*\?\s*5\s*:\s*0\)/
    },
    {
        file: 'torres.js',
        game: 'torres',
        formula: /points:\s*5\s*\+\s*\(p\.isWinner\s*\?\s*5\s*:\s*0\)/
    },
    {
        file: 'trivial.js',
        game: 'trivial',
        formula: /points:\s*5\s*\+\s*\(won\s*\?\s*5\s*:\s*0\)/
    },
    {
        file: 'mus.js',
        game: 'mus',
        formula: /points:\s*5\s*\+\s*\(won\s*\?\s*5\s*:\s*0\)/
    }
];

for (const contract of contracts) {
    test(`${contract.game}: mantiene la integración y su fórmula de recompensa`, () => {
        const source = fs.readFileSync(
            path.join(__dirname, '..', 'games', contract.file),
            'utf8'
        );

        assert.match(
            source,
            /require\(['"]\.\.\/lib\/activityRewards['"]\)/,
            'Debe importar el módulo de recompensas'
        );

        assert.match(
            source,
            /activityRewards\.awardActivity\s*\(/,
            'Debe conceder recompensas al finalizar'
        );

        assert.match(
            source,
            new RegExp("game:\\s*['\"]" + contract.game + "['\"]"),
            'Debe identificar correctamente el juego'
        );

        assert.match(
            source,
            contract.formula,
            'La fórmula de puntos no coincide con la configurada'
        );

        if (contract.game === 'mus') {
            assert.match(source, /activityId:\s*'match:'\s*\+\s*id/);
        } else {
            assert.match(source, /activityRewards\.beginActivitySession\s*\(/);
            assert.match(source, /activityId:\s*room\.__pointsActivitySession\?\.id/);
        }
    });
}

test('el aislamiento utiliza una SQLite temporal y nunca arcade.db', () => {
    assert.ok(databasePath.includes('xarliesarcade-game-'));
    assert.equal(path.basename(databasePath), 'test.db');
    assert.notEqual(path.resolve(databasePath), path.resolve('./arcade.db'));
});

test('el número de movimientos coincide con los claims concedidos', () => {
    const movements = db.prepare(`
        SELECT id FROM player_points WHERE source = 'juego'
    `).all();

    const claims = db.prepare(`
        SELECT entry_id FROM activity_point_rewards
    `).all();

    assert.equal(movements.length, claims.length);

    const movementIds = new Set(movements.map(row => row.id));

    for (const claim of claims) {
        assert.ok(movementIds.has(claim.entry_id));
    }
});
