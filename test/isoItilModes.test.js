'use strict';

const { test, after } = require('node:test');
after(() => process.exit(0));
const assert = require('node:assert/strict');
const { createEngine } = require('../games/isoItilChallenge');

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
    to(target) {
        if (this.sockets.has(target)) {
            return { emit: (event, payload) => this.sockets.get(target).emit(event, payload) };
        }
        return { emit: (event, payload) => this.emitRoom(target, event, payload) };
    }
    emitRoom(room, event, payload, exceptId) {
        for (const socket of this.sockets.values()) {
            if (socket.id !== exceptId && socket.rooms.has(room)) socket.emit(event, payload);
        }
    }
}

function setup() {
    const io = new FakeIo();
    const engine = createEngine({ startCleanup: false });
    engine.init(io);
    return { engine, io };
}

test('Equipos aleatorios: reparte jugadores equilibradamente al crear y empezar', () => {
    const { engine, io } = setup();
    const host = io.connect('host-1');
    const created = host.clientEmit('iso:host:create', {
        mode: 'QUIZ',
        teamMode: 'RANDOM',
        teamCount: 2,
        questionCount: 2,
        seconds: 30
    });
    assert.equal(created.ok, true);
    assert.equal(created.teams.length, 2);

    for (let i = 1; i <= 4; i += 1) {
        const p = io.connect(`p-${i}`);
        assert.equal(p.clientEmit('iso:player:join', { code: created.code, name: `Jugador${i}` }).ok, true);
    }

    assert.equal(host.clientEmit('iso:host:start', { code: created.code, token: created.hostToken }).ok, true);

    const players = [...engine.matches.get(created.code).players.values()];
    assert.equal(players.filter((p) => p.teamId === 'TEAM_1').length, 2);
    assert.equal(players.filter((p) => p.teamId === 'TEAM_2').length, 2);

    host.clientEmit('iso:host:end', { code: created.code, token: created.hostToken });
});

test('Equipos manuales: permite elegir equipo en lobby y rechaza equipos inválidos', () => {
    const { engine, io } = setup();
    const host = io.connect('host-2');
    const p1 = io.connect('p-a');
    const p2 = io.connect('p-b');

    const created = host.clientEmit('iso:host:create', {
        mode: 'TABOO',
        teamMode: 'MANUAL',
        teamCount: 2,
        questionCount: 2,
        seconds: 40
    });

    p1.clientEmit('iso:player:join', { code: created.code, name: 'Ana' });
    p2.clientEmit('iso:player:join', { code: created.code, name: 'Luis' });

    assert.equal(p1.clientEmit('iso:team:select', { teamId: 'TEAM_99' }).ok, false);
    assert.equal(p1.clientEmit('iso:team:select', { teamId: 'TEAM_1' }).ok, true);
    assert.equal(p2.clientEmit('iso:team:select', { teamId: 'TEAM_2' }).ok, true);

    const players = [...engine.matches.get(created.code).players.values()];
    assert.equal(players[0].teamId, 'TEAM_1');
    assert.equal(players[1].teamId, 'TEAM_2');

    host.clientEmit('iso:host:end', { code: created.code, token: created.hostToken });
});

test('Modalidad Ahorcado: acierta letras, suma puntos y revela al completar la palabra', () => {
    const { engine, io } = setup();
    const host = io.connect('host-3');
    const p1 = io.connect('p-hang');

    const created = host.clientEmit('iso:host:create', {
        mode: 'HANGMAN',
        teamMode: 'NONE',
        questionCount: 1,
        seconds: 60
    });
    p1.clientEmit('iso:player:join', { code: created.code, name: 'Carlos' });
    host.clientEmit('iso:host:start', { code: created.code, token: created.hostToken });

    const game = engine.matches.get(created.code);
    const targetWord = game.roundState.cleanWord;
    const uniqueLetters = [...new Set(Array.from(targetWord).filter((c) => /[A-Z0-9]/.test(c)))];

    for (const letter of uniqueLetters) {
        const res = p1.clientEmit('iso:hangman:guess', { letter });
        assert.equal(res.ok, true);
    }

    const result = p1.latest('iso:result');
    assert.ok(result);
    assert.equal(result.solved, true);
    assert.ok(result.leaderboard[0].score > 100);

    host.clientEmit('iso:host:end', { code: created.code, token: created.hostToken });
});

test('Modalidad Tabú: oculta la tarjeta a compañeros de equipo y la muestra al descriptor y rival', () => {
    const { io } = setup();
    const host = io.connect('host-4');
    const describer = io.connect('p-desc');
    const teammate = io.connect('p-mate');
    const rival = io.connect('p-rival');

    const created = host.clientEmit('iso:host:create', {
        mode: 'TABOO',
        teamMode: 'MANUAL',
        teamCount: 2,
        questionCount: 1,
        seconds: 60
    });

    describer.clientEmit('iso:player:join', { code: created.code, name: 'Desc' });
    teammate.clientEmit('iso:player:join', { code: created.code, name: 'Mate' });
    rival.clientEmit('iso:player:join', { code: created.code, name: 'Rival' });

    describer.clientEmit('iso:team:select', { teamId: 'TEAM_1' });
    teammate.clientEmit('iso:team:select', { teamId: 'TEAM_1' });
    rival.clientEmit('iso:team:select', { teamId: 'TEAM_2' });

    host.clientEmit('iso:host:start', { code: created.code, token: created.hostToken });

    const descState = describer.latest('iso:taboo:state');
    const mateState = teammate.latest('iso:taboo:state');
    const rivalState = rival.latest('iso:taboo:state');

    assert.equal(descState.canSeeCard, true);
    assert.ok(descState.card?.word);
    assert.equal(mateState.canSeeCard, false);
    assert.equal(mateState.card, null);
    assert.equal(rivalState.canSeeCard, true);
    assert.ok(Array.isArray(rivalState.card?.forbidden));

    assert.equal(teammate.clientEmit('iso:taboo:action', { type: 'correct' }).ok, false);
    assert.equal(rival.clientEmit('iso:taboo:action', { type: 'taboo' }).ok, true);
    assert.equal(describer.latest('iso:result').solved, false);

    host.clientEmit('iso:host:end', { code: created.code, token: created.hostToken });
});

test('Modalidad La Ruleta: tirada, consonante, quiebra y resolución del panel', () => {
    const { engine, io } = setup();
    const host = io.connect('host-5');
    const p1 = io.connect('p-rul-1');
    const p2 = io.connect('p-rul-2');

    const created = host.clientEmit('iso:host:create', {
        mode: 'ROULETTE',
        teamMode: 'NONE',
        questionCount: 1,
        seconds: 60
    });

    p1.clientEmit('iso:player:join', { code: created.code, name: 'Elena' });
    p2.clientEmit('iso:player:join', { code: created.code, name: 'Mario' });
    host.clientEmit('iso:host:start', { code: created.code, token: created.hostToken });

    const game = engine.matches.get(created.code);
    const phrase = game.roundState.cleanPhrase;
    const firstConsonant = Array.from(phrase).find((c) => /[B-DF-HJ-NP-TV-Z]/.test(c));

    const spin1 = p1.clientEmit('iso:roulette:action', { type: 'spin', forcedWedge: 200 });
    assert.equal(spin1.ok, true);

    const guess1 = p1.clientEmit('iso:roulette:action', { type: 'consonant', letter: firstConsonant });
    assert.equal(guess1.ok, true);
    assert.ok(game.roundState.roundPot >= 200);

    const bankrupt = p1.clientEmit('iso:roulette:action', { type: 'spin', forcedWedge: 'QUIEBRA' });
    assert.equal(bankrupt.ok, true);
    assert.equal(game.roundState.roundPot, 0);

    const solved = p2.clientEmit('iso:roulette:action', { type: 'solve', guess: phrase });
    assert.equal(solved.ok, true);
    assert.equal(solved.solved, true);

    const result = p2.latest('iso:result');
    assert.equal(result.solved, true);
    assert.equal(result.leaderboard[0].name, 'Mario');
    assert.equal(result.leaderboard[0].score, 200);

    host.clientEmit('iso:host:end', { code: created.code, token: created.hostToken });
});

test('Iteraciones: Tabú en modo individual rota turnos entre rondas y permite pitar Tabú a rivales', () => {
    const io = new FakeIo();
    const engine = createEngine({ startCleanup: false });
    engine.init(io);

    const host = io.connect('taboo-ind-host');
    const p2 = io.connect('taboo-ind-p2');

    const created = host.clientEmit('iso:host:create', { name: 'Xarlie', mode: 'TABOO', teamMode: 'NONE', questionCount: 3, seconds: 30 });
    assert.equal(created.ok, true);
    p2.clientEmit('iso:player:join', { code: created.code, name: 'Ana' });

    host.clientEmit('iso:host:start', { code: created.code, token: created.hostToken });
    const round1 = host.latest('iso:taboo:state');
    assert.equal(round1.describerName, 'Xarlie');
    assert.equal(round1.isIndividual, true);

    // Ana puede pitar Tabú en modo individual y termina la ronda 1
    const foul = p2.clientEmit('iso:taboo:action', { type: 'taboo' });
    assert.equal(foul.ok, true);
    const res1 = host.latest('iso:result');
    assert.equal(res1.number, 1);
    assert.equal(res1.isLastRound, false);

    // Avanzamos a ronda 2 -> debe rotar el turno a Ana
    host.clientEmit('iso:host:next', { code: created.code, token: created.hostToken });
    const round2 = host.latest('iso:taboo:state');
    assert.equal(round2.number, 2);
    assert.equal(round2.describerName, 'Ana');
});
