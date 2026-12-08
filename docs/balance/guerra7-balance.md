# Guerra 7 — Informe de equilibrio (2026-12-08)

Generado con `npm run balance:g7` (2687 batallas deterministas, 221 s). Cada batalla usa el simulador real de campaña (`autoRotateLaunch: false`, 8 carriles, 180 s máximo). Las políticas deciden cada 250 ms. "Atacante" es el equipo humano que inicia la batalla; la CPU usa la recarga ×1,1 de las reglas actuales.

## Políticas simuladas

- **auto** — Comportamiento actual de la CPU y de un jugador pasivo: lanza en automático la tropa seleccionada por defecto en el carril 0.
- **free_lane** — Automático, pero cambia al carril con menos enemigos.
- **blocking** — Automático, pero cambia al carril donde el rival tiene más ventaja.
- **rotation** — Lanza a mano todas sus tropas en orden, en un único carril, y usa Espartaco al estar disponible.
- **tactical** — Rotación del ejército en el carril con menos enemigos y Espartaco al estar disponible.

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

## E2 · Estrategias del atacante contra la CPU actual

| Política | Victoria·empate·derrota | Duración media | Victoria por clan de la CPU |
| --- | --- | --- | --- |
| auto | 76·0·24 | 81 s | Cazador 57 % · Colosal 100 % · Cavernícola 57 % · Clero 57 % · Bosque 57 % · Cielo 100 % · Ilusionista 100 % |
| free_lane | 43·33·24 | 132 s | Cazador 43 % · Colosal 43 % · Cavernícola 43 % · Clero 43 % · Bosque 43 % · Cielo 43 % · Ilusionista 43 % |
| blocking | 70·5·24 | 117 s | Cazador 50 % · Colosal 100 % · Cavernícola 57 % · Clero 36 % · Bosque 50 % · Cielo 100 % · Ilusionista 100 % |
| rotation | 100·0·0 | 78 s | Cazador 100 % · Colosal 100 % · Cavernícola 100 % · Clero 100 % · Bosque 100 % · Cielo 100 % · Ilusionista 100 % |
| tactical | 8·41·51 | 119 s | Cazador 14 % · Colosal 0 % · Cavernícola 14 % · Clero 14 % · Bosque 14 % · Cielo 0 % · Ilusionista 0 % |

## E3 · Estrategia contra estrategia (dos humanos, todos los clanes)

Resultado de la política de la fila (atacante) contra la de la columna (defensor), en victoria·empate·derrota (%).

| Atacante \ Rival | auto | free_lane | blocking | rotation | tactical |
| --- | --- | --- | --- | --- | --- |
| **auto** | 24·51·24 | 24·51·24 | 24·24·51 | 0·0·100 | 92·8·0 |
| **free_lane** | 24·51·24 | 24·51·24 | 57·43·0 | 92·8·0 | 92·8·0 |
| **blocking** | 37·39·24 | 0·43·57 | 24·18·57 | 0·0·100 | 20·8·71 |
| **rotation** | 100·0·0 | 0·8·92 | 100·0·0 | 47·4·49 | 24·51·24 |
| **tactical** | 0·8·92 | 0·8·92 | 71·8·20 | 24·51·24 | 24·51·24 |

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
| Guerrero | 7160 | 8.3 | 0.91 |
| Guerrero con aspecto de arquero | 1056 | 3.7 | 0.90 |
| Paloma con aspecto de guerrero con caballo | 1488 | 0.0 | 0.87 |
| Mago | 912 | 0.0 | 0.86 |
| Escudero | 7420 | 0.0 | 0.84 |
| Arquero con escudo | 1400 | 0.0 | 0.82 |
| Arquero con caballo | 1400 | 0.0 | 0.82 |
| Guerrero sin escudo | 1400 | 9.7 | 0.80 |
| Escudero con clavos | 1400 | 0.0 | 0.77 |
| Guerrero con maza | 1400 | 27.6 | 0.75 |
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
| Guerrero sin escudo | 71 % | 1750 ms | 1.25 m/s | 35 | 25 |
| Arquero con caballo | 69 % | 2500 ms | 1.5 m/s | 35 | 17 |
| Judas | 63 % | 5000 ms | 0.1 m/s | 1 | 0 |
| Guerrero | 61 % | 1500 ms | 1 m/s | 50 | 17 |
| Guerrero con aspecto de arquero | 61 % | 1500 ms | 1 m/s | 50 | 17 |
| Guerrero con caballo | 56 % | 2000 ms | 1.75 m/s | 50 | 17 |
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
| Guerrero | 8.3 | 12.7 | 0·100·0 |
| Arquero | 0.0 | 0.0 | 0·100·0 |
| Escudero | 0.0 | 0.0 | 0·100·0 |
| Arquero con escudo | 0.0 | 0.0 | 0·100·0 |
| Escudero con clavos | 0.0 | 0.0 | 0·100·0 |
| Escudero pesado | 0.0 | 0.0 | 0·100·0 |
| Liebre | 177.0 | 177.0 | 0·100·0 |
| Guerrero sin escudo | 0.0 | 0.0 | 0·100·0 |
| Guerrero con maza | 25.0 | 0.0 | 100·0·0 |
| Mago | 0.0 | 0.0 | 0·100·0 |
| Curandero | 0.0 | 0.0 | 0·100·0 |
| Guerrero con caballo | 0.0 | 0.0 | 0·100·0 |
| Arquero con caballo | 0.0 | 0.0 | 0·100·0 |
| Paloma | 177.0 | 177.0 | 0·100·0 |
| Judas | 0.0 | 0.0 | 0·100·0 |
| Guerrero con aspecto de arquero | 8.3 | 11.3 | 0·100·0 |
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
