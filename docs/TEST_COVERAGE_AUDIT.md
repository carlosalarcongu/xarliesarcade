# Test Coverage Audit

## Inventory and execution

Tests are under `test/` and run through `scripts/run-all-tests.js`, which requires every `*.test.js` file. `scripts/run-game-tests.js` has a hard-coded list of 23 games and selects same-named suites plus limited shared suites. `isoItilChallenge` is accepted by the focused runner but omitted from `gameModule.contract.test.js`'s `gameNames` (compare `server.js:82`, `scripts/run-game-tests.js:8–12`, and `test/gameModule.contract.test.js:45–54`).

Observed checks on 2026-11-26:

- `npm test`: **151 passed, 1 failed, 152 total**. Failure is `test/pinturilloImp.test.js:103`, `Falso Artista bounds total room history and keeps non-string chat harmless`; it throws `ReferenceError: observerIdentity is not defined` at line 123. This appears to be a test defect, so the intended assertion is not exercised.
- `cd mus-frontend && npm run build`: succeeded. Vite warns that `/css/image.png` cannot be resolved at build time and will be resolved at runtime. The build writes generated files under `public/vue-mus/` as configured in `mus-frontend/vite.config.js`.
- No browser testing or real network Socket.IO integration testing was performed.

## Game-by-game automated test inventory

“Dedicated” here means a game-specific behavioral/security/client suite exists; the generic contract suite alone is listed separately because it only confirms handler registration and malformed action non-throwing behavior.

| Registered game | Automated files | Coverage assessment |
| --- | --- | --- |
| impostor | `impostorSecrets.test.js`, `roomAdminAuthorization.test.js`, contract suite | secrets, selected authorization/room actions; fake sockets |
| lobo | `lobo.test.js`, `roomAdminAuthorization.test.js`, contract suite | room/game behavior and selected authorization; fake sockets |
| anecdotas | `anecdotas.test.js`, contract suite | malformed input, scoring, reconnect token rotation, names; fake sockets |
| elmas | `roomAdminAuthorization.test.js`, contract suite | selected admin/room authorization only |
| tabu | `tabu.test.js`, `tabuSecrets.test.js`, `roomAdminAuthorization.test.js`, contract suite | roles/secrets, settings/action behavior and admin; fake sockets |
| pinturilloImp | `pinturilloImp.test.js`, `roomAdminAuthorization.test.js`, contract suite | drawing/chat validation and authorization; one suite currently fails before assertion |
| mus | `musSecurity.test.js`, `musClientSafety.test.js`, contract suite | selected admin/ownership and client output safety |
| cifrasyletras | `roomAdminAuthorization.test.js`, contract suite | selected authorization only |
| give | `gameAdminAuthorization.test.js`, contract suite | admin spoofing and payload validation |
| orden | `orden.test.js`, `roomAdminAuthorization.test.js`, contract suite | selected settings, suggestions, malformed actions, and admin |
| contexto | `contextoSecurity.test.js`, contract suite | escaping, reset authorization, malformed input; no external API success integration |
| consejo | `consejo.test.js`, contract suite | names/input bounds and rendering safety |
| fiesta | contract suite only | no dedicated behavioral suite |
| trivial | `trivial.test.js`, contract suite | multi-player game progression and malformed actions; fake sockets |
| fifa | `fifaClientSafety.test.js`, `gameAdminAuthorization.test.js`, contract suite | client output safety and admin deletion |
| torres | `roomAdminAuthorization.test.js`, contract suite | selected authorization only |
| darkstories | `darkstories.test.js`, `darkstoriesClientSafety.test.js`, contract suite | temporary DB initialization/idempotency and HTML escaping |
| beber | `gameAdminAuthorization.test.js`, contract suite | selected whitelist/admin authorization |
| analytics | `gameAdminAuthorization.test.js`, contract suite | payload bounds/admin action guard |
| tierlist | `gameAdminAuthorization.test.js`, contract suite | selected admin action guard |
| feedback | `gameAdminAuthorization.test.js`, contract suite | persistence operation and authorization checks |
| torneos | `torneosSecurity.test.js`, contract suite | verified ownership/edit/deletion checks |
| isoItilChallenge | `isoItilChallenge.test.js` | extensive engine flows, simultaneous players, timers, scoring and reconnection; fake sockets, not a real server |

Shared coverage files: `socketAuthorization.test.js`, `socketEventGuard.test.js`, `mainClientSafety.test.js`, `htmlSafety.test.js`, `gameModule.contract.test.js`, and `roomAdminAuthorization.test.js`.

## What the tests exercise

- **Socket simulations:** Most game tests instantiate custom `FakeSocket`/`FakeIo` objects and invoke registered callbacks directly. Examples: `test/anecdotas.test.js:9–23`, `test/trivial.test.js:9–35`, `test/isoItilChallenge.test.js:9–41`. These validate game logic but do not exercise Socket.IO transport, adapter behavior, actual room membership delivery, handshake middleware, or disconnect ordering on a real server.
- **Real Socket.IO connections:** No test imports `socket.io-client` or starts a Socket.IO server. Thus no end-to-end transport behavior is evidenced.
- **Concurrency:** Some logical multi-client scenarios exist, including simultaneous rooms in Trivial (`test/trivial.test.js`) and multiple players/reconnects/rounds in ISO ITIL (`test/isoItilChallenge.test.js`). Anécdotas, Lobo, Tabú, and Pinturillo also use multiple fake clients in selected tests. There are no real concurrent transport tests, race tests, or stress/load tests.
- **Reconnect/disconnect:** Explicit scenarios cover Anécdotas one-time token rotation and ISO ITIL resume/stale socket behavior; other suites include limited disconnect or room behavior. The generic server `rejoin` path and all game disconnect paths are not systematically covered.
- **Validation/security:** The shared incoming event guard has isolated unit tests for packet size, burst limits, per-connection state, and unserializable input. Game contract tests send malformed values to selected action handlers. Authorization/client safety tests cover several targeted regressions but not all event payload schemas or authorization boundaries.
- **Database safety:** `test/helpers/loadGameIsolated.js` and contract suite redirect game-module database connections to OS temporary files. `darkstories.test.js` explicitly uses a temporary database. Some tests use filesystem source assertions. No test loads `server.js` itself, which would open the repository `arcade.db` and may create/update files at startup (`server.js:28–56`). The observed full suite did not invoke that server startup. Production DB modification risk is therefore low for the inspected test path; the import-time DB coupling remains an architectural hazard for future suites.
- **Regression tests:** Targeted regressions exist for authentication spoofing, secret leakage, malformed actions, HTML injection, and selected reconnection behavior. There is no comprehensive per-game event/role transition contract, no whole-system room lifecycle regression suite, and no transport-level regression coverage.

## Uncovered or partial areas

- **No dedicated behavioral suite:** Fiesta. Generic contract coverage verifies only that handlers are registered and malformed action shapes do not throw.
- **Only narrow shared-suite coverage:** Elmas, Cifras y Letras, Torres; these appear in `roomAdminAuthorization.test.js`, but do not have broad rules/state-transition suites.
- **Partial coverage:** Give, Analytics, Tierlist, FIFA, Feedback and Beber have selected security/client behavior, not full functional event coverage. Contexto does not test successful external API calls or durable ranking behavior. ISO ITIL has strong engine-level tests but not transport integration.
- **Test selection gaps:** The generic fallback contract suite omits ISO ITIL; `test:game` has a separate hard-coded game list and focused mapping (`scripts/run-game-tests.js:8–29`), which can drift from the server registry.
- **Coverage tooling:** No coverage tool/script is configured in `package.json`; line/branch coverage percentages are not available.

## Recommendations

First fix the Pinturillo test's undefined `observerIdentity` reference. Then add real Socket.IO integration fixtures on ephemeral ports with temporary DB/data paths. Add at least one dedicated state/action suite per registered game, with concurrent clients and malformed/unauthorized payload cases, then automate registry-to-suite parity so new modules cannot silently remain untested. Keep room/game logic tests deterministic by injecting clocks/randomness and isolating persistent stores.
