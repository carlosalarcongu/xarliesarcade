// public/js/main.js
if (!localStorage.getItem('arcade_uuid')) {
    localStorage.setItem('arcade_uuid', 'id-' + Math.random().toString(36).substr(2, 9) + Date.now().toString(36));
}
window.arcadeUUID = localStorage.getItem('arcade_uuid');

window.socket = io({ auth: { uuid: window.arcadeUUID } });
const socket = window.socket;
if (window.UserAvatar && typeof window.UserAvatar.attachSocket === 'function') window.UserAvatar.attachSocket(socket);

const GAME_RULES = {
    isoitil: `🧠 ISO & ITIL CHALLENGE\n\n🎯 Objetivo:\nDemuestra tus conocimientos sobre ISO/IEC 20009, ISO/IEC 25000 (SQuaRE) e ITIL 4 en partidas multijugador.\n\n🕹️ Modalidades:\n• Clásico (Test): Acierta cuanto antes para sumar hasta 1.500 pts.\n• Ahorcado: Adivina el término técnico letra a letra.\n• Tabú ISO/ITIL: Explica el concepto sin decir las palabras prohibidas.\n• La Ruleta: Gira, compra vocales (150 pts) y resuelve el panel.\n\n👥 Equipos:\nPuedes jugar de forma individual o repartir la sala en equipos aleatorios o manuales.`,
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
    consejo: `🦉 CONSEJO DE SABIOS\n--------------------------------\nHerramienta para gestionar debates o decisiones.\n\n1. Añade a los "Sabios" (jugadores) en la lista superior.\n2. Elige un tema (Filosofía, Salseo, Dilemas...).\n3. Pulsa "Pregunta" para sacar un tema de conversación al azar.\n4. Pulsa "Elegido" para seleccionar aleatoriamente a uno de los sabios para que empiece a hablar.`,
    tecnico: `🛠️ AYUDA TÉCNICA\n================================\n\n🔑 ADMINISTRADOR (Admin)\nNo hay contraseñas.\n1. Primer Llegado: Si entras a una sala vacía, eres Admin (👑).\n2. Nombres Clave: Entra como "Admin" para ser Administrador de una sala.\n3. Poderes: Configurar partida, Kick (Echar), Kill (Matar en juego) y Reset.\n\n♻️ SISTEMA\n- Sala Vacía: Si todos salen, la sala se reinicia (Soft Reset).\n- Reconexión: Si cierras y vuelves, el sistema te recuerda. Para cambiar de nombre o sala, pulsa "❌ Salir"(botón ROJO) arriba.\n- Observador: Si entras a una partida empezada, podrás mirar pero no votar.\n\n⚠️ SOLUCIÓN DE PROBLEMAS\n1. ¿No hay botón empezar?: No eres admin. Que el admin salga y entre, o entra tú con nombre "Admin".\n2. Pantalla pillada: Refresca el navegador. Si no funciona: Pide al Administrador que pulse "Reset" o "Finalizar".\n3. Tarjeta cortada: Gira el móvil o sal del modo escritorio (tres puntitos: "Vista" (o "Versión") para ordenador).\n4. Lag: Recarga la página (F5). No perderás tu puesto.`
};

const ROOM_EMOJIS = {
    isoitil: "🧠", impostor: "🕵️", lobo: "🐺", anecdotas: "📜", elmas: "🏆", tabu: "🚫",
    pinturilloImp: "🎨", cifrasyletras: "🔣", feedback: "💌", orden: "🎌", 
    consejo: "🦉", fiesta: "🎉", torres: "🗼", darkstories: "📖", beber: "🍻", analytics: "📈"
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

    syncSession: () => {
        const token = app.getSessionToken();
        if (token && app.myPlayerName) {
            socket.emit('updateSession', {
                token,
                username: app.myPlayerName,
                isAuthenticated: app.isAuthenticatedUser
            });
        }
    },

    closePlayerProfile: () => {
        const modal = document.getElementById('playerProfileModal');
        if (modal) modal.classList.add('hidden');
    },

    openPlayerProfile: (playerName, opts = {}) => {
        const rawName = String(playerName || '').trim();
        if (!rawName) return;
        const key = rawName.toLowerCase();

        const modal = document.getElementById('playerProfileModal');
        const body = document.getElementById('playerProfileBody');
        if (!modal || !body) {
            if (window.UserAvatar && typeof window.UserAvatar.openEditor === 'function') {
                window.UserAvatar.openEditor(rawName);
            }
            return;
        }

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
                WHITELIST: { label: '⭐ VIP Mus', bg: 'rgba(56, 189, 248, 0.16)', border: '#38bdf8', color: '#7dd3fc' },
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

            let html = '' +
                '<div style="display:flex; align-items:center; gap:14px; padding-right:28px; margin-bottom:14px;">' +
                    '<div style="flex-shrink:0; filter:drop-shadow(0 6px 14px rgba(0,0,0,0.45));">' + avatarSvg + '</div>' +
                    '<div style="min-width:0; flex:1;">' +
                        '<div style="font-size:1.25em; font-weight:900; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + esc(displayName) + '</div>' +
                        '<div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-top:5px;">' +
                            rankBadgeHtml(rankCode) +
                            (pointsVal !== null ? '<span style="font-size:0.75em; font-weight:800; padding:3px 9px; border-radius:999px; background:rgba(245,158,11,0.16); border:1px solid rgba(245,158,11,0.5); color:#fbbf24;">🪙 ' + pointsVal + ' pts</span>' : '') +
                        '</div>' +
                    '</div>' +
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
                        : '<div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span>Visitas en esta sala:</span><strong style="color:#fff;">' + (roomVisits ?? 0) + '</strong></div>' +
                          '<div style="display:flex; justify-content:space-between; margin-bottom:4px;"><span>Visitas totales Arcade:</span><strong style="color:#fff;">' + (totalVisits ?? 0) + '</strong></div>' +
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
                if (app.currentScreenId === 'authAdminScreen' && app.auth) {
                    socket.emit('getAuthRequests', app.myPlayerName);
                    app.dbAdmin.init();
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
        const isSuperAdmin = app.isAuthenticatedUser === true && ['administrador m', 'administrador g', 'administrador de mus', 'xarlie', 'musero', 'japa'].includes(lowerName);
        if (isSuperAdmin) {
            return { code: 'ADMIN', label: 'Super Admin', badge: '👑 Super Admin', color: '#f1c40f' };
        }
        const inWhitelist = app.isAuthenticatedUser === true && Array.isArray(app.musWhitelist) && app.musWhitelist.includes(lowerName);
        if (inWhitelist) {
            return { code: 'WHITELIST', label: 'Whitelist', badge: '⭐ Whitelist', color: '#00cec9' };
        }
        if (app.isAuthenticatedUser === true && lowerName) {
            return { code: 'REGISTERED', label: 'Registrado', badge: '✅ Registrado', color: '#2ed573' };
        }
        return { code: 'ANONYMOUS', label: 'Invitado', badge: '👤 Invitado', color: '#a4b0be' };
    },

    canCreateRoomsClient: () => true,

    updateRestrictedButtons: () => {
        const rank = app.getUserRank();
        const hasWhitelistAccess = rank.code === 'ADMIN' || rank.code === 'WHITELIST';

        const musCard = document.getElementById('cardMusStats');
        const musIcon = document.getElementById('musLockIcon');
        if (musCard) {
            if (!hasWhitelistAccess) {
                musCard.classList.add('disabled');
                if (musIcon) musIcon.textContent = '🔒';
                musCard.onclick = () => {
                    alert("🔒 Acceso Restringido.\nSolo usuarios verificados en la Whitelist pueden acceder a Mus.");
                };
            } else {
                musCard.classList.remove('disabled');
                if (musIcon) musIcon.textContent = '➜';
                musCard.onclick = () => app.selectRoom('mus');
            }
        }

        const btn = document.getElementById('tierlistBtn');
        const tlIcon = document.getElementById('tierlistLockIcon');
        if (btn) {
            if (!hasWhitelistAccess) {
                btn.classList.add('disabled');
                if (tlIcon) tlIcon.textContent = '🔒';
                btn.onclick = () => {
                    alert("🔒 Acceso Restringido.\nSolo usuarios verificados en la Whitelist pueden acceder a la Tier List.");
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
                if (app.regAdmin) app.regAdmin.load();
                if (app.points) app.points.loadAdminCandidates();
                app.auth.loadAnnouncements();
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

    initFloatingWidget: () => {
        const widget = document.getElementById('floatingUserWidget');
        if (!widget) return;
        let isDragging = false;
        let hasMoved = false;
        let offsetX = 0;
        let offsetY = 0;
        let startX = 0;
        let startY = 0;

        const startDrag = (x, y) => {
            isDragging = true;
            hasMoved = false;
            startX = x;
            startY = y;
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
        document.getElementById('isoitilScreen')?.classList.add('hidden');
        if(app.fiesta && app.fiesta.hideAll) app.fiesta.hideAll(); 
        else {
             const fIds = ['fiestaMenu', 'fiestaGameORACULO', 'fiestaGameRONDA', 'fiestaGamePUERTA', 'fiestaGameACUSADO', 'fiestaGameCONEXION', 'fiestaGameCADENA'];
             fIds.forEach(id => document.getElementById(id)?.classList.add('hidden'));
        }
    },

    showScreen: (id, skipHistory = false) => {
        const screens = [
            'hubScreen', 'loginScreen', 'feedbackScreen', 
            'impostorLobby', 'impostorGame', 
            'loboLobby', 'loboGame', 
            'anecdotasLobby', 'anecdotasGame', 
            'elmasLobby', 'elmasGame', 
            'tabuLobby', 'tabuGame', 
            'pinturilloImpLobby', 'pinturilloImpGame', 
            'cylLobby', 'cylGame', 
            'ordenLobby', 'ordenGame',
            'giveScreen', 'musScreen',
            'contextoScreen', 'sudokuScreen', 'consejoScreen',
            'fiestaScreen', 'isoitilScreen', 'statsSelectionScreen',
            'fifaScreen', 'torresLobby', 'torresGame',
            'darkstoriesScreen', 'beberScreen', 'beberStatsScreen',
            'analyticsScreen', 'authAdminScreen', 'tierlistScreen', 'profileScreen', 'pointsScreen',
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

        const widget = document.getElementById('floatingUserWidget');
        const widgetText = document.getElementById('floatingUserText');
        const btnAdminAuth = document.getElementById('btnAdminAuth');
        const btnHubAnalytics = document.getElementById('btnHubAnalytics'); 
        
        if (id === 'hubScreen') {
            const lowerName = (app.myPlayerName || '').toLowerCase();
            const isAdm = ['musero', 'administrador m', 'xarlie', 'japa'].includes(lowerName);
            
            const btnHubStats = document.getElementById('btnHubStats');

            if (isAdm && app.isAuthenticatedUser) {
                if (btnAdminAuth) btnAdminAuth.classList.remove('hidden');
                if (btnHubAnalytics) btnHubAnalytics.classList.remove('hidden');
            } else {
                if (btnAdminAuth) btnAdminAuth.classList.add('hidden');
                if (btnHubAnalytics) btnHubAnalytics.classList.add('hidden');
            }

            if (btnHubStats && (isAdm || (app.musWhitelist && app.musWhitelist.includes(lowerName)))) {
                btnHubStats.classList.remove('hidden');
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
                'analyticsScreen', 'musScreen', 'fifaScreen', 'beberScreen', 'beberStatsScreen', 
                'contextoScreen', 'consejoScreen', 'fiestaScreen', 'darkstoriesScreen', 
                'torneosLobby', 'torneosViewScreen', 'giveScreen', 'feedbackScreen', 'tierlistScreen', 'pointsScreen'
            ];
            
            const userRank = app.getUserRank();
            const miniAv = window.UserAvatar ? window.UserAvatar.render(playerName, 20) : '';

            if (profileScreens.includes(id)) {
                if (widgetText) {
                    widgetText.innerHTML = `
                        <div style="font-size:0.75em; opacity:0.9; color:${userRank.color}; font-weight:bold;">${userRank.badge}</div>
                        <div style="font-weight:bold; font-size:1.05em; color:var(--accent-green); display:inline-flex; align-items:center; gap:5px; justify-content:flex-end;">${miniAv} <span>${window.escapeHtml(playerName)}</span></div>
                    `;
                }
            } else if (globalScreens.includes(id) || !app.currentRoom) {
                if (widgetText) {
                    widgetText.innerHTML = `
                        <div style="font-size:0.72em; opacity:0.85; color:${userRank.color}; font-weight:bold;">${userRank.badge}</div>
                        <div style="font-weight:bold; font-size:1.05em; color:var(--accent-green); display:inline-flex; align-items:center; gap:5px; justify-content:flex-end;">${miniAv} <span>${window.escapeHtml(playerName)}</span></div>
                    `;
                }
            } else {
                // Estado 3: En una sala de juego
                const roomDisplayNames = {
                    'impostor': 'El Impostor', 'tabu': 'Tabú', 'elmas': 'El MÁS...',
                    'orden': 'Orden', 'anecdotas': 'Anécdotas', 'cifrasyletras': 'Cifras y Letras',
                    'pinturilloImp': 'El Falso Artista', 'torres': 'Torres', 'trivial': 'Trivial', 'isoitil': 'ISO & ITIL Challenge'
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
        const rooms = ['impostor', 'lobo', 'anecdotas', 'elmas', 'tabu', 'pinturilloImp', 'cifrasyletras', 'orden', 'torres'];
        for (let r of rooms) {
            if (localStorage.getItem(r + '_playerId') && localStorage.getItem(r + '_roomId')) return r;
        }
        return null;
    },


    resumeActiveRoom: () => {
        if (app.currentRoom === 'isoitil' && app.isoitil && typeof app.isoitil.resumeSession === 'function') {
            app.isoitil.resumeSession();
            return;
        }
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
        if (app.myPlayerName) {
            socket.emit('registerRoomVisit', { name: app.myPlayerName, room: room });
        }

        // 1. SALAS GLOBALES (No requieren crear sala ni unirse a un lobby)
        const globalRooms = ['feedback', 'mus', 'give', 'contexto', 'sudoku', 'consejo', 'fiesta', 'trivial', 'fifa', 'darkstories', 'beber', 'analytics', 'tierlist', 'points'];

        if (globalRooms.includes(room)) {
            if(room === 'mus') { app.showScreen('musScreen'); if(app.mus.init) app.mus.init(); return; }
            if(room === 'fifa') { app.showScreen('fifaScreen'); if(app.fifa.init) app.fifa.init(); return; }
            if(room === 'give') { app.showScreen('giveScreen'); return; }
            if(room === 'trivial') { if(app.trivial.init) app.trivial.init(); return; }
            if(room === 'contexto') { app.showScreen('contextoScreen'); if(app.contexto.init) app.contexto.init(); return; }
            if(room === 'sudoku') { app.showScreen('sudokuScreen'); if(app.sudoku.init) app.sudoku.init(); return; }
            if(room === 'feedback') { if(app.feedback.populateCats) app.feedback.populateCats(); return app.showScreen('feedbackScreen'); }
            if(room === 'darkstories') { app.showScreen('darkstoriesScreen'); if(app.darkstories.init) app.darkstories.init(); return; }
            if(room === 'beber') { app.showScreen('beberScreen'); if(app.beber.init) app.beber.init(); return; }
            if(room === 'analytics') { app.showScreen('analyticsScreen'); if(app.analytics.init) app.analytics.init(); return; }
            if(room === 'points') { app.showScreen('pointsScreen'); if(app.points && app.points.init) app.points.init(); return; }
            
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
        if (room === 'isoitil') {
            app.currentRoom = 'isoitil';
            let savedIso = null;
            try { savedIso = JSON.parse(localStorage.getItem('isoItilChallengeSession') || 'null'); } catch (_) {}
            if (savedIso && savedIso.code && savedIso.token) {
                app.showScreen('isoitilScreen');
                if (app.isoitil && app.isoitil.init) app.isoitil.init(true);
                return;
            }
            socket.emit('requestHubRooms');
            app.renderLoginScreen('isoitil');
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
        const DISPLAY_NAMES = { isoitil: "ISO & ITIL Challenge", impostor: "El Impostor", elmas: "El MÁS...", tabu: "Tabú", anecdotas: "Anécdotas", cifrasyletras: "Cifras y Letras", pinturilloImp: "Falso Artista" };
        const roomName = room ? (DISPLAY_NAMES[room] || (room.charAt(0).toUpperCase() + room.slice(1))) : "Perfil";
        
        if(titleEl) titleEl.innerText = `${roomName} ${emoji}`;
        
        const rulesDiv = document.getElementById('loginRulesArea');
        const rulesText = document.getElementById('loginRulesText');
        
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

        const isoOpts = document.getElementById('isoitilCreateOptions');
        if (isoOpts) isoOpts.classList.toggle('hidden', room !== 'isoitil');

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
        const input = document.getElementById('username');
        if(input) input.value = "";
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
            if (app.currentRoom === 'isoitil') {
                if (targetId && targetId !== 'NEW') {
                    app.isoitil.joinRoomByCapital(targetId, name);
                } else {
                    app.isoitil.createGame();
                }
            } else if (app.currentRoom) {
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
        const avatarHtml = window.UserAvatar ? window.UserAvatar.render(name, 84) : '<div style="font-size:3em;">👤</div>';

        const perksHtml = isVerified
            ? `<ul style="list-style:none; padding:0; margin:12px 0 0 0; text-align:left; font-size:0.88em; color:#dfe6e9; display:flex; flex-direction:column; gap:6px;">
                    <li>✅ Nickname protegido con contraseña</li>
                    <li>✅ Crear y unirse a todas las salas de juego</li>
                    <li>✅ Personalizar tu propio Monigote</li>
                    <li>✅ Crear torneos personalizados</li>
                    <li>${(rank.code === 'WHITELIST' || rank.code === 'ADMIN') ? '✅ Acceso a Mus y Tier List (Whitelist)' : '🔒 Mus y Tier List (requiere Whitelist)'}</li>
               </ul>`
            : `<ul style="list-style:none; padding:0; margin:12px 0 0 0; text-align:left; font-size:0.88em; color:#dfe6e9; display:flex; flex-direction:column; gap:6px;">
                    <li>✅ Crear y unirse a todas las salas de juego</li>
                    <li>✅ Consultar rankings públicos (FIFA)</li>
                    <li>🔒 Personalizar tu Monigote (requiere cuenta registrada)</li>
                    <li>🔒 Proteger tu nombre con contraseña y crear torneos</li>
               </ul>`;

        const primaryActionBtn = isVerified
            ? `<button type="button" data-player="${safeName}" onclick="window.UserAvatar && window.UserAvatar.openEditor(this.dataset.player)" class="main-btn" style="background:#8e44ad; margin-bottom:10px;">
                    🧑 Personalizar mi Monigote
               </button>`
            : `<button type="button" onclick="app.auth.openRegister()" class="main-btn" style="background:#3498db; margin-bottom:10px;">
                    📝 Registrar y Proteger mi Nombre
               </button>`;

        screen.innerHTML = `
            <div class="back-nav">
                <button onclick="app.goBackToHub(false)">⬅ Volver al Inicio</button>
            </div>

            <h2 style="color:#ffa502; margin-bottom:15px;">👤 Mi Perfil</h2>

            <div class="card ua-profile-card ${window.UserAvatar?.getProfileCardClass ? window.UserAvatar.getProfileCardClass(name) : ""}" style="max-width:440px; margin:0 auto; border:2px solid ${rank.color};">
                <div style="display:flex; flex-direction:column; align-items:center; gap:10px; padding-bottom:15px; border-bottom:1px solid rgba(255,255,255,0.12);">
                    <div style="background:rgba(15,23,42,0.85); padding:14px; border-radius:50%; border:2px solid ${rank.color}; display:flex; align-items:center; justify-content:center;">
                        ${avatarHtml}
                    </div>
                    <div style="font-size:1.5em; font-weight:bold; color:#fff;">${window.UserAvatar?.renderName ? window.UserAvatar.renderName(name) : safeName}</div>
                    <span style="background:rgba(15,23,42,0.9); color:${rank.color}; border:1px solid ${rank.color}; padding:4px 12px; border-radius:20px; font-size:0.85em; font-weight:bold;">
                        ${rank.badge}
                    </span>
                </div>

                <div id="profilePointsBox" style="margin:14px 0; padding:11px 12px; border-radius:12px; background:rgba(15,23,42,0.88); color:#f8fafc; border:1px solid rgba(241,196,15,0.45); text-align:left;">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <span style="font-size:0.8em; font-weight:800; color:#f1c40f; text-transform:uppercase;">🏅 Puntos acumulados</span>
                        <strong id="profilePointsTotal" style="font-size:1.15em; color:#22c55e;">...</strong>
                    </div>
                    <div id="profilePointsRecent" style="margin-top:6px; font-size:0.78em; color:#cbd5e1;">Cargando historial...</div>
                </div>

                <div style="margin:15px 0;">
                    <div style="font-size:0.8em; text-transform:uppercase; letter-spacing:1px; color:var(--text-muted); text-align:left;">Permisos de tu cuenta</div>
                    ${perksHtml}
                </div>

                <div style="margin-top:20px;">
                    ${primaryActionBtn}
                    <button type="button" onclick="app.changeName()" class="main-btn" style="background:#2563eb; margin:0 0 9px;">
                        ✏️ Cambiar nombre de cuenta
                    </button>
                    <button type="button" onclick="app.logout()" class="main-btn" style="background:#57606f; margin:0;">
                        🚪 Cerrar sesión / Cambiar de cuenta
                    </button>
                </div>
            </div>
        `;

        if (socket && name && name !== 'Anónimo') {
            socket.emit('points:getPlayerHistory', { player: name, limit: 4 }, (res) => {
                const totalEl = document.getElementById('profilePointsTotal');
                const recentEl = document.getElementById('profilePointsRecent');
                if (!totalEl || !recentEl) return;
                if (!res || !res.success || !res.summary) {
                    totalEl.textContent = '0 pts';
                    recentEl.textContent = 'Sin movimientos registrados.';
                    return;
                }
                const s = res.summary;
                totalEl.textContent = `${s.totalPoints} pts`;
                totalEl.style.color = s.totalPoints >= 0 ? '#22c55e' : '#ef4444';
                if (!s.history || s.history.length === 0) {
                    recentEl.innerHTML = 'Aún no tienes movimientos de puntos. <a href="javascript:void(0)" onclick="app.selectRoom(\'points\')" style="color:#f1c40f;">Ver ranking</a>';
                } else {
                    recentEl.innerHTML = s.history.map(h => {
                        const sign = h.points >= 0 ? '+' : '';
                        const col = h.points >= 0 ? '#22c55e' : '#ef4444';
                        return `<div style="display:flex; justify-content:space-between; gap:6px; padding:2px 0;">
                            <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${window.escapeHtml(h.reason || h.source)}</span>
                            <b style="color:${col}; flex-shrink:0;">${sign}${h.points} pts</b>
                        </div>`;
                    }).join('') + `<div style="margin-top:5px; text-align:right;"><a href="javascript:void(0)" onclick="app.selectRoom(\'points\')" style="color:#f1c40f; font-weight:700;">Ver ranking completo ➜</a></div>`;
                }
            });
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
                            ? `Nombre cambiado a ${result.newName}. Se han descontado ${result.cost} puntos.`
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
                ? `Tienes un cambio gratuito disponible. Saldo actual: ${status.points} puntos.`
                : `El cambio cuesta 100 puntos. Saldo actual: ${status.points}. Próximo cambio gratuito: ${when}.`;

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

        localStorage.removeItem('arcade_session_token');
        app.sessionToken = null;
        localStorage.removeItem('global_username');
        const input = document.getElementById('username');
        if (input) input.value = '';

        app.myPlayerName = null;
        app.isAuthenticatedUser = false;
        app.currentRoom = null;
        app.currentRoomId = null;
        app.renderLoginScreen(null);
    },

    showStatsMenu: () => {
        app.showScreen('statsSelectionScreen');
    },

    goBackToHub: (forceLogout = false, skipHistory = false) => {
        if (app.mus && app.mus.resetUI) app.mus.resetUI();

        if (forceLogout) {
             const r = app.currentRoom;
             const rid = app.currentRoomId;
             if (r === 'isoitil' && app.isoitil && typeof app.isoitil.clearLocalSession === 'function') {
                 app.isoitil.clearLocalSession(true);
             } else if (r && rid) {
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
    
    impostor: {}, lobo: {}, anecdotas: {}, elmas: {}, tabu: {}, feedback: {}, pinturilloImp: {}, mus: {}, cyl: {}, orden: {}, contexto: {}, sudoku: {}, consejo: {},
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

    if (app.isoitil && typeof app.isoitil.clearLocalSession === 'function') {
        app.isoitil.clearLocalSession(false);
    }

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

socket.on('authRequestsList', (data) => {
    const list = document.getElementById('authAdminList');
    if (!list) return;
    
    const requests = data.requests || [];
    const musWhitelist = data.musWhitelist || [];
    const registeredUsers = data.registeredUsers || [];
    const superAdminAccounts = Array.isArray(data.superAdmins) ? data.superAdmins : [];
    const musPlayers = data.musPlayers || [];
    const allAppAccounts = [...superAdminAccounts, ...registeredUsers];
    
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
        <h3 class="admin-gold-title">🐄 Permisos de Mus</h3>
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

    const superAdmins = new Set(['administrador m', 'administrador g', 'administrador de mus', 'xarlie', 'musero', 'japa']);
    let usersHtml = `<div class="admin-glass-box">
        <h3 class="admin-gold-title">👥 Usuarios Registrados y Rangos (${registeredUsers.length})</h3>
        <ul style="list-style:none; padding:0; margin:0; max-height:300px; overflow-y:auto;">`;

    registeredUsers.forEach(u => {
        const uname = String(u.username || '').toLowerCase();
        const safeU = window.escapeHtml(uname);
        const isSuper = superAdmins.has(uname);
        const isWl = musWhitelist.includes(uname);
        const badge = isSuper
            ? '<span style="color:#f1c40f; font-weight:bold;">👑 Super Admin</span>'
            : isWl
                ? '<span style="color:#00cec9; font-weight:bold;">⭐ Whitelist</span>'
                : '<span style="color:#2ed573; font-weight:bold;">✅ Registrado</span>';
        const wlBtn = isSuper ? '' : isWl
            ? `<button data-u="${safeU}" onclick="socket.emit('removeMusWhitelist', {admin: app.myPlayerName, name: this.dataset.u})" style="background:#e67e22; padding:4px 8px; font-size:0.75em; width:auto; margin:0;">Quitar WL</button>`
            : `<button data-u="${safeU}" onclick="socket.emit('addMusWhitelist', {admin: app.myPlayerName, name: this.dataset.u})" style="background:#00cec9; color:#111; padding:4px 8px; font-size:0.75em; width:auto; margin:0;">+ Whitelist</button>`;
        const delBtn = isSuper ? '' : `<button data-u="${safeU}" onclick="if(confirm('¿Eliminar cuenta registrada ' + this.dataset.u + '?')) socket.emit('deleteRegisteredUser', {username: this.dataset.u})" style="background:var(--accent-red); padding:4px 8px; font-size:0.75em; width:auto; margin:0;">🗑️</button>`;

        usersHtml += `
            <li class="admin-glass-item" style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 12px; margin-bottom:8px; flex-wrap:wrap;">
                <div>
                    <b style="font-size:1em;">${safeU}</b>
                    <div style="font-size:0.8em;">${badge}</div>
                </div>
                <div style="display:flex; gap:6px; align-items:center;">${wlBtn}${delBtn}</div>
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

socket.on('hubRoomsUpdate', (rooms) => {
    const hubContainer = document.getElementById('activeRoomsList');
    if (hubContainer) {
        if (rooms.length === 0) {
            hubContainer.innerHTML = "<p style='color:var(--text-muted); font-size:0.8em'>No hay salas activas.</p>";
        } else {
            let html = "<h3>Salas Activas</h3><div class='hub-grid'>";
            rooms.forEach(r => {
                html += `
                <div class="hub-card" style="border-left-color: #00cec9; padding: 10px;" data-game="${window.escapeHtml(r.game)}" data-room="${window.escapeHtml(r.id)}" onclick="app.selectActiveRoom(this.dataset.game, this.dataset.room)">
                    <div style="font-weight:bold; color:var(--text-main);">${ROOM_EMOJIS[r.game] || '🎮'} ${window.escapeHtml(r.id)}</div>
                    <div style="font-size:0.8em; color:var(--text-muted);">${Number(r.players) || 0} Jugadores - ${window.escapeHtml(r.status)}</div>
                </div>`;
            });
            html += "</div>";
            hubContainer.innerHTML = html;
        }
    }

    const gameContainer = document.getElementById('gameActiveRooms');
    if (gameContainer && app.currentRoom) {
        const myGameRooms = rooms.filter(r => r.game === app.currentRoom);
        
        if (myGameRooms.length === 0) {
            gameContainer.innerHTML = "<p style='color:var(--text-muted); font-style:italic;'>No hay salas creadas. ¡Crea una!</p>";
        } else {
            let html = "";
            myGameRooms.forEach(r => {
                html += `
                <div class="hub-card" style="border-left-color: var(--accent-green); padding: 15px; margin-bottom:10px;" data-room="${window.escapeHtml(r.id)}" onclick="app.joinGame(this.dataset.room)">
                    <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
                        <span style="font-weight:bold; font-size:1.2em; color:var(--text-main);">${window.escapeHtml(r.id)}</span>
                        <span style="background:var(--admin-row); padding:2px 8px; border-radius:5px; font-size:0.8em; color:var(--text-muted);">${window.escapeHtml(r.status)}</span>
                    </div>
                    <div style="font-size:0.9em; color:var(--text-muted); text-align:left; width:100%; margin-top:5px;">👤 ${r.players} Jugadores${r.mode ? ' · ' + window.escapeHtml(r.mode) : ''}</div>
                </div>`;
            });
            gameContainer.innerHTML = html;
        }
    }
});

app.selectActiveRoom = (game, roomId) => {
    app.currentRoom = game;
    if (app.myPlayerName) {
        app.joinGame(roomId);
    } else {
        app.pendingRoomId = roomId; 
        app.renderLoginScreen(game);
    }
};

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
    else if (data.room === 'tabu') app.showScreen('tabuLobby');
    else if (data.room === 'pinturilloImp') app.showScreen('pinturilloImpLobby');
    else if (data.room === 'cifrasyletras') app.showScreen('cylLobby');
    else if (data.room === 'orden') app.showScreen('ordenLobby');
    else if (data.room === 'consejo') app.showScreen('consejoScreen');
    else if (data.room === 'torres') app.showScreen('torresLobby');
    else if (data.room === 'fiesta') {
        app.showScreen('fiestaScreen');
        app.forceFiestaStyles();
        setTimeout(() => {
            if (app.fiesta && app.fiesta.init) app.fiesta.init();
        }, 100);
    }
});

socket.on('joinError', (msg) => { alert("⛔ " + msg); });

socket.on('sessionExpired', () => {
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

socket.on('initSetup', (data) => { if(data.categories) app.categoriesCache = data.categories; });

socket.on('torneos_forceRefresh', () => {
    if (app.currentRoom === 'torneos' || !document.getElementById('torneosLobby').classList.contains('hidden') || !document.getElementById('torneosViewScreen').classList.contains('hidden')) {
        socket.emit('torneos_requestData', app.myPlayerName);
    }
});

app.musWhitelist = [];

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
            socket.connect();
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
