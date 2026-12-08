# Notificaciones globales

Sistema común para todos los juegos. Las notificaciones aparecen dentro del widget flotante (`#floatingUserWidget`).

## Piezas

| Archivo | Papel |
| :--- | :--- |
| `public/js/arcadeNotifyCore.js` | Lógica pura (UMD, servidor y navegador): contrato `validateNotification()` y cola `createNotifyQueue()` |
| `lib/arcadeNotifications.js` | Centro del servidor: persistencia, deduplicación, destinatarios, reenvío al reconectar |
| `public/js/arcadeNotify.js` | Renderizado en el widget (`window.ArcadeNotify.show()`), solo con `textContent` |
| `public/css/arcade-notify.css` | Estilos por tipo, móvil y escritorio |

## Contrato

`{ id, scope, type, summary, description, game, createdAt }`

- `summary`: 1–5 palabras (máx. 60 caracteres). Se **valida** en servidor y cliente; si no cumple, se rechaza.
- `description`: texto ampliado (máx. 400 caracteres).
- `scope`: `current` (suceso de la partida actual) o `general` (suceso del usuario, esté donde esté).
- `type`: `points`, `reward`, `bonus`, `attack`, `loss`, `conquest`, `success`, `battle`, `info` (color e icono propios).
- `id`: derivado del suceso (p. ej. `points:<id del apunte>`). Repetir la operación no crea otra.

## Comportamiento

- Aparece compacta (solo el resumen) durante 5 s, con una barra de tiempo.
- Al pulsarla en esos 5 s se despliega la descripción y queda fija hasta cerrarla con ✕.
- Máximo 3 visibles; las demás esperan turno (`+N en espera`), no se pierden.
- No bloquea el juego: solo las tarjetas reciben toques; el toque no arrastra el widget ni abre el perfil.
- Si el widget está en la mitad inferior, se abren hacia arriba. Si una pantalla oculta el widget (Mus), se muestran en una bandeja fija con el mismo aspecto.

## Destinatarios (servidor)

- Con `account_id`: solo sockets autenticados de esa cuenta. Se guardan en `arcade_notifications` y se reenvían al iniciar sesión o reconectar (últimas 24 h, máx. 10) hasta que el cliente confirma con `arcade:notificationAck`. Se purgan a los 7 días.
- Sin cuenta (jugador independiente): sockets sin sesión cuyo nombre en vivo coincide. Si el nombre pertenece a una cuenta registrada, solo su sesión verificada. No se reenvían.
- El cliente guarda en `sessionStorage` los ids ya mostrados: una reconexión no repite avisos.

## Integraciones

- **Puntos:** `lib/activityRewards.js` publica un aviso por cada apunte concedido. Cubre automáticamente Guerra 7, Tabú, Lobo, Trivial, Torres, El MÁS, Anécdotas y Mus. También Sudoku (al completarlo), Contexto (aciertos y bonificaciones) y las bonificaciones manuales del panel de admin (`Bonificación especial recibida`).
- **Guerra 7:** `guerra7-feedback.js` envía los eventos de `guerra7-events.js` (calculados desde el estado autorizado que recibe cada jugador) como avisos `current`. Los ataques solo los ve el defensor afectado. Los avisos ligados a una batalla usan `g7:<tipo>:<battleId>` como id estable. Se añadieron `attack_failed` (tu ataque no conquista) y `battle_finished` (defensa en tablas).
- Guerra 7 no tiene concesión de unidades durante la campaña (las unidades dependen del clan), así que no existe el aviso «Has recibido una nueva unidad».
