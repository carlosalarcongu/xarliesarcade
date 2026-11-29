'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const loadGameIsolated = require('./helpers/loadGameIsolated');
let tabu;

class FakeSocket {
    constructor(io, id) { this.id = id; this.data = {}; this.server = io; this.handlers = new Map(); this.rooms = new Set([id]); this.sent = []; }
    on(event, callback) { this.handlers.set(event, callback); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    trigger(event, payload) { this.handlers.get(event)?.(payload); }
    latest(event) { return this.sent.filter(item => item.event === event).at(-1)?.payload; }
}

class FakeIo {
    constructor() { this.sockets = new Set(); }
    connect(id) { const socket = new FakeSocket(this, id); this.sockets.add(socket); tabu.handleSocket(this, socket); return socket; }
    to(room) { return { emit: (event, payload) => {
        for (const socket of this.sockets) if (socket.rooms.has(room)) socket.emit(event, payload);
    } }; }
}

test('Tabú hides the current word from active-team guessers while the describer and opposing team can see it', () => {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec('CREATE TABLE IF NOT EXISTS tabu_data (palabra TEXT, prohibida1 TEXT, prohibida2 TEXT, prohibida3 TEXT, prohibida4 TEXT)');
    db.prepare('INSERT INTO tabu_data VALUES (?, ?, ?, ?, ?)').run('SecretoTabu', 'NoDecir1', 'NoDecir2', 'NoDecir3', 'NoDecir4');
    db.close();
    delete require.cache[require.resolve('../games/tabu')];
    tabu = loadGameIsolated('tabu');

    const io = new FakeIo();
    const roomId = `tabu-secrets-${Date.now()}`;
    const [describer, guesser, opponent] = ['describe', 'guess', 'opponent'].map(id => io.connect(`${roomId}-${id}`));
    tabu.handleJoin(describer, 'Describe', roomId);
    tabu.handleJoin(guesser, 'Guesser', roomId);
    tabu.handleJoin(opponent, 'Opponent', roomId);
    describer.trigger('tabu_action', { type: 'joinTeam', team: 'BLUE' });
    guesser.trigger('tabu_action', { type: 'joinTeam', team: 'BLUE' });
    opponent.trigger('tabu_action', { type: 'joinTeam', team: 'RED' });

    const intervals = [];
    const originalSetInterval = global.setInterval;
    const originalClearInterval = global.clearInterval;
    try {
        global.setInterval = callback => { intervals.push(callback); return intervals.length; };
        global.clearInterval = () => {};
        describer.trigger('tabu_action', { type: 'start' });
        assert.equal(intervals.length, 1);
        for (let tick = 0; tick < 5; tick++) intervals[0]();
    } finally {
        global.setInterval = originalSetInterval;
        global.clearInterval = originalClearInterval;
    }

    assert.equal(describer.latest('updateTabuState').turnData.currentCard.word, 'SecretoTabu');
    assert.equal(guesser.latest('updateTabuState').turnData.currentCard, null);
    assert.equal(opponent.latest('updateTabuState').turnData.currentCard.word, 'SecretoTabu');
});
