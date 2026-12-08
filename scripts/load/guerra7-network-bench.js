'use strict';

/*
 * Guerra 7 — medición de tráfico Socket.IO de la campaña.
 *
 * Carga el módulo real games/guerra7.js con sockets simulados (sin red ni
 * base de datos), crea una sala de 4 jugadores, inicia la guerra, lanza un
 * ataque por jugador y mide durante BENCH_SECONDS los bytes JSON que recibe
 * cada socket, por evento, además de la CPU consumida por el proceso.
 *
 * Uso: node scripts/load/guerra7-network-bench.js [segundos]
 */

const Module = require('node:module');
const path = require('node:path');

const SECONDS = Number(process.argv[2]) > 0 ? Number(process.argv[2]) : 20;
const gamePath = path.resolve(__dirname, '../../games/guerra7.js');

const fakeUtils = {
    notifyHubRoomsChanged() {},
    setSocketGameRoom(socket, game, roomId) {
        socket.data.gameRooms ||= {};
        socket.data.gameRooms[game] = roomId || null;
    },
    getSocketGameRoom(socket, game) {
        return socket.data.gameRooms?.[game] || null;
    }
};

const fakeAuthorization = {
    isSocketAdmin() { return false; },
    canSocketCreateRoom() { return true; },
    unregisterCreatedRoom() {}
};

class FakeDatabase {
    prepare() { return { get() { return null; } }; }
}

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
    if (parent?.filename === gamePath) {
        if (request === 'better-sqlite3') return FakeDatabase;
        if (request === './utils') return fakeUtils;
        if (request === '../lib/socketAuthorization') return fakeAuthorization;
    }
    return originalLoad.call(this, request, parent, isMain);
};

const game = require(gamePath);
Module._load = originalLoad;

const stats = new Map();
let measuring = false;

function record(socketId, event, payload) {
    if (!measuring) return;
    const bytes = Buffer.byteLength(JSON.stringify([event, payload ?? null]));
    const key = `${socketId}\u0000${event}`;
    const entry = stats.get(key) || { socketId, event, count: 0, bytes: 0, max: 0 };
    entry.count++;
    entry.bytes += bytes;
    entry.max = Math.max(entry.max, bytes);
    stats.set(key, entry);
}

const io = {
    sockets: { sockets: new Map() },
    to() { return { emit() {} }; }
};

function createSocket(id) {
    const handlers = new Map();
    const emitted = [];
    const socket = {
        id,
        data: {},
        server: io,
        handlers,
        emitted,
        on(event, handler) { handlers.set(event, handler); },
        emit(event, payload) {
            emitted.push({ event, payload });
            record(id, event, payload);
        },
        join() {},
        leave() {}
    };
    io.sockets.sockets.set(id, socket);
    game.handleSocket(io, socket);
    return socket;
}

const last = (socket, event) => socket.emitted.filter(item => item.event === event).at(-1)?.payload;
const action = (socket, payload) => socket.handlers.get('guerra7_campaign_action')(payload);

async function main() {
    const players = ['p1', 'p2', 'p3', 'p4'].map(createSocket);

    game.handleJoin(players[0], 'jugadoruno', 'NEW', {});
    const roomId = last(players[0], 'joinedSuccess').roomId;

    players.slice(1).forEach((socket, index) => {
        game.handleJoin(socket, `jugador${index + 2}`, roomId, {});
    });

    for (const socket of players) action(socket, { type: 'selectClan', clanId: 'cazador' });
    action(players[0], { type: 'setSelectionMode', mode: 'random' });
    action(players[0], { type: 'startWar' });

    // Fase de asignación (5 s) hasta que la campaña está activa.
    await new Promise(resolve => setTimeout(resolve, 5300));

    // Las capitales iniciales están protegidas 3 min: se ataca cualquier
    // otra provincia adyacente que el servidor acepte.
    const state = last(players[0], 'guerra7CampaignState');
    let battles = 0;

    for (const socket of players) {
        for (const province of state.provinces) {
            const before = socket.emitted.length;
            action(socket, { type: 'attackProvince', provinceId: province.id });
            const created = socket.emitted.slice(before).some(item => item.event === 'guerra7CampaignAttackCreated');
            if (created) { battles++; break; }
        }
    }

    console.log(`Sala ${roomId}: 4 jugadores, ${battles} batallas simultáneas, ${SECONDS} s de medición.`);

    measuring = true;
    const cpuStart = process.cpuUsage();
    const wallStart = performance.now();

    // Simula el uso real: lanzamientos manuales cada 400 ms por jugador.
    const clicker = setInterval(() => {
        for (const socket of players) {
            const handler = socket.handlers.get('guerra7_campaign_battle_action');
            const battle = last(socket, 'guerra7CampaignAttackCreated');
            if (battle) {
                handler(
                    { battleId: battle.battleId, command: 'launch' },
                    response => record(socket.id, 'ACK guerra7_campaign_battle_action', response)
                );
            }
        }
    }, 400);

    // Una sincronización por jugador (equivale a volver a la pestaña).
    setTimeout(() => {
        for (const socket of players) socket.handlers.get('guerra7_campaign_sync')(() => {});
    }, (SECONDS * 1000) / 2);

    await new Promise(resolve => setTimeout(resolve, SECONDS * 1000));

    clearInterval(clicker);
    measuring = false;

    const cpu = process.cpuUsage(cpuStart);
    const wallMs = performance.now() - wallStart;

    const byEvent = new Map();
    let total = 0;

    for (const entry of stats.values()) {
        const agg = byEvent.get(entry.event) || { count: 0, bytes: 0, max: 0 };
        agg.count += entry.count;
        agg.bytes += entry.bytes;
        agg.max = Math.max(agg.max, entry.max);
        byEvent.set(entry.event, agg);
        total += entry.bytes;
    }

    const kb = bytes => (bytes / 1024).toFixed(1);
    const perPlayerPerSecond = total / players.length / (wallMs / 1000);

    console.log('\nEvento                               mensajes   total KiB   máx KiB');
    for (const [event, agg] of [...byEvent.entries()].sort((a, b) => b[1].bytes - a[1].bytes)) {
        console.log(
            `${event.padEnd(36)} ${String(agg.count).padStart(8)} ${kb(agg.bytes).padStart(11)} ${kb(agg.max).padStart(9)}`
        );
    }

    console.log(`\nTotal recibido por los 4 jugadores: ${kb(total)} KiB`);
    console.log(`Media por jugador: ${kb(perPlayerPerSecond)} KiB/s`);
    console.log(`CPU del proceso: ${((cpu.user + cpu.system) / 1000 / wallMs * 100).toFixed(1)} % de un núcleo`);

    game.forceCloseRoom(io, roomId);
    process.exit(0);
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
