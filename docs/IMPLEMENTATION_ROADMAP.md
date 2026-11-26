# Implementation Roadmap

This roadmap is ordered by the requested priorities. Each item includes repository evidence and a concrete next step. Audit findings are based on source inspection and the test/build runs listed in `TEST_COVERAGE_AUDIT.md`; front-end observations are static and have not been visually verified in a browser.

## P0 — Critical bugs and security

1. **Repair and re-run the failing Pinturillo test.** `test/pinturilloImp.test.js:103–123` references `observerIdentity` without defining it in that test, producing the only failure in `npm test` (151/152 pass). Correct the setup/assertion and ensure the intended history/chat regression executes.
2. **Validate admin database operation shape and table/column allowlists.** `server.js:102–160` checks that the socket is admin and sanitizes table/column identifiers, but then dereferences fields such as `data.table` / `data.pkColumn` without consistently validating type/existence. `select_all`, `delete_row`, `drop_table`, and free SQL commands offer high-impact privileged operations. Add strict schemas, explicit allowlists, operation-specific authorization, and audit logging; retain parameters for values.
3. **Review authentication and session lifecycle as one boundary.** `server.js:171–358` contains session/auth request and admin paths; the tests validate helper principal behavior (`test/socketAuthorization.test.js`) but do not start the server and drive the full handshake/session flow. Add server-level tests for invalid sessions, token reuse/expiry, privilege changes, and all admin events.
4. **Audit input validation and resource limits for every game event.** The global guard (`lib/socketEventGuard.js`) caps serialized event packets/rate but does not replace semantic checks. Contract tests cover malformed action shapes for only the `actionEvents` list in `test/gameModule.contract.test.js:55–100`; non-action handlers, nested collection bounds, timer churn, and authorization per action need explicit review.

## P1 — Socket.IO reliability

1. **Define one game module lifecycle contract.** Shared dispatch is mixed between module APIs and special-case fallbacks (`server.js:395–445`); `trivial`'s join signature differs (`games/trivial.js:69,310`), while several modules have no `getRooms()` or rejoin support. Standardize `init`, `handleSocket`, `handleJoin`, `handleRejoin`, `handleLeave`, `getRooms`, and cleanup, then derive all dispatch from that contract.
2. **Centralize room and player lifecycle.** Room names and disconnected-player handling are repeated across game files (examples: `games/impostor.js:370–466`, `games/tabu.js:383–472`, `games/torres.js:288–383`). Add shared helpers for identity binding, room membership, stale socket replacement, leave/cleanup, and broadcasts while leaving rules game-specific.
3. **Make reconnection policy explicit and consistent.** Anécdotas and ISO ITIL have token based resume tests (`test/anecdotas.test.js`, `test/isoItilChallenge.test.js`); many other games use saved player IDs or simplified `handleRejoin` paths. Require unguessable rotating credentials, invalidate replaced sockets, and test disconnect/rejoin/leave races.
4. **Add transport-level multi-client tests.** All inspected Socket.IO behavior tests use fake socket interfaces; there is no `socket.io-client` or server startup test. Add integration tests over ephemeral ports for room delivery isolation, join/leave, broadcast privacy, disconnect timing, reconnection, payload guard, and concurrent players.
5. **Separate process startup from persistent data initialization.** `server.js:28–56` opens/creates SQLite and JSON files during module startup; many `games/*.js` open `arcade.db` at require time. Inject storage/config and make server construction testable without touching the production database.

## P2 — Test coverage across all games

1. **Add one behavioral suite per registered game.** `server.js:59–83` registers 23 modules; Fiesta is contract-only, while Elmas, Cifras y Letras, and Torres have primarily shared authorization tests. Partial functional coverage also applies to Give, Analytics, Tierlist, FIFA, Feedback, Beber and Contexto. Create deterministic tests for each game’s normal game path, validation, roles/privacy, persistence behavior, and cleanup.
2. **Enforce test/registry parity.** The registry has 23 entries; `scripts/run-game-tests.js:8–12` and `test/gameModule.contract.test.js:45–54` each maintain separate lists, and the contract suite omits ISO ITIL. Generate validation from the server registry or add a parity test, and remove duplicated game lists.
3. **Expand concurrency and regression coverage.** Current multi-player logic tests are selective (notably Trivial and ISO ITIL); add two-room isolation, simultaneous action ordering, double submissions, stale socket, and race scenarios to every room game. Use deterministic random/time injection where possible.
4. **Report coverage and test layers honestly.** `package.json` has no coverage script. Add coverage instrumentation and distinguish unit, integration, browser, and load checks; keep DB tests on disposable temporary stores. Do not treat contract smoke checks as game behavior coverage.

## P3 — Frontend consistency

1. **Unify Mus implementations.** Both `public/js/mus.js` and `public/js/mus-vue.js` exist alongside `mus-frontend/src/` and generated `public/vue-mus/`; `views/games/mus.ejs` and `views/partials/scripts.ejs` determine the active path. Pick one maintained frontend and retire or clearly isolate duplicate UI/protocol code to reduce drift.
2. **Extract repeated EJS game layout and interaction patterns.** `views/index.ejs` includes many separate game fragments and `public/js/main.js` owns broad hub navigation, while individual game JS files duplicate room forms, status, error and action patterns. Create shared presentational partials/components for room entry, status, modal, loading and error states while preserving game-specific rules.
3. **Normalize styling and responsive behavior.** Styling is split between the large `public/css/style.css`, `public/css/modernization.css`, inline EJS styles, and scoped Vue styles (`mus-frontend/src/App.vue`). Audit breakpoints, overflow, tables, dialogs and touch targets across games; use design tokens and shared responsive primitives. This is a static-code finding; no browser visual verification was performed.
4. **Add explicit loading and recoverable error states.** Some frontends expose loading/error state (for example `public/js/app-vue.js`, `public/js/mus-vue.js`), while many event clients update DOM directly without a consistent pending, timeout, reconnect, or retry model. Add shared request status conventions and offline/reconnected UI states.
5. **Harden client/server synchronization.** Clients often send actions and rely on broadcasts, but acknowledgment/error conventions differ by game. Define event schemas and acknowledgments, sequence/phase identifiers where stale updates matter, and resync behavior after reconnect. Validate with browser tests plus server-side multi-client tests.
6. **Review the Mus build artifact warning.** `cd mus-frontend && npm run build` succeeded but emitted a warning that `/css/image.png` is unresolved at build time; `mus-frontend/src/App.vue` references that URL and build output goes to `public/vue-mus/`. Confirm expected runtime URL and asset deployment path.

## P4 — Performance improvements

1. **Measure before optimizing.** No load test was run; `scripts/load/iso-engine-smoke.js` is an isolated engine smoke benchmark, not network load testing. Establish baseline active sockets, event rates, memory, DB latency, and fan-out under representative rooms.
2. **Reduce all-client work for room scoped updates.** Continue using room broadcasts for room state and avoid global `io.emit` for private/game payloads. Audit global database-backed refreshes and large history payloads for unnecessary serialization and fan-out.
3. **Add database indexes and query review based on measured workloads.** SQLite is used in several game modules with repeated ranking/history lookups. Inspect schema/query plans under representative datasets before adding indexes or pagination.
4. **Review large client payloads and bundles.** `views/partials/scripts.ejs` eagerly loads many game clients and Chart.js on the hub page; consider lazy-loading game code and charting assets after measuring startup time and cache behavior.

## Frontend audit summary

Shared building blocks do exist (`views/partials/`, shared `public/css/`, and reusable Vue components under `mus-frontend/src/components/`), but most arcade games remain separate EJS/vanilla-JS implementations. This creates duplicated markup and styling conventions. Static inspection finds responsive CSS and some explicit loading/error behavior, but consistency cannot be asserted without browser inspection. The separate Mus implementation paths and mixed global/per-game CSS are the clearest maintenance risks.
