'use strict';

// UNANIMIX · etapa 3: salas, Socket.IO, permisos, sincronización,
// ocultación de respuestas, cierres, reconexión y revancha, con un servidor
// Socket.IO real y una base SQLite temporal.

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    startUnanimixServer,
    tick,
    join,
    joinError,
    rejoin,
    act,
    state,
    waitState
} = require('./helpers/unanimixTestServer');

let server;
test.before(async () => { server = await startUnanimixServer(); });
test.after(async () => { await server.close(); });

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
// Ocho palabras distintas y válidas con un prefijo.
const words = prefix => Array.from({ length: 8 }, (_, i) => `${prefix}${LETTERS[i]}`);

async function setupRoom(count, prefix) {
    const clients = [];
    const sessions = [];
    for (let i = 0; i < count; i += 1) {
        const client = await server.connect(`${prefix}${i}`);
        const session = await join(client, `${prefix}${i}`, i === 0 ? 'NEW' : sessions[0].roomId);
        clients.push(client);
        sessions.push(session);
    }
    return { clients, sessions, roomId: sessions[0].roomId };
}

async function startedRoom(count, prefix, settings = null) {
    const setup = await setupRoom(count, prefix);
    if (settings) assert.deepEqual(await act(setup.clients[0], { type: 'settings', settings }), { ok: true });
    assert.deepEqual(await act(setup.clients[0], { type: 'start' }), { ok: true });
    return setup;
}

const roomOf = setup => server.game._rooms[setup.roomId];

async function withAnswerMs(ms, fn) {
    const previous = process.env.UNANIMIX_ANSWER_MS;
    process.env.UNANIMIX_ANSWER_MS = String(ms);
    try {
        return await fn();
    } finally {
        if (previous === undefined) delete process.env.UNANIMIX_ANSWER_MS;
        else process.env.UNANIMIX_ANSWER_MS = previous;
    }
}

// --- Salas y permisos -------------------------------------------------------------------

test('crear sala: el creador es el anfitrión, solo él inicia y hacen falta 2', async () => {
    const solo = await setupRoom(1, 'solo');
    assert.equal((await act(solo.clients[0], { type: 'start' })).code, 'too_few_players');

    const setup = await setupRoom(2, 'ana');
    const [host, guest] = setup.clients;

    const snapshot = await state(guest);
    assert.equal(snapshot.phase, 'LOBBY');
    assert.equal(snapshot.hostPlayerId, setup.sessions[0].playerId);
    assert.equal(snapshot.me.isHost, false);
    assert.equal(snapshot.me.canManage, false);
    assert.equal(snapshot.deck.total, 55);

    assert.equal((await act(guest, { type: 'start' })).code, 'not_host');
    assert.equal((await act(guest, { type: 'settings', settings: { rounds: 5 } })).code, 'not_host');
    assert.deepEqual(await act(host, { type: 'start' }), { ok: true });

    const playing = await state(guest);
    assert.equal(playing.phase, 'PLAYING');
    assert.equal(playing.game.phase, 'ANSWERING');
    assert.equal(playing.game.round, 1);
});

test('máximo de 8 jugadores por sala', async () => {
    const setup = await setupRoom(8, 'max');
    const ninth = await server.connect('max8');
    assert.match(await joinError(ninth, 'max8', setup.roomId), /8 jugadores/);
});

test('nadie se incorpora a mitad de partida', async () => {
    const setup = await startedRoom(3, 'mid');
    const late = await server.connect('midlate');
    assert.match(await joinError(late, 'midlate', setup.roomId), /ya ha empezado/);
});

test('un administrador de la plataforma puede gestionar la sala sin ser el anfitrión', async () => {
    const setup = await setupRoom(2, 'adm');
    const admin = await server.connect('xarlie');
    admin.emit('testLogin', 'xarlie');
    await tick();
    await join(admin, 'xarlie', setup.roomId);
    const snapshot = await state(admin);
    assert.equal(snapshot.me.isHost, false);
    assert.equal(snapshot.me.canManage, true);
    assert.deepEqual(await act(admin, { type: 'settings', settings: { rounds: 5, answerSeconds: 60 } }), { ok: true });
    assert.deepEqual(await act(admin, { type: 'start' }), { ok: true });
    assert.deepEqual(await act(admin, { type: 'close' }), { ok: true });
    const revealed = await state(setup.clients[1]);
    assert.equal(revealed.game.phase, 'REVEAL');
    assert.equal(revealed.settings.rounds, 5);
});

test('un jugador corriente no puede cerrar, saltar, terminar, barajar ni expulsar', async () => {
    const setup = await startedRoom(3, 'ord');
    const guest = setup.clients[1];
    for (const type of ['close', 'next', 'end', 'resetDeck']) {
        assert.equal((await act(guest, { type })).code, 'not_host', type);
    }
    assert.equal((await act(guest, { type: 'kick', playerId: setup.sessions[2].playerId })).code, 'not_host');
    // Un nombre de admin escrito en el mensaje no da permisos.
    assert.equal((await act(guest, { type: 'close', isAdmin: true, name: 'xarlie' })).code, 'not_host');
});

test('sin sesión no se puede actuar ni sincronizar', async () => {
    const client = await server.connect('nadie');
    assert.equal((await act(client, { type: 'submit', words: words('x') })).code, 'no_session');
    assert.equal((await client.emitAck('unanimix:sync')).code, 'no_session');
    assert.equal((await act(client, null)).code, 'invalid');
    assert.equal((await act(client, { type: '__proto__' })).code, 'invalid');
});

// --- Ronda ------------------------------------------------------------------------------

test('todos reciben el mismo tema y las palabras ajenas no viajan antes del cierre', async () => {
    const setup = await startedRoom(3, 'hid');
    const [a, b, c] = setup.clients;

    assert.deepEqual(await act(a, { type: 'submit', words: words('secretoa') }), { ok: true });
    assert.deepEqual(await act(b, { type: 'draft', words: words('borradorb') }), { ok: true });

    const states = await Promise.all(setup.clients.map(client => state(client)));
    assert.equal(new Set(states.map(item => item.game.current.card.id)).size, 1, 'mismo tema para todos');

    const forB = JSON.stringify(states[1]);
    const forC = JSON.stringify(states[2]);
    assert.ok(!forB.includes('secretoa') && !forC.includes('secretoa'), 'nadie ve el envío de A');
    assert.ok(!JSON.stringify(states[0]).includes('borradorb'), 'nadie ve el borrador de B');
    // Tampoco en lo que se difundió durante la ronda.
    for (const client of [b, c]) {
        assert.ok(client.history.some(entry => entry.event === 'unanimix:state'), 'ha recibido difusiones');
        assert.ok(!client.history.some(entry => JSON.stringify(entry.payload ?? null).includes('secretoa')), 'ningún evento lleva el envío de A');
    }

    assert.equal(states[2].game.players.find(player => player.id === setup.sessions[0].playerId).submitted, true);
    assert.equal(states[2].game.current.submittedCount, 1);
    assert.deepEqual(states[0].game.current.my.words, words('secretoa'));
    assert.deepEqual(states[1].game.current.my.draft, words('borradorb'));
    assert.equal(states[2].game.history.length, 0);
});

test('envíos inválidos: vacíos, duplicados, largos, HTML y formas malformadas', async () => {
    const setup = await startedRoom(3, 'inv');
    const a = setup.clients[0];

    const empty = await act(a, { type: 'submit', words: ['', ...words('w').slice(1)] });
    assert.equal(empty.code, 'invalid_words');
    assert.equal(empty.errors[0].index, 0);
    assert.equal(empty.errors[0].code, 'empty');

    const duplicate = await act(a, { type: 'submit', words: ['Música', 'MUSICA', ...words('w').slice(2)] });
    assert.deepEqual(duplicate.errors.map(error => [error.index, error.code]), [[1, 'duplicate']]);

    assert.equal((await act(a, { type: 'submit', words: ['x'.repeat(30), ...words('w').slice(1)] })).errors[0].code, 'too_long');
    assert.equal((await act(a, { type: 'submit', words: ['<img src=x onerror=alert(1)>', ...words('w').slice(1)] })).code, 'invalid_words');
    assert.equal((await act(a, { type: 'submit', words: words('w').slice(0, 7) })).code, 'invalid_words');
    assert.equal((await act(a, { type: 'submit', words: 'hola' })).code, 'invalid_words');
    assert.equal((await act(a, { type: 'submit', words: [1, 2, 3, 4, 5, 6, 7, 8] })).code, 'invalid_words');
    assert.equal((await act(a, { type: 'submit', words: words('w'), padding: 'x'.repeat(5000) })).code, 'too_large');

    const snapshot = await state(a);
    assert.equal(snapshot.game.current.my.submitted, false, 'nada se ha dado por enviado');
});

test('cierre cuando todos envían: coincidencias y puntos los calcula el servidor', async () => {
    const setup = await startedRoom(3, 'all');
    const [a, b, c] = setup.clients;
    const [sa, sb] = setup.sessions;

    // Intentos de manipular: campos de puntuación y de estado se ignoran.
    assert.deepEqual(await act(a, {
        type: 'submit',
        words: ['Playa', 'Sol', 'arena', ...words('a').slice(3)],
        score: 999,
        points: 999,
        submitted: true
    }), { ok: true });
    assert.equal((await act(a, { type: 'score', points: 50 })).code, 'invalid');
    assert.equal((await act(a, { type: 'submit', words: words('z') })).code, 'already_submitted');
    assert.equal((await act(a, { type: 'draft', words: words('z') })).code, 'already_submitted');

    assert.deepEqual(await act(b, { type: 'submit', words: ['PLAYA', 'sol', ...words('b').slice(2)] }), { ok: true });
    const since = c.mark();
    assert.deepEqual(await act(c, { type: 'submit', words: ['playa', 'Árena', ...words('c').slice(2)] }), { ok: true });

    const revealed = await waitState(c, s => s.game?.phase === 'REVEAL', since);
    const round = revealed.game.history[0];
    assert.equal(round.reason, 'complete');
    assert.equal(round.groups[0].count, 3, '«playa» en grupo de 3');
    assert.equal(round.groups[0].points, 2);
    assert.equal(round.groups[0].unanimous, true);
    assert.equal(round.players[sa.playerId].total, 2 + 1 + 1, 'playa +2, sol +1, arena +1');
    assert.equal(round.players[sb.playerId].total, 3);
    assert.equal(revealed.game.players.find(player => player.id === sa.playerId).total, 4);
    assert.ok(revealed.breakEndsAt > revealed.serverNow);
});

test('cierre por tiempo: cuentan los borradores y después no se acepta nada', async () => {
    await withAnswerMs(700, async () => {
        const setup = await startedRoom(3, 'tim');
        const [a, b, c] = setup.clients;
        assert.deepEqual(await act(a, { type: 'submit', words: ['Lluvia', ...words('a').slice(1)] }), { ok: true });
        assert.deepEqual(await act(b, { type: 'draft', words: ['lluvia', '', '', '', '', '', '', ''] }), { ok: true });

        const revealed = await waitState(c, s => s.game?.phase === 'REVEAL', 0, 4000);
        const round = revealed.game.history[0];
        assert.equal(round.reason, 'timeout');
        assert.equal(round.players[setup.sessions[1].playerId].source, 'draft');
        assert.equal(round.players[setup.sessions[1].playerId].total, 1);
        assert.equal(round.players[setup.sessions[2].playerId].total, 0);

        assert.equal((await act(c, { type: 'submit', words: words('c') })).code, 'round_closed');
        assert.equal((await act(b, { type: 'draft', words: words('b') })).code, 'round_closed');
    });
});

test('reconexión: conserva plaza, borrador, envío y reloj; la ronda le espera', async () => {
    const setup = await startedRoom(3, 'rec');
    const [a, b, c] = setup.clients;
    const sc = setup.sessions[2];

    assert.deepEqual(await act(c, { type: 'draft', words: ['uno', 'dos', '', '', '', '', '', ''] }), { ok: true });
    const before = await state(c);
    c.terminate();
    await tick(150);

    // Los dos conectados envían: la ronda no se cierra sin C.
    await act(a, { type: 'submit', words: words('a') });
    await act(b, { type: 'submit', words: words('b') });
    const meanwhile = await state(a);
    assert.equal(meanwhile.game.phase, 'ANSWERING', 'no se cierra antes de tiempo');
    assert.equal(meanwhile.players.find(player => player.id === sc.playerId).connected, false);

    // Un token falso no recupera la plaza.
    const thief = await server.connect('ladron');
    const stolen = await rejoin(thief, { ...sc, resumeToken: 'f'.repeat(64) });
    assert.equal(stolen.ok, false);
    assert.equal(stolen.payload.reason, 'INVALID_SESSION');

    const back = await server.connect('rec2-back');
    const result = await rejoin(back, sc);
    assert.equal(result.ok, true);
    assert.equal(result.payload.playerId, sc.playerId);
    assert.notEqual(result.payload.resumeToken, sc.resumeToken, 'el token rota');

    const restored = await state(back);
    assert.equal(restored.game.current.deadline, before.game.current.deadline, 'mismo plazo');
    assert.deepEqual(restored.game.current.my.draft.slice(0, 2), ['uno', 'dos']);
    assert.equal(restored.me.id, sc.playerId);

    // El token antiguo ya no sirve.
    const replay = await server.connect('rec-replay');
    assert.equal((await rejoin(replay, sc)).ok, false);

    const since = back.mark();
    assert.deepEqual(await act(back, { type: 'submit', words: words('c') }), { ok: true });
    const revealed = await waitState(back, s => s.game?.phase === 'REVEAL', since);
    assert.equal(revealed.game.history.length, 1, 'una sola puntuación de la ronda');
    assert.equal(Object.keys(revealed.game.history[0].players).length, 3);

    // Tras reconectar con un envío hecho, no se puede volver a contar.
    const room = roomOf(setup);
    assert.equal(room.game.players[sc.playerId].stats.roundsSubmitted, 1);
});

test('reconectar después de enviar recupera las palabras enviadas', async () => {
    const setup = await startedRoom(3, 'res');
    const b = setup.clients[1];
    await act(b, { type: 'submit', words: words('envio') });
    b.terminate();
    await tick(100);
    const back = await server.connect('res-back');
    assert.equal((await rejoin(back, setup.sessions[1])).ok, true);
    const restored = await state(back);
    assert.equal(restored.game.current.my.submitted, true);
    assert.deepEqual(restored.game.current.my.words, words('envio'));
    assert.equal((await act(back, { type: 'submit', words: words('otra') })).code, 'already_submitted');
});

test('quien abandona deja de bloquear la ronda y conserva su marcador', async () => {
    const setup = await startedRoom(3, 'lea');
    const [a, b, c] = setup.clients;
    await act(a, { type: 'submit', words: words('a') });
    await act(b, { type: 'submit', words: words('b') });
    const since = a.mark();
    c.emit('leaveGame', { playerId: setup.sessions[2].playerId, room: 'unanimix', roomId: setup.roomId });
    const revealed = await waitState(a, s => s.game?.phase === 'REVEAL', since);
    assert.ok(revealed.game.players.find(player => player.id === setup.sessions[2].playerId).left);
});

// --- Pausa, final y revancha ------------------------------------------------------------

async function playRound(setup, lists) {
    const since = setup.clients[0].mark();
    for (let i = 0; i < setup.clients.length; i += 1) {
        const response = await act(setup.clients[i], { type: 'submit', words: lists[i] });
        assert.deepEqual(response, { ok: true });
    }
    return waitState(setup.clients[0], s => s.game?.phase === 'REVEAL' || s.phase === 'FINISHED', since);
}

test('«Listo» de todos pasa de ronda; el anfitrión puede saltar la pausa', async () => {
    const setup = await startedRoom(3, 'rdy');
    await playRound(setup, [words('a'), words('b'), words('c')]);
    const since = setup.clients[0].mark();
    for (const client of setup.clients) await act(client, { type: 'ready' });
    const next = await waitState(setup.clients[0], s => s.game?.round === 2 && s.game.phase === 'ANSWERING', since);
    assert.equal(next.game.history.length, 1);
    assert.equal((await act(setup.clients[1], { type: 'ready' })).code, 'not_now');

    await act(setup.clients[0], { type: 'close' });
    const since2 = setup.clients[1].mark();
    assert.deepEqual(await act(setup.clients[0], { type: 'next' }), { ok: true });
    await waitState(setup.clients[1], s => s.game?.round === 3, since2);
});

test('partida completa: clasificación acumulada, ganador, estadísticas y revancha sin repetir tarjetas', async () => {
    const setup = await startedRoom(3, 'fin', { rounds: 5 });
    const [a, b, c] = setup.clients;
    const [sa, sb, sc] = setup.sessions;
    const cards = [];
    let last;

    for (let round = 1; round <= 5; round += 1) {
        const snap = await state(a);
        cards.push(snap.game.current.card.id);
        // A y B coinciden siempre en una palabra; C nunca.
        last = await playRound(setup, [
            [`comun${LETTERS[round]}`, ...words(`a${LETTERS[round]}`).slice(1)],
            [`COMUN${LETTERS[round]}`, ...words(`b${LETTERS[round]}`).slice(1)],
            words(`c${LETTERS[round]}`)
        ]);
        if (round < 5) {
            const since = a.mark();
            await act(a, { type: 'next' });
            await waitState(a, s => s.game?.round === round + 1, since);
        }
    }
    assert.equal(new Set(cards).size, 5, 'ninguna tarjeta repetida');
    assert.equal(last.game.isLastRound, true);

    const since = c.mark();
    await act(a, { type: 'next' });
    const final = await waitState(c, s => s.phase === 'FINISHED', since);
    assert.equal(final.game.phase, 'FINISHED');
    assert.deepEqual([...final.game.winnerIds].sort(), [sa.playerId, sb.playerId].sort());
    const byId = Object.fromEntries(final.game.standings.map(item => [item.id, item]));
    assert.equal(byId[sa.playerId].total, 5);
    assert.equal(byId[sc.playerId].total, 0);
    assert.equal(byId[sc.playerId].place, 3);
    assert.equal(final.game.history.length, 5, 'se pueden consultar todas las rondas');
    assert.equal(final.game.summary.matches, 5);
    assert.deepEqual([...final.game.summary.bestPair.ids].sort(), [sa.playerId, sb.playerId].sort());

    // Revancha: hace falta que acepten al menos 3 (el anfitrión cuenta).
    assert.equal((await act(a, { type: 'start' })).code, 'too_few_players');
    await act(b, { type: 'rematch' });
    await act(c, { type: 'rematch' });
    const snapshot = await state(a);
    assert.ok(snapshot.players.every(player => player.rematch || player.isHost));
    assert.deepEqual(await act(a, { type: 'start' }), { ok: true });
    const again = await state(b);
    assert.equal(again.phase, 'PLAYING');
    assert.equal(again.game.round, 1);
    assert.ok(again.game.players.every(player => player.total === 0), 'marcadores a cero');
    assert.ok(!cards.includes(again.game.current.card.id), 'la revancha sigue con tarjetas nuevas');
    assert.equal(again.gamesPlayed, 1);
});

test('el anfitrión puede terminar antes: la ronda abierta se puntúa una sola vez', async () => {
    const setup = await startedRoom(3, 'end');
    const [a, b] = setup.clients;
    await act(a, { type: 'submit', words: ['gato', ...words('a').slice(1)] });
    await act(b, { type: 'draft', words: ['Gato', '', '', '', '', '', '', ''] });
    await tick(250);
    const since = b.mark();
    assert.deepEqual(await act(a, { type: 'end' }), { ok: true });
    const final = await waitState(b, s => s.phase === 'FINISHED', since);
    assert.equal(final.game.finishReason, 'host');
    assert.equal(final.game.history.length, 1);
    assert.equal(final.game.standings.find(item => item.id === setup.sessions[0].playerId).total, 1);
    assert.equal((await act(a, { type: 'end' })).code, 'not_now');
});

test('expulsar en el lobby y límite de frecuencia de mensajes', async () => {
    const setup = await setupRoom(3, 'kik');
    const [host, , target] = setup.clients;
    const since = target.mark();
    assert.deepEqual(await act(host, { type: 'kick', playerId: setup.sessions[2].playerId }), { ok: true });
    const expired = await target.waitFor('sessionExpired', () => true, { since });
    assert.equal(expired.reason, 'KICKED');
    assert.equal((await state(host)).players.length, 2);

    const responses = await Promise.all(Array.from({ length: 40 }, () => act(host, { type: 'rematch' })));
    assert.ok(responses.some(response => response.code === 'rate_limited'), 'se limita la ráfaga');
});

test('dos jugadores, cada uno en su móvil: puntúan las coincidencias y se puede terminar', async () => {
    const setup = await startedRoom(2, 'duo', { rounds: 5 });
    const a = ['playa', 'sol', 'arena', 'mar', 'toalla', 'verano', 'crema', 'ola'];
    const b = ['playa', 'sol', 'barco', 'pez', 'sal', 'viento', 'roca', 'faro'];
    const revealed = await playRound(setup, [a, b]);
    assert.equal(revealed.game.phase, 'REVEAL');
    const last = revealed.game.history.at(-1);
    assert.deepEqual(setup.sessions.map(session => last.players[session.playerId].total), [2, 2], 'playa y sol: +1 cada una por el otro jugador');
    assert.deepEqual(await act(setup.clients[0], { type: 'end' }), { ok: true });
    assert.equal((await state(setup.clients[1])).phase, 'FINISHED');
});
