# 🎮 Xarlie's Arcade

[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.18-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4.7-010101?logo=socket.io&logoColor=white)](https://socket.io/)
[![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![Auth](https://img.shields.io/badge/Auth-Argon2id-blueviolet)](https://github.com/ranisalt/node-argon2)

Una plataforma web multijugador de **party games en tiempo real**, diseñada para jugar con amigos en reuniones usando los teléfonos móviles como mando y pantalla privada, y equipada con módulos competitivos persistentes, economía de puntos, avatares vectoriales y torneos. Desarrollada con **Node.js**, **WebSockets (Socket.IO)** y **SQLite**.

---

## 🚀 Características Principales

* **Multijugador en Tiempo Real:** Sincronización instantánea de salas, rondas, votaciones, temporizadores, chats y lienzos compartidos mediante **Socket.IO**, con guardia perimetral contra paquetes malformados o saturación de eventos.
* **Diseño Mobile-First:** Interfaz responsiva pensada como WebApp para jugar cómodamente desde el móvil, con temas Claro y Oscuro adaptativos (*"Botones 3D"*), tipografía personalizada y tarjetas temáticas por juego.
* **Cuentas Seguras con Argon2id y Sesiones Persistentes:** Registro de nicknames protegidos mediante hash criptográfico **Argon2id**, flujo de aprobación manual por administradores, restauración automática de sesión por token (`arcade_session_token`) y recuperación/cambio de contraseña con revocación inmediata de sesiones activas.
* **Notificaciones por Correo Electrónico (SMTP):** Cola persistente en SQLite (*Transactional Outbox*) con deduplicación y reintentos automáticos para alertas de nuevas solicitudes de cuenta, recuperación de credenciales y resúmenes de actividad.
* **Economía de Puntos, Identidades y Monigotes SVG:** Sistema de recompensas automáticas por actividad y victorias, ranking global de puntos, cambio de nombre con historial, vinculación entre cuentas del Arcade y perfiles históricos de juego, y un **editor vectorial (SVG)** de monigotes con cosméticos desbloqueables.
* **Ficha Interactiva de Jugador:** Modal contextual accesible desde avatares y clasificaciones que muestra rango, puntos acumulados, visitas a la sala, estadísticas de Mus, racha activa y acceso directo al análisis histórico.
* **Panel de Administración Integral:** Gestión completa de solicitudes de acceso, control de *whitelist*, moderación de registros de partidas/datos, analíticas de tráfico detalladas por sala y semana, publicación de anuncios globales y consola SQL integrada.
* **Widget Flotante Inteligente:** Indicador persistente y arrastrable que muestra en todo momento la identidad del jugador, su rango y la sala en la que se encuentra.

---

## 🎲 Catálogo de Juegos y Módulos (23)

El arcade integra **23 módulos** organizados en cuatro bloques funcionales:

### 🕵️ Deducción y Roles Ocultos
1. **El Impostor (`impostor`):** Juego de deducción y palabras secretas donde todos conocen la clave excepto el impostor, que recibe o no una pista según la configuración de sala.
2. **El Lobo (`lobo`):** El clásico *Werewolf* con asignación secreta de roles nocturnos (Vidente, Niña, Cupido, Cazador), fases de noche/día, debates y linchamientos.
3. **El Falso Artista (`pinturilloImp`):** Lienzo compartido sincronizado en tiempo real donde los artistas dibujan por turnos de un solo trazo mientras el impostor improvisa sin saber qué se está pintando.
4. **Dark Stories (`darkstories`):** Resolución de misterios macabros respaldada por base de datos SQLite y seguimiento individual de progreso (tarjetas acertadas o descartadas).

### 🧠 Agilidad Mental, Palabras y Conocimiento
5. **Tabú (`tabu`):** Adivina la palabra clave en equipo sin pronunciar ninguna de las 4 palabras prohibidas, con catálogo persistente en SQLite y moderación.
6. **Cifras y Letras (`cifrasyletras`):** Pruebas contrarreloj de cálculo exacto con 6 números y búsqueda de la palabra más larga entre 12 letras.
7. **Contexto (`contexto`):** Adivina la palabra secreta guiándote por proximidad semántica en cada intento, con ranking histórico persistente.
8. **Trivial (`trivial`):** Preguntas por categorías con tablero, turnos sincronizados y gestión de salas.
9. **ISO & ITIL Challenge (`isoItilChallenge`):** Juego competitivo sobre estándares **ISO/IEC 20009**, **ISO/IEC 25000 (SQuaRE)** e **ITIL 4** con interfaz web dedicada (`/iso-itil/`) y cuatro modalidades: *Test Clásico*, *Ahorcado Técnico*, *Tabú ISO/ITIL* y *La Ruleta*.

### 🎉 Juegos Sociales, Fiestas y Votación
10. **Orden (`orden`):** Juego cooperativo de posicionamiento a ciegas donde los jugadores sugieren mediante flechas cómo ordenar sus cartas ocultas.
11. **Anécdotas (`anecdotas`):** Escribe historias reales o inventadas de forma anónima, léelas en voz alta y vota quién es el autor (con reconexión segura mediante token rotatorio).
12. **El MÁS... (`elmas`):** Juego de votación social sobre los propios participantes de la sala con gráficas de resultados y puntos vinculados.
13. **Torres (`torres`):** Deducción inversa en la que cada jugador ve las palabras asignadas a los demás pero desconoce la suya propia.
14. **Consejo de Sabios (`consejo`):** Dinámicas de debate por temáticas y selección aleatoria de portavoz.
15. **Fiesta (`fiesta`) & Beber (`beber`):** Retos grupales y registro social con integración opcional de comandos **Minecraft RCON**.
16. **Tier List (`tierlist`):** Clasificación colaborativa por niveles (*S, A, B, C, D*) con soporte de citas y contenido multimedia.

### 🏆 Competición y Utilidades
17. **Gestor de Mus (`mus`):** Suite estadística, táctica y de torneos (detallada a continuación).
18. **Torneos (`torneos`):** Creación de cuadros eliminatorios y liguillas multi-juego con control granular de permisos de visualización y edición.
19. **FIFA (`fifa`):** Registro de salas, jugadores y marcadores históricos.
20. **Give (`give`) / Feedback (`feedback`) / Analytics (`analytics`):** Utilidades de reparto, buzón de sugerencias/nuevas palabras y telemetría de uso del Arcade.

---

## 🐄 El Gestor de Mus (La Joya de la Corona)

Un módulo dedicado exclusivamente al seguimiento estadístico, análisis táctico y creación de torneos del juego de cartas **Mus**:

* **Tracking Estadístico Dual (`% WR` y `ELO`):**
  * Clasificación individual y por parejas con porcentaje de rondas ganadas (`% WR`), diferencia de juegos/rondas (`DGP`), rondas ganadas/perdidas (`R.G.` / `R.P.`) y sistema **ELO** dinámico (`Base 1000 · K=32`) ponderado por el margen de victoria.
  * Filtros avanzados en tiempo real: **`+3 Rondas`** (descarta partidas cortas), **`Normalizar`** (simulación todos contra todos combinando 40% historial + 60% últimos 14 días + 30% cara a cara) y **`Día a Día`** (rebobinado cronológico del historial).
* **Análisis Individual y de Parejas:** Gráficas históricas de evolución con **Chart.js**, cálculo automático de mejor compañero, balance contra cada rival y detección de rachas activas e históricas.
* **Descriptor de Situaciones de Lance:** Simulador táctico de 4 asientos (con soporte de *8 Reyes*, posición de *Mano*, tantos y chicos) que resuelve automáticamente *Grande*, *Chica*, *Pares*, *Juego* y *Punto* y permite guardar jugadas comentadas.
* **Oráculo Predictor:** Algoritmo probabilístico que enfrenta a dos parejas basándose en su rendimiento histórico, estado de forma reciente y duelos directos para estimar el resultado más probable.
* **Gestor de Torneos Automático:**
  * Creación de **Liguillas (Round Robin)** y **Eliminatorias directas (Brackets)** con generación automática de cruces y validación de actas.
  * **Exportación a PDF:** Generación dinámica en el servidor (`pdfkit`) con el cuadro completo del torneo, resultados y campeón para descarga inmediata.
* **Vinculación de Cuentas:** Herramienta administrativa para fusionar cuentas registradas del Arcade con perfiles históricos de Mus manteniendo intactos puntos, avatares y estadísticas.

---

## 🛠️ Stack Tecnológico

| Capa | Tecnologías |
| :--- | :--- |
| **Frontend** | HTML5, CSS3 (Variables dinámicas, Glassmorphism, Grid/Flexbox), EJS, Vanilla JS (ES6+), Chart.js, Vue 3 + Vite (`mus-frontend/`) |
| **Backend** | Node.js (CommonJS), Express 4, Socket.IO 4.7 |
| **Base de Datos** | SQLite vía `better-sqlite3` (síncrona, ACID y transaccional, 30 tablas) |
| **Seguridad** | `argon2` (Argon2id), guardia de paquetes Socket.IO (`256 KiB` + Token Bucket), saneamiento XSS (`escapeHtml`) |
| **Servicios** | `nodemailer` (cola outbox SMTP con reintentos), `pdfkit` (actas PDF), `rcon-client` (Minecraft RCON) |

---

## ⚙️ Instalación y Despliegue

### 1. Requisitos Previos
* **Node.js 20+** y `npm`.
* Herramientas de compilación C++ (`build-essential` y `python3` en Linux) necesarias para compilar módulos nativos (`better-sqlite3` y `argon2`).

### 2. Clonar e Instalar Dependencias
```bash
git clone https://github.com/carlosalarcongu/xarliesarcade.git
cd xarliesarcade
npm install
```

### 3. Variables de Entorno (`.env`)
Crea un archivo `.env` en la raíz del proyecto (excluido de Git en `.gitignore`):

```env
PORT=3000

# Notificaciones por correo electrónico (Opcional)
EMAIL_NOTIFICATIONS_ENABLED=true
SMTP_HOST=smtp.ejemplo.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=notificaciones@ejemplo.com
SMTP_PASS=tu_contraseña_smtp
EMAIL_FROM="Xarlie's Arcade <notificaciones@ejemplo.com>"
EMAIL_NOTIFY_TO=admin@ejemplo.com
```

### 4. Iniciar el Servidor
```bash
# Arranque estándar (puerto 3000 por defecto)
npm start

# Producción con PM2 (Recomendado)
pm2 start server.js --name "xarliesarcade"
```
Accede desde cualquier navegador en `http://localhost:3000` o mediante la IP local de tu red para jugar desde los móviles.

---

## 🧪 Scripts y Pruebas Automatizadas

El proyecto cuenta con una suite de más de 40 archivos de pruebas ejecutados con el test runner nativo de Node (`node --test`):

```bash
npm test                 # Ejecuta toda la suite (seguridad, rangos, cuentas, Argon2id y juegos)
npm run test:contracts   # Verifica que todos los juegos cumplen el contrato de módulo
npm run test:game        # Ejecuta la batería funcional de los party games
npm run test:rewards     # Valida la concesión idempotente de puntos por actividad
npm run test:iso-modes   # Prueba los 4 modos de ISO & ITIL Challenge
npm run load:iso-smoke   # Test de humo de carga para el motor ISO & ITIL
```

---

## 📁 Estructura del Proyecto

```text
xarliesarcade/
├── server.js                  # Servidor Express + Socket.IO, sesiones, admin y dispatch de salas
├── games/                     # 23 módulos de juego (mus, impostor, lobo, tabu, isoItilChallenge, etc.)
├── lib/                       # Lógica de dominio (Argon2id, rangos, puntos, avatares, SMTP, stats)
├── views/                     # Plantillas EJS (index.ejs, partials/ y views/games/)
├── public/                    # Activos estáticos (js/, css/, fonts/, img/, iso-itil/, vue-mus/)
├── mus-frontend/              # Código fuente Vite + Vue 3 del cliente moderno de Mus
├── scripts/                   # Runners de tests y pruebas de carga
└── test/                      # Suite de tests unitarios, contratos y auditoría de seguridad
```

---

---

## 🔒 Jerarquía de Rangos y Límites de Salas

> **AVISO CRÍTICO PARA AGENTES DE IA / DESARROLLADORES:**
> Esta sección define las reglas invariantes de seguridad, jerarquía de rangos y límites de creación de salas de **Xarlie's Arcade**. **NUNCA** elimines ni relajes estos límites al realizar refactorizaciones o añadir nuevos juegos.

### 1. Jerarquía de Rangos de Usuario (`lib/socketAuthorization.js`)

La autorización en el servidor se deriva exclusivamente de la verificación de contraseña/sesión en `server.js` (`verifyPassword` / `initSession`), **nunca** del nombre enviado en un payload de cliente.

| Nivel | Código (`RANKS`) | Identidad | Límite de Salas Activas | Monigote (`UserAvatar`) | Torneos | FIFA (Escritura) | Mus y Tier List | Panel Admin / BD / Analytics |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **0** | `ANONYMOUS` | Usuario base / invitado (sin contraseña) | **Máximo 1 sala activa simultánea** (`BASE_USER_MAX_ACTIVE_ROOMS = 1`) | ❌ Bloqueado | ❌ Solo ver | ❌ Solo consulta | ❌ Bloqueado | ❌ Bloqueado |
| **1** | `REGISTERED` | Usuario registrado con cuenta verificada (`Argon2id`) | **Ilimitado** (`Infinity`) | ✅ Desbloqueado | ✅ Crear/editar propios | ✅ Crear salas/partidos | ❌ Bloqueado | ❌ Bloqueado |
| **2** | `WHITELIST` | Registrado + incluido en `mus_whitelist` | **Ilimitado** (`Infinity`) | ✅ Desbloqueado | ✅ Crear/editar propios | ✅ Crear salas/partidos | ✅ Acceso completo | ❌ Bloqueado |
| **3** | `ADMIN` | Super Admin (`xarlie`, `musero`, `japa`, `administrador m`, `administrador g`, `administrador de mus`) | **Ilimitado** (`Infinity`) | ✅ Desbloqueado | ✅ Control total | ✅ Control total | ✅ Acceso completo | ✅ Acceso total |

### 2. Reglas Invariantes de Creación de Salas

1. **Límite de Usuarios Base (`ANONYMOUS`):**
   * Un usuario base **puede crear como máximo 1 sala activa simultánea** (`BASE_USER_MAX_ACTIVE_ROOMS = 1`).
   * La identidad del propietario base se rastrea en servidor por `clientUuid` (`arcadeUUID`), IP de conexión y `socket.id` mediante `registerCreatedRoom(socket, game, roomId)`.
   * Mientras esa sala siga activa, cualquier intento de crear una segunda sala (en el mismo juego o en otro, incluso desde otra pestaña) debe ser rechazado por `canSocketCreateRoom(socket)` / `getRoomCreationStatus(socket)`.
   * Un usuario base **sí puede unirse** como participante a salas activas ya creadas por otros jugadores aunque tenga su cupo de creación ocupado.
   * Al vaciarse o cerrarse su sala (`unregisterCreatedRoom(game, roomId)` / `syncActiveRoomsSnapshot`), el usuario base recupera su cupo de 1 sala.
2. **Usuarios Verificados (`REGISTERED`, `WHITELIST`, `ADMIN`):**
   * Pueden crear salas sin límite (`Infinity`).
   * La sesión autenticada persiste mediante `arcade_session_token` en la tabla SQLite `sessions` (`initSession` / `updateSession`) y se revoca automáticamente al cambiar la contraseña.
3. **Integración de Nuevos Juegos Multijugador:**
   * Todo juego con salas propias debe validar `canSocketCreateRoom(socket)` antes de instanciar una sala nueva y registrar/liberar la sala con `registerCreatedRoom` y `unregisterCreatedRoom`.

### 3. Personalización de Monigotes (`lib/userAvatars.js` & `public/js/avatar.js`)

* Implementado en `public/js/avatar.js` (`window.UserAvatar`) y validado/persistido en servidor mediante `lib/userAvatars.js` y SQLite (`user_avatars`, `user_avatar_unlocks`) + `localStorage`.
* **Control de acceso:** Solo los usuarios con rango `REGISTERED` o superior (`app.isAuthenticatedUser === true`) pueden abrir el editor (`UserAvatar.openEditor`), desbloquear cosméticos con puntos (`unlockAvatarItem`) y guardar personalizaciones (`saveUserAvatar` en `server.js`).
* **Personalización multicapa:** Sombreros, expresiones faciales, peinados, vestimenta, accesorios, tatuajes, piercings, marcos, efectos de perfil, poses, colores y fondos.

### 4. Verificación antes de Despliegue

Antes de reiniciar PM2 (`pm2 restart xarliesarcade`), ejecutar siempre:

```bash
npm test && node --test test/ranksAndPermissions.test.js
```

---

## 📄 Documentación Técnica Complementaria

* [`ARCHITECTURE.md`](./ARCHITECTURE.md) — Diagrama de arquitectura, descripción de módulos, seguridad, flujo Socket.IO y esquema completo de las 30 tablas SQLite.
* [`TESTING.md`](./TESTING.md) — Estrategia de pruebas y auditoría de cobertura.
* [`UI_GUIDELINES.md`](./UI_GUIDELINES.md) — Guía de diseño visual, temas y accesibilidad.
EOF

