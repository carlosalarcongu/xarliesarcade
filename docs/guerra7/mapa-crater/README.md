# Guerra 7 · Escenario «El Cráter de Eldoria»

Mapa nuevo e independiente del volcánico de 16 provincias: **40 provincias, 12 países, hasta 6 jugadores humanos**, con silueta en **X** y un gran cráter volcánico en el centro.

![Vista previa](crater-map-preview.png)

- Vista previa en alta resolución: `crater-map-preview.png` (3920 × 2800, con leyenda).
- Versión SVG interactiva independiente: `crater-map-interactive.svg` (ábrela en el navegador; clic en una provincia = ficha con país y vecinas).
- En el juego: el anfitrión elige **«El Cráter»** en el lobby (bloque *Cartografía*). El volcánico sigue siendo el **mapa predeterminado**.

## Distribución política

| Tipo de país | Países | Provincias por país | Total |
|---|---:|---:|---:|
| Elegibles | 8 | 4 | 32 |
| Neutrales | 4 | 2 | 8 |
| **Total** | **12** | | **40** |

`8 × 4 + 4 × 2 = 40` (lo comprueban `test/guerra7CraterMap.test.js` y `npm run validate:g7-maps`).

Cada uno de los cuatro brazos contiene **dos países elegibles** (uno a cada lado del eje del brazo) y **un país neutral** en la base, junto al cráter: 10 provincias por brazo. Los neutrales forman un anillo alrededor del cráter, separado por cuatro **pasos de tierra** entre brazos.

## Países, colores HEX y capitales

| # | País | Tipo | Brazo | Color | HEX | Capital | Provincias |
|---|---|---|---|---|---|---|---|
| 1 | ⚓ Azurmar | Elegible | NE · Brazo del Alba | Azul marino | `#1C3E96` | ♜ Marazul | Marazul, Brumalta, Cobaltia, Ondanoche |
| 2 | 🔥 Ascaria | Elegible | NE · Brazo del Alba | Naranja quemado | `#B0521A` | ♜ Brasalia | Ascuas, Brasalia, Ceniciel, Fraguahonda |
| 3 | 🌲 Silvania | Elegible | SE · Brazo de las Brasas | Verde bosque | `#17633A` | ♜ Pinarcia | Robledal, Hojaverde, Pinarcia, Musgania |
| 4 | 🌹 Carmesia | Elegible | SE · Brazo de las Brasas | Magenta oscuro | `#96205E` | ♜ Carmín | Carmín, Rosanegra, Fucsalia, Magentia |
| 5 | 🌾 Ocrelia | Elegible | SW · Brazo del Ocaso | Amarillo ocre oscuro | `#8F6A08` | ♜ Mieladar | Ocrena, Doraldía, Arenalto, Mieladar |
| 6 | 🌙 Umbravia | Elegible | SW · Brazo del Ocaso | Violeta oscuro | `#622A86` | ♜ Amatista | Sombrael, Lirioscuro, Amatista, Nocturna |
| 7 | 🐚 Tethyra | Elegible | NW · Brazo de la Bruma | Turquesa profundo | `#0B7470` | ♜ Mareahonda | Mareahonda, Turquesina, Coralis, Aguaviva |
| 8 | 🛡️ Granatia | Elegible | NW · Brazo de la Bruma | Granate | `#8B1E2B` | ♜ Granalia | Granalia, Rojavera, Cárdena, Bermejal |
| 9 | 🫒 Olvera | Neutral | NE · Brazo del Alba | Verde oliva apagado | `#5E5A3A` | ♜ Cañaseca | Olivar, Cañaseca |
| 10 | 🌋 Cinérea | Neutral | SE · Brazo de las Brasas | Marrón volcánico | `#6B4428` | ♜ Escoria | Escoria, Basaltia |
| 11 | 🪨 Petrolia | Neutral | SW · Brazo del Ocaso | Cian petróleo | `#21505E` | ♜ Pozohondo | Pozohondo, Estigia |
| 12 | ⛰️ Pizarria | Neutral | NW · Brazo de la Bruma | Pizarra | `#55515C` | ♜ Grisalia | Lajaroca, Grisalia |

- Paleta oscura de estética militar: diferencia mínima entre cualquier par **ΔE2000 = 15,2** (Azurmar/Umbravia, que están en brazos opuestos), L* ≤ 47 en todos y contraste ≥ 3,4 : 1 con la frontera clara `#E8D5A6`.
- Los neutrales usan tonos más apagados y, además, un **rayado diagonal** y rótulos en cursiva. El rayado desaparece si la provincia cambia de dueño durante la campaña.
- **Capitales**: una por país, sorteadas con la semilla `eldoria-crater-capitales-v1` y guardadas en los JSON. No cambian al recargar, iniciar partida ni reconectar. Marca: castillo (♜ en el juego; castillo vectorial en la vista previa).

## Provincias y conexiones

Las provincias se numeran del cráter hacia la punta del brazo (`cr_<país>_1` es la más interior).

| Id | Provincia | País | Capital | Vecinas |
|---|---|---|---|---|
| `cr_azurmar_1` | Marazul | Azurmar | ♜ | Brumalta, Granalia, Olivar |
| `cr_azurmar_2` | Brumalta | Azurmar |  | Ascuas, Brasalia, Marazul, Cobaltia, Olivar, Cañaseca |
| `cr_azurmar_3` | Cobaltia | Azurmar |  | Brasalia, Ceniciel, Brumalta, Ondanoche |
| `cr_azurmar_4` | Ondanoche | Azurmar |  | Ceniciel, Fraguahonda, Cobaltia |
| `cr_ascaria_1` | Ascuas | Ascaria |  | Brasalia, Brumalta, Cañaseca, Robledal |
| `cr_ascaria_2` | Brasalia | Ascaria | ♜ | Ascuas, Ceniciel, Brumalta, Cobaltia |
| `cr_ascaria_3` | Ceniciel | Ascaria |  | Brasalia, Fraguahonda, Cobaltia, Ondanoche |
| `cr_ascaria_4` | Fraguahonda | Ascaria |  | Ceniciel, Ondanoche |
| `cr_silvania_1` | Robledal | Silvania |  | Ascuas, Escoria, Hojaverde |
| `cr_silvania_2` | Hojaverde | Silvania |  | Carmín, Rosanegra, Escoria, Basaltia, Robledal, Pinarcia |
| `cr_silvania_3` | Pinarcia | Silvania | ♜ | Rosanegra, Fucsalia, Hojaverde, Musgania |
| `cr_silvania_4` | Musgania | Silvania |  | Fucsalia, Magentia, Pinarcia |
| `cr_carmesia_1` | Carmín | Carmesia | ♜ | Rosanegra, Basaltia, Ocrena, Hojaverde |
| `cr_carmesia_2` | Rosanegra | Carmesia |  | Carmín, Fucsalia, Hojaverde, Pinarcia |
| `cr_carmesia_3` | Fucsalia | Carmesia |  | Rosanegra, Magentia, Pinarcia, Musgania |
| `cr_carmesia_4` | Magentia | Carmesia |  | Fucsalia, Musgania |
| `cr_ocrelia_1` | Ocrena | Ocrelia |  | Carmín, Doraldía, Pozohondo |
| `cr_ocrelia_2` | Doraldía | Ocrelia |  | Ocrena, Arenalto, Pozohondo, Estigia, Sombrael, Lirioscuro |
| `cr_ocrelia_3` | Arenalto | Ocrelia |  | Doraldía, Mieladar, Lirioscuro, Amatista |
| `cr_ocrelia_4` | Mieladar | Ocrelia | ♜ | Arenalto, Amatista, Nocturna |
| `cr_umbravia_1` | Sombrael | Umbravia |  | Doraldía, Estigia, Mareahonda, Lirioscuro |
| `cr_umbravia_2` | Lirioscuro | Umbravia |  | Doraldía, Arenalto, Sombrael, Amatista |
| `cr_umbravia_3` | Amatista | Umbravia | ♜ | Arenalto, Mieladar, Lirioscuro, Nocturna |
| `cr_umbravia_4` | Nocturna | Umbravia |  | Mieladar, Amatista |
| `cr_tethyra_1` | Mareahonda | Tethyra | ♜ | Lajaroca, Turquesina, Sombrael |
| `cr_tethyra_2` | Turquesina | Tethyra |  | Granalia, Rojavera, Lajaroca, Grisalia, Mareahonda, Coralis |
| `cr_tethyra_3` | Coralis | Tethyra |  | Rojavera, Cárdena, Turquesina, Aguaviva |
| `cr_tethyra_4` | Aguaviva | Tethyra |  | Cárdena, Bermejal, Coralis |
| `cr_granatia_1` | Granalia | Granatia | ♜ | Marazul, Rojavera, Grisalia, Turquesina |
| `cr_granatia_2` | Rojavera | Granatia |  | Granalia, Cárdena, Turquesina, Coralis |
| `cr_granatia_3` | Cárdena | Granatia |  | Rojavera, Bermejal, Coralis, Aguaviva |
| `cr_granatia_4` | Bermejal | Granatia |  | Cárdena, Aguaviva |
| `cr_olvera_1` | Olivar | Olvera |  | Marazul, Brumalta, Cañaseca |
| `cr_olvera_2` | Cañaseca | Olvera | ♜ | Ascuas, Brumalta, Olivar |
| `cr_cinerea_1` | Escoria | Cinérea | ♜ | Basaltia, Robledal, Hojaverde |
| `cr_cinerea_2` | Basaltia | Cinérea |  | Carmín, Escoria, Hojaverde |
| `cr_petrolia_1` | Pozohondo | Petrolia | ♜ | Ocrena, Doraldía, Estigia |
| `cr_petrolia_2` | Estigia | Petrolia |  | Doraldía, Pozohondo, Sombrael |
| `cr_pizarria_1` | Lajaroca | Pizarria |  | Grisalia, Mareahonda, Turquesina |
| `cr_pizarria_2` | Grisalia | Pizarria | ♜ | Granalia, Lajaroca, Turquesina |

### Conexiones entre países (16)

| País A | País B | Fronteras (provincias) |
|---|---|---|
| Azurmar | Ascaria | Ascuas–Brumalta, Brasalia–Brumalta, Brasalia–Cobaltia, Ceniciel–Cobaltia, Ceniciel–Ondanoche, Fraguahonda–Ondanoche |
| Azurmar | Granatia | Marazul–Granalia |
| Azurmar | Olvera | Marazul–Olivar, Brumalta–Olivar, Brumalta–Cañaseca |
| Ascaria | Silvania | Ascuas–Robledal |
| Ascaria | Olvera | Ascuas–Cañaseca |
| Silvania | Carmesia | Carmín–Hojaverde, Rosanegra–Hojaverde, Rosanegra–Pinarcia, Fucsalia–Pinarcia, Fucsalia–Musgania, Magentia–Musgania |
| Silvania | Cinérea | Escoria–Robledal, Escoria–Hojaverde, Basaltia–Hojaverde |
| Carmesia | Ocrelia | Carmín–Ocrena |
| Carmesia | Cinérea | Carmín–Basaltia |
| Ocrelia | Umbravia | Doraldía–Sombrael, Doraldía–Lirioscuro, Arenalto–Lirioscuro, Arenalto–Amatista, Mieladar–Amatista, Mieladar–Nocturna |
| Ocrelia | Petrolia | Ocrena–Pozohondo, Doraldía–Pozohondo, Doraldía–Estigia |
| Umbravia | Tethyra | Mareahonda–Sombrael |
| Umbravia | Petrolia | Estigia–Sombrael |
| Tethyra | Granatia | Granalia–Turquesina, Rojavera–Turquesina, Rojavera–Coralis, Cárdena–Coralis, Cárdena–Aguaviva, Bermejal–Aguaviva |
| Tethyra | Pizarria | Lajaroca–Mareahonda, Lajaroca–Turquesina, Grisalia–Turquesina |
| Granatia | Pizarria | Granalia–Grisalia |

**Lectura estratégica.** El anillo interior (las provincias junto al cráter) es la vía más corta entre brazos y el centro de gravedad del mapa. Cada brazo es un frente largo de seis fronteras entre sus dos países. Los cuatro pasos entre brazos (Marazul–Granalia, Ascuas–Robledal, Carmín–Ocrena, Mareahonda–Sombrael) son cuellos de botella de una sola frontera. El cráter no tiene reglas especiales: es un accidente geográfico que **no se puede atravesar**, porque no hay conexiones a través de él.

## Archivos

| Archivo | Contenido |
|---|---|
| `scripts/guerra7/crater-map/design.js` | **Fuente editable**: países, nombres, colores, brazos, semillas y parámetros geográficos |
| `scripts/guerra7/crater-map/generate.js` | Generador reproducible (raster → Voronoi relajado por país → fronteras compartidas vectorizadas) |
| `scripts/guerra7/crater-map/art.js` | Fondo SVG (mar, costa, cráter), capa de relieve y SVG interactivo |
| `scripts/guerra7/crater-map/render-preview.py` | Vista previa PNG (solo necesita Pillow) |
| `data/guerra7/crater/geometry.json` | Polígonos normalizados, vecinos, puntos de etiqueta y contorno del cráter (mismo formato que `volcanic_provinces.json`) |
| `data/guerra7/crater/world.json` | Modelo político (mismo formato que `guerra7_world.json`) |
| `data/guerra7/crater/scenario.json` | Situación inicial (mismo formato que `guerra7_scenario.json`) |
| `public/img/games/craterMap.svg` | Fondo del mapa en el juego |
| `public/img/games/craterMap-overlay.svg` | Relieve y borde del cráter sobre las provincias (no intercepta clics) |
| `lib/guerra7/mapRegistry.js` | Registro de mapas (volcánico predeterminado + Cráter) |
| `lib/guerra7/mapValidation.js` | Validación de escenarios |
| `scripts/guerra7/validate-map.js` | Informe de validación (`npm run validate:g7-maps`) |

Regenerar todo: `npm run map:g7-crater`. Los JSON y SVG no se editan a mano. El test de reproducibilidad regenera el mapa en una carpeta temporal y exige archivos idénticos.

## Reglas que no cambian

- Mismas reglas de asignación que el volcánico: elección manual o aleatoria, una nación distinta por jugador y neutrales no elegibles.
- Los elegibles que nadie elige se comportan **igual que en el volcánico** (la IA de campaña existente, que un jugador que llega tarde puede reclamar). Este mapa no añade ninguna IA nueva.
- Los neutrales conservan su IA defensiva de siempre.
- Sin reglas nuevas de movimiento ni de combate. El cráter no es provincia ni país.
