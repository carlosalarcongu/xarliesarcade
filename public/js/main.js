// public/js/main.js
if (!localStorage.getItem('arcade_uuid')) {
    localStorage.setItem('arcade_uuid', 'id-' + Math.random().toString(36).substr(2, 9) + Date.now().toString(36));
}
window.arcadeUUID = localStorage.getItem('arcade_uuid');

window.socket = io({ auth: { uuid: window.arcadeUUID } });
const socket = window.socket;
if (window.UserAvatar && typeof window.UserAvatar.attachSocket === 'function') window.UserAvatar.attachSocket(socket);

const GAME_RULES = {
    unanimix: `🟢 UNANIMIX\n--------------------------------\n🎯 OBJETIVO\nNo gana quien es más original, sino quien conecta mejor con los demás: intenta escribir lo mismo que el resto.\n\n🕹️ CADA RONDA\n1. Todos recibís el mismo tema (algunas tarjetas traen una ilustración).\n2. Escribe en secreto 8 palabras relacionadas. No se pueden repetir ni dejar vacías.\n3. Cuando todos envían (o se acaba el tiempo) se revelan las respuestas.\n\n🏅 PUNTOS\nCada palabra suma 1 punto por cada OTRO jugador que haya escrito lo mismo.\n- 3 personas escriben «playa»: +2 cada una.\n- 2 escriben «piscina»: +1 cada una.\n- Una palabra que nadie más escribe: 0.\nSi todos coincidís en una palabra: ¡UNANIMIX!\n\n🔤 QUÉ CUENTA COMO IGUAL\nDa igual mayúsculas, tildes, espacios o signos de puntuación (Música = musica). Pero «perro» y «perros» son palabras distintas, y los sinónimos también.\n\n⏱️ SI SE ACABA EL TIEMPO\nCuentan las palabras válidas que tengas escritas aunque no hayas enviado.\n\n🏁 FINAL\nTras las rondas elegidas (5, 8 o 10) gana quien más puntos tenga. Empate: más palabras compartidas.\n\n📱 UNIMÓVIL\nUn solo móvil para todos: el anfitrión añade a los jugadores y el móvil pasa de mano en mano. Cada uno elige su nombre, escribe sus 8 palabras y pasa el móvil; nadie ve lo de los demás hasta la revelación. Sin tiempo límite.`,
    axf: `🎨 A-X-F\n--------------------------------\n🎯 OBJETIVO\nTransmitir una nota secreta del 1 al 10 sin decir el número… y adivinar la de los demás.\n\n🕹️ CADA TURNO\n1. El anfitrión comienza el turno y el servidor da una nota secreta al protagonista.\n2. El protagonista dice en voz alta algo de la categoría que, para él, valga esa nota (por ejemplo, en Comida: «la pizza de anoche» para un 8).\n3. Los demás eligen su predicción en el abanico de colores y la envían. No se puede cambiar.\n4. El anfitrión revela: la nota, cada predicción, la media y los puntos.\n\n🏅 PUNTOS\nAdivinar: 10 − 2 × distancia (mínimo 0). Exacto = 10; a 1 = 8; a 2 = 6…\nProtagonista: 10 − 2 × |media de las predicciones − nota|, redondeado. Puede ser negativo si te entienden muy al revés.\n\n🔁 RONDAS\nCada ronda, todos son protagonista una vez. Sin temporizadores: el anfitrión decide cuándo avanzar.\n\n📱 UNIMÓVIL\nUn solo móvil que pasa de mano en mano: cada uno ve solo lo suyo. No da Xarcoins.\n\n🪙 XARCOINS (solo multijugador, partida completa)\n5 por participar y 5 más al ganador (empates: todos). Jugando solo es práctica, sin Xarcoins.`,
    subastax: `🔨 SUBASTAX\n--------------------------------\n🎯 OBJETIVO\nNo hay ganador: cada uno construye su colección pujando con sus 20 monedas.\n\n🃏 TEMÁTICA ÚNICA\nEl anfitrión elige una sola temática (o LIBRE, escribiendo al menos 20 artículos). Todas las cartas de la partida son de ella.\n\n🕹️ CADA SUBASTA\n1. Sale una carta del mazo.\n2. Cada uno puja en secreto de 0 (paso) a sus monedas. La puja confirmada no se cambia.\n3. El anfitrión revela todas a la vez: gana la más alta y paga exactamente lo que ofreció. Los demás no pagan.\n4. Empate en cabeza: solo los empatados pujan otra vez en secreto, superando su oferta. Si vuelven a empatar o nadie supera, queda sin adjudicar.\n5. Si todos pasan, nadie la compra.\n\n📱 UNICELULAR\nUn solo móvil: cada jugador toca su nombre, puja en una pantalla privada y la oculta antes de pasarlo.\n\n🪙 XARCOINS\n+5 a cada participante al completar la partida (en UNICELULAR, solo la cuenta del dueño del móvil). Las monedas de la subasta no son Xarcoins.`,
    perfilia: `💥 PERFILIA\n--------------------------------\n🎯 OBJETIVO\nLlegar el primero a la META. No gana quien toma las mejores decisiones, sino quien mejor conoce a los demás.\n\n🕹️ CADA RONDA\n1. Un protagonista (por turnos) recibe un dilema con 4 respuestas: A, B, C y D.\n2. Elige en secreto lo que haría DE VERDAD. Los demás intentan adivinarlo.\n3. Nadie ve las respuestas hasta la revelación.\n\n🏁 AVANCES\n- Aciertas la predicción: +2 casillas (+3 en un dilema extremo).\n- Eres el único que acierta: +1 más.\n- Protagonista: +1 por cada jugador que le acierta (máximo 3) y +1 si es un dilema extremo.\n- Cuanto más avanza el protagonista, más extremos se vuelven sus dilemas.\n\n🚧 LA LÍNEA ROJA\nHacia el 60 % del recorrido. Tu ficha se detiene al llegar y solo la cruzas acertando una predicción. Cada fallo te hace retroceder 1 casilla; al segundo fallo pasas igualmente.\n\n🧱 EL LADRILLO\nUno por jugador. Se lanza entre rondas desde la ronda 3. Quien lo recibe entra en MODO EXPLOSIVO: en su próximo turno tendrá un dilema extremo; si le aciertan gana el doble (máx. 6), si nadie acierta retrocede 2. El lanzador apuesta: +2 si le acierta, −2 si falla. Si no tenías ladrillo y te lanzan uno, recuperas el tuyo.\n\n🃏 COMODÍN\nEl protagonista puede cambiar la tarjeta una vez por partida.\n\n⏱️ FINAL\nGana quien cruza la META. Si nadie llega en 30 rondas, gana quien vaya primero.\n\n📱 UNIMÓVIL\nUn solo móvil para todos: el anfitrión añade a los jugadores y el móvil pasa de mano en mano. Cada uno elige su nombre, responde en secreto y pasa el móvil. Sin tiempo límite y sin puntos del Arcade.`,
    impostor: `🕵️ EL IMPOSTOR\n--------------------------------\n🎯 OBJETIVO\n- Civiles: Descubrir quién es el impostor.\n- Impostor: Descubrir la palabra secreta o sobrevivir sin ser detectado.\n\n🕹️ DINÁMICA\n1. Configuración: El admin elige número de impostores, categoría (ej. Comida) y si hay Pistas o no.\n\n2. Roles:\n   - Toca tu tarjeta para ver tu rol.\n   - Civiles ven la "Palabra Secreta" (ej. "Pizza").\n   - El Impostor ve "IMPOSTOR" (y una pista vaga si están activas).\n\n3. Descripción:\n   - Por turnos, cada jugador dice UNA sola palabra relacionada con la secreta.\n   - Civiles: Sed vagos para que el impostor no sepa la palabra, pero claros para que sepan que sois ciudadanos.\n   - Impostor: Escucha, deduce y miente para encajar.\n   \n4. Votación:\n   - Pulsad los nombres en la pantalla para votar al sospechoso.\n\n5. Resolución:\n   - Si se expulsa a todos los impostores: Ganan Civiles.\n   - Si el número de impostores es el mismo al de ciudadanos: Gana los Impostores.\n   - Si el Impostor es pillado, tiene una última oportunidad: ¡Adivinar la palabra! Si acierta, gana él.`,
    lobo: `🐺 EL LOBO (Werewolf)\n--------------------------------\n🎯 OBJETIVO\n- Pueblo: Eliminar a todos los Lobos.\n- Lobos: Eliminar al Pueblo hasta igualarlos en número.\n\n🕹️ DINÁMICA\n(Una persona que no esté en la sala actúa como Narrador y guía las fases de viva voz)\n(En el futuro se desarrollará un modo en el que cada jugador interactúe con la pantalla)\n\n1. Roles Especiales:\n   - 🔮 Vidente: Ve el rol de un jugador cada noche.\n   - 👧 Niña: Puede abrir los ojos con cuidado (si la pillan, muere).\n   - 💘 Cupido: Enamora a dos (si uno muere, el otro también).\n   - 🔫 Cazador: Si muere, mata a otro inmediatamente.\n\n2. La Noche (Ojos cerrados):\n   - El Admin despierta a los Lobos. Ellos miran su móvil (ven a sus compañeros) y eligen víctima en silencio.\n   - El Admin despierta a los roles especiales para sus acciones secuencialmente.\n\n3. El Día (Ojos abiertos):\n   - Se anuncia quién murió. Debate y acusaciones.\n   - Votación: Usad la interfaz para linchar a un sospechoso.\n   - El más votado muere y revela rol.`,
    anecdotas: `📜 ANÉCDOTAS\n--------------------------------\n🎯 OBJETIVO\nAdivinar de quién es la anécdota leída y ganar puntos.\n\n🕹️ DINÁMICA\n1. Escritura:\n   - Escribe una anécdota breve, secreto o historia (real o inventada).\n   - Pulsa "Listo".\n\n2. Lectura:\n   - El juego muestra una anécdota anónima en pantalla grande.\n   - Alguien la lee en voz alta.\n\n3. Votación:\n   - Vota en tu móvil quién crees que es el autor.\n   - No puedes votarte a ti mismo.\n\n4. Puntos:\n   - Ganas puntos si adivinas el autor.\n   - El autor gana puntos sial menos una persona acierta y al menos otra persona falla .`,
    elmas: `🏆 EL MÁS...\n--------------------------------\n🎯 OBJETIVO\nJuego social de votación. Sin ganadores, solo opiniones.\n\n🕹️ DINÁMICA\n1. La Pregunta:\n   - Aparece una pregunta tipo: "¿Quién es más probable que acabe en la cárcel?" o "¿Quién liga más?".\n\n2. Votación:\n   - Vota al jugador que mejor encaje con la descripción.\n\n3. Resultados:\n   - Se muestran gráficas con los votos.\n   - Los puntos son proporcionales a la opinión popular`,
    tabu: `🚫 TABÚ\n--------------------------------\n🎯 OBJETIVO\nQue tu equipo adivine la palabra clave sin decir las prohibidas.\n\n🕹️ DINÁMICA\n1. Equipos:\n   - Uníos al Equipo Azul o Rojo en el lobby.\n\n2. El Turno:\n   - Un jugador sale al frente con su móvil.\n   - Tarjeta: Muestra la PALABRA CLAVE (Grande) y las PROHIBIDAS (Pequeñas).\n\n3. Controles (Quien describe):\n   - ✅ BIEN: Tu equipo acierta (+1 punto).\n   - ⏭️ SALTAR: Pasas palabra (Saltos limitados).\n   - 🚫 MAL: Has dicho una prohibida (Rival vigila y pulsa). Anula tarjeta.\n\n4. Tiempo:\n   - Al llegar a 0, cambio de turno.`,
    torres: `🗼 TORRES\n--------------------------------\n🎯 OBJETIVO\nAdivinar qué palabra tienes asignada viendo las palabras de los demás.\n\n🕹️ DINÁMICA\n1. Tú no puedes ver tu palabra ("???"), pero ves las de los demás.\n2. Hablad (o escribid en Modo Silencioso) haciendo preguntas de sí o no, o dando pistas sutiles.\n3. El Administrador marcará como "Ganador" a quien la adivine, y "Eliminado" a quien se rinda o falle catastróficamente.`,
    pinturilloImp: `🎨 EL FALSO ARTISTA\n--------------------------------\n🎯 OBJETIVO\nTodos dibujan algo sobre la misma palabra secreta. El impostor debe hacerse pasar por artista sin saber qué es.\n\n🕹️ DINÁMICA\n1. Roles:\n   - Artistas: Ven la palabra (ej. "Gato").\n   - Impostor: Ve "X" (no sabe qué dibujar) + la pista.\n\n2. Dibujo:\n   - Por turnos, cada uno dibuja UN solo trazo (una línea) en el lienzo común.\n   - El trazo debe ser suficiente para demostrar que sabes la palabra, pero no tan claro para regalársela al impostor.\n\n3. Votación:\n   - Tras X vueltas, se vota quién es el Falso Artista.\n   \n4. Desenlace:\n   - Si el Impostor es pillado, tiene una última oportunidad: ¡Adivinar la palabra! Si acierta, gana él.`,
    mus: `🐄 REGISTRO DE MUS\n--------------------------------\nHerramienta de seguimiento estadístico.\n\n🕹️ USO\n- + Jugador: Registra un nuevo nombre en la base de datos.\n- + Partida: Registra un resultado (Pareja 1 vs Pareja 2).\n- Estadísticas: Consulta Rankings, porcentajes de victoria y evolución histórica.`,
    cifrasyletras: `🔢 CIFRAS Y LETRAS\n--------------------------------\n🎯 OBJETIVO\nConseguir el número exacto o la palabra más larga.\n\n🕹️ DINÁMICA\n1. Ronda Cifras:\n   - Se muestra un OBJETIVO (ej: 450) y 6 números.\n   - Tienes 60s para calcular.\n   - Puntuación: \n     ❌ (0 pts): Fallo.\n     <10 (2 pts): Te has quedado a menos de 10 de distancia.\n     ✅ (5 pts): Exacto.\n\n2. Ronda Letras:\n   - Salen 12 letras. Tienes 60s para buscar la palabra más larga.\n   - Puntuación: 1 punto por cada letra de tu palabra válida.`,
    orden: `🔢 ORDEN\n--------------------------------\n🎯 OBJETIVO\nOrdenad a los jugadores en la lista según el valor de su carta oculta.\n\n🕹️ DINÁMICA\n1. Tu Carta: Toca la tarjeta superior para ver tu número o acción.\n2. Cooperación: \n   - Usa las flechas ▲ ▼ para SUGERIR dónde debe ir cada jugador.\n   - El número bajo la flecha indica cuántos jugadores opinan lo mismo.\n3. El Admin: Es el único que puede MOVER realmente a los jugadores basándose en las sugerencias.\n4. Listo: Cuando creas que tu posición es correcta, pulsa LISTO.\n5. Resolución: El Admin finalizará la ronda. ¡Necesitáis un 80% de aciertos para ganar!`,
    guerra7: `⚔️ GUERRA 7\n--------------------------------\n🎯 OBJETIVO\nConquistar el mapa de Eldoria con tu nación. Gana quien controle más al acabar la campaña (o el último que quede en pie).\n\n🏰 PREPARACIÓN\n- Elige un clan (no se repiten en la sala): cada uno tiene dos tropas propias y una doctrina.\n- Si la sala es manual, elige también una nación.\n- El anfitrión elige el mapa y la duración (de 7 a 40 minutos) e inicia la guerra.\n\n🗺️ CAMPAÑA\n- Tus provincias brillan en el mapa y el nombre de cada jugador ondea en su capital.\n- Toca una provincia fronteriza y pulsa ⚔ para atacarla.\n- Cada país solo puede tener un ataque a la vez. Si vuelves al mapa, tu ataque sigue en automático.\n- Las flechas y barras del mapa muestran las guerras en curso.\n- Las capitales están protegidas los tres primeros minutos.\n- Si te atacan, la defensa es automática; pulsa 🛡 para dirigirla tú.\n\n⚔️ BATALLAS\n- Se luchan en 4 carriles: eliges carril y tropa.\n- Cada tropa que llega al final empuja el frente un 2 %.\n- Gana quien llegue al 100 % o vaya por delante al acabar el tiempo.\n\n🏆 FINAL\nSe publica la clasificación y se reparten los puntos del arcade. El anfitrión puede pedir la revancha.`,
    consejo: `🦉 CONSEJO DE SABIOS\n--------------------------------\nHerramienta para gestionar debates o decisiones.\n\n1. Añade a los "Sabios" (jugadores) en la lista superior.\n2. Elige un tema (Filosofía, Salseo, Dilemas...).\n3. Pulsa "Pregunta" para sacar un tema de conversación al azar.\n4. Pulsa "Elegido" para seleccionar aleatoriamente a uno de los sabios para que empiece a hablar.`,
    tecnico: `🛠️ AYUDA TÉCNICA\n================================\n\n🔑 ADMINISTRADOR (Admin)\nNo hay contraseñas.\n1. Primer Llegado: Si entras a una sala vacía, eres Admin (👑).\n2. Nombres Clave: Entra como "Admin" para ser Administrador de una sala.\n3. Poderes: Configurar partida, Kick (Echar), Kill (Matar en juego) y Reset.\n\n♻️ SISTEMA\n- Sala Vacía: Si todos salen, la sala se reinicia (Soft Reset).\n- Reconexión: Si cierras y vuelves, el sistema te recuerda. Para cambiar de nombre o sala, pulsa "❌ Salir"(botón ROJO) arriba.\n- Observador: Si entras a una partida empezada, podrás mirar pero no votar.\n\n⚠️ SOLUCIÓN DE PROBLEMAS\n1. ¿No hay botón empezar?: No eres admin. Que el admin salga y entre, o entra tú con nombre "Admin".\n2. Pantalla pillada: Refresca el navegador. Si no funciona: Pide al Administrador que pulse "Reset" o "Finalizar".\n3. Tarjeta cortada: Gira el móvil o sal del modo escritorio (tres puntitos: "Vista" (o "Versión") para ordenador).\n4. Lag: Recarga la página (F5). No perderás tu puesto.`
};

const ROOM_EMOJIS = {
    impostor: "🕵️", lobo: "🐺", anecdotas: "📜", elmas: "🏆", tabu: "🚫",
    pinturilloImp: "🎨", cifrasyletras: "🔣", feedback: "💌", orden: "🎌", 
    guerra7: "⚔️", wordle: "🟩", consejo: "🦉", fiesta: "🎉", torres: "🗼", darkstories: "📖", beber: "🍻", analytics: "📈", perfilia: "💥", unanimix: "🟢", axf: "🎨", subastax: "🔨"
};

window.app = {
    sessionToken: null,
    currentRoom: null,
    currentRoomId: null, 
    pendingRoomId: null,
    myPlayerId: null,
    myPlayerName: null,
    isAuthenticatedUser: false, 
    categoriesCache: {},
    currentScreenId: 'hubScreen', 

    getSessionToken: () => {
        if (!app.sessionToken) {
            let tok = localStorage.getItem('arcade_session_token');
            if (!tok) {
                tok = (typeof crypto !== 'undefined' && crypto.randomUUID)
                    ? crypto.randomUUID()
                    : ('tok_' + Date.now() + '_' + Math.random().toString(36).slice(2, 12));
                localStorage.setItem('arcade_session_token', tok);
            }
            app.sessionToken = tok;
        }
        return app.sessionToken;
    },

    emitPresence: () => {
        if (typeof socket === 'undefined' || !socket || !socket.connected) return;
        socket.emit('client:presence', {
            username: app.myPlayerName || 'Anónimo',
            screen: app.currentScreenId || 'hubScreen',
            room: app.currentRoom || null,
            roomId: app.currentRoomId || null
        });
    },

    syncSession: () => {
        const token = app.getSessionToken();
        if (token && app.myPlayerName) {
            socket.emit('updateSession', {
                token,
                username: app.myPlayerName,
                isAuthenticated: app.isAuthenticatedUser
            });
        }
        app.emitPresence();
    },

    closePlayerProfile: () => {
        const modal = document.getElementById('playerProfileModal');
        if (modal) modal.classList.add('hidden');
        if (app.friends) app.friends.profileTarget = null;
    },

    openPlayerProfile: (playerName, opts = {}) => {
        const rawName = String(playerName || '').trim();
        if (!rawName) return;
        const key = rawName.toLowerCase();

        let modal = document.getElementById('playerProfileModal');
        let body = document.getElementById('playerProfileBody');
        if (!modal || !body) {
            if (!modal) {
                modal = document.createElement('div');
                modal.id = 'playerProfileModal';
                modal.className = 'modal-overlay hidden';
                modal.style.zIndex = '10050';
                modal.addEventListener('click', (ev) => {
                    if (ev.target === modal) app.closePlayerProfile();
                });
                modal.innerHTML =
                    '<div class="modal-box" style="position:relative; max-width:440px; width:94%; text-align:left; background:#0f172a; border:1.5px solid rgba(56,189,248,0.45); border-radius:18px; padding:16px; color:#f8fafc;">' +
                        '<button type="button" onclick="app.closePlayerProfile()" aria-label="Cerrar" style="position:absolute; top:10px; right:10px; width:30px; height:30px; margin:0; padding:0; border-radius:999px; border:1px solid rgba(148,163,184,0.35); background:rgba(30,41,59,0.9); color:#e2e8f0; font-weight:900; cursor:pointer;">✕</button>' +
                        '<div id="playerProfileBody"></div>' +
                    '</div>';
                document.body.appendChild(modal);
            }
            body = document.getElementById('playerProfileBody');
            if (!body) return;
        }
        modal.style.zIndex = '10050';

        const esc = (v) => typeof window.escapeHtml === 'function'
            ? window.escapeHtml(String(v ?? ''))
            : String(v ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

        const currentScreen = String(app.currentScreenId || 'hubScreen');
        const currentRoomKey = currentScreen.replace(/Screen$/i, '') || 'hub';
        const isMusContext = currentRoomKey.toLowerCase() === 'mus' || Boolean(opts.forceMus);
        const musRoom = (app.mus && app.mus.currentRoom) ? String(app.mus.currentRoom) : 'ABSOLUTA';

        const localEntry = (app.mus && app.mus.lastClassificationMap && app.mus.lastClassificationMap[key])
            ? app.mus.lastClassificationMap[key]
            : null;

        const displayName = (localEntry && localEntry.displayName) ? localEntry.displayName : rawName;
        const canEdit = Boolean(window.UserAvatar && typeof window.UserAvatar.canEditAvatar === 'function' && window.UserAvatar.canEditAvatar(displayName));

        const computeLocalMusSummary = () => {
            if (!app.mus || typeof app.mus.getFilteredMatches !== 'function') return null;
            const filtered = app.mus.getFilteredMatches() || [];
            let matchesPlayed = 0, matchesWon = 0, matchesLost = 0, roundsWon = 0, roundsLost = 0;
            const partners = {};
            filtered.forEach(m => {
                const t1 = [m.p1, m.p2].filter(Boolean);
                const t2 = [m.p3, m.p4].filter(Boolean);
                const in1 = t1.some(p => String(p).trim().toLowerCase() === key);
                const in2 = !in1 && t2.some(p => String(p).trim().toLowerCase() === key);
                if (!in1 && !in2) return;
                const s1 = Number(m.s1) || 0;
                const s2 = Number(m.s2) || 0;
                const myS = in1 ? s1 : s2;
                const oppS = in1 ? s2 : s1;
                matchesPlayed++;
                roundsWon += myS;
                roundsLost += oppS;
                if (myS > oppS) matchesWon++;
                else if (myS < oppS) matchesLost++;

                const mate = (in1 ? t1 : t2).find(p => String(p).trim().toLowerCase() !== key);
                if (mate) {
                    if (!partners[mate]) partners[mate] = { name: mate, w: 0, l: 0, matches: 0 };
                    partners[mate].w += myS;
                    partners[mate].l += oppS;
                    partners[mate].matches += 1;
                }
            });

            let bestPartner = null;
            Object.values(partners).forEach(pt => {
                const tot = pt.w + pt.l;
                pt.wr = tot > 0 ? (pt.w / tot) * 100 : 0;
                if (!bestPartner || pt.matches > bestPartner.matches || (pt.matches === bestPartner.matches && pt.wr > bestPartner.wr)) {
                    bestPartner = pt;
                }
            });

            const totalR = roundsWon + roundsLost;
            const base = localEntry || {};
            return {
                matchesPlayed: base.matchesPlayed ?? matchesPlayed,
                matchesWon,
                matchesLost,
                roundsWon: base.roundsWon ?? roundsWon,
                roundsLost: base.roundsLost ?? roundsLost,
                winRate: base.winRate ?? (totalR > 0 ? Number(((roundsWon / totalR) * 100).toFixed(1)) : 0),
                elo: base.elo ?? 1000,
                eloDelta: base.eloDelta ?? 0,
                currentWinStreak: base.currentWinStreak ?? 0,
                currentLossStreak: base.currentLossStreak ?? 0,
                bestWinStreak: base.bestWinStreak ?? 0,
                bestLossStreak: base.bestLossStreak ?? 0,
                bestPartner
            };
        };

        const rankBadgeHtml = (rankCode) => {
            const map = {
                ADMIN: { label: '👑 Admin', bg: 'rgba(250, 204, 21, 0.16)', border: '#facc15', color: '#fde047' },
                WHITELIST: { label: '⭐ Whitelist', bg: 'rgba(56, 189, 248, 0.16)', border: '#38bdf8', color: '#7dd3fc' },
                HABITUAL: { label: '🎖️ Habitual', bg: 'rgba(167, 139, 250, 0.16)', border: '#a78bfa', color: '#c4b5fd' },
                REGISTERED: { label: '🛡️ Registrado', bg: 'rgba(74, 222, 128, 0.16)', border: '#4ade80', color: '#86efac' },
                GUEST: { label: '👤 Invitado', bg: 'rgba(148, 163, 184, 0.15)', border: '#64748b', color: '#cbd5e1' }
            };
            const item = map[rankCode] || map.GUEST;
            return '<span style="display:inline-flex; align-items:center; gap:4px; font-size:0.75em; font-weight:800; padding:3px 9px; border-radius:999px; background:' + item.bg + '; border:1px solid ' + item.border + '; color:' + item.color + ';">' + item.label + '</span>';
        };

        const formatLastAccess = (iso) => {
            if (!iso) return 'Sin registro reciente';
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return 'Reciente';
            const pad = n => String(n).padStart(2, '0');
            return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
        };

        const renderProfileContent = (serverProfile, loading) => {
            const avatarSvg = (window.UserAvatar && typeof window.UserAvatar.render === 'function')
                ? window.UserAvatar.render(displayName, 76, null, 'profile')
                : '';

            const localMus = isMusContext ? computeLocalMusSummary() : null;
            const srvMus = serverProfile && serverProfile.musStats ? serverProfile.musStats : null;
            const mus = localMus || srvMus;

            const rankCode = (serverProfile && serverProfile.rank) ? serverProfile.rank : 'GUEST';
            const pointsVal = serverProfile && serverProfile.points ? Number(serverProfile.points.totalPoints || 0) : null;
            const roomVisits = serverProfile ? Number(serverProfile.roomVisits || 0) : null;
            const totalVisits = serverProfile ? Number(serverProfile.totalRoomVisits || 0) : null;
            const favoriteRoom = serverProfile && serverProfile.favoriteRoom ? serverProfile.favoriteRoom : null;
            const registeredAtRaw = serverProfile && serverProfile.registeredAt ? serverProfile.registeredAt : null;
            const playerBio = serverProfile && typeof serverProfile.bio === 'string' ? serverProfile.bio.trim() : '';
            const registeredDate = registeredAtRaw && !Number.isNaN(new Date(registeredAtRaw).getTime())
                ? new Date(registeredAtRaw).toLocaleDateString('es-ES')
                : null;
            const styledDisplayName = (window.UserAvatar && typeof window.UserAvatar.renderName === 'function')
                ? window.UserAvatar.renderName(displayName)
                : esc(displayName);
            const profileCardClass = (window.UserAvatar && typeof window.UserAvatar.getProfileCardClass === 'function')
                ? window.UserAvatar.getProfileCardClass(displayName)
                : '';

            const bioBannerHtml = loading
                ? '<div style="margin-top:8px; padding:7px 10px; border-radius:10px; background:rgba(6,15,29,0.68); border:1px solid rgba(56,189,248,0.28); font-size:0.76em; color:#94a3b8;">Cargando Arcade ID...</div>'
                : (playerBio
                    ? '<div style="margin-top:8px; padding:7px 10px; border-radius:10px; background:rgba(6,15,29,0.78); border:1px solid rgba(56,189,248,0.38); font-size:0.8em; color:#e2e8f0; line-height:1.35; overflow-wrap:anywhere;">💬 <span style="font-style:italic;">“' + esc(playerBio) + '”</span></div>'
                    : (rankCode !== 'GUEST'
                        ? '<div style="margin-top:8px; padding:6px 10px; border-radius:10px; background:rgba(6,15,29,0.55); border:1px dashed rgba(148,163,184,0.28); font-size:0.75em; color:#94a3b8; font-style:italic;">💬 Sin estado en su Arcade ID</div>'
                        : ''));

            let html = '' +
                '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding-right:26px; margin-bottom:8px;">' +
                    '<span style="font-size:0.68em; font-weight:900; letter-spacing:0.9px; padding:3px 10px; border-radius:999px; background:rgba(15,23,42,0.92); border:1px solid rgba(251,191,36,0.65); color:#fbbf24;">🪪 ARCADE ID · PERFIL</span>' +
                '</div>' +
                '<div class="ua-profile-card ' + esc(profileCardClass) + '" style="padding:12px; border-radius:16px; border:1.5px solid #38bdf8; background:linear-gradient(135deg, #081426 0%, #0e2944 55%, #071222 100%); box-shadow:0 0 18px rgba(56,189,248,0.24); margin-bottom:12px;">' +
                    '<div style="display:flex; align-items:center; gap:14px;">' +
                        '<div style="flex-shrink:0; background:rgba(6,15,28,0.85); border-radius:16px; padding:3px; filter:drop-shadow(0 6px 14px rgba(0,0,0,0.45));">' + avatarSvg + '</div>' +
                        '<div style="min-width:0; flex:1;">' +
                            '<div style="font-size:1.22em; font-weight:900; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + styledDisplayName + '</div>' +
                            '<div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-top:5px;">' +
                                rankBadgeHtml(rankCode) +
                                (pointsVal !== null ? '<span style="font-size:0.75em; font-weight:800; padding:3px 9px; border-radius:999px; background:rgba(245,158,11,0.16); border:1px solid rgba(245,158,11,0.5); color:#fbbf24;">🪙 ' + pointsVal + ' xarcoins</span>' : '') +
                            '</div>' +
                        '</div>' +
                    '</div>' +
                    bioBannerHtml +
                '</div>';

            if (mus && (mus.matchesPlayed > 0 || (mus.roundsWon + mus.roundsLost) > 0)) {
                const wr = Number(mus.winRate || 0);
                const wrColor = wr >= 55 ? '#4ade80' : (wr >= 48 ? '#38bdf8' : '#fca5a5');
                const delta = Math.round(Number(mus.eloDelta || 0));
                const deltaTxt = delta > 0 ? ('+' + delta) : String(delta);
                const deltaCol = delta > 0 ? '#4ade80' : (delta < 0 ? '#f87171' : '#94a3b8');

                let streakBadge = '<span style="color:#94a3b8;">Sin racha activa</span>';
                if ((mus.currentWinStreak || 0) > 0) {
                    streakBadge = '<span style="color:#4ade80; font-weight:800;">🔥 +' + mus.currentWinStreak + ' rondas</span>';
                } else if ((mus.currentLossStreak || 0) > 0) {
                    streakBadge = '<span style="color:#f87171; font-weight:800;">❄️ -' + mus.currentLossStreak + ' rondas</span>';
                }

                html += '' +
                    '<div style="background:rgba(15, 23, 42, 0.72); border:1px solid rgba(56, 189, 248, 0.25); border-radius:12px; padding:12px; margin-bottom:12px;">' +
                        '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">' +
                            '<span style="font-size:0.78em; font-weight:800; text-transform:uppercase; letter-spacing:0.04em; color:#7dd3fc;">🐄 Estadísticas de Mus</span>' +
                            '<span style="font-size:0.72em; color:#94a3b8;">Sala: ' + esc(musRoom) + '</span>' +
                        '</div>' +
                        '<div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:8px; text-align:center; margin-bottom:10px;">' +
                            '<div style="background:rgba(30,41,59,0.85); padding:8px 6px; border-radius:9px;">' +
                                '<div style="font-size:0.7em; color:#94a3b8;">% WR Rondas</div>' +
                                '<div style="font-size:1.12em; font-weight:900; color:' + wrColor + ';">' + wr.toFixed(1) + '%</div>' +
                            '</div>' +
                            '<div style="background:rgba(30,41,59,0.85); padding:8px 6px; border-radius:9px;">' +
                                '<div style="font-size:0.7em; color:#94a3b8;">ELO</div>' +
                                '<div style="font-size:1.12em; font-weight:900; color:#fbbf24;">' + Math.round(Number(mus.elo || 1000)) + ' <span style="font-size:0.72em; color:' + deltaCol + ';">(' + deltaTxt + ')</span></div>' +
                            '</div>' +
                            '<div style="background:rgba(30,41,59,0.85); padding:8px 6px; border-radius:9px;">' +
                                '<div style="font-size:0.7em; color:#94a3b8;">Rondas G-P</div>' +
                                '<div style="font-size:1.05em; font-weight:900; color:#e2e8f0;"><span style="color:#4ade80;">' + mus.roundsWon + '</span>-<span style="color:#fca5a5;">' + mus.roundsLost + '</span></div>' +
                            '</div>' +
                        '</div>' +
                        '<div style="display:flex; flex-direction:column; gap:5px; font-size:0.82em; color:#cbd5e1; border-top:1px solid rgba(255,255,255,0.08); padding-top:8px;">' +
                            '<div style="display:flex; justify-content:space-between;"><span>Partidas jugadas:</span><strong style="color:#fff;">' + mus.matchesPlayed + (mus.matchesWon || mus.matchesLost ? ' (' + mus.matchesWon + 'V - ' + mus.matchesLost + 'D)' : '') + '</strong></div>' +
                            '<div style="display:flex; justify-content:space-between;"><span>Racha actual:</span>' + streakBadge + '</div>' +
                            '<div style="display:flex; justify-content:space-between;"><span>Mejor racha:</span><strong style="color:#fde047;">🏆 +' + (mus.bestWinStreak || 0) + ' r.</strong></div>' +
                            (localMus && localMus.bestPartner ? '<div style="display:flex; justify-content:space-between;"><span>Compañero habitual:</span><strong style="color:#7dd3fc;">🤝 ' + esc(localMus.bestPartner.name) + ' (' + localMus.bestPartner.wr.toFixed(0) + '%)</strong></div>' : '') +
                        '</div>' +
                    '</div>';
            } else if (isMusContext) {
                html += '<div style="background:rgba(15,23,42,0.6); border:1px dashed rgba(148,163,184,0.3); border-radius:10px; padding:10px; margin-bottom:12px; font-size:0.82em; color:#94a3b8; text-align:center;">Sin partidas registradas en esta sala/periodo de Mus.</div>';
            }

            html += '' +
                '<div style="background:rgba(15, 23, 42, 0.55); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:10px 12px; margin-bottom:12px; font-size:0.8em; color:#cbd5e1;">' +
                    (loading
                        ? '<div style="color:#94a3b8; text-align:center;">Cargando actividad en el Arcade...</div>'
                        : '<div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span>Sala más jugada:</span><strong style="color:#fff;">' + (favoriteRoom ? esc(favoriteRoom.label + ' (' + favoriteRoom.visits + ')') : 'Sin partidas aún') + '</strong></div>' +
                          '<div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span>Visitas en esta sala:</span><strong style="color:#fff;">' + (roomVisits ?? 0) + '</strong></div>' +
                          '<div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span>Visitas totales Arcade:</span><strong style="color:#fff;">' + (totalVisits ?? 0) + '</strong></div>' +
                          (registeredDate ? '<div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span>Miembro desde:</span><strong style="color:#e2e8f0;">' + esc(registeredDate) + '</strong></div>' : '') +
                          '<div style="display:flex; justify-content:space-between;"><span>Última actividad:</span><span style="color:#94a3b8;">' + esc(formatLastAccess(serverProfile && serverProfile.lastRoomAccess)) + '</span></div>'
                    ) +
                '</div>';

            html += '<div style="display:flex; flex-direction:column; gap:8px;">';
            if (isMusContext && app.mus && typeof app.mus.inspectPlayerFromProfile === 'function') {
                html += '<button type="button" data-profile-action="inspect-mus" data-player="' + esc(displayName) + '" style="width:100%; padding:10px 12px; border:none; border-radius:9px; background:linear-gradient(135deg, #0284c7, #0369a1); color:#fff; font-weight:800; font-size:0.9em; cursor:pointer;">🔬 Examinar historial completo en Mus</button>';
            }
            if (canEdit && window.UserAvatar && typeof window.UserAvatar.openEditor === 'function') {
                html += '<button type="button" data-profile-action="edit-avatar" data-player="' + esc(displayName) + '" style="width:100%; padding:9px 12px; border:1px solid rgba(250,204,21,0.45); border-radius:9px; background:rgba(250,204,21,0.14); color:#fde047; font-weight:800; font-size:0.86em; cursor:pointer;">🎨 Personalizar monigote</button>';
            }
            html += '</div>';

            body.innerHTML = html;

            const inspectButton = body.querySelector('[data-profile-action="inspect-mus"]');
            if (inspectButton) {
                inspectButton.addEventListener('click', () => {
                    const target = inspectButton.dataset.player || displayName;
                    if (app.mus && typeof app.mus.inspectPlayerFromProfile === 'function') {
                        app.mus.inspectPlayerFromProfile(target);
                    } else {
                        alert('No está disponible la función de historial de Mus.');
                        console.error('app.mus.inspectPlayerFromProfile no está disponible.');
                    }
                });
            }

            const editButton = body.querySelector('[data-profile-action="edit-avatar"]');
            if (editButton) {
                editButton.addEventListener('click', () => {
                    const target = editButton.dataset.player || displayName;
                    if (!window.UserAvatar || typeof window.UserAvatar.openEditor !== 'function') {
                        alert('El editor de monigotes no está disponible. Recarga la página.');
                        return;
                    }
                    app.closePlayerProfile();
                    window.UserAvatar.openEditor(target);
                });
            }
        };

        renderProfileContent(null, true);
        modal.classList.remove('hidden');
        // Botón de amistad bajo la ficha (public/js/friends.js).
        if (app.friends && typeof app.friends.decorateProfile === 'function') app.friends.decorateProfile(key);

        if (window.socket && window.socket.connected) {
            window.socket.emit('getPlayerAvatarProfile', {
                username: key,
                room: currentRoomKey,
                musRoom: isMusContext ? musRoom : ''
            }, (res) => {
                if (modal.classList.contains('hidden')) return;
                if (res && res.success && res.profile) {
                    renderProfileContent(res.profile, false);
                } else {
                    renderProfileContent({}, false);
                }
            });
        } else {
            renderProfileContent({}, false);
        }
    },

    restoreAuthSession: (onDone) => {
        const token = localStorage.getItem('arcade_session_token');
        if (!token) {
            if (typeof onDone === 'function') onDone(false);
            return;
        }
        app.sessionToken = token;
        socket.emit('initSession', token, (res) => {
            if (res && res.success && res.session && res.session.is_authenticated && res.session.username) {
                app.myPlayerName = res.session.username;
                localStorage.setItem('global_username', res.session.username);
                app.isAuthenticatedUser = true;
                if (typeof app.updateRestrictedButtons === 'function') app.updateRestrictedButtons();
                if (app.liveAdmin && typeof app.liveAdmin.refreshAuthorization === 'function') {
                    app.liveAdmin.refreshAuthorization(() => {
                        if (typeof renderHubActiveRooms === 'function' && Array.isArray(app.lastHubRooms)) {
                            renderHubActiveRooms(app.lastHubRooms);
                        }
                    });
                }
                if (app.currentScreenId === 'authAdminScreen' && app.auth) {
                    socket.emit('getAuthRequests', app.myPlayerName);
                    app.dbAdmin.init();
                    if (app.liveAdmin) app.liveAdmin.load();
                    if (app.regAdmin) app.regAdmin.load();
                    app.auth.loadAnnouncements();
                } else if (app.currentScreenId === 'analyticsScreen' && app.analytics) {
                    app.analytics.init();
                }
                if (typeof onDone === 'function') onDone(true);
            } else {
                // El token ya no existe o ha sido revocado.
                localStorage.removeItem('arcade_session_token');
                app.sessionToken = null;
                app.isAuthenticatedUser = false;
                if (typeof onDone === 'function') onDone(false);
            }
        });
    },

    getUserRank: () => {
        const lowerName = (app.myPlayerName || '').trim().toLowerCase();
        const isSuperAdmin = app.isAuthenticatedUser === true && ['xarlie'].includes(lowerName);
        if (isSuperAdmin) {
            return { code: 'ADMIN', label: 'Super Admin', badge: '👑 Super Admin', color: '#f1c40f' };
        }
        const inWhitelist = app.isAuthenticatedUser === true && Array.isArray(app.musWhitelist) && app.musWhitelist.includes(lowerName);
        if (inWhitelist) {
            return { code: 'WHITELIST', label: 'Whitelist', badge: '⭐ Whitelist', color: '#00cec9' };
        }
        if (app.isAuthenticatedUser === true && lowerName && app.isHabitual === true) {
            return { code: 'HABITUAL', label: 'Habitual', badge: '🎖️ Habitual', color: '#a78bfa' };
        }
        if (app.isAuthenticatedUser === true && lowerName) {
            return { code: 'REGISTERED', label: 'Registrado', badge: '✅ Registrado', color: '#2ed573' };
        }
        return { code: 'ANONYMOUS', label: 'Invitado', badge: '👤 Invitado', color: '#a4b0be' };
    },

    canCreateRoomsClient: () => true,

    // --- Barras de navegación compactas -------------------------------------
    // Los botones de volver/salir/reglas de cada sala se convierten en iconos
    // pequeños fijos en la esquina superior izquierda, a la altura del widget
    // (como la flecha de Mus o la ✕ de Dark Stories). El nombre completo queda en
    // aria-label y title. Las barras que además llevan título o indicadores
    // (Tier List, Trivial) se quedan en su sitio con el botón ya encogido.
    navIconOf: (label) => {
        let first = label;
        try {
            const segmenter = new Intl.Segmenter('es', { granularity: 'grapheme' });
            first = segmenter.segment(label)[Symbol.iterator]().next().value?.segment || label;
        } catch (_) {
            first = Array.from(label)[0] || label;
        }
        return /\p{Extended_Pictographic}|[⬅←◀]/u.test(first) ? first : '';
    },

    // Pantallas de sala multijugador sin sufijo Lobby/Game.
    MULTI_ROOM_SCREENS: ['loginScreen', 'consejoScreen', 'fiestaScreen'],

    // Ajusta la letra del nombre de la sala para que quepa en una línea.
    fitTitleCard: (card) => {
        if (!card || !card.getClientRects().length) return;
        const max = window.innerWidth >= 820 ? 52 : 38;
        let size = max;
        const style = getComputedStyle(card);
        const room = card.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 4;
        const range = document.createRange();
        range.selectNodeContents(card);
        const textWidth = () => range.getBoundingClientRect().width;
        card.style.setProperty('font-size', `${size}px`, 'important');
        while (size > 13 && textWidth() > room) {
            size -= 1;
            card.style.setProperty('font-size', `${size}px`, 'important');
        }
        // La tarjeta mide lo que la letra; lo de debajo no debe quedar bajo
        // la columna de iconos (fija arriba a la izquierda).
        const stack = parseFloat(style.getPropertyValue('--nav-stack')) || 48;
        const gap = window.innerWidth >= 820 ? 16 : Math.max(16, Math.round(stack - card.offsetHeight + 8));
        card.style.setProperty('margin-bottom', `${gap}px`, 'important');
    },

    watchTitleCard: (card) => {
        if (card.dataset.fitWatch) return;
        card.dataset.fitWatch = '1';
        const fit = () => app.fitTitleCard(card);
        // Se reajusta al mostrarse, al cambiar de tamaño y al cambiar el texto.
        if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(card);
        if (typeof MutationObserver === 'function') {
            new MutationObserver(fit).observe(card, { childList: true, characterData: true, subtree: true });
        }
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fit);
        // La fuente web cambia el ancho del texto al terminar de cargar.
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit).catch(() => {});
        if (document.fonts && typeof document.fonts.addEventListener === 'function') {
            document.fonts.addEventListener('loadingdone', fit);
        }
    },

    compactBackNavs: (root = document) => {
        root.querySelectorAll('.back-nav').forEach(nav => {
            if (nav.dataset.compact) return;
            const children = Array.from(nav.children);
            const buttons = children.filter(child => child.tagName === 'BUTTON');

            buttons.forEach(button => {
                const label = button.textContent.replace(/\s+/g, ' ').trim();
                const icon = label ? app.navIconOf(label) : '';
                if (!icon) {
                    button.classList.add('nav-btn-text');
                    return;
                }
                const name = label.slice(icon.length).trim() || label;
                if (!button.getAttribute('aria-label')) button.setAttribute('aria-label', name);
                if (!button.title) button.title = name;
                if (label !== icon) button.textContent = icon;
                button.classList.add('nav-btn-icon');
                // Salir/volver va el primero de la columna, encima de la ayuda.
                if (['⬅', '←', '◀', '❌', '🚪'].includes(icon)) button.classList.add('nav-btn-exit');
            });

            const floating = children.length > 0 && buttons.length === children.length;
            nav.dataset.compact = floating ? 'floating' : 'inline';
            nav.classList.add(floating ? 'nav-compact' : 'nav-inline-compact');
            if (!floating || !nav.parentElement) return;

            // Un título comparte línea con los iconos; un bloque baja lo justo.
            let next = nav.nextElementSibling;
            while (next && (['STYLE', 'SCRIPT', 'TEMPLATE'].includes(next.tagName) ||
                next.classList.contains('modal-overlay'))) {
                next = next.nextElementSibling;
            }
            if (!next) return;
            const isHeading = /^H[1-4]$/.test(next.tagName);
            next.classList.add(isHeading ? 'nav-follow-heading' : 'nav-follow-block');
            // Salas multijugador: el nombre va en una tarjeta, en una línea.
            let host = nav.parentElement;
            while (host && !(host.id && /(Screen|Lobby|Game)$/.test(host.id))) host = host.parentElement;
            if (isHeading && host && (/(Lobby|Game)$/.test(host.id) || app.MULTI_ROOM_SCREENS.includes(host.id))) {
                next.classList.add('nav-title-card');
                // Colores de la carta del juego; en loginScreen los pone renderLoginScreen.
                const gameKey = { cyl: 'cifrasyletras' }[host.id.replace(/(Lobby|Game|Screen)$/, '')] ||
                    host.id.replace(/(Lobby|Game|Screen)$/, '');
                if (host.id !== 'loginScreen') next.dataset.game = gameKey;
                app.watchTitleCard(next);
            }
            // Altura de la columna de iconos (40 px + 6 px de separación cada uno).
            next.style.setProperty('--nav-stack', `${buttons.length * 46 + 2}px`);
        });
    },

    // Pasaporte de Registrado: progreso orientativo hacia Habitual (lo da el
    // administrador a mano; esto solo muestra lo que suele tener en cuenta).
    fillHabitualProgress: () => {
        const box = document.getElementById('ppHabitualProgress');
        if (!box || !app.isAuthenticatedUser) return;
        socket.emit('rank:progress', (res) => {
            if (!res || !res.success || !box.isConnected) return;
            const goal = res.goal || { activeDays: 15, windowDays: 30, games: 30 };
            const pct = (v, g) => Math.max(0, Math.min(100, Math.round((Number(v) || 0) / g * 100)));
            const bar = (label, value, target) => {
                const row = document.createElement('div');
                row.className = 'pp-hp-row';
                const text = document.createElement('div');
                text.className = 'pp-hp-text';
                text.textContent = `${label}: ${Math.min(value, target)}/${target}`;
                const track = document.createElement('div');
                track.className = 'pp-hp-track';
                const fill = document.createElement('div');
                fill.className = 'pp-hp-fill';
                fill.style.width = pct(value, target) + '%';
                track.appendChild(fill);
                row.append(text, track);
                return row;
            };
            const title = document.createElement('div');
            title.className = 'pp-hp-title';
            title.textContent = res.revoked
                ? '🎖️ Camino a Habitual · el administrador lo da a mano en tu caso'
                : (res.ready
                    ? '🎖️ ¡Objetivo cumplido! Recibes el rango Habitual automáticamente.'
                    : '🎖️ Camino a Habitual · se da solo al llegar a la meta');
            box.replaceChildren(title,
                bar(`Días activos (últimos ${goal.windowDays})`, res.activeDays, goal.activeDays),
                bar('Partidas con premio', res.games, goal.games));
        });
    },

    // Sellos privados de la propia cuenta (musero, fifero, tierlistero). Solo
    // deciden qué se muestra: el servidor vuelve a comprobarlos.
    hasTag: (tag) => app.isAuthenticatedUser === true && Array.isArray(app.myTags) && app.myTags.includes(tag),

    // Solo decide qué se muestra; el servidor (games/fifa.js) lo vuelve a comprobar.
    canViewFifaStats: () => {
        const code = app.getUserRank().code;
        const name = (app.myPlayerName || '').trim().toLowerCase();
        return code === 'ADMIN' || app.hasTag('fifero') ||
            (app.isAuthenticatedUser === true && ['fifero', 'xarlie'].includes(name));
    },
    canViewMus: () => app.getUserRank().code === 'ADMIN' || app.hasTag('musero'),
    canViewTierlist: () => app.getUserRank().code === 'ADMIN' || app.hasTag('tierlistero'),

    updateRestrictedButtons: () => {
        if (typeof app.applyGameVisibility === 'function') app.applyGameVisibility();
        // Mus, FIFA y Tier List dependen de los sellos privados, no del rango.
        const canViewMus = app.canViewMus();
        const canViewTierlist = app.canViewTierlist();

        const musCard = document.getElementById('cardMusStats');
        const musIcon = document.getElementById('musLockIcon');
        if (musCard) {
            if (!canViewMus) {
                musCard.classList.add('disabled');
                if (musIcon) musIcon.textContent = '🔒';
                musCard.onclick = () => {
                    alert("🔒 Acceso Restringido.\nMus es solo para museros: pide el sello al administrador.");
                };
            } else {
                musCard.classList.remove('disabled');
                if (musIcon) musIcon.textContent = '➜';
                musCard.onclick = () => app.selectRoom('mus');
            }
        }

        // FIFA: consulta de estadísticas para WHITELIST y ADMIN. El servidor
        // lo vuelve a comprobar; esto solo muestra u oculta el acceso.
        const fifaCard = document.getElementById('cardFifaStats');
        const fifaIcon = document.getElementById('fifaLockIcon');
        if (fifaCard) {
            if (!app.canViewFifaStats()) {
                fifaCard.classList.add('disabled');
                if (fifaIcon) fifaIcon.textContent = '🔒';
                fifaCard.onclick = () => {
                    alert("🔒 Acceso Restringido.\nLas estadísticas de FIFA son solo para fiferos: pide el sello al administrador.");
                };
            } else {
                fifaCard.classList.remove('disabled');
                if (fifaIcon) fifaIcon.textContent = '➜';
                fifaCard.onclick = () => app.selectRoom('fifa');
            }
        }

        const btn = document.getElementById('tierlistBtn');
        const tlIcon = document.getElementById('tierlistLockIcon');
        if (btn) {
            if (!canViewTierlist) {
                btn.classList.add('disabled');
                if (tlIcon) tlIcon.textContent = '🔒';
                btn.onclick = () => {
                    alert("🔒 Acceso Restringido.\nLa Tier List es solo para tierlisteros: pide el sello al administrador.");
                };
            } else {
                btn.classList.remove('disabled');
                if (tlIcon) tlIcon.textContent = '➜';
                btn.onclick = () => app.selectRoom('tierlist');
            }
        }
    },

    currentNews: null,

    dismissNews: (e) => {
        if (e) e.stopPropagation();
        if (app.currentNews) {
            // Guardar en el navegador que ya hemos visto ESTA noticia específica
            localStorage.setItem('arcade_news_dismissed', app.currentNews.id);
        }
        const widget = document.getElementById('hubNewsWidget');
        if (widget) widget.classList.add('hidden');
    },

    auth: {
        pendingCallback: null,
        pendingName: null,
        checkTimeout: null,

        openRegister: () => {
            document.getElementById('registerModal').classList.remove('hidden');
            document.getElementById('regUsername').value = document.getElementById('username').value.trim();
            app.auth.checkAvailability();
        },

        closeRegister: () => { document.getElementById('registerModal').classList.add('hidden'); },

        checkAvailability: () => {
            clearTimeout(app.auth.checkTimeout);
            const nameRaw = document.getElementById('regUsername').value.trim();
            const name = nameRaw.toLowerCase();
            const statusEl = document.getElementById('regStatus');
            
            if (name.length < 3) {
                statusEl.innerHTML = "Mínimo 3 letras";
                statusEl.style.color = "var(--accent-red)";
                return;
            }
            if (name !== 'administrador m' && !/^[a-z0-9]+$/.test(name)) {
                statusEl.innerHTML = "Sin espacios, solo letras/números";
                statusEl.style.color = "var(--accent-red)";
                return;
            }

            statusEl.innerHTML = "Comprobando... ⏳";
            statusEl.style.color = "var(--text-muted)";

            app.auth.checkTimeout = setTimeout(() => {
                socket.emit('checkUsernameAvailability', name, (res) => {
                    if (res.available) {
                        statusEl.innerHTML = "✅ Disponible";
                        statusEl.style.color = "var(--accent-green)";
                    } else if (res.pending) {
                        statusEl.innerHTML = "⚠️ Pendiente de aprobación";
                        statusEl.style.color = "var(--accent-gold)";
                    } else {
                        statusEl.innerHTML = "❌ Nombre ya registrado";
                        statusEl.style.color = "var(--accent-red)";
                    }
                });
            }, 500);
        },

        submitRegistration: () => {
            const nameRaw = document.getElementById('regUsername').value.trim();
            const name = nameRaw.toLowerCase();
            const pass = document.getElementById('regPassword').value;
            const email = document.getElementById('regEmail').value.trim();

            if (name.length < 3) return alert("Nombre demasiado corto.");
            if (name !== 'administrador m' && !/^[a-z0-9]+$/.test(name)) return alert("El nombre solo puede contener letras minúsculas y números (sin espacios).");
            if (pass.length < 4) return alert("Contraseña mínima de 4 caracteres.");
            
            socket.emit('submitAuthRequest', { type: 'register', username: name, password: pass, email: email }, (response) => {
                if (!response || !response.success) {
                    return alert(response?.error || 'No se pudo enviar la solicitud.');
                }

                alert("Solicitud enviada. Los administradores revisarán tu petición pronto.");
                app.auth.closeRegister();
            });
        },

        openForgotPassword: () => {
            const username = app.auth.pendingName;
            app.cancelPassword();

            if (typeof app.mus?.openTextFormModal !== 'function') {
                return alert('No se ha podido abrir el formulario de recuperación.');
            }

            app.mus.openTextFormModal({
                title: '🔑 Recuperar contraseña',
                description: `Escribe una nueva contraseña para la cuenta ${username}. La solicitud se enviará a los administradores.`,
                submitLabel: 'Enviar solicitud',
                fields: [{
                    key: 'password',
                    label: 'Nueva contraseña',
                    type: 'password',
                    placeholder: 'Nueva contraseña',
                    maxLength: 128
                }],
                onSubmit: ({ password }) => {
                    if (password.length < 4) {
                        return alert('La contraseña debe tener al menos 4 caracteres.');
                    }

                    socket.emit('submitAuthRequest', {
                        type: 'forgot',
                        username,
                        password,
                        email: ''
                    }, (response) => {
                        if (!response || !response.success) {
                            return alert(response?.error || 'No se pudo enviar la solicitud.');
                        }

                        alert('Petición de cambio de contraseña enviada a los administradores.');
                    });
                }
            });
        },

        openAdminPanel: () => {
            const loadAdminData = () => {
                app.showScreen('authAdminScreen');
                socket.emit('getAuthRequests', app.myPlayerName);
                app.dbAdmin.init();
                if (app.liveAdmin) app.liveAdmin.load();
                if (app.regAdmin) app.regAdmin.load();
                if (app.points) app.points.loadAdminCandidates();
                app.auth.loadAnnouncements();
                app.adminPanel?.loadGames();

                socket.emit('getGuerra7FeatureSettings', response => {
                    app.auth.renderGuerra7FeatureSettings(response);
                });
            };
            const token = localStorage.getItem('arcade_session_token');
            if (token) {
                socket.emit('initSession', token, (res) => {
                    if (res && res.success && res.session && res.session.is_authenticated) {
                        app.isAuthenticatedUser = true;
                        loadAdminData();
                    } else if (app.myPlayerName) {
                        app.showPasswordModal(app.myPlayerName, loadAdminData);
                    }
                });
            } else if (app.myPlayerName) {
                app.showPasswordModal(app.myPlayerName, loadAdminData);
            }
        },

        renderGuerra7FeatureSettings: response => {
            const select = document.getElementById('g7GameModeSelect');
            const status = document.getElementById('g7GameModeStatus');

            if (!select || !status) return;

            const allowedModes = ['simulation', 'campaign'];

            const mode = allowedModes.includes(response?.gameMode)
                ? response.gameMode
                : response?.battleSimulationEnabled === true
                    ? 'simulation'
                    : response?.battleSimulationEnabled === false
                        ? 'simulation'
                        : null;

            if (!response?.success || !mode) {
                status.textContent = response?.error ||
                    'No se pudo consultar la configuración de Guerra 7.';
                status.classList.add('is-error');
                select.disabled = true;
                return;
            }

            select.value = mode;
            select.disabled = false;
            status.classList.remove('is-error');

            const descriptions = {
                simulation:
                    'Estado actual: simulación táctica y enciclopedia militar disponibles.',
                campaign:
                    'Estado actual: guerras habilitadas. Campaña territorial multijugador de Eldoria.'
            };

            status.textContent = descriptions[mode];
        },

        setGuerra7GameMode: value => {
            const select = document.getElementById('g7GameModeSelect');
            const status = document.getElementById('g7GameModeStatus');

            const allowedModes = ['simulation', 'campaign'];

            if (!select || !status || !allowedModes.includes(value)) return;

            select.disabled = true;
            status.classList.remove('is-error');
            status.textContent = 'Guardando modalidad...';

            socket.emit(
                'setGuerra7GameMode',
                { mode: value },
                response => {
                    if (
                        response?.success &&
                        allowedModes.includes(response.gameMode)
                    ) {
                        app.auth.renderGuerra7FeatureSettings(response);
                        return;
                    }

                    status.textContent = response?.error ||
                        'No se pudo guardar la modalidad.';

                    status.classList.add('is-error');

                    socket.emit('getGuerra7FeatureSettings', current => {
                        app.auth.renderGuerra7FeatureSettings(current);
                    });
                }
            );
        },

        // Compatibilidad para llamadas antiguas del panel.
        setGuerra7BattleVisibility: value => {
            if (!['visible', 'hidden'].includes(value)) return;

            app.auth.setGuerra7GameMode(
                value === 'visible' ? 'simulation' : 'campaign'
            );
        },

        // Sello privado de una cuenta: el servidor comprueba que eres admin.
        toggleUserTag: (button) => {
            if (!button || button.disabled) return;
            const username = button.dataset.u;
            const tag = button.dataset.tag;
            const enabled = button.dataset.on !== '1';
            button.disabled = true;
            socket.emit('admin:setUserTag', { username, tag, enabled }, (res) => {
                button.disabled = false;
                if (!res || !res.success) alert((res && res.error) || 'No se pudo cambiar el sello.');
            });
        },
        resolveRequest: (reqId, action) => {
            if (!['approve', 'reject'].includes(action)) return;

            const label = action === 'approve' ? 'APROBAR' : 'RECHAZAR';
            if (!confirm(`¿Estás seguro de ${label} esta solicitud?`)) return;

            socket.emit('resolveAuthRequest', {
                reqId,
                action
            }, response => {
                if (!response || !response.success) {
                    alert(response?.error || 'No se pudo resolver la solicitud.');
                    return;
                }

                if (action === 'approve') {
                    alert('Solicitud aprobada correctamente.');
                }
            });
        },

        updateNews: () => {
            const room = document.getElementById('adminNewsRoom').value;
            const text = document.getElementById('adminNewsText').value.trim();
            
            if (!text) return alert("Debes escribir un texto para la novedad.");
            
            socket.emit('adminUpdateNews', { user: app.myPlayerName, sessionToken: localStorage.getItem('arcade_session_token') || app.sessionToken || '', room: room, text: text });
            alert("✅ Novedad publicada. Todos los usuarios la verán en su menú principal.");
            document.getElementById('adminNewsText').value = ""; // Limpiar textarea
        },

        loadAnnouncements: () => {
            socket.emit('adminManageAnnouncements', { action: 'get', user: app.myPlayerName });
        },

        showAddAnnouncementForm: () => {
            document.getElementById('addAnnouncementForm').classList.remove('hidden');
        },

        hideAddAnnouncementForm: () => {
            document.getElementById('addAnnouncementForm').classList.add('hidden');
            document.getElementById('newAnnText').value = '';
        },

        addAnnouncement: () => {
            const room = document.getElementById('newAnnRoom').value;
            const text = document.getElementById('newAnnText').value.trim();
            if (!text) return alert("Debes escribir un texto para el anuncio.");
            socket.emit('adminManageAnnouncements', { action: 'add', user: app.myPlayerName, room, text, active: false });
        },

        toggleAnnouncement: (id) => {
            socket.emit('adminManageAnnouncements', { action: 'toggle', user: app.myPlayerName, id });
        },

        deleteAnnouncement: (id) => {
            if (confirm("¿Eliminar este anuncio?")) {
                socket.emit('adminManageAnnouncements', { action: 'delete', user: app.myPlayerName, id });
            }
        },
    },
    
    regAdmin: {
        records: [],
        editingItem: null,

        getFilters: () => ({
            group: document.getElementById('regFilterGroup')?.value || 'all',
            game: document.getElementById('regFilterGame')?.value || 'all',
            source: document.getElementById('regFilterSource')?.value || 'all',
            player: (document.getElementById('regFilterPlayer')?.value || '').trim()
        }),

        onGroupChange: () => {
            const group = document.getElementById('regFilterGroup')?.value || 'all';
            const gameSel = document.getElementById('regFilterGame');
            if (gameSel && group === 'points') {
                gameSel.value = 'puntos';
            } else if (gameSel && group === 'all') {
                gameSel.value = 'all';
            }
            app.regAdmin.load();
        },

        resetFilters: () => {
            if (document.getElementById('regFilterGroup')) document.getElementById('regFilterGroup').value = 'all';
            if (document.getElementById('regFilterGame')) document.getElementById('regFilterGame').value = 'all';
            if (document.getElementById('regFilterSource')) document.getElementById('regFilterSource').value = 'all';
            if (document.getElementById('regFilterPlayer')) document.getElementById('regFilterPlayer').value = '';
            app.regAdmin.load();
        },

        load: () => {
            if (!socket || !socket.connected) return;
            const sessionToken = localStorage.getItem('arcade_session_token') || app.sessionToken || '';
            socket.emit('admin_registry_action', {
                action: 'list',
                user: app.myPlayerName,
                sessionToken,
                filters: app.regAdmin.getFilters()
            });
        },

        startEdit: (index) => {
            const item = app.regAdmin.records[index];
            if (!item || !item.raw) return;
            app.regAdmin.editingItem = item;
            const area = document.getElementById('regEditArea');
            const meta = document.getElementById('regEditMeta');
            const fieldsBox = document.getElementById('regEditFields');
            if (!area || !meta || !fieldsBox) return;

            meta.textContent = item.sourceLabel + ' · ' + item.table;
            const entries = Object.entries(item.raw);
            fieldsBox.innerHTML = entries.map(([col, val]) => {
                const isPk = col === item.pkCol || (item.secondaryPkCol && col === item.secondaryPkCol);
                const strVal = val === null || val === undefined ? '' : String(val);
                return '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">' +
                    '<label style="color:#cbd5e1; font-size:0.8em; min-width:105px;">' + window.escapeHtml(col) + '</label>' +
                    '<input type="text" class="reg-edit-input" data-col="' + window.escapeHtml(col) + '" value="' + window.escapeHtml(strVal) + '" ' + (isPk ? 'disabled' : '') + ' style="flex:1; padding:6px 8px; border-radius:5px; border:1px solid #475569; background:' + (isPk ? '#334155' : '#fff') + '; color:' + (isPk ? '#94a3b8' : '#000') + '; font-size:0.82em;">' +
                '</div>';
            }).join('');
            area.classList.remove('hidden');
        },

        cancelEdit: () => {
            app.regAdmin.editingItem = null;
            document.getElementById('regEditArea')?.classList.add('hidden');
        },

        saveEdit: () => {
            const item = app.regAdmin.editingItem;
            if (!item) return;
            const fields = {};
            document.querySelectorAll('.reg-edit-input:not([disabled])').forEach(inp => {
                fields[inp.dataset.col] = inp.value;
            });
            const sessionToken = localStorage.getItem('arcade_session_token') || app.sessionToken || '';
            socket.emit('admin_registry_action', {
                action: 'update',
                user: app.myPlayerName,
                sessionToken,
                table: item.table,
                pkCol: item.pkCol,
                pkVal: item.pkVal,
                secondaryPkCol: item.secondaryPkCol,
                secondaryPkVal: item.secondaryPkVal,
                fields,
                filters: app.regAdmin.getFilters()
            });
            app.regAdmin.cancelEdit();
        },

        deleteItem: (index) => {
            const item = app.regAdmin.records[index];
            if (!item) return;
            if (!confirm('¿Eliminar este registro de ' + item.sourceLabel + '?')) return;
            const sessionToken = localStorage.getItem('arcade_session_token') || app.sessionToken || '';
            socket.emit('admin_registry_action', {
                action: 'delete',
                user: app.myPlayerName,
                sessionToken,
                table: item.table,
                pkCol: item.pkCol,
                pkVal: item.pkVal,
                secondaryPkCol: item.secondaryPkCol,
                secondaryPkVal: item.secondaryPkVal,
                filters: app.regAdmin.getFilters()
            });
        }
    },

    dbAdmin: {
        currentTable: '',
        
        init: () => {
            socket.emit('db_admin_action', { action: 'get_tables', user: app.myPlayerName });
        },
        
        loadTable: () => {
            const table = document.getElementById('dbTableSelect').value;
            if (!table) return alert('Selecciona una tabla.');
            app.dbAdmin.currentTable = table;
            document.getElementById('dbInsertArea').classList.add('hidden');
            document.getElementById('dbCustomQueryArea').classList.add('hidden');
            socket.emit('db_admin_action', { action: 'select_all', table: table, user: app.myPlayerName });
        },
        
        deleteRow: (table, pkColumn, pkValue) => {
            if (confirm(`¿Estás 100% seguro de borrar este registro?\n${pkColumn} = ${pkValue}`)) {
                socket.emit('db_admin_action', { action: 'delete_row', table, pkColumn, pkValue, user: app.myPlayerName });
            }
        },
        
        dropTable: () => {
            const table = document.getElementById('dbTableSelect').value;
            if (!table) return alert('Selecciona una tabla.');
            if (confirm(`🚨 PELIGRO 🚨\n\nEstás a punto de borrar la tabla entera '${table}' y todos los datos que contiene.\n¿Continuar?`)) {
                if (prompt('Escribe "BORRAR" en mayúsculas para confirmar:') === 'BORRAR') {
                    socket.emit('db_admin_action', { action: 'drop_table', table, user: app.myPlayerName });
                } else {
                    alert("Operación cancelada.");
                }
            }
        },
        
        toggleCustomQuery: () => {
            document.getElementById('dbCustomQueryArea').classList.toggle('hidden');
        },
        
        runCustomQuery: () => {
            const sql = document.getElementById('dbCustomQuery').value.trim();
            if (!sql) return;
            socket.emit('db_admin_action', { action: 'custom_query', sql, user: app.myPlayerName });
        },
        
        showInsertForm: () => {
            const table = document.getElementById('dbTableSelect').value;
            if (!table) return alert('Selecciona una tabla primero para cargar sus columnas.');
            socket.emit('db_admin_action', { action: 'get_columns', table, user: app.myPlayerName });
        },
        
        executeInsert: () => {
            const inputs = document.querySelectorAll('.db-insert-input');
            const data = {};
            inputs.forEach(inp => {
                if (inp.value.trim() !== '') data[inp.dataset.col] = inp.value;
            });
            
            if(Object.keys(data).length === 0) return alert("Rellena algún campo.");
            
            socket.emit('db_admin_action', { action: 'insert_row', table: app.dbAdmin.currentTable, data, user: app.myPlayerName });
            document.getElementById('dbInsertArea').classList.add('hidden');
        }
    },

    showPasswordModal: (name, callback) => {
        const cleanName = (name || '').trim().toLowerCase();
        app.auth.pendingName = cleanName;
        app.auth.pendingCallback = callback;
        const modal = document.getElementById('passwordModal');
        if (modal) modal.classList.remove('hidden');
        const userLabel = document.getElementById('passwordModalUsername');
        if (userLabel) userLabel.textContent = cleanName;
        const input = modal ? modal.querySelector('input[type="password"]') : document.getElementById('adminPasswordInput');
        if (input) {
            input.value = '';
            setTimeout(() => { input.focus({ preventScroll: true }); if (modal) modal.scrollTop = 0; }, 120);
        }
    },

    cancelPassword: () => {
        document.getElementById('passwordModal').classList.add('hidden');
        app.auth.pendingCallback = null;
    },

    submitPassword: () => {
        const modal = document.getElementById('passwordModal');
        const input = modal ? modal.querySelector('input[type="password"]') : document.getElementById('adminPasswordInput');
        const pwd = input ? input.value : '';
        const name = (app.auth.pendingName || app.myPlayerName || '').trim().toLowerCase();
        const callback = app.auth.pendingCallback;

        if (!pwd) return alert("Introduce la contraseña.");
        if (!name) return alert("Nombre de usuario no especificado.");

        socket.emit('verifyPassword', { username: name, password: pwd }, (response) => {
            if (!response || !response.success) {
                alert("Contraseña incorrecta.");
                if (input) input.value = '';
                return;
            }
            app.myPlayerName = name;
            localStorage.setItem('global_username', name);
            app.isAuthenticatedUser = true;
            app.syncSession();
            if (typeof app.updateRestrictedButtons === 'function') app.updateRestrictedButtons();
            if (modal) modal.classList.add('hidden');
            if (input) input.value = '';
            if (callback) callback();
        });
    },

    forceFiestaStyles: () => {
        const menu = document.getElementById('fiestaMenu');
        if (!menu) return;
        menu.classList.remove('hidden');
        menu.style.display = 'block';
    },

    ensureFloatingEffectsStyles: () => {
        if (typeof document === 'undefined' || !document.head || document.getElementById('floatingWidgetFxStyles')) return;
        const st = document.createElement('style');
        st.id = 'floatingWidgetFxStyles';
        st.textContent = `
            @keyframes widgetDizzyWobble {
                0%, 100% { transform: rotate(0deg) scale(1); }
                15% { transform: rotate(-11deg) scale(1.06); }
                30% { transform: rotate(11deg) scale(1.06); }
                45% { transform: rotate(-9deg) scale(1.04); }
                60% { transform: rotate(9deg) scale(1.04); }
                75% { transform: rotate(-5deg); }
            }
            #floatingUserWidget.widget-is-dizzy {
                animation: widgetDizzyWobble 0.42s ease-in-out infinite !important;
                border-color: #22c55e !important;
                box-shadow: 0 0 18px rgba(34, 197, 94, 0.75) !important;
            }
            .widget-speech-bubble {
                position: fixed;
                z-index: 100002;
                background: #ffffff;
                color: #0f172a;
                border: 2.5px solid #0f172a;
                border-radius: 16px;
                padding: 7px 12px;
                font-size: 0.82rem;
                font-weight: 900;
                white-space: nowrap;
                box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
                pointer-events: none;
                animation: widgetBubblePop 0.2s ease-out;
            }
            @keyframes widgetBubblePop {
                0% { opacity: 0; transform: scale(0.65); }
                100% { opacity: 1; transform: scale(1); }
            }
            @keyframes widgetVomitDrop {
                0% { opacity: 1; transform: translate(0, 0) scale(0.8); }
                100% { opacity: 0; transform: translate(var(--vx, 0px), 78px) scale(1.35); }
            }
            .widget-vomit-particle {
                position: fixed;
                z-index: 100001;
                pointer-events: none;
                font-size: 16px;
                line-height: 1;
                animation: widgetVomitDrop 0.85s ease-in forwards;
            }
            @keyframes widgetTrailFade {
                0% { opacity: 0.92; transform: translate(-50%, -50%) scale(1); }
                100% { opacity: 0; transform: translate(-50%, -50%) scale(0.22); }
            }
            .widget-trail-particle {
                position: fixed;
                z-index: 99998;
                pointer-events: none;
                border-radius: 999px;
                animation: widgetTrailFade 0.5s linear forwards;
            }
        `;
        document.head.appendChild(st);
    },

    spawnWidgetTrail: (x, y) => {
        if (typeof document === 'undefined' || !document.body) return;
        const cfg = window.UserAvatar?.getConfig ? window.UserAvatar.getConfig(app.myPlayerName) : null;
        const trail = cfg?.widgetTrail || 'ninguna';
        if (!trail || trail === 'ninguna') return;

        app.ensureFloatingEffectsStyles();
        const dot = document.createElement('div');
        dot.className = 'widget-trail-particle';
        dot.style.left = `${x}px`;
        dot.style.top = `${y}px`;

        const styles = {
            cian_neon: 'width:16px;height:16px;background:radial-gradient(circle,#67e8f9,#0284c7);box-shadow:0 0 10px #22d3ee;',
            fuego: 'width:18px;height:18px;background:radial-gradient(circle,#fde047,#f97316,#dc2626);box-shadow:0 0 12px #f97316;',
            esmeralda: 'width:16px;height:16px;background:radial-gradient(circle,#86efac,#059669);box-shadow:0 0 10px #10b981;',
            dorada: 'width:17px;height:17px;background:radial-gradient(circle,#fef9c3,#eab308);box-shadow:0 0 12px #facc15;',
            galaxia: 'width:18px;height:18px;background:radial-gradient(circle,#e879f9,#6366f1,#1e1b4b);box-shadow:0 0 12px #a855f7;',
            arcoiris: `width:18px;height:18px;background:hsl(${Math.floor((Date.now() / 6) % 360)}, 92%, 58%);box-shadow:0 0 10px currentColor;`
        };

        const emojiTrails = {
            corazones: '💖',
            sakura: '🌸',
            chispas: '✨'
        };

        if (emojiTrails[trail]) {
            dot.style.cssText += 'font-size:15px;line-height:1;';
            dot.textContent = emojiTrails[trail];
        } else {
            dot.style.cssText += (styles[trail] || styles.cian_neon);
        }

        document.body.appendChild(dot);
        setTimeout(() => dot.remove(), 500);
    },

    triggerWidgetDizzy: (widget) => {
        if (!widget || typeof document === 'undefined' || !document.body) return;
        app.ensureFloatingEffectsStyles();
        widget.classList.add('widget-is-dizzy');

        const existingBubble = document.getElementById('widgetDizzyBubble');
        if (existingBubble) existingBubble.remove();

        const bubble = document.createElement('div');
        bubble.id = 'widgetDizzyBubble';
        bubble.className = 'widget-speech-bubble';
        bubble.textContent = '🤢 ¡No me marees!';
        document.body.appendChild(bubble);

        const positionBubble = () => {
            const r = widget.getBoundingClientRect();
            const bRect = bubble.getBoundingClientRect();
            const left = Math.max(8, Math.min(window.innerWidth - bRect.width - 8, r.left + r.width / 2 - bRect.width / 2));
            const top = r.top > 54 ? (r.top - bRect.height - 8) : (r.bottom + 8);
            bubble.style.left = `${left}px`;
            bubble.style.top = `${top}px`;
        };
        positionBubble();

        const vomitInterval = setInterval(() => {
            if (!widget.classList.contains('widget-is-dizzy')) return;
            positionBubble();
            const r = widget.getBoundingClientRect();
            const p = document.createElement('div');
            p.className = 'widget-vomit-particle';
            p.textContent = Math.random() > 0.35 ? '🤮' : '💚';
            p.style.left = `${r.left + r.width * (0.25 + Math.random() * 0.5)}px`;
            p.style.top = `${r.bottom - 4}px`;
            p.style.setProperty('--vx', `${Math.round((Math.random() - 0.5) * 46)}px`);
            document.body.appendChild(p);
            setTimeout(() => p.remove(), 860);
        }, 190);

        clearTimeout(widget._dizzyCleanupTimer);
        widget._dizzyCleanupTimer = setTimeout(() => {
            clearInterval(vomitInterval);
            widget.classList.remove('widget-is-dizzy');
            bubble.remove();
        }, 3200);
    },

    initFloatingWidget: () => {
        const widget = document.getElementById('floatingUserWidget');
        if (!widget) return;
        let isDragging = false;
        let hasMoved = false;
        let offsetX = 0;
        let offsetY = 0;
        let startX = 0;
        let startY = 0;
        let dragContinuousStart = 0;
        let lastMoveTime = 0;
        let lastTrailTime = 0;
        let dizzyTriggeredInDrag = false;

        const startDrag = (x, y) => {
            isDragging = true;
            hasMoved = false;
            startX = x;
            startY = y;
            dragContinuousStart = Date.now();
            lastMoveTime = dragContinuousStart;
            dizzyTriggeredInDrag = false;
            const rect = widget.getBoundingClientRect();
            offsetX = x - rect.left;
            offsetY = y - rect.top;
            widget.style.setProperty('left', `${rect.left}px`, 'important');
            widget.style.setProperty('top', `${rect.top}px`, 'important');
            widget.style.setProperty('right', 'auto', 'important');
            widget.style.setProperty('bottom', 'auto', 'important');
            widget.style.setProperty('width', 'max-content', 'important');
            widget.style.cursor = 'grabbing';
            widget.style.transition = 'none';
        };

        const moveDrag = (x, y) => {
            if (!isDragging) return;
            if (Math.abs(x - startX) > 4 || Math.abs(y - startY) > 4) hasMoved = true;

            const maxX = Math.max(0, window.innerWidth - widget.offsetWidth);
            const maxY = Math.max(0, window.innerHeight - widget.offsetHeight);
            const newX = Math.max(0, Math.min(maxX, x - offsetX));
            const newY = Math.max(0, Math.min(maxY, y - offsetY));
            widget.style.setProperty('left', `${newX}px`, 'important');
            widget.style.setProperty('top', `${newY}px`, 'important');
            widget.style.setProperty('right', 'auto', 'important');
            widget.style.setProperty('bottom', 'auto', 'important');

            const now = Date.now();
            if (hasMoved) {
                if (now - lastTrailTime >= 22) {
                    lastTrailTime = now;
                    app.spawnWidgetTrail(newX + widget.offsetWidth / 2, newY + widget.offsetHeight / 2);
                }
                if (now - lastMoveTime > 280) {
                    dragContinuousStart = now;
                    dizzyTriggeredInDrag = false;
                }
                lastMoveTime = now;
                if (!dizzyTriggeredInDrag && (now - dragContinuousStart) >= 3000) {
                    dizzyTriggeredInDrag = true;
                    app.triggerWidgetDizzy(widget);
                }
            }
        };

        const endDrag = () => {
            if (!isDragging) return;
            isDragging = false;
            widget.style.cursor = 'grab';
            widget.style.transition = '';
            if (!hasMoved) {
                setTimeout(() => app.openProfile(), 50);
            }
        };

        widget.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
            startDrag(e.clientX, e.clientY);
        });
        window.addEventListener('pointermove', (e) => {
            if (!isDragging) return;
            e.preventDefault();
            moveDrag(e.clientX, e.clientY);
        }, { passive: false });
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);

        widget.addEventListener('touchstart', (e) => {
            if (!e.touches || !e.touches[0]) return;
            startDrag(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: false });
        window.addEventListener('touchmove', (e) => {
            if (!isDragging || !e.touches || !e.touches[0]) return;
            e.preventDefault();
            moveDrag(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: false });
        window.addEventListener('touchend', endDrag);
        window.addEventListener('touchcancel', endDrag);
    },

    resetVisuals: () => {
        document.querySelectorAll('.modal-overlay').forEach(el => el.classList.add('hidden'));
        document.querySelectorAll('.reveal-content').forEach(el => {
            el.classList.remove('reveal-content');
            el.classList.add('blur-content');
        });
        document.getElementById('voteSection')?.classList.add('hidden');
        document.getElementById('roleCard')?.classList.remove('hidden'); 
        document.getElementById('loboNightActionArea')?.classList.add('hidden');
        document.getElementById('loboDaySection')?.classList.add('hidden');
        document.getElementById('tabuActionButtons')?.classList.add('hidden');
        document.getElementById('cylPodiumArea')?.classList.add('hidden');
        document.getElementById('cylGameArea')?.classList.remove('hidden');
        document.getElementById('ordenResultArea')?.classList.add('hidden');
        document.getElementById('ordenControls')?.classList.remove('hidden');
        
        document.getElementById('fiestaScreen')?.classList.add('hidden');
        if(app.fiesta && app.fiesta.hideAll) app.fiesta.hideAll(); 
        else {
             const fIds = ['fiestaMenu', 'fiestaGameORACULO', 'fiestaGameRONDA', 'fiestaGamePUERTA', 'fiestaGameACUSADO', 'fiestaGameCONEXION', 'fiestaGameCADENA'];
             fIds.forEach(id => document.getElementById(id)?.classList.add('hidden'));
        }
    },

    showScreen: (id, skipHistory = false) => {
        const screens = [
            'hubScreen', 'guerra7Screen', 'loginScreen', 'feedbackScreen',
            'impostorLobby', 'impostorGame', 
            'loboLobby', 'loboGame', 
            'anecdotasLobby', 'anecdotasGame', 
            'elmasLobby', 'elmasGame', 
            'tabuLobby', 'tabuGame', 
            'pinturilloImpLobby', 'pinturilloImpGame', 
            'cylLobby', 'cylGame', 
            'ordenLobby', 'ordenGame',
            'giveScreen', 'musScreen',
            'contextoScreen', 'wordleScreen', 'sudokuScreen', 'consejoScreen',
            'fiestaScreen', 'statsSelectionScreen',
            'fifaScreen', 'torresLobby', 'torresGame', 'perfiliaScreen', 'unanimixScreen', 'axfScreen', 'subastaxScreen',
            'darkstoriesScreen', 'beberScreen', 'beberStatsScreen',
            'analyticsScreen', 'authAdminScreen', 'tierlistScreen', 'profileScreen', 'pointsScreen',
            'torneosLobby', 'torneosViewScreen',
        ];
        
        screens.forEach(s => {
            const el = document.getElementById(s);
            if(el) el.classList.add('hidden');
        });

        app.resetVisuals();

        const target = document.getElementById(id);
        if(target) target.classList.remove('hidden');

        if (!skipHistory && app.currentScreenId !== id) {
            history.pushState({ screen: id }, '', window.location.href);
        }
        app.currentScreenId = id;
        if (typeof app.emitPresence === 'function') app.emitPresence();

        const widget = document.getElementById('floatingUserWidget');
        const widgetText = document.getElementById('floatingUserText');
        const btnAdminAuth = document.getElementById('btnAdminAuth');
        const btnHubAnalytics = document.getElementById('btnHubAnalytics'); 
        
        if (id === 'hubScreen') {
            const lowerName = (app.myPlayerName || '').toLowerCase();
            const isAdm = ['xarlie'].includes(lowerName);
            const btnHubStats = document.getElementById('btnHubStats');
            if (btnHubStats) btnHubStats.classList.remove('hidden');
            if (isAdm && app.isAuthenticatedUser) {
                if (btnAdminAuth) btnAdminAuth.classList.remove('hidden');
                if (btnHubAnalytics) btnHubAnalytics.classList.remove('hidden');
            } else {
                if (btnAdminAuth) btnAdminAuth.classList.add('hidden');
                if (btnHubAnalytics) btnHubAnalytics.classList.add('hidden');
            }
        }

        // --- LÓGICA DEL WIDGET FLOTANTE (SIEMPRE VISIBLE) ---
        if (widget) {
            widget.classList.remove('hidden');
            const playerName = app.myPlayerName || "Anónimo";
            
            // 1. Pantallas de Menú / Perfil
            const profileScreens = ['hubScreen', 'loginScreen', 'profileScreen', 'statsSelectionScreen', 'authAdminScreen'];
            
            // 2. Pantallas Globales (Juegos sin sala del servidor)
            const globalScreens = [
                'guerra7Screen', 'analyticsScreen', 'musScreen', 'fifaScreen', 'beberScreen', 'beberStatsScreen',
                'contextoScreen', 'wordleScreen', 'consejoScreen', 'fiestaScreen', 'darkstoriesScreen', 
                'torneosLobby', 'torneosViewScreen', 'giveScreen', 'feedbackScreen', 'tierlistScreen', 'pointsScreen'
            ];
            
            const userRank = app.getUserRank();
            const miniAv = window.UserAvatar ? window.UserAvatar.render(playerName, 20) : '';

            if (profileScreens.includes(id)) {
                if (widgetText) {
                    widgetText.innerHTML = `
                        <div style="font-size:0.75em; opacity:0.9; color:${userRank.color}; font-weight:bold;">${userRank.badge}</div>
                        <div style="font-weight:bold; font-size:1.05em; color:var(--accent-green); display:inline-flex; align-items:center; gap:5px; justify-content:flex-end;">${miniAv} <span>${window.UserAvatar?.renderName ? window.UserAvatar.renderName(playerName) : window.escapeHtml(playerName)}</span></div>
                    `;
                }
            } else if (globalScreens.includes(id) || !app.currentRoom) {
                if (widgetText) {
                    widgetText.innerHTML = `
                        <div style="font-size:0.72em; opacity:0.85; color:${userRank.color}; font-weight:bold;">${userRank.badge}</div>
                        <div style="font-weight:bold; font-size:1.05em; color:var(--accent-green); display:inline-flex; align-items:center; gap:5px; justify-content:flex-end;">${miniAv} <span>${window.UserAvatar?.renderName ? window.UserAvatar.renderName(playerName) : window.escapeHtml(playerName)}</span></div>
                    `;
                }
            } else {
                // Estado 3: En una sala de juego
                const roomDisplayNames = {
                    'impostor': 'El Impostor', 'tabu': 'Tabú', 'elmas': 'El MÁS...',
                    'orden': 'Orden', 'anecdotas': 'Anécdotas', 'cifrasyletras': 'Cifras y Letras',
                    'pinturilloImp': 'El Falso Artista', 'torres': 'Torres', 'trivial': 'Trivial',
                    'perfilia': 'PERFILIA', 'unanimix': 'UNANIMIX', 'axf': 'A-X-F', 'subastax': 'SUBASTAX'
                };
                
                const roomName = roomDisplayNames[app.currentRoom] || app.currentRoom;
                const roomEmoji = (typeof ROOM_EMOJIS !== 'undefined' && ROOM_EMOJIS[app.currentRoom]) ? ROOM_EMOJIS[app.currentRoom] : "🎮";
                
                if (widgetText) {
                    widgetText.innerHTML = `
                        <div style="font-size:0.8em; opacity:0.8; text-transform:uppercase;">${roomEmoji} ${window.escapeHtml(roomName)}</div>
                        <div style="font-weight:bold; font-size:1.1em; color:var(--accent-blue);">${window.escapeHtml(playerName)} - ${window.escapeHtml(app.currentRoomId || '-')}</div>
                    `;
                }
            }
        }
        
        window.scrollTo({ top: 0, behavior: 'smooth' });

        if (id === 'hubScreen' && typeof socket !== 'undefined') {
            socket.emit('requestOnlineCount');
        }

        if (id === 'statsSelectionScreen') {
            app.updateRestrictedButtons();
        }

        // if (id === 'statsSelectionScreen') {
        //     const musCard = document.getElementById('cardMusStats');
        //     if (musCard) {
        //         const lowerName = (app.myPlayerName || '').toLowerCase();
        //         const isAdm = ['musero', 'administrador m', 'xarlie', 'japa'].includes(lowerName);
        //         if (isAdm || (app.musWhitelist && app.musWhitelist.includes(lowerName))) {
        //             musCard.classList.remove('hidden');
        //         }
        //     }
        // }
    },

    findActiveSession: () => {
        const rooms = ['impostor', 'lobo', 'anecdotas', 'elmas', 'tabu', 'pinturilloImp', 'cifrasyletras', 'orden', 'torres', 'guerra7', 'perfilia', 'unanimix', 'axf', 'subastax'];
        for (let r of rooms) {
            if (localStorage.getItem(r + '_playerId') && localStorage.getItem(r + '_roomId')) return r;
        }
        return null;
    },


    resumeActiveRoom: () => {
        const room = app.currentRoom || app.findActiveSession();
        if (!room || app.currentScreenId === 'hubScreen') return;
        const savedId = localStorage.getItem(room + '_playerId');
        const savedRoomId = localStorage.getItem(room + '_roomId');
        const resumeToken = localStorage.getItem(room + '_resumeToken');
        if (savedId && savedRoomId) {
            app.myPlayerId = savedId;
            app.currentRoom = room;
            app.currentRoomId = savedRoomId;
            socket.emit('rejoin', { savedId, savedRoom: room, savedRoomId, uuid: window.arcadeUUID, resumeToken });
        }
    },

    selectRoom: (room) => {
        // Juego desactivado por los admins: no se entra (el servidor también
        // rechaza las entradas).
        if (app.disabledGames instanceof Set && app.disabledGames.has(room) && !app.isHubAdmin()) {
            window.ArcadeNotify?.show({
                id: `game-off:${room}:${Date.now().toString(36)}`,
                scope: 'current',
                type: 'info',
                summary: 'No disponible',
                description: 'Este juego no está disponible ahora mismo.'
            });
            return;
        }
        if (app.myPlayerName) {
            socket.emit('registerRoomVisit', { name: app.myPlayerName, room: room });
        }

        // 1. SALAS GLOBALES (No requieren crear sala ni unirse a un lobby)
        const globalRooms = ['feedback', 'mus', 'give', 'contexto', 'wordle', 'sudoku', 'consejo', 'fiesta', 'trivial', 'fifa', 'darkstories', 'beber', 'analytics', 'tierlist', 'points', 'torneos'];

        if (globalRooms.includes(room)) {
            if(room === 'mus') { app.showScreen('musScreen'); if(app.mus.init) app.mus.init(); return; }
            if(room === 'fifa') {
                if (!app.canViewFifaStats()) {
                    alert('🔒 Acceso restringido: las estadísticas de FIFA son solo para usuarios de la Whitelist.');
                    return;
                }
                app.showScreen('fifaScreen'); if(app.fifa.init) app.fifa.init(); return;
            }
            if(room === 'give') { app.showScreen('giveScreen'); return; }
            if(room === 'trivial') { if(app.trivial.init) app.trivial.init(); return; }
            if(room === 'contexto') { if (!app.isAuthenticatedUser) { alert('🔒 Acceso restringido: registra tu cuenta para jugar a Contexto.'); return; } app.showScreen('contextoScreen'); if(app.contexto.init) app.contexto.init(); return; }
            if(room === 'wordle') { if (!app.isAuthenticatedUser) { alert('🔒 Acceso restringido: registra tu cuenta para jugar a Wordle.'); return; } app.showScreen('wordleScreen'); if(app.wordle && app.wordle.init) app.wordle.init(); return; }
            if(room === 'sudoku') { if (!app.isAuthenticatedUser) { alert('🔒 Acceso restringido: registra tu cuenta para jugar al Sudoku.'); return; } app.showScreen('sudokuScreen'); if(app.sudoku.init) app.sudoku.init(); return; }
            if(room === 'feedback') { if(app.feedback.populateCats) app.feedback.populateCats(); return app.showScreen('feedbackScreen'); }
            if(room === 'darkstories') { app.showScreen('darkstoriesScreen'); if(app.darkstories.init) app.darkstories.init(); return; }
            if(room === 'beber') { app.showScreen('beberScreen'); if(app.beber.init) app.beber.init(); return; }
            if(room === 'analytics') { app.showScreen('analyticsScreen'); if(app.analytics.init) app.analytics.init(); return; }
            if(room === 'points') { app.showScreen('pointsScreen'); if(app.points && app.points.init) app.points.init(); return; }
            if(room === 'torneos') { app.showScreen('torneosLobby'); if(app.torneos && app.torneos.init) app.torneos.init(); return; }
            
            // ---> AQUÍ ESTÁ EL ENRUTAMIENTO DIRECTO A LA TIER LIST
            if(room === 'tierlist') { 
                app.showScreen('tierlistScreen'); 
                if(app.tierlist && app.tierlist.init) app.tierlist.init(); 
                return; 
            }
            
            if (room === 'fiesta') {
                 const name = app.myPlayerName || "Fiestero";
                 const uniqueRoomId = 'FIESTA-MAIN'; 
                 socket.emit('joinRoom', { name, room: 'fiesta', roomId: uniqueRoomId, uuid: window.arcadeUUID }); 
                 return;
            }

            if(room === 'consejo') { 
                const autoName = app.myPlayerName || "Sabio";
                const autoRoomId = 'CONSEJO-' + Math.floor(Math.random() * 10000);
                socket.emit('joinRoom', { name: autoName, room: 'consejo', roomId: autoRoomId, uuid: window.arcadeUUID });
                return; 
            }
        }
        
        // 2. JUEGOS NORMALES (Piden crear o unirse a una sala)

        if (
            room === 'guerra7' &&
            app.currentRoom === 'guerra7' &&
            app.myPlayerId &&
            app.currentRoomId
        ) {
            app.showScreen('guerra7Screen');
            app.guerra7Campaign?.init?.();
            return;
        }

        const savedId = localStorage.getItem(room + '_playerId');
        const savedRoomId = localStorage.getItem(room + '_roomId');
        const resumeToken = localStorage.getItem(room + '_resumeToken');
        
        if (savedId && savedRoomId) {
            app.myPlayerId = savedId;
            app.currentRoom = room;
            app.currentRoomId = savedRoomId;
            socket.emit('rejoin', { savedId, savedRoom: room, savedRoomId, uuid: window.arcadeUUID, resumeToken });
        } 
        else {
            app.currentRoom = room;
            socket.emit('requestHubRooms'); 
            app.renderLoginScreen(room);
        }
    },

    renderLoginScreen: (room) => {
        const titleEl = document.getElementById('loginTitle');
        const emoji = (room && ROOM_EMOJIS[room]) ? ROOM_EMOJIS[room] : "👤";
        const DISPLAY_NAMES = { subastax: "SUBASTAX", axf: "A-X-F", unanimix: "UNANIMIX", perfilia: "PERFILIA", guerra7: "Guerra 7", impostor: "El Impostor", elmas: "El MÁS...", tabu: "Tabú", anecdotas: "Anécdotas", cifrasyletras: "Cifras y Letras", pinturilloImp: "Falso Artista" };
        const roomName = room ? (DISPLAY_NAMES[room] || (room.charAt(0).toUpperCase() + room.slice(1))) : "Perfil";
        
        if(titleEl) {
            titleEl.innerText = `${roomName} ${emoji}`;
            if (room) titleEl.dataset.game = room;
            else delete titleEl.dataset.game;
        }
        
        const rulesDiv = document.getElementById('loginRulesArea');
        const rulesText = document.getElementById('loginRulesText');

        // Guerra 7: libro de tropas antes de entrar en la sala.
        document.getElementById('loginTroopBook')?.classList.toggle('hidden', room !== 'guerra7');
        
        if (rulesDiv && rulesText) {
            if (room && GAME_RULES[room]) {
                rulesText.innerText = GAME_RULES[room];
                rulesDiv.classList.remove('hidden');
            } else {
                rulesDiv.classList.add('hidden');
            }
        }
        
        const nameEntry = document.getElementById('nameEntryArea');
        const roomSelect = document.getElementById('roomSelectionArea');
        const nameDisplay = document.getElementById('displayName');

        if (app.myPlayerName) {
            nameEntry.classList.add('hidden');
            roomSelect.classList.remove('hidden');
            if(nameDisplay) nameDisplay.innerText = app.myPlayerName;
        } else {
            nameEntry.classList.remove('hidden');
            roomSelect.classList.add('hidden');
            setTimeout(() => document.getElementById('username')?.focus(), 100);
        }

        if (roomSelect) {
            const rank = app.getUserRank();
            let rankBar = document.getElementById('loginRankBanner');
            if (!rankBar) {
                rankBar = document.createElement('div');
                rankBar.id = 'loginRankBanner';
                rankBar.style.cssText = 'margin: 10px 0 14px 0; padding: 10px 12px; border-radius: 10px; background: rgba(15, 23, 42, 0.72); border: 1px solid rgba(255,255,255,0.14); text-align: left; font-size: 0.85em;';
                roomSelect.insertBefore(rankBar, roomSelect.firstChild);
            }
            const safeMyName = window.escapeHtml(app.myPlayerName || '');
            const avatarPreview = (window.UserAvatar && app.myPlayerName) ? window.UserAvatar.render(app.myPlayerName, 26) : '';
            rankBar.innerHTML = app.isAuthenticatedUser
                ? `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                        <div style="display:flex; align-items:center; gap:8px;">
                            ${avatarPreview}
                            <div>
                                <div style="font-weight:bold; color:${rank.color};">${rank.badge}</div>
                                <div style="font-size:0.82em; color:#cbd5e1;">Cuenta verificada · Salas ilimitadas</div>
                            </div>
                        </div>
                        <button type="button" data-player="${safeMyName}" onclick="window.UserAvatar && window.UserAvatar.openEditor(this.dataset.player)" style="width:auto; margin:0; padding:6px 10px; font-size:0.8em; background:#8e44ad; color:#fff;">🧑 Mi Monigote</button>
                   </div>`
                : `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                        <div>
                            <div style="font-weight:bold; color:${rank.color};">${rank.badge}</div>
                            <div style="font-size:0.82em; color:#cbd5e1;">Límite base: <strong>1 sala activa</strong>. Registra tu nombre para salas ilimitadas y personalizar tu monigote.</div>
                        </div>
                        <button type="button" onclick="app.auth.openRegister()" style="width:auto; margin:0; padding:6px 10px; font-size:0.8em; background:#3498db; color:#fff;">📝 Registrarme</button>
                   </div>`;
        }

        app.showScreen('loginScreen');
    },

    editName: () => {
        const oldTok = localStorage.getItem('arcade_session_token');
        if (oldTok) socket.emit('logoutSession', oldTok);
        localStorage.removeItem('arcade_session_token');
        app.sessionToken = null;
        localStorage.removeItem('global_username');
        const uInp = document.getElementById('username');
        if (uInp) uInp.value = '';
        app.myPlayerName = null;
        app.isAuthenticatedUser = false;
        app.renderLoginScreen(app.currentRoom);
    },

    saveNameAndContinue: () => {
        const nameInput = document.getElementById('username');
        let name = nameInput.value.trim().toLowerCase();
        
        if (!name) return alert('¡Ponte un nombre!');
        if (name !== 'administrador m' && !/^[a-z0-9]+$/.test(name)) {
            return alert('El nombre solo puede contener letras minúsculas y números (sin espacios).');
        }

        socket.emit('checkAuthRequirement', name, (res) => {
            const finalizeLogin = () => {
                localStorage.setItem('global_username', name);
                app.myPlayerName = name; 
                socket.emit('registerVisit', name);
                app.currentRoom = null;
                app.pendingRoomId = null;
                app.showScreen('hubScreen'); 
            };

            if (res.needsPassword) {
                app.showPasswordModal(name, finalizeLogin);
            } else {
                app.isAuthenticatedUser = false;
                finalizeLogin();
            }
        });
    },

    joinGame: (roomIdOverride = null) => {
        const targetId = roomIdOverride || app.pendingRoomId || null;
        app.pendingRoomId = null; 

        const nameEntryArea = document.getElementById('nameEntryArea');
        const nameEntryVisible = nameEntryArea && !nameEntryArea.classList.contains('hidden');
        const nameInput = document.getElementById('username');
        let name = "";

        if (app.myPlayerName && !nameEntryVisible) {
            name = app.myPlayerName.trim().toLowerCase();
        } else if (nameInput && nameInput.value.trim().length > 0) {
            name = nameInput.value.trim().toLowerCase();
        } else if (app.myPlayerName) {
            name = app.myPlayerName.trim().toLowerCase();
        }

        if (!name) return alert('¡Ponte un nombre!');
        if (name !== 'administrador m' && !/^[a-z0-9]+$/.test(name)) {
            return alert('El nombre solo puede contener letras minúsculas y números (sin espacios).');
        }

        const finalizeJoin = () => {
            localStorage.setItem('global_username', name);
            app.myPlayerName = name; 
            socket.emit('registerVisit', name);
            if (app.currentRoom) {
                socket.emit('joinRoom', { name, room: app.currentRoom, roomId: targetId, uuid: window.arcadeUUID });
            } else {
                app.showScreen('hubScreen');
            }
        };

        if (app.myPlayerName === name && app.isAuthenticatedUser) {
            finalizeJoin();
        } else {
            socket.emit('checkAuthRequirement', name, (res) => {
                if (res.needsPassword) {
                    app.showPasswordModal(name, finalizeJoin);
                } else {
                    app.isAuthenticatedUser = false;
                    finalizeJoin();
                }
            });
        }
    },

    deleteAnalyticsRecord: (name, type) => {
        const msg = type === 'last' 
            ? `¿Seguro que quieres borrar el ÚLTIMO acceso registrado de "${name}"?`
            : `🚨 ATENCIÓN: ¿Seguro que quieres borrar TODOS los registros históricos de "${name}"? Esto no se puede deshacer.`;
        
        if (confirm(msg)) {
            socket.emit('analytics_deleteRecord', {
                admin: app.myPlayerName,
                name: name,
                type: type
            });
        }
    },

    openProfile: () => {
        if (!app.myPlayerName) {
            app.renderLoginScreen(null);
            return;
        }
        app.renderProfileScreen();
        app.showScreen('profileScreen');
    },

    handleLockedVisa: (areaName, reasonText) => {
        alert(`🔒 ${areaName}: ${reasonText}`);
    },

    renderProfileScreen: () => {
        let screen = document.getElementById('profileScreen');
        if (!screen) {
            screen = document.createElement('div');
            screen.id = 'profileScreen';
            screen.className = 'hidden';
            const hub = document.getElementById('hubScreen');
            if (hub && hub.parentNode) {
                hub.parentNode.insertBefore(screen, hub.nextSibling);
            } else {
                document.body.appendChild(screen);
            }
        }

        const name = app.myPlayerName || 'Anónimo';
        const safeName = window.escapeHtml(name);
        const rank = app.getUserRank();
        const isVerified = app.isAuthenticatedUser === true;
        const hasMusAccess = app.canViewMus();
        const hasTierlistAccess = app.canViewTierlist();
        const isAdmin = rank.code === 'ADMIN';
        const isCompactMobile = typeof window !== 'undefined' && window.innerWidth < 460;
        const avatarHtml = window.UserAvatar ? window.UserAvatar.render(name, isCompactMobile ? 76 : 102) : '<div style="font-size:2.6em;">👤</div>';
        const cardClass = window.UserAvatar?.getProfileCardClass ? window.UserAvatar.getProfileCardClass(name) : '';
        const styledHolderName = window.UserAvatar?.renderName ? window.UserAvatar.renderName(name) : safeName;

        const rankShortLabels = {
            ADMIN: 'Super Admin',
            WHITELIST: 'Whitelist',
            HABITUAL: 'Habitual',
            REGISTERED: 'Registrado',
            ANONYMOUS: 'Invitado'
        };
        const rankShort = rankShortLabels[rank.code] || 'Invitado';

        const gamepadGoldSvg = `<svg width="26" height="20" viewBox="0 0 36 26" fill="none" stroke="#fbbf24" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="30" height="16" rx="8"/><path d="M10 10v6M7 13h6"/><circle cx="24" cy="11.5" r="1.2" fill="#fbbf24"/><circle cx="27.5" cy="14.5" r="1.2" fill="#fbbf24"/></svg>`;
        const laurelGamepadSvg = `<svg width="74" height="36" viewBox="0 0 92 44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M24 36C14 31 10 21 14 10M18 31C13 28 11 23 12 18M21 24C17 21 16 17 17 12"/>
            <path d="M68 36C78 31 82 21 78 10M74 31C79 28 81 23 80 18M71 24C75 21 76 17 75 12"/>
            <rect x="29" y="13" width="34" height="18" rx="9" stroke-width="2.3"/>
            <path d="M37 19v6M34 22h6"/>
            <circle cx="53" cy="20" r="1.3" fill="currentColor"/>
            <circle cx="57" cy="23.5" r="1.3" fill="currentColor"/>
        </svg>`;
        const unlockedPadlockSvg = `<svg width="17" height="19" viewBox="0 0 24 26" fill="none"><path d="M7 11V7a5 5 0 0 1 9.6-2" stroke="#16a34a" stroke-width="2.5" stroke-linecap="round"/><rect x="4" y="11" width="16" height="13" rx="3" fill="#16a34a"/><circle cx="12" cy="16.5" r="1.6" fill="#ffffff"/><path d="M12 18v2.5" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/></svg>`;
        const lockedPadlockSvg = `<svg width="17" height="19" viewBox="0 0 24 26" fill="none"><path d="M7 11V7a5 5 0 0 1 10 0v4" stroke="#dc2626" stroke-width="2.5" stroke-linecap="round"/><rect x="4" y="11" width="16" height="13" rx="3" fill="#dc2626"/><circle cx="12" cy="16.5" r="1.6" fill="#ffffff"/><path d="M12 18v2.5" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/></svg>`;

        const baseVisas = [
            {
                title: 'Salas',
                sub: isVerified ? 'Salas ilimitadas' : 'Máx. 1 sala activa',
                theme: 'blue',
                unlocked: true,
                icon: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="16.5" cy="9" r="2.5"/><path d="M16 14c2.5 0 4.5 1.6 4.5 4.2"/></svg>`,
                onclick: "app.goBackToHub(false)"
            },
            {
                title: 'Sudoku del Día',
                sub: 'Reto diario (+20 &)',
                theme: 'amber',
                unlocked: true,
                icon: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>`,
                onclick: "app.selectRoom('sudoku')"
            },
            {
                title: 'Contexto Diario',
                sub: 'Palabra secreta',
                theme: 'mint',
                unlocked: true,
                icon: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9.5 4A3.5 3.5 0 0 0 6 7.5c0 .4.1.8.2 1.2A3.5 3.5 0 0 0 4 12a3.5 3.5 0 0 0 2.3 3.3c-.2.4-.3.8-.3 1.2A3.5 3.5 0 0 0 9.5 20H12V4H9.5z"/><path d="M14.5 4A3.5 3.5 0 0 1 18 7.5c0 .4-.1.8-.2 1.2A3.5 3.5 0 0 1 20 12a3.5 3.5 0 0 1-2.3 3.3c.2.4.3.8.3 1.2A3.5 3.5 0 0 1 14.5 20H12V4h2.5z"/></svg>`,
                onclick: "app.selectRoom('contexto')"
            },
            {
                title: 'Torneos',
                sub: isVerified ? 'Crear y competir' : 'Solo lectura / Unirse',
                theme: 'purple',
                unlocked: true,
                icon: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v5M8 19h8"/></svg>`,
                onclick: "app.selectRoom('torneos')"
            },
            {
                title: 'Liga FIFA',
                sub: app.canViewFifaStats() ? 'Estadísticas' : 'Requiere sello de fifero',
                theme: app.canViewFifaStats() ? 'sky' : 'red',
                unlocked: app.canViewFifaStats(),
                icon: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polygon points="12,8 15.5,10.5 14,14.8 10,14.8 8.5,10.5"/></svg>`,
                onclick: app.canViewFifaStats()
                    ? "app.selectRoom('fifa')"
                    : "app.handleLockedVisa('Liga FIFA', 'Las estadísticas de FIFA son solo para fiferos. El sello lo da el administrador.')"
            },
            {
                title: 'Mus',
                sub: hasMusAccess ? 'Partidas y ranking ELO' : 'Requiere sello de musero',
                theme: hasMusAccess ? 'emerald' : 'red',
                unlocked: hasMusAccess,
                icon: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="11" height="15" rx="2" transform="rotate(-8 4 4)"/><rect x="9" y="5" width="11" height="15" rx="2" transform="rotate(6 9 5)"/></svg>`,
                onclick: hasMusAccess
                    ? "app.selectRoom('mus')"
                    : "app.handleLockedVisa('Mus', 'Mus es solo para museros. El sello lo da el administrador.')"
            },
            {
                title: 'Tier List',
                sub: hasTierlistAccess ? 'Votación y rankings' : 'Requiere sello de tierlistero',
                theme: hasTierlistAccess ? 'amber' : 'red',
                unlocked: hasTierlistAccess,
                icon: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h12M4 18h8"/></svg>`,
                onclick: hasTierlistAccess
                    ? "app.selectRoom('tierlist')"
                    : "app.handleLockedVisa('Tier List', 'La Tier List es solo para tierlisteros. El sello lo da el administrador.')"
            }
        ];

        const guestVisas = [
            baseVisas[0],
            {
                title: 'Tienda Avatar',
                sub: 'Requiere cuenta',
                theme: 'red',
                unlocked: false,
                icon: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 7h12l-1 13H7L6 7z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/></svg>`,
                onclick: "app.auth.openRegister()"
            },
            baseVisas[5]
        ];

        // Mus y Tier List ya están en baseVisas (dependen de los sellos).
        const vipExtraVisas = [];

        const adminExtraVisas = [
            {
                title: 'Panel Admins',
                sub: 'Cuentas, whitelist y SQL',
                theme: 'amber',
                unlocked: true,
                icon: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l7 4v6c0 5-3.5 9-7 10-3.5-1-7-5-7-10V6l7-4z"/></svg>`,
                onclick: "app.auth.openAdminPanel()"
            },
            {
                title: 'Analítica y Logs',
                sub: 'Auditoría y registros',
                theme: 'sky',
                unlocked: true,
                icon: `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19h16M7 15V9M12 15V5M17 15v-3"/></svg>`,
                onclick: "app.selectRoom('analytics')"
            }
        ];

        const mrzClean = name.toUpperCase().replace(/[^A-Z0-9]/g, '<').padEnd(20, '<').slice(0, 20);

        let passportTierClass = 'tier-anonymous';
        let coverTitle = 'PASAPORTE PROVISIONAL';
        let coverSub = 'NIVEL 0 · INVITADO';
        let coverFooter = 'ACCESO BÁSICO';
        let pageTitle = '🪪 PERMISOS BÁSICOS';
        let pageTag = 'BÁSICO · LVL 0';
        let metaChipsHtml = '';
        let mrzHtml = '';
        let visas = guestVisas;
        // Sellos privados: solo los ve el titular del pasaporte.
        const TAG_LABELS = { musero: '🃏 Musero', fifero: '⚽ Fifero', tierlistero: '📊 Tierlistero' };
        const myTagLabels = (Array.isArray(app.myTags) ? app.myTags : []).map(tag => TAG_LABELS[tag]).filter(Boolean);
        const tagsStripHtml = myTagLabels.length
            ? `<div class="pp-meta-strip pp-tags-strip" title="Solo tú ves tus sellos">${myTagLabels.map(label => `<span>${window.escapeHtml(label)}</span>`).join('')}</div>`
            : '';
        let passportBannerHtml = `<div class="pp-access-banner is-guest">
            <div class="pp-banner-checks"><span>⚠️</span></div>
            <div><strong>Invitado:</strong> 1 sala activa. Regístrate gratis para tener más.</div>
        </div>`;

        if (rank.code === 'REGISTERED') {
            passportTierClass = 'tier-registered';
            coverTitle = 'PASAPORTE VERIFICADO';
            coverSub = 'NIVEL 1 · REGISTRADO';
            coverFooter = 'TITULAR OFICIAL';
            pageTitle = '🪪 PERMISOS DE ACCESO';
            pageTag = 'ESTÁNDAR · LVL 1';
            metaChipsHtml = `<div class="pp-meta-strip">
                <span>✔ CUENTA VERIFICADA</span>
                <span>✔ SALAS ILIMITADAS</span>
                <span>✔ TORNEOS</span>
            </div>`;
            visas = baseVisas;
            passportBannerHtml = `<div class="pp-access-banner">
                <div class="pp-banner-checks"><span>✅</span><span>✅</span></div>
                <div><strong>Registrado:</strong> salas ilimitadas, monigote y torneos.</div>
            </div>
            <div id="ppHabitualProgress" class="pp-habitual-progress"></div>`;
            setTimeout(() => app.fillHabitualProgress && app.fillHabitualProgress(), 0);
            mrzHtml = `<div class="pp-mrz-box">P&lt;ARCADE&lt;&lt;${mrzClean}&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</div>`;
        } else if (rank.code === 'HABITUAL') {
            passportTierClass = 'tier-registered tier-habitual';
            coverTitle = 'PASAPORTE HABITUAL';
            coverSub = 'NIVEL 2 · HABITUAL';
            coverFooter = 'VISITANTE DE CONFIANZA';
            pageTitle = '🎖️ PERMISOS DE HABITUAL';
            pageTag = 'HABITUAL · LVL 2';
            metaChipsHtml = `<div class="pp-meta-strip">
                <span>🎖️ HABITUAL</span>
                <span>✔ SALAS ILIMITADAS</span>
                <span>🪙 VENTAJAS DE RANGO</span>
            </div>`;
            visas = baseVisas;
            passportBannerHtml = `<div class="pp-access-banner">
                <div class="pp-banner-checks"><span>🎖️</span><span>✅</span></div>
                <div><strong>Habitual:</strong> todo lo de Registrado y más ventajas de rango (xarcoins, pistas y tienda).</div>
            </div>`;
            mrzHtml = `<div class="pp-mrz-box">P&lt;ARCHAB&lt;&lt;${mrzClean}&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</div>`;
        } else if (rank.code === 'WHITELIST') {
            passportTierClass = 'tier-whitelist';
            coverTitle = 'PASAPORTE VIP';
            coverSub = 'NIVEL 3 · WHITELIST';
            coverFooter = 'CREDENCIAL DIPLOMÁTICA';
            pageTitle = '⭐ VISADOS VIP Y ACCESOS';
            pageTag = 'VIP · LVL 3';
            metaChipsHtml = `<div class="pp-meta-strip is-vip">
                <span>⭐ WHITELIST ACTIVA</span>
                <span>🧪 JUEGOS EN BETA</span>
                <span>💎 COSMÉTICOS VIP</span>
            </div>`;
            visas = [...baseVisas, ...vipExtraVisas];
            passportBannerHtml = `<div class="pp-access-banner is-vip">
                <div class="pp-banner-checks"><span>⭐</span><span>✅</span></div>
                <div><strong>VIP:</strong> salas ilimitadas, juegos en beta, cosméticos VIP y las mejores ventajas de rango.</div>
            </div>`;
            mrzHtml = `<div class="pp-mrz-box is-vip">
                <div>P&lt;ARCVIP&lt;&lt;${mrzClean}&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</div>
                <div>WHITELIST&lt;&lt;BETA&lt;&lt;VIP&lt;&lt;VERIFIED&lt;&lt;03</div>
            </div>`;
        } else if (isAdmin) {
            passportTierClass = 'tier-admin';
            coverTitle = 'PASAPORTE SOBERANO';
            coverSub = 'NIVEL 4 · SUPER ADMIN';
            coverFooter = 'AUTORIDAD TOTAL';
            pageTitle = '👑 AUTORIDAD Y VISADOS';
            pageTag = 'ROOT · LVL 4';
            metaChipsHtml = `<div class="pp-meta-strip is-admin">
                <span>👑 SUPER ADMIN</span>
                <span>🛡️ GESTIÓN GLOBAL</span>
                <span>🗄️ BASE DE DATOS</span>
            </div>`;
            visas = [...baseVisas, ...vipExtraVisas, ...adminExtraVisas];
            passportBannerHtml = `<div class="pp-access-banner is-admin">
                <div class="pp-banner-checks"><span>👑</span><span>⚡</span></div>
                <div><strong>Super Admin:</strong> autoridad total del Arcade.</div>
            </div>`;
            mrzHtml = `<div class="pp-mrz-box is-admin">
                <div>P&lt;ARCADM&lt;&lt;${mrzClean}&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</div>
                <div>CLEARANCE&lt;&lt;LEVEL4&lt;&lt;OMNI&lt;&lt;AUTHORITY&lt;&lt;04</div>
            </div>`;
        }

        const storeBtnHtml = isVerified
            ? `<button type="button" data-player="${safeName}" onclick="window.UserAvatar && window.UserAvatar.openEditor(this.dataset.player)" class="dni-action-btn is-store">
                <span class="dni-action-left">
                    <span class="dni-action-ico">🛍️</span>
                    <span class="dni-action-txt">
                        <strong>Tienda de Personalización</strong>
                        <small>Monigote, carta, pronombres y estelas</small>
                    </span>
                </span>
                <span class="dni-action-arrow">➜</span>
               </button>`
            : `<button type="button" onclick="app.auth.openRegister()" class="dni-action-btn is-store">
                <span class="dni-action-left">
                    <span class="dni-action-ico">🛍️</span>
                    <span class="dni-action-txt">
                        <strong>Tienda de Personalización</strong>
                        <small>Requiere cuenta registrada</small>
                    </span>
                </span>
                <span class="dni-action-arrow">🔒</span>
               </button>`;

        const sessionBtnHtml = isVerified
            ? `<button type="button" onclick="app.logout()" class="dni-action-btn is-logout">
                <span class="dni-action-left">
                    <span class="dni-action-ico">🚪</span>
                    <span class="dni-action-txt">
                        <strong>Cerrar sesión</strong>
                        <small>Cambiar o salir de la cuenta actual</small>
                    </span>
                </span>
                <span class="dni-action-arrow">➜</span>
               </button>`
            : `<button type="button" onclick="app.auth.openRegister()" class="dni-action-btn is-register">
                <span class="dni-action-left">
                    <span class="dni-action-ico">📝</span>
                    <span class="dni-action-txt">
                        <strong>Registrar cuenta</strong>
                        <small>Desbloquea salas ilimitadas y tienda</small>
                    </span>
                </span>
                <span class="dni-action-arrow">➜</span>
               </button>
               <button type="button" onclick="app.logout()" class="dni-action-btn is-logout">
                <span class="dni-action-left">
                    <span class="dni-action-ico">🚪</span>
                    <span class="dni-action-txt">
                        <strong>Cerrar sesión</strong>
                        <small>Limpiar datos locales y salir de invitado</small>
                    </span>
                </span>
                <span class="dni-action-arrow">➜</span>
               </button>`;

        screen.innerHTML = `
            <style>
                #profileScreen, #profileScreen * {
                    box-sizing: border-box;
                }
                #profileScreen {
                    width: 100%;
                    max-width: 100vw;
                    overflow-x: hidden;
                    padding: 6px 10px 30px 10px;
                }
                #profileScreen .dni-wrap {
                    width: 100%;
                    max-width: 580px;
                    margin: 0 auto;
                }

                /* CABECERA CON LOGO CENTRADO */
                #profileScreen .dni-center-header {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    text-align: center;
                    margin: 2px auto 10px auto;
                    gap: 6px;
                }
                #profileScreen .dni-brand {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: 8px;
                    padding: 6px 14px;
                    border-radius: 14px;
                    background: rgba(15, 23, 42, 0.88);
                    border: 1px solid rgba(251, 191, 36, 0.35);
                }
                #profileScreen .dni-brand-text {
                    font-weight: 900;
                    color: #fbbf24 !important;
                    font-size: 1.02em;
                    line-height: 0.96;
                    letter-spacing: 0.5px;
                    text-align: left;
                }
                #profileScreen .dni-pill {
                    display: inline-block;
                    font-size: 0.68em;
                    font-weight: 900;
                    letter-spacing: 0.9px;
                    padding: 4px 12px;
                    border-radius: 999px;
                    background: rgba(15, 23, 42, 0.92);
                    border: 1.5px solid rgba(251, 191, 36, 0.65);
                    color: #fbbf24 !important;
                    white-space: nowrap;
                }

                /* VISTA PREVIA DE IDENTIDAD EN SALA */
                #profileScreen .dni-room-preview {
                    width: 100%;
                    margin-top: 10px;
                    box-sizing: border-box;
                }

                #profileScreen .dni-room-preview-label {
                    margin: 0 0 7px 2px;
                    color: #94a3b8 !important;
                    font-size: 0.62em;
                    font-weight: 900;
                    letter-spacing: 1px;
                    text-transform: uppercase;
                }

                #profileScreen .dni-room-preview-list {
                    list-style: none;
                    width: 100%;
                    margin: 0;
                    padding: 0;
                }

                #profileScreen .dni-room-preview-list > li {
                    background-color: var(--bg-card) !important;
                    margin-bottom: 10px !important;
                    padding: 12px 20px !important;
                    border-radius: var(--card-radius) !important;
                    display: flex !important;
                    justify-content: space-between !important;
                    align-items: center !important;
                    font-weight: var(--font-bold) !important;
                    border: var(--card-border-width) solid var(--border-input) !important;
                    color: var(--text-main) !important;
                    box-shadow: 0 3px 0 var(--border-input) !important;
                }

                #profileScreen .dni-room-preview-identity {
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    flex: 1 1 auto;
                    min-width: 0;
                    color: var(--text-main) !important;
                    font-weight: 900;
                    overflow-wrap: anywhere;
                }

                #profileScreen .dni-room-preview-identity svg,
                #profileScreen .dni-room-preview-identity img {
                    display: inline-block;
                    flex: 0 0 22px;
                    width: 22px !important;
                    height: 22px !important;
                    max-width: 22px !important;
                    max-height: 22px !important;
                    object-fit: contain;
                }


                /* TARJETA DNI */
                #profileScreen .dni-id-card {
                    width: 100%;
                    background: linear-gradient(135deg, #081426 0%, #0e2944 55%, #071222 100%) !important;
                    color: #f8fafc !important;
                    border: 2px solid #38bdf8 !important;
                    border-radius: 18px !important;
                    box-shadow: 0 0 20px rgba(56, 189, 248, 0.32), inset 0 0 22px rgba(14, 165, 233, 0.16) !important;
                    padding: 11px !important;
                    margin: 0 0 14px 0 !important;
                    text-align: left;
                    overflow: hidden;
                }
                #profileScreen .dni-id-grid {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    width: 100%;
                }
                #profileScreen .dni-avatar-box {
                    flex-shrink: 0;
                    background: rgba(6, 15, 28, 0.85) !important;
                    border-radius: 18px;
                    padding: 3px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                #profileScreen .dni-info-col {
                    flex: 1 1 0%;
                    min-width: 0;
                }
                #profileScreen .dni-holder-name {
                    font-size: 1.18em;
                    font-weight: 900;
                    color: #ffffff !important;
                    margin-bottom: 6px;
                    overflow-wrap: anywhere;
                    line-height: 1.15;
                }
                #profileScreen .dni-holder-name .ua-name-clasico {
                    color: #ffffff !important;
                }
                #profileScreen .dni-bio-box {
                    display: flex;
                    align-items: flex-start;
                    justify-content: space-between;
                    gap: 8px;
                    margin-bottom: 7px;
                    padding: 6px 9px;
                    border-radius: 10px;
                    background: rgba(6, 15, 29, 0.78) !important;
                    border: 1px solid rgba(56, 189, 248, 0.36);
                    color: #e2e8f0 !important;
                    font-size: 0.76em;
                    line-height: 1.3;
                }
                #profileScreen .dni-bio-text {
                    flex: 1 1 auto;
                    min-width: 0;
                    overflow-wrap: anywhere;
                    font-style: italic;
                }
                #profileScreen .dni-bio-text.is-empty {
                    color: #94a3b8 !important;
                }
                #profileScreen .dni-bio-edit-btn {
                    flex-shrink: 0;
                    width: auto !important;
                    margin: 0 !important;
                    padding: 3px 7px !important;
                    border-radius: 7px !important;
                    border: 1px solid rgba(56, 189, 248, 0.45) !important;
                    background: rgba(14, 165, 233, 0.16) !important;
                    color: #7dd3fc !important;
                    font-size: 0.88em !important;
                    font-weight: 800 !important;
                    cursor: pointer;
                    line-height: 1.1;
                }
                #profileScreen .dni-bio-editor {
                    margin-bottom: 7px;
                    padding: 7px;
                    border-radius: 10px;
                    background: rgba(6, 15, 29, 0.92) !important;
                    border: 1px solid #38bdf8;
                }
                #profileScreen .dni-bio-editor input {
                    width: 100%;
                    margin: 0 0 6px 0;
                    padding: 6px 8px;
                    border-radius: 7px;
                    border: 1px solid rgba(148, 163, 184, 0.4);
                    background: rgba(15, 23, 42, 0.95);
                    color: #f8fafc;
                    font-size: 0.78em;
                }
                #profileScreen .dni-bio-editor-actions {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 6px;
                }
                #profileScreen .dni-bio-editor-actions button {
                    width: auto !important;
                    margin: 0 !important;
                    padding: 4px 10px !important;
                    border-radius: 7px !important;
                    font-size: 0.72em !important;
                    font-weight: 800 !important;
                    cursor: pointer;
                }
                #profileScreen .dni-rows-box {
                    width: 100%;
                    border: 1px solid rgba(56, 189, 248, 0.42);
                    border-radius: 11px;
                    background: rgba(6, 15, 29, 0.82) !important;
                    overflow: hidden;
                }
                #profileScreen .dni-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 6px;
                    padding: 5px 8px;
                    font-size: 0.72em;
                    border-bottom: 1px solid rgba(56, 189, 248, 0.22);
                    color: #cbd5e1 !important;
                }
                #profileScreen .dni-row:last-child {
                    border-bottom: none;
                }
                #profileScreen .dni-row-lbl {
                    display: inline-flex;
                    align-items: center;
                    gap: 4px;
                    min-width: 0;
                    flex-shrink: 1;
                    line-height: 1.15;
                    color: #cbd5e1 !important;
                }
                #profileScreen .dni-row strong {
                    text-align: right;
                    font-weight: 800;
                    min-width: 0;
                    flex-shrink: 0;
                    max-width: 56%;
                    overflow-wrap: anywhere;
                    line-height: 1.15;
                }

                /* PASAPORTE DE ACCESO POR RANGO */
                #profileScreen .passport-book {
                    width: 100%;
                    display: flex;
                    flex-direction: column;
                    border-radius: 18px;
                    overflow: hidden;
                    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.45);
                    border: 2px solid #b89535;
                    margin-bottom: 14px;
                    position: relative;
                }
                #profileScreen .passport-book.tier-anonymous {
                    border-color: #64748b;
                    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.3);
                }
                #profileScreen .passport-book.tier-habitual {
                    border-color: #a78bfa;
                    box-shadow: 0 12px 30px rgba(124, 58, 237, 0.3);
                }
                #profileScreen .passport-book.tier-habitual .passport-corner { border-color: #c4b5fd; }
                #profileScreen .passport-book.tier-habitual .passport-cover {
                    background: linear-gradient(160deg, #1e1b4b 0%, #4c1d95 55%, #1e1b4b 100%) !important;
                    color: #c4b5fd !important;
                }
                #profileScreen .passport-book.tier-whitelist {
                    border-color: #2dd4bf;
                    box-shadow: 0 14px 34px rgba(13, 148, 136, 0.35);
                }
                #profileScreen .passport-book.tier-admin {
                    border-color: #facc15;
                    box-shadow: 0 14px 38px rgba(234, 179, 8, 0.38);
                }
                @media (min-width: 560px) {
                    #profileScreen .passport-book {
                        flex-direction: row;
                    }
                }
                #profileScreen .passport-corner {
                    position: absolute;
                    width: 16px;
                    height: 16px;
                    border: 2.5px solid #e5c16c;
                    pointer-events: none;
                    z-index: 4;
                }
                #profileScreen .passport-book.tier-anonymous .passport-corner { border-color: #94a3b8; }
                #profileScreen .passport-book.tier-whitelist .passport-corner { border-color: #5eead4; }
                #profileScreen .passport-book.tier-admin .passport-corner { border-color: #fde047; }
                #profileScreen .passport-corner.tl { top: 4px; left: 4px; border-right: 0; border-bottom: 0; border-top-left-radius: 10px; }
                #profileScreen .passport-corner.tr { top: 4px; right: 4px; border-left: 0; border-bottom: 0; border-top-right-radius: 10px; }
                #profileScreen .passport-corner.bl { bottom: 4px; left: 4px; border-right: 0; border-top: 0; border-bottom-left-radius: 10px; }
                #profileScreen .passport-corner.br { bottom: 4px; right: 4px; border-left: 0; border-top: 0; border-bottom-right-radius: 10px; }

                #profileScreen .passport-cover {
                    background: linear-gradient(160deg, #0d2140 0%, #163563 52%, #0a182e 100%) !important;
                    color: #f3d078 !important;
                    padding: 12px 12px;
                    position: relative;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: space-between;
                    text-align: center;
                    border-bottom: 3px solid #07101f;
                }
                #profileScreen .passport-book.tier-anonymous .passport-cover {
                    background: linear-gradient(160deg, #1e293b 0%, #334155 55%, #0f172a 100%) !important;
                    color: #cbd5e1 !important;
                }
                #profileScreen .passport-book.tier-whitelist .passport-cover {
                    background: linear-gradient(160deg, #062c30 0%, #0f4c5c 52%, #042f2e 100%) !important;
                    color: #5eead4 !important;
                }
                #profileScreen .passport-book.tier-admin .passport-cover {
                    background: linear-gradient(160deg, #1e1035 0%, #3b0764 50%, #0f172a 100%) !important;
                    color: #fde047 !important;
                }
                @media (min-width: 560px) {
                    #profileScreen .passport-cover {
                        flex: 0 0 33%;
                        border-bottom: none;
                        border-right: 4px solid #07101f;
                        box-shadow: inset -8px 0 14px rgba(0, 0, 0, 0.45);
                    }
                }
                #profileScreen .passport-cover::before {
                    content: '';
                    position: absolute;
                    inset: 6px;
                    border: 1px dashed currentColor;
                    opacity: 0.42;
                    border-radius: 12px;
                    pointer-events: none;
                }
                #profileScreen .passport-cover-title {
                    font-family: 'Cinzel', serif;
                    font-weight: 900;
                    font-size: 0.92em;
                    letter-spacing: 0.8px;
                    line-height: 1.15;
                    color: inherit !important;
                    margin: 2px 0;
                }
                #profileScreen .passport-cover-sub {
                    font-size: 0.65em;
                    font-weight: 800;
                    letter-spacing: 1.3px;
                    color: inherit !important;
                    opacity: 0.92;
                }

                #profileScreen .passport-page {
                    flex: 1 1 auto;
                    min-width: 0;
                    background: linear-gradient(180deg, #0f172a 0%, #162033 100%) !important;
                    color: #f1f5f9 !important;
                    padding: 12px 10px 14px 10px;
                    position: relative;
                    text-align: left;
                    overflow: hidden;
                }
                body.light-mode #profileScreen .passport-page,
                [data-theme="light"] #profileScreen .passport-page {
                    background: linear-gradient(180deg, #f8f3e6 0%, #efe5cf 100%) !important;
                    color: #0f172a !important;
                }
                #profileScreen .passport-page-head {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 6px;
                    padding-bottom: 7px;
                    margin-bottom: 8px;
                    border-bottom: 1.5px solid rgba(148, 163, 184, 0.28);
                }
                body.light-mode #profileScreen .passport-page-head,
                [data-theme="light"] #profileScreen .passport-page-head {
                    border-bottom-color: rgba(15, 23, 42, 0.16);
                }
                #profileScreen .passport-page-title {
                    display: inline-flex;
                    align-items: center;
                    gap: 6px;
                    font-weight: 900;
                    font-size: 0.82em;
                    color: #f8fafc !important;
                    letter-spacing: 0.3px;
                }
                body.light-mode #profileScreen .passport-page-title,
                [data-theme="light"] #profileScreen .passport-page-title {
                    color: #0f172a !important;
                }
                #profileScreen .passport-page-tag {
                    font-size: 0.66em;
                    font-weight: 800;
                    color: #94a3b8 !important;
                    letter-spacing: 0.8px;
                    flex-shrink: 0;
                }
                body.light-mode #profileScreen .passport-page-tag,
                [data-theme="light"] #profileScreen .passport-page-tag {
                    color: #475569 !important;
                }

                #profileScreen .pp-meta-strip {
                    display: flex;
                    flex-wrap: wrap;
                    gap: 5px;
                    margin-bottom: 8px;
                }
                #profileScreen .pp-meta-strip span {
                    font-size: 0.62em;
                    font-weight: 800;
                    padding: 2px 7px;
                    border-radius: 999px;
                    background: rgba(34, 197, 94, 0.18);
                    border: 1px solid rgba(34, 197, 94, 0.45);
                    color: #86efac;
                }
                #profileScreen .pp-meta-strip.is-vip span {
                    background: rgba(20, 184, 166, 0.2);
                    border-color: rgba(45, 212, 191, 0.55);
                    color: #5eead4;
                }
                #profileScreen .pp-meta-strip.is-admin span {
                    background: rgba(234, 179, 8, 0.2);
                    border-color: rgba(250, 204, 21, 0.6);
                    color: #fde047;
                }
                body.light-mode #profileScreen .pp-meta-strip span,
                [data-theme="light"] #profileScreen .pp-meta-strip span {
                    color: #0f172a;
                }

                #profileScreen .pp-access-banner {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    padding: 8px 9px;
                    border-radius: 11px;
                    background: rgba(20, 83, 45, 0.55) !important;
                    border: 1.5px solid #22c55e !important;
                    color: #dcfce7 !important;
                    font-size: 0.74em;
                    line-height: 1.3;
                    margin-bottom: 10px;
                    width: 100%;
                }
                #profileScreen .pp-access-banner.is-guest {
                    background: rgba(120, 53, 15, 0.55) !important;
                    border-color: #f59e0b !important;
                    color: #fef3c7 !important;
                }
                #profileScreen .pp-access-banner.is-vip {
                    background: rgba(15, 118, 110, 0.45) !important;
                    border-color: #2dd4bf !important;
                    color: #ccfbf1 !important;
                }
                #profileScreen .pp-access-banner.is-admin {
                    background: rgba(113, 63, 18, 0.52) !important;
                    border-color: #facc15 !important;
                    color: #fef9c3 !important;
                }
                body.light-mode #profileScreen .pp-access-banner,
                [data-theme="light"] #profileScreen .pp-access-banner {
                    background: #dcfce7 !important;
                    color: #14532d !important;
                }
                body.light-mode #profileScreen .pp-access-banner.is-guest,
                [data-theme="light"] #profileScreen .pp-access-banner.is-guest {
                    background: #fef3c7 !important;
                    color: #78350f !important;
                }
                body.light-mode #profileScreen .pp-access-banner.is-vip,
                [data-theme="light"] #profileScreen .pp-access-banner.is-vip {
                    background: #ccfbf1 !important;
                    color: #134e4a !important;
                }
                body.light-mode #profileScreen .pp-access-banner.is-admin,
                [data-theme="light"] #profileScreen .pp-access-banner.is-admin {
                    background: #fef9c3 !important;
                    color: #713f12 !important;
                }
                #profileScreen .pp-banner-checks {
                    display: inline-flex;
                    gap: 2px;
                    flex-shrink: 0;
                    font-size: 1em;
                }

                #profileScreen .pp-visas-grid {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 7px;
                    width: 100%;
                    position: relative;
                    z-index: 2;
                }
                #profileScreen .pp-stamp {
                    width: 100% !important;
                    min-width: 0 !important;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 4px;
                    margin: 0 !important;
                    padding: 7px 6px !important;
                    border-radius: 10px !important;
                    border-width: 1.5px !important;
                    border-style: dashed !important;
                    text-align: left !important;
                    cursor: pointer;
                    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22) !important;
                    transition: transform 0.12s ease;
                }
                #profileScreen .pp-stamp:active {
                    transform: scale(0.98);
                }
                #profileScreen .pp-stamp-blue { background: rgba(30, 58, 138, 0.42) !important; border-color: #60a5fa !important; color: #eff6ff !important; }
                #profileScreen .pp-stamp-amber { background: rgba(113, 63, 18, 0.42) !important; border-color: #facc15 !important; color: #fefce8 !important; }
                #profileScreen .pp-stamp-mint { background: rgba(6, 78, 59, 0.42) !important; border-color: #34d399 !important; color: #ecfdf5 !important; }
                #profileScreen .pp-stamp-purple { background: rgba(76, 29, 149, 0.42) !important; border-color: #a78bfa !important; color: #f5f3ff !important; }
                #profileScreen .pp-stamp-sky { background: rgba(12, 74, 110, 0.42) !important; border-color: #38bdf8 !important; color: #f0f9ff !important; }
                #profileScreen .pp-stamp-emerald { background: rgba(6, 78, 59, 0.48) !important; border-color: #10b981 !important; color: #ecfdf5 !important; }
                #profileScreen .pp-stamp-red { background: rgba(127, 29, 29, 0.48) !important; border-color: #f87171 !important; color: #fee2e2 !important; }

                body.light-mode #profileScreen .pp-stamp-blue,
                [data-theme="light"] #profileScreen .pp-stamp-blue { background: #eff6ff !important; border-color: #3b82f6 !important; color: #0f172a !important; }
                body.light-mode #profileScreen .pp-stamp-amber,
                [data-theme="light"] #profileScreen .pp-stamp-amber { background: #fefce8 !important; border-color: #ca8a04 !important; color: #0f172a !important; }
                body.light-mode #profileScreen .pp-stamp-mint,
                [data-theme="light"] #profileScreen .pp-stamp-mint { background: #ecfdf5 !important; border-color: #10b981 !important; color: #0f172a !important; }
                body.light-mode #profileScreen .pp-stamp-purple,
                [data-theme="light"] #profileScreen .pp-stamp-purple { background: #f5f3ff !important; border-color: #8b5cf6 !important; color: #0f172a !important; }
                body.light-mode #profileScreen .pp-stamp-sky,
                [data-theme="light"] #profileScreen .pp-stamp-sky { background: #f0f9ff !important; border-color: #0284c7 !important; color: #0f172a !important; }
                body.light-mode #profileScreen .pp-stamp-emerald,
                [data-theme="light"] #profileScreen .pp-stamp-emerald { background: #ecfdf5 !important; border-color: #059669 !important; color: #0f172a !important; }
                body.light-mode #profileScreen .pp-stamp-red,
                [data-theme="light"] #profileScreen .pp-stamp-red { background: #fef2f2 !important; border-color: #dc2626 !important; color: #7f1d1d !important; }

                #profileScreen .pp-stamp-left {
                    display: flex;
                    align-items: center;
                    gap: 5px;
                    min-width: 0;
                    flex: 1 1 0%;
                }
                #profileScreen .pp-stamp-icon {
                    flex-shrink: 0;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                #profileScreen .pp-stamp-text {
                    min-width: 0;
                    flex: 1 1 0%;
                }
                #profileScreen .pp-stamp-title {
                    font-size: 0.71em;
                    font-weight: 900;
                    line-height: 1.15;
                    color: inherit !important;
                    overflow-wrap: break-word;
                }
                #profileScreen .pp-stamp-sub {
                    font-size: 0.62em;
                    font-weight: 600;
                    opacity: 0.84;
                    line-height: 1.15;
                    margin-top: 2px;
                    color: inherit !important;
                    overflow-wrap: break-word;
                }
                #profileScreen .pp-stamp-lock {
                    flex-shrink: 0;
                    padding-left: 4px;
                    border-left: 1px dashed rgba(148, 163, 184, 0.35);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                body.light-mode #profileScreen .pp-stamp-lock,
                [data-theme="light"] #profileScreen .pp-stamp-lock {
                    border-left-color: rgba(15, 23, 42, 0.24);
                }
                #profileScreen .pp-mrz-box {
                    margin-top: 9px;
                    padding: 6px 8px;
                    border-radius: 8px;
                    background: rgba(2, 6, 23, 0.55);
                    border: 1px solid rgba(148, 163, 184, 0.25);
                    font-family: monospace;
                    font-size: 0.62em;
                    letter-spacing: 0.9px;
                    color: #94a3b8;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    position: relative;
                    z-index: 2;
                }
                #profileScreen .pp-mrz-box.is-vip {
                    border-color: rgba(45, 212, 191, 0.4);
                    color: #5eead4;
                }
                #profileScreen .pp-mrz-box.is-admin {
                    border-color: rgba(250, 204, 21, 0.45);
                    color: #fde047;
                }
                body.light-mode #profileScreen .pp-mrz-box,
                [data-theme="light"] #profileScreen .pp-mrz-box {
                    background: rgba(15, 23, 42, 0.08);
                    color: #334155;
                }
                #profileScreen .passport-watermark {
                    position: absolute;
                    right: 8px;
                    bottom: 4px;
                    opacity: 0.16;
                    pointer-events: none;
                    z-index: 1;
                }

                /* PASAPORTE RESUMIDO: sin portada, MRZ ni subtítulos; visados en chips */
                #profileScreen .passport-book.is-summary {
                    flex-direction: column !important;
                    border-radius: 16px;
                    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.3);
                }
                #profileScreen .passport-book.is-summary .passport-page {
                    padding: 10px 10px 11px 10px;
                }
                #profileScreen .passport-book.is-summary .pp-access-banner {
                    padding: 6px 9px;
                    margin-bottom: 8px;
                }
                #profileScreen .passport-book.is-summary .pp-visas-grid {
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                    gap: 5px;
                }
                #profileScreen .passport-book.is-summary .pp-stamp {
                    gap: 4px;
                    padding: 5px 5px !important;
                    border-radius: 8px !important;
                    box-shadow: none !important;
                }
                #profileScreen .passport-book.is-summary .pp-stamp-icon svg {
                    width: 15px;
                    height: 15px;
                }
                #profileScreen .passport-book.is-summary .pp-stamp-title {
                    flex: 1 1 0%;
                    min-width: 0;
                    font-size: 0.64em;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                #profileScreen .passport-book.is-summary .pp-stamp-lock {
                    padding-left: 0;
                    border-left: 0;
                }
                #profileScreen .passport-book.is-summary .pp-stamp-lock svg {
                    width: 12px;
                    height: 14px;
                }

                #profileScreen .dni-purchases-card {
                    width: 100%;
                    margin: 0 auto 14px auto !important;
                    padding: 13px !important;
                    border-radius: 16px !important;
                    border: 1.5px solid rgba(251, 191, 36, 0.45) !important;
                    background: linear-gradient(180deg, rgba(15, 23, 42, 0.92), rgba(15, 23, 42, 0.82)) !important;
                    color: #f8fafc !important;
                    text-align: left;
                }
                body.light-mode #profileScreen .dni-purchases-card,
                [data-theme="light"] #profileScreen .dni-purchases-card {
                    background: rgba(255, 255, 255, 0.92) !important;
                    color: #0f172a !important;
                    border-color: rgba(180, 135, 35, 0.45) !important;
                }
                #profileScreen .dni-actions-box {
                    display: flex;
                    flex-direction: column;
                    gap: 8px;
                    width: 100%;
                }
                #profileScreen .dni-action-btn {
                    width: 100% !important;
                    margin: 0 !important;
                    padding: 10px 12px !important;
                    border-radius: 13px !important;
                    border-width: 1.5px !important;
                    border-style: dashed !important;
                    display: flex !important;
                    align-items: center !important;
                    justify-content: space-between !important;
                    gap: 10px !important;
                    text-align: left !important;
                    cursor: pointer;
                    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.18) !important;
                    transition: transform 0.12s ease;
                }
                #profileScreen .dni-action-btn:active {
                    transform: scale(0.99);
                }
                #profileScreen .dni-action-btn.is-store {
                    background: rgba(88, 28, 135, 0.42) !important;
                    border-color: #c084fc !important;
                    color: #faf5ff !important;
                }
                #profileScreen .dni-action-btn.is-settings {
                    background: rgba(51, 65, 85, 0.5) !important;
                    border-color: #94a3b8 !important;
                    color: #f8fafc !important;
                }
                body.light-mode #profileScreen .dni-action-btn.is-settings,
                [data-theme="light"] #profileScreen .dni-action-btn.is-settings {
                    background: #f1f5f9 !important;
                    border-color: #64748b !important;
                    color: #0f172a !important;
                }
                #profileScreen .dni-action-btn.is-rename {
                    background: rgba(30, 58, 138, 0.42) !important;
                    border-color: #60a5fa !important;
                    color: #eff6ff !important;
                }
                #profileScreen .dni-action-btn.is-logout {
                    background: rgba(127, 29, 29, 0.42) !important;
                    border-color: #f87171 !important;
                    color: #fef2f2 !important;
                }
                #profileScreen .dni-action-btn.is-register {
                    background: rgba(6, 78, 59, 0.45) !important;
                    border-color: #34d399 !important;
                    color: #ecfdf5 !important;
                }
                body.light-mode #profileScreen .dni-action-btn.is-store,
                [data-theme="light"] #profileScreen .dni-action-btn.is-store {
                    background: #f3e8ff !important;
                    border-color: #9333ea !important;
                    color: #3b0764 !important;
                }
                body.light-mode #profileScreen .dni-action-btn.is-rename,
                [data-theme="light"] #profileScreen .dni-action-btn.is-rename {
                    background: #eff6ff !important;
                    border-color: #2563eb !important;
                    color: #1e3a8a !important;
                }
                body.light-mode #profileScreen .dni-action-btn.is-logout,
                [data-theme="light"] #profileScreen .dni-action-btn.is-logout {
                    background: #fef2f2 !important;
                    border-color: #dc2626 !important;
                    color: #7f1d1d !important;
                }
                body.light-mode #profileScreen .dni-action-btn.is-register,
                [data-theme="light"] #profileScreen .dni-action-btn.is-register {
                    background: #ecfdf5 !important;
                    border-color: #059669 !important;
                    color: #064e3b !important;
                }
                #profileScreen .dni-action-left {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    min-width: 0;
                }
                #profileScreen .dni-action-ico {
                    font-size: 1.3em;
                    flex-shrink: 0;
                }
                #profileScreen .dni-action-txt {
                    display: flex;
                    flex-direction: column;
                    min-width: 0;
                }
                #profileScreen .dni-action-txt strong {
                    font-size: 0.86em;
                    font-weight: 900;
                    color: inherit !important;
                    line-height: 1.15;
                }
                #profileScreen .dni-action-txt small {
                    font-size: 0.72em;
                    opacity: 0.8;
                    color: inherit !important;
                    line-height: 1.15;
                    margin-top: 2px;
                }
                #profileScreen .dni-action-arrow {
                    font-size: 1em;
                    font-weight: 900;
                    opacity: 0.85;
                    flex-shrink: 0;
                    padding-left: 8px;
                    border-left: 1px dashed currentColor;
                }
            </style>

            <div class="dni-wrap">
                <div class="dni-center-header">
                    <div class="dni-brand">
                        ${gamepadGoldSvg}
                        <div class="dni-brand-text">XARLIE'S<br>ARCADE</div>
                    </div>
                    <span class="dni-pill">ARCADE ID · PERFIL DE USUARIO</span>
                </div>

                <div class="card dni-id-card ua-profile-card ${cardClass}">
                    <div class="dni-id-grid">
                        <div class="dni-avatar-box">
                            ${avatarHtml}
                        </div>
                        <div class="dni-info-col">
                            <div class="dni-holder-name">${styledHolderName}</div>
                            <div class="dni-bio-box" id="dniBioBox">
                                <span class="dni-bio-text is-empty" id="dniBioText">${isVerified ? '💬 Cargando info...' : '💬 Regístrate para añadir tu frase de estado'}</span>
                                ${isVerified ? '<button type="button" id="dniEditBioBtn" class="dni-bio-edit-btn" title="Editar info">✏️</button>' : ''}
                            </div>
                            <div class="dni-rows-box">
                                <div class="dni-row">
                                    <span class="dni-row-lbl">✅ Rango:</span>
                                    <strong style="color:${rank.color};">${rankShort}</strong>
                                </div>
                                <div class="dni-row">
                                    <span class="dni-row-lbl">🪙 Saldo:</span>
                                    <strong id="dniPointsValue" style="color:#4ade80;">...</strong>
                                </div>
                                <div class="dni-row">
                                    <span class="dni-row-lbl">🎮 Sala más jugada:</span>
                                    <strong id="dniFavoriteRoomValue" style="color:#f8fafc;">...</strong>
                                </div>
                                <div class="dni-row">
                                    <span class="dni-row-lbl">📅 Registro:</span>
                                    <strong id="dniRegisteredValue" style="color:#f8fafc;">${isVerified ? 'Cargando...' : 'Sin registrar'}</strong>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="dni-room-preview">
                        <div class="dni-room-preview-label">VISTA PREVIA EN UNA SALA</div>
                        <ul class="dni-room-preview-list">
                            <li>
                                <span class="dni-room-preview-identity">
                                    ${window.UserAvatar && window.app && window.app.myPlayerName ? window.UserAvatar.render(window.app.myPlayerName, 22) : ""}
                                    ${window.UserAvatar && window.app && window.app.myPlayerName && typeof window.UserAvatar.renderName === "function" ? window.UserAvatar.renderName(window.app.myPlayerName) : styledHolderName}
                                    ${rank.code === "ADMIN" ? "👑" : ""}
                                </span>
                            </li>
                        </ul>
                    </div>
                </div>

                <div class="passport-book is-summary ${passportTierClass}">
                    <div class="passport-page">
                        <div class="passport-page-head">
                            <span class="passport-page-title">🪪 ${coverTitle}</span>
                            <span class="passport-page-tag">${pageTag}</span>
                        </div>

                        ${passportBannerHtml}
                        ${tagsStripHtml}

                        <div class="pp-visas-grid">
                            ${visas.map(v => `
                                <button type="button" class="pp-stamp pp-stamp-${v.theme}" onclick="${v.onclick}" title="${v.title} · ${v.sub}">
                                    <span class="pp-stamp-icon">${v.icon}</span>
                                    <span class="pp-stamp-title">${v.title}</span>
                                    <span class="pp-stamp-lock">${v.unlocked ? unlockedPadlockSvg : lockedPadlockSvg}</span>
                                </button>
                            `).join('')}
                        </div>
                    </div>
                </div>

                <div class="card dni-purchases-card">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">
                        <span style="font-weight:900; font-size:0.8em; color:#4ade80; text-transform:uppercase;">📈 Últimas 3 ganancias</span>
                        <a href="javascript:void(0)" onclick="app.selectRoom('points')" style="font-size:0.74em; color:#38bdf8; font-weight:800; white-space:nowrap;">Ranking xarcoins ➜</a>
                    </div>
                    <div id="profileEarningsList" style="font-size:0.79em; opacity:0.9;">Cargando ganancias...</div>
                </div>

                <div class="card dni-purchases-card">
                    <div style="margin-bottom:8px;">
                        <span style="font-weight:900; font-size:0.8em; color:#f59e0b; text-transform:uppercase;">🧾 Últimos 3 gastos</span>
                    </div>
                    <div id="profilePurchasesList" style="font-size:0.79em; opacity:0.9;">Cargando compras...</div>
                </div>

                <div class="dni-actions-box">
                    <button type="button" onclick="window.ArcadeSettingsPanel && window.ArcadeSettingsPanel.open()" class="dni-action-btn is-settings">
                        <span class="dni-action-left">
                            <span class="dni-action-ico" aria-hidden="true">⚙️</span>
                            <span class="dni-action-txt">
                                <strong>Ajustes</strong>
                                <small>Color, sonido, vibración, avisos y conexión</small>
                            </span>
                        </span>
                        <span class="dni-action-arrow" aria-hidden="true">➜</span>
                    </button>
                    ${storeBtnHtml}
                    <button type="button" onclick="app.changeName()" class="dni-action-btn is-rename">
                        <span class="dni-action-left">
                            <span class="dni-action-ico">✏️</span>
                            <span class="dni-action-txt">
                                <strong>Cambiar nombre</strong>
                                <small>Actualiza tu identidad pública</small>
                            </span>
                        </span>
                        <span class="dni-action-arrow">➜</span>
                    </button>
                    ${sessionBtnHtml}
                </div>
            </div>
        `;

        if (socket && name && name !== 'Anónimo') {
            socket.emit('getPlayerAvatarProfile', { username: name.toLowerCase(), room: 'hub' }, (res) => {
                const ptsEl = document.getElementById('dniPointsValue');
                const favEl = document.getElementById('dniFavoriteRoomValue');
                const regEl = document.getElementById('dniRegisteredValue');
                const purchasesEl = document.getElementById('profilePurchasesList');
                if (!ptsEl) return;

                const prof = res?.success && res.profile ? res.profile : {};
                const bioTextEl = document.getElementById('dniBioText');
                const bioBoxEl = document.getElementById('dniBioBox');
                const editBioBtn = document.getElementById('dniEditBioBtn');
                let currentBio = typeof prof.bio === 'string' ? prof.bio.trim() : '';

                const applyBioView = (text) => {
                    currentBio = String(text || '').trim();
                    if (!bioTextEl) return;
                    if (currentBio) {
                        bioTextEl.textContent = '💬 “' + currentBio + '”';
                        bioTextEl.classList.remove('is-empty');
                    } else {
                        bioTextEl.textContent = '💬 Añade una frase o estado...';
                        bioTextEl.classList.add('is-empty');
                    }
                };
                applyBioView(currentBio);

                if (editBioBtn && bioBoxEl && isVerified) {
                    editBioBtn.onclick = () => {
                        if (document.getElementById('dniBioEditor')) return;
                        bioBoxEl.style.display = 'none';
                        const editor = document.createElement('div');
                        editor.id = 'dniBioEditor';
                        editor.className = 'dni-bio-editor';
                        editor.innerHTML = `
                            <input type="text" id="dniBioInput" maxlength="120" placeholder="Escribe tu info (máx. 120 caracteres)..." value="${window.escapeHtml(currentBio)}">
                            <div class="dni-bio-editor-actions">
                                <span id="dniBioCounter" style="font-size:0.68em; color:#94a3b8;">${currentBio.length}/120</span>
                                <div style="display:flex; gap:6px;">
                                    <button type="button" id="dniBioCancelBtn" style="background:rgba(148,163,184,0.18); border:1px solid rgba(148,163,184,0.4); color:#e2e8f0;">Cancelar</button>
                                    <button type="button" id="dniBioSaveBtn" style="background:#0284c7; border:1px solid #38bdf8; color:#ffffff;">Guardar</button>
                                </div>
                            </div>
                        `;
                        bioBoxEl.parentNode.insertBefore(editor, bioBoxEl.nextSibling);

                        const inputEl = document.getElementById('dniBioInput');
                        const counterEl = document.getElementById('dniBioCounter');
                        const cancelBtn = document.getElementById('dniBioCancelBtn');
                        const saveBtn = document.getElementById('dniBioSaveBtn');

                        if (inputEl) {
                            inputEl.focus();
                            inputEl.setSelectionRange(inputEl.value.length, inputEl.value.length);
                            inputEl.oninput = () => {
                                if (counterEl) counterEl.textContent = `${inputEl.value.length}/120`;
                            };
                            inputEl.onkeydown = (ev) => {
                                if (ev.key === 'Enter') {
                                    ev.preventDefault();
                                    saveBtn?.click();
                                } else if (ev.key === 'Escape') {
                                    cancelBtn?.click();
                                }
                            };
                        }

                        const closeEditor = () => {
                            editor.remove();
                            bioBoxEl.style.display = '';
                        };

                        if (cancelBtn) cancelBtn.onclick = closeEditor;
                        if (saveBtn) {
                            saveBtn.onclick = () => {
                                const nextBio = (inputEl?.value || '').trim();
                                saveBtn.disabled = true;
                                saveBtn.textContent = 'Guardando...';
                                const sessionToken = localStorage.getItem('arcade_session_token') || app.sessionToken || '';
                                socket.emit('profile:updateBio', {
                                    username: name.toLowerCase(),
                                    bio: nextBio,
                                    sessionToken
                                }, (saveRes) => {
                                    if (!saveRes?.success) {
                                        saveBtn.disabled = false;
                                        saveBtn.textContent = 'Guardar';
                                        alert(saveRes?.error || 'No se pudo guardar tu info.');
                                        return;
                                    }
                                    applyBioView(saveRes.bio || '');
                                    closeEditor();
                                });
                            };
                        }
                    };
                }

                const totalPts = Number(prof.points?.totalPoints || 0);
                ptsEl.textContent = `${totalPts} xarcoins`;
                ptsEl.style.color = totalPts >= 0 ? '#4ade80' : '#f87171';

                if (favEl) {
                    favEl.textContent = prof.favoriteRoom
                        ? `${prof.favoriteRoom.label} (${prof.favoriteRoom.visits})`
                        : 'Sin partidas aún';
                }

                if (regEl) {
                    if (!isVerified) {
                        regEl.textContent = 'Sin registrar';
                    } else if (prof.registeredAt) {
                        const d = new Date(prof.registeredAt);
                        regEl.textContent = Number.isNaN(d.getTime())
                            ? 'Cuenta verificada'
                            : d.toLocaleDateString('es-ES');
                    } else {
                        regEl.textContent = 'Cuenta verificada';
                    }
                }

                const earningsEl = document.getElementById('profileEarningsList');
                if (earningsEl) {
                    const gains = (Array.isArray(prof.recentEarnings) ? prof.recentEarnings : []).slice(0, 3);
                    if (gains.length === 0) {
                        earningsEl.innerHTML = '<div style="opacity:0.78; padding:4px 0;">Aún no has ganado xarcoins.</div>';
                    } else {
                        earningsEl.innerHTML = gains.map(item => {
                            const d = item.createdAt ? new Date(item.createdAt) : null;
                            const dateTxt = d && !Number.isNaN(d.getTime())
                                ? d.toLocaleDateString('es-ES') + ' ' + d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
                                : '';
                            const label = item.reason || item.room || 'Xarcoins';
                            return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 0; border-bottom:1px solid rgba(148,163,184,0.22);">
                                <div style="min-width:0;">
                                    <div style="font-weight:800; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${window.escapeHtml(label)}</div>
                                    <div style="font-size:0.82em; opacity:0.75;">${window.escapeHtml(dateTxt)}</div>
                                </div>
                                <strong style="color:#22c55e; flex-shrink:0;">+${Number(item.points) || 0} &amp;</strong>
                            </div>`;
                        }).join('');
                    }
                }

                if (purchasesEl) {
                    const list = (Array.isArray(prof.recentPurchases) ? prof.recentPurchases : []).slice(0, 3);
                    if (list.length === 0) {
                        purchasesEl.innerHTML = '<div style="opacity:0.78; padding:4px 0;">Aún no has comprado artículos en la tienda de personalización.</div>';
                    } else {
                        purchasesEl.innerHTML = list.map(item => {
                            const dateTxt = item.unlockedAt && !Number.isNaN(new Date(item.unlockedAt).getTime())
                                ? new Date(item.unlockedAt).toLocaleDateString('es-ES')
                                : '';
                            return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:6px 0; border-bottom:1px solid rgba(148,163,184,0.22);">
                                <div style="min-width:0;">
                                    <div style="font-weight:800; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${window.escapeHtml(item.label)}</div>
                                    <div style="font-size:0.82em; opacity:0.75;">${window.escapeHtml(item.category)}${dateTxt ? ' · ' + dateTxt : ''}</div>
                                </div>
                                <strong style="color:#f59e0b; flex-shrink:0;">-${item.cost} xarcoins</strong>
                            </div>`;
                        }).join('');
                    }
                }
            });
        } else {
            const ptsEl = document.getElementById('dniPointsValue');
            const favEl = document.getElementById('dniFavoriteRoomValue');
            const purchasesEl = document.getElementById('profilePurchasesList');
            if (ptsEl) ptsEl.textContent = '0 xarcoins';
            if (favEl) favEl.textContent = 'Sin partidas aún';
            if (purchasesEl) purchasesEl.textContent = 'Regístrate para comprar y guardar personalizaciones.';
            const earningsEl = document.getElementById('profileEarningsList');
            if (earningsEl) earningsEl.textContent = 'Regístrate para ganar xarcoins y ver tu historial.';
        }
    },

    openAccountRenameModal: () => {
        if (!app.isAuthenticatedUser || !app.myPlayerName) {
            return alert('Necesitas una cuenta registrada y verificada para cambiar tu nombre.');
        }

        socket.emit('account:getRenameStatus', {}, status => {
            if (!status || !status.success) {
                return alert(status?.error || 'No se pudo consultar tu disponibilidad.');
            }

            let modal = document.getElementById('accountRenameModal');
            if (!modal) {
                modal = document.createElement('div');
                modal.id = 'accountRenameModal';
                modal.className = 'modal-overlay arcade-top-modal hidden';
                modal.innerHTML = `
                    <div class="card arcade-top-modal-card"
                         style="width:96%;max-width:420px;padding:20px;text-align:left;border:2px solid #60a5fa;">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                            <h3 style="margin:0;color:#93c5fd;">✏️ Cambiar nombre</h3>
                            <button type="button" id="accountRenameClose"
                                    style="width:auto;padding:6px 11px;">✕</button>
                        </div>
                        <p style="color:#cbd5e1;font-size:.9em;margin:12px 0;">
                            El cambio se aplicará a tu cuenta y a los registros vinculados a tu identidad.
                        </p>
                        <div id="accountRenameStatus"
                             style="padding:11px;border-radius:10px;background:rgba(15,23,42,.8);color:#e2e8f0;font-size:.88em;margin-bottom:12px;"></div>
                        <label for="accountRenameInput"
                               style="display:block;color:#93c5fd;font-weight:800;margin-bottom:6px;">
                            NUEVO NOMBRE
                        </label>
                        <input id="accountRenameInput" type="text" maxlength="32"
                               autocapitalize="none" autocomplete="off" spellcheck="false"
                               placeholder="Solo letras y números"
                               style="width:100%;box-sizing:border-box;padding:13px;border-radius:10px;font-size:16px;">
                        <p id="accountRenameError" role="status"
                           style="color:#fca5a5;font-size:.85em;min-height:1.2em;"></p>
                        <div style="display:flex;gap:9px;">
                            <button type="button" id="accountRenameCancel"
                                    class="kick-btn" style="flex:1;margin:0;">Cancelar</button>
                            <button type="button" id="accountRenameSubmit"
                                    class="main-btn" style="flex:1;margin:0;background:#2563eb;color:#fff;">
                                Confirmar cambio
                            </button>
                        </div>
                    </div>`;
                document.body.appendChild(modal);

                modal.addEventListener('click', event => {
                    if (event.target === modal) modal.classList.add('hidden');
                });
                document.getElementById('accountRenameClose').onclick =
                    () => modal.classList.add('hidden');
                document.getElementById('accountRenameCancel').onclick =
                    () => modal.classList.add('hidden');

                document.getElementById('accountRenameSubmit').onclick = () => {
                    const input = document.getElementById('accountRenameInput');
                    const error = document.getElementById('accountRenameError');
                    const newName = String(input?.value || '').trim().toLowerCase();

                    if (!/^[a-z0-9]{1,32}$/.test(newName)) {
                        error.textContent = 'Usa entre 1 y 32 caracteres: solo letras y números.';
                        input?.focus({ preventScroll: true });
                        return;
                    }

                    const button = document.getElementById('accountRenameSubmit');
                    button.disabled = true;
                    button.textContent = 'Procesando...';
                    error.textContent = '';

                    socket.emit('account:rename', { newName }, result => {
                        button.disabled = false;
                        button.textContent = 'Confirmar cambio';

                        if (!result || !result.success) {
                            error.textContent = result?.error || 'No se pudo cambiar el nombre.';
                            return;
                        }

                        modal.classList.add('hidden');
                        app.myPlayerName = result.newName;
                        app.isAuthenticatedUser = true;
                        localStorage.setItem('global_username', result.newName);
                        app.syncSession();

                        if (typeof app.updateRestrictedButtons === 'function') {
                            app.updateRestrictedButtons();
                        }
                        if (typeof app.renderProfileScreen === 'function') {
                            app.renderProfileScreen();
                        }
                        if (app.points && typeof app.points.load === 'function') {
                            app.points.load();
                        }

                        alert(result.cost > 0
                            ? `Nombre cambiado a ${result.newName}. Se han descontado ${result.cost} xarcoins.`
                            : `Nombre cambiado a ${result.newName}. Este cambio ha sido gratuito.`);
                    });
                };

                document.getElementById('accountRenameInput').addEventListener('keydown', event => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        document.getElementById('accountRenameSubmit').click();
                    }
                });
            }

            const statusEl = document.getElementById('accountRenameStatus');
            const input = document.getElementById('accountRenameInput');
            const when = status.nextFreeAt
                ? new Date(status.nextFreeAt).toLocaleString('es-ES')
                : '';

            statusEl.textContent = status.canRenameFree
                ? `Tienes un cambio gratuito disponible. Saldo actual: ${status.points} xarcoins.`
                : `El cambio cuesta 100 xarcoins. Saldo actual: ${status.points} xarcoins. Próximo cambio gratuito: ${when}.`;

            input.value = '';
            document.getElementById('accountRenameError').textContent = '';
            modal.classList.remove('hidden');
            setTimeout(() => input.focus({ preventScroll: true }), 120);
        });
    },

    changeName: () => {
        app.openAccountRenameModal();
    },

    logout: () => {
        if (app.currentRoom) {
            if (!confirm('Para cerrar sesión debes salir de la sala actual. ¿Continuar?')) return;
            app.goBackToHub(true);
        }

        if (app.mus && app.mus.resetUI) app.mus.resetUI();

        const oldTok = localStorage.getItem('arcade_session_token');
        if (oldTok) socket.emit('logoutSession', oldTok);

        try {
            localStorage.removeItem('arcade_session_token');
            localStorage.removeItem('global_username');
            const keysToRemove = [];
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && /(_playerId|_roomId|_resumeToken)$/.test(k)) {
                    keysToRemove.push(k);
                }
            }
            keysToRemove.forEach(k => localStorage.removeItem(k));
        } catch (_) {}

        app.sessionToken = null;
        const input = document.getElementById('username');
        if (input) input.value = '';

        app.myPlayerName = null;
        app.isAuthenticatedUser = false;
        app.currentRoom = null;
        app.currentRoomId = null;
        if (typeof app.updateRestrictedButtons === 'function') app.updateRestrictedButtons();
        app.renderLoginScreen(null);
    },

    showStatsMenu: () => {
        app.showScreen('statsSelectionScreen');
    },

    goBackToHub: (forceLogout = false, skipHistory = false) => {
        if (window.RoomFinale) window.RoomFinale.hide();
        if (app.mus && app.mus.resetUI) app.mus.resetUI();

        if (forceLogout) {
             const r = app.currentRoom;
             const rid = app.currentRoomId;
             if (r && rid) {
                 const id = localStorage.getItem(r + '_playerId');
                 if (id) socket.emit('leaveGame', { playerId: id, room: r, roomId: rid });
                 localStorage.removeItem(r + '_playerId');
                 localStorage.removeItem(r + '_roomId');
             }
             app.currentRoom = null;
             app.currentRoomId = null;
             app.myPlayerId = null;
             app.showScreen('hubScreen', skipHistory);
             socket.emit('requestHubRooms');
        } else {
            app.currentRoom = null; 
            app.showScreen('hubScreen', skipHistory);
            socket.emit('requestHubRooms');
        }
    },
    
    showRules: () => {
        const room = app.currentRoom;
        const text = GAME_RULES[room] || "No hay reglas definidas para esta sala.";
        const modal = document.getElementById('globalRulesModal');
        const content = document.getElementById('globalRulesText');
        if (modal && content) {
            content.innerText = text;
            modal.classList.remove('hidden');
        }
    },

    showDevMessage: () => {
        alert("🚧 ¡Obras en proceso!\n\nEste juego aún está en desarrollo. ¡Vuelve pronto!");
    },

    showLegalModal: () => {
        document.getElementById('legalModal').classList.remove('hidden');
    },

    closeLegalModal: () => {
        document.getElementById('legalModal').classList.add('hidden');
    },

    acceptLegal: () => {
        localStorage.setItem('legal_accepted', 'true');
        document.getElementById('legalBanner').classList.add('hidden');
    },
    
    impostor: {}, lobo: {}, anecdotas: {}, elmas: {}, tabu: {}, feedback: {}, pinturilloImp: {}, mus: {}, cyl: {}, orden: {}, contexto: {}, wordle: {}, sudoku: {}, consejo: {},
    fiesta: {}, torres: {}, darkstories: {}, beber: {}, analytics: {}
};

window.addEventListener('popstate', (event) => {
    const openModals = document.querySelectorAll('.modal-overlay:not(.hidden)');
    if (openModals.length > 0) {
        openModals.forEach(m => m.classList.add('hidden'));
        history.pushState({ screen: app.currentScreenId }, '', window.location.href);
        return;
    }

    const targetScreen = event.state ? event.state.screen : 'hubScreen';

    if (app.currentRoom && targetScreen !== app.currentScreenId) {
        if (confirm("¿Seguro que quieres salir de la sala actual?")) {
            app.goBackToHub(true, true); 
        } else {
            history.pushState({ screen: app.currentScreenId }, '', window.location.href);
        }
    } else {
        app.showScreen(targetScreen, true);
    }
});

socket.on('account:nameChanged', (data) => {
    if (!data || typeof data.oldName !== 'string' || typeof data.newName !== 'string') return;
    if (!app.isAuthenticatedUser ||
        String(app.myPlayerName || '').trim().toLowerCase() !== data.oldName.toLowerCase()) return;

    app.myPlayerName = data.newName;
    localStorage.setItem('global_username', data.newName);
    app.syncSession();
    if (typeof app.updateRestrictedButtons === 'function') app.updateRestrictedButtons();
    if (app.currentScreenId === 'profileScreen') app.renderProfileScreen();
    if (app.points && app.currentScreenId === 'pointsScreen') app.points.load();
});

socket.on('forceLogout', (data) => {
    if (!data || data.reason !== 'password_updated') return;

    // Abandonar la partida actual antes de cerrar la sesión.
    if (app.currentRoom) {
        app.goBackToHub(true);
    } else if (app.mus && app.mus.resetUI) {
        app.mus.resetUI();
    }

    localStorage.removeItem('arcade_session_token');
    localStorage.removeItem('global_username');

    app.sessionToken = null;
    app.myPlayerName = null;
    app.isAuthenticatedUser = false;
    app.currentRoom = null;
    app.currentRoomId = null;
    app.myPlayerId = null;

    if (typeof app.updateRestrictedButtons === 'function') {
        app.updateRestrictedButtons();
    }

    app.renderLoginScreen(null);

    alert('Tu contraseña ha sido restablecida. Por seguridad, se ha cerrado tu sesión en todos los dispositivos.');
});

socket.on('forceKickIfUnregistered', (kickedName) => {
    if (app.myPlayerName === kickedName && !app.isAuthenticatedUser) {
        alert("⚠️ ATENCIÓN: Alguien acaba de registrar tu nickname oficialmente. Has sido desconectado.");
        app.logout();
    }
});

socket.on('guerra7FeatureSettingsUpdated', data => {
    const allowedModes = ['simulation', 'campaign'];

    const mode = allowedModes.includes(data?.gameMode)
        ? data.gameMode
        : data?.battleSimulationEnabled === true
            ? 'simulation'
            : data?.battleSimulationEnabled === false
                ? 'simulation'
                : null;

    if (!mode) return;

    const response = {
        success: true,
        gameMode: mode,
        battleSimulationEnabled: mode === 'simulation'
    };

    if (app.auth?.renderGuerra7FeatureSettings) {
        app.auth.renderGuerra7FeatureSettings(response);
    }

    if (window.guerra7Combat?.setGameMode) {
        window.guerra7Combat.setGameMode(mode).catch(error => {
            console.error('[Guerra 7] No se pudo actualizar la modalidad:', error);
        });
    } else if (window.guerra7Combat?.setFeatureEnabled) {
        window.guerra7Combat.setFeatureEnabled(
            mode === 'simulation'
        ).catch(error => {
            console.error('[Guerra 7] No se pudo actualizar la interfaz:', error);
        });
    }
});

socket.on('authRequestsList', (data) => {
    const list = document.getElementById('authAdminList');
    if (!list) return;
    
    const requests = data.requests || [];
    app.adminPanel?.setBadge('aprobaciones', requests.length);
    const musWhitelist = data.musWhitelist || [];
    const habitualUsers = Array.isArray(data.habitualUsers) ? data.habitualUsers.map(u => String(u).toLowerCase()) : [];
    const habitualProgress = data.habitualProgress && typeof data.habitualProgress === 'object' ? data.habitualProgress : {};
    // Cuentas a las que el admin quitó Habitual: el sistema no se lo vuelve a dar solo.
    const habitualRevoked = new Set(Array.isArray(data.habitualRevoked) ? data.habitualRevoked : []);
    const registeredUsers = data.registeredUsers || [];
    const superAdminAccounts = Array.isArray(data.superAdmins) ? data.superAdmins : [];
    const musPlayers = data.musPlayers || [];
    const allAppAccounts = [...superAdminAccounts, ...registeredUsers];
    // Sellos privados (musero, fifero, tierlistero…): el admin los pone y los quita.
    const tagCatalog = Array.isArray(data.tagCatalog) ? data.tagCatalog : [];
    const userTags = data.userTags && typeof data.userTags === 'object' ? data.userTags : {};
    
    let reqHtml = `<div class="admin-glass-box">
        <h3 class="admin-gold-title">🆕 Peticiones de Cuenta</h3>`;
    
    if (requests.length === 0) {
        reqHtml += "<p style='color:var(--text-muted); font-size:0.9em; text-align:center;'>No hay solicitudes pendientes.</p>";
    } else {
        requests.forEach(r => {
            const typeEmoji = r.type === 'register' ? '🆕 Registro' : '🔑 Cambio de Clave';
            const color = r.type === 'register' ? '#2ed573' : '#ffa502';
            reqHtml += `
            <div class="admin-glass-item" style="border-left: 4px solid ${color};">
                <div style="font-weight:bold; color:${color}; margin-bottom:5px; -webkit-text-stroke:0;">${typeEmoji}</div>
                <div><span style="color:var(--text-muted); -webkit-text-stroke:0;">Usuario:</span> <b style="font-size:1.1em">${window.escapeHtml(r.username)}</b></div>
                <div><span style="color:var(--text-muted); -webkit-text-stroke:0;">Seguridad:</span> <span style="color:var(--accent-green); -webkit-text-stroke:0;">Credencial protegida; no visible.</span></div>
                <div><span style="color:var(--text-muted); -webkit-text-stroke:0;">Email:</span> <span style="-webkit-text-stroke:0;">${r.email ? window.escapeHtml(r.email) : '<i>N/A</i>'}</span></div>
                <div style="display:flex; gap:10px; margin-top:15px;">
                    <button data-request-id="${window.escapeHtml(r.id)}" onclick="app.auth.resolveRequest(this.dataset.requestId, 'reject')" class="main-btn" style="background:var(--accent-red); padding:8px; margin:0;">❌ RECHAZAR</button>
                    <button data-request-id="${window.escapeHtml(r.id)}" onclick="app.auth.resolveRequest(this.dataset.requestId, 'approve')" class="main-btn" style="background:var(--accent-green); padding:8px; margin:0;">✅ ACEPTAR</button>
                </div>
            </div>`;
        });
    }
    reqHtml += `</div>`;

    let musHtml = `<div class="admin-glass-box">
        <h3 class="admin-gold-title">⭐ Whitelist</h3>
        <div style="display:flex; gap:10px; margin-bottom:15px;">
            <input type="text" id="addMusInput" placeholder="Nombre exacto..." style="flex:1; margin:0; padding:10px; border-radius:var(--btn-radius); background:var(--bg-main); color:var(--text-main); border:1px solid var(--border-input); box-shadow:inset 0 2px 5px rgba(0,0,0,0.1);">
            <button class="main-btn" onclick="const n=document.getElementById('addMusInput').value; if(n) { socket.emit('addMusWhitelist', {admin: app.myPlayerName, name: n}); }" style="width:auto; margin:0; padding:0 20px; background:#e1b12c; color:#222; text-shadow:none;">Añadir</button>
        </div>
        <ul style="list-style:none; padding:0; margin:0; max-height:250px; overflow-y:auto;">`;
    
    musWhitelist.forEach(name => {
        musHtml += `
            <li class="admin-glass-item" style="display:flex; justify-content:space-between; align-items:center; padding:10px 15px; margin-bottom:8px;">
                <b style="font-size:1.1em;">${window.escapeHtml(name)}</b>
                <button data-mus-name="${window.escapeHtml(name)}" class="kick-btn" onclick="if(confirm('¿Quitar acceso a ' + this.dataset.musName + '?')) socket.emit('removeMusWhitelist', {admin: app.myPlayerName, name: this.dataset.musName})" style="background:var(--accent-red); padding:6px 12px; width:auto; margin:0; font-size:0.8em; box-shadow:none;">Eliminar</button>
            </li>`;
    });
    
    if (musWhitelist.length === 0) musHtml += "<p style='color:var(--text-muted); text-align:center;'>Lista vacía.</p>";
    
    musHtml += `</ul></div>`;

    const superAdmins = new Set(['xarlie']);
    let usersHtml = `<div class="admin-glass-box">
        <h3 class="admin-gold-title">👥 Usuarios Registrados y Rangos (${registeredUsers.length})</h3>
        <ul style="list-style:none; padding:0; margin:0; max-height:300px; overflow-y:auto;">`;

    registeredUsers.forEach(u => {
        const uname = String(u.username || '').toLowerCase();
        const safeU = window.escapeHtml(uname);
        const isSuper = superAdmins.has(uname);
        const isWl = musWhitelist.includes(uname);
        const isHab = habitualUsers.includes(uname);
        const badge = isSuper
            ? '<span style="color:#f1c40f; font-weight:bold;">👑 Super Admin</span>'
            : isWl
                ? '<span style="color:#00cec9; font-weight:bold;">⭐ Whitelist</span>'
                : isHab
                    ? '<span style="color:#a78bfa; font-weight:bold;">🎖️ Habitual</span>'
                    : '<span style="color:#2ed573; font-weight:bold;">✅ Registrado</span>';
        // Habitual: rango manual entre Registrado y Whitelist.
        const habBtn = (isSuper || isWl) ? '' : isHab
            ? `<button data-u="${safeU}" onclick="socket.emit('setHabitualRank', {name: this.dataset.u, habitual: false})" style="background:#7c3aed; color:#fff; padding:4px 8px; font-size:0.75em; width:auto; margin:0;">Quitar Habitual</button>`
            : `<button data-u="${safeU}" onclick="socket.emit('setHabitualRank', {name: this.dataset.u, habitual: true})" style="background:#a78bfa; color:#111; padding:4px 8px; font-size:0.75em; width:auto; margin:0;">+ Habitual</button>`;
        const wlBtn = isSuper ? '' : isWl
            ? `<button data-u="${safeU}" onclick="socket.emit('removeMusWhitelist', {admin: app.myPlayerName, name: this.dataset.u})" style="background:#e67e22; padding:4px 8px; font-size:0.75em; width:auto; margin:0;">Quitar WL</button>`
            : `<button data-u="${safeU}" onclick="socket.emit('addMusWhitelist', {admin: app.myPlayerName, name: this.dataset.u})" style="background:#00cec9; color:#111; padding:4px 8px; font-size:0.75em; width:auto; margin:0;">+ Whitelist</button>`;
        const delBtn = isSuper ? '' : `<button data-u="${safeU}" onclick="if(confirm('¿Eliminar cuenta registrada ' + this.dataset.u + '?')) socket.emit('deleteRegisteredUser', {username: this.dataset.u})" style="background:var(--accent-red); padding:4px 8px; font-size:0.75em; width:auto; margin:0;">🗑️</button>`;
        const ownTags = Array.isArray(userTags[uname]) ? userTags[uname] : [];
        const tagBtns = tagCatalog.map(tag => {
            const on = ownTags.includes(tag.key);
            return `<button type="button" class="admin-tag-chip${on ? ' is-on' : ''}" data-u="${safeU}" data-tag="${window.escapeHtml(tag.key)}" data-on="${on ? '1' : '0'}" title="${window.escapeHtml(tag.description || '')}" aria-pressed="${on ? 'true' : 'false'}" onclick="app.auth.toggleUserTag(this)">${window.escapeHtml(tag.emoji || '')} ${window.escapeHtml(tag.label || tag.key)}</button>`;
        }).join('');

        usersHtml += `
            <li class="admin-glass-item" style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 12px; margin-bottom:8px; flex-wrap:wrap;">
                <div>
                    <b style="font-size:1em;">${safeU}</b>
                    <div style="font-size:0.8em;">${badge}</div>
                    ${(!isSuper && !isWl && !isHab && habitualProgress[uname]) ? `<div style="font-size:0.72em; color:${habitualProgress[uname].ready ? '#a78bfa' : 'var(--text-muted)'};">${habitualRevoked.has(uname) ? '⛔ Habitual retirado a mano · ' : (habitualProgress[uname].ready ? '🎖️ Lo recibirá automáticamente · ' : '')}📅 ${Number(habitualProgress[uname].activeDays) || 0} días · 🎮 ${Number(habitualProgress[uname].games) || 0} partidas</div>` : ''}
                </div>
                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">${habBtn}${wlBtn}${delBtn}</div>
                ${tagBtns ? `<div class="admin-tag-row" aria-label="Sellos privados">${tagBtns}</div>` : ''}
            </li>`;
    });

    if (registeredUsers.length === 0) usersHtml += "<p style='color:var(--text-muted); text-align:center;'>No hay usuarios registrados.</p>";
    usersHtml += `</ul></div>`;


    const userOptionsHtml = allAppAccounts.map(u => {
        const un = window.escapeHtml(String(u.username || '').toLowerCase());
        const badge = u.isSuperAdmin ? ' (Super Admin)' : '';
        return `<option value="${un}">${un}${badge}</option>`;
    }).join('');

    const musOptionsHtml = musPlayers.map(p => {
        const pname = typeof p === 'string' ? p : p.name;
        const mcount = typeof p === 'object' && p !== null ? Number(p.matches || 0) : 0;
        const safeP = window.escapeHtml(pname);
        const alreadyExact = allAppAccounts.some(u => String(u.username || '').toLowerCase() === pname);
        const tag = alreadyExact ? ' · ✅ Enlazado' : ` · ${mcount} partidas`;
        return `<option value="${safeP}">${safeP}${tag}</option>`;
    }).join('');

    let linkHtml = `<div id="linkMusUserBox" class="admin-glass-box">
        <h3 class="admin-gold-title">🔗 Enlazar Usuario App ↔ Jugador Mus</h3>
        <p style="font-size:0.84em; color:var(--text-muted); margin:0 0 12px 0; -webkit-text-stroke:0;">
            Unifica un jugador histórico de Mus dentro de una cuenta registrada de la aplicación sin perder partidas ni estadísticas. Se crea una copia de seguridad automática de la base de datos y <b>prevalece el monigote del usuario registrado</b>.
        </p>
        <div style="display:flex; flex-direction:column; gap:10px;">
            <div>
                <label style="display:block; font-size:0.8em; font-weight:bold; margin-bottom:4px; -webkit-text-stroke:0;">1. Usuario registrado en la App (destino):</label>
                <select id="linkAppUserSelect" style="width:100%; margin:0; padding:10px; border-radius:var(--btn-radius); background:var(--bg-main); color:var(--text-main); border:1px solid var(--border-input);">
                    <option value="">-- Seleccionar usuario registrado --</option>
                    ${userOptionsHtml}
                </select>
            </div>
            <div>
                <label style="display:block; font-size:0.8em; font-weight:bold; margin-bottom:4px; -webkit-text-stroke:0;">2. Jugador existente en Mus (origen a unificar):</label>
                <select id="linkMusPlayerSelect" style="width:100%; margin:0; padding:10px; border-radius:var(--btn-radius); background:var(--bg-main); color:var(--text-main); border:1px solid var(--border-input);">
                    <option value="">-- Seleccionar jugador de Mus --</option>
                    ${musOptionsHtml}
                </select>
            </div>
            <button type="button" id="btnExecuteLinkMusUser" class="main-btn" style="margin:4px 0 0 0; background:linear-gradient(45deg, #6c5ce7, #a55eea); color:#fff;">
                🔗 Unificar en Usuario de la App
            </button>
        </div>
    </div>`;

    list.innerHTML = reqHtml + linkHtml + musHtml + usersHtml;

    const linkBtn = document.getElementById('btnExecuteLinkMusUser');
    if (linkBtn) {
        linkBtn.onclick = () => {
            const appUser = document.getElementById('linkAppUserSelect')?.value || '';
            const musPlayer = document.getElementById('linkMusPlayerSelect')?.value || '';
            if (!appUser || !musPlayer) {
                return alert('Selecciona tanto el usuario registrado de la App como el jugador de Mus.');
            }
            const msg = `¿Unificar al jugador de Mus "${musPlayer}" dentro del usuario de la App "${appUser}"?\n\n• Se creará una copia de seguridad automática de arcade.db.\n• Todas las partidas, torneos y situaciones de "${musPlayer}" pasarán a "${appUser}".\n• Prevalecerá el estilo de monigote de "${appUser}".`;
            if (!confirm(msg)) return;
            linkBtn.disabled = true;
            socket.emit('adminLinkMusUser', { appUsername: appUser, musPlayerName: musPlayer }, (res) => {
                linkBtn.disabled = false;
                if (!res || !res.success) {
                    return alert('❌ ' + (res?.error || 'No se pudo completar el enlace.'));
                }
                const r = res.result || {};
                alert(`✅ Usuarios unificados correctamente en "${r.appUsername}".\n• Registros de partidas migrados: ${r.matchesUpdated || 0}\n• Situaciones migradas: ${r.situationsUpdated || 0}\n• Torneos actualizados: ${r.tournamentsUpdated || 0}\n• Backup guardado en: ${r.backupPath || 'backups/'}`);
            });
        };
    }
});


const renderHubActiveRooms = (rooms) => {
    const hubContainer = document.getElementById('activeRoomsList');
    if (!hubContainer) return;

    if (!rooms.length) {
        hubContainer.innerHTML =
            "<h3>Salas Activas</h3><p class='active-rooms-empty'>No hay salas activas.</p>";
        return;
    }

    const roomImages = {
        impostor: '/img/games/impostor.jpg',
        lobo: '/img/games/cards.png',
        anecdotas: '/img/games/anecdotas.png',
        elmas: '/img/games/elmas.jpg',
        tabu: '/img/games/tabu.jpg',
        cifrasyletras: '/img/games/cifrasyletras.png',
        orden: '/img/games/orden.png',
        pinturilloImp: '/img/games/pinturilloImp.png',
        torres: '/img/games/torres.png',
        perfilia: '/img/games/perfilia.png',
        unanimix: '/img/games/unanimix.png',
        axf: '/img/games/axf.png',
        subastax: '/img/games/subastax.svg',
        fiesta: '/img/games/fiesta.jpg',
        trivial: '/img/games/cards.png'
    };

    const labels = app.liveAdmin?.gameLabels || {};
    const isAdmin = Boolean(app.liveAdmin?.isAdmin);

    const cards = rooms.map(room => {
        const game = String(room.game || '');
        const roomId = String(room.id || '');
        const safeGame = window.escapeHtml(game);
        const safeRoom = window.escapeHtml(roomId);
        const title = window.escapeHtml(labels[game] || game);
        const status = window.escapeHtml(room.status || 'LOBBY');
        const image = roomImages[game] || '/img/games/cards.png';

        const players = Math.max(0, Number(room.players) || 0);
        const names = Array.isArray(room.playerNames)
            ? room.playerNames.filter(name => typeof name === 'string' && name.trim())
            : [];

        const namesText = names.length
            ? names.map(name => window.escapeHtml(name)).join(' · ')
            : 'Esperando jugadores';

        const timestamp = Number(room.createdAt) || Date.now();
        const ageMs = Math.max(0, Date.now() - timestamp);
        const ageMinutes = ageMs / 60000;
        const ratio = Math.min(1, Math.max(0, ageMinutes / 180));
        const shade = Math.round(176 - ratio * 146);
        const bgAlpha = (0.34 + ratio * 0.60).toFixed(2);
        const frameColor = `rgb(${shade}, ${shade}, ${shade})`;
        const frameBg = `rgba(${shade}, ${shade}, ${shade}, ${bgAlpha})`;

        const elapsed = app.liveAdmin
            ? app.liveAdmin.formatElapsed(timestamp)
            : 'Ahora';

        const closeButton = isAdmin ? `
            <button
                type="button"
                class="active-room-close-btn"
                aria-label="Cerrar sala ${safeRoom}"
                title="Cerrar sala"
                onclick="event.stopPropagation(); const card=this.closest('.active-room-card'); app.liveAdmin.closeRoom(card.dataset.game, card.dataset.room)">
                ×
            </button>
        ` : '';

        return `
            <div
                class="hub-card active-room-card"
                style="--room-age-color:${frameColor}; --room-age-bg:${frameBg}"
                data-game="${safeGame}"
                data-room="${safeRoom}"
                onclick="app.selectActiveRoom(this.dataset.game, this.dataset.room)"
            >
                ${closeButton}
                <div class="active-room-content">
                    <div class="active-room-head">
                        <div class="active-room-thumb-box">
                            <img
                                class="active-room-thumb-img"
                                src="${image}"
                                alt="${title}"
                                loading="lazy"
                                onerror="this.onerror=null;this.src='/img/games/cards.png'"
                            >
                        </div>
                        <div class="active-room-main">
                            <div class="active-room-title">${title}</div>
                            <div class="active-room-id">${safeRoom}</div>
                            <div class="active-room-age">Activa desde hace ${elapsed}</div>
                        </div>
                    </div>
                    <div class="active-room-meta">
                        <span>${players} ${players === 1 ? 'jugador' : 'jugadores'}</span>
                        <span class="active-room-status">${status}</span>
                    </div>
                    <div class="active-room-players-names" title="${namesText}">
                        ${namesText}
                    </div>
                </div>
            </div>
        `;
    }).join('');

    hubContainer.innerHTML = `
        <h3>Salas Activas</h3>
        <div class="hub-grid active-rooms-grid">${cards}</div>
    `;
};

socket.on('hubRoomsUpdate', (rooms) => {
    const safeRooms = Array.isArray(rooms) ? rooms : [];
    app.lastHubRooms = safeRooms;

    // Render inicial inmediato; el control de cierre solo aparece
    // después de que el servidor confirme la autorización.
    renderHubActiveRooms(safeRooms);

    if (app.liveAdmin &&
        typeof app.liveAdmin.refreshAuthorization === 'function') {
        app.liveAdmin.refreshAuthorization(() => {
            renderHubActiveRooms(safeRooms);
        });
    }

    if (app.friends) app.friends.ensureLoaded();
    renderGameActiveRooms();
});

// Salas del juego abierto. Las que ha creado un amigo van primero y se
// resaltan con el estilo de su tarjeta de perfil.
function renderGameActiveRooms() {
    const gameContainer = document.getElementById('gameActiveRooms');
    if (!gameContainer || !app.currentRoom) return;
    const safeRooms = Array.isArray(app.lastHubRooms) ? app.lastHubRooms : [];
    const isFriendRoom = r => Boolean(r.ownerName && app.friends && app.friends.isFriend(r.ownerName));
    const myGameRooms = safeRooms.filter(r => r.game === app.currentRoom)
        .sort((a, b) => Number(isFriendRoom(b)) - Number(isFriendRoom(a)));

    if (myGameRooms.length === 0) {
        gameContainer.innerHTML =
            "<p style='color:var(--text-muted); font-style:italic;'>No hay salas creadas. ¡Crea una!</p>";
        return;
    }
    let html = "";
    myGameRooms.forEach(r => {
        const friendRoom = isFriendRoom(r);
        const card = friendRoom ? app.friends.cardStyleOf(r.ownerName) : null;
        const classes = ['hub-card', friendRoom ? 'friend-room ua-profile-card ' + card.className : '', friendRoom && card.dark ? 'is-dark' : '']
            .filter(Boolean).join(' ');
        const friendLabel = friendRoom
            ? `<div class="friend-room-label">👥 Sala de tu amigo ${window.escapeHtml(r.ownerName)}</div>`
            : '';
        html += `
        <div class="${window.escapeHtml(classes)}" style="border-left-color: var(--accent-green); padding: 15px; margin-bottom:10px;" data-room="${window.escapeHtml(r.id)}" onclick="app.joinGame(this.dataset.room)">
            ${friendLabel}
            <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
                <span class="friend-room-text" style="font-weight:bold; font-size:1.2em; color:var(--text-main);">${window.escapeHtml(r.id)}</span>
                <span style="background:var(--admin-row); padding:2px 8px; border-radius:5px; font-size:0.8em; color:var(--text-muted);">${window.escapeHtml(r.status)}</span>
            </div>
            <div class="friend-room-text" style="font-size:0.9em; color:var(--text-muted); text-align:left; width:100%; margin-top:5px;">👤 ${Number(r.players) || 0} Jugadores${r.mode ? ' · ' + window.escapeHtml(r.mode) : ''}</div>
        </div>`;
    });
    gameContainer.innerHTML = html;
}
window.renderGameActiveRooms = renderGameActiveRooms;

app.selectActiveRoom = (game, roomId) => {
    app.currentRoom = game;
    if (app.myPlayerName) {
        app.joinGame(roomId);
    } else {
        app.pendingRoomId = roomId; 
        app.renderLoginScreen(game);
    }
};

// Juegos visibles (lib/gameVisibility.js): los inactivos desaparecen del hub
// de todos los usuarios.
app.disabledGames = new Set();
// Misma comprobación que muestra el botón del panel en el hub (el servidor
// valida siempre por su cuenta).
app.isHubAdmin = () => Boolean(app.isAuthenticatedUser) &&
    ['xarlie'].includes((app.myPlayerName || '').toLowerCase());
// Juegos en beta: solo Whitelist y Admin los ven (con la marca «🧪 Beta»).
app.betaGames = new Set();
app.applyGameVisibility = (disabled, beta) => {
    if (disabled !== undefined) app.disabledGames = new Set(Array.isArray(disabled) ? disabled : []);
    if (beta !== undefined) app.betaGames = new Set(Array.isArray(beta) ? beta : []);
    const code = app.getUserRank ? app.getUserRank().code : 'ANONYMOUS';
    const seesBeta = code === 'WHITELIST' || code === 'ADMIN';
    document.querySelectorAll('[data-game]').forEach(card => {
        if (!card.closest('#hubScreen')) return;
        const isBeta = app.betaGames.has(card.dataset.game);
        card.classList.toggle('game-off', app.disabledGames.has(card.dataset.game) || (isBeta && !seesBeta));
        card.classList.toggle('game-beta', isBeta && seesBeta);
    });
};
socket.on('games:visibility', (data) => app.applyGameVisibility(data && data.disabled, data && data.beta));

socket.on('joinedSuccess', (data) => {
    localStorage.setItem(data.room + '_playerId', data.playerId);
    localStorage.setItem(data.room + '_roomId', data.roomId);
    if (data.resumeToken) localStorage.setItem(data.room + '_resumeToken', data.resumeToken);
    
    app.myPlayerId = data.playerId;
    app.currentRoom = data.room;
    app.currentRoomId = data.roomId;
    if(data.name) app.myPlayerName = data.name;
    
    if (data.room === 'impostor') app.showScreen('impostorLobby');
    else if (data.room === 'lobo') app.showScreen('loboLobby');
    else if (data.room === 'anecdotas') app.showScreen('anecdotasLobby'); 
    else if (data.room === 'elmas') app.showScreen('elmasLobby');
    else if (data.room === 'guerra7') {
        app.showScreen('guerra7Screen');

        const campaignFeedback = document.getElementById('g7CampaignFeedback');
        const campaignModule = app.guerra7Campaign;

        if (campaignModule && typeof campaignModule.init === 'function') {
            console.info('[Guerra 7] joinedSuccess: módulo de campaña disponible.');

            if (campaignFeedback) {
                campaignFeedback.textContent =
                    'Entrada confirmada. Inicializando la campaña...';
                campaignFeedback.classList.remove('is-error');
            }

            try {
                campaignModule.init();
            } catch (error) {
                console.error('[Guerra 7] Error ejecutando init():', error);

                if (campaignFeedback) {
                    campaignFeedback.textContent =
                        'Error iniciando Guerra 7: ' +
                        (error.message || 'Error desconocido');
                    campaignFeedback.classList.add('is-error');
                }
            }
        } else {
            const message =
                'ERROR: el módulo de campaña de Guerra 7 no se ha cargado.';

            console.error('[Guerra 7]', message, {
                campaignModule: typeof campaignModule
            });

            if (campaignFeedback) {
                campaignFeedback.textContent = message;
                campaignFeedback.classList.add('is-error');
            }
        }
    }
    else if (data.room === 'tabu') app.showScreen('tabuLobby');
    else if (data.room === 'pinturilloImp') app.showScreen('pinturilloImpLobby');
    else if (data.room === 'cifrasyletras') app.showScreen('cylLobby');
    else if (data.room === 'orden') app.showScreen('ordenLobby');
    else if (data.room === 'consejo') app.showScreen('consejoScreen');
    else if (data.room === 'torres') app.showScreen('torresLobby');
    else if (data.room === 'perfilia') {
        app.showScreen('perfiliaScreen');
        app.perfilia?.init?.();
    }
    else if (data.room === 'unanimix') {
        app.showScreen('unanimixScreen');
        app.unanimix?.init?.();
    }
    else if (data.room === 'axf') {
        app.showScreen('axfScreen');
        app.axf?.init?.();
    }
    else if (data.room === 'subastax') {
        app.showScreen('subastaxScreen');
        app.subastax?.init?.();
    }
    else if (data.room === 'fiesta') {
        app.showScreen('fiestaScreen');
        app.forceFiestaStyles();
        setTimeout(() => {
            if (app.fiesta && app.fiesta.init) app.fiesta.init();
        }, 100);
    }
});

socket.on('joinError', (msg) => { alert("⛔ " + msg); });

socket.on('sessionExpired', (info) => {
    // Guerra 7 indica si la plaza sigue siendo recuperable (p. ej. la
    // cuenta aún no se ha verificado en esta conexión). En ese caso se
    // conservan las credenciales para reintentar más tarde.
    if (info && typeof info === 'object' && info.recoverable === true) {
        app.myPlayerId = null;
        app.currentRoom = null;
        app.currentRoomId = null;
        alert("No se pudo recuperar tu partida todavía. Inicia sesión con tu cuenta y vuelve a entrar.");
        app.showScreen('hubScreen');
        return;
    }
    if (app.currentRoom) {
        localStorage.removeItem(app.currentRoom + '_playerId');
        localStorage.removeItem(app.currentRoom + '_roomId');
        localStorage.removeItem(app.currentRoom + '_resumeToken');
    }
    app.myPlayerId = null;
    app.currentRoom = null;
    app.currentRoomId = null;
    alert("Tu sesión ha caducado o la sala se ha cerrado.");
    app.showScreen('hubScreen');
});

socket.on('roomClosedByAdmin', (data) => {
    const gameKey = (data && data.game) || app.currentRoom;
    const roomId = (data && data.roomId) || app.currentRoomId;
    if (gameKey) {
        localStorage.removeItem(gameKey + '_playerId');
        localStorage.removeItem(gameKey + '_roomId');
        localStorage.removeItem(gameKey + '_resumeToken');
    }
    app.myPlayerId = null;
    app.currentRoom = null;
    app.currentRoomId = null;
    alert((data && data.message) || `La sala ${roomId || ''} ha sido cerrada por un administrador.`);
    app.showScreen('hubScreen');
    socket.emit('requestHubRooms');
});

app.liveAdmin = {
    isAdmin: false,
    lastStatus: null,

    setBadgeAdminAccess: (authorized) => {
        const badge = document.getElementById('hubOnlineBadge');
        if (!badge) return;

        badge.classList.toggle('is-admin-online-btn', Boolean(authorized));

        if (authorized) {
            badge.setAttribute('role', 'button');
            badge.setAttribute('aria-label', 'Ver usuarios conectados');
            badge.tabIndex = 0;
            badge.style.cursor = 'pointer';
        } else {
            badge.setAttribute('role', 'presentation');
            badge.removeAttribute('tabindex');
            badge.removeAttribute('aria-label');
            badge.style.cursor = 'default';
        }
    },

    refreshAuthorization: (callback) => {
        socket.emit('admin:getLiveStatus', { sessionToken: app.getSessionToken() }, (res) => {
            const authorized = Boolean(res && res.success);
            app.liveAdmin.isAdmin = authorized;
            app.liveAdmin.lastStatus = authorized ? res : null;
            app.liveAdmin.setBadgeAdminAccess(authorized);

            if (typeof callback === 'function') callback(res);
        });
    },

    openOnlineModal: () => {
        app.liveAdmin.refreshAuthorization((res) => {
            if (!res || !res.success || !app.liveAdmin.isAdmin) return;

            const modal = document.getElementById('onlineUsersModal');
            const subtitle = document.getElementById('onlineUsersModalSubtitle');
            const body = document.getElementById('onlineUsersModalBody');
            if (!modal || !body) return;

            const users = Array.isArray(res.users) ? res.users : [];

            if (subtitle) {
                subtitle.textContent =
                    `${users.length} conexiones activas · Actualizado ahora`;
            }

            if (!users.length) {
                body.innerHTML =
                    '<div class="admin-empty-state">No hay usuarios conectados.</div>';
            } else {
                body.innerHTML = users.map(user => {
                    const name = window.escapeHtml(user.username || 'Anónimo');
                    const rank = window.escapeHtml(user.rankLabel || 'Invitado');
                    const screen = window.escapeHtml(
                        app.liveAdmin.screenLabels[user.screen] ||
                        user.screen ||
                        'Hub Principal'
                    );
                    const room = user.roomId
                        ? ` · Sala ${window.escapeHtml(user.roomId)}`
                        : '';

                    return `
                        <div class="admin-record-card">
                            <div class="admin-record-top">
                                <span class="admin-record-source">${rank}</span>
                                <span class="admin-record-date">🟢 Conectado</span>
                            </div>
                            <div class="admin-record-summary">${name}</div>
                            <div class="admin-record-meta">${screen}${room}</div>
                        </div>
                    `;
                }).join('');
            }

            modal.classList.remove('hidden');
        });
    },

    closeOnlineModal: () => {
        const modal = document.getElementById('onlineUsersModal');
        if (modal) modal.classList.add('hidden');
    },

    gameLabels: {
        impostor: 'El Impostor',
        lobo: 'El Lobo',
        anecdotas: 'Anécdotas',
        elmas: 'El MÁS...',
        tabu: 'Tabú',
        pinturilloImp: 'El Falso Artista',
        cifrasyletras: 'Cifras y Letras',
        orden: 'Orden',
        torres: 'Torres',
        perfilia: 'PERFILIA',
        unanimix: 'UNANIMIX',
        axf: 'A-X-F',
        subastax: 'SUBASTAX',
        trivial: 'Trivial',
        fiesta: 'Fiesta'
    },
    screenLabels: {
        hubScreen: 'Hub Principal',
        loginScreen: 'Selección de Sala',
        profileScreen: 'Pasaporte / Perfil',
        statsSelectionScreen: 'Menú de Estadísticas',
        authAdminScreen: 'Panel de Admins',
        impostorLobby: 'Lobby · Impostor',
        impostorGame: 'Partida · Impostor',
        tabuLobby: 'Lobby · Tabú',
        tabuGame: 'Partida · Tabú',
        elmasLobby: 'Lobby · El MÁS...',
        elmasGame: 'Partida · El MÁS...',
        ordenLobby: 'Lobby · Orden',
        ordenGame: 'Partida · Orden',
        anecdotasLobby: 'Lobby · Anécdotas',
        anecdotasGame: 'Partida · Anécdotas',
        cylLobby: 'Lobby · Cifras y Letras',
        cylGame: 'Partida · Cifras y Letras',
        pintuLobby: 'Lobby · Falso Artista',
        pintuGame: 'Partida · Falso Artista',
        torresLobby: 'Lobby · Torres',
        torresGame: 'Partida · Torres',
        perfiliaScreen: 'PERFILIA',
        unanimixScreen: 'UNANIMIX',
        axfScreen: 'A-X-F',
        subastaxScreen: 'SUBASTAX',
        musScreen: 'Mus',
        fifaScreen: 'FIFA',
        contextoScreen: 'Contexto',
        wordleScreen: 'Wordle',
        sudokuScreen: 'Sudoku',
        torneosLobby: 'Torneos',
        torneosViewScreen: 'Vista de Torneo',
        darkstoriesScreen: 'Dark Stories',
        beberScreen: 'Beber',
        pointsScreen: 'Ranking de Xarcoins',
        tierlistScreen: 'Tier List',
        analyticsScreen: 'Analytics'
    },
    formatElapsed: (ts) => {
        if (!ts) return 'Ahora';
        const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts)) / 1000));
        if (diffSec < 60) return `${diffSec}s`;
        const mins = Math.floor(diffSec / 60);
        if (mins < 60) return `${mins}m`;
        const hrs = Math.floor(mins / 60);
        return `${hrs}h ${mins % 60}m`;
    },
    load: () => {
        app.liveAdmin.refreshAuthorization((res) => {
            if (res && res.success) app.liveAdmin.render(res);
        });
    },
    closeRoom: (game, roomId) => {
        if (!game || !roomId) return;
        const label = app.liveAdmin.gameLabels[game] || game;
        if (!confirm(`¿Cerrar la sala "${roomId}" de ${label} y expulsar a sus jugadores?`)) return;
        socket.emit('admin:closeRoom', { game, roomId, sessionToken: app.getSessionToken() }, (res) => {
            if (!res || !res.success) {
                return alert('❌ ' + (res?.error || 'No se pudo cerrar la sala.'));
            }
            socket.emit('requestHubRooms');
            app.liveAdmin.load();
        });
    },
    render: (data) => {
        app.liveAdmin.isAdmin = true;
        app.liveAdmin.setBadgeAdminAccess(true);
        const rooms = Array.isArray(data.rooms) ? data.rooms : [];
        const users = Array.isArray(data.users) ? data.users : [];
        const onlineCount = Math.max(users.length, Number(data.onlineCount) || 0);

        const onlineBadge = document.getElementById('adminLiveOnlineBadge');
        const roomsBadge = document.getElementById('adminLiveRoomsBadge');
        if (onlineBadge) onlineBadge.textContent = `🟢 ${onlineCount} online`;
        if (roomsBadge) roomsBadge.textContent = `🎮 ${rooms.length} ${rooms.length === 1 ? 'sala activa' : 'salas activas'}`;

        const roomsEl = document.getElementById('adminLiveRoomsList');
        if (roomsEl) {
            if (rooms.length === 0) {
                roomsEl.innerHTML = '<div class="admin-empty-state">No hay ninguna sala abierta en este momento.</div>';
            } else {
                roomsEl.innerHTML = rooms.map(r => {
                    const emoji = ROOM_EMOJIS[r.game] || '🎮';
                    const gameTitle = window.escapeHtml(app.liveAdmin.gameLabels[r.game] || r.game);
                    const safeRoomId = window.escapeHtml(r.id);
                    const safeGame = window.escapeHtml(r.game);
                    const statusText = window.escapeHtml(r.status || 'LOBBY');
                    const isPlaying = String(r.status || '').toUpperCase().includes('JUGANDO');
                    const statusColor = isPlaying ? '#facc15' : '#38bdf8';
                    const names = Array.isArray(r.playerNames) && r.playerNames.length > 0
                        ? r.playerNames.map(n => window.escapeHtml(n)).join(', ')
                        : 'Sin jugadores conectados';
                    const elapsed = app.liveAdmin.formatElapsed(r.createdAt);

                    return `
                        <div class="admin-record-card" style="border-left: 3px solid ${statusColor};">
                            <div class="admin-record-top">
                                <span class="admin-record-source" style="color:${statusColor};">${emoji} ${gameTitle} · ${statusText}</span>
                                <span class="admin-record-date">⏱️ ${elapsed}</span>
                            </div>
                            <div class="admin-record-summary">Sala: ${safeRoomId} (${Number(r.players) || 0} jug.)</div>
                            <div class="admin-record-bottom">
                                <div class="admin-record-meta">👥 ${names}</div>
                                <div class="admin-record-actions">
                                    <button type="button" class="admin-act-del" data-game="${safeGame}" data-room="${safeRoomId}" onclick="app.liveAdmin.closeRoom(this.dataset.game, this.dataset.room)">🗑️ Cerrar sala</button>
                                </div>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }

        const usersEl = document.getElementById('adminLiveUsersList');
        if (usersEl) {
            if (users.length === 0) {
                usersEl.innerHTML = '<div class="admin-empty-state">Sin conexiones activas.</div>';
            } else {
                const rankColors = {
                    ADMIN: '#facc15',
                    WHITELIST: '#2dd4bf',
                    HABITUAL: '#a78bfa',
                    REGISTERED: '#4ade80',
                    ANONYMOUS: '#94a3b8'
                };
                usersEl.innerHTML = users.map(u => {
                    const safeName = window.escapeHtml(u.username || 'Anónimo');
                    const rankColor = rankColors[u.rank] || '#94a3b8';
                    const rankLabel = window.escapeHtml(u.rankLabel || 'Invitado');
                    const screenText = window.escapeHtml(app.liveAdmin.screenLabels[u.screen] || u.screen || 'Hub Principal');
                    const roomInfo = u.roomId ? ` · Sala <strong>${window.escapeHtml(u.roomId)}</strong>` : '';
                    const elapsed = app.liveAdmin.formatElapsed(u.connectedAt);
                    const avatarHtml = (window.UserAvatar && u.username && u.username !== 'Anónimo')
                        ? window.UserAvatar.render(u.username, 22)
                        : '';

                    return `
                        <div class="admin-record-card">
                            <div class="admin-record-top">
                                <span class="admin-record-source" style="color:${rankColor};">${rankLabel}</span>
                                <span class="admin-record-date">🟢 ${elapsed}</span>
                            </div>
                            <div class="admin-record-summary" style="display:flex; align-items:center; gap:8px;">
                                ${avatarHtml}
                                <span>${safeName}</span>
                            </div>
                            <div class="admin-record-bottom">
                                <div class="admin-record-meta">📍 ${screenText}${roomInfo}</div>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }
    }
};

socket.on('admin:liveStatusData', (data) => {
    if (!app.liveAdmin) return;
    if (app.currentScreenId === 'authAdminScreen') {
        app.liveAdmin.render(data);
    }
    const modal = document.getElementById('onlineUsersModal');
    const body = document.getElementById('onlineUsersModalBody');
    const subtitle = document.getElementById('onlineUsersModalSubtitle');
    if (modal && !modal.classList.contains('hidden') && body && Array.isArray(data?.users)) {
        const users = data.users;
        if (subtitle) subtitle.textContent = `${users.length} conexiones activas · En vivo`;
        body.innerHTML = users.length ? users.map(user => {
            const name = window.escapeHtml(user.username || 'Anónimo');
            const rank = window.escapeHtml(user.rankLabel || 'Invitado');
            const screen = window.escapeHtml(app.liveAdmin.screenLabels[user.screen] || user.screen || 'Hub Principal');
            const room = user.roomId ? ` · Sala ${window.escapeHtml(user.roomId)}` : '';
            return `<div class="admin-record-card"><div class="admin-record-top"><span class="admin-record-source">${rank}</span><span class="admin-record-date">🟢 Conectado</span></div><div class="admin-record-summary">${name}</div><div class="admin-record-meta">${screen}${room}</div></div>`;
        }).join('') : '<div class="admin-empty-state">No hay usuarios conectados.</div>';
    }
});

socket.on('initSetup', (data) => { if(data.categories) app.categoriesCache = data.categories; });
socket.on('onlineUsersCount', (count) => {
    const el = document.getElementById('hubOnlineCountText');
    if (!el) return;
    const total = Math.max(0, Number(count) || 0);
    el.textContent = `${total} online`;
});
socket.emit('requestOnlineCount');

socket.on('torneos_forceRefresh', () => {
    if (app.currentRoom === 'torneos' || !document.getElementById('torneosLobby').classList.contains('hidden') || !document.getElementById('torneosViewScreen').classList.contains('hidden')) {
        socket.emit('torneos_requestData', app.myPlayerName);
    }
});

app.musWhitelist = [];
app.isHabitual = false;
app.myTags = [];

// Sellos privados de la propia cuenta: el servidor solo los envía a sus
// sesiones (nunca a los demás jugadores).
socket.on('tags:mine', (data) => {
    const next = Array.isArray(data && data.tags) ? data.tags.filter(tag => typeof tag === 'string').slice(0, 20) : [];
    if (JSON.stringify(next) === JSON.stringify(app.myTags)) return;
    app.myTags = next;
    if (app.updateRestrictedButtons) app.updateRestrictedButtons();
    if (app.mus && typeof app.mus.applyReadOnly === 'function') app.mus.applyReadOnly();
    if (app.currentScreenId === 'hubScreen' || app.currentScreenId === 'statsSelectionScreen') {
        app.showScreen(app.currentScreenId, true);
    }
});

// El servidor avisa a cada sesión de si su cuenta tiene el rango Habitual.
socket.on('rank:habitual', (data) => {
    const next = Boolean(data && data.habitual === true);
    if (next === app.isHabitual) return;
    app.isHabitual = next;
    if (app.updateRestrictedButtons) app.updateRestrictedButtons();
    if (app.mus && typeof app.mus.applyReadOnly === 'function') app.mus.applyReadOnly();
});

socket.on('updateMusWhitelist', (list) => {
    app.musWhitelist = list;
    if (app.updateRestrictedButtons) app.updateRestrictedButtons();
    if (app.currentScreenId === 'hubScreen' || app.currentScreenId === 'statsSelectionScreen') {
        app.showScreen(app.currentScreenId, true); 
    }
});

socket.on('updateHubNews', (news) => {
    app.currentNews = news;
    const widget = document.getElementById('hubNewsWidget');
    const textEl = document.getElementById('hubNewsText');
    const contentEl = document.getElementById('hubNewsContent');
    
    // Solo mostrar el globo de noticias si estamos en la pantalla principal (Hub)
    if (widget && textEl && contentEl && app.currentScreenId === 'hubScreen') {
        textEl.innerText = news.text;
        contentEl.onclick = () => app.selectRoom(news.room);
        
        const dismissedId = localStorage.getItem('arcade_news_dismissed');
        
        if (dismissedId !== news.id) {
            widget.classList.remove('hidden');
        } else {
            widget.classList.add('hidden');
        }
    } else if (widget) {
        widget.classList.add('hidden');
    }
});

socket.on('hideHubNews', () => {
    app.currentNews = null;
    const widget = document.getElementById('hubNewsWidget');
    if (widget) widget.classList.add('hidden');
});

// --- LISTENERS DE LA BASE DE DATOS ADMIN ---
socket.on('db_admin_tables', (tables) => {
    const select = document.getElementById('dbTableSelect');
    if(!select) return;
    select.innerHTML = '<option value="">-- Seleccionar Tabla --</option>' + tables.map(t => `<option value="${window.escapeHtml(t)}">${window.escapeHtml(t)}</option>`).join('');
});

socket.on('db_admin_result', (res) => {
    const tableEl = document.getElementById('dbResultTable');
    if(!tableEl) return;
    
    if (res.error) {
        tableEl.innerHTML = `<tr><td style="color:#ff4757; padding:15px;">❌ Error: ${window.escapeHtml(res.error)}</td></tr>`;
        return;
    }
    if (res.message) {
        tableEl.innerHTML = `<tr><td style="color:#2ed573; padding:15px; font-weight:bold;">✅ ${window.escapeHtml(res.message)}</td></tr>`;
        if (res.refresh && res.table) {
            setTimeout(() => {
                document.getElementById('dbTableSelect').value = res.table;
                app.dbAdmin.loadTable();
            }, 1500);
        }
        return;
    }
    
    app.dbAdmin.lastRows = Array.isArray(res.data) ? res.data : [];
    const rows = res.data;
    if (!rows || rows.length === 0) {
        tableEl.innerHTML = `<tr><td style="color:#aaa; padding:15px; text-align:center;">La tabla está vacía o no hay resultados.</td></tr>`;
        return;
    }
    
    const cols = Object.keys(rows[0]);
    // Intenta buscar una columna clave para el botón borrar. Preferencia: id, id_unitario, name, o la primera.
    let pk = cols.find(c => ['id', 'id_unitario', 'name'].includes(c.toLowerCase())) || cols[0];
    
    let html = `<thead><tr>${cols.map(c => `<th>${window.escapeHtml(c)}</th>`).join('')}<th>Acciones</th></tr></thead><tbody>`;
    rows.forEach(r => {
        const pkValue = r[pk] == null ? '' : String(r[pk]);
        html += `<tr>${cols.map(c => `<td title="${window.escapeHtml(r[c])}">${r[c] !== null ? window.escapeHtml(r[c]) : '<i>NULL</i>'}</td>`).join('')}
        <td style="white-space:nowrap;">
        <button data-table="${window.escapeHtml(res.table)}" data-pk-column="${window.escapeHtml(pk)}" data-pk-value="${window.escapeHtml(pkValue)}" onclick="app.dbAdmin.startRowEdit(this.dataset.table, this.dataset.pkColumn, this.dataset.pkValue)" style="background:#38bdf8; padding:4px 7px; font-size:0.85em; border:none; border-radius:3px; color:#000; font-weight:bold; cursor:pointer; margin-right:4px;" title="Editar Fila">✏️</button>
        <button data-table="${window.escapeHtml(res.table)}" data-pk-column="${window.escapeHtml(pk)}" data-pk-value="${window.escapeHtml(pkValue)}" onclick="app.dbAdmin.deleteRow(this.dataset.table, this.dataset.pkColumn, this.dataset.pkValue)" style="background:#e74c3c; padding:4px 7px; font-size:0.85em; border:none; border-radius:3px; color:white; cursor:pointer;" title="Borrar Fila">❌</button>
    </td>
        </tr>`;
    });
    html += `</tbody>`;
    tableEl.innerHTML = html;
});

socket.on('db_admin_columns', (res) => {
    if(res.error) return alert(res.error);
    const area = document.getElementById('dbInsertArea');
    const fields = document.getElementById('dbInsertFields');
    document.getElementById('dbInsertTableName').innerText = res.table;
    
    fields.innerHTML = res.columns.map(c => `
        <div style="display:flex; justify-content:space-between; align-items:center;">
            <label style="color:#aaa; font-size:0.85em; width:120px; text-align:left; overflow:hidden; text-overflow:ellipsis;">${window.escapeHtml(c)}</label>
            <input type="text" class="db-insert-input" data-col="${window.escapeHtml(c)}" placeholder="Valor..." style="flex:1; padding:8px; border-radius:3px; border:none; outline:none; background:#fff; color:#000;">
        </div>
    `).join('');
    
    document.getElementById('dbCustomQueryArea').classList.add('hidden');
    area.classList.remove('hidden');
});

socket.on('adminAnnouncementList', (announcements) => {
    const listEl = document.getElementById('announcementsList');
    if (!listEl) return;
    let html = '<div style="max-height:300px; overflow-y:auto; background:#1e272e; padding:10px; border-radius:5px;">';
    if (announcements.length === 0) {
        html += '<p style="color:#aaa; text-align:center;">No hay anuncios.</p>';
    } else {
        announcements.forEach(ann => {
            const isActive = ann.active;
            const isExpired = Date.now() - ann.createdAt > 2 * 24 * 60 * 60 * 1000;
            const status = isExpired ? 'Expirado' : (isActive ? 'Activo' : 'Inactivo');
            const statusColor = isExpired ? '#ff4757' : (isActive ? '#2ed573' : '#ffa502');
            html += `
                <div style="background:#333; padding:10px; margin-bottom:10px; border-radius:5px; border-left:4px solid ${statusColor};">
                    <p style="margin:0 0 5px 0; color:#fff; font-size:0.9em;">${window.escapeHtml(ann.text)}</p>
                    <p style="margin:0; color:#aaa; font-size:0.8em;">Sala: ${window.escapeHtml(ann.room)} | Estado: <span style="color:${statusColor};">${status}</span></p>
                    <div style="display:flex; gap:5px; margin-top:5px;">
                        <button data-announcement-id="${window.escapeHtml(ann.id)}" onclick="app.auth.toggleAnnouncement(this.dataset.announcementId)" style="background:${isActive ? '#ffa502' : '#2ed573'}; padding:4px 8px; font-size:0.8em; border:none; border-radius:3px; color:white; cursor:pointer;">${isActive ? 'Desactivar' : 'Activar'}</button>
                        <button data-announcement-id="${window.escapeHtml(ann.id)}" onclick="app.auth.deleteAnnouncement(this.dataset.announcementId)" style="background:#e74c3c; padding:4px 8px; font-size:0.8em; border:none; border-radius:3px; color:white; cursor:pointer;">Eliminar</button>
                    </div>
                </div>
            `;
        });
    }
    html += '</div>';
    listEl.innerHTML = html;
});

socket.on('adminAnnouncementResult', (res) => {
    if (res.error) {
        alert('Error: ' + res.error);
    } else {
        alert(res.message);
        app.auth.loadAnnouncements();
        app.auth.hideAddAnnouncementForm();
    }
});

if (window.UserAvatar && typeof window.UserAvatar.onChange === 'function') {
    window.UserAvatar.onChange(() => {
        if (app.currentScreenId === 'profileScreen' && typeof app.renderProfileScreen === 'function') {
            app.renderProfileScreen();
        }
    });
}

window.onload = function() {
    if (!localStorage.getItem('legal_accepted')) {
        const banner = document.getElementById('legalBanner');
        if (banner) banner.classList.remove('hidden');
    }
    history.replaceState({ screen: 'hubScreen' }, '', window.location.href);

    app.initFloatingWidget();
    app.compactBackNavs();
    if(app.feedback && app.feedback.init) app.feedback.init();
    
    const savedGlobalName = localStorage.getItem('global_username');
    if (savedGlobalName) {
        let correctedName = savedGlobalName.toLowerCase();
        
        if (correctedName !== 'administrador m') {
            correctedName = correctedName.replace(/[^a-z0-9]/g, '');
        }

        if (correctedName.length > 0) {
            localStorage.setItem('global_username', correctedName);
            app.myPlayerName = correctedName; 
            
            app.restoreAuthSession((restored) => {
                if (!restored) {
                    app.isAuthenticatedUser = false;
                }
                if (typeof app.updateRestrictedButtons === 'function') app.updateRestrictedButtons();
                if (app.currentScreenId) app.showScreen(app.currentScreenId, true);
            });
            
            socket.emit('registerVisit', correctedName);
        } else {
            localStorage.removeItem('global_username');
            app.myPlayerName = null;
            socket.emit('registerVisit', 'Anónimo'); 
        }
    } else {
        socket.emit('registerVisit', 'Anónimo');
    }

    const nameInput = document.getElementById('username');
    if (nameInput) {
        nameInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                app.saveNameAndContinue();
            }
        });
    }

    socket.emit('requestHubRooms');
    socket.emit('requestMusWhitelist'); 
    socket.emit('requestHubNews'); // Solicitamos la noticia actual al cargar
    
    setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        const hub = document.getElementById('hubScreen');
        const login = document.getElementById('loginScreen');
        if ((hub && !hub.classList.contains('hidden')) ||
            (login && !login.classList.contains('hidden'))) {
            socket.emit('requestHubRooms');
        }
    }, 15000);

    const activeSession = app.findActiveSession();
    if (activeSession) {
        app.selectRoom(activeSession);
    } else {
        app.showScreen('hubScreen');
    }
};



let _hasConnectedOnce = false;
socket.on('connect', () => {
    if (!_hasConnectedOnce) {
        _hasConnectedOnce = true;
        return;
    }
    if (app && typeof app.restoreAuthSession === 'function') {
        app.restoreAuthSession();
    }
    if (app && typeof app.resumeActiveRoom === 'function') {
        app.resumeActiveRoom();
    }
});

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        if (!socket.connected) {
            // La reconexión dispara 'connect', que ya restaura la sesión.
            socket.connect();
        } else if (app && app.currentRoom === 'guerra7') {
            // El socket sigue vivo: basta con refrescar el estado.
            // Un rejoin aquí es innecesario.
            app.guerra7Campaign?.resync?.();
        } else if (app && typeof app.resumeActiveRoom === 'function') {
            app.resumeActiveRoom();
        }
    }
});


socket.on('admin_registry_result', (res) => {
    const listEl = document.getElementById('regResultsContainer');
    const countEl = document.getElementById('regAdminCount');
    if (!listEl) return;

    if (res.error) {
        listEl.innerHTML = '<div class="admin-empty-state" style="color:#f87171;">Error: ' + window.escapeHtml(res.error) + '</div>';
        return;
    }

    if (Array.isArray(res.records)) {
        app.regAdmin.records = res.records;
        if (countEl) countEl.textContent = res.records.length + ' registro(s)';

        if (!res.records.length) {
            listEl.innerHTML = '<div class="admin-empty-state">No hay registros que coincidan con el filtro.</div>';
            return;
        }

        const formatShortDate = (rawDate) => {
            if (!rawDate) return '';
            const d = new Date(rawDate);
            if (Number.isNaN(d.getTime())) return String(rawDate).slice(0, 16);
            const pad = n => String(n).padStart(2, '0');
            return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
        };

        listEl.innerHTML = res.records.map((r, idx) => {
            const metaParts = [];
            if (r.players) metaParts.push('Jugadores: ' + r.players);
            if (r.room) metaParts.push('Sala: ' + r.room);
            const dateStr = formatShortDate(r.date);

            return '<div class="admin-record-card">' +
                '<div class="admin-record-top">' +
                    '<span class="admin-record-source">' + window.escapeHtml(r.sourceLabel) + '</span>' +
                    (dateStr ? '<span class="admin-record-date">' + window.escapeHtml(dateStr) + '</span>' : '') +
                '</div>' +
                '<div class="admin-record-summary">' + window.escapeHtml(r.summary) + '</div>' +
                '<div class="admin-record-bottom">' +
                    '<span class="admin-record-meta">' + window.escapeHtml(metaParts.join(' · ') || r.table) + '</span>' +
                    '<div class="admin-record-actions">' +
                        '<button type="button" class="admin-act-edit" onclick="app.regAdmin.startEdit(' + idx + ')">Editar</button>' +
                        '<button type="button" class="admin-act-del" onclick="app.regAdmin.deleteItem(' + idx + ')">Borrar</button>' +
                    '</div>' +
                '</div>' +
            '</div>';
        }).join('');
    }
});

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && window.app && typeof window.app.closePlayerProfile === 'function') {
            window.app.closePlayerProfile();
        }
    });
}
