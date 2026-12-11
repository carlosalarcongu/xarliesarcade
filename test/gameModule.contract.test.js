'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const NativeDatabase = require('better-sqlite3');

// Some legacy games run schema creation/migrations during require(). Redirect every
// such connection to a disposable test database before loading any game module.
const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xarliesarcade-games-'));
const isolatedDatabase = path.join(isolatedDir, 'arcade-test.db');
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (request === 'better-sqlite3' && parent && parent.filename.includes(`${path.sep}games${path.sep}`)) {
        return class IsolatedDatabase {
            constructor(_filename, ...options) { return new NativeDatabase(isolatedDatabase, ...options); }
        };
    }
    return originalLoad.call(this, request, parent, isMain);
};

const gameNames = [
    'impostor', 'lobo', 'anecdotas', 'elmas', 'tabu', 'pinturilloImp', 'mus',
    'cifrasyletras', 'give', 'orden', 'contexto', 'consejo', 'fiesta', 'trivial',
    'fifa', 'torres', 'darkstories', 'beber', 'analytics', 'tierlist', 'feedback', 'torneos',
    'perfilia', 'unanimix', 'axf', 'subastax'
];
const actionEvents = {
    impostor: 'impostor_action', lobo: 'lobo_action', anecdotas: 'anecdotas_action',
    elmas: 'elmas_action', tabu: 'tabu_action', pinturilloImp: 'pintuImp_action',
    mus: 'mus_action', cifrasyletras: 'cyl_action', orden: 'orden_action',
    contexto: 'contexto_action', consejo: 'consejo_action', fiesta: 'fiesta_action',
    trivial: 'trivial_action', fifa: 'fifa_action', torres: 'torres_action',
    tierlist: 'tierlist_action',
    perfilia: 'perfilia:action',
    unanimix: 'unanimix:action',
    axf: 'axf:action',
    subastax: 'subastax:action'
};
const modules = Object.fromEntries(gameNames.map(name => [name, require(`../games/${name}`)]));
Module._load = originalLoad;

process.on('exit', () => {
    try { fs.rmSync(isolatedDir, { recursive: true, force: true }); } catch (_) {}
});

class FakeSocket {
    constructor(id) { this.id = id; this.data = {}; this.handlers = new Map(); this.rooms = new Set(); this.sent = []; }
    on(event, callback) { this.handlers.set(event, callback); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    leave(room) { this.rooms.delete(room); }
    to() { return { emit() {} }; }
}

class FakeIo {
    constructor() { this.handlers = new Map(); }
    on(event, callback) { this.handlers.set(event, callback); }
    to() { return { emit() {} }; }
}

const selectedGame = process.env.ARCADE_TEST_GAME;
for (const name of gameNames.filter(name => !selectedGame || selectedGame === name)) {
    test(`${name}: module loads against isolated dependencies and registers its socket contract`, () => {
        const game = modules[name];
        assert.ok(game, `${name} module should load`);
        const io = new FakeIo();
        const socket = new FakeSocket(`${name}-contract`);
        if (game && typeof game.init === 'function') game.init(io);
        if (game && typeof game.handleSocket === 'function') game.handleSocket(io, socket);
        else if (typeof game === 'function') game(io, socket);

        assert.ok(socket.handlers.size > 0 || io.handlers.size > 0,
            `${name} should register at least one Socket.IO event handler`);
    });

    if (actionEvents[name]) {
        test(`${name}: rejects a null action before room state exists`, () => {
            const socket = new FakeSocket(`${name}-malformed`);
            const game = modules[name];
            if (game && typeof game.handleSocket === 'function') game.handleSocket(new FakeIo(), socket);
            else if (typeof game === 'function') game(new FakeIo(), socket);
            const handler = socket.handlers.get(actionEvents[name]);
            assert.ok(handler, `missing action handler ${actionEvents[name]}`);
            assert.doesNotThrow(() => handler(null));
        });

        for (const [label, payload] of [
            ['array', []],
            ['string', 'malformed-action'],
            ['unknown action with oversized field', { type: '__invalid__', payload: 'x'.repeat(4096) }]
        ]) {
            test(`${name}: ignores a malformed ${label} action without throwing`, () => {
                const socket = new FakeSocket(`${name}-${label}`);
                const game = modules[name];
                if (game && typeof game.handleSocket === 'function') game.handleSocket(new FakeIo(), socket);
                else if (typeof game === 'function') game(new FakeIo(), socket);
                const handler = socket.handlers.get(actionEvents[name]);
                assert.ok(handler, `missing action handler ${actionEvents[name]}`);
                assert.doesNotThrow(() => handler(payload));
            });
        }
    }
}
