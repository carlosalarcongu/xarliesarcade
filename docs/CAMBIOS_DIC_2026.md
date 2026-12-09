# Cambios de diciembre de 2026 (notificaciones, Contexto, Impostor, Tabú, FIFA)

- **Notificaciones globales:** `docs/NOTIFICACIONES.md`.
- **Contexto:** rediseño según `docs/references/contexto-mobile-reference.webp` (`views/games/contexto.ejs`, `public/css/contexto.css`), pistas de pago y recompensas diarias: `docs/contexto/PISTAS_Y_RECOMPENSAS.md`. El fondo pastel con cuadrícula se aplica con `body:has(#contextoScreen:not(.hidden))`.
- **El Impostor:** desaparecen la calavera (matar/revivir) y el botón «Resultados». El admin de sala (o un admin real presente) decide con **CIVILES GANAN** / **IMPOSTORES GANAN**; el servidor lo valida, guarda un único veredicto, bloquea los votos y envía el resumen a todos (también a quien reconecta). El reparto de roles no cambia.
- **Tabú:** la tarjeta se construye con nodos de texto: palabra objetivo grande en una tarjeta destacada y cada prohibida en su propia tarjeta (rejilla 2×2 centrada), sin la línea horizontal. Turnos, equipos y validación no cambian. Los nombres de jugador de esa pantalla ahora se escapan.
- **FIFA:** estadísticas solo para `WHITELIST`, `ADMIN` y admins de FIFA (`AGENTS.md` §6).
- **Barras de volver compactas:** `app.compactBackNavs()` (`public/js/main.js`) convierte al arrancar los botones de cada `.back-nav` en iconos de 40 px fijos, en columna, arriba a la izquierda, a la misma altura que el widget del usuario (`top: 10px`; `public/css/compact-nav.css`). El texto queda en `aria-label`/`title`. Los iconos van en columna, con salir/volver encima de la ayuda (`nav-btn-exit`). El título de la sala va arriba del todo, a la altura del widget, centrado en la pantalla (mismo hueco a ambos lados), en una o dos líneas; la franja mide al menos lo que la columna, así nada queda tapado. Si lo que sigue es un bloque, baja lo que mide la columna. Con un modal abierto (clasificaciones, reglas) los iconos se ocultan. Contexto ya no tiene botón de volver y su fila superior sube arriba del todo, centrada y a todo el ancho (en móvil, textos cortos «Cómo jugar» y «Ranking»; el widget queda por encima). En las salas multijugador (`*Lobby`, `*Game`, `loginScreen`, `consejoScreen`, `fiestaScreen`) el nombre va en una tarjeta en una sola línea, arriba del todo a la altura del botón de salir y a 78 px de cada borde (centrada). La tarjeta se ajusta a la altura de la letra y usa los colores de la carta del juego (`public/img/games`): fondo oscuro teñido y acento vivo en borde y texto (`data-game` + `--g-bg`/`--g-accent`). El widget del usuario es independiente y desplazable: queda por encima. Fuente de cartel alta y estrecha (Bebas Neue, con Oswald de respaldo). `app.fitTitleCard` ajusta la letra (hasta 38 px en móvil y 52 px en escritorio) y el margen inferior para que nada quede bajo los iconos para que quepa. Tier List y Trivial conservan su barra (lleva título/indicadores) con el botón ya encogido. En Guerra 7, «Volver al hub» y «Volver al mapa» pasan a ser flechas.
- **Tarjetas de ranking con monigote:** `public/js/rankingCards.js` + `public/css/ranking-cards.css` (`window.ArcadeRankingCards.render`). Cada fila muestra puesto, monigote, nombre con sus personalizaciones (estilo, insignia, título, colección) y el estilo de tarjeta comprado (`ua-card-*`); al pulsar abre el perfil. Lo usan los rankings de Contexto y Sudoku.
- **Ranking de Contexto:** el servidor envía solo el top 5 y, si quien mira (sesión verificada) está fuera, su fila con su puesto real (`buildRankingView`).
- **Contexto en oscuro:** `@media (prefers-color-scheme: dark)` en `public/css/contexto.css`, igual que el resto del Arcade.
- **Estadísticas sin botones de volver:** se quitan los de volver/salir/inicio del menú «Rankings de juegos», Ranking de Puntos, Mus (flecha del banner), FIFA (se mantiene el lápiz de edición) y la clasificación de Beber. Para salir queda el botón atrás del navegador o del móvil (la app gestiona el historial).
- **Guerra 7 entra directo al lobby:** al unirse a una sala, `guerra7-campaign.js` avisa a `guerra7-combat.js` (`setCampaignRoom(true)`) y la vista muestra el lobby de la campaña aunque la modalidad global del panel sea «simulación» o el catálogo aún esté cargando (antes aparecía el campo de entrenamiento). Al salir de la sala se desactiva.
- **Contexto, «Cómo jugar»:** la regla general de la app convierte cada `<li>` en una tarjeta flexible y partía el texto en columnas con las negritas; ahora cada punto es un bloque de texto normal.
- **Sin «cómo jugar» en las salas multijugador:** se quita el botón ❓ de los lobbies y partidas (Impostor, Lobo, Falso Artista, Tabú, Cifras y Letras, Orden, Torres, Anécdotas, El MÁS…) y de la pantalla de entrada; queda solo el de salir.
- **Sudoku con la fila de Contexto:** arriba, «📖 Cómo jugar», selector ◀ nº ▶ (nunca días futuros) y «🏆 Ranking», con el mismo estilo claro/oscuro de Contexto (`contexto.css` aplica esas reglas también a `#sudokuScreen`). El «Cómo jugar» del Sudoku es una ventana nueva con el formato del de Contexto. Se quita el botón de volver.
- **Contexto guarda el progreso de cada reto:** al entrar o cambiar de reto, el cliente pide `contexto_action { type: 'getProgress', gameId }` y recupera las palabras verdes (#0 a #300) que el jugador ya encontró, por intentos o pistas pagadas (ordenadas por cercanía). Con sesión verificada salen de `contexto_player_words` (la identidad es la de la sesión del socket, nunca la que envíe el cliente; no se admiten retos futuros). Sin sesión se guardan en el navegador (`localStorage`, clave `ctx_progress_v1:<reto>`, últimas dos semanas). Si ya acertó, aparece «¡Ya encontraste la palabra de este reto!». Una palabra ya intentada en otra visita no vuelve a sumar en el ranking semanal.
- **Sudoku sin desplegable:** el día se cambia solo con ◀ nº ▶ de arriba; debajo queda una línea fija con el Sudoku elegido y los puntos.
- **Lobby de Guerra 7 compacto:** se quitan las cintas de obra; sala, fase, duración (⏱ 10:00) y «Copiar sala» van en una sola franja; avisos, consejo, participantes (2×2) y modo de asignación ocupan menos; naciones y clanes se eligen en listas de dos columnas (en pantallas de 900 px o más, naciones y clanes van uno al lado del otro). En móvil la pantalla pasa de unos 3.400 a 2.250 px de alto. Estilos al final de `guerra7.css`, limitados a `#g7CampaignEntry`.
- **Guerra 7, sala:** el título «GUERRA 7» va en una carta como el resto de salas (Bebas Neue, colores de su carta) y el botón de salir dice «Salir de Sala». Se suprimen los avisos «Sala sincronizada correctamente» y «La guerra ha comenzado…» (el aviso solo muestra errores u órdenes en curso). Solo se ofrecen las naciones jugables; las neutrales (IA) no aparecen en la selección.
- **Guerra 7, mapa:** tocar un territorio muestra su ficha junto al mapa: la provincia (capital o no, conexiones, control y órdenes de campaña) y su país actual (tipo, provincias que controla ahora, capital y divisa). Antes la ficha estaba dentro de la enciclopedia, que no se ve en las salas; al salir de la sala vuelve a su sitio. El mapa se mueve con un dedo y se amplía o reduce pellizcando; la captura del puntero solo se toma al arrastrar, para que un toque llegue a la provincia.
- **Guerra 7, batalla:** sin selector de velocidad, sin «Teatro de operaciones», sin el texto del campo (carriles y metros), sin unidades desplegadas ni impactos y sin el pie «Archivo de proyecto · No distribuir». El tiempo solo se ve como el aro que se vacía (sin números). Atacante y defensor muestran el nombre del usuario (en campaña, el jugador de cada nación o «IA · nación»; en el entrenamiento, el jugador contra «Rival CPU»). Los seis slots van en 3 columnas × 2 filas, sin nombres; encima, centrados, el nombre completo y las stats de la tropa seleccionada.
- **Guerra 7, resumen final:** solo el ganador, los bandos enfrentados con las coronas de cada uno y la elección de tropa (retrato y nombre completo). Ya no hay botones «Ver resultado» de batallas terminadas; solo «Retomar batalla» para las que siguen en curso.
- **Guerra 7, «Salir de Sala»:** desconecta al jugador de la sala (aparece como «DESCONECTADO» y conserva su plaza y su nación) y lo lleva al hub; al volver a entrar en Guerra 7 recupera la misma plaza. El aviso al servidor se envía siempre (antes dependía de que el cliente tuviera los identificadores a mano). El mapa ya no lleva la cabecera «Teatro de operaciones · Territorios conocidos».
- **Guerra 7, 4 carriles:** las batallas pasan de 8 a 4 carriles (`RULES.battlefield.laneCount = 4` en `lib/guerra7/combatConfig.js` y `LANE_COUNT` en `guerra7-combat.js`; el servidor rechaza carriles fuera de 0–3). Los carriles ocupan todo el alto del campo y las tropas se dibujan más grandes para llenarlos (`unitScale`: 2,3 en móvil y 1,7 en escritorio, en `guerra7-combat-view.js`). El fondo pasa a `public/img/games/volcanicField4.png`, copia de `volcanicField.png` sin las 7 líneas de lava pintadas que marcaban los 8 carriles. El informe `docs/balance/guerra7-balance.md` se ha regenerado con 4 carriles.
- **Guerra 7, cabecera de batalla:** el botón de volver va en la misma línea que el título «GUERRA 7» y en campaña dice «← Mapa» (en el entrenamiento sigue «← ABANDONAR»). En campaña se oculta la barra de pausa, que no se puede usar.
- **Guerra 7, batalla en modo claro:** el reloj recupera el aro que se vacía (ámbar sobre beige, con el centro claro) y el nombre de la tropa seleccionada pasa a marrón oscuro para leerse sobre fondo claro.
- **Guerra 7, mapa de la sala:** sin la leyenda «Capital · Provincia · País neutral» y sin el rótulo «CAMPAÑA MULTIJUGADOR · ELDORIA». Debajo del mapa hay un interruptor «Arcadepedia»: activado (por defecto), al tocar una provincia aparece debajo su archivo cartográfico; desactivado, no aparece. Mientras no se toque ninguna provincia, la ficha no se muestra. La elección se guarda en el navegador (`localStorage`, `guerra7.arcadepedia`).
- **Guerra 7, sonido y vibración:** siempre activados; desaparecen sus botones y se ignora lo que quedara guardado de antes. El botón «Ver tutorial» pasa a llamarse «Consejos» y va en la franja de información de la sala, junto a «Copiar sala». Desaparece el texto «ARRASTRA PARA MOVER · PELLIZCA…» del mapa.
- **Guerra 7 en modo claro:** la sala (lobby, guerra, reserva militar) pasa a tarjetas claras con textos oscuros, la Arcadepedia corrige sus etiquetas y su bloque de control (antes, textos pálidos sobre fondo claro), y en la batalla se leen las stats de la tropa y el slot vacío. Medido con un cálculo de contraste WCAG sobre cada texto visible: sin textos por debajo de 4,5:1 (3:1 en letra grande). El modo oscuro no cambia.
- **Notificaciones en el widget:** el resumen (máximo **3 palabras**, con símbolos o siglas: «+20 pts», «🥇 1.º Sudoku», «¡Te atacan!») se ve 5 s dentro de la caja del widget, en una línea de su mismo ancho, y entra con un destello (la línea crece con un brillo que la cruza y el widget se ilumina con el color del aviso). Al pulsarlo se abre el detalle en una ventana centrada con ✕ arriba a la derecha; también se cierra tocando fuera del cuadro o con Escape. El servidor y el cliente rechazan resúmenes de más de 3 palabras o 32 caracteres (`arcadeNotifyCore.js`); los avisos pendientes guardados con el formato antiguo se reenvían con un resumen de respaldo según su tipo (`compactSummary`). Todos los resúmenes se han acortado: puntos (`+N pts`), Contexto (`+20 pts Contexto`, `🥇 1.º Contexto`, `🥈 2.º Contexto`), Sudoku (`🥇 1.º Sudoku`), bonificación del admin (`🎁 +N pts`) y Guerra 7 (`¡Te atacan!`, `Provincia perdida`, `¡Victoria!`, `<1 min`…). El aviso de «Consejos» de Guerra 7 también sale en el widget.
- **Bienvenida diaria:** cada jugador recibe una vez al día (día local, por navegador y nombre de jugador) la notificación «HOLA!» (tipo `welcome`, 👋), con el texto largo «Gracias por jugar un día más a Xarlie's Arcade.».
- **Notificación en lugar del widget:** durante los 5 s del resumen, el aviso ocupa la caja del widget y tapa el nombre, el rango y el monigote sin cambiar su tamaño (`#floatingUserWidget.has-notification`). Si el resumen no cabe, se desliza despacio (`fitSummary` + clase `is-scrolling`).
- **Puntos en todas las salas con jugadores identificables:** El Impostor, El Falso Artista, Cifras y Letras y Orden se suman a Tabú, El MÁS…, Anécdotas, Torres, Mus y Guerra 7. Dan 5 puntos por participar y +5 al ganador (en Orden, si la partida se supera), con `beginActivitySession` + `awardActivity` (`lib/activityRewards.js`): son idempotentes y cada recompensa genera su notificación «+N pts». Fiesta (todos se llaman «Fiestero»), Dark Stories (solo catálogo), Consejo (lista de nombres sin cuentas) y Tier List no tienen jugadores verificables y no dan puntos. Todas las vías que dan puntos avisan; los cargos (pistas, tienda, cambio de nombre) no.
- **Panel de admins con pestañas:** arriba, una fila de pestañas (Aprobaciones con contador de pendientes, Salas, Juegos, Puntos y registros, Novedades, Guerra 7 y Base de datos). Se ve una sección cada vez, siempre abierta, y se recuerda la última (`public/js/adminPanel.js`, `localStorage` `arcade.admin.tab`).
- **Juegos visibles en el hub:** en la pestaña «Juegos» del panel, un interruptor por juego (`lib/gameVisibility.js`, tabla `game_visibility`). Solo un admin verificado puede cambiarlos (`admin:setGameVisibility`); el cambio llega al momento a todos los clientes (`games:visibility`) y las tarjetas del hub (`data-game`) de los juegos inactivos se ocultan con `.game-off`. El servidor rechaza `joinRoom` a juegos inactivos salvo para admins, y `selectRoom` avisa con «No disponible». Las partidas en curso no se cortan. Por defecto siguen ocultos Trivial y Consejo, como antes.
- **Analytics más sencillo:** botones rápidos (Global, Esta semana, Semana pasada) junto al selector de semanas; resumen con usuarios, visitas y activos de hoy y de los últimos 7 días; ranking de juegos más visitados (al tocar uno se filtra por él); un único buscador (nick, IP o juego) y un orden (visitas, más recientes, nombre). Cada jugador ocupa una fila (nombre, hace cuánto, visitas) que se despliega con IPs, juegos, navegador y los botones de borrado. El texto de usuarios se escapa.
- **Guerra 7, «Cómo jugar» al crear sala:** `GAME_RULES.guerra7` en `main.js` (objetivo, preparación, campaña, batallas en 4 carriles y final), en la caja «📖 Cómo se juega» de la pantalla de crear o unirse a una sala, como en el resto de juegos.
- **Sudoku:** sin el título «Sudoku del día».
- **Wordle (nuevo, `wordle`):** palabra de 5 letras en 6 intentos, con la misma lógica, uso y aspecto que Contexto. Reto diario numerado (#1 = 09-12-2026, hora de Madrid) con selector ◀ nº ▶ (sin retos futuros; los anteriores se juegan sin puntos del Arcade). Pistas de pago (2 pts): descubren una letra en su sitio que no conocías y nunca la última que falta; son idempotentes por `requestId`. Recompensa del reto del día: +20, +20 al primero y +10 al segundo, en una transacción, con notificaciones «+20 pts Wordle», «🥇 1.º Wordle» y «🥈 2.º Wordle». Ranking semanal (top 5 más tu fila; 60 puntos al acertar en el 1.er intento… 10 en el 6.º) en `ranking_wordle.json`. El progreso (intentos y pistas) se guarda por cuenta. Hay «Cómo jugar», teclado en pantalla con los colores de cada letra y tema oscuro. Requiere cuenta registrada, como Contexto. Las palabras las da un proveedor tipo API (`lib/wordle/wordSource.js`: `getAnswer(gameId)` e `isValidWord(word)`): hoy, listas locales en `data/wordle/` (diccionario de unas 10.800 palabras del paquete MIT «an-array-of-spanish-words» y 606 soluciones comunes barajadas con semilla fija), porque no hay una API pública fiable de Wordle en español; se puede cambiar de fuente sin tocar el juego. La solución no llega al navegador hasta que la partida termina. Tests en `test/wordle.test.js` y `test/gameVisibility.test.js`.

### Podio de El MÁS y aviso de puntos visible (9 dic 2026)

- **Podio de El MÁS:** al terminar se muestran los 3 jugadores con más puntos. El podio viaja también en el estado de la sala (`podium`), porque `showScreen` cerraba la ventana justo después de abrirla.
- **Podio que no llegaba (El MÁS y Anécdotas):** con un jugador desconectado, `showPodium` enviaba los objetos internos de los jugadores, que llevan un temporizador. Al serializarlos se desbordaba la pila (`RangeError: Maximum call stack size exceeded`), el podio no llegaba y el proceso podía caer. Ahora solo se envían nombre y puntos.
- **Aviso de puntos tapado:** el aviso llega al terminar la partida, pero la ventana de resultados (`.modal-overlay`, z-index 100000) tapaba el widget (99999). Mientras hay aviso, el widget sube a 100002.
- **Barra vertical eliminada:** el aviso ya no lleva barra vertical (`border-left`); solo queda la barra horizontal que se acorta.
- **Test:** `test/podiumAndNotifyLayer.test.js`.

### Puntos por visita y Wordle con base de datos (9 dic 2026)

- **+5 pts por visita:** cada cuenta verificada suma 5 puntos al abrir el Arcade (al restaurar la sesión o al iniciar sesión), como máximo una vez cada hora (ventana móvil de 60 minutos desde la última). `lib/visitReward.js`, tabla `visit_rewards`; el apunte va a `player_points` (fuente `bonus`, sala `arcade`) en una transacción inmediata, con `points:updated` y la notificación «+5 pts visita». Los anónimos no suman.
- **Wordle con 100 palabras en la BD:** tabla `wordle_words` (id, palabra), que se llena la primera vez con `data/wordle/palabras100.json`. El reto N usa la palabra `((N - 1) mod 100) + 1`; el #1 conserva la palabra de antes, así el progreso ya guardado sigue cuadrando. Los intentos se siguen validando con el diccionario local. El progreso (intentos y pistas) se guarda por cuenta y por reto en `wordle_player_guesses` y `wordle_hints`.
- **Wordle, letras descartadas:** en el teclado, las letras usadas que no están en la palabra aparecen tachadas con una cruz roja.
- **Tests:** `test/visitReward.test.js` y dos casos nuevos en `test/wordle.test.js`.

### Perfil: pasaporte resumido e historial de puntos (9 dic 2026)

- **Pasaporte resumido:** sin portada, franja de distintivos, código MRZ ni marca de agua. Queda una cabecera (tipo de pasaporte y nivel), un aviso de una línea con lo que permite el rango y los visados en chips de 3 columnas (icono, nombre y candado; el subtítulo pasa al `title`). Estilos en el bloque «PASAPORTE RESUMIDO» del `<style>` del perfil (`public/js/main.js`).
- **Últimas 3 ganancias:** nueva tarjeta con los 3 últimos apuntes positivos del libro de puntos (motivo, fecha y hora, +N pts). El servidor los envía en `recentEarnings` (`lib/playerRoomStats.js`).
- **Últimos 3 gastos:** la lista de compras pasa de 10 a 3 (`recentPurchases`, `LIMIT 3`).
- **Test:** `test/profileHistory.test.js`.

### Wordle de 1000 palabras, escritura en las casillas y bonificación a los conectados (9 dic 2026)

- **Wordle, 1000 palabras desde el 25-11-2026:** `wordle_words` pasa a 1000 palabras (`data/wordle/palabras1000.json`: las 606 soluciones comunes y 394 palabras comunes más, todas en el diccionario; sustituye a `palabras100.json`). El reto #1 es el del 25-11-2026 y se pueden jugar todos hasta el de hoy. La palabra del 09-12-2026 (ahora #15) es la misma que tenía ese día. `wordle_meta.words_seed` indica qué lista hay cargada; si no coincide, la tabla se vuelve a llenar.
- **Migración de la numeración:** los retos guardados con la numeración antigua (#1 = 09-12-2026) en `wordle_player_guesses`, `wordle_hints` y `wordle_daily_solves` se desplazan +14 una sola vez (`wordle_meta.epoch`).
- **Wordle sin cuadro de texto:** se escribe directamente en las 5 casillas de la fila activa (teclado en pantalla o físico). La casilla activa se resalta; al tocar una casilla se puede corregir. ⌫ borra, ← y → mueven, Intro o ENVIAR comprueban. Las casillas vacías con una pista pagada usan la letra de la pista. El botón de pista pasa a una píldora «💡 Pista · 2 pts» (en v1.2.1.0, botón pequeño bajo el teclado con confirmación).
- **Admin, +10 pts a los conectados:** en «Puntos y registros», el botón «🎁 Dar 10 puntos a los conectados» da 10 puntos a cada cuenta con sesión verificada conectada en ese momento, una vez por cuenta aunque tenga varias pestañas (`lib/onlineBonus.js`, evento `points:bonusOnline`, solo super admins). Cada pulsación lleva un `requestId` (tabla `online_bonus_events`): un reintento no vuelve a pagar. Aviso «🎁 +10 pts» a cada uno.
- **Puntos por visita:** el código estaba listo, pero el servidor no se había reiniciado desde el cambio; empiezan a contar al reiniciar PM2.
- **Tests:** `test/onlineBonus.test.js` y nuevos casos en `test/wordle.test.js`.

### Wordle: pista compacta con confirmación · v1.2.1.0 (9 dic 2026)

- **Botón de pista pequeño:** «💡 Pista» pasa a un botón diminuto abajo a la izquierda del teclado en pantalla (`.wordle-hint-mini`); desaparece la píldora grande del panel.
- **Confirmación:** al pulsarlo se abre un cuadro «¿Gastar 2 puntos en una pista?» con «Cancelar» / «Sí, gastar» (`#wordleHintConfirm`, `app.wordle.askHint`). Solo se cobra al confirmar; Escape o tocar fuera lo cierra.
- **Versión:** `package.json` → 1.2.1.0.

### Retos de días pasados: +5 puntos (9 dic 2026)

- **Contexto, Wordle y Sudoku:** acertar un reto de un día pasado da **+5 puntos** del Arcade, una sola vez por reto y cuenta, sin bonificación de 1.º/2.º. Si ese reto ya se premió en su día, no vuelve a pagar. El reto de hoy sigue igual (+20, +20 al 1.º y +10 al 2.º en Contexto/Wordle; +20 y +20 al 1.º en Sudoku).
- **Tablas nuevas:** `wordle_past_solves` y `contexto_past_solves` (una fila por reto y jugador). En Sudoku, el día pasado ya no da los 20 puntos ni la bonificación de 1.º (antes los daba); además, marcar el sudoku como completado y pagar van en la misma transacción, así que dos envíos seguidos no pagan dos veces.
- **Contexto:** cuentan todos los retos históricos de contexto.me (decisión del usuario: unos 1200 retos × 5 = hasta ~6000 puntos).
- **Versión en la página:** el hub muestra `appVersion` (de `version.json`, ahora 1.2.1.0) en vez de un texto fijo.
- **Tests:** `test/wordle.test.js`, `test/contextoRewards.test.js` y `test/sudoku.test.js` actualizados.

### Amigos (9 dic 2026)

- **Píldora «👥 Amigos · N | 🟢 N online» bajo el título del hub** (con globo rojo si hay solicitudes). «Amigos» abre los amigos conectados (las solicitudes se aceptan desde la ficha propia); «online» sigue abriendo la lista de conexiones solo para administradores.
- **Mi ficha (tocar tu monigote):** buscador de usuarios, lista completa de amigos por puntos (con «En línea» o día de la última conexión y la última sala) y, justo debajo, las solicitudes recibidas para aceptarlas o rechazarlas; después, las enviadas. En la ficha de cualquier otro jugador aparece «➕ Solicitar amistad», que pasa a «Solicitud de amistad enviada» al pulsarlo.
- **Una solicitud por pareja y sentido** (`friend_request_log`): no se puede repetir ni volver a enviar tras un rechazo o una cancelación; solo se olvida si llegan a ser amigos y luego se quitan. La otra cuenta sí puede pedirla.
- **Desde el monigote:** la ficha de cualquier jugador (sala, ranking, clasificación) muestra «➕ Solicitar amistad», «Aceptar/Rechazar», «Cancelar solicitud» o «Quitar amigo».
- **+20 puntos para los dos** al aceptarse una amistad, una sola vez por pareja (`friend_rewards`): borrar y volver a añadir no paga. Si los dos se piden amistad, se acepta sola.
- **Aviso «amigo conectado»:** único aviso de amigos; en directo, solo si no tenía otra pestaña abierta y como mucho cada 30 min por amigo (tipo `friend` en `arcadeNotifyCore.js`).
- **Salas de amigos:** al entrar en un juego, las salas creadas por un amigo salen primero, con el estilo de su tarjeta de perfil (verde si es la clásica) y el rótulo «👥 Sala de tu amigo …». El servidor añade `ownerName` (cuenta verificada que la creó) a cada sala.
- **Servidor:** `lib/friends.js` (tablas `friend_requests`, `friendships`, `friend_rewards`, `user_presence`; todo por `account_id`, sobrevive a los cambios de nombre). Última sala desde `joinedSuccess` y `registerRoomVisit`; última conexión al iniciar sesión y al desconectar.
- **Tests:** `test/friends.test.js`.

### Único administrador (9 dic 2026)

- **xarlie es el único administrador de la página.** Fuera musero, japa, administrador m, administrador g y administrador de mus de todas las listas de admin (rango ADMIN en `lib/socketAuthorization.js`, panel de cuentas `AUTH_MANAGERS`, Feedback, Analytics, Tier List, Beber, Torneos, Mus, rankings de Contexto/Wordle/Sudoku y cliente Vue de Mus). `fifero` sigue como admin propio de FIFA.
- Esas cuentas ya no entran con la contraseña de administrador: solo con una cuenta normal en `users` (musero mantiene su contraseña propia, sin rango admin). Sus nombres quedan reservados en el alta para que nadie los suplante.

### Xarcoins (9 dic 2026)

- **Los puntos del Arcade pasan a llamarse xarcoins.** Saldo, precios de la tienda de monigotes, pistas, cambio de nombre, ranking general, historial, panel de admin, avisos legales y mensajes de error dicen «xarcoins».
- **Las ganancias usan el símbolo &**: «+20 &» en avisos (`notifyPointsAwarded`, visita, bonus de conectados, Wordle, Contexto, Sudoku, Guerra 7, amistades) y en el historial de movimientos.
- Se mantienen como «pts» las puntuaciones propias de cada juego (ranking semanal de Wordle y Contexto, Tabú, El MÁS…, Anécdotas, Torneos, FIFA, Mus, Beber). Internamente nada cambia de nombre (`player_points`, `points`).

### Rango Habitual (9 dic 2026)

- **Nuevo rango `HABITUAL`** entre Registrado y Whitelist (niveles: Invitado 0, Registrado 1, Habitual 2, Whitelist 3, Admin 4). Solo lo da o lo quita el administrador desde *Usuarios registrados y rangos* (`setHabitualRank`, tabla `habitual_users`, migrada en los cambios de nombre).
- **Permisos:** todo lo de Registrado y consulta de las estadísticas de Mus (`canViewMusStats`; el servidor solo le responde a `getData`). Sin Tier List ni estadísticas de FIFA. En Mus ve «👁️ Modo consulta» y no aparecen los botones de crear sala, partida o jugador.
- **Whitelist sin referencias a Mus:** «⭐ Whitelist» en vez de «VIP Mus», «PASAPORTE VIP», caja del panel «⭐ Whitelist». Mantiene acceso completo a Mus, Tier List y todas las estadísticas.

### Ventajas por rango (9 dic 2026)

Todo sale de `lib/rankPerks.js` (tabla única) y se valida en el servidor.

| | Invitado | Registrado | Habitual | Whitelist / Admin |
|---|---|---|---|---|
| Xarcoins jugando | — | ×1 | ×1,25 | ×1,5 |
| Visita | — | +5 & | +8 & | +10 & |
| Pistas gratis Wordle/Contexto | — | 0 | 1/día y juego | 2/día y juego |
| Tienda | — | precio normal | −10 % | −20 % y exclusivos (carta Diamante VIP, fondo de palabras) |
| Amigos | — | 50 | 100 | 200 |
| Torneos al día | — | 1 | 2 | 3 (Admin: sin límite) |
| Aspecto | nombre gris | ✔ verde | 🎖️ y brillo violeta | ⭐ animada y marco en las tarjetas (Admin: 👑 y marco dorado) |

- El multiplicador se apunta aparte como «Bonus de rango …» en la misma transacción (aviso «+N & rango»). Se aplica a lo ganado jugando (activityRewards, Wordle, Contexto, Sudoku), no a la visita, regalos del admin, amistades ni bonus de conectados.
- **Progreso hacia Habitual** (orientativo, el rango sigue siendo manual): 15 días activos en 30 y 30 partidas con premio. Se ve en el pasaporte de Registrado y junto a cada cuenta en el panel de admin («🎖️ Candidato»).
- **Juegos en beta**: desde *Juegos visibles* el admin marca un juego como 🧪 Beta; solo Whitelist y Admin lo ven y pueden entrar (`gameVisibility.canEnter`).
- **Invitados**: no entran en los rankings semanales de Wordle y Contexto, no usan pistas ni guardan victorias del Sudoku, y ven «Regístrate o inicia sesión para guardar tus xarcoins y aparecer en el ranking».
- **Mus**: los datos (`mus_data`) solo se envían a quien puede verlos (Admin, Whitelist o Habitual); antes cualquier cambio se difundía a todos los conectados.
- Rango público de cada cuenta: evento `ranks:update` (`UserAvatar.rankOf`).

### Torneos con premio y contrarreloj (9 dic 2026)

- **Cupo diario por rango**: Registrado 1, Habitual 2, Whitelist 3, Admin sin límite (`tournament_create_log`; borrar no devuelve el cupo).
- **Programa de juegos**: cada enfrentamiento tiene las iteraciones que quiera el creador (máx. 12). Hay dos tipos de torneo:
  - *Resultados anotados*: juegos del Arcade (Mus, FIFA, Tabú…) que se juegan en sus salas; el resultado lo anota el organizador o los editores.
  - *Contrarreloj*: Sudoku, Wordle y Contexto dentro del torneo (`lib/tournamentChallenges.js`). Cada ronda tiene retos aleatorios iguales para todos (semilla del torneo + ronda + prueba). El crono arranca al abrir la prueba; gana cada prueba quien la resuelve antes y el servidor anota solo el enfrentamiento (empate a pruebas: más resueltas y luego menos tiempo). Las soluciones no salen del servidor hasta acabar. Estas partidas no dan xarcoins ni cuentan en los rankings diarios.
- **Premio**: hasta 100 xarcoins que pone el servidor, para el campeón, los dos primeros (60/40) o los tres primeros (50/30/20). Se paga una sola vez al pulsar «🏁 Cerrar y repartir premios», solo a cuentas registradas (movimiento `torneos` y aviso «+N & torneo»).
  - Con premio, los participantes deben ser usuarios registrados y más que los puestos premiados.
  - Con premio y resultados anotados a mano, el organizador no puede participar y solo él (y el admin) anota.
  - En contrarreloj el organizador solo puede resolver empates o abandonos del cuadro, nunca en un enfrentamiento propio; no se puede volver a sortear el cuadro ni cerrar los grupos con pruebas a medias. Una liguilla contrarreloj se cierra cuando todos han jugado o 24 h después de crearla.
- **Formato modificable**: el creador puede pasar entre eliminatorias, liguilla y grupos + eliminatorias mientras no haya resultados.
- **PDF**: botón «📄 PDF» con el cuadro (apaisado), los grupos o la clasificación, el programa y el premio (`torneos_pdf`, pdfkit).

### Guerra 7: batalla más fluida (9 dic 2026)

- **Sin tirones**: el servidor manda el estado de cada batalla cada 100 ms (antes 250 ms) y el cliente interpola durante todo el intervalo entre envíos, en vez de solo 65–145 ms.
- **Sin atravesar enemigos**: dos unidades que se acercan se movían usando la posición anterior de la otra y, si eran rápidas (caballería), se cruzaban. Ahora cada una solo cubre la mitad del hueco (`combatEngine.advanceUnit`). La liebre y las palomas siguen atravesando por diseño (`passesThroughEnemyUnits`).
- **Sin barra de vida** en el campo (ni en el texto emergente).
- **Animaciones**: andar (balanceo), atacar (golpe hacia delante, también al disparar arqueros y magos), recibir un golpe (destello) y morir (cae y se desvanece). Respetan «reducir movimiento».
- **Algo más lenta**: `RULES.speed.battlePace = 0.9` (1 s real = 0,9 s de batalla) en campaña y en partidas sueltas; el reloj y las recargas del cliente lo tienen en cuenta.
- **Cuerpo a cuerpo contra liebres y palomas**: un soldado cuerpo a cuerpo con un enemigo a su alcance se queda quieto hasta poder atacar, aunque esté recargando (antes seguía andando y las atravesaba). También alcanza al enemigo que acaba de pasarle por un paso (`battlefield.meleeReachBehindM = 0.15`), para que una liebre no salte de delante a detrás sin recibir el golpe. Las liebres siguen pudiendo pasar si llegan mientras el guerrero recarga (1 s).

## Ajustes del perfil y accesibilidad en el ordenador

- **Perfil → ⚙️ Ajustes** (`public/js/settingsPanel.js`), guardados en el navegador por `public/js/settings.js` (`localStorage` `arcade_settings_v1`), que se carga en el `<head>` tras las hojas de estilo:
  - **Color de la aplicación:** según sistema, claro u oscuro. Manda sobre el modo del móvil: reescribe las reglas `@media (prefers-color-scheme)` de todas las hojas (también las que se añaden luego) y `window.matchMedia`.
  - **Sonido:** apagado, `HTMLMediaElement.play()` no suena y los `AudioContext` se suspenden.
  - **Vibración:** apagada, `navigator.vibrate` no hace nada.
  - **Velocidad del texto de las notificaciones:** lenta (8 s), normal (5 s) o rápida (3 s), con botón «Probar aviso».
  - **Mostrar que estoy conectado** (solo cuentas): se guarda en el servidor (`user_presence.hide_online`, eventos `settings:presence` y `settings:setPresence` en `lib/friends.js`). Oculto, los amigos te ven desconectado, sin última conexión ni sala, y no reciben el aviso de conexión.
  - **Reducir animaciones.**
- **Accesibilidad** (`public/js/a11y.js`, `public/css/settings.css`): las tarjetas `<div onclick>` se alcanzan con Tab y se pulsan con Intro o Espacio; foco visible con teclado; Esc cierra la ventana superpuesta; enlace «Saltar al contenido»; el foco pasa a la pantalla nueva si el botón pulsado desaparece; nombres accesibles para botones de solo icono y `alt` en imágenes.
