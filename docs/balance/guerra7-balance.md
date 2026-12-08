# Guerra 7 — Informe de equilibrio (2026-12-08)

Generado con `npm run balance:g7` (2932 batallas deterministas, 239 s). Cada batalla usa el simulador real de campaña (`autoRotateLaunch: false`, 8 carriles, 180 s máximo). Las políticas deciden cada 250 ms. "Atacante" es el equipo humano que inicia la batalla; la CPU usa la recarga ×1,1 de las reglas actuales.

## Políticas simuladas

- **auto** — Comportamiento actual de la CPU y de un jugador pasivo: lanza en automático la tropa seleccionada por defecto en el carril 0.
- **free_lane** — Automático, pero cambia al carril con menos enemigos.
- **blocking** — Automático, pero cambia al carril donde el rival tiene más ventaja.
- **rotation** — Lanza a mano todas sus tropas en orden, en un único carril, y usa Espartaco al estar disponible.
- **tactical** — Rotación del ejército en el carril con menos enemigos y Espartaco al estar disponible.
- **cpu_easy** — IA de carriles de la CPU en dificultad easy: defiende el carril amenazado con la mejor respuesta y ataca por carriles libres.
- **cpu_normal** — IA de carriles de la CPU en dificultad normal: defiende el carril amenazado con la mejor respuesta y ataca por carriles libres.

## Unidad que lanza el automático por defecto en cada clan

| Clan | Unidad por defecto |
| --- | --- |
| Cazador | Guerrero |
| Colosal | Liebre |
| Cavernícola | Guerrero |
| Clero | Guerrero |
| Bosque | Guerrero |
| Cielo | Paloma |
| Ilusionista | Paloma con aspecto de guerrero con caballo |

## E1 · Batalla de campaña actual (humano en automático contra la CPU)

Resultado del atacante humano (victoria·empate·derrota, %); los dos lanzan en automático su tropa por defecto en el carril 0.

| Atacante \ Defensor | Cazador | Colosal | Cavernícola | Clero | Bosque | Cielo | Ilusionista |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Cazador** | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 |
| **Colosal** | 0·0·100 | 100·0·0 | 0·0·100 | 0·0·100 | 0·0·100 | 100·0·0 | 100·0·0 |
| **Cavernícola** | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 |
| **Clero** | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 |
| **Bosque** | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 | 100·0·0 |
| **Cielo** | 0·0·100 | 100·0·0 | 0·0·100 | 0·0·100 | 0·0·100 | 100·0·0 | 100·0·0 |
| **Ilusionista** | 0·0·100 | 100·0·0 | 0·0·100 | 0·0·100 | 0·0·100 | 100·0·0 | 100·0·0 |

## E2 · Estrategias del atacante contra la CPU

Resultado del atacante humano (victoria·empate·derrota, %) contra la CPU defensora: la anterior (tropa por defecto en el carril 0) y la IA de carriles (`lib/guerra7/battleAi.js`) en sus dos niveles. Todos los clanes contra todos.

| Política | CPU anterior | IA fácil | IA normal | Duración media (IA normal) |
| --- | --- | --- | --- | --- |
| auto | 76·0·24 | 76·24·0 | 0·0·100 | 93 s |
| free_lane | 43·33·24 | 76·24·0 | 43·0·57 | 116 s |
| blocking | 65·10·24 | 43·33·24 | 0·0·100 | 84 s |
| rotation | 100·0·0 | 100·0·0 | 31·4·65 | 98 s |
| tactical | 8·41·51 | 76·24·0 | 20·29·51 | 152 s |

## E3 · Estrategia contra estrategia (dos humanos, todos los clanes)

Resultado de la política de la fila (atacante) contra la de la columna (defensor), en victoria·empate·derrota (%).

| Atacante \ Rival | auto | free_lane | blocking | rotation | tactical |
| --- | --- | --- | --- | --- | --- |
| **auto** | 24·51·24 | 24·51·24 | 24·51·24 | 0·0·100 | 92·8·0 |
| **free_lane** | 24·51·24 | 24·51·24 | 24·76·0 | 92·8·0 | 92·8·0 |
| **blocking** | 24·51·24 | 0·76·24 | 24·51·24 | 0·0·100 | 20·16·63 |
| **rotation** | 100·0·0 | 0·8·92 | 100·0·0 | 39·22·39 | 24·51·24 |
| **tactical** | 0·8·92 | 0·8·92 | 63·16·20 | 24·51·24 | 24·51·24 |

## E4 · Equilibrio entre clanes con juego táctico

Ambos bandos humanos con la política táctica. En espejo (mismo clan), el atacante gana el 0 % de las batallas.

| Clan | Puntuación global (victorias + ½ empates) |
| --- | --- |
| Bosque | 79 % |
| Ilusionista | 79 % |
| Cazador | 64 % |
| Colosal | 43 % |
| Cavernícola | 43 % |
| Clero | 21 % |
| Cielo | 21 % |

Resultado del clan de la fila como atacante (victoria·empate·derrota, %):

| Atacante \ Defensor | Cazador | Colosal | Cavernícola | Clero | Bosque | Cielo | Ilusionista |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Cazador** | 0·100·0 | 0·100·0 | 0·100·0 | 100·0·0 | 0·100·0 | 100·0·0 | 0·100·0 |
| **Colosal** | 0·100·0 | 0·100·0 | 0·100·0 | 0·100·0 | 0·0·100 | 100·0·0 | 0·0·100 |
| **Cavernícola** | 0·100·0 | 0·100·0 | 0·100·0 | 100·0·0 | 0·0·100 | 0·100·0 | 0·0·100 |
| **Clero** | 0·0·100 | 0·100·0 | 0·0·100 | 0·100·0 | 0·0·100 | 0·100·0 | 0·0·100 |
| **Bosque** | 0·100·0 | 100·0·0 | 100·0·0 | 100·0·0 | 0·100·0 | 100·0·0 | 0·100·0 |
| **Cielo** | 0·0·100 | 0·0·100 | 0·100·0 | 0·100·0 | 0·0·100 | 0·100·0 | 0·0·100 |
| **Ilusionista** | 0·100·0 | 100·0·0 | 100·0·0 | 100·0·0 | 0·100·0 | 100·0·0 | 0·100·0 |

### Eficacia por unidad (partidas tácticas de E4)

| Unidad | Lanzadas | Daño por lanzamiento | Impactos de frente por lanzamiento |
| --- | --- | --- | --- |
| Liebre | 912 | 0.0 | 1.00 |
| Guerrero con caballo | 952 | 2.6 | 0.99 |
| Paloma | 800 | 0.0 | 0.99 |
| Arquero | 7036 | 0.0 | 0.91 |
| Guerrero | 7160 | 8.4 | 0.90 |
| Guerrero con aspecto de arquero | 1056 | 3.7 | 0.90 |
| Paloma con aspecto de guerrero con caballo | 1488 | 0.0 | 0.87 |
| Mago | 912 | 0.0 | 0.86 |
| Escudero | 7420 | 0.0 | 0.84 |
| Arquero con escudo | 1400 | 0.0 | 0.82 |
| Arquero con caballo | 1400 | 0.0 | 0.82 |
| Guerrero sin escudo | 1400 | 9.9 | 0.78 |
| Escudero con clavos | 1400 | 0.0 | 0.77 |
| Guerrero con maza | 1400 | 28.4 | 0.73 |
| Curandero | 1312 | 0.0 | 0.63 |
| Escudero pesado | 1304 | 0.0 | 0.52 |
| Judas | 1624 | 0.0 | 0.16 |

## E5 · Duelos de una sola unidad en el mismo carril

Cada ejército tiene un único tipo de unidad; ambos en automático en el carril 0.

| Unidad | Victoria media en duelos | Recarga | Velocidad | Vida | Daño |
| --- | --- | --- | --- | --- | --- |
| Arquero con escudo | 100 % | 2250 ms | 1 m/s | 45 | 17 |
| Arquero | 94 % | 2000 ms | 1 m/s | 35 | 17 |
| Mago | 81 % | 2500 ms | 1 m/s | 30 | 12 |
| Guerrero sin escudo | 72 % | 1750 ms | 1.25 m/s | 35 | 25 |
| Arquero con caballo | 69 % | 2500 ms | 1.5 m/s | 35 | 17 |
| Guerrero | 66 % | 1500 ms | 1 m/s | 50 | 17 |
| Guerrero con aspecto de arquero | 66 % | 1500 ms | 1 m/s | 50 | 17 |
| Guerrero con caballo | 56 % | 2000 ms | 1.75 m/s | 50 | 17 |
| Judas | 53 % | 5000 ms | 0.1 m/s | 1 | 0 |
| Guerrero con maza | 44 % | 3000 ms | 0.5 m/s | 30 | 34 |
| Liebre | 38 % | 1000 ms | 3 m/s | 10 | 0 |
| Paloma | 38 % | 1000 ms | 3 m/s | 10 | 0 |
| Paloma con aspecto de guerrero con caballo | 38 % | 1000 ms | 3 m/s | 10 | 0 |
| Escudero | 9 % | 2000 ms | 1 m/s | 150 | 0 |
| Escudero con clavos | 9 % | 2500 ms | 1 m/s | 150 | 0 |
| Escudero pesado | 9 % | 4000 ms | 0.2 m/s | 300 | 0 |
| Curandero | 9 % | 2500 ms | 0.5 m/s | 15 | 0 |

## E6 · Simetría de lados (espejo cara a cara)

Mismo ejército de una unidad en los dos lados, en automático en el carril 0. En un simulador simétrico, ambos lados deberían sumar los mismos impactos.

| Unidad | Impactos del atacante (avanza →) | Impactos del defensor (avanza ←) | Victoria·empate·derrota |
| --- | --- | --- | --- |
| Guerrero | 0.0 | 0.0 | 0·100·0 |
| Arquero | 0.0 | 0.0 | 0·100·0 |
| Escudero | 0.0 | 0.0 | 0·100·0 |
| Arquero con escudo | 0.0 | 0.0 | 0·100·0 |
| Escudero con clavos | 0.0 | 0.0 | 0·100·0 |
| Escudero pesado | 0.0 | 0.0 | 0·100·0 |
| Liebre | 177.0 | 177.0 | 0·100·0 |
| Guerrero sin escudo | 0.0 | 0.0 | 0·100·0 |
| Guerrero con maza | 0.0 | 0.0 | 0·100·0 |
| Mago | 0.0 | 0.0 | 0·100·0 |
| Curandero | 0.0 | 0.0 | 0·100·0 |
| Guerrero con caballo | 0.0 | 0.0 | 0·100·0 |
| Arquero con caballo | 0.0 | 0.0 | 0·100·0 |
| Paloma | 177.0 | 177.0 | 0·100·0 |
| Judas | 0.0 | 0.0 | 0·100·0 |
| Guerrero con aspecto de arquero | 0.0 | 0.0 | 0·100·0 |
| Paloma con aspecto de guerrero con caballo | 177.0 | 177.0 | 0·100·0 |

### Carrera teórica en un carril vacío

Una carrera sin oposición necesita 25 impactos (2 % cada uno) para ganar desde el 50 %.

| Unidad | Impactos por minuto | Tiempo hasta la victoria |
| --- | --- | --- |
| Liebre | 60 | 28 s |
| Paloma | 60 | 28 s |
| Paloma con aspecto de guerrero con caballo | 60 | 28 s |
| Guerrero | 40 | 48 s |
| Guerrero con aspecto de arquero | 40 | 48 s |
| Guerrero sin escudo | 34 | 52 s |
| Guerrero con caballo | 30 | 55 s |
| Arquero | 30 | 60 s |
| Escudero | 30 | 60 s |
| Arquero con escudo | 27 | 66 s |
| Arquero con caballo | 24 | 68 s |
| Escudero con clavos | 24 | 72 s |
| Mago | 24 | 72 s |
| Curandero | 24 | 84 s |
| Guerrero con maza | 20 | 96 s |
| Escudero pesado | 15 | 156 s |
| Judas | 12 | no llega (límite 180 s) |
