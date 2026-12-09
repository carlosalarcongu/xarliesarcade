# Guerra 7 — Fase 2: análisis del combate y decisiones pendientes

Basado en `docs/balance/guerra7-balance.md` (generado con `npm run balance:g7`,
2.687 batallas deterministas del simulador real) y en la lectura de
`lib/guerra7/combatSimulator.js` y `lib/guerra7/campaignBattleManager.js`.

## Cómo funciona hoy el combate de campaña

- **4 carriles independientes** (eran 8 cuando se hizo este análisis; las cifras de abajo son de entonces). Las unidades solo interactúan con enemigos de su
  propio carril. Una unidad que llega al final suma un 2 % al frente; se gana al
  100 % o, a los 180 s, con al menos un 75 %. Si no, empate.
- **Lanzar reinicia todas las recargas.** El ritmo de lanzamiento lo marca la
  recarga de la tropa lanzada: lanzar siempre la más barata maximiza el ritmo.
- **El automático de campaña lanza solo la tropa seleccionada**
  (`autoRotateLaunch: false`, decisión previa protegida por
  `test/guerra7CampaignAutoRotation.test.js`). Por defecto es la de menor
  recarga del clan: Guerrero en cuatro clanes y un "corredor" (Liebre o Paloma,
  10 PV, sin ataque, 3 m/s, 1 s de recarga) en Colosal, Cielo e Ilusionista.
- **La CPU no elige carril.** `chooseLane` devuelve el carril seleccionado y la
  CPU nunca lo cambia: todas sus tropas van al carril 0. No usa Espartaco ni
  cambia de tropa. Su única diferencia es la recarga ×1,1.

## Conclusiones de las simulaciones

1. **La batalla es una carrera de carriles vacíos.** Como los carriles no se
   afectan, quien lanza más rápido en un carril sin oposición gana o, a igual
   ritmo, empata (cada impacto se cancela con el del rival). Defender solo es
   posible compartiendo carril con el atacante.
2. **La CPU es trivial de batir y a la vez arbitraria.** Rotar el ejército en el
   carril 0 (`rotation`) gana el 100 % contra cualquier CPU. En cambio, el
   automático de un jugador pasivo gana o pierde al 100 % según su clan y el de
   la CPU (E1): un corredor cara a cara contra guerreros pierde siempre, y en un
   carril libre gana siempre.
3. **La composición casi no importa con el automático.** Solo cuenta la tropa por
   defecto, así que las cuatro naciones con Guerrero juegan idéntico (E1).
4. **No hay una estrategia dominante, pero el equilibrio es frágil.** Las
   políticas forman ciclos (E3): `rotation` bate a `auto` y `blocking`;
   `free_lane` bate a `rotation` y `tactical`; `tactical` bate a `blocking`.
   Más de la mitad de los enfrentamientos igualados acaban en empate por tiempo.
5. **Clanes (juego táctico, E4):** Bosque e Ilusionista 79 %, Cazador 64 %,
   Colosal y Cavernícola 43 %, Clero y Cielo 21 %.
6. **Unidades (E4/E5):** los corredores tienen la mejor relación impacto por
   lanzamiento y ganan una carrera sola en 28 s. Judas (0,16 impactos por
   lanzamiento), el Escudero pesado y el Curandero aportan poco. En duelos cara a
   cara dominan los arqueros. Escuderos, arqueros y magos en espejo se bloquean
   para siempre sin puntuar.
7. **Fallo de simetría (E6).** Con el mismo ejército en ambos lados y en el mismo
   carril, el resultado depende del lado: con Guerreros, el que avanza hacia la
   izquierda (siempre el defensor en campaña) suma ~12,7 impactos frente a ~8,3;
   con Guerreros con maza, el atacante gana siempre (25 a 0). Sigue al equipo
   que avanza en sentido −1 (el segundo de la lista), no al rol. Hipótesis: orden
   de resolución dentro del tick o redondeo de posiciones; falta aislarlo.

## Decisiones que necesito

### D1 · Fallo de simetría
- **A (recomendada):** corregirlo en el simulador para que el orden de los
  equipos no influya (resolver ataques simultáneos en el mismo tick). Cambia
  también la simulación individual, pero solo para eliminar una ventaja injusta;
  lo verificaría con E6 (impactos iguales en espejo).
- **B:** dejarlo y compensarlo con reglas. No lo recomiendo: es un sesgo oculto.

### D2 · Comportamiento de la CPU en batalla
- **A (recomendada):** IA de carriles sencilla y legible. Cada ~1 s defiende el
  carril donde el rival empuja más (con la tropa que mejor responde según los
  duelos de E5) y, si no hay amenaza, ataca un carril libre. Con niveles de
  dificultad mediante el tiempo de reacción (p. ej. 2 s, 1 s y 0,5 s).
- **B:** rotación aleatoria de carril y tropa. Simple, pero no enseña nada al
  jugador.
- **C:** dejarla como está. Seguirá siendo trivial con `rotation` y arbitraria
  con el automático.

### D3 · Rotación automática en campaña
- **A:** mantener la decisión actual (solo la tropa seleccionada) y que la
  profundidad venga de la IA y de los carriles.
- **B:** activar la rotación solo para la CPU (su ejército entero importa;
  el jugador conserva el control).
- **C:** opción del jugador: botón "rotar ejército" junto al automático.

### D4 · Interacción entre carriles
Ahora es nula y por eso todo es una carrera. Opciones, de menor a mayor cambio:
- **A:** los arqueros y magos pueden disparar al carril adyacente (alcance
  lateral); defender cubre más de un carril.
- **B:** un impacto de frente vale menos si el rival tiene más tropas vivas en
  el campo (premia defender antes que correr).
- **C:** dejarlo y ajustar solo números (D5).

### D5 · Ajustes numéricos sugeridos (a validar con el laboratorio)
- Corredores: recarga de 1 s a 1,5 s o velocidad de 3 a 2 m/s (ganan una carrera
  sola en 28 s, la mitad que un Guerrero).
- Judas, Escudero pesado y Curandero: revisar su función; hoy casi no
  contribuyen.
- Fin por tiempo: decidir si el que va por delante gana aunque no llegue al
  75 % (reduciría los empates, ahora mayoritarios en partidas igualadas).

## Herramientas creadas

- `lib/guerra7/balanceLab.js`: simulación determinista de políticas sobre el
  simulador real, sin modificarlo.
- `npm run balance:g7 [-- --seeds N]`: batería E1–E6 → `docs/balance/guerra7-balance.md` y `.json`.
- `test/guerra7BalanceLab.test.js`: determinismo y coherencia de estadísticas.

Cualquier cambio de reglas que se apruebe se validará volviendo a ejecutar la
batería y comparando los informes.

## Decisiones aplicadas (2026-12-08)

### D1 · A — Simetría corregida
`lib/guerra7/combatAttacks.js` separa el golpe cuerpo a cuerpo en planificar y
aplicar, y `resolveMeleeAttacks` resuelve todos los golpes de un tick a la vez:
una unidad derrotada en ese instante también golpea. `combatSimulator.js` lo usa
en el bucle de ataques. Afecta también a la simulación individual (solo elimina
la ventaja del orden). `performMeleeAttack` mantiene su contrato.
Verificación: E6 da impactos idénticos en ambos lados para todas las unidades;
`test/guerra7CombatSymmetry.test.js`.

### D2 · A — IA de carriles de la CPU
`lib/guerra7/battleAi.js`, enganchada en `campaignBattleManager.advanceRoom` para
los lados con `isCpu: true` (deja de actuar cuando un jugador asume la defensa).
Nivel en `RULES.bots.battleAiDifficulty` (`easy` | `normal`; por decisión
del 2026-12-08, `easy` por defecto). Se descartó un nivel "difícil": reaccionar en 0,5 s o usar Espartaco
no aumentaba la dificultad en el laboratorio.
Resultado del atacante (V·E·D, %) en E2:

| Política | CPU anterior | IA fácil | IA normal |
| --- | --- | --- | --- |
| auto | 76·0·24 | 76·24·0 | 0·0·100 |
| free_lane | 43·33·24 | 76·24·0 | 43·0·57 |
| blocking | 65·10·24 | 43·33·24 | 0·0·100 |
| rotation | 100·0·0 | 100·0·0 | 31·4·65 |
| tactical | 8·41·51 | 76·24·0 | 20·29·51 |

Con la IA normal ya no existe una estrategia que gane siempre, pero un jugador
que solo deja el automático pierde siempre. Si se prefiere una CPU más
permisiva, basta con poner `battleAiDifficulty: 'easy'`.

### D3–D5 (decididas el 2026-12-08)
- D3: se mantiene `autoRotateLaunch: false` (solo la tropa seleccionada).
- D4: las unidades solo tienen efecto sobre su propio carril (sin cambios).
- D5: sin ajustes numéricos.
