'use strict';

// Cliente Socket.IO mínimo sobre WebSocket (protocolo EIO=4) para tests de
// integración con sockets reales. Evita añadir socket.io-client como
// dependencia; reutiliza el paquete `ws` que ya instala engine.io.

const WebSocket = require('ws');

class SocketIoWsClient {
    constructor(name, url) {
        this.name = name;
        this.url = url;
        this.ws = null;
        this.history = [];
        this.waiters = [];
        this.pending = new Map();
        this.nextAck = 1;
        this.connected = false;
    }

    connect(timeoutMs = 5000) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(
                () => reject(new Error(`${this.name}: timeout de conexión`)),
                timeoutMs
            );

            this.ws = new WebSocket(this.url, { perMessageDeflate: false });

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
                    resolve(this);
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

            const [event, ...payload] = JSON.parse(rest.slice(bracket));
            const entry = { event, payload: payload[0], index: this.history.length };
            this.history.push(entry);

            for (const waiter of [...this.waiters]) {
                if (waiter.event !== event || entry.index < waiter.since) continue;
                if (!waiter.predicate(entry.payload)) continue;

                clearTimeout(waiter.timer);
                this.waiters = this.waiters.filter(item => item !== waiter);
                waiter.resolve(entry.payload);
            }
        }
    }

    emit(event, ...args) {
        if (!this.connected) throw new Error(`${this.name}: no está conectado`);
        this.ws.send('42' + JSON.stringify([event, ...args]));
    }

    emitAck(event, ...args) {
        if (!this.connected) throw new Error(`${this.name}: no está conectado`);

        const id = String(this.nextAck++);

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`${this.name}: timeout esperando ACK de ${event}`));
            }, 5000);

            this.pending.set(id, { resolve, reject, timer });
            this.ws.send('42' + id + JSON.stringify([event, ...args]));
        });
    }

    // Posición actual del historial: permite esperar solo eventos posteriores.
    mark() {
        return this.history.length;
    }

    waitFor(event, predicate = () => true, { since = 0, timeoutMs = 5000 } = {}) {
        const previous = this.history.find(item =>
            item.index >= since && item.event === event && predicate(item.payload)
        );

        if (previous) return Promise.resolve(previous.payload);

        return new Promise((resolve, reject) => {
            const waiter = { event, predicate, since, resolve, reject, timer: null };

            waiter.timer = setTimeout(() => {
                this.waiters = this.waiters.filter(item => item !== waiter);
                reject(new Error(`${this.name}: timeout esperando ${event}`));
            }, timeoutMs);

            this.waiters.push(waiter);
        });
    }

    eventsSince(since, event) {
        return this.history
            .filter(item => item.index >= since && (!event || item.event === event))
            .map(item => item.payload);
    }

    // Cierre limpio del transporte: el servidor detecta la desconexión al momento.
    close() {
        this.connected = false;
        this.ws?.close();
    }

    // Corte abrupto (como un móvil que pierde la red).
    terminate() {
        this.connected = false;
        this.ws?.terminate();
    }
}

module.exports = SocketIoWsClient;
