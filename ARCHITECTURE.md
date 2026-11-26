# Architecture

## Runtime

The platform is a CommonJS Node application. `server.js` creates one Express HTTP server and one Socket.IO server, serves `public/`, renders EJS from `views/`, and loads game modules from `games/`. The root entry point is `npm start` (`node server.js`). The Vue 3/Vite Mus client lives in `mus-frontend/` and builds to `public/vue-mus/`.

## State and boundaries

Games use a mix of process-memory rooms, SQLite (`arcade.db`), and local JSON/text files. Most room state and timers are process-local, so a restart drops active rooms; multiple Node workers would not share game state without a Socket.IO adapter and shared state store. Several modules open their own SQLite connections and create or migrate tables while loading. Keep tests isolated from the production/local database.

The server registers 23 game modules through three historical integration shapes: `handleSocket(io, socket)`, a legacy function `(io, socket)`, or `init(io)` that registers connection hooks. `joinRoom`, `rejoin`, and `leaveGame` are generic server events, but support varies by module. New games should expose a documented, consistent room contract and keep authoritative game state on the server. Global admin handlers and selected persistent game-data modules use `lib/socketAuthorization.js` to derive permissions from a successful password verification held on the socket.

Incoming Socket.IO packets pass through `lib/socketEventGuard.js` before game handlers: Engine.IO and the per-event serialized packet limit are 256 KiB, with an independent per-connection token bucket (240 event burst, 180 events/second). This reduces oversized-payload and event-flood abuse but is not a distributed limiter, per-event schema validator, or authentication middleware.

## Current implementation note

Trivial's missing `handleJoin` export was repaired; it now validates player/room names, creates the room participant, identifies the first participant as admin, broadcasts initial state, and exposes room summaries. Its actions now reject malformed/out-of-order requests and clear delayed dice work at transitions. Orden now validates room keys, names, settings, suggestion directions, and limits rooms to 12 participants. Consejo bounds name inputs and renders them as text nodes. Lobo and Tabú now grant room admin by creator or verified socket principal, not a chosen display name. Analytics, Beber, Feedback, FIFA, Mus, Tierlist, Contexto, Torneos, and global administrative handlers use authenticated socket principals for administrative operations, with specific coverage noted in `TESTING.md`. Mus additionally checks the authenticated user against its SQLite whitelist and binds match ownership to the creating principal. Anécdotas uses a server-generated, hash-stored reconnect token that rotates after successful resume. Feedback's moderation view renders persisted content as text nodes; Torneos filters private data and enforces edit/delete permissions server-side. Null-action guards were added to Mus, Tierlist, Contexto, Fiesta, and FIFA; Contexto also validates input before external requests. Axios is declared directly and transitive packages were updated to npm's 0-vulnerability result. Shared identity/authentication and persistence abstractions remain future work; other game lifecycle behaviors need review.
