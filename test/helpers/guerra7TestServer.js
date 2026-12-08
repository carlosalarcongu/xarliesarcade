'use strict';

// Servidor Socket.IO real para tests de integración de Guerra 7.
// Carga games/guerra7.js sobre una SQLite temporal (nunca arcade.db) y
// replica el reparto de joinRoom / rejoin de server.js.
//
// Las variables de entorno se fijan aquí, antes de cargar el módulo, para
// que todos los tests compartan los mismos tiempos aunque se ejecuten en
// un único proceso (scripts/run-all-tests.js).

process.env.GUERRA7_LOBBY_GRACE_MS ||= '300';
process.env.GUERRA7_ALLOCATION_MS ||= '50';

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

// Cuentas registradas de prueba en la BD temporal.
const seedDb = new NativeDatabase(loadGameIsolated.databasePath);
seedDb.exec(`
    CREATE TABLE IF NOT EXISTS users (username TEXT, account_id TEXT);
    INSERT INTO users (username, account_id)
    SELECT 'alicia', 'acc-alicia' WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'alicia');
    INSERT INTO users (username, account_id)
    SELECT 'bruno', 'acc-bruno' WHERE NOT EXISTS (SELECT 1 FROM users WHERE username = 'bruno');
`);
seedDb.close();

// Instancia propia del módulo: otros tests cargan games/guerra7.js con
// dependencias simuladas y, en un único proceso, compartirían salas.
delete require.cache[require.resolve('../../games/guerra7')];
// activityRewards también: si otro test ya lo cargó, apuntaría a arcade.db.
delete require.cache[require.resolve('../../lib/activityRewards')];
const game = loadGameIsolated('guerra7');

async function startGuerra7Server() {
    const httpServer = http.createServer();

    // pingTimeout alto: un socket "muerto" que no se cierra sigue figurando
    // como conectado, igual que un móvil antes de que expire el ping.
    const io = new Server(httpServer, { pingTimeout: 60000, pingInterval: 25000 });

    io.on('connection', socket => {
        // Equivalente a initSession en server.js (verificación ya superada).
        socket.on('testLogin', username => {
            markSocketAuthenticated(socket, username, true);
        });

        socket.on('joinRoom', data => {
            game.handleJoin(socket, data.name, data.roomId, data);
        });

        socket.on('rejoin', data => {
            game.handleRejoin(socket, data.savedId, data.savedRoomId, data);
        });

        game.handleSocket(io, socket);
    });

    await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));

    const url = `ws://127.0.0.1:${httpServer.address().port}/socket.io/?EIO=4&transport=websocket`;
    const clients = [];

    return {
        game,
        io,
        url,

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
    client.emit('joinRoom', { name, room: 'guerra7', roomId });

    return Promise.race([
        client.waitFor('joinedSuccess', () => true, { since }),
        client.waitFor('joinError', () => true, { since }).then(message => {
            throw new Error(`${client.name}: joinError ${message}`);
        })
    ]);
}

async function rejoin(client, session) {
    const since = client.mark();

    client.emit('rejoin', {
        savedId: session.playerId,
        savedRoom: 'guerra7',
        savedRoomId: session.roomId,
        resumeToken: session.resumeToken
    });

    return Promise.race([
        client.waitFor('joinedSuccess', () => true, { since })
            .then(payload => ({ ok: true, payload })),
        client.waitFor('sessionExpired', () => true, { since })
            .then(payload => ({ ok: false, payload }))
    ]);
}

async function syncState(client) {
    const since = client.mark();
    const ack = await client.emitAck('guerra7_campaign_sync');
    if (!ack?.ok) return { ack, state: null };
    const state = await client.waitFor('guerra7CampaignState', () => true, { since });
    return { ack, state };
}

function action(client, payload) {
    client.emit('guerra7_campaign_action', payload);
}

module.exports = {
    startGuerra7Server,
    tick,
    join,
    rejoin,
    syncState,
    action
};
