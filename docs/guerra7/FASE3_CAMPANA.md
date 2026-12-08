# Guerra 7 — Fase 3: campaña y progresión

Estado del código a 2026-12-08 y decisiones de diseño pendientes. Cada punto
lleva alternativas, consecuencias y una recomendación (★).

## Estado actual

- **Fin de campaña:** solo por tiempo (10/20/30 min según tamaño). Al acabar,
  las batallas en curso terminan y se publica una clasificación de jugadores
  humanos ordenada por provincias, capitales, coronas y nombre
  (`lib/guerra7/campaignStandings.js`). No se declara un vencedor explícito.
- **Coronas:** se ganan al conquistar (provincia 50 / capital 100, +30) o al
  defender (50/100, +20). Solo sirven como desempate; desbloquear una tropa
  capturada es gratis. No pasan a otras campañas.
- **IA ofensiva:** no existe. Las reglas declaran
  `attackProbabilityPerHumanBattleStart: 0.5` y
  `offensiveAiOnlyAfterHumanStartsBattle: true`, pero ningún código las usa:
  los países de CPU solo defienden.
- **Eliminación:** un país sin provincias no puede atacar, pero el jugador sigue
  en la sala sin ningún aviso ni papel.
- **Pantalla final:** lista de posición, nombre, nación, provincias, capitales y
  coronas. Sin vencedor destacado, recompensas ni revancha.
- **Recompensas del arcade:** Guerra 7 no concede puntos. El sistema común
  (`lib/activityRewards.js`) ya impide duplicados: clave única por
  juego + sala + sesión de actividad + jugador. Otros juegos dan 5 por
  participar y +5 a +8 por ganar.

## Decisiones

### F1 · IA ofensiva de los países de CPU
- ★ **A:** implementar la regla ya escrita: cada vez que un humano inicia una
  batalla, cada país de CPU con frontera tiene un 50 % de lanzar un ataque, como
  máximo uno simultáneo por país. Elige objetivo con criterio: provincia
  fronteriza no protegida, prefiriendo la del líder de la clasificación y las
  que no sean capitales. Los neutrales no atacan.
- **B:** ataques por temporizador (p. ej. cada 60–90 s por país), sin depender
  de la actividad humana. Más presión, pero castiga al jugador que está lejos.
- **C:** sin IA ofensiva (como hoy).

### F2 · Condición de victoria
- ★ **A:** dos vías: **dominación** (una nación controla todas las capitales de
  los demás jugadores → victoria inmediata) o, al acabar el tiempo, gana el
  primero de la clasificación actual (provincias → capitales → coronas).
- **B:** solo por tiempo con la clasificación actual, declarando vencedor al
  primero (mínimo cambio).
- **C:** por puntuación: provincias + capitales×2 + coronas/100.

### F3 · Eliminación y qué hacen los eliminados
- ★ **A:** un jugador sin provincias queda **eliminado**: aviso, puesto fijado
  según el orden de eliminación (el último eliminado queda por delante),
  y puede seguir mirando el mapa y las batallas como espectador o salir sin
  penalización. Su país deja de existir.
- **B:** como A, pero puede reaparecer si una provincia neutral queda libre.
- **C:** sin eliminación (como hoy).

### F4 · Uso de las coronas
- ★ **A:** se mantienen como marcador y desempate (sin economía nueva). Lo más
  simple y no cambia el ritmo.
- **B:** gastar coronas en reforzar la guarnición de una provincia o en
  desbloquear tropas compradas. Requiere diseñar precios y lo validaría con el
  laboratorio antes de proponer números.

### F5 · Recompensas en puntos del arcade (por jugador, una vez por campaña)
- ★ **A:** igual que el resto de juegos: 5 por participar (haber estado
  conectado al final o ser eliminado tras jugar), +8 al vencedor, +3 al segundo.
  Solo jugadores con cuenta o nombre válido; sin duplicados gracias a
  `activityRewards`.
- **B:** proporcional al resultado (p. ej. 1 por provincia final + bonificación
  del vencedor), con tope.
- **C:** sin puntos del arcade.

### F6 · Pantalla final
- ★ **A:** vencedor destacado y causa (dominación o tiempo); clasificación con
  provincias, capitales, coronas, conquistas, defensas y puesto de eliminación;
  puntos del arcade ganados; botones "Revancha" y "Salir".

### F7 · Revancha
- ★ **A:** el anfitrión pulsa "Revancha" y la sala vuelve al lobby con los
  mismos jugadores, clanes y tamaño conservados; cada uno puede cambiar de clan
  y el anfitrión inicia de nuevo. Se mantiene el código de sala.
- **B:** sala nueva con nuevo código a la que se invita a todos.

## Orden de implementación propuesto

1. F2 + F3 (resolución y eliminación) con tests en el gestor de campaña.
2. F5 (recompensas sin duplicados) con BD aislada.
3. F6 + F7 (pantalla final y revancha), con cliente y tests de sockets.
4. F1 (IA ofensiva), validada con el laboratorio en campañas simuladas.

## Decisiones aplicadas (2026-12-08)

Se aplican las recomendadas (★) salvo F5, que se fija en **20 puntos por
participar, +15 al vencedor y +8 al segundo**, una vez por campaña.

- **F1** — `CampaignBattles.startBotOffensives` (llamada tras cada ataque de un
  jugador). Usa las mismas comprobaciones que los ataques humanos
  (`getAttackBlockReason`: frontera, batalla en curso, protección de capital
  inicial y de reconquista). La IA de carriles gobierna el ejército atacante.
- **F2/F3** — `lib/guerra7/campaignOutcome.js`. Precisiones:
  - si solo hay un jugador, sus rivales para la dominación son las naciones de
    CPU no neutrales;
  - si todos los jugadores quedan eliminados, la campaña termina sin vencedor;
  - un eliminado que sale de la sala conserva su puesto y sus puntos; quien
    abandona sin estar eliminado no aparece (como antes);
  - una nación eliminada no se puede reclamar (`claimNation`).
- **F4** — sin cambios: las coronas son marcador y desempate.
- **F5** — sin vencedor (todos eliminados) solo hay puntos de participación.
- **F6/F7** — pantalla final con vencedor, causa, estadísticas y puntos;
  botones «Revancha» (anfitrión) y «Salir». Aviso al jugador eliminado.

Validación en campañas simuladas de 10 minutos con jugadores en automático
que atacan sin parar:

- **1 jugador frente a 3 CPU:** la CPU lanza 5–6 ataques por campaña; el
  jugador termina con 6–10 provincias y una CPU acaba eliminada. Nadie llega a
  la dominación sin jugar activamente.
- **4 jugadores:** como no hay naciones de CPU jugables, no hay ataques de CPU;
  todas las partidas terminan por tiempo.
