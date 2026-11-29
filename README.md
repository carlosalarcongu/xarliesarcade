# 🎮 Xarlie's Arcade

Una plataforma web multijugador de *party games* en tiempo real, diseñada para jugar con amigos en reuniones usando los teléfonos móviles como mando y pantalla privada. Desarrollado con Node.js, WebSockets (Socket.io) y SQLite.

## 🚀 Características Principales

* **Multijugador en Tiempo Real:** Sincronización instantánea de partidas, chats, votaciones y dibujos gracias a Socket.io.
* **Mobile-First:** Interfaz responsiva diseñada como una WebApp (PWA), ideal para jugar desde el móvil con modos Claro y Oscuro adaptativos ("Botones 3D").
* **Sistema de Cuentas y Roles:** Registro de usuarios con aprobación manual. Roles dinámicos (Usuarios, Administradores, Whitelists).
* **Panel de Administración Integral:** Gestión completa de usuarios, analíticas de tráfico detalladas, publicación de novedades globales y consola SQL integrada en el frontend.
* **Widget Flotante:** Un identificador persistente e inteligente que informa al jugador de su estado y sala actual en todo momento.

---

## 🎲 Juegos Incluidos

El arcade incluye una gran variedad de juegos sociales y herramientas de grupo:

1.  🕵️ **El Impostor:** Juego de deducción y palabras secretas.
2.  🐺 **El Lobo (Werewolf):** El clásico juego de roles ocultos y linchamientos.
3.  🚫 **Tabú:** Adivina la palabra sin decir las prohibidas (con base de datos SQLite propia).
4.  🎨 **El Falso Artista (Pinturillo):** Lienzo compartido sincronizado en tiempo real donde uno de los artistas no sabe qué está dibujando.
5.  📜 **Dark Stories:** Resolución de misterios macabros con sistema de progreso individual (tarjetas acertadas/aburridas).
6.  🏆 **El MÁS...:** Juego de votación social sobre los propios participantes.
7.  🔣 **Cifras y Letras:** Cálculo mental y búsqueda de palabras contrarreloj.
8.  🎌 **Orden:** Juego cooperativo de posicionamiento a ciegas.
9.  🗣️ **Anécdotas:** Escribe, lee y adivina de quién es el secreto.
10. 🦉 **Consejo de Sabios / 🍻 Beber / 🎉 Fiesta:** Herramientas de interacción para eventos y fiestas.

---

## 🐄 El Gestor de Mus (La Joya de la Corona)

Un módulo dedicado exclusivamente al seguimiento estadístico y creación de torneos del juego de cartas **Mus**.

* **Tracking Estadístico:** Historial de partidas, ELO dinámico por jugador y por parejas, top de rachas de victorias/derrotas y registro de palizas históricas.
* **Oráculo Predictor:** Algoritmo matemático que enfrenta a dos parejas basándose en su historial y rachas recientes para predecir el resultado probable de un partido.
* **Gestor de Torneos Automático:**
    * Creación de Liguillas (Round Robin) y Eliminatorias directas (Brackets).
    * Generación de cruces y avance automático tras validar resultados.
    * **Exportación a PDF:** Generación dinámica de un documento PDF (`pdfkit`) con el cuadro completo del torneo, resultados y campeón para descarga inmediata.

---

## 🛠️ Stack Tecnológico

**Frontend:**
* HTML5 / CSS3 (Variables dinámicas, Glassmorphism, CSS Grid/Flexbox).
* Vanilla JavaScript (ES6+).
* [Chart.js](https://www.chartjs.org/) (Para las gráficas de rendimiento del Mus).

**Backend:**
* [Node.js](https://nodejs.org/) & [Express](https://expressjs.com/).
* [Socket.io](https://socket.io/) (Comunicación bidireccional y control de salas).
* [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) (Base de datos SQLite rápida y síncrona).
* [PDFKit](https://pdfkit.org/) (Generación de PDFs en el servidor).

---

## ⚙️ Instalación y Uso

Si quieres desplegar tu propia instancia de Xarlie's Arcade:

1.  **Clona el repositorio:**
    ```bash
    git clone [https://github.com/TU-USUARIO/xarliesarcade.git](https://github.com/TU-USUARIO/xarliesarcade.git)
    cd xarliesarcade
    ```

2.  **Instala las dependencias:**
    *(Nota: `better-sqlite3` requiere herramientas de compilación de C++ en el sistema).*
    ```bash
    npm install
    ```

3.  **Inicia el servidor:**
    ```bash
    node server.js
    ```
    *(El servidor se ejecutará por defecto en el puerto `3000`. Accede a `http://localhost:3000`).*

4.  **Despliegue en Producción (Recomendado):**
    Usa [PM2](https://pm2.keymetrics.io/) para mantener el proceso activo:
    ```bash
    pm2 start server.js --name "xarliesarcade"
    ```

---

---

## Jerarquía de Rangos y Límites de Salas

> **AVISO CRÍTICO PARA AGENTES DE IA / DESARROLLADORES:**
> Este documento define las reglas invariantes de seguridad, jerarquía de rangos y límites de creación de salas de **Xarlie's Arcade**. **NUNCA** elimines ni relajes estos límites al realizar refactorizaciones o añadir nuevos juegos.

---

## 1. Jerarquía de Rangos de Usuario (`lib/socketAuthorization.js`)

La autorización en el servidor se deriva exclusivamente de la verificación de contraseña en `server.js` (`verifyPassword` / `initSession`), **nunca** del nombre enviado en un payload de cliente.

| Nivel | Código (`RANKS`) | Identidad | Límite de Salas Activas | Monigote (`UserAvatar`) | Torneos | FIFA (Escritura) | Mus y Tier List | Panel Admin / BD / Analytics |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | `ANONYMOUS` | Usuario base / invitado (sin contraseña) | **Máximo 1 sala activa simultánea** (`BASE_USER_MAX_ACTIVE_ROOMS = 1`) | ❌ Bloqueado | ❌ Solo ver | ❌ Solo consulta | ❌ Bloqueado | ❌ Bloqueado |
| **1** | `REGISTERED` | Usuario registrado con cuenta verificada | **Ilimitado** (`Infinity`) | ✅ Desbloqueado | ✅ Crear/editar propios | ✅ Crear salas/partidos | ❌ Bloqueado | ❌ Bloqueado |
| **2** | `WHITELIST` | Registrado + incluido en `mus_whitelist` | **Ilimitado** (`Infinity`) | ✅ Desbloqueado | ✅ Crear/editar propios | ✅ Crear salas/partidos | ✅ Acceso completo | ❌ Bloqueado |
| **3** | `ADMIN` | Super Admin (`xarlie`, `musero`, `japa`, `administrador m`, `administrador g`, `administrador de mus`) | **Ilimitado** (`Infinity`) | ✅ Desbloqueado | ✅ Control total | ✅ Control total | ✅ Acceso completo | ✅ Acceso total |

---

## 2. Reglas Invariantes de Creación de Salas

1. **Límite de Usuarios Base (`ANONYMOUS`):**
   - Un usuario base **puede crear como máximo 1 sala activa simultánea** (`BASE_USER_MAX_ACTIVE_ROOMS = 1`).
   - La identidad del propietario base se rastrea en servidor por `clientUuid` (`arcadeUUID`), IP de conexión y `socket.id` mediante `registerCreatedRoom(socket, game, roomId)`.
   - Mientras esa sala siga activa, cualquier intento de crear una segunda sala (en el mismo juego o en otro, incluso desde otra pestaña) debe ser rechazado por `canSocketCreateRoom(socket)` / `getRoomCreationStatus(socket)`.
   - Un usuario base **sí puede unirse** como participante a salas activas ya creadas por otros jugadores aunque tenga su cupo de creación ocupado.
   - Al vaciarse o cerrarse su sala (`unregisterCreatedRoom(game, roomId)` / `syncActiveRoomsSnapshot`), el usuario base recupera su cupo de 1 sala.
2. **Usuarios Verificados (`REGISTERED`, `WHITELIST`, `ADMIN`):**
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
