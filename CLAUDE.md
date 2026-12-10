# Guía del repositorio

Resumen técnico de Xarlie's Arcade para quien trabaje en el código. Las reglas detalladas de rangos y límites de salas están en `AGENTS.md`; el mapa de Guerra 7, en `ARCHITECTURE.md`.

## Resumen

**Xarlie's Arcade** (xarliesarcade.com) es una plataforma web de party games multijugador en tiempo real, pensada para jugar desde el móvil. Incluye cuentas con rangos, economía de puntos, avatares ("monigotes"), torneos y un gestor estadístico de Mus. Es una SPA servida por un único proceso Node con Socket.IO.

## Stack

- **Backend:** Node.js (CommonJS, Node 26 en producción, 20+ como mínimo), Express 4, Socket.IO 4.7, EJS. Gestor de paquetes: npm.
- **Frontend:** JS plano en `public/js/` (sin bundler) + Chart.js por CDN. El cliente de Mus está hecho en Vue 3 + Vite (`mus-frontend/`, compila a `public/vue-mus/`).
- **BD:** SQLite `arcade.db` mediante `better-sqlite3` (síncrono). Hay además datos en JSON sueltos en la raíz (`guerra7_*.json`, `ranking_contexto.json`, `announcements.json`, `pending_requests.json`...).
- **Servicios:** `argon2` (hash de contraseñas), `nodemailer` (cola outbox SMTP), `pdfkit` (actas de torneos), `rcon-client` (Minecraft RCON), `axios`/`cheerio` (Contexto).
- **Despliegue:** PM2 en fork mode (`xarliesarcade` → `server.js`, que arranca al iniciar la máquina vía `pm2-ubuntu.service`) detrás de nginx (`/etc/nginx/sites-available/xarliesarcade`). nginx hace de proxy a `localhost:3000` con upgrade de WebSocket y SSL de Certbot; los dominios `.net` y `.es` redirigen a `.com`. En PM2 también corre `tunel-cf` (túnel de Cloudflare). La configuración va en `.env` (PORT, SMTP, RCON).

## Estructura de directorios

| Ruta | Para qué sirve |
| :--- | :--- |
| `server.js` | Entrada única: Express, Socket.IO, sesiones/login, admin, avatares, puntos y registro de juegos (`gamesModules`) |
| `games/` | Backend de cada juego (un módulo por juego); `utils.js` contiene helpers compartidos |
| `lib/` | Autorización y rangos (`socketAuthorization.js`), guardia de sockets, contraseñas, puntos, recompensas, avatares, emails, versión |
| `lib/guerra7/` | Motor de Guerra 7: combate, habilidades, simulador, campaña, clasificación, API REST |
| `views/` | `index.ejs` (SPA), `partials/` (hub, login, admin, modales, scripts) y `games/` (una vista por juego) |
| `public/` | Estáticos: `js/` (clientes de cada juego), `css/`, `img/games/`, `fonts/`, `tier_media/`, `vue-mus/` (build), `map-editor/` (editores de mapas de Guerra 7) |
| `mus-frontend/` | Código fuente Vue/Vite del cliente de Mus |
| `test/` | Tests `node:test`; `helpers/loadGameIsolated.js` aísla la BD |
| `scripts/` | Runners de tests (`run-game-tests.js`, `run-all-tests.js`) y e2e (`e2e/livehub-socket-e2e.js`) |
| `docs/`, `*.md` raíz | Documentación: `ARCHITECTURE.md`, `SOCKETS.md`, `TESTING.md`, `UI_GUIDELINES.md`, `AGENTS.md`... |
| `backups/` | Ignorada por git: `archivo-guerra7-backups-*.tar.xz` (copias manuales de Guerra 7 del 4 al 7 de diciembre de 2026, verificadas) y una copia de la BD. No es código vivo |

## Comandos útiles

```bash
npm start                                         # node server.js (PORT, por defecto 3000)
npm test                                          # suite completa: node --test test/*.test.js
node --test test/ranksAndPermissions.test.js      # un único archivo
node --test --test-name-pattern="<texto>" test/<f>.test.js   # un único caso
npm run test:game -- <juego>                      # tests de un juego (claves en scripts/run-game-tests.js)
npm run test:contracts                            # smoke test de registro de módulos
cd mus-frontend && npm run build                  # compila el cliente Vue de Mus
pm2 restart xarliesarcade                         # despliegue (solo tras pasar npm test + ranksAndPermissions)
pm2 logs xarliesarcade
```

No hay linter ni build para el servidor ni para `public/js/`.

## Funcionalidades

- **Autenticación:** nicks protegidos con Argon2id, alta con aprobación manual de un admin, sesión persistente con `arcade_session_token` (tabla `sessions`) y recuperación de contraseña por email.
- **Rangos** (`lib/socketAuthorization.js`): `ANONYMOUS`, `REGISTERED`, `HABITUAL`, `WHITELIST` (incluido en `mus_whitelist`) y `ADMIN` (lista fija de super admins). Se derivan solo de la verificación de contraseña en el servidor. Junto al nombre no se muestra ningún símbolo de rango. **Habitual** se da solo al cumplir `HABITUAL_GOAL` (`lib/rankPerks.js`, `lib/habitualAuto.js`); el admin puede darlo o quitarlo a mano y, si lo quita, no vuelve solo (`habitual_overrides`).
- **Sellos privados** (`lib/userTags.js`): `musero`, `fifero`, `tierlistero`. No son rangos: dan acceso a Mus, FIFA y Tier List (sustituyen a la Whitelist para eso), solo los ven la propia cuenta y el admin, y se ponen/quitan desde el panel. Para añadir uno basta una entrada en `TAGS`.
- **Puntos y rankings:** economía de puntos/recompensas (`lib/playerPoints.js`, `accountPoints.js`, `activityRewards.js`), tienda de cosméticos, estadísticas por sala, ranking de Contexto, ELO/WR de Mus y clasificación de campaña de Guerra 7.
- **Salas y websockets:** casi toda la lógica va por Socket.IO, con salas en memoria. `lib/socketEventGuard.js` limita los paquetes a 256 KiB y aplica un token bucket por conexión. El hub en vivo permite monitorizar y cerrar salas.
- **API HTTP (mínima):** `/` (SPA), `/api/guerra7/{scenario,world,battles}`, `/api/maps/volcanic` y `/api/guerra7/maps[/:mapId/{geometry,world,scenario}]`.
- **Panel de administración** (`views/partials/admin.ejs` + handlers en `server.js` + `public/js/adminPanel.js`): aprobación de cuentas, BD, analytics, sellos, Habitual manual, desbloqueo de artículos, anuncios y **fondo de pantalla general** (`lib/appBackground.js`: fondos predefinidos o color propio, guardado en `app_background.json`, ignorado por git, y difundido con `app:background`).
- **Temas claro/oscuro:** `public/js/settings.js` reescribe las reglas `prefers-color-scheme` según el tema elegido (cambia en caliente). `public/css/theme-legibility.css` (se carga el último) corrige colores en línea ilegibles en cada modo; **no se edita a mano**: se genera con `node scripts/build-theme-legibility.js` (los arreglos concretos van en `scripts/theme-legibility.extra.css`).
- **Final de sala:** `public/js/roomFinale.js` muestra el ganador y el podio al terminar las salas.
- **Avatares** (`public/js/avatar.js`, `lib/userAvatars.js`): solo para `REGISTERED` o superior.
- **Versión:** `version.json` (`temporada.juegos.misc.fixes`), igual que en `package.json`. Los commits de release siguen el formato `Release vX.Y.Z.W`.
- **Novedades** (`public/js/changelog.js` + `public/css/changelog.css`): al tocar la versión del hub se abre una pantalla con los cambios de cada versión, con «Anterior»/«Siguiente». En cada release se añade una entrada al principio de `CHANGELOG`, en lenguaje sencillo y sin detalles técnicos; las versiones posteriores a la publicada no se muestran y `test/changelog.test.js` exige que la versión de `package.json` tenga su entrada.

## Juegos y salas

Todos los juegos tienen tres piezas: backend `games/<clave>.js`, vista `views/games/<vista>.ejs` y cliente `public/js/<clave>.js`. Las imágenes están en `public/img/games/`.

| Juego | Clave / archivo | Descripción | Multi |
| :--- | :--- | :--- | :---: |
| El Impostor | `impostor` | Palabra secreta; el impostor no la conoce (con pista opcional). Empezada la ronda, el anfitrión da la victoria a civiles o impostores | ✅ |
| El Lobo | `lobo` | Hombres lobo con roles nocturnos (Vidente, Niña, Cupido, Cazador) | ✅ |
| El Falso Artista | `pinturilloImp` (vista `pinturillo`) | Lienzo compartido en tiempo real; el impostor dibuja a ciegas | ✅ |
| Dark Stories | `darkstories` | Misterios macabros con progreso por jugador en SQLite | ✅ |
| Tabú | `tabu` | Adivinar sin decir las palabras prohibidas; por equipos y con catálogo en BD. Modo **unicelular**: un solo teléfono unido a la sala, que va rotando; los 5 puntos del Arcade son solo para esa cuenta | ✅ |
| Cifras y Letras | `cifrasyletras` (vista `cyl`) | Cálculo con 6 números y palabra más larga con 12 letras | ✅ |
| Contexto | `contexto` | Adivinar una palabra por proximidad semántica (API externa); ranking persistente | ✅ |
| Trivial | `trivial` (+ `trivial_data.js`) | Tablero tipo rueda de 42 casillas y 6 categorías | ✅ |
| Orden | `orden` | Cooperativo: ordenar cartas ocultas a base de sugerencias (máx. 12) | ✅ |
| Anécdotas | `anecdotas` | Historias anónimas; se vota quién es el autor | ✅ |
| El MÁS... | `elmas` | Votación social sobre los participantes, con gráficas | ✅ |
| Torres | `torres` | Cada jugador ve las palabras de los demás pero no la suya | ✅ |
| Consejo de Sabios | `consejo` | Debates por temática con portavoz aleatorio | ✅ |
| Fiesta | `fiesta` (+ `fiesta_data.js`) | Retos grupales de fiesta | ✅ |
| Beber | `beber` | Registro de consumiciones con su propia whitelist (`beber_whitelist`) | Registro |
| Sudoku | `sudoku` | Sudoku diario; bonus de +20 pts para el primero | ❌ |
| PERFILIA | `perfilia` + `lib/perfilia/` + `perfilia-view.js` | Dilemas: un protagonista elige en secreto y los demás predicen; carrera con LA LÍNEA ROJA, ladrillo/MODO EXPLOSIVO y comodín; mazo en `data/perfilia/cards.json`; MULTIJUGADOR o UNIMÓVIL (un móvil compartido con jugadores locales, sin temporizador ni puntos del Arcade; `lib/unimovil.js`); empieza en beta (Whitelist) | ✅ |
| UNANIMIX | `unanimix` + `lib/unanimix/` + `unanimix-view.js` | Asociación de palabras: todos reciben el mismo tema y escriben 8 palabras; cada palabra suma 1 punto por cada otro jugador que la escribió (sin distinguir mayúsculas, tildes ni signos); mazo de 55 tarjetas en `data/unanimix/cards.json`; sin puntos del Arcade; MULTIJUGADOR o UNIMÓVIL (un móvil compartido, sin temporizador; `lib/unimovil.js`); empieza en beta (Whitelist) | ✅ |
| A-X-F | `axf` + `lib/axf/` + `axf-view.js` | Un protagonista recibe una nota secreta del 1 al 10 y dice algo de la categoría que la transmita; los demás la predicen en un abanico de colores. Adivinar: 10 − 2 × distancia (mín. 0); protagonista: 10 − 2 × \|media − nota\| redondeado (puede ser negativo). 14 categorías + LIBRE, 1-5 rondas, sin temporizadores (todo lo avanza el anfitrión). MULTIJUGADOR (5 + 5 Xarcoins), UNIMÓVIL (un móvil compartido, sin Xarcoins) y práctica individual; empieza en beta (Whitelist) | ✅ |
| Guerra 7 | `guerra7` + `lib/guerra7/` + `guerra7*.js` cliente | Estrategia por clanes: lobby, 8 clanes únicos por sala, campaña de 7 a 40 min (10 por defecto) y dificultad de la IA (Fácil/Normal/Difícil/Extremo, `RULES.aiDifficulty`; cambia la IA de batalla, la agresividad, los premios en xarcoins y, en Difícil/Extremo, la victoria por tiempo con más del 60 %), ambas con selector −/+; 3 mapas elegidos por el anfitrión en un desplegable con vista previa (volcánico, España peninsular y Archipiélago); ametrallador, instructor de palomas y ariete al conquistar capitales; tropas de clan nuevas (halcón, hondero, abanderado, trampero) y retiradas (Judas, curandero, escudero con clavos, guerrero sin escudo: siguen en `UNITS` con `retired: true`, fuera de clanes y catálogo); «Salir de Sala» libera la plaza (en guerra, la nación pasa a la IA); modo ligero automático (`public/js/guerra7-perf.js`: Firefox, reducir movimiento, ahorro de datos o menos de ~36 fps → clase `g7-lite`, sin filtros ni animaciones decorativas y batalla a 30 fps; se fuerza con `localStorage['guerra7.lite']` = `on`/`off`); usa `guerra7_*.json`, `volcanic_provinces.*` y `data/guerra7/<mapa>/` | ✅ |
| Mus | `mus` + `mus-frontend/` | Gestor de estadísticas (WR/ELO), simulador de lances, oráculo y torneos con PDF; requiere el sello `musero` | Gestión |
| Torneos | `torneos` (+ `lib/tournamentChallenges.js`) | Eliminatorias, liguillas y grupos; contrarreloj de Sudoku/Wordle/Contexto, premio en xarcoins y acta en PDF | Gestión |
| FIFA | `fifa` | Registro de salas, jugadores y marcadores | Gestión |
| Tier List | `tierlist` | Clasificación colaborativa S–D con multimedia (`public/tier_media/`); requiere el sello `tierlistero` | ✅ |
| Give | `give` | Canje de XP de Minecraft por objetos y teletransportes vía RCON | Utilidad |
| Feedback | `feedback` | Buzón de sugerencias y palabras nuevas, con moderación | Utilidad |
| Analytics | `analytics` | Telemetría de uso (solo admin) | Utilidad |
| Puntos / Stats | vistas `points`, `stats` (`public/js/points.js`) | Perfil, tienda y estadísticas del jugador | — |

## Notas / precauciones

- **Invariantes que no se pueden relajar:** un `ANONYMOUS` puede tener como máximo **1 sala activa creada** (`BASE_USER_MAX_ACTIVE_ROOMS = 1`), controlado por clientUuid, IP y socket.id; sí puede unirse a salas de otros. El resto de rangos no tiene límite. Todo juego con salas debe llamar a `canSocketCreateRoom(socket)` antes de crear la sala y a `registerCreatedRoom`/`unregisterCreatedRoom`. Los permisos (admin de sala, Mus, Tier List, FIFA, Torneos, panel admin) se derivan del principal verificado del socket, **nunca** del nombre que envíe el cliente.
- **Añadir un juego:** módulo en `games/` + entrada en `gamesModules` (`server.js`) + vista incluida en `views/index.ejs` + script en `views/partials/scripts.ejs` + clave en `scripts/run-game-tests.js`. Los módulos se enganchan con `handleSocket(io, socket, emailNotifications)`, con una función legacy `(io, socket)` o con `init(io)`.
- **Caché del cliente:** al cambiar un `public/js/*.js`, sube su `?v=` en `views/partials/scripts.ejs`. Renderiza el texto de los usuarios con `public/js/htmlSafety.js` (hay tests `*ClientSafety` que lo comprueban).
- **Estado en memoria:** reiniciar PM2 cierra todas las salas activas. No se puede escalar a varios workers.
- **Tests sin tocar `arcade.db`:** usa `test/helpers/loadGameIsolated.js` (o `test/helpers/guerra7TestServer.js`). `XARLIESARCADE_TEST=1` hace que `lib/activityRewards.js` rechace cualquier BD: no lo actives con `npm test`. Varios módulos crean o migran tablas al hacer `require`.
- Antes de `pm2 restart xarliesarcade` hay que pasar `npm test` y `node --test test/ranksAndPermissions.test.js`.
- No leas ni modifiques `.env` ni `arcade.db` de producción (`arcade bak_*.db` son copias).
- **Documentación desactualizada:** README/TESTING mencionan `isoItilChallenge` y `load:iso-smoke`, que no existen en el código. `public/index_obsoleto.html` y `*.bak` son restos.
