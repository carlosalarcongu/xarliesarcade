# Socket.IO Protocol

## Current shape

The application uses one default Socket.IO namespace. Game clients emit game-specific events and receive game-specific updates. The server currently supports generic `joinRoom`, `rejoin`, `leaveGame`, and `requestHubRooms` events, but module support and event registration patterns vary. There is no global authentication middleware, shared event schema, or cross-process adapter configured.

| Game | Main client event(s) |
|---|---|
| Impostor | `impostor_action` |
| Lobo | `lobo_action` |
| Anécdotas | `anecdotas_action` |
| El MÁS | `elmas_action` |
| Tabú | `tabu_action` |
| Falso Artista | `pintuImp_action` |
| Mus | `mus_action`, `mus_deleteTournamentPDF` |
| Cifras y Letras | `cyl_action` |
| Give XP | `requestItem` |
| Orden | `orden_action` |
| Contexto | `contexto_action` |
| Consejo | `consejo_action` |
| Fiesta | `fiesta_action` |
| Trivial | `trivial_action` |
| FIFA | `fifa_action` |
| Torres | `torres_action` |
| Dark Stories | `darkstories_requestCatalog` |
| Bebidas | `beber_*` |
| Analytics | `registerVisit`, `registerRoomVisit`, `analytics_*` |
| Tierlist | `tierlist_action` |
| Feedback | `getCategories`, `getFeedback`, `sendFeedback`, `editFeedback`, `deleteFeedback` |
| Torneos | `torneos_*` |
| ISO & ITIL Challenge | `iso:host:*`, `iso:player:*`, `iso:resume` |

## Safety and implementation guidance

Treat payloads as untrusted. Each connected socket now has a `socket.use()` guard installed before event handlers dispatch: serialized inbound packets are limited to 256 KiB and each connection has a token bucket of 240 events burst / 180 events per second. Engine.IO also rejects transport messages over 256 KiB. The limit leaves headroom for the drawing client's frequent small point events; inbound binary/image uploads are not part of current game clients. Rejected packets never reach game handlers. This is a per-process, per-connection abuse control, not an authentication system or a distributed rate limit.

Global administrative handlers and Analytics, Beber, Feedback, FIFA, Mus, Tierlist, and Torneos data-management actions use a principal stored on the socket after successful verification, with game-specific ownership/whitelist rules. Room-host actions use server-side room state in the modules covered by tests. Anécdotas issues a server-generated one-time reconnect token, stores only its hash in memory, rotates it on successful `rejoin`, and accepts it only for a disconnected player; actions also bind to that player's current socket. Other games still need their own reconnect review. The legacy password/session model remains a risk; global authentication middleware, common schemas, and cross-process adapters are not implemented. Keep room IDs scoped to a game, make transitions idempotent, and clear timers/listeners when rooms end. Current modules do not yet meet these recommendations consistently. Do not claim reconnection, authorization, payload-abuse, or concurrency support without tests for the particular game.

Impostor's public `updateState` contains only the current turn identifier; role assignments and the secret word are delivered via `privateRole` to each player's socket. This secrecy boundary has an isolated start-game regression test.

Tabú sends `updateTabuState` individually: the describer and opposing team receive the card, while active-team guessers receive a null card. Timer ticks remain room-wide.

The `npm run load:iso-smoke` tool exercises the ISO engine with in-memory fake sockets. It intentionally excludes transport and network behavior; use a separate isolated Socket.IO server/client load test before making platform capacity claims.
