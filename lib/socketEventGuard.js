'use strict';

const MAX_SOCKET_PAYLOAD_BYTES = 256 * 1024;
const SOCKET_BURST_CAPACITY = 240;
const SOCKET_EVENTS_PER_SECOND = 180;

/**
 * Creates a per-connection inbound event guard. Socket.IO invokes this before
 * dispatching an event to game handlers, so rejected packets cannot mutate a
 * game's state. A generous token bucket leaves room for high-frequency drawing.
 */
function createIncomingEventGuard({
    maxPayloadBytes = MAX_SOCKET_PAYLOAD_BYTES,
    burstCapacity = SOCKET_BURST_CAPACITY,
    eventsPerSecond = SOCKET_EVENTS_PER_SECOND,
    now = Date.now
} = {}) {
    let tokens = burstCapacity;
    let lastRefill = now();

    return (packet, next) => {
        let encoded;
        try {
            encoded = JSON.stringify(packet);
        } catch (_error) {
            return next(new Error('invalid_payload'));
        }

        if (typeof encoded !== 'string' || Buffer.byteLength(encoded, 'utf8') > maxPayloadBytes) {
            return next(new Error('payload_too_large'));
        }

        const currentTime = now();
        const elapsedSeconds = Math.max(0, currentTime - lastRefill) / 1000;
        tokens = Math.min(burstCapacity, tokens + elapsedSeconds * eventsPerSecond);
        lastRefill = currentTime;

        if (tokens < 1) return next(new Error('event_rate_limited'));
        tokens -= 1;
        return next();
    };
}

module.exports = {
    MAX_SOCKET_PAYLOAD_BYTES,
    createIncomingEventGuard
};
