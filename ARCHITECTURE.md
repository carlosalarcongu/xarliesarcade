# Architecture

## Runtime

The platform is a CommonJS Node application. `server.js` creates one Express HTTP server and one Socket.IO server, serves `public/`, renders EJS from `views/`, and loads game modules from `games/`. The root entry point is `npm start` (`node server.js`). The Vue 3/Vite Mus client lives in `mus-frontend/` and builds to `public/vue-mus/`.

## State and boundaries

Games use a mix of process-memory rooms, SQLite (`arcade.db`), and local JSON/text files. Most room state and timers are process-local, so a restart drops active rooms; multiple Node workers would not share game state without a Socket.IO adapter and shared state store. Several modules open their own SQLite connections and create or migrate tables while loading. Keep tests isolated from the production/local database.

The server registers 23 game modules through three historical integration shapes: `handleSocket(io, socket)`, a legacy function `(io, socket)`, or `init(io)` that registers connection hooks. `joinRoom`, `rejoin`, and `leaveGame` are generic server events, but support varies by module. New games should expose a documented, consistent room contract and keep authoritative game state on the server. Global admin handlers and selected persistent game-data modules use `lib/socketAuthorization.js` to derive permissions from a successful password verification held on the socket.

Incoming Socket.IO packets pass through `lib/socketEventGuard.js` before game handlers: Engine.IO and the per-event serialized packet limit are 256 KiB, with an independent per-connection token bucket (240 event burst, 180 events/second). This reduces oversized-payload and event-flood abuse but is not a distributed limiter, per-event schema validator, or authentication middleware.

## Current implementation note

Trivial's missing `handleJoin` export was repaired; it now validates player/room names, creates the room participant, identifies the first participant as admin, broadcasts initial state, and exposes room summaries. Its actions now reject malformed/out-of-order requests and clear delayed dice work at transitions. Orden now validates room keys, names, settings, suggestion directions, and limits rooms to 12 participants. Consejo bounds name inputs and renders them as text nodes. Lobo and Tabú now grant room admin by creator or verified socket principal, not a chosen display name. Analytics, Beber, Feedback, FIFA, Mus, Tierlist, Contexto, Torneos, and global administrative handlers use authenticated socket principals for administrative operations, with specific coverage noted in `TESTING.md`. Mus additionally checks the authenticated user against its SQLite whitelist and binds match ownership to the creating principal. Anécdotas uses a server-generated, hash-stored reconnect token that rotates after successful resume. Feedback's moderation view renders persisted content as text nodes; Torneos filters private data and enforces edit/delete permissions server-side. Null-action guards were added to Mus, Tierlist, Contexto, Fiesta, and FIFA; Contexto also validates input before external requests. Axios is declared directly and transitive packages were updated to npm's 0-vulnerability result. Shared identity/authentication and persistence abstractions remain future work; other game lifecycle behaviors need review.

## Guerra 7

Server (authoritative, one in-memory room per campaign):

- `games/guerra7.js` — rooms, lobby, seats and reconnection (hash-stored resume token), campaign timers, broadcasting, campaign finish, arcade rewards and rematch.
- `lib/guerra7/campaignBattleManager.js` — campaign battles: attack/defence validation (`getAttackBlockReason`), CPU offensives (`startBotOffensives`), battle results, crowns and unit unlocks, per-viewer battle payloads.
- `lib/guerra7/campaignOutcome.js` — eliminations, domination/time/all-eliminated finish and final standings.
- `lib/guerra7/battleAi.js` — lane AI for CPU armies and automatic defences. Profiles: `random` (random unit, random lane), `lanes` (answers the threatened lane, sensible unit half the time), `tactical` (scores every unit per lane by counters, enemy count, cooldown and variety) and `expert` (always the best-scored unit, Spartacus in the last minute or against big waves).
- AI difficulty (`RULES.aiDifficulty`, `getAiDifficulty`): the host picks Fácil/Normal/Difícil/Extremo in the lobby (`setDifficulty`). It selects the battle AI profile (`random`/`lanes`/`tactical`/`expert`) for every automatic side; AI countries (teams without `playerId`) also get a launch-cooldown multiplier, attack probability and, in Difícil/Extremo, a timeout victory above 60 % (`timeVictory`, strict) when attacking. Campaign xarcoin rewards come from the level (`arcadePoints`).
- Capital units: conquering a capital grants a random non-clan unit (`grantCapitalReward`): the gunner (fast fire, dies once no enemy is in range) or the dove trainer (summons doves).
- Battle release: if a player leaves, or stays disconnected for `GUERRA7_BATTLE_GRACE_MS` (15 s), `releasePlayerBattles` hands their battles to the AI; the client's resume panel lets them take command again.
- Clans (`CLAN_DEFINITIONS` in `combatConfig.js`): eight clans, unique per room, each with two exclusive units and a doctrine (small stat modifier) applied only in campaign battles (`createBattle({ applyClanDoctrines: true })`). The Mountain clan adds the golem (lane-long boulder that pushes enemies 5 m back, 5 s knockback immunity) and the catapult (stationary 1 m from its base, 2 m splash).
- `lib/guerra7/combatSimulator.js` (+ `combatEngine`, `combatAttacks`, `combatAbilities`) — deterministic 50 ms simulation shared by the single-player REST simulation and campaign battles. Simultaneous melee resolution keeps both sides symmetric.
- `lib/guerra7/battleWire.js` — compact battle snapshots sent over Socket.IO.
- `lib/guerra7/balanceLab.js` + `scripts/balance/guerra7-balance.js` — offline balance batteries (`npm run balance:g7`).
- `lib/guerra7/mapRegistry.js` — registered maps (`volcanic`, default: root `volcanic_provinces.json` / `guerra7_*.json`; `iberia` (10 players) and `mareas`: `data/guerra7/<id>/*.json`, generated by `scripts/guerra7/maps/generate.js`). Each room has `room.mapId`; nations, provinces, neighbours and `maxHumanPlayers` come from its map.
- `lib/guerra7/mapValidation.js` — pure validation of a map bundle (counts, capitals, reciprocal neighbours, connectivity, exact shared borders, overlaps, palette). CLI: `npm run validate:g7-maps`.

Client (`public/js`, loaded in this order from `views/partials/scripts.ejs`):

- `guerra7-events.js` — pure diff of campaign states into player-facing events.
- `guerra7-feedback.js` — toasts, synthesized sounds, vibration, preferences and tutorial tips.
- `guerra7.js` — territorial SVG map; loads the room's map (`activateMap`) when `setCampaignState` receives another `mapId`.
- `guerra7-combat-sprites.js` — pure SVG markup for units and portraits.
- `guerra7-combat-view.js` — pure presentation helpers (time, names, geometry, melee contact position).
- `guerra7-combat.js` — battle screen orchestration: state, polling, interpolation, controls, campaign adapter.
- `guerra7-campaign.js` — lobby, campaign UI and socket handlers.

Socket contracts are documented in `SOCKETS.md`; design decisions in `docs/balance/ANALISIS_FASE2.md` and `docs/guerra7/`.
