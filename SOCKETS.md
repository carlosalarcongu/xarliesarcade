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

## Guerra 7: plazas, reconexión y sesiones

- `joinedSuccess` entrega `playerId`, `roomId` y un `resumeToken` de 64 hex. El servidor guarda solo su hash SHA-256 y lo rota en cada recuperación desde un socket distinto.
- `rejoin` se acepta con un token válido **aunque la plaza siga marcada como conectada** (el servidor puede tardar hasta `pingInterval + pingTimeout` ≈ 85 s en detectar un móvil caído). El socket anterior sale de la sala, pierde el vínculo y recibe `guerra7SessionReplaced`.
- Un `rejoin` desde el mismo socket que ya es titular es idempotente: responde `joinedSuccess` con `isRejoin: true` y **sin** `resumeToken` (el cliente conserva el suyo).
- Una cuenta verificada (`socket.data.authenticatedUsername`) que entra con `joinRoom` en una sala donde ya tiene plaza la recupera sin token. Los nombres sin cuenta solo se recuperan con el token.
- `sessionExpired` lleva `{ game: 'guerra7', reason, recoverable }`. `reason` ∈ `ROOM_NOT_FOUND`, `INVALID_SESSION` (irrecuperables: el cliente borra sus credenciales) o `ACCOUNT_MISMATCH` (recuperable: el cliente las conserva). Los demás juegos siguen emitiendo `sessionExpired` sin carga.
- Desconexión en `LOBBY`: la plaza se reserva `GUERRA7_LOBBY_GRACE_MS` (60 s por defecto) y después se libera. Al iniciar la guerra se liberan las plazas desconectadas, que no bloquean al anfitrión. El anfitrión pasa al primer jugador conectado.
- Desconexión en `ALLOCATING`/`ACTIVE`: la plaza, nación, clan y ejército se conservan; las batallas siguen con lanzamiento automático. `leaveGame` sí abandona y cede la nación a la IA.
- Cliente: `visibilitychange` con el socket vivo solo pide `guerra7_campaign_sync` (no `rejoin`); con el socket caído reconecta y el evento `connect` restaura sesión y plaza. Guerra 7 se reanuda también al recargar la página.
- `registerCreatedRoom` conserva el primer registro: entrar en una sala ajena no transfiere su autoría (límite de 1 sala para `ANONYMOUS`).

## Guerra 7: tráfico de batallas de campaña

- `guerra7CampaignBattleState` se construye con `CampaignBattles.buildViewerBattleStates`: todos reciben el **resumen** de cada batalla visible (`battleId`, `status`, provincia, nombres, `viewerSide`, `result`…); solo quien tiene `viewerSide` recibe además `snapshot`.
- El snapshot de campaña es **compacto** (`lib/guerra7/battleWire.js`): unidades con los 12 campos que pinta el cliente y solo los eventos `melee_attack` de los últimos 1,5 s de batalla. Se calcula una vez por batalla y envío, no una vez por jugador. `getBattleSnapshot` y la simulación individual (REST) no cambian.
- Batallas terminadas: el snapshot final se envía **una vez por socket**; el cliente conserva el último recibido. Una sincronización (`guerra7_campaign_sync`) los reenvía.
- `provinces` solo viaja cuando cambia la propiedad (fin de batalla), al empezar la campaña y en una sincronización. El cliente conserva las últimas.
- Las órdenes de combate (`guerra7_campaign_battle_action`) se responden **solo por ACK** (con snapshot compacto); el resto de participantes recibe el cambio en el siguiente tick (≤ 250 ms). Ya no se emite `guerra7CampaignBattleActionResult`.
- `guerra7_campaign_sync` responde solo al socket que la pide.
- Medición (`npm run bench:g7-network`, 4 jugadores y 3 batallas simultáneas): de ~717 KiB/s a ~35 KiB/s por jugador, de 12,5 a 5 mensajes/s, mensaje máximo de 101 KiB a 11 KiB y CPU de 8,2 % a 1,6 %.

## Guerra 7: fin de campaña y revancha

- Tras cada batalla resuelta, el servidor marca como **eliminadas** las naciones jugables sin provincias (`lib/guerra7/campaignOutcome.js`) y avisa a su jugador con `guerra7CampaignEliminated` (`{ nationId, nationName, order }`). El estado público incluye `teams[].eliminated` y `eliminationOrder`.
- La campaña termina por **dominación** (una nación controla las capitales de todos los demás jugadores; si juega solo, las de las naciones de CPU), porque **todos los jugadores han caído** o por **tiempo**. Se emite `guerra7CampaignFinished`; cuando se resuelve la última batalla, `guerra7CampaignState` trae `finalResult` (`reason`, `winner`, `rewards`) y `standings` (con conquistas, defensas y eliminación).
- Los puntos del arcade (20 por participar, +15 al vencedor y +8 al segundo) se conceden con `activityRewards.awardActivity` una sola vez: la clave es juego + sala + `campaignId` + jugador.
- Acción `{ type: 'rematch' }` (solo anfitrión, con el resultado ya publicado): la sala vuelve a `LOBBY` con los mismos jugadores, clanes y naciones (en modo aleatorio se vacían las naciones), mismo código y provincias iniciales. Se emite `guerra7CampaignRematch` con el estado.
- Cuando un jugador inicia un ataque, cada nación de CPU puede responder con un ataque propio (`CampaignBattles.startBotOffensives`).
- La revancha conserva el mapa de la sala (`mapId`).

## Guerra 7: mapa de la sala

- Cada sala tiene `mapId` (`volcanic` por defecto, `iberia` = España peninsular, `mareas` = Archipiélago; un `mapId` desconocido vuelve al volcánico). El estado público incluye `mapId`, `mapName`, `mapOptions` (resumen de los mapas: provincias, países, `maxHumanPlayers` y `previewImage` para el desplegable con vista previa) y `maxHumanPlayers` del mapa de la sala (4 en el volcánico, 10 en España, 6 en el Archipiélago).
- Acción `{ type: 'setMap', mapId }` (solo anfitrión, solo en `LOBBY`): cambia el mapa, reinicia las provincias iniciales y borra las naciones elegidas (pertenecen al mapa anterior). Se rechaza si hay más participantes que plazas del mapa nuevo.
- `joinError` cuando la sala está llena: «La sala ya tiene cuatro participantes.» en el volcánico y «La sala ya tiene N participantes.» en los demás.
- HTTP: `/api/guerra7/maps` (lista) y `/api/guerra7/maps/:mapId/{geometry,world,scenario}`. Las rutas antiguas del volcánico (`/api/maps/volcanic`, `/api/guerra7/world`, `/api/guerra7/scenario`) no cambian.

- `GUERRA7_CAMPAIGN_MS` acorta la duración de la campaña solo para los tests de integración (se lee al iniciar cada guerra).

## Guerra 7: duración, clanes y ataques automáticos (diciembre de 2026)

- Acción `{ type: 'setDuration', minutes }` (solo anfitrión, solo en `LOBBY`): duración de la campaña entre 7 y 40 minutos, de 3 en 3 (`RULES.campaign.*`; 10 por defecto). El estado incluye `campaignDurationMinutes` y `campaignDurationOptions`. `GUERRA7_CAMPAIGN_MS`, si está definido, sigue teniendo prioridad.
- `selectClan`: los clanes no se repiten en una sala (`clanUniquePerRoom`, error «Ese clan ya lo ha elegido otro jugador.») y `clanId: 'random'` asigna uno libre. Las IA reciben clanes no elegidos mientras queden.
- Cada equipo trae `bannerProvinceId` en `ACTIVE`/`FINISHED`: su capital o, si la ha perdido, la provincia propia conservada más tiempo. El mapa pone allí el nombre del jugador.
- Acción `{ type: 'releaseBattle', battleId }`: el jugador sale de su batalla. Un ataque sigue en automático (`attackerAutomatic: true`, lo dirige la IA) y una defensa vuelve a la IA. Acción `{ type: 'resumeAttack', battleId }`: retoma el mando de su ataque automático; se responde con `guerra7CampaignAttackResumed`.
- Cada país puede tener **un solo ataque en curso** (`RULES.territory.maximumConcurrentAttacksPerNation`), aunque esté en automático; las defensas simultáneas no tienen límite, pero un jugador dirige una cada vez.
- Los resúmenes de batalla añaden `sourceProvinceId`, `attackerZoneId`, `defenderZoneId`, `attackerAutomatic` y `mapProgress` (porcentaje del atacante, actualizado como mucho cada 15 s: `RULES.campaign.mapProgressIntervalMs`) para dibujar flechas y barras en el mapa.

## Notificaciones globales (diciembre de 2026)

| Evento | Sentido | Payload |
| :--- | :--- | :--- |
| `arcade:notification` | servidor → cliente | `{ id, scope, type, summary, description, game, createdAt }` (ver `docs/NOTIFICACIONES.md`) |
| `arcade:notificationAck` | cliente → servidor | `{ ids: string[] }` (máx. 50). Solo confirma avisos de la propia cuenta |

Al iniciar sesión (`initSession`, `verifyPassword` correcto) el servidor reenvía los avisos generales pendientes de la cuenta.

## Contexto

`contexto_action` admite ahora un callback (ack):

| `type` | Payload | Respuesta |
| :--- | :--- | :--- |
| `getState` | — | `{ success, todayGameId, hintCost, balance, solvedToday }` (`balance` es `null` sin cuenta verificada) |
| `hint` | `{ gameId, requestId }` | `{ success, charged, cost, gameId, hint: { word, distance }, balance }` o `{ success: false, error, insufficient?, busy? }` |
| `getProgress` | `{ gameId }` (de 1 a hoy) | `{ success, gameId, verified, words: [{ word, distance, hint }] }`: palabras verdes (#0 a #300) del jugador verificado; sin sesión, `verified: false` y `words: []` |
| `guess` | sin cambios | `contexto_result` da `points: 0` si la palabra ya estaba guardada de otra visita; añade `reward: { position, base, bonus, total, balance }` o `null`, y `rewardNote` |

## El Impostor

- Nuevo `impostor_action` `{ type: 'verdict', winner: 'CIVILS' | 'IMPOSTORS' }`. Solo el admin de sala (flag del servidor) o un admin real de la plataforma, desde su socket actual. Una sola vez por partida.
- `updateState` añade `verdict: { winner, decidedBy } | null`; `gameSummary` añade `winner` y `decidedBy`.
- Nuevo `impostorVerdictError` (texto) para intentos no autorizados.
- Eliminadas las acciones `kill` y `revealResults` y el evento `youDied`.

## FIFA

- `fifa_action` `getData` exige `WHITELIST`, `ADMIN` o admin de FIFA; si no, `fifa_access_denied` (texto).
- Tras escribir, `fifa_data` solo se envía a los sockets que pueden consultar.

`contextoRankingData` envía como máximo 6 filas `{ name, pts, rank, isMe }`: el top 5 y, si el usuario verificado está fuera, su fila.

## PERFILIA

Entrada con `joinRoom { room: 'perfilia', name, roomId }` (`'NEW'` crea sala) y reconexión con `rejoin { savedRoom: 'perfilia', savedId, savedRoomId, resumeToken }`, igual que en Guerra 7: `joinedSuccess` incluye `resumeToken` (el servidor solo guarda su hash y lo rota en cada entrada) y `sessionExpired { game, reason }` usa `ROOM_NOT_FOUND`, `INVALID_SESSION`, `ACCOUNT_MISMATCH` o `KICKED`. Una cuenta verificada recupera su plaza sin token. La sala y la plaza se deducen del socket, nunca del mensaje.

| Evento | Dirección | Payload |
| :--- | :--- | :--- |
| `perfilia:action` | cliente → servidor (ack `{ ok, code?, error? }`) | `{ type, ... }` (tabla siguiente) |
| `perfilia:sync` | cliente → servidor (ack) | — ; reenvía `perfilia:state` |
| `perfilia:state` | servidor → cada jugador | `{ roomId, phase: LOBBY/PLAYING/FINISHED, serverNow, me, hostPlayerId, settings, players[], breakEndsAt, waiting, game }`. `game` es la vista del motor para ese jugador: durante la ronda no incluye la elección del protagonista ni las predicciones ajenas, solo `hasAnswered` y `myAnswer` |
| `perfilia:brick` | servidor → sala | `{ throwerId, targetId, round }` |
| `perfilia:replaced` | servidor → socket anterior | la plaza se ha abierto en otra conexión |

| `type` | Quién | Payload |
| :--- | :--- | :--- |
| `settings` | anfitrión, fuera de partida | `{ settings: { intensity, track, answerSeconds, categories: { casual, extreme } } }` (se normaliza a valores permitidos) |
| `start` | anfitrión | — ; de 2 a 8 conectados. Tras una partida, juegan quienes aceptaron la revancha y el anfitrión |
| `answer` | jugador de la partida | `{ option: 'A'..'D' }`; el servidor decide si es la elección del protagonista o una predicción |
| `joker` | protagonista antes de responder | — ; una vez por partida |
| `brick` | jugador, entre rondas, desde la ronda 3 | `{ targetId }` |
| `ready` | jugador, entre rondas | — ; la pausa termina cuando todos los conectados están listos o pasa `PERFILIA_REVEAL_MS` (20 s) |
| `rematch` | cualquiera, al terminar | `{ accept?: boolean }` |
| `kick` | anfitrión, fuera de partida | `{ playerId }` |
| `mode` | anfitrión, fuera de partida | `{ mode: 'multi' \| 'unimovil' }`; UNIMÓVIL solo si el anfitrión está solo en la sala |
| `addLocal` / `removeLocal` | anfitrión, en el lobby UNIMÓVIL | `{ name }` (1-20 caracteres, sin repetir) / `{ playerId }` (ids `L:…`) |
| `close` / `next` | anfitrión, UNIMÓVIL | — ; cierra la ronda (hace falta la elección del protagonista) / pasa a la siguiente |

**UNIMÓVIL:** un solo móvil (el del anfitrión) con 2-8 jugadores locales. Nadie más puede entrar, no hay temporizadores (el anfitrión cierra y avanza), no hay `ready` ni puntos del Arcade y el anfitrión no se cede. `answer`, `joker` y `brick` llevan `actorId` (el jugador local que tiene el móvil); el estado añade `mode`, `unimovil`, `localPlayers`, `rewarded: false` y `brickTargets` (en la revelación). Las respuestas siguen sin viajar al móvil hasta revelar.

## UNANIMIX

Entrada con `joinRoom { room: 'unanimix', name, roomId }` (`'NEW'` crea sala) y reconexión con `rejoin { savedRoom: 'unanimix', savedId, savedRoomId, resumeToken }`, como en PERFILIA: `joinedSuccess` incluye `resumeToken` (el servidor solo guarda su hash y lo rota en cada entrada), una cuenta verificada recupera su plaza sin token y `sessionExpired { game, reason }` usa `ROOM_NOT_FOUND`, `INVALID_SESSION`, `ACCOUNT_MISMATCH` o `KICKED`. Nadie entra con la partida empezada. La sala y la plaza se deducen del socket, nunca del mensaje. Cada acción se limita a 4 KiB y a una ráfaga de 20 (8 por segundo); los borradores, a uno cada 200 ms.

| Evento | Dirección | Payload |
| :--- | :--- | :--- |
| `unanimix:action` | cliente → servidor (ack `{ ok, code?, error?, errors? }`) | `{ type, ... }` (tabla siguiente). `errors` lista `{ index, code, message }` por campo al enviar palabras no válidas |
| `unanimix:sync` | cliente → servidor (ack) | — ; reenvía `unanimix:state` |
| `unanimix:state` | servidor → cada jugador | `{ roomId, phase: LOBBY/PLAYING/FINISHED, serverNow, me: { id, name, isHost, canManage, inGame }, hostPlayerId, settings, limits, options, deck: { total, remaining, cycle }, players[], breakEndsAt, waiting, game }`. Con la ronda abierta, `game.current` solo trae la tarjeta, el plazo, `submittedCount`/`activeCount`, `players[].submitted` y `my` (borrador y palabras propias): nunca palabras ajenas. Tras el cierre, `game.history[]` trae por ronda los grupos (`display`, `count`, `points`, `playerIds`, `unanimous`), las palabras y puntos de cada jugador y la clasificación (`place`, `delta`) |
| `unanimix:replaced` | servidor → socket anterior | la plaza se ha abierto en otra conexión |

| `type` | Quién | Payload |
| :--- | :--- | :--- |
| `settings` | anfitrión o admin, fuera de partida | `{ settings: { rounds: 5/8/10, answerSeconds: 60/90/120 } }` (se normaliza a valores permitidos) |
| `resetDeck` | anfitrión o admin, fuera de partida | — ; rebaraja las 55 tarjetas |
| `start` | anfitrión o admin | — ; de 2 a 8 conectados. Tras una partida, juegan quienes aceptaron la revancha, el anfitrión y quien la inicia |
| `draft` | jugador de la partida, ronda abierta | `{ words: string[8] }` (borrador privado, se recupera al reconectar) |
| `submit` | jugador de la partida, ronda abierta | `{ words: string[8] }`: exactamente 8, no vacías, sin repetir (tras normalizar), máx. 24 caracteres y solo letras, números y puntuación normal. Definitivo: no se puede cambiar |
| `ready` | jugador de la partida, en la revelación | — ; la pausa termina cuando todos los conectados están listos o pasa `UNANIMIX_REVEAL_MS` (45 s) |
| `close` | anfitrión o admin, ronda abierta | — ; cierra la ronda ya (cuentan los borradores válidos) |
| `next` | anfitrión o admin, en la revelación | — ; pasa a la siguiente ronda |
| `end` | anfitrión o admin, en partida | — ; termina la partida (la ronda abierta se puntúa) |
| `rematch` | cualquiera, al terminar | `{ accept?: boolean }` |
| `kick` | anfitrión o admin, fuera de partida | `{ playerId }` |
| `mode` | anfitrión o admin, fuera de partida | `{ mode: 'multi' \| 'unimovil' }`; UNIMÓVIL solo si el anfitrión está solo en la sala |
| `addLocal` / `removeLocal` | anfitrión o admin, en el lobby UNIMÓVIL | `{ name }` (1-20 caracteres, sin repetir) / `{ playerId }` (ids `L:…`) |

**UNIMÓVIL:** un solo móvil (el del anfitrión) con 2-8 jugadores locales. Nadie más puede entrar, no hay temporizadores (el anfitrión cierra y avanza con `close`/`next`/`end`), no hay `draft` ni `ready` y el anfitrión no se cede. `submit` lleva `actorId` (el jugador local que tiene el móvil); las palabras no vuelven al móvil hasta revelar. El estado añade `mode`, `unimovil` y `localPlayers`.

## A-X-F

Entrada con `joinRoom { room: 'axf', name, roomId }` (`'NEW'` crea sala) y reconexión con `rejoin { savedRoom: 'axf', savedId, savedRoomId, resumeToken }`, como en PERFILIA (token guardado como hash y rotado en cada entrada; una cuenta verificada recupera su plaza sin token; `sessionExpired { game, reason }` con `ROOM_NOT_FOUND`, `INVALID_SESSION`, `ACCOUNT_MISMATCH` o `KICKED`). Nadie entra con la partida empezada ni en una sala UNIMÓVIL. La sala y la plaza se deducen del socket. Cada acción se limita a 4 KiB y a una ráfaga de 20 (8 por segundo). No hay temporizadores de juego: solo los de limpieza de sala vacía y cesión del anfitrión (`AXF_HOST_GRACE_MS`).

| Evento | Dirección | Datos |
| :--- | :--- | :--- |
| `axf:action` | cliente → servidor (ack `{ ok, code?, error?, ...datos }`) | `{ type, ... }` (tabla siguiente) |
| `axf:sync` | cliente → servidor (ack) | — ; reenvía `axf:state` |
| `axf:state` | servidor → cada jugador | `{ roomId, phase: LOBBY/PLAYING/FINISHED, serverNow, me, hostPlayerId, settings: { mode, rounds, categoryId, freeText, category }, options, players[], localPlayers[], participantCount, rewarded, rewards, game }`. `game.turn.note` solo va al protagonista en multijugador y nunca en UNIMÓVIL; `game.turn.myPrediction`, solo a su autor; `game.turn.progress` da `answered`/`expected`/`answeredIds` sin valores. Las predicciones de todos solo llegan en `game.result` al revelar; `game.standings` y `game.stats`, al terminar |
| `axf:replaced` | servidor → socket anterior | la plaza se ha abierto en otra conexión |

| `type` | Quién | Datos |
| :--- | :--- | :--- |
| `settings` | anfitrión, en el lobby | `{ settings: { mode?, rounds?, categoryId?, freeText? } }`; LIBRE se valida en el servidor (2-40 caracteres, sin URL ni marcas) y UNIMÓVIL exige que el anfitrión esté solo |
| `addLocal` / `removeLocal` | anfitrión, lobby UNIMÓVIL | `{ name }` / `{ playerId }` |
| `start` | anfitrión | — ; con un participante es práctica |
| `startTurn` | anfitrión | — ; el servidor sortea la nota (uniforme 1-10, `crypto.randomInt`) |
| `peekNote` | anfitrión, UNIMÓVIL | — ; el ack trae `{ note, protagonistId }` hasta que se oculta |
| `hideNote` | anfitrión (UNIMÓVIL) | — ; cierra la nota y abre las predicciones |
| `predict` | quien adivina (en UNIMÓVIL, el anfitrión con `playerId` local) | `{ value: 1..10 }`; una sola vez, sin cambios |
| `reveal` / `next` | anfitrión | revela cuando han respondido todos los conectados / pasa de turno o termina |
| `postpone` | anfitrión | pasa al final el turno de un protagonista desconectado (conserva nota y predicciones) |
| `finish` | anfitrión | termina antes de tiempo: clasificación sin Xarcoins |
| `rematch` / `kick` | anfitrión | vuelve al lobby con la misma configuración / expulsa en el lobby |

Xarcoins (`activityRewards`, una vez por `gameId`): solo multijugador con 2 o más participantes y partida completa; 5 por participar y 5 más a los ganadores (empate: todos).

## SUBASTAX

Entrada con `joinRoom { room: 'subastax', name, roomId }` (`'NEW'` crea sala) y reconexión con `rejoin { savedRoom: 'subastax', savedId, savedRoomId, resumeToken }`, igual que A-X-F (token guardado como hash y rotado; una cuenta verificada recupera su plaza; `sessionExpired` con `ROOM_NOT_FOUND`, `INVALID_SESSION`, `ACCOUNT_MISMATCH` o `KICKED`). De 2 a 6 jugadores; nadie entra con la partida empezada ni en una sala UNICELULAR. La sala y la plaza salen del socket. Cada acción se limita a 8 KiB (cabe la lista de LIBRE) y a una ráfaga de 20 (8 por segundo). Subasta abierta: cada subida se difunde al momento. Sin temporizadores de juego.

| Evento | Dirección | Datos |
| :--- | :--- | :--- |
| `subastax:action` | cliente → servidor (ack `{ ok, code?, error? }`) | `{ type, ... }` (tabla siguiente) |
| `subastax:sync` | cliente → servidor (ack) | — ; reenvía `subastax:state` |
| `subastax:state` | servidor → cada jugador | `{ roomId, phase: LOBBY/PLAYING/FINISHED, me, hostPlayerId, settings: { mode, auctions, themeId, freeLabel, freeItems (solo al anfitrión en el lobby), theme, themeReady, themeError, freeItemCount }, options, players[], localPlayers[], participants[], rewardNote, rewards, game }`. `game.phase`: `BIDDING`/`RESOLVED`/`FINISHED`. `game.auction`: `highBid`, `leaderId`, `leaderName`, `log` (últimas 8 subidas), `outcome` y `canRaise` (pasos +1..+4 con su importe y si el espectador puede usarlos); `game.summary` al terminar |
| `subastax:replaced` | servidor → socket anterior | la plaza se ha abierto en otra conexión |

| `type` | Quién | Datos |
| :--- | :--- | :--- |
| `settings` | anfitrión, en el lobby | `{ settings: { mode?, auctions? (8-20), themeId?, freeLabel?, freeItems? } }`; bloqueado al empezar. LIBRE exige nombre (2-40) y al menos 20 artículos distintos |
| `addLocal` / `removeLocal` | anfitrión, lobby UNICELULAR | `{ name }` / `{ playerId }` |
| `start` | anfitrión | — ; congela la temática y baraja el mazo (`crypto.randomInt`) |
| `raise` | cada jugador, MULTIJUGADOR | `{ step: 1-4, expected? }`: puja actual + step, sin pasar del saldo ni superarse a sí mismo; si `expected` ya no es la puja actual, `stale_bid` |
| `close` | anfitrión, MULTIJUGADOR | adjudica a quien lleva la puja por su importe (sin pujas: sin adjudicar) |
| `assign` | anfitrión, UNICELULAR | `{ playerId, price: 1..saldo }` o `{ playerId: null }` (sin adjudicar); se puja hablando |
| `next` | anfitrión | siguiente carta o final |
| `rematch` / `kick` | anfitrión | vuelve al lobby (se puede cambiar de temática; todos vuelven a 20 monedas) / expulsa en el lobby |

Xarcoins (`activityRewards`, una vez por `gameId`): 5 a cada participante al completar todas las subastas. En UNICELULAR solo la plaza del dueño del móvil y solo si tiene cuenta. Si quedan menos de dos jugadores, la partida se cierra sin Xarcoins. Si se va quien lleva la puja, la puja vuelve a la mejor oferta de los que siguen.
