'use strict';

// Servidor Socket.IO real para los tests de SUBASTAX. Carga games/subastax.js
// sobre una SQLite temporal (nunca arcade.db) y replica el reparto de
// joinRoom / rejoin / leaveGame de server.js.

process.env.SUBASTAX_HOST_GRACE_MS ||= '300';
process.env.SUBASTAX_MAX_ROOMS ||= '100';
// Los tests encadenan acciones a velocidad de máquina.
process.env.SUBASTAX_RATE_BURST ||= '60';

const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const NativeDatabase = require('better-sqlite3');
const { Server } = require('socket.io');

const loadGameIsolated = require('./loadGameIsolated');
const SocketIoWsClient = require('./socketIoWsClient');
const { markSocketAuthenticated } = require('../../lib/socketAuthorization');

assert.notEqual(
    path.resolve(loadGameIsolated.databasePath),
    path.resolve(__dirname, '..', '..', 'arcade.db'),
    'Los tests nunca deben utilizar la base de datos de producción'
);

const seedDb = new NativeDatabase(loadGameIsolated.databasePath);
seedDb.exec(`
    CREATE TABLE IF NOT EXISTS users (username TEXT, account_id TEXT);
    INSERT INTO users (username, account_id)
    SELECT 'alicia', 'acc-alicia' WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'alicia');
`);
seedDb.close();

delete require.cache[require.resolve('../../games/subastax')];
delete require.cache[require.resolve('../../lib/activityRewards')];
const game = loadGameIsolated('subastax');

async function startSubastaxServer() {
    const httpServer = http.createServer();
    const io = new Server(httpServer, { pingTimeout: 60000, pingInterval: 25000 });
    game.init(io);

    io.on('connection', socket => {
        socket.on('testLogin', username => markSocketAuthenticated(socket, username, true));
        socket.on('joinRoom', data => game.handleJoin(socket, data.name, data.roomId, data));
        socket.on('rejoin', data => game.handleRejoin(socket, data.savedId, data.savedRoomId, data));
        socket.on('leaveGame', data => game.handleLeave(data.playerId, data.roomId, io));
        game.handleSocket(io, socket);
    });

    await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
    const url = `ws://127.0.0.1:${httpServer.address().port}/socket.io/?EIO=4&transport=websocket`;
    const clients = [];

    return {
        game,
        io,
        async connect(name) {
            const client = new SocketIoWsClient(name, url);
            clients.push(client);
            await client.connect();
            return client;
        },
        async close() {
            for (const client of clients) client.terminate();
            for (const room of game.getRooms()) game.forceCloseRoom(io, room.id);
            io.close();
            await new Promise(resolve => httpServer.close(resolve));
        }
    };
}

const tick = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms));

async function join(client, name, roomId = 'NEW') {
    const since = client.mark();
    client.emit('joinRoom', { name, room: 'subastax', roomId });
    return Promise.race([
        client.waitFor('joinedSuccess', () => true, { since }),
        client.waitFor('joinError', () => true, { since }).then(message => {
            const error = new Error(`${client.name}: joinError ${message}`);
            error.joinError = message;
            throw error;
        })
    ]);
}

async function joinError(client, name, roomId) {
    try {
        await join(client, name, roomId);
    } catch (error) {
        if (error.joinError) return error.joinError;
        throw error;
    }
    throw new Error(`${client.name}: debía rechazarse la entrada`);
}

async function rejoin(client, session) {
    const since = client.mark();
    client.emit('rejoin', {
        savedId: session.playerId,
        savedRoom: 'subastax',
        savedRoomId: session.roomId,
        resumeToken: session.resumeToken
    });
    return Promise.race([
        client.waitFor('joinedSuccess', () => true, { since }).then(payload => ({ ok: true, payload })),
        client.waitFor('sessionExpired', () => true, { since }).then(payload => ({ ok: false, payload }))
    ]);
}

function act(client, payload) {
    return client.emitAck('subastax:action', payload);
}

// Estado generado después de la petición (una difusión anterior que llegue
// tarde no cuenta).
async function state(client) {
    const since = client.mark();
    const requestedAt = Date.now();
    const ack = await client.emitAck('subastax:sync');
    if (!ack?.ok) return null;
    return client.waitFor('subastax:state', payload => payload.serverNow >= requestedAt, { since });
}

// Espera un estado que cumpla la condición (posterior a `since`).
function waitState(client, predicate, since = 0, timeoutMs = 5000) {
    return client.waitFor('subastax:state', predicate, { since, timeoutMs });
}

module.exports = {
    startSubastaxServer,
    tick,
    join,
    joinError,
    rejoin,
    act,
    state,
    waitState,
    databasePath: loadGameIsolated.databasePath
};
