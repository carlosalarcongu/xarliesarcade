# Progreso de modernización

## Estado actual — modernización en curso

- Leído `MODERNIZATION_PLAN.md`, inspeccionado `git status` antes de cambios y preservado el trabajo previo (cambios en `announcements.json`, paquete, integración de ISO y `AGENTS.md`).
- Inventariados 23 módulos de juego, sus eventos de entrada, contratos de Socket.IO, frontend asociado y persistencia inicial en [AUDIT.md](AUDIT.md).
- Confirmados backend Express/EJS + Socket.IO, SQLite local, recursos JSON/archivo, frontend estático y subapp Vue/Vite; no se leyeron secretos ni filas de datos.
- Riesgos iniciales prioritarios documentados: autenticación administrativa basada en payload cliente, contraseña en texto plano, XSS probable, contrato roto de entrada de Trivial, límites Socket.IO y Axios no declarado.
- Evidencia disponible: suite actual de 10 tests dedicada a ISO & ITIL Challenge. No existe una suite global; no se ha probado runtime de juegos legacy ni UI en navegador.
- Auditoría inicial, batería incremental, controles de seguridad y mejoras base del hub documentados abajo. El alcance global sigue incompleto: gran parte de los juegos todavía solo tiene pruebas de contrato y no pruebas de gameplay, carreras o carga.

## Hito 2: infraestructura inicial de pruebas (parcial)

- Añadidos `npm test`, `npm run test:contracts` y `npm run test:game -- <juego>`; los módulos antiguos de DB se cargan con SQLite redirigido a un directorio temporal.
- 22 contratos heredados verifican carga y registro de eventos. Son smoke tests, no prueban las mecánicas, permisos, carreras o reconexiones de esos juegos.
- Suites detalladas actuales: ISO Challenge (10 casos), Trivial (5) y Orden (4). Hay 41 casos declarados/registrados al sumar esas suites y los 22 contratos generados.
- Trivial: corregido el `handleJoin` circular que bloqueaba el alta; protegidos payloads/acciones fuera de orden y temporizador de dado al cambiar de fase.
- Orden: corregidas validaciones de sala, nombre, configuración y sugerencias; limitado a 12 jugadores para impedir entradas sin límite y combinaciones que pueden atascar generación de valores.
- Consejo: validación de acciones/valores/nombres y límites; su lista usa `textContent` en vez de concatenar nombres dentro de `innerHTML`.
- Verificación: `npm test` pasa; comandos individuales de Trivial y Orden pasan; `node --check` de sus archivos pasa.
- Cobertura declarada en ese hito: 74 casos superados (10 ISO, 6 Trivial, 4 Orden, 3 Consejo, 4 Contexto, 3 escape/renderizado compartido, 22 contratos de carga, 16 rechazos de acción nula, 4 verificaciones de autorización Socket.IO y 2 permisos de sala).

## Hito 3: primera capa de interfaz compartida (parcial)

- Hub: CSS en capas responsive para móvil/tablet/escritorio, foco visible, zoom del navegador habilitado y movimiento reducido respetado; tarjetas enfocables por teclado.
- Eliminado el `user-select:none` global que impedía copiar texto en todos los juegos; la restricción debe aplicarse puntualmente a controles que la necesiten.
- Vite Mus: `npm run build` pasa, con advertencia de referencia existente a `/css/image.png` que se conserva para resolución en runtime.
- Compilación EJS de plantillas pasa. No hubo validación visual en navegador.

## Hito 4: validación y mitigación inicial (parcial)

- Añadidas pruebas de Orden para room key maliciosa, valores de configuración inválidos, acciones malformadas, dirección de voto inválida, flujo de inicio y límite de jugadores.
- Añadidas pruebas de Consejo para entrada, valores malformados, límite/recorte de nombres y comprobación de renderizado textual seguro.
- Las pruebas de payload nulo detectaron y corrigieron desreferencias en `mus_action`, `tierlist_action`, `contexto_action`, `fiesta_action` y `fifa_action`; el conjunto quedó en 65 casos superados después de añadir además el ciclo de dado/turno de Trivial y las comprobaciones del principal de socket.
- La autorización global se movió a un principal por socket tras verificación de contraseña, con tests del helper y verificaciones de wiring. Se requiere extender este patrón a cada módulo con permisos propios.
- Añadido Axios como dependencia raíz porque `games/contexto.js` lo requiere directamente. `npm audit fix --ignore-scripts` corrigió dependencias transitivas; un override compatible de `qs` permitió que npm reportara 0 vulnerabilidades en el lockfile. No se aplicó ningún cambio mayor explícito ni se ejecutaron scripts de instalación.
- Los handlers administrativos globales ahora derivan el rol desde `socket.data.authenticatedUsername`, que se establece solo tras `verifyPassword`. Las operaciones SQL, anuncios, solicitudes de acceso y whitelist ya no aceptan por sí solas el nombre indicado en su payload. Se protegieron además entradas malformadas de sesión/registro. Los juegos que todavía usan `data.admin`/`data.user` requieren migración individual.
- Contexto valida el permiso de reinicio del ranking en el servidor; el ranking y las palabras externas se renderizan escapadas/como nodos de texto. Las pruebas de seguridad específicas pasan.
- Contexto rechaza palabras/tamaños/IDs de partida malformados antes de llamar a la API externa; la prueba verifica que no hay solicitud de red para payloads inválidos.
- Lobo y Tabú ya no otorgan administración de sala por elegir literalmente el nombre `admin`; preservan al creador de la sala y reconocen a admins cuya identidad Socket.IO fue validada. Tests dedicados cubren ambos casos.
- Añadido `public/js/htmlSafety.js` como escape compartido; cubre nombres/palabras/chat de Impostor, El MÁS, Anécdotas, Contexto, Lobo, Orden y Torres. Se corrigieron los sinks identificados en esos caminos, pero aún quedan renderizadores dinámicos sin auditar.
- Se detectó que la carga del módulo Dark Stories ejecuta seeds contra SQLite al importarse. El harness confirma que las escrituras van a la DB temporal; los logs aparecen durante la suite. Debe eliminarse este efecto lateral de inicialización en un hito separado con tests.
- Seguridad aún pendiente: varios módulos de juego todavía aceptan `data.admin`/`data.user`, el almacenamiento de contraseña/sesión necesita rediseño compatible y hay sinks `innerHTML` en otros juegos. El resultado de auditoría de npm no valida la seguridad de la lógica restante.

## Hito 5: primer baseline de carga aislado

- Añadido `npm run load:iso-smoke`, que ejecuta el motor ISO localmente sin abrir sockets de red ni DB.
- Cinco ejecuciones de 80 salas × 10 jugadores: 44.21–61.92 ms y +2,029,936–2,226,520 B de heap observado.
- La variación confirma que hace falta repetir en un host controlado para comparar cambios; no valida transportes, payload real, carga HTTP, todos los juegos ni capacidad de producción.

## Hito 6: validación de este ciclo

- `npm test`: 74/74 casos pasados.
- `node --check` en todos los archivos JavaScript del repositorio (excluyendo `node_modules`): pasó.
- Compilación de todas las vistas EJS y `git diff --check`: pasaron.
- `npm run build` en `mus-frontend/`: pasó; permanece la advertencia de Vite sobre `/css/image.png` que se resuelve en runtime.
- El árbol npm reportó cero vulnerabilidades después de alinear `node_modules` con el lockfile. No se inició/reinició el servidor ni se alteró infraestructura.
- No se ejecutaron tests visuales de navegador. Los 22 contratos legacy continúan sin pruebas completas de gameplay.

## Hito 7: autorización administrativa en módulos con datos persistentes

- Analytics autoriza lectura/borrado desde el principal validado del socket, no desde `data.admin`, y valida la estructura de borrado y visitas a sala.
- Beber protege gestión de whitelist y borrado con identidad autenticada y valida payloads de altas.
- Feedback limita lectura, edición y borrado a sockets autorizados; los campos editados tienen límites de tamaño.
- FIFA valida campos de salas/jugadores/partidos y exige principal autenticado para borrar partidos y crear backups; se conserva la allowlist `fifero`, `xarlie`, `administrador m`.
- Tierlist ya no confía en el nombre declarado para editar/borrar citas; el nombre de voto sigue siendo identidad pública y no concede privilegios.
- Añadidas pruebas de regresión para suplantación en Beber/Feedback/FIFA y payloads malformados de Analytics. Resultado final ejecutado: `npm test`, 79/79 pasaron.
- Aún quedan permisos declarados por cliente en Mus y Torneos, además del modelo de autenticación/sesión heredado.

## Hito 8: hardening de entrada y XSS persistente en Feedback

- El servidor rechaza payloads malformados y tipos no válidos, limita tamaños de autor/contenido, genera UUIDs y limita la lectura del panel a 500 elementos.
- El panel administrativo construye nodos DOM y asigna valores con `textContent`; se eliminaron interpolaciones de texto almacenado en HTML y atributos inline.
- Prueba nueva verifica rechazo de entrada inválida y renderer sin interpolación HTML dinámica. `npm test`: 79/79 pasaron en ese hito.
- Sin validación visual de navegador. La suite específica de FIFA comprobó contrato/entrada malformada; la prueba de autorización FIFA corre en `npm test`.

## Hito 9: contratos contra payloads malformados en juegos legacy

- Los 16 manejadores legacy con una acción principal ahora reciben en contrato pruebas adicionales para arrays, strings y objetos con acción desconocida y campo de 4 KiB.
- `npm run test:contracts`: 86/86 pasaron. La suite completa `npm test`: 127/127 pasaron en ese hito.
- Estas pruebas detectan errores de forma/excepciones; no demuestran validación semántica, permisos ni jugabilidad de los 16 juegos.
- `node --check` global y `git diff --check` pasaron; compilación de las 32 plantillas EJS pasó. Build Vite de Mus pasó en este ciclo de modernización; no hubo cambios en `mus-frontend/` después de ese build.

## Hito 10: sinks HTML adicionales en juegos

- Se escaparon nombres de participantes, etiquetas de categorías y resumen de roles en Falso Artista; nombres y puntuación MVP en Tabú; palabras auxiliares en Torres.
- Se extendió el test de sinks compartidos a Falso Artista y Tabú. La suite completa volvió a pasar: 127/127.
- La auditoría aún detecta sinks potenciales en Mus, Torneos, Trivial, páginas de administración y otras pantallas. No hay prueba visual ni exploración DOM con navegador.

## Hito 11: permisos de servidor en Torneos

- Alta requiere una identidad verificada de usuario registrado o administrador; el creador se toma del principal Socket.IO, no del payload.
- La consulta filtra torneos privados en servidor. Edición respeta `isPublicEdit`, lista autorizada, creador autenticado y administrador; borrado queda limitado a creador o administrador.
- Se validan entradas de creación, resultados y byes; randomizar cuadros con resultados ya registrados está bloqueado. El cliente escapa títulos/creadores/participantes e IDs y usa activación de tarjetas accesible por teclado.
- Prueba aislada cubre creación, privacidad, edición pública, modificación y borrado no autorizado; suite completa ejecutada en ese hito: 128/128.
- Riesgo de compatibilidad: creadores/editores que dependían de nombres no registrados en vez de autenticar su cuenta ahora necesitan autenticarse; los torneos públicos editables siguen editables públicamente.

## Hito 12: inicialización explícita del catálogo de Dark Stories

- Se movieron creación de tabla y `INSERT OR IGNORE` desde la carga del módulo a `init(io)`, que el servidor llama al iniciar su registro de módulos.
- La transacción sigue siendo idempotente y conserva las filas existentes; no se borran ni migran datos.
- Test aislado llama `init` dos veces y confirma que el catálogo conserva sus 45 IDs. Suite completa: 129/129 pasaron en ese hito.

## Hito 13: regresión de permisos en Analytics y Tierlist

- Pruebas runtime confirman que un payload con `admin: "xarlie"` o `user: "xarlie"` no autoriza borrados en Analytics/Tierlist.
- Última ejecución global: `npm test`, 130/130 pasaron.

## Hito 14: regresión de puntuación y timers en Anécdotas

- Anécdotas ahora rechaza acciones y nombres malformados, bloquea la apropiación del rol por nombres reservados, valida votos y evita resolver dos veces la misma ronda.
- Los timers de revelación/podio se cancelan al reiniciar o eliminar una sala; callbacks obsoletos comprueban la fase actual antes de cambiar el estado.
- Prueba de ciclo simula dos participantes, rechazo de suplantación, voto, puntuación única y reset. `npm test`: 131/131 pasaron.
- Pendiente: la identidad de reconexión heredada usa un UUID enviado por el cliente; se necesita un token de reanudación generado por servidor para eliminar esa suplantación sin romper reconexiones existentes.

## Hito 15: validación de lobby en Tabú

- Tabú rechaza acciones malformadas en una sala existente, limita equipos a BLUE/RED y valida rangos de ronda, duración, saltos y pausa antes de aplicar un cambio atómico de ajustes.
- Test verifica payload null, equipo inválido, no mutación parcial y cambios válidos. `npm test`: 132/132 pasaron; `npm run test:game -- tabu`: 2/2 pasaron.

## Hito 16: guardas activas y configuración segura en Lobo

- Lobo, Impostor y El MÁS descartan acciones nulas/no objeto aun cuando la sala ya existe.
- En Lobo, `updateSetting` solo acepta seis booleanos conocidos o `wolvesCount` entero dentro del máximo de jugadores; se elimina la asignación dinámica que permitía tocar `__proto__`.
- Test de sala activa demuestra rechazo de null y clave arbitraria y aceptación de ajuste booleano permitido. `npm run test:game -- lobo`: 2/2; `npm test`: 133/133.

## Hito 17: privilegios de sala en Impostor, El MÁS y Falso Artista

- Los roles de moderador ya no se conceden por escoger `xarlie`, `administrador m`, `musero` o `japa`; solo el creador y un principal de plataforma verificado pueden recibirlos.
- Impostor, El MÁS y Falso Artista rechazan acciones null/no objeto dentro de una sala activa.
- Test de sala para cada juego comprueba creador, nombre falsificado, principal verificado y payload malformado. Los comandos individuales pasan 6/6; `npm test`: 134/134.

## Hito 18: roles de sala en Torres, Cifras y Letras y Orden

- Los nombres de administradores globales dejaron de conceder el rol en Torres, Cifras y Letras y Orden; ahora hace falta ser creador de la sala o usar un principal verificado.
- Torres y Cifras y Letras descartan acciones malformadas en sala activa; Orden ya tenía la guarda.
- Suite de roles compartida se ejecutó con cada comando individual (`torres`, `cifrasyletras`, `orden`), 6/6 o 5/5 con su suite propia; suite global 134/134.

## Hito 19: autorización de Mus y validación global

- `mus_action` ahora identifica al administrador mediante el principal autenticado del socket. Las operaciones de salas/partidas verifican la whitelist en SQLite usando esa identidad, y la propiedad de una partida se asocia a quien la creó desde la sesión; el payload ya no puede fingir admin o propietario.
- La eliminación de PDF de torneo también requiere un administrador verificado y valida los argumentos. Se añadió una prueba con SQLite temporal para falsificación de permisos, administración real, usuario permitido y propiedad de partidas.
- Verificación ejecutada: `npm test` 135/135; `npm run test:contracts` 86/86; `node --check` global; compilación de 32 plantillas EJS; `git diff --check`; build Vite de Mus. El build conserva la advertencia existente de `/css/image.png` resuelta en runtime.
- Compatibilidad: las acciones administrativas de Mus requieren ahora una cuenta autenticada; las de registrar partidas requieren una identidad incluida en `mus_whitelist`. Los clientes anónimos que antes dependían de nombres declarados deben autenticarse/estar permitidos.

## Hito 20: reconexión segura en Anécdotas

- La partida entrega un token aleatorio de 256 bits al entrar y conserva solo su hash en memoria. El evento `rejoin` exige el ID de jugador y el token vigente; el UUID declarado por el cliente ya no concede identidad. Cada reconexión rota el token, por lo que el token anterior no se puede reutilizar.
- El frontend guarda el token recibido en `localStorage`, lo adjunta a la reconexión y lo elimina al caducar la sesión. La tabla pública de participantes no publica el token.
- El registro de salas de Anécdotas usa un objeto sin prototipo y rechaza claves heredadas para evitar acceso a propiedades como `__proto__`.
- Las pruebas específicas validan unión, UUID falsificado, token no válido, reconexión válida, rotación y replay, así como la clave de sala heredada. `npm run test:game -- anecdotas`: 3/3; `npm test`: 137/137.
- Compatibilidad: los clientes antiguos que no guardan el token ya no pueden reanudar una sesión existente; pueden volver a entrar con nombre nuevo. Los clientes actuales reciben/guardan el token desde el evento existente `joinedSuccess`.

## Hito 21: renderizado dinámico de Trivial

- Los nombres de equipos/miembros y los campos de tiempo, tipo y texto del historial ahora se escapan antes de insertarse en `innerHTML`; también se escapa el ID del equipo usado en el atributo del botón.
- Se añadió una prueba de regresión estática que exige estas rutas de escape. `npm test`: 138/138; validación directa de `test/htmlSafety.test.js`: pasó.
- Es una mitigación focalizada: siguen pendientes otros sinks dinámicos, especialmente en Mus, FIFA, Give, Dark Stories, administración y clientes legacy restantes. No hubo test DOM ni navegador.

## Hito 22: exclusión de sesiones concurrentes en Anécdotas

- Una reconexión con token solo se acepta si el jugador está desconectado; cada acción también comprueba que el socket actual siga asociado al jugador. Un socket antiguo o un intento de tomar una sesión conectada no puede actuar con el UUID interno.
- El alta rechaza nombres ya conectados antes de suscribir el socket a la sala, y rechaza nombres vacíos tras retirar los símbolos decorativos.
- Se añadieron pruebas para evitar takeover de una sesión activa y para confirmar que el alta rechazada no recibe estado de la sala. `npm run test:game -- anecdotas`: 4/4; `npm test`: 139/139.

## Hito 23: salida HTML de FIFA

- Competiciones, nombres de jugadores y datos de partidos almacenados ahora se escapan en selectores, clasificación, tabla de mejora y tarjetas de partido. Los IDs interpolados en botones se convierten a enteros seguros; marcadores se mantienen como valores numéricos.
- Se agregaron pruebas VM que ejecutan los renderizadores del cliente con valores XSS y verifican la salida generada; `npm run test:game -- fifa`: 7/7. `npm test`: 141/141.
- La cobertura del helper abarca ahora doce clientes de juegos, más tres renderizadores que ya usan nodos de texto. La revisión de Mus, Give, Dark Stories, administración y el resto de los clientes sigue pendiente; no se usó navegador.

## Hito 24: salida HTML de Dark Stories

- Categorías, enunciados, respuestas, nombres, identificadores y valores de progreso se escapan al generar HTML; las categorías e IDs se transportan en atributos `data-*` en vez de interpolarse dentro de cadenas JavaScript.
- Añadí una prueba VM que ejecuta el renderizado de categorías, tarjeta/respuesta y lista de completadas con valores hostiles. `npm run test:game -- darkstories`: 2/2; `npm test`: 142/142.
- No se alteró el catálogo ni los datos persistentes. Quedan otros sinks, en especial Mus, Give y administración; la prueba no usa un navegador.

## Hito 25: salidas HTML del hub y administración

- Se escaparon solicitudes de cuenta y whitelist, salas activas, nombre de perfil, tablas/resultados del panel DB y anuncios administrativos. Los IDs usados en handlers ahora viajan en atributos `data-*` y los handlers leen `dataset`, evitando interpolarlos en código JavaScript inline.
- Añadí una prueba VM del `main.js` real para solicitudes, hub, listas/tablas DB y anuncios con payloads hostiles. `npm test`: 143/143.
- La pantalla administrativa global queda mitigada en estas rutas; siguen pendientes páginas administrativas de juegos y los renderizadores XSS no inventariados de Mus/Give y otros clientes.

## Hito 26: renderizado de torneos y partidas Mus

- Se escaparon nombres de salas/jugadores/parejas/partidos y valores almacenados en cuadros de torneo, formularios de edición, selects y el registro de partidas. Los argumentos de acciones usan atributos `data-*` en las rutas de torneo revisadas.
- El indicador local de administrador ahora exige una sesión autenticada además del nombre permitido, para que la interfaz concuerde con la autorización del servidor.
- Añadí prueba VM de los renderizadores de sala, inscripción, asignación de grupos, clasificación y registro con valores hostiles. `npm run test:game -- mus`: 2/2; `npm test`: 144/144.
- Cobertura parcial: las estadísticas y varias vistas restantes de Mus aún requieren barrido de interpolaciones y pruebas; el test no usa navegador.

## Hito 27: privacidad de roles en Impostor

- El broadcast `updateState` ya no incluye el objeto privado completo de roles/palabra; solo publica `currentTurn`. Los roles y la palabra continúan enviándose mediante `privateRole` al socket del jugador correspondiente.
- Se añadió prueba con SQLite temporal y sockets falsos: inicia una partida de tres jugadores, comprueba que ningún estado público contiene rol/palabra y verifica la entrega privada a cada socket. `npm run test:game -- impostor`: 7/7; `npm test`: 145/145.

## Hito 28: privacidad de cartas en Tabú

- `updateTabuState` ahora se emite por socket: el describidor y el equipo rival reciben la carta para jugar/vigilar; los compañeros del describidor reciben `currentCard: null` y no pueden leer la palabra ni las prohibidas desde el payload.
- La prueba integra SQLite temporal, inicia una ronda y comprueba las tres vistas de socket (describidor, compañero que adivina y rival). `npm run test:game -- tabu`: 3/3; `npm test`: 146/146.
- Se ajustó el fake socket existente para modelar el room propio por ID que Socket.IO proporciona a cada conexión.

## Cierre de esta sesión: estado funcional verificado

- `npm test`: 146/146 pruebas superadas, 0 fallos.
- `npm run build` en `mus-frontend/`: compilación Vite correcta; `/css/image.png` sigue siendo una referencia resuelta en runtime.
- `node --check server.js` y `git diff --check`: correctos.
- No se inició ni reinició el servidor; no hubo despliegue. El árbol conserva los cambios previos del usuario en `announcements.json`.
- La plataforma puede arrancarse con `npm start` según la configuración local. Esta verificación no afirma que el servicio actualmente desplegado se haya reiniciado ni que se haya hecho validación visual en navegador.
- La modernización global sigue parcial: consultar «Hitos pendientes» y `AUDIT.md` antes de ampliar cambios.

## Hito 29: límites globales de eventos Socket.IO

- `server.js` configura límite Engine.IO de 256 KiB e instala middleware por socket antes del despacho a handlers.
- El guard valida el tamaño serializado del paquete y aplica token bucket aislado por conexión (ráfaga 240, reposición 180 eventos/s); el margen admite los eventos frecuentes de trazos del Falso Artista.
- Los paquetes rechazados no alcanzan el estado del juego. Se añadieron cuatro tests para tamaño, ráfaga/reposición, aislamiento por socket y serialización inválida.
- Verificación: `npm test` 150/150, `npm run test:contracts` 86/86, `node --check` en los tres archivos cambiados y `git diff --check`, todos correctos.
- Límite: esto no ofrece rate limiting distribuido, identidad global ni esquemas por evento. No se ejecutaron tests contra un servidor Socket.IO real ni pruebas visuales.

## Hitos pendientes

1. Ampliar pruebas de comportamiento por juego, cubriendo desconexión/reconexión, permisos, concurrencia, temporizadores, resultados y reinicio; los 86 contratos legacy solo validan carga, registro y rechazo básico de formas malformadas.
2. Revisar el modelo de autenticación/sesiones global y mecanismos de identidad de reconexión en los juegos restantes.
3. Extender validación/error común compatible por esquema y medir el guard con una instancia Socket.IO aislada y tráfico realista.
4. Continuar rediseño pantalla por pantalla y validar con navegador real cuando exista entorno disponible.
5. Diseñar/ejecutar carga controlada solo contra instancia aislada; documentar límites de una instancia y necesidades de escalado.
6. Actualizar arquitectura, protocolos, guía UI, resultados y tareas pendientes después de cada hito.

## Restricciones activas

- No commits, push, despliegue, reinicio de servicios o cambios en infraestructura.
- No leer ni cambiar `.env`, credenciales o secretos; no modificar ni borrar datos persistentes.
- Mantener los cambios previos del usuario. No declarar validación visual sin navegador real ni marcar tests no ejecutados como probados.
