# Contexto: pistas y recompensas

Implementado en `games/contexto.js` (servidor) y `public/js/contexto.js` (cliente, solo presentación).

## Identidad

Las pistas y recompensas del Arcade exigen una **cuenta verificada** (`socket.data.authenticatedUsername`; el cliente ya exigía cuenta para abrir Contexto). La clave es `account:<account_id>` o, si no hay cuenta vinculada, `user:<usuario>`. El nombre que envía el cliente nunca interviene. Varias pestañas o reconexiones de la misma cuenta son la misma identidad.

## Reto del día

`getTodayGameId()`: el 11-02-2026 fue el #992, y se suma un día por cada día natural en **Europe/Madrid** (la zona que ya usan Sudoku y los emails). El cliente pide el número al servidor con `getState`.

## Recompensas (solo el reto del día)

| Acción | Puntos |
| :--- | ---: |
| Acertar | +20 (`source = 'juego'`) |
| Primer acertante del día | +20 extra (`source = 'bonus'`) |
| Segundo acertante del día | +10 extra (`source = 'bonus'`) |

- `contexto_daily_solves` (PK `game_id, player_key`, `UNIQUE(game_id, position)`). Posición, registro y apuntes se escriben en una transacción `IMMEDIATE`: dos aciertos simultáneos nunca comparten posición y una cuenta no puede cobrar dos veces.
- Los retos pasados y los invitados no dan puntos del Arcade (sí del ranking semanal, que no cambia).
- Cada recompensa genera una notificación general (`Has ganado 20 puntos`, `Primer acertante del día`, `Segundo acertante del día`) con el desglose.

## Pistas (2 puntos)

**Datos:** la API de Contexto solo devuelve la distancia de cada palabra consultada. Para no inventar un generador que pudiera filtrar la respuesta, la pista es siempre una palabra real con su posición:

1. Palabras que el servidor ya resolvió para ese reto (de cualquier jugador; `contexto_words`).
2. Si ninguna sirve, el mecanismo de pistas del propio Contexto (`/machado/es/tip/<reto>/<posición>`). **No se pudo verificar desde el entorno de desarrollo**; si falla, no hay pista y no se cobra.

**Objetivo**, como en Contexto: mitad de la mejor posición conocida; sin intentos, la #300; si ya tiene la #1, la primera libre. Nunca la #0.

**Cobro:**
- Solo con cuenta verificada; el coste es la constante `HINT_COST = 2` (cualquier valor del cliente se ignora).
- Comprueba el saldo antes y otra vez dentro de la transacción (apunte −2 `tienda` + `contexto_hints` + palabra del jugador).
- `requestId` del cliente: repetir la misma solicitud devuelve la misma pista sin cobrar. Solo una pista en curso por cuenta: dos pulsaciones simultáneas producen un cargo.
- Sin pista disponible, con error de red o con fallo al registrar: no se cobra.
- Tras acertar, no se venden pistas de ese reto.

## Tablas nuevas

`contexto_words`, `contexto_player_words`, `contexto_hints`, `contexto_daily_solves` (se crean solas al primer uso).
