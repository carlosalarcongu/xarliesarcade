MISIÓN: AUDITORÍA Y MODERNIZACIÓN INTEGRAL DE XARLIES ARCADE

Actúa como un equipo senior de ingeniería de software compuesto por especialistas en:

- Arquitectura backend Node.js.
- Frontend y UX/UI.
- Comunicaciones en tiempo real con Socket.IO.
- Testing y QA.
- Seguridad de aplicaciones web.
- Rendimiento y optimización.

Tu misión es realizar una auditoría completa y posteriormente modernizar el proyecto Xarlies Arcade.

No quiero una simple revisión superficial. Quiero que investigues, implementes mejoras, ejecutes pruebas, detectes errores y los corrijas.

Trabaja directamente sobre el repositorio actual.

OBJETIVO GENERAL

Conseguir una plataforma de juegos web:

- Robusta.
- Visualmente atractiva.
- Responsive.
- Estable en partidas multijugador.
- Preparada para múltiples partidas simultáneas.
- Con una arquitectura mantenible.
- Con una batería de pruebas automatizadas.
- Sin regresiones en los juegos existentes.

REGLAS FUNDAMENTALES

1. Inspecciona primero todo el proyecto.
2. No asumas que todos los juegos utilizan la misma arquitectura.
3. Identifica todos los juegos existentes y sus dependencias.
4. No elimines funcionalidades existentes.
5. No sustituyas tecnologías sin una justificación técnica.
6. No realices refactorizaciones masivas sin pruebas.
7. Trabaja incrementalmente.
8. Ejecuta pruebas después de cada cambio importante.
9. Documenta los cambios y decisiones.
10. No hagas push a GitHub ni despliegues en producción sin autorización.

Antes de realizar cambios, inspecciona el estado de Git y conserva todos los cambios existentes.

No utilices git reset --hard ni sobrescribas trabajo previo.

FASE 1. AUDITORÍA GLOBAL

Analiza el repositorio completo.

Identifica:

- Arquitectura general.
- Backend.
- Frontend.
- Servidor HTTP.
- Socket.IO.
- Bases de datos.
- Persistencia.
- Gestión de usuarios.
- Gestión de salas.
- Gestión de partidas.
- Dependencias.
- Scripts.
- Sistemas de compilación.
- Configuración de producción.

Identifica todos los juegos existentes.

Para cada juego documenta:

- Nombre.
- Archivos asociados.
- Mecánica.
- Eventos Socket.IO.
- Estado de persistencia.
- Dependencias.
- Tests existentes.
- Problemas detectados.

Genera un documento AUDIT.md con los resultados.

FASE 2. BATERÍA DE TESTS GLOBAL

Quiero una batería de pruebas que cubra TODOS los juegos existentes, no únicamente ISO & ITIL Challenge.

Primero identifica los mecanismos de testing actuales y reutilízalos cuando sea razonable.

Para cada juego implementa pruebas que cubran:

Funcionalidad

- Creación de partidas.
- Incorporación de jugadores.
- Salida de jugadores.
- Inicio de partidas.
- Desarrollo normal.
- Finalización.
- Reinicio.
- Estados inválidos.
- Entrada de jugadores durante una partida.
- Gestión de partidas simultáneas.

Comunicaciones

- Conexiones Socket.IO.
- Desconexiones.
- Reconexiones.
- Eventos duplicados.
- Mensajes malformados.
- Clientes que envían eventos fuera de orden.
- Jugadores que envían acciones no permitidas.
- Aislamiento entre salas.

Concurrencia

- Varios jugadores actuando simultáneamente.
- Varias partidas independientes.
- Acciones simultáneas sobre el mismo estado.
- Carreras entre temporizadores y respuestas.
- Desconexiones durante operaciones.

Seguridad

- Validación de datos recibidos.
- Manipulación de puntuaciones.
- Acceso no autorizado a salas.
- Suplantación de participantes.
- Abuso de eventos.
- Envío de payloads excesivamente grandes.
- Posibles vulnerabilidades de lógica.

Crea pruebas automatizadas y reproducibles.

Quiero poder ejecutar una única orden para lanzar toda la suite de pruebas.

Añade también una forma de ejecutar los tests individualmente por juego.

No simules resultados ni marques como probadas funcionalidades que no hayas ejecutado.

FASE 3. ARQUITECTURA SOCKET.IO

Realiza una auditoría específica de todas las comunicaciones en tiempo real.

Analiza:

- Organización de eventos.
- Nomenclatura.
- Namespaces.
- Rooms.
- Middleware.
- Validación de payloads.
- Gestión de conexiones.
- Gestión de desconexiones.
- Reconexión.
- Sincronización de estado.
- Temporizadores.
- Gestión de errores.
- Limpieza de recursos.
- Escalabilidad.

Busca problemas como:

- Memory leaks.
- Listeners duplicados.
- Eventos registrados varias veces.
- Salas que no se limpian.
- Estado inconsistente entre clientes.
- Race conditions.
- Mensajes que llegan a salas incorrectas.
- Clientes que pueden manipular el estado del servidor.

Diseña una arquitectura coherente que permita mantener todos los juegos sin duplicar innecesariamente código.

Cuando sea conveniente, implementa componentes compartidos para:

- Gestión de salas.
- Identificación de jugadores.
- Validación de eventos.
- Gestión de errores.
- Control de permisos.
- Limpieza de sesiones.
- Gestión de reconexiones.

No fuerces una abstracción común cuando dos juegos tengan necesidades realmente distintas.

La autoridad sobre el estado de las partidas debe permanecer en el servidor.

Mantén la compatibilidad con los clientes existentes.

FASE 4. REDISEÑO COMPLETO DE LA INTERFAZ

Quiero una mejora visual importante de la plataforma.

No quiero simplemente cambiar colores.

Primero analiza todas las pantallas y establece un sistema visual coherente.

Objetivos de diseño

- Diseño moderno.
- Estética cuidada.
- Buena jerarquía visual.
- Navegación intuitiva.
- Interacciones fluidas.
- Responsive real.
- Experiencia optimizada para móviles.
- Buena experiencia en escritorio.
- Accesibilidad.

Plataforma general

Revisa:

- Página principal.
- Hub de juegos.
- Navegación.
- Tarjetas de juegos.
- Menús.
- Botones.
- Formularios.
- Estados de carga.
- Mensajes de error.
- Modales.
- Salas de espera.

Cada juego

Mejora su interfaz respetando su identidad y mecánica.

No conviertas todos los juegos en copias visuales idénticas.

Quiero coherencia global, pero personalidad propia para cada juego.

Diseño responsive

Comprueba especialmente:

- Móviles Android.
- Pantallas pequeñas.
- Tablets.
- Ordenadores.

Evita scroll horizontal accidental, botones demasiado pequeños y elementos que se superponen.

No declares validada una prueba visual si no has podido ejecutarla en un navegador real.

FASE 5. RENDIMIENTO Y ESTABILIDAD

Analiza el rendimiento general.

Investiga:

- Uso de CPU.
- Uso de memoria.
- Gestión de temporizadores.
- Frecuencia de eventos.
- Tamaño de payloads.
- Operaciones de base de datos.
- Consultas repetitivas.
- Listeners innecesarios.
- Recursos no liberados.

Diseña pruebas de carga controladas en una instancia aislada.

No ejecutes pruebas de estrés contra la plataforma de producción.

No introduzcas optimizaciones sin medir previamente su impacto.

FASE 6. SEGURIDAD

Realiza una revisión de seguridad general.

Comprueba:

- Validación de entradas.
- Control de acceso.
- Gestión de sesiones.
- Exposición de información.
- Manipulación del cliente.
- Inyección.
- XSS.
- CSRF cuando corresponda.
- Limitación de frecuencia.
- Seguridad de eventos Socket.IO.
- Protección de información sensible.

Corrige vulnerabilidades dentro del alcance de la aplicación.

No modifiques credenciales ni secretos.

FASE 7. DOCUMENTACIÓN

Mantén estos documentos actualizados:

- AUDIT.md: auditoría inicial.
- TESTING.md: cómo ejecutar las pruebas.
- ARCHITECTURE.md: arquitectura final.
- SOCKETS.md: eventos y protocolos.
- UI_GUIDELINES.md: sistema de diseño.
- PROGRESS.md: progreso y tareas pendientes.

Actualiza PROGRESS.md al finalizar cada hito importante.

Debe permitir recuperar el contexto si la sesión se interrumpe.

FASE 8. VALIDACIÓN FINAL

Antes de considerar terminado el trabajo:

1. Ejecuta la batería completa de pruebas.
2. Ejecuta las compilaciones.
3. Ejecuta las comprobaciones de sintaxis.
4. Ejecuta las pruebas de integración.
5. Comprueba todos los juegos.
6. Comprueba las partidas simultáneas.
7. Revisa el estado de Git.
8. Comprueba que no hay cambios accidentales.
9. Documenta errores pendientes.

Genera un informe final con:

- Juegos identificados.
- Pruebas implementadas por juego.
- Total de tests.
- Tests superados y fallidos.
- Mejoras de frontend.
- Mejoras de Socket.IO.
- Mejoras de rendimiento.
- Vulnerabilidades detectadas.
- Archivos modificados.
- Problemas pendientes.
- Instrucciones de despliegue.

AUTONOMÍA Y CONTINUIDAD

Trabaja de forma autónoma y por hitos.

No te detengas después de la auditoría: continúa con la implementación.

Si encuentras un error, intenta reproducirlo, aislarlo, corregirlo y añadir una prueba de regresión.

Si una estrategia no funciona, documenta el problema y prueba otra solución razonable.

Si necesitas una decisión arquitectónica importante, explica el problema y propone alternativas.

No te detengas para pedir autorización por operaciones ordinarias dentro del repositorio.

Sí debes detenerte antes de:

- Modificar servicios de producción.
- Reiniciar PM2 o servicios existentes.
- Cambiar Nginx o firewall.
- Eliminar datos persistentes.
- Modificar credenciales.
- Realizar migraciones destructivas.
- Hacer commits o push.

No realices despliegues.

Quiero que aproveches el tiempo disponible para conseguir la mayor calidad posible, no que termines deprisa.

Empieza por la auditoría, crea el plan de trabajo y después ejecuta los hitos de forma ordenada.

No consideres finalizada una fase únicamente porque hayas creado sus archivos: debe estar implementada y validada.
