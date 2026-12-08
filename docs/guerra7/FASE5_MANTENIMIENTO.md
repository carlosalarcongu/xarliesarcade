# Guerra 7 — Fase 5: deuda técnica y mantenibilidad

## Hecho en este ciclo

### División de `public/js/guerra7-combat.js` (4.074 → 3.294 líneas)

| Módulo nuevo | Contenido | Contrato |
| --- | --- | --- |
| `guerra7-combat-sprites.js` (701) | Figuras SVG de unidades, retratos y nombres cortos | `renderUnitSprite(unit, x, y, { type, attackMotion })`, `renderUnitPortrait(unit)`, `getUnitShortName(unit)` |
| `guerra7-combat-view.js` (172) | Formato de tiempo, nombres y territorio de equipo, habilidades, geometría del campo y posición visual en contacto | `formatTime`, `getTeamDisplayName`, `getTeamTerritoryLabel`, `getAbilityIds`, `getBattlefieldGeometry({ compact })`, `getVisualUnitX(unit, snapshot, { definition, fieldLengthM })` |

Son funciones puras (lo que leían del navegador o del catálogo se recibe como
parámetro) y se cargan antes del cliente de combate, que conserva envoltorios
con la misma firma. Verificación:

- **Dibujo:** huellas de 238 salidas generadas con el código original
  (`test/fixtures/guerra7-sprites-golden.json`, regenerable con
  `node scripts/guerra7-sprites-golden.js`). El módulo nuevo las reproduce
  exactamente.
- **Utilidades:** 376 comparaciones con las funciones originales, todas
  idénticas; tests de comportamiento en `test/guerra7CombatView.test.js`.
- **Carga:** el cliente de combate se carga con los módulos en un DOM
  simulado y expone la misma API (`window.guerra7Combat`).

### Tests por texto → tests de comportamiento

`test/guerra7CampaignAutoRotation.test.js`: la rotación desactivada, el
automático que solo lanza la tropa seleccionada y el reinicio de recargas se
comprueban ahora ejecutando el simulador (se añade el caso con rotación
activada). Las comprobaciones del cliente (DOM) se mantienen como invariantes
estructurales hasta poder ejecutarlo en un navegador.

### Backups

- `backups/` (ignorada por git, 20 MB, 97 carpetas de Guerra 7 del 4 al 7 de
  diciembre) y `.backups_g7/` (4 archivos del cliente del 7 de diciembre, sin
  seguimiento).
- De 429 archivos de código, solo 40 están idénticos en el historial de git;
  389 son estados intermedios que no existen en ningún commit (229 contenidos
  distintos).
- Se ha creado `backups/archivo-guerra7-backups-20261204-20261207.tar.xz`
  (200 KB) con todo, verificado extrayéndolo y comparándolo byte a byte.
- **No se ha borrado nada.** `backups/arcade.db.bak-points-sync-*` es una
  copia de la base de datos y no se ha tocado.

### Documentación

`ARCHITECTURE.md` (sección Guerra 7: mapa del servidor y del cliente) y
`AGENTS.md` (invariantes de Guerra 7).

## Decisiones pendientes

### P1 · `CLAUDE.md` modificado sin commitear
Existe un cambio local que sustituye la guía original por un resumen nuevo
del proyecto. La guía original sigue íntegra en `AGENTS.md`, así que no se
pierde información. El texto nuevo menciona expresamente la herramienta con
la que se generó. Opciones: subirlo tal cual, subirlo sin esa mención,
restaurar el del repositorio o dejarlo fuera de git (`.gitignore`).

### P2 · Limpieza de backups
Con el archivo verificado, propuesta: borrar las 97 carpetas de `backups/` y
`.backups_g7/` (se recuperan del `.tar.xz`), y conservar la copia de la base
de datos y el propio archivo.

### P3 · Reglas declaradas sin uso (67 de 112 en `RULES`)
- **Documentales** (describen algo que el motor ya hace; cambiarlas no tiene
  efecto): p. ej. `launching.launchingResetsAllUnitLaunchCooldowns`,
  `battlefield.enemiesStopAtContact`, `spartacus.oneUnitPerLane`,
  `effects.*`, `movement.*`.
- **Funciones no implementadas**: campañas individuales guardadas
  (`singlePlayer.*`), abandonar un ataque (`territory.attackerCanAbandon…`,
  `attackPenaltyAfterAbandonmentMs`), guarniciones aleatorias
  (`garrisons.*`), tamaños mediano y grande (`multiplayer.sizes.medium/large`;
  la campaña dura siempre 10 min), animación inicial y gracia de campaña
  abandonada, `rewards.duplicateCapturedUnit`.
- **Duplicadas en código**: la protección inicial de capitales (180 s) está
  repetida en `public/js/guerra7.js`.

Recomendación: mover las documentales a un bloque `RULES.documented` (o a
comentarios) y dejar las no implementadas en una lista de pendientes del
roadmap, en lugar de borrarlas; varias están fijadas por
`test/guerra7CombatConfig.test.js`.

### P4 · Siguiente división de `guerra7-combat.js`
Lo que queda comparte mucho estado mutable (snapshot, interpolación,
animaciones, ajustes pendientes). El siguiente paso sería un objeto de estado
explícito y separar: cliente REST y sondeo, interpolación y animación,
controles de batalla y adaptador de campaña. Conviene hacerlo con pruebas en
navegador (no disponible en el servidor).

## Decisiones aplicadas (2026-12-08)

- **P1** — `CLAUDE.md` se sube como «Guía del repositorio», sin mencionar la
  herramienta con la que se generó; remite a `AGENTS.md` y `ARCHITECTURE.md`.
- **P2** — Borradas las 100 carpetas `backups/guerra7-*` y `.backups_g7/`
  tras volver a verificar el archivo comprimido. `backups/` pasa de 20 MB a
  1 MB y conserva el archivo (`archivo-guerra7-backups-20261204-20261207.tar.xz`)
  y la copia de la BD. Recuperación:
  `tar -xJf backups/archivo-guerra7-backups-20261204-20261207.tar.xz`.
- **P3** — `RULE_STATUS` en `lib/guerra7/combatConfig.js`: 49 reglas
  documentales y 23 no implementadas, sin borrar ninguna;
  `test/guerra7RuleStatus.test.js` obliga a registrar cualquier regla nueva
  sin consumidores. La protección inicial de capitales llega al cliente desde
  las reglas (`initialCapitalProtectionMs` en el estado público).
- **P4** — Aplazada según lo recomendado: la siguiente división de
  `guerra7-combat.js` (estado explícito; cliente REST y sondeo; interpolación
  y animación; controles; adaptador de campaña) necesita pruebas en navegador.

## Cierre de la fase

| Criterio | Estado |
| --- | --- |
| Código modular | Servidor ya separado por responsabilidades; cliente de combate dividido en tres archivos con contratos explícitos. Queda P4. |
| Pruebas fiables | 506 tests con `npm test`; referencia de dibujo; tests de comportamiento en lugar de texto donde no hace falta un DOM. |
| Documentación | `ARCHITECTURE.md`, `AGENTS.md`, `CLAUDE.md`, `SOCKETS.md`, `TESTING.md` y `docs/guerra7/`. |
| Repositorio limpio | Sin archivos sin seguimiento salvo `docs/ROADMAP.md` y `docs/references/`, que no son de este trabajo. |
