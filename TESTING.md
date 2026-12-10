# Testing

## Commands

- `npm test` runs the complete Node test discovery suite.
- `npm run test:game -- trivial` runs Trivial's focused tests. Use any registered game key, for example `npm run test:game -- orden`, `npm run test:game -- lobo`, or `npm run test:game -- isoItilChallenge`.
- `node --test test/guerra7Reconnection.integration.test.js` (o `npm run test:g7-reconnect`) levanta un servidor Socket.IO real en un puerto efímero con `games/guerra7.js` sobre una SQLite temporal y conecta clientes WebSocket reales (`test/helpers/socketIoWsClient.js`, sin `socket.io-client`). Cubre: rejoin con el socket vivo (volver a la pestaña), reconexión con un socket nuevo antes de que el servidor detecte la caída, corte abrupto, rotación e invalidación del token, periodo de gracia del lobby (`GUERRA7_LOBBY_GRACE_MS`), inicio de guerra con plazas desconectadas, control del ejército tras reconectar en guerra y recuperación por cuenta verificada. No cubre el navegador: `visibilitychange` y el almacenamiento local se validan a mano.
- `test/guerra7CampaignNetwork.test.js` y `test/guerra7CampaignNetwork.integration.test.js` comprueban qué recibe cada jugador en la campaña: snapshot compacto solo para participantes, resumen para el resto, snapshot final una vez por socket, provincias solo cuando cambian, órdenes respondidas por ACK y sincronización dirigida. Los tests de integración comparten `test/helpers/guerra7TestServer.js` (instancia propia del módulo, `GUERRA7_ALLOCATION_MS=50`).
- `npm run bench:g7-network [segundos]` mide los bytes JSON por jugador y evento y la CPU con 4 jugadores y varias batallas simultáneas (sin red ni BD).
- `node scripts/run-all-tests.js` carga todos los tests en un único proceso. Hay 5 fallos previos a Guerra 7 (4 de `activityRewards` por `XARLIESARCADE_TEST=1` compartido y 1 de `getRooms`) que con `npm test` no aparecen.
- Fase 5 de Guerra 7: `test/guerra7CombatSprites.test.js` compara el dibujo de unidades con `test/fixtures/guerra7-sprites-golden.json` (regenerar con `node scripts/guerra7-sprites-golden.js` solo si el cambio es intencionado) y `test/guerra7CombatView.test.js` cubre las utilidades de presentación.
- Fase 4 de Guerra 7: `test/guerra7Experience.test.js` cubre la detección de eventos (`public/js/guerra7-events.js`) y, con un DOM mínimo, los avisos, preferencias, vibración y tutorial (`public/js/guerra7-feedback.js`).
- Fase 3 de Guerra 7: `test/guerra7CampaignOutcome.test.js` (victoria, eliminación y clasificación), `test/guerra7BotOffensive.test.js` (ataques de la CPU) y `test/guerra7CampaignEnd.integration.test.js` (sockets reales: fin por tiempo, puntos en la BD temporal sin duplicados y revancha). En `scripts/run-all-tests.js` (un solo proceso, `XARLIESARCADE_TEST=1`) este último omite las comprobaciones de BD.
- `npm run balance:g7 [-- --seeds N]` ejecuta la batería de equilibrio de Guerra 7 (miles de batallas deterministas con `lib/guerra7/balanceLab.js`) y escribe `docs/balance/guerra7-balance.md` y `.json`. `test/guerra7BalanceLab.test.js` cubre el determinismo y la coherencia de sus estadísticas. El análisis y las decisiones pendientes están en `docs/balance/ANALISIS_FASE2.md`.
- `npm run test:contracts` runs the module registration smoke checks for the 22 legacy game modules.
- `npm run build` from `mus-frontend/` builds the Vue/Vite Mus client.
- `npm audit` checks the dependency tree; the lockfile currently uses an override for a patched transitive `qs` release.
- `npm run load:iso-smoke` measures isolated in-process ISO game engine room/join work. It does not measure Socket.IO transport, HTTP, or network throughput.

The global test runner loads every `*.test.js` file through the `node:test` API in one process so TAP reports each case rather than counting only test files.

The focused suites currently exercise ISO & ITIL Challenge, Trivial, Orden, and Consejo. The legacy contract suite verifies module loading, handler registration, and null-action rejection for the main action event in 16 modules; it is not a substitute for gameplay, authorization, concurrency, or reconnection tests. Each legacy module opens SQLite against a temporary database in this suite. Tests do not open `arcade.db`.

## Current coverage and limits

- ISO & ITIL Challenge: question bank invariants, room creation/join, answer flow, round changes, timer, scoring, disconnection/rejoin, isolation, and completion.
- Trivial: hub join contract, name bounds, admin assignment, malformed/out-of-order actions, team/start flow, and two-room isolation.
- Orden: name/room validation, malformed actions, settings validation, suggestions, capacity limits, and start flow.
- Consejo: room/name validation, malformed input, name bounds, topic setup, and a static regression check for safe text rendering.
- Contexto: HTML escaping, server-side authorization for ranking reset, safe text rendering, and malformed input rejection before external API calls.
- Lobo/Tabú: sala creadora-admin y rechazo de suplantación; Lobo prueba acciones null en sala activa y claves de ajustes arbitrarias, y Tabú prueba equipos y settings válidos/inválidos.
- Impostor/El MÁS/Falso Artista/Torres/Cifras y Letras/Orden: permisos de anfitrión ante nombres reservados, principal verificado y rechazo de payload null en sala activa.
- Shared HTML safety: entity escaping edge cases, helper load order, and checks for dynamic values in eleven game rendering paths, including Trivial team/member names and game-log content.
- Shared Socket.IO guard: oversized packets and unserializable payloads are rejected before dispatch; token-bucket rate limiting is tested for burst exhaustion, refill, and independent per-connection state.
- Main action payloads: null, arrays, strings, and unknown action objects with a 4 KiB field are checked for 16 legacy modules. Mus, Tierlist, Contexto, Fiesta, and FIFA needed explicit guards discovered by null checks.
- Socket authorization: verified principal allowlist, client identity spoof rejection, failed-auth clearing, and static wiring checks for global admin routes.
- Persistent administration: Beber, Feedback, and FIFA reject spoofed admin/user payloads; Feedback also rejects malformed submissions and checks stored text uses DOM text nodes. Analytics rejects malformed/oversized tracking values and spoofed deletion; Tierlist rejects spoofed deletion. Successful Analytics/Tierlist administrative database mutations still lack runtime tests.
- Torneos: verified creator identity, private visibility filtering, edit authorization, result mutation, and deletion ownership in an isolated SQLite database.
- Mus: verified socket principal/whitelist authorization, rejects forged admin and owner identities, and permits an authorized owner to remove their match using isolated SQLite databases.
- Dark Stories: catalog initialization is deferred to `init` and safely repeatable; isolated catalog keeps 45 IDs after two initialization calls.
- Anécdotas: malformed action handling, room creator permissions, score calculation, duplicate reveal prevention, reset timer cleanup, server-issued one-time reconnect token validation/rotation, connected-session takeover rejection, and rejected-join room isolation.
- FIFA client: VM-based execution of room/player selectors, ranking, match cards, and improvement table with hostile stored values.
- Dark Stories client: VM-based execution of category cards, story/answer rendering, and completed-story controls with hostile catalog values.
- Main shell: VM-based execution of account-request, hub-room, database-result, whitelist, and announcement renderers with hostile payloads.
- Mus client: VM-based execution of room, registration, group assignment, group standings, and recent-match renderers with hostile stored names.
- Impostor: isolated SQLite match start confirms the public state exposes only the active turn and each socket receives only its own private role payload.
- Tabú: isolated SQLite turn start verifies per-socket card visibility for the describer, active-team guesser, and opposing team.
- Impostor/El MÁS/Falso Artista: creator/admin assignment, reserved-name spoof rejection, verified platform admin, and null-action rejection after joining.
- Consejo: room/name validation, malformed input, name bounds, topic setup, and a static regression check for safe text rendering.
- Other legacy modules: module import and event registration only.
- PERFILIA (`npm run test:game -- perfilia`): engine, deck and scoring (`perfiliaEngine`); board, red line, brick, explosive mode, joker and the 30-round limit (`perfiliaBoard`); rooms over a real Socket.IO server with an isolated SQLite (`perfiliaMultiplayer`: hidden answers, timeouts, reconnection with rotating hashed token, manipulation, rewards once, rematch); view and client controller with hostile names (`perfiliaClient`); hub/server registration and default beta (`perfiliaIntegration`).
- UNANIMIX (`npm run test:game -- unanimix`): deck (55 cards, no repeats until exhausted), normalization, word validation, matching and scoring for groups of 2, 3 and 8, solo words, drafts on timeout and standings (`unanimixEngine`); rooms over a real Socket.IO server with an isolated SQLite (`unanimixMultiplayer`: 3–8 players, authorized start, hidden answers, close by submissions and by timeout, late answers rejected, reconnection, manipulation, finish and rematch); view and client controller with hostile names and words (`unanimixClient`); hub/server registration and default beta (`unanimixIntegration`).
- Latest complete run: `npm test` reported 150 passing tests and 0 failures; `npm run test:contracts` reported 86 passing tests and 0 failures.
- No real-browser visual tests, production traffic tests, or external-service tests are configured.
- Isolated engine smoke sample: 80 rooms × 10 players took 44.21–61.92 ms and used 2.03–2.23 MB observed heap delta over five runs. Runtime variation is material; this is an engine-only sample, not a capacity claim or a reliable optimization baseline.

When adding game tests, use `node:test` and deterministic fake sockets/timers. Database-backed tests must redirect SQLite to a disposable temp directory. Never point test mutations at the repository `arcade.db` or call external RCON/API services.
