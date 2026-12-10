# Xarlie's Arcade — Guía de Arquitectura, Rangos y Límites para Agentes Integrados

> **AVISO CRÍTICO PARA AGENTES DE IA / DESARROLLADORES:**
> Este documento define las reglas invariantes de seguridad, jerarquía de rangos y límites de creación de salas de **Xarlie's Arcade**. **NUNCA** elimines ni relajes estos límites al realizar refactorizaciones o añadir nuevos juegos.

---

## 1. Jerarquía de Rangos de Usuario (`lib/socketAuthorization.js`)

La autorización en el servidor se deriva exclusivamente de la verificación de contraseña en `server.js` (`verifyPassword` / `initSession`), **nunca** del nombre enviado en un payload de cliente.

| Nivel | Código (`RANKS`) | Identidad | Límite de Salas Activas | Monigote (`UserAvatar`) | Torneos | FIFA (Escritura / Estadísticas) | Mus y Tier List | Panel Admin / BD / Analytics |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | `ANONYMOUS` | Usuario base / invitado (sin contraseña) | **Máximo 1 sala activa simultánea** (`BASE_USER_MAX_ACTIVE_ROOMS = 1`) | ❌ Bloqueado | ❌ Solo ver | ❌ Sin escritura · ❌ Sin estadísticas | ❌ Bloqueado | ❌ Bloqueado |
| **1** | `REGISTERED` | Usuario registrado con cuenta verificada | **Ilimitado** (`Infinity`) | ✅ Desbloqueado | ✅ Crear/editar propios | ✅ Crear salas/partidos · ❌ Sin estadísticas | ❌ Bloqueado | ❌ Bloqueado |
| **2** | `HABITUAL` | Registrado + incluido a mano por el admin en `habitual_users` | **Ilimitado** (`Infinity`) | ✅ Desbloqueado | ✅ Crear/editar propios | ✅ Crear salas/partidos · ❌ Sin estadísticas | 👁️ Mus solo consulta (`getData`) · ❌ Tier List | ❌ Bloqueado |
| **3** | `WHITELIST` | Registrado + incluido en la Whitelist (tabla `mus_whitelist`) | **Ilimitado** (`Infinity`) | ✅ Desbloqueado | ✅ Crear/editar propios | ✅ Crear salas/partidos · ✅ Estadísticas (solo lectura) | ✅ Acceso completo | ❌ Bloqueado |
| **4** | `ADMIN` | Super Admin (solo `xarlie`) | **Ilimitado** (`Infinity`) | ✅ Desbloqueado | ✅ Control total | ✅ Control total | ✅ Acceso completo | ✅ Acceso total |

---

## 2. Reglas Invariantes de Creación de Salas

1. **Límite de Usuarios Base (`ANONYMOUS`):**
   - Un usuario base **puede crear como máximo 1 sala activa simultánea** (`BASE_USER_MAX_ACTIVE_ROOMS = 1`).
   - La identidad del propietario base se rastrea en servidor por `clientUuid` (`arcadeUUID`), IP de conexión y `socket.id` mediante `registerCreatedRoom(socket, game, roomId)`.
   - Mientras esa sala siga activa, cualquier intento de crear una segunda sala (en el mismo juego o en otro, incluso desde otra pestaña) debe ser rechazado por `canSocketCreateRoom(socket)` / `getRoomCreationStatus(socket)`.
   - Un usuario base **sí puede unirse** como participante a salas activas ya creadas por otros jugadores aunque tenga su cupo de creación ocupado.
   - Al vaciarse o cerrarse su sala (`unregisterCreatedRoom(game, roomId)` / `syncActiveRoomsSnapshot`), el usuario base recupera su cupo de 1 sala.
2. **Usuarios Verificados (`REGISTERED`, `HABITUAL`, `WHITELIST`, `ADMIN`):**
   - Pueden crear salas sin límite (`Infinity`).
   - La sesión autenticada persiste mediante `arcade_session_token` en la tabla SQLite `sessions` (`initSession` / `updateSession`).
3. **Integración de Nuevos Juegos Multijugador:**
   - Todo juego con salas propias debe validar `canSocketCreateRoom(socket)` antes de instanciar una sala nueva y registrar/liberar la sala con `registerCreatedRoom` y `unregisterCreatedRoom`.

---

## 3. Personalización de Monigotes (`public/js/avatar.js`)

- Implementado en `public/js/avatar.js` (`window.UserAvatar`) y persistido en SQLite (`user_avatars`) + `localStorage`.
- **Control de acceso:** Solo los usuarios con rango `REGISTERED` o superior (`app.isAuthenticatedUser === true`) pueden abrir el editor (`UserAvatar.openEditor`) y guardar personalizaciones (`saveUserAvatar` en `server.js`).
- **Categorías disponibles:** `hat` (12 opciones), `face` (10 expresiones), `body` (8 prendas/capas), `item` (10 objetos), `pose` (5 poses), `color` (10 colores) y `bg` (6 fondos).

---

## 4. Estructura del Proyecto y Verificación

- **Servidor y Socket.IO:** `server.js`
- **Autorización y Límites:** `lib/socketAuthorization.js`
- **Módulos de Juegos (Backend):** `games/*.js` y `games/utils.js`
- **Vistas y Clientes:** `views/index.ejs`, `views/partials/*.ejs`, `public/js/*.js`
- **Suite de Tests:** Ejecutar siempre `npm test` y `node --test test/ranksAndPermissions.test.js` antes de reiniciar PM2 (`pm2 restart xarliesarcade`).

---

## 5. Guerra 7: invariantes

- El servidor es autoritativo: nombres, identificadores, equipos y permisos enviados por el cliente nunca se dan por buenos.
- Sin multiplicadores de velocidad en batallas multijugador; la simulación individual conserva su comportamiento.
- Las recompensas del arcade se conceden con `lib/activityRewards.js` una sola vez por campaña (clave con `campaignId`).
- Los tests nunca usan `arcade.db`: `test/helpers/loadGameIsolated.js` y `test/helpers/guerra7TestServer.js` trabajan sobre una SQLite temporal.
- Al cambiar un `public/js/*.js` o `public/css/guerra7.css`, sube su `?v=` en `views/partials/scripts.ejs` o `views/partials/head.ejs`.
- El dibujo de unidades está fijado por `test/fixtures/guerra7-sprites-golden.json`; si se cambia a propósito, regenera la referencia.
- Mapa del código y contratos: `ARCHITECTURE.md` (sección Guerra 7) y `SOCKETS.md`.

---

## 6. Permisos de FIFA (diciembre de 2026)

- La consulta de estadísticas (`fifa_action` `getData`) exige `RANK_POLICIES[rank].canViewFifaStats` (`WHITELIST` y `ADMIN`) o ser administrador de FIFA verificado (`fifero`, `xarlie`, `administrador m`). Se comprueba en `games/fifa.js`; la interfaz solo lo refleja.
- Es un permiso de lectura: no da borrado, copias de seguridad ni administración. Las escrituras mantienen sus reglas (crear requiere `REGISTERED`; borrar y copias, admin de FIFA).
- Tras una escritura, `fifa_data` solo se envía a los sockets que pueden consultar (nunca `io.emit` a todos).

## 7. Economía y notificaciones

- Toda operación con puntos se valida en el servidor, en transacción, sobre `player_points`. No hay saldos paralelos.
- Las notificaciones generales las publica solo el servidor (`lib/arcadeNotifications.js`) y se entregan únicamente a las sesiones del destinatario. Ver `docs/NOTIFICACIONES.md`.


## 8. Rangos: ventajas (diciembre de 2026)

- Tabla única en `lib/rankPerks.js` (`RANK_PERKS`): multiplicador de xarcoins, visita, pistas gratis, descuento de tienda y límite de amigos. No dupliques valores en otros módulos; el cliente solo los refleja.
- El bonus de rango se apunta con `addRankBonus` dentro de la misma transacción que la ganancia.
- `HABITUAL` lo da solo el administrador (`setHabitualRank`, tabla `habitual_users`). Lee las estadísticas de Mus (`getData`) sin escribir.
- Los datos de Mus solo se envían a sockets con `canViewMusData` (Admin, Whitelist o Habitual).
- Juegos en beta: `lib/gameVisibility.js` (`canEnter`): solo Whitelist y Admin.
- Torneos por día (`tournamentsPerDay`): Registrado 1, Habitual 2, Whitelist 3, Admin sin límite. Se cuentan en `tournament_create_log` y borrar no devuelve el cupo.

## Sellos privados y Habitual automático (dic. 2026)

- El acceso a Mus, FIFA y Tier List lo dan los sellos privados `musero`, `fifero` y `tierlistero` (`lib/userTags.js`), no la Whitelist. Los admin siempre entran. Al estrenarlos, quien estaba en la Whitelist recibió los tres una sola vez (`MIGRATION_ID`).
- Los sellos no son rangos: no se muestran a otros jugadores ni junto al nombre. Solo los ve la propia cuenta y el admin, que los pone y quita desde el panel.
- `HABITUAL` se otorga solo al cumplir `HABITUAL_GOAL` (`lib/habitualAuto.js`). Si un admin lo quita, queda registrado en `habitual_overrides` y no se vuelve a dar automáticamente hasta que un admin lo dé de nuevo.
- El fondo de pantalla general solo lo cambia un admin verificado (`admin:setBackground`, `lib/appBackground.js`).
