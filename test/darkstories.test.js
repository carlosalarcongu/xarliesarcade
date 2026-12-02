'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const NativeDatabase = require('better-sqlite3');

test('Dark Stories import is side-effect free and catalog initialization is idempotent', () => {
    const modulePath = require.resolve('../games/darkstories');
    const previousModule = require.cache[modulePath];
    const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xarliesarcade-darkstories-'));
    const isolatedDb = path.join(isolatedDir, 'catalog.db');
    const originalLoad = Module._load;
    const originalLog = console.log;
    const logs = [];
    let game;
    try {
        delete require.cache[modulePath];
        Module._load = function (request, parent, isMain) {
            if (request === 'better-sqlite3' && parent?.filename === modulePath) {
                return class IsolatedDatabase {
                    constructor() { return new NativeDatabase(isolatedDb); }
                };
            }
            return originalLoad.call(this, request, parent, isMain);
        };
        console.log = (...args) => logs.push(args.join(' '));
        game = require(modulePath);
    } finally {
        Module._load = originalLoad;
        console.log = originalLog;
        if (previousModule) require.cache[modulePath] = previousModule;
        else delete require.cache[modulePath];
    }

    const db = new NativeDatabase(isolatedDb);
    assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all(), []);
    assert.deepEqual(logs, []);
    game.init({});
    game.init({});
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM ds_data WHERE id_juego = 'darkstories'").get().count, 63);
    db.close();
    fs.rmSync(isolatedDir, { recursive: true, force: true });
});
