/*
 * Live Hub E2E:
 * clientes Socket.IO reales mediante WebSocket.
 *
 * Requiere un servidor aislado previamente iniciado.
 * No arrancar contra producción.
 *
 * LIVEHUB_E2E_URL permite configurar la URL del servidor.
 */
'use strict';

const assert = require('node:assert/strict');
const WebSocket = require('ws');

const URL = process.env.LIVEHUB_E2E_URL || 'ws://127.0.0.1:43187/socket.io/?EIO=4&transport=websocket';

const TOKENS = {
    admin: process.env.LIVEHUB_E2E_ADMIN_TOKEN || 'livehub-e2e-admin-token-2026',
    host: process.env.LIVEHUB_E2E_HOST_TOKEN || 'livehub-e2e-host-token-2026',
    viewer: process.env.LIVEHUB_E2E_VIEWER_TOKEN || 'livehub-e2e-viewer-token-2026'
};

class SocketIoClient {
    constructor(name) {
        this.name = name;
        this.ws = null;
        this.history = [];
        this.waiters = [];
        this.pending = new Map();
        this.nextAck = 1;
        this.connected = false;
    }

    connect() {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(
                () => reject(new Error(`${this.name}: timeout de conexión`)),
                8000
            );

            this.ws = new WebSocket(URL, {
                perMessageDeflate: false
            });

            this.ws.on('error', error => {
                clearTimeout(timer);
                reject(error);
            });

            this.ws.on('close', () => {
                this.connected = false;
            });

            this.ws.on('message', raw => {
                this.handleFrame(raw.toString(), () => {
                    clearTimeout(timer);
                    resolve();
                });
            });
        });
    }

    handleFrame(frame, onConnected) {
        if (frame.startsWith('0')) {
            this.ws.send('40');
            return;
        }

        if (frame.startsWith('2')) {
            this.ws.send('3' + frame.slice(1));
            return;
        }

        if (frame.startsWith('40')) {
            this.connected = true;
            onConnected();
            return;
        }

        if (frame.startsWith('41')) {
            throw new Error(`${this.name}: namespace desconectado`);
        }

        if (frame.startsWith('43')) {
            const rest = frame.slice(2);
            const bracket = rest.indexOf('[');
            if (bracket < 0) return;

            const id = rest.slice(0, bracket);
            const args = JSON.parse(rest.slice(bracket));

            const pending = this.pending.get(id);
            if (!pending) return;

            clearTimeout(pending.timer);
            this.pending.delete(id);
            pending.resolve(args.length === 1 ? args[0] : args);
            return;
        }

        if (frame.startsWith('42')) {
            const rest = frame.slice(2);
            const bracket = rest.indexOf('[');
            if (bracket < 0) return;

            const packetId = rest.slice(0, bracket);
            const args = JSON.parse(rest.slice(bracket));
            const [event, ...payload] = args;

            const entry = {
                event,
                payload: payload[0],
                args
            };

            this.history.push(entry);

            for (const waiter of [...this.waiters]) {
                if (waiter.event !== event) continue;

                try {
                    if (!waiter.predicate(entry.payload)) continue;
                    clearTimeout(waiter.timer);
                    this.waiters = this.waiters.filter(x => x !== waiter);
                    waiter.resolve(entry.payload);
                } catch (error) {
                    clearTimeout(waiter.timer);
                    this.waiters = this.waiters.filter(x => x !== waiter);
                    waiter.reject(error);
                }
            }

            return;
        }

        if (frame.startsWith('44')) {
            throw new Error(`${this.name}: error Socket.IO ${frame}`);
        }

        if (frame.startsWith('1')) {
            this.connected = false;
        }
    }

    emit(event, ...args) {
        assert.ok(this.connected, `${this.name}: no está conectado`);
        this.ws.send('42' + JSON.stringify([event, ...args]));
    }

    emitAck(event, ...args) {
        assert.ok(this.connected, `${this.name}: no está conectado`);

        const id = String(this.nextAck++);

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`${this.name}: timeout esperando ACK de ${event}`));
            }, 8000);

            this.pending.set(id, { resolve, reject, timer });
            this.ws.send('42' + id + JSON.stringify([event, ...args]));
        });
    }

    waitFor(event, predicate = () => true, timeoutMs = 8000) {
        const previous = this.history.find(item =>
            item.event === event && predicate(item.payload)
        );

        if (previous) return Promise.resolve(previous.payload);

        return new Promise((resolve, reject) => {
            const waiter = {
                event,
                predicate,
                resolve,
                reject,
                timer: setTimeout(() => {
                    this.waiters = this.waiters.filter(x => x !== waiter);
                    reject(new Error(`${this.name}: no recibió ${event}`));
                }, timeoutMs)
            };

            this.waiters.push(waiter);
        });
    }

    close() {
        for (const pending of this.pending.values()) {
            clearTimeout(pending.timer);
            pending.reject(new Error(`${this.name}: cliente cerrado`));
        }
        this.pending.clear();

        for (const waiter of this.waiters) {
            clearTimeout(waiter.timer);
            waiter.reject(new Error(`${this.name}: cliente cerrado`));
        }
        this.waiters = [];

        if (this.ws && this.ws.readyState < WebSocket.CLOSING) {
            this.ws.close();
        }
    }
}

async function main() {
    const clients = {
        admin: new SocketIoClient('Administrador'),
        host: new SocketIoClient('Anfitrión'),
        viewer: new SocketIoClient('Visitante')
    };

    let roomId = null;

    try {
        // 1. Conectar tres clientes Socket.IO por WebSocket.
        await Promise.all(Object.values(clients).map(client => client.connect()));
        console.log('OK: tres clientes conectados por WebSocket');

        // 2. Autenticarse mediante las sesiones de la SQLite aislada.
        for (const role of ['admin', 'host', 'viewer']) {
            const result = await clients[role].emitAck(
                'initSession',
                TOKENS[role]
            );

            assert.equal(
                result.success,
                true,
                `${role}: initSession debería autenticar`
            );
        }

        console.log('OK: tres sesiones autenticadas');

        // 3. Verificar que el visitante no tiene autorización administrativa.
        const deniedStatus = await clients.viewer.emitAck(
            'admin:getLiveStatus',
            {}
        );

        assert.equal(deniedStatus.success, false);
        assert.match(deniedStatus.error, /Acceso denegado/i);

        console.log('OK: el visitante no puede consultar el estado administrativo');

        // 4. Crear una sala Lobo desde el anfitrión.
        const hostJoinedPromise = clients.host.waitFor(
            'joinedSuccess',
            payload => payload && payload.room === 'lobo'
        );

        clients.host.emit('joinRoom', {
            name: 'E2E Host',
            room: 'lobo',
            roomId: 'NEW'
        });

        const hostJoined = await hostJoinedPromise;
        roomId = hostJoined.roomId;

        assert.ok(roomId, 'El servidor debe proporcionar el identificador de sala');

        console.log(`OK: sala creada (${roomId})`);

        // 5. El visitante entra en la sala creada.
        const viewerJoinedPromise = clients.viewer.waitFor(
            'joinedSuccess',
            payload => payload &&
                payload.room === 'lobo' &&
                payload.roomId === roomId
        );

        clients.viewer.emit('joinRoom', {
            name: 'E2E Viewer',
            room: 'lobo',
            roomId
        });

        await viewerJoinedPromise;
        console.log('OK: segundo jugador dentro de la sala');

        // 6. El estado administrativo confirma la sala activa.
        let status = await clients.admin.emitAck(
            'admin:getLiveStatus',
            { sessionToken: TOKENS.admin }
        );

        assert.equal(status.success, true);
        assert.ok(
            status.rooms.some(room =>
                room.game === 'lobo' && room.id === roomId
            ),
            'La sala debe aparecer en el Hub'
        );

        // 7. El visitante intenta cerrar la sala.
        const deniedClose = await clients.viewer.emitAck(
            'admin:closeRoom',
            {
                game: 'lobo',
                roomId,
                sessionToken: TOKENS.viewer
            }
        );

        assert.equal(deniedClose.success, false);
        assert.match(deniedClose.error, /Acceso denegado/i);

        status = await clients.admin.emitAck(
            'admin:getLiveStatus',
            { sessionToken: TOKENS.admin }
        );

        assert.ok(
            status.rooms.some(room =>
                room.game === 'lobo' && room.id === roomId
            ),
            'La sala debe continuar abierta después del intento no autorizado'
        );

        console.log('OK: el servidor rechaza el cierre del visitante');

        // 8. Preparar las notificaciones antes del cierre.
        const hostClosed = clients.host.waitFor(
            'roomClosedByAdmin',
            payload => payload?.game === 'lobo' && payload?.roomId === roomId
        );

        const viewerClosed = clients.viewer.waitFor(
            'roomClosedByAdmin',
            payload => payload?.game === 'lobo' && payload?.roomId === roomId
        );

        const hubUpdated = clients.viewer.waitFor(
            'hubRoomsUpdate',
            rooms => Array.isArray(rooms) &&
                !rooms.some(room => room.game === 'lobo' && room.id === roomId)
        );

        // 9. El administrador cierra la sala mediante el handler real.
        const closed = await clients.admin.emitAck(
            'admin:closeRoom',
            {
                game: 'lobo',
                roomId,
                sessionToken: TOKENS.admin
            }
        );

        assert.equal(closed.success, true);
        assert.equal(closed.game, 'lobo');
        assert.equal(closed.roomId, roomId);

        await Promise.all([hostClosed, viewerClosed, hubUpdated]);

        console.log('OK: ambos jugadores reciben roomClosedByAdmin');
        console.log('OK: el Hub recibe la lista sin la sala');

        // 10. Confirmar que ambos sockets han regresado al Hub.
        status = await clients.admin.emitAck(
            'admin:getLiveStatus',
            { sessionToken: TOKENS.admin }
        );

        assert.equal(status.success, true);
        assert.ok(
            !status.rooms.some(room =>
                room.game === 'lobo' && room.id === roomId
            ),
            'La sala cerrada no debe reaparecer'
        );

        for (const username of ['livehub_test_host', 'livehub_test_viewer']) {
            const user = status.users.find(item => item.username === username);

            assert.ok(user, `${username}: debe seguir conectado`);
            assert.equal(user.screen, 'hubScreen');
            assert.equal(user.room, null);
            assert.equal(user.roomId, null);
        }

        console.log('OK: ambos sockets figuran en el Hub sin sala activa');

        console.log('\nassertado');
    } finally {
        for (const client of Object.values(clients)) {
            client.close();
        }
    }
}

main().catch(error => {
    console.error('\nNO ASSERTADO:', error.stack || error.message);
    process.exitCode = 1;
});
