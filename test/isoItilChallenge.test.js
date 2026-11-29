'use strict';

const { test, after } = require('node:test');
after(() => process.exit(0));
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createEngine, questionBank } = require('../games/isoItilChallenge');

class FakeSocket {
    constructor(io, id) {
        this.io = io;
        this.id = id;
        this.data = {};
        this.handlers = new Map();
        this.sent = [];
        this.rooms = new Set();
    }
    on(event, handler) { this.handlers.set(event, handler); }
    emit(event, payload) { this.sent.push({ event, payload }); }
    join(room) { this.rooms.add(room); }
    to(room) { return { emit: (event, payload) => this.io.emitRoom(room, event, payload, this.id) }; }
    clientEmit(event, payload = {}) {
        const handler = this.handlers.get(event);
        assert.ok(handler, `missing socket event ${event}`);
        let response;
        handler(payload, (value) => { response = value; });
        return response;
    }
    latest(event) { return this.sent.filter((item) => item.event === event).at(-1)?.payload; }
}

class FakeIo {
    constructor() { this.handlers = new Map(); this.sockets = new Map(); }
    on(event, handler) { this.handlers.set(event, handler); }
    connect(id) {
        const socket = new FakeSocket(this, id);
        this.sockets.set(id, socket);
        this.handlers.get('connection')(socket);
        return socket;
    }
    to(room) { return { emit: (event, payload) => this.emitRoom(room, event, payload) }; }
    emitRoom(room, event, payload, exceptId) {
        for (const socket of this.sockets.values()) {
            if (socket.id !== exceptId && socket.rooms.has(room)) socket.emit(event, payload);
        }
    }
}

function setup() {
    let currentTime = 1_000_000;
    let nextId = 0;
    const jobs = new Map();
    const io = new FakeIo();
    const engine = createEngine({
        now: () => currentTime,
        random: () => { nextId = (nextId + 7) % 32; return nextId / 32; },
        schedule: (fn, delay) => { const id = ++nextId; jobs.set(id, { fn, at: currentTime + delay }); return id; },
        cancel: (id) => jobs.delete(id),
        startCleanup: false
    });
    engine.init(io);
    const advance = (ms) => {
        const target = currentTime + ms;
        while (true) {
            const due = [...jobs.entries()].filter(([, job]) => job.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
            if (!due) break;
            jobs.delete(due[0]);
            currentTime = due[1].at;
            due[1].fn();
        }
        currentTime = target;
    };
    return { engine, io, advance, time: () => currentTime };
}

function create(host, questionCount = 5, seconds = 10) {
    const result = host.clientEmit('iso:host:create', { questionCount, seconds });
    assert.equal(result.ok, true);
    return result;
}

function join(socket, code, name) {
    return socket.clientEmit('iso:player:join', { code, name });
}

test('the bank contains 45 unique, complete and referenced questions in the three requested categories', () => {
    assert.equal(questionBank.length, 45);
    assert.equal(new Set(questionBank.map((item) => item.id)).size, 45);
    const counts = questionBank.reduce((result, item) => {
        result[item.category] = (result[item.category] || 0) + 1;
        return result;
    }, {});
    assert.deepEqual(counts, { 'ISO/IEC 20009': 15, 'ISO/IEC 25000': 15, 'ITIL 4': 15 });
    for (const item of questionBank) {
        assert.equal(item.answers.length, 4, item.id);
        assert.ok(item.correctIndex >= 0 && item.correctIndex < 4, item.id);
        assert.ok(item.source.startsWith('https://'), item.id);
        assert.ok(item.edition, item.id);
        assert.ok(['Fácil', 'Intermedia', 'Difícil'].includes(item.difficulty), item.id);
    }
    assert.ok(questionBank.filter((item) => item.category === 'ITIL 4').every((item) => item.edition.includes('ITIL 4')));
});

test('the game page and its responsive assets are in the existing static directory', () => {
    const publicDir = path.join(__dirname, '..', 'public', 'iso-itil');
    const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
    assert.ok(html.includes('/iso-itil/style.css'));
    assert.ok(html.includes('/iso-itil/app.js'));
    assert.ok(fs.statSync(path.join(publicDir, 'app.js')).size > 100);
    assert.ok(fs.statSync(path.join(publicDir, 'style.css')).size > 100);
});

test('creates independent coded rooms, rejects invalid joins and adds participants', () => {
    const { engine, io } = setup();
    const hostA = io.connect('host-a');
    const hostB = io.connect('host-b');
    const first = create(hostA);
    const second = create(hostB);
    assert.notEqual(first.code, second.code);
    assert.equal(join(io.connect('bad-code'), 'NOPE00', 'Invitado').ok, false);
    assert.equal(join(io.connect('late'), first.code, 'Invitado').ok, true);
    assert.equal(engine.matches.get(first.code).players.size, 1);
    assert.equal(engine.matches.get(second.code).players.size, 0);
});

test('validates names, starts the match, keeps the answer secret, scores once, and updates ranking', () => {
    const { engine, io } = setup();
    const host = io.connect('host');
    const created = create(host, 5, 10);
    assert.equal(join(io.connect('too-short'), created.code, 'A').ok, false);
    const p1socket = io.connect('p1');
    const p2socket = io.connect('p2');
    const p1 = join(p1socket, created.code, 'Ada');
    const p2 = join(p2socket, created.code, 'Grace');
    assert.equal(p1.ok, true);
    assert.equal(join(io.connect('duplicate'), created.code, 'Ada').ok, false);
    assert.equal(host.clientEmit('iso:host:start', { code: created.code, token: created.hostToken }).ok, true);

    const question = p1socket.latest('iso:question');
    assert.ok(question);
    assert.equal(Object.hasOwn(question, 'correctIndex'), false);
    assert.equal(Object.hasOwn(question, 'explanation'), false);
    assert.equal(Object.hasOwn(host.latest('iso:question'), 'correctIndex'), false);
    const right = questionBank.find((item) => item.question === question.question).correctIndex;
    const firstAnswer = p1socket.clientEmit('iso:player:answer', { answerIndex: right });
    assert.equal(firstAnswer.points, 1500);
    assert.equal(p1socket.clientEmit('iso:player:answer', { answerIndex: (right + 1) % 4 }).ok, false);
    assert.equal(p2socket.clientEmit('iso:player:answer', { answerIndex: (right + 1) % 4 }).points, 0);

    const players = p1socket.latest('iso:players');
    assert.deepEqual(players.map((player) => player.name), ['Ada', 'Grace']);
    assert.equal(players[0].score, 1500);
    assert.equal(players[1].score, 0);
    assert.equal(Object.hasOwn(players[0], 'token'), false);
    assert.equal(Object.hasOwn(players[0], 'answerIndex'), false);
    assert.equal(engine.matches.get(created.code).players.get(p2.playerId).score, 0);
});

test('the server deadline ends a question, reveals explanation, and applies no points to unanswered players', () => {
    const { io, advance } = setup();
    const host = io.connect('host');
    const created = create(host, 5, 10);
    const player = io.connect('player');
    join(player, created.code, 'Rita');
    host.clientEmit('iso:host:start', { code: created.code, token: created.hostToken });
    const q = player.latest('iso:question');
    const answer = questionBank.find((item) => item.question === q.question).correctIndex;
    player.clientEmit('iso:player:answer', { answerIndex: answer });
    advance(10_000);
    const result = player.latest('iso:result');
    assert.equal(result.number, 1);
    assert.equal(result.correctIndex, answer);
    assert.ok(result.explanation.length > 10);
    assert.equal(result.answersCount, 1);
    assert.equal(result.leaderboard[0].score, 1500);
    assert.equal(player.clientEmit('iso:player:answer', { answerIndex: answer }).ok, false);
});

test('three question rounds reset every answer field, preserve scores, and rank correct, incorrect, unanswered, and reconnecting players', () => {
    const { engine, io, advance } = setup();
    const host = io.connect('round-host');
    const created = create(host, 5, 10);
    const adaSocket = io.connect('round-ada');
    const beaSocket = io.connect('round-bea');
    const camSocket = io.connect('round-cam');
    const ada = join(adaSocket, created.code, 'Ada');
    const bea = join(beaSocket, created.code, 'Bea');
    const cam = join(camSocket, created.code, 'Cam');
    const game = engine.matches.get(created.code);
    const answerFor = (socket) => {
        const question = socket.latest('iso:question');
        assert.ok(question);
        return questionBank.find((item) => item.id === question.id).correctIndex;
    };
    const advanceRound = () => {
        assert.equal(host.clientEmit('iso:host:next', { code: created.code, token: created.hostToken }).ok, true);
        assert.equal(host.clientEmit('iso:host:next', { code: created.code, token: created.hostToken }).ok, true);
    };
    const assertFreshAnswers = () => {
        for (const playerId of [ada.playerId, bea.playerId, cam.playerId]) {
            const player = game.players.get(playerId);
            assert.equal(player.answerIndex, null, `${player.name} answerIndex`);
            assert.equal(player.answered, false, `${player.name} answered flag`);
            assert.equal(player.answeredAt, null, `${player.name} answer timestamp`);
        }
    };

    host.clientEmit('iso:host:start', { code: created.code, token: created.hostToken });
    const firstCorrect = answerFor(adaSocket);
    assert.equal(adaSocket.clientEmit('iso:player:answer', { answerIndex: firstCorrect }).points, 1500);
    assert.equal(beaSocket.clientEmit('iso:player:answer', { answerIndex: (firstCorrect + 1) % 4 }).points, 0);
    camSocket.clientEmit('disconnect');
    assert.equal(game.players.get(cam.playerId).online, false);

    advanceRound();
    assert.equal(adaSocket.latest('iso:question').number, 2);
    assertFreshAnswers();
    assert.equal(game.players.get(ada.playerId).score, 1500);
    assert.equal(game.players.get(bea.playerId).score, 0);
    assert.equal(game.players.get(cam.playerId).score, 0);
    assert.deepEqual(adaSocket.latest('iso:players').map((player) => player.answered), [false, false, false]);

    const camReconnected = io.connect('round-cam-reconnected');
    const resumed = camReconnected.clientEmit('iso:resume', { role: 'player', code: created.code, token: cam.playerToken });
    assert.equal(resumed.ok, true);
    assert.equal(camReconnected.latest('iso:question').answered, false);
    const secondCorrect = answerFor(adaSocket);
    assert.equal(adaSocket.clientEmit('iso:player:answer', { answerIndex: secondCorrect }).points, 1500);
    assert.equal(beaSocket.clientEmit('iso:player:answer', { answerIndex: secondCorrect }).points, 1500);
    assert.equal(camReconnected.clientEmit('iso:player:answer', { answerIndex: (secondCorrect + 1) % 4 }).points, 0);
    assert.equal(game.players.get(ada.playerId).score, 3000);
    assert.equal(game.players.get(bea.playerId).score, 1500);
    assert.equal(game.players.get(cam.playerId).score, 0);

    advanceRound();
    assert.equal(adaSocket.latest('iso:question').number, 3);
    assertFreshAnswers();
    assert.equal(game.players.get(ada.playerId).score, 3000);
    assert.equal(game.players.get(bea.playerId).score, 1500);
    assert.equal(game.players.get(cam.playerId).score, 0);
    const thirdCorrect = answerFor(adaSocket);
    assert.equal(beaSocket.clientEmit('iso:player:answer', { answerIndex: (thirdCorrect + 1) % 4 }).points, 0);
    assert.equal(camReconnected.clientEmit('iso:player:answer', { answerIndex: thirdCorrect }).points, 1500);
    advance(10_000);
    const thirdResult = adaSocket.latest('iso:result');
    assert.equal(thirdResult.number, 3);
    assert.equal(thirdResult.answersCount, 2);
    assert.deepEqual(thirdResult.leaderboard.map(({ name, score }) => [name, score]), [['Ada', 3000], ['Bea', 1500], ['Cam', 1500]]);
    assert.equal(game.players.get(ada.playerId).answerIndex, null);
    assert.equal(game.players.get(ada.playerId).answeredAt, null);
    assert.equal(game.players.get(ada.playerId).score, 3000);

    host.clientEmit('iso:host:end', { code: created.code, token: created.hostToken });
    assert.deepEqual(adaSocket.latest('iso:final').leaderboard.map(({ name, score }) => [name, score]), [['Ada', 3000], ['Bea', 1500], ['Cam', 1500]]);
});

test('players can reconnect with a token and stale sockets cannot change their presence', () => {
    const { io } = setup();
    const host = io.connect('host');
    const created = create(host);
    const firstSocket = io.connect('player-first');
    const joined = join(firstSocket, created.code, 'Lin');
    firstSocket.clientEmit('disconnect');
    assert.equal(host.latest('iso:players')[0].online, false);
    const secondSocket = io.connect('player-second');
    assert.equal(secondSocket.clientEmit('iso:resume', { role: 'player', code: created.code, token: joined.playerToken }).ok, true);
    assert.equal(host.latest('iso:players')[0].online, true);
    firstSocket.clientEmit('disconnect');
    assert.equal(host.latest('iso:players')[0].online, true);
});

test('host can advance and finish a game; final standings form a podium', () => {
    const { io } = setup();
    const host = io.connect('host');
    const created = create(host, 5, 15);
    const player = io.connect('player');
    join(player, created.code, 'Kim');
    host.clientEmit('iso:host:start', { code: created.code, token: created.hostToken });
    assert.equal(host.clientEmit('iso:host:next', { code: created.code, token: created.hostToken }).ok, true);
    assert.equal(player.latest('iso:result').number, 1);
    assert.equal(host.clientEmit('iso:host:next', { code: created.code, token: created.hostToken }).ok, true);
    assert.equal(player.latest('iso:question').number, 2);
    host.clientEmit('iso:host:end', { code: created.code, token: created.hostToken });
    assert.equal(player.latest('iso:final').podium[0].name, 'Kim');
    assert.equal(host.clientEmit('iso:host:next', { code: created.code, token: created.hostToken }).ok, false);
});

test('the last answer explanation remains visible before the podium event', () => {
    const { io, advance } = setup();
    const host = io.connect('host');
    const created = create(host, 5, 10);
    const player = io.connect('player');
    join(player, created.code, 'Suri');
    host.clientEmit('iso:host:start', { code: created.code, token: created.hostToken });
    for (let round = 1; round < 5; round += 1) {
        host.clientEmit('iso:host:next', { code: created.code, token: created.hostToken });
        host.clientEmit('iso:host:next', { code: created.code, token: created.hostToken });
    }
    assert.equal(player.latest('iso:question').number, 5);
    host.clientEmit('iso:host:next', { code: created.code, token: created.hostToken });
    assert.equal(player.latest('iso:result').number, 5);
    assert.equal(player.latest('iso:final'), undefined);
    advance(6500);
    assert.equal(player.latest('iso:final').podium[0].name, 'Suri');
});

test('abandoned lobbies are cleaned without affecting other active rooms', () => {
    const { engine, io, advance } = setup();
    const stale = create(io.connect('stale-host'));
    advance(31 * 60 * 1000);
    const activeHost = io.connect('active-host');
    const active = create(activeHost);
    engine.cleanup();
    assert.equal(engine.matches.has(stale.code), false);
    assert.equal(engine.matches.has(active.code), true);
});
