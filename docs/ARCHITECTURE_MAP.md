# Architecture Map

## Scope and repository shape

The application is a single Node.js process. Express serves one EJS-rendered arcade hub and static files; Socket.IO carries both hub/admin actions and game actions. Most game state is process-local memory, while selected game/catalog/admin data is stored in SQLite, JSON files, or external services. The Mus standalone Vue build is generated under `public/vue-mus/`.

Primary locations: `server.js`, `games/`, `lib/`, `views/`, `views/games/`, `views/partials/`, `public/js/`, `public/css/`, `public/iso-itil/`, `mus-frontend/`, `test/`, and `scripts/`.

## Registered games

`server.js` registers 23 modules in `gamesModules` (server.js lines 59–83). The registry key is the canonical game identifier used by hub room listing and generic dispatch.

| Registry key | Main implementation | Supporting files / UI |
| --- | --- | --- |
| impostor | `games/impostor.js` | `public/js/impostor.js`, `views/games/impostor.ejs` |
| lobo | `games/lobo.js` | `public/js/lobo.js`, `views/games/lobo.ejs` |
| anecdotas | `games/anecdotas.js` | `public/js/anecdotas.js`, `views/games/anecdotas.ejs` |
| elmas | `games/elmas.js` | `public/js/elmas.js`, `views/games/elmas.ejs` |
| tabu | `games/tabu.js` | `public/js/tabu.js`, `views/games/tabu.ejs` |
| pinturilloImp | `games/pinturilloImp.js` | `public/js/pinturilloImp.js`, `views/games/pinturillo.ejs` |
| mus | `games/mus.js` | legacy `public/js/mus.js`; newer shell `public/js/mus-vue.js`; Vue source `mus-frontend/src/`; served bundle `public/vue-mus/`; `views/games/mus.ejs` |
| cifrasyletras | `games/cifrasyletras.js` | `public/js/cifrasyletras.js`, `views/games/cyl.ejs` |
| give | `games/give.js` | `public/js/give.js`, `views/games/give.ejs`; implementation exports a `(io,socket)` handler function |
| orden | `games/orden.js` | `public/js/orden.js`, `views/games/orden.ejs` |
| contexto | `games/contexto.js` | `public/js/contexto.js`, `views/games/contexto.ejs`, `ranking_contexto.json` |
| consejo | `games/consejo.js` | `public/js/consejo.js`, `views/games/consejo.ejs` |
| fiesta | `games/fiesta.js` + `games/fiesta_data.js` | `public/js/fiesta.js`, `views/games/fiesta.ejs` |
| trivial | `games/trivial.js` + `games/trivial_data.js` | `public/js/trivial.js`, `views/games/trivial.ejs` |
| fifa | `games/fifa.js` | `public/js/fifa.js`, `views/games/fifa.ejs` |
| torres | `games/torres.js` | `public/js/torres.js`, `views/games/torres.ejs` |
| darkstories | `games/darkstories.js` | `public/js/darkstories.js`, `views/games/darkstories.ejs`; SQLite catalog initialization in `init()` |
| beber | `games/beber.js` | `public/js/beber.js`, `views/games/beber.ejs`; Minecraft RCON integration |
| analytics | `games/analytics.js` | `public/js/analytics.js`, `views/games/analytics.ejs` |
| tierlist | `games/tierlist.js` | `public/js/tierlist.js`, `views/games/tierlist.ejs` |
| feedback | `games/feedback.js` | `public/js/feedback.js`, `views/games/feedback.ejs` |
| torneos | `games/torneos.js` | `public/js/torneos.js`, `views/games/torneos.ejs` |
| isoItilChallenge | `games/isoItilChallenge.js` + `games/isoItilQuestions.js` | standalone `public/iso-itil/{index.html,app.js,style.css}`; not an EJS fragment |

The hub view `views/index.ejs` includes the EJS fragment for the games except ISO ITIL, and `views/partials/scripts.ejs` loads the corresponding legacy client scripts. `games/utils.js` and `lib/socketAuthorization.js` / `lib/socketEventGuard.js` are shared helpers, not registered games.

## Server and Socket.IO lifecycle

1. `server.js` loads dotenv, creates Express, an HTTP server, and `new Server(server, { maxHttpBufferSize })` (lines 1–17). It configures EJS and static `public/` hosting.
2. The server opens `arcade.db` and creates core tables at startup (lines 28–33). It also creates/reads `pending_requests.json` and `announcements.json` (lines 35–56).
3. Game modules are required into the registry and any `init(io)` hook runs once at startup (lines 59–89). Modules with `handleSocket(io,socket)` are called for each connection. Legacy modules exported as functions are invoked as `(io,socket)` (connection setup around lines 385–390).
4. Every connection gets `createIncomingEventGuard()` installed with `socket.use()`. The guard enforces serialized packet size and rate limits and rejects unserializable payloads (`lib/socketEventGuard.js`; server.js lines 91–98). Socket errors outside the guard's known errors are logged.
5. Shared server handlers cover authentication/session management, admin database operations, announcements, auth requests and Mus whitelist, hub room discovery, and generic room join/rejoin/leave (`server.js` connection block, lines 102 onward and 395–445).
6. `requestHubRooms` calls each module's optional `getRooms()` and emits aggregate metadata. Generic join/rejoin/leave dispatches through module methods. Legacy fallback branches explicitly support only lobo, anecdotas, elmas, and pinturilloImp (server.js lines 409–445).

## Room, player, and state model

Room games generally keep a module-scoped `rooms` object or `Map`, associate player records with Socket.IO IDs, join sockets to namespaced rooms, and broadcast updates with `io.to(roomName).emit(...)`. Namespaces vary (`impostor_`, `lobo_`, `tabu_`, etc.); game-specific action handlers own the state transition rules. `games/isoItilChallenge.js` is more isolated: it exposes an engine factory, stores matches in Maps, uses host/player resume tokens, deadlines and explicit phases, and registers its own connection handler in `init()`.

The room module API is not uniform. Several modules expose `handleJoin`, `handleRejoin`, `handleLeave`, and `getRooms`; some only expose socket actions; some `getRooms()` return `[]`; and `trivial` uses a direct `handleJoin(socket,name,roomId)` signature. Some room games register `disconnect` within their per-socket handler and mark players disconnected for later reconnect; explicit `rejoin` routes exist at the server level for only the modules with those APIs. Reconnect tokens and stale-socket protections are implemented selectively, with stronger examples in `anecdotas` and ISO ITIL.

Persistent state is shared through SQLite connections opened by game modules including `impostor`, `mus`, `cifrasyletras`/other data-backed games, `beber`, `torneos`, `feedback`, `analytics`, `darkstories`, `fifa`, `tabu`, `tierlist`, `pinturilloImp`, and others. Contexto persists its ranking to JSON. Give also calls an external Minecraft RCON service. These operations are distinct from transient room state.

## Shared infrastructure vs game-specific behavior

Shared infrastructure includes Express/EJS serving, Socket.IO setup and inbound guard, verified socket principal authorization (`lib/socketAuthorization.js`), core database/session/admin handlers, room discovery and generic dispatch. Game-specific code owns event names, action schemas, room state, player roles, timers, game rules, broadcast payloads, and game persistence. Client rendering is largely game-specific vanilla JavaScript; Mus has both a legacy client and a Vue app.

## Findings needing follow-up

- The room lifecycle contract is inconsistent and fallback dispatch is hard-coded: `server.js:409–445`; `trivial` lacks the generic `handleJoin` signature (`games/trivial.js:69,310`). This creates uneven room listing, join/rejoin, and leave support.
- The server and several game modules open the production-named `arcade.db` on import/startup (`server.js:28–33`; for example `games/mus.js:3–4`). This coupling complicates isolated tests and deployments.
- Socket state is in-memory in room modules while durable game data is in SQLite/JSON; restart recovery for active rooms is not supplied by the shared layer.
- There is an alternate legacy Mus client plus a separate Vue source and generated artifact (`public/js/mus.js`, `public/js/mus-vue.js`, `mus-frontend/`, `public/vue-mus/`), so protocol and styling drift are possible.
- EJS screens load a long list of global scripts from `views/partials/scripts.ejs`; game markup and styling live in separate per-game files, with shared CSS in `public/css/style.css` and an additive `modernization.css`.
