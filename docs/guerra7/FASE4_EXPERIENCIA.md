# Guerra 7 — Fase 4: sensación de juego y experiencia

## Qué se ha añadido

| Pieza | Dónde | Qué hace |
| --- | --- | --- |
| Detección de eventos | `public/js/guerra7-events.js` | Compara estados consecutivos de campaña y produce avisos: te atacan, provincia perdida o conquistada, cambios ajenos, defensa resistida, eliminaciones, inicio, fin y resultado. Lógica pura, probada en Node. |
| Presentación | `public/js/guerra7-feedback.js` | Avisos breves (máx. 3 en pantalla, los informativos se agrupan), sonidos sintetizados con Web Audio (sin archivos), vibración, preferencias y tutorial. |
| Mapa | `public/js/guerra7.js`, `public/css/guerra7.css` | Provincias enemigas, neutrales y fronterizas diferenciadas; las propias atacadas laten; un cambio de dueño se destaca 2,6 s. |
| Reloj | `guerra7-campaign.js` | Aviso y reloj en rojo en el último minuto. |
| Tutorial | `guerra7-feedback.js` | Cinco consejos contextuales (lobby, guerra, te atacan, batalla, final), cada uno una sola vez; «Ver tutorial» los reinicia. |
| Transiciones | `public/css/guerra7.css` | Entrada suave de lobby, mapa, combate y resultados. |
| Corrección | `views/games/guerra7.ejs` | La enciclopedia mostraba 42 secuencias `\n` literales como texto. |

## Decisiones de diseño tomadas (revisables)

- **Sonido y vibración activados por defecto**, con botones para desactivarlos
  que se recuerdan en el dispositivo (`localStorage`). El botón de vibración
  solo aparece si el navegador la admite (no en iPhone).
- **Solo vibran** los avisos importantes: te atacan, pierdes una provincia,
  te eliminan y la victoria.
- **Un único sonido y vibración por tanda** de eventos (el más importante) y
  como máximo un sonido cada 250 ms, para no saturar.
- **Sin cambios al conectarse**: la primera lectura del estado no genera avisos;
  tampoco la revancha ni un cambio de sala.

## Rendimiento móvil

No hay bucles nuevos: todo responde a eventos. Las únicas animaciones
continuas son las de las provincias propias bajo ataque. Con
`prefers-reduced-motion` se desactivan todas las animaciones nuevas.

## Pendiente de verificar a mano

No hay navegador en el servidor de desarrollo: falta comprobar en móvil el
aspecto de los avisos, los colores del mapa, el sonido (requiere un primer
toque en la pantalla) y la vibración (Android).
