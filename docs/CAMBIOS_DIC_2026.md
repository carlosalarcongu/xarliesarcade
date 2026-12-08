# Cambios de diciembre de 2026 (notificaciones, Contexto, Impostor, Tabú, FIFA)

- **Notificaciones globales:** `docs/NOTIFICACIONES.md`.
- **Contexto:** rediseño según `docs/references/contexto-mobile-reference.webp` (`views/games/contexto.ejs`, `public/css/contexto.css`), pistas de pago y recompensas diarias: `docs/contexto/PISTAS_Y_RECOMPENSAS.md`. El fondo pastel con cuadrícula se aplica con `body:has(#contextoScreen:not(.hidden))`.
- **El Impostor:** desaparecen la calavera (matar/revivir) y el botón «Resultados». El admin de sala (o un admin real presente) decide con **CIVILES GANAN** / **IMPOSTORES GANAN**; el servidor lo valida, guarda un único veredicto, bloquea los votos y envía el resumen a todos (también a quien reconecta). El reparto de roles no cambia.
- **Tabú:** la tarjeta se construye con nodos de texto: palabra objetivo grande en una tarjeta destacada y cada prohibida en su propia tarjeta (rejilla 2×2 centrada), sin la línea horizontal. Turnos, equipos y validación no cambian. Los nombres de jugador de esa pantalla ahora se escapan.
- **FIFA:** estadísticas solo para `WHITELIST`, `ADMIN` y admins de FIFA (`AGENTS.md` §6).
