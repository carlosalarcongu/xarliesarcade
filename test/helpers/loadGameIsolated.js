'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const NativeDatabase = require('better-sqlite3');

const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xarliesarcade-game-'));
const isolatedDbPath = path.join(isolatedDir, 'test.db');
const originalLoad = Module._load;

process.on('exit', () => {
    try { fs.rmSync(isolatedDir, { recursive: true, force: true }); } catch (_) {}
});

module.exports = function loadGameIsolated(name) {
    Module._load = function (request, parent, isMain) {
        if (request === 'better-sqlite3' && parent && (
            parent.filename.includes(`${path.sep}games${path.sep}`) ||
            path.resolve(parent.filename) === path.resolve(__dirname, '..', '..', 'lib', 'activityRewards.js')
        )) {
            return class IsolatedDatabase {
                constructor(_filename, ...options) { return new NativeDatabase(isolatedDbPath, ...options); }
            };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        return require(path.join(__dirname, '..', '..', 'games', name));
    } finally {
        Module._load = originalLoad;
    }
};

module.exports.databasePath = isolatedDbPath;
