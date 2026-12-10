app.mus = {
    data: null,
    chartInstance: null,
    currentRoom: "Entre Nosotros (Las monjas)", 
    
    // Estados de visualización
    dayByDayActive: false,
    dayByDayLimit: 0,
    min3RoundsActive: false,
    normalizeActive: false,
    metricMode: 'wr',
    rankingMode: 'individual',
    situationDraft: {
        players: ['', '', '', ''],
        manoIndex: 0,
        eightKings: true,
        hands: [[], [], [], []],
        activeSeat: 0,
        chicos1: 0,
        chicos2: 0,
        tantos1: 0,
        tantos2: 0,
        lance: 'grande',
        betAction: 'Órdago',
        resultText: '',
        notes: ''
    },
    rachasPlayerSelected: "",

    adminUsers: ['xarlie'],

    isAdmin: function() {
        const safeUser = (app.myPlayerName || "").toLowerCase();
        return app.isAuthenticatedUser === true && this.adminUsers.includes(safeUser);
    },
    
    // Mus es para los museros (sello privado) y el administrador.
    canCreateRoom: function() {
        return this.isAdmin() || (typeof app.hasTag === 'function' && app.hasTag('musero'));
    },

    // Ya no hay acceso de solo consulta: quien entra es musero.
    isReadOnly: function() {
        return false;
    },

    applyReadOnly: () => {
        const ro = app.mus.isReadOnly();
        document.querySelectorAll('#musScreen .mus-tavern-plus-btn, #musToggleEditBtn').forEach(el => {
            el.classList.toggle('hidden', ro);
        });
        if (ro) document.getElementById('musControlsArea')?.classList.add('hidden');
        let tag = document.getElementById('musReadOnlyTag');
        if (ro && !tag) {
            tag = document.createElement('div');
            tag.id = 'musReadOnlyTag';
            tag.className = 'mus-readonly-tag';
            tag.textContent = '👁️ Modo consulta (rango Habitual): puedes ver las estadísticas, no modificarlas.';
            tag.style.cssText = 'margin:0 0 10px; padding:6px 10px; border-radius:10px; background:rgba(124,58,237,0.18); border:1px solid #a78bfa; color:#ddd6fe; font-size:0.8em; font-weight:700; text-align:center;';
            const anchor = document.getElementById('musControlsArea');
            if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(tag, anchor);
        }
        if (tag) tag.classList.toggle('hidden', !ro);
    },

    emojis: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🐛','🦋','🐌','🐞','🐜','🦟','🦗','🕷','🕸','🐢','🐍','🦎','🦖','🦕','🐙','🦑','🦐','🦞','🦀','🐡','🐠','🐟','🐬','🐳','🐋','🦈','🐊','🐅','🐆','🦓','🦍','🦧','🐘','🦛','🦏','🐪','🐫','🦒','🦘','🐃','🐂','🐄','🐎','🐖','🐏','🐑','🦙','🐐','🦌','🐕','🐩','🦮','🐕‍🦺','🐈','🐈‍⬛','🐓','🦃','🦚','🦜','🦢','🦩','🕊','🐇','🦝','🦨','🦡','🦦','🦫','🐁','🐀','🐿','🦔','🐉','🐲'],

    init: () => {
        const vm = document.getElementById('musViewMode');
        if (vm && !vm.querySelector('option[value="rachas"]')) {
            const opt = document.createElement('option'); opt.value = 'rachas'; opt.innerHTML = '🔥 Rachas y Curiosidades'; vm.appendChild(opt);
        }
        if (vm && !vm.querySelector('option[value="predictor"]')) {
            const optP = document.createElement('option'); optP.value = 'predictor'; optP.innerHTML = '🔮 Predictor de Partidas'; vm.appendChild(optP);
        }
        // Permisos actualizados
        if (app.mus.isAdmin()) {
            if (vm && !vm.querySelector('option[value="administracion"]')) {
                const optAdmin = document.createElement('option'); optAdmin.value = 'administracion'; optAdmin.innerHTML = '⚙️ Administración'; vm.appendChild(optAdmin);
            }
        }
        if (window.UserAvatar && typeof window.UserAvatar.onChange === 'function') {
            window.UserAvatar.onChange(() => {
                const musScreen = document.getElementById('musScreen');
                if (musScreen && !musScreen.classList.contains('hidden')) {
                    app.mus.changeView();
                }
            });
        }
        app.mus.applyReadOnly();
        app.mus.refresh();
    },

    resetUI: () => {
        document.getElementById('musScreen').classList.add('hidden');
    },

    refresh: () => {
        socket.emit('mus_action', { type: 'getData' });
    },

    getAvatar: (name) => {
        if (!name) return '👤';
        let hash = 0;
        for (let i = 0; i < name.length; i++) {
            hash = name.charCodeAt(i) + ((hash << 5) - hash);
        }
        const index = Math.abs(hash) % app.mus.emojis.length;
        return app.mus.emojis[index];
    },

    getColor: (pct) => {
        const colors = ['#ff4757', '#ff6b81', '#ff7f50', '#ffa502', '#eccc68', '#f1c40f', '#7bed9f', '#2ed573', '#26de81', '#009432'];
        const index = Math.min(Math.floor(pct / 10), 9);
        return colors[index];
    },

    randomizeArrayIndices: (length) => {
        const indices = Array.from({ length }, (_, i) => i);
        for (let i = indices.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [indices[i], indices[j]] = [indices[j], indices[i]];
        }
        return indices;
    },

    renderRoomSelector: () => {
        const sel = document.getElementById('musRoomSelect');
        if(!sel || !app.mus.data) return;
        const current = app.mus.currentRoom;
        
        let html = `<option value="ABSOLUTA">⭐ ABSOLUTA (Todas)</option>`;
        app.mus.data.rooms.forEach(r => {
            const icon = r.isTournament ? '🏆 ' : '';
            html += `<option value="${window.escapeHtml(r.name)}">${icon}${window.escapeHtml(r.name)}</option>`;
        });
        sel.innerHTML = html;
        
        if (app.mus.data.rooms.map(x=>x.name).includes(current) || current === 'ABSOLUTA') {
            sel.value = current;
        } else {
            sel.value = app.mus.data.rooms[0] ? app.mus.data.rooms[0].name : 'ABSOLUTA';
            app.mus.currentRoom = sel.value;
        }
    },

    changeRoom: () => {
        const sel = document.getElementById('musRoomSelect');
        app.mus.currentRoom = sel.value;
        app.mus.dayByDayActive = false;
        app.mus.changeView(); 
    },

    toggleFilters: () => {
        const card = document.getElementById('musFiltersCard') || document.querySelector('#musScreen .mus-filters-card');
        const btn = document.getElementById('musToggleFiltersBtn');
        if (!card) return;
        const willShow = card.classList.contains('hidden');
        card.classList.toggle('hidden', !willShow);
        if (btn) {
            btn.classList.toggle('is-active', willShow);
            btn.setAttribute('aria-pressed', willShow ? 'true' : 'false');
        }
    },

    toggleControls: () => {
        if (app.mus.isReadOnly()) return alert('👁️ Con el rango Habitual solo puedes consultar las estadísticas de Mus.');
        const area = document.getElementById('musControlsArea');
        const btn = document.getElementById('musToggleEditBtn');
        if (!area) return;
        const willShow = area.classList.contains('hidden');
        area.classList.toggle('hidden', !willShow);
        if (btn) {
            btn.classList.toggle('is-active', willShow);
            btn.setAttribute('aria-pressed', willShow ? 'true' : 'false');
        }
    },

    // --- CREACIÓN DE SALAS / TORNEOS ---
    createRoom: () => {
        if (app.mus.isReadOnly()) return alert('👁️ Con el rango Habitual solo puedes consultar las estadísticas de Mus.');
        if (!app.mus.canCreateRoom()) {
            return alert('🔒 Necesitas una cuenta autorizada en Mus para crear salas.');
        }
        document.getElementById('musCreateRoomModal').classList.remove('hidden');
    },

    submitCreateRoom: () => {
        if (!app.mus.canCreateRoom()) return alert('No tienes permisos para crear salas de Mus.');
        const name = document.getElementById('mcRoomName').value.trim();
        if(!name) return alert("Ponle nombre a la sala.");
        
        const isTournament = document.getElementById('mcIsTournament').checked;
        const description = isTournament ? (document.getElementById('mcDescription').value.trim() || '') : '';
        const config = {
            format: document.getElementById('mcFormat').value,
            numGroups: parseInt(document.getElementById('mcNumGroups').value),
            advanceMethod: document.getElementById('mcAdvanceMethod').value,
            randomizePairs: document.getElementById('mcRandPairs').checked,
            randomizeBracket: document.getElementById('mcRandBracket').checked
        };

        socket.emit('mus_action', {
            type: 'addRoom',
            value: name,
            user: app.myPlayerName,
            isTournament,
            config,
            description
        }, (result) => {
            if (!result || !result.success) {
                alert(result?.error || 'No se pudo confirmar la creación de la sala.');
                return;
            }

            document.getElementById('musCreateRoomModal').classList.add('hidden');
            document.getElementById('mcRoomName').value = '';
            alert('Sala creada correctamente: ' + result.name);
        });
    },

    onViewModeChange: () => {
        app.mus.changeView();
    },

    setRankingMode: (mode) => {
        const valid = ['individual', 'pair', 'elo'];
        app.mus.rankingMode = valid.includes(mode) ? mode : 'individual';
        app.mus.metricMode = mode === 'elo' ? 'elo' : 'wr';
        app.mus.changeView();
    },

    setMetricMode: (metric) => {
        app.mus.setRankingMode(metric === 'elo' ? 'elo' : 'individual');
    },

    renderCheatSheet: () => {
        const box = document.getElementById('musCheatSheetContainer');
        if (!box) return;

        const roomData = app.mus.data?.rooms?.find(r => r.name === app.mus.currentRoom);
        const isTournament = Boolean(roomData && roomData.isTournament);
        const vm = document.getElementById('musViewMode');
        const selectedView = vm ? vm.value : 'ranking_player';
        const mode = selectedView === 'ranking_player'
            ? (app.mus.rankingMode === 'pair' ? 'ranking_pair' : (app.mus.rankingMode === 'elo' ? 'ranking_elo' : 'ranking_player'))
            : selectedView;
        const isElo = app.mus.rankingMode === 'elo' || mode === 'ranking_elo';

        let title = '📘 Chuleta de esta vista';
        let items = [];

        if (isTournament) {
            title = '🏆 Chuleta · Modo Torneo';
            items = [
                ['Cómo leer', 'Muestra el estado del torneo en curso (inscripciones, fase de grupos o cuadro eliminatorio).'],
                ['PTS', 'Puntos de clasificación sumados por partidos ganados en la fase de grupos.'],
                ['G / P', 'Partidos ganados y partidos perdidos en el grupo.'],
                ['Dif', 'Diferencia acumulada de rondas (chicos a favor menos chicos en contra).']
            ];
        } else if ((mode === 'ranking_player' || mode === 'ranking_pair' || mode === 'ranking_elo') && isElo) {
            title = '♟️ Chuleta · Ranking ELO (Ajedrez)';
            items = [
                ['Cómo leer', 'Ordena por fuerza competitiva real. Ganar a rivales con más ELO suma más puntos; perder ante rivales con menos ELO resta más.'],
                ['ELO', 'Puntuación actual (todos parten de Base 1000). En individual se promedia el ELO de cada pareja para estimar la victoria esperada: E = 1 / (1 + 10^((R_rival - R_propio)/400)).'],
                ['Δ (Delta)', 'Variación de puntos obtenida en la última partida disputada: Δ = 32 × M_margen × (Resultado - E), donde M_margen bonifica hasta +15% según la diferencia de rondas.'],
                ['R.G. / R.P.', 'Total de rondas (chicos) ganadas y perdidas en las partidas computadas.'],
                ['Filtros inferiores', '+3 Rondas exige partidas de al menos 3 chicos; Día a Día permite rebobinar la clasificación partida a partida.']
            ];
        } else if (mode === 'ranking_player' || mode === 'ranking_pair') {
            title = mode === 'ranking_pair' ? '🏆 Chuleta · Ranking Parejas (% WR)' : '👤 Chuleta · Ranking Individual (% WR)';
            items = [
                ['Cómo leer', 'Clasifica de mayor a menor efectividad por rondas. En empate de % WR desempata el volumen de rondas (mayor si >50%, menor si <50%) y después el DGP.'],
                ['% WR', 'Porcentaje de rondas ganadas sobre el total disputado: (R.G. ÷ (R.G. + R.P.)) × 100. Mide chicos ganados, no partidas completas.'],
                ['DGP', 'Diferencia de Juegos/Rondas (R.G. - R.P.). Saldo neto positivo o negativo de chicos.'],
                ['R.G. / R.P.', 'Rondas (chicos) ganadas y rondas perdidas acumuladas en la sala y periodo filtrados.'],
                ['Filtros inferiores', '+3 Rondas filtra partidas con ≥3 chicos; Normalizar simula todos contra todos (40% historial + 60% últimos 14 días + 30% cara a cara); Día a Día rebobina el historial.']
            ];
        } else if (mode === 'situation_descriptor') {
            title = '🧠 Chuleta · Descriptor de Situaciones';
            items = [
                ['Cómo leer', 'Configura los 4 asientos (Azul vs Roja), quién es ✋ MANO, cartas, chicos, tantos y lance para resolver quién gana cada lance.'],
                ['Regla de Mano', 'En cualquier empate exacto (Grande, Chica, Pares, Juego o Punto), gana siempre quien sea o esté más cerca de la Mano en sentido antihorario.'],
                ['8 Reyes / Valor', 'Con 8 Reyes, los 3 valen como Reyes (R) y los 2 como Ases (A). Para Juego/Punto: R, C y S valen 10; 7 a 4 su valor; A vale 1.'],
                ['4 Lances', 'Grande/Chica comparan las 4 cartas ordenadas; Pares puntúa Duples (3) > Medias (2) > Pares (1); Juego (≥31) puntúa 31 (3) > 32 (2) > 40..33 (2), y si nadie llega se juega al Punto (1).']
            ];
        } else if (mode === 'recent_log') {
            title = '📝 Chuleta · Historial de Partidas';
            items = [
                ['Cómo leer', 'Lista cronológica de partidas registradas (de más reciente a más antigua) según la sala y periodo elegidos.'],
                ['Marcador', 'Indica las rondas (chicos) ganadas por cada pareja. En verde figura la pareja ganadora y en rojo la perdedora.'],
                ['Sala y Fecha', 'Muestra el día de registro y la sala o torneo donde se jugó cada encuentro.']
            ];
        } else if (mode === 'examinar_persona') {
            const subP = document.getElementById('musExamTypeP')?.value || 'vs_win';
            if (subP === 'best_partner') {
                title = '🔬 Chuleta · Mejor Compañero';
                items = [
                    ['Cómo leer', 'Ordena de mejor a peor los compañeros con los que ha jugado la persona seleccionada.'],
                    ['% WR Conjunto', 'Porcentaje de rondas ganadas formando pareja juntos: (R.G. juntos ÷ Rondas totales juntos) × 100.'],
                    ['DGP y Partidas', 'Saldo neto de rondas (R.G. - R.P.) y número de encuentros disputados como dúo.']
                ];
            } else if (subP === 'best_rival') {
                title = '🔬 Chuleta · Mejor Rival';
                items = [
                    ['Cómo leer', 'Muestra el rendimiento del jugador examinado cada vez que se enfrenta a cada oponente.'],
                    ['% WR vs Rival', 'Porcentaje de rondas ganadas por el jugador examinado contra ese rival (alto = rival favorable; bajo = rival más duro).'],
                    ['Balance Rondas', 'Rondas ganadas y perdidas en los duelos directos entre ambos.']
                ];
            } else {
                title = '🔬 Chuleta · Evolución % Victorias (Persona)';
                items = [
                    ['Cómo leer', 'Traza la evolución histórica del rendimiento del jugador partida a partida frente a la línea base del 50%.'],
                    ['Punto de la curva', 'En cada partida recalcula el % WR acumulado hasta ese momento: (R.G. acumuladas ÷ Rondas totales acumuladas) × 100.']
                ];
            }
        } else if (mode === 'examinar_pareja') {
            const subPair = document.getElementById('musExamTypePair')?.value || 'vs_pair_win';
            if (subPair === 'vs_pair_performance') {
                title = '🔬 Chuleta · Desempeño vs Rivales (Pareja)';
                items = [
                    ['Cómo leer', 'Desglosa el historial de la pareja elegida contra cada dúo rival al que se ha enfrentado.'],
                    ['% WR y DGP', 'Porcentaje de rondas ganadas frente a ese dúo concreto y diferencia neta de chicos (R.G. - R.P.).']
                ];
            } else {
                title = '🔬 Chuleta · Evolución % Victorias (Pareja)';
                items = [
                    ['Cómo leer', 'Muestra cómo ha evolucionado el porcentaje acumulado de rondas ganadas por esta pareja a lo largo de sus partidas.'],
                    ['Línea 50%', 'Sirve de referencia para ver en qué tramos la pareja ha estado por encima o por debajo del equilibrio.']
                ];
            }
        } else if (mode === 'rachas') {
            title = '🔥 Chuleta · Rachas y Curiosidades';
            items = [
                ['Más Viciados (7d)', 'Suma total de rondas jugadas (R.G. + R.P.) por cada jugador en los últimos 7 días.'],
                ['Rachas (+ / - Rondas)', 'Rondas ganadas o perdidas de forma consecutiva en partidas seguidas (se excluyen partidas de ≤1 ronda). "AÚN ACTIVA" indica que la racha sigue abierta.'],
                ['Mayores Palizas', 'Top 15 de partidas ordenadas por mayor diferencia de rondas (|R.G. - R.P.|).'],
                ['Curiosidades', 'Recoge las parejas con más rondas acumuladas juntas y la irregularidad (desviación típica de diferencia de rondas por partida).']
            ];
        } else if (mode === 'predictor') {
            title = '🔮 Chuleta · Predictor de Partidas';
            items = [
                ['Cómo leer', 'Estima la probabilidad de victoria de la Pareja 1 frente a la Pareja 2 antes de empezar la partida.'],
                ['Cálculo', 'Combina el rendimiento histórico (% WR de rondas) de jugadores y parejas, su forma reciente y los enfrentamientos directos previos entre ellos.']
            ];
        } else if (mode === 'administracion') {
            title = '⚙️ Chuleta · Administración';
            items = [
                ['Cómo leer', 'Panel exclusivo para administradores de sala para auditar y corregir datos.'],
                ['Acciones', 'Permite editar marcadores, eliminar partidas duplicadas y normalizar nombres para unificar estadísticas.']
            ];
        }

        box.innerHTML =
            '<details class="card mus-filters-card mus-cheatsheet-card" open style="padding: 10px 12px; margin: 0; text-align: left;">' +
                '<summary style="cursor: pointer; font-weight: 900; font-size: 0.84rem; color: #fbbf24; list-style: none; display: flex; justify-content: space-between; align-items: center;">' +
                    '<span>' + title + '</span>' +
                    '<span style="font-size: 0.72rem; color: #a7f3d0; font-weight: 700;">Tocar para plegar/ver</span>' +
                '</summary>' +
                '<div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.12); display: flex; flex-direction: column; gap: 6px; font-size: 0.76rem; line-height: 1.38; color: #e2e8f0;">' +
                    items.map(([k, v]) => '<div><strong style="color: #6ee7b7;">' + k + ':</strong> ' + v + '</div>').join('') +
                '</div>' +
            '</details>';
    },

    // --- GESTIÓN DE VISTAS (TORNEO VS NORMAL) ---
    changeView: () => {
        const roomData = app.mus.data.rooms.find(r => r.name === app.mus.currentRoom);
        
        const normalControls = document.getElementById('musControlsArea');
        const viewFilters = document.querySelector('.card[style*="padding: 15px"]'); 
        const tArea = document.getElementById('musTournamentArea');
        const container = document.getElementById('musStatsContainer');
        const chart = document.getElementById('musChartSection');
        const divExamPlayer = document.getElementById('divExamPlayer');
        const divExamPair = document.getElementById('divExamPair');

        console.log('changeView called, currentRoom:', app.mus.currentRoom, 'roomData:', roomData, 'isAdmin:', app.mus.isAdmin());

        if (chart) chart.classList.add('hidden');
        if (divExamPlayer) divExamPlayer.classList.add('hidden');
        if (divExamPair) divExamPair.classList.add('hidden');

        if (roomData && roomData.isTournament) {
            // ES UN TORNEO
            if(normalControls) normalControls.classList.add('hidden');
            if(viewFilters) viewFilters.classList.add('hidden');
            container.innerHTML = "";
            tArea.classList.remove('hidden');
            console.log('musTournamentArea classList after remove hidden:', tArea.classList);
            app.mus.renderTournamentDashboard(roomData);
        } else {
            // ES UNA SALA NORMAL
            tArea.classList.add('hidden');
            const filtersBtn = document.getElementById('musToggleFiltersBtn');
            const editBtn = document.getElementById('musToggleEditBtn');
            const activeFiltersCard = document.getElementById('musFiltersCard') || viewFilters;
            if (activeFiltersCard) {
                const filtersActive = !filtersBtn || filtersBtn.getAttribute('aria-pressed') !== 'false';
                activeFiltersCard.classList.toggle('hidden', !filtersActive);
            }
            if (normalControls) {
                const editActive = editBtn && editBtn.getAttribute('aria-pressed') === 'true';
                normalControls.classList.toggle('hidden', !editActive);
            }
            
            const mode = document.getElementById('musViewMode').value;
            if (mode === 'ranking_elo') app.mus.metricMode = 'elo';
            container.innerHTML = "";

            if (mode === 'ranking_pair' || mode === 'ranking_player' || mode === 'ranking_elo') {
                const rankingMode = app.mus.rankingMode === 'pair' ? 'ranking_pair' : 'ranking_player';
                app.mus.renderRanking(container, rankingMode);
            }
            else if (mode === 'situation_descriptor') app.mus.renderSituationDescriptor(container);
            else if (mode === 'recent_log') app.mus.renderLog(container, 'ALL');
            else if (mode === 'examinar_persona') { if(divExamPlayer) divExamPlayer.classList.remove('hidden'); app.mus.renderPlayerSelects(); app.mus.runAnalysis(); }
            else if (mode === 'examinar_pareja') { if(divExamPair) divExamPair.classList.remove('hidden'); app.mus.renderPlayerSelects(); app.mus.runAnalysis(); }
            else if (mode === 'rachas') app.mus.renderRachas(container);
            else if (mode === 'predictor') app.mus.renderPredictor(container);
            else if (mode === 'administracion') app.mus.renderAdminPanel(container);
        }
        if (app.mus.renderPendingMatches) app.mus.renderPendingMatches();
        if (app.mus.renderCheatSheet) app.mus.renderCheatSheet();
    },

    // --- DASHBOARD DE TORNEO ---
    renderTournamentDashboard: (room) => {
        const state = JSON.parse(room.tournamentState || "{}");
        document.getElementById('musTName').innerText = room.name;
        
        const safeUser = (app.myPlayerName || "").toLowerCase();
        const isAdmin = app.mus.adminUsers.includes(safeUser);
        //Logear en pm2 si es admin o no para verificar que la función de admin se ejecute correctamente
        console.log("Nombre: " + safeUser + ", es admin: " + isAdmin);
        
        
        const cAdmin = document.getElementById('musTAdminControls');
        cAdmin.classList.remove('hidden');
        const btnStart = document.getElementById('musTStartBtn');
        const btnAdvance = document.getElementById('musTAdvanceBtn');
        const cArea = document.getElementById('musTContent');

        let html = `<div id="musTStatusMsg" style="color: #f1c40f; font-size: 0.8em; margin-bottom: 10px; min-height: 1.2em;"></div>`;
        html += `<div style="display:flex; flex-direction:column; gap:20px;">`; // Esta línea ya la tienes, asegúrate de que el mensaje quede arriba.

        if (state.phase === 'REGISTRATION') {
            document.getElementById('musTInfo').innerText = "Fase: Inscripción Abierta";
            btnStart.classList.remove('hidden'); btnAdvance.classList.add('hidden');
            
            cArea.innerHTML = `
                <div style="background:#1e272e; padding:15px; border-radius:10px;">
                    <h3 style="color:#74b9ff; margin-top:0;">Jugadores Inscritos (${state.players.length})</h3>
                    
                    <div style="display:flex; gap:10px; margin-bottom:10px;">
                        <input type="text" id="tAddPlayerName" placeholder="Nombre..." style="flex:1; padding:10px; border-radius:5px; border:none;" autocomplete="off">
                        <button class="main-btn" style="width:auto; margin:0;" onclick="app.mus.tourneyAction(\'addPlayer\')">Añadir</button>
                    </div>
                    
                    ${isAdmin ? `<button class="kick-btn" style="background:#f39c12; color:#000; border:none; padding:8px; margin-bottom:15px; width:100%; font-weight:bold; border-radius:5px;" onclick="app.mus.loadPredefinedPlayers()">⚡ Cargar Plantilla (12 Jugadores)</button>` : ''}
                    
                    <ul style="list-style:none; padding:0; display:grid; grid-template-columns:1fr 1fr; gap:5px;">
                        ${state.players.map(p => `
                            <li style="background:#222; padding:8px; border-radius:5px; display:flex; justify-content:space-between; align-items:center;">
                                <span style="color:white; font-weight:bold; font-size:0.9em;">${app.mus.getAvatar(p)} ${window.escapeHtml(p)}</span>
                                ${isAdmin ? `<button data-player="${window.escapeHtml(p)}" style="background:transparent; border:none; color:#ff4757; font-size:1.2em; padding:0; cursor:pointer;" onclick="app.mus.tourneyAction(\'removePlayer\', this.dataset.player)">✖</button>` : ''}
                            </li>
                        `).join('')}
                    </ul>
                </div>
            `;
        }
        else if (state.phase === 'PAIR_ASSIGNMENT') {
            document.getElementById('musTInfo').innerText = "Fase: Asignación de Parejas";
            btnStart.classList.add('hidden'); btnAdvance.classList.add('hidden');

            const currentPairs = state.pairs || [];
            const allPlayers = state.players || [];
            if (!app.mus.tempPairs) {
                if (state.config && state.config.randomizePairs) {
                    app.mus.tempPairs = currentPairs.map(p => {
                        const parts = (p || '').split(' y ');
                        return [parts[0] || '', parts[1] || ''];
                    });
                } else {
                    const shuffledPlayers = app.mus.shuffleArray(allPlayers);
                    app.mus.tempPairs = [];
                    for (let i = 0; i < shuffledPlayers.length; i += 2) {
                        app.mus.tempPairs.push([shuffledPlayers[i] || '', shuffledPlayers[i+1] || '']);
                    }
                }
            }

            if (state.config && state.config.randomizePairs) {
                // Pares aleatorios: no edición
                let html = `<div style="background:#1e272e; padding:15px; border-radius:10px;">`;
                html += `<h3 style="color:#74b9ff; margin-top:0;">Parejas aleatorias (bloqueadas)</h3>`;
                html += `<ul style="list-style:none; padding:0; margin:0;">`;
                const randomizedIndices = app.mus.randomizeArrayIndices(currentPairs.length);
                randomizedIndices.forEach(idx => {
                    const pairText = currentPairs[idx] || '';
                    const parts = pairText.split(' y ').map(x => x.trim()).filter(Boolean);
                    const shuffled = app.mus.shuffleArray(parts);
                    html += `<li style="background:#222; color:#fff; padding:8px; border-radius:5px; margin-bottom:6px;">${window.escapeHtml(shuffled.join(' y '))}</li>`;
                });
                html += `</ul>`;
                html += `<button class="main-btn" style="width:100%; margin-top:12px;" onclick="app.mus.proceedToGroupAssignment()">▶️ Continuar</button>`;
                html += `</div>`;
                cArea.innerHTML = html;
                return;
            }

            // Pares manuales: edición individual
            const assigned = app.mus.tempPairs.flat().filter(Boolean);
            const unassigned = (state.players || []).filter(p => !assigned.includes(p));

            let html = `<div style="background:#1e272e; padding:15px; border-radius:10px;">`;
            html += `<h3 style="color:#74b9ff; margin-top:0;">Editar Parejas</h3>`;
            html += `<div style="display:flex; gap:8px; margin-bottom:12px;"><button class="main-btn" style="flex:1;" onclick="app.mus.addEmptyPair()">➕ Añadir pareja</button><button class="kick-btn" style="flex:1;" onclick="app.mus.savePairsAndContinue()">✅ Guardar y continuar</button></div>`;

            if (app.mus.tempPairs.length === 0) {
                html += `<p style="color:#aaa;">No hay parejas. Añade una o vuelve a iniciar con mínimo 4 jugadores.</p>`;
            } else {
                const randomizedIndices = app.mus.randomizeArrayIndices(app.mus.tempPairs.length);
                randomizedIndices.forEach(idx => {
                    const pair = app.mus.tempPairs[idx];
                    const pairOrder = app.mus.shuffleArray([0, 1]);

                    html += `<div style="background:#222; border:1px solid #444; border-radius:8px; padding:8px; margin-bottom:8px;">`;

                    pairOrder.forEach((slotPosition, displayPosition) => {
                        const playerName = pair[slotPosition] || '';
                        const isEmpty = !playerName;
                        const label = `Jugador ${displayPosition + 1}`;

                        if (isEmpty) {
                            html += `<div style="background:#2f3640; color:#ddd; border-radius:6px; padding:8px; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
                                <span style="font-size:0.85em;">${label} vacío</span>
                                <select style="background:#333; color:#fff; border:1px solid #555; border-radius:4px; padding:4px;" onchange="app.mus.assignToEmptySlot(${idx}, this.value, ${slotPosition})"><option value="">-- seleccionar --</option>${unassigned.map(x => `<option value="${window.escapeHtml(x)}">${window.escapeHtml(x)}</option>`).join('')}</select>
                            </div>`;
                        } else {
                            html += `<div style="background:#333; color:#fff; border-radius:6px; padding:8px; margin-bottom:6px; display:flex; justify-content:space-between; align-items:center;">
                                <span style="font-weight:bold;">${window.escapeHtml(playerName)}</span>
                                <button class="kick-btn" style="background:#e74c3c; width:24px; height:24px; border:none; border-radius:50%; font-size:0.8em; line-height:1;" onclick="app.mus.removePlayerFromPair(${idx}, ${slotPosition})">✖</button>
                            </div>`;
                        }
                    });

                    html += `</div>`;
                });
            }

            if (unassigned.length > 0) {
                html += `<div style="margin-top:10px; color:#f1c40f;">Jugadores sin pareja: ${window.escapeHtml(unassigned.join(', '))}</div>`;
            }

            html += `</div>`;
            cArea.innerHTML = html;
        }
        else if (state.phase === 'GROUP_ASSIGNMENT') {
            document.getElementById('musTInfo').innerText = "Fase: Asignación de Grupos";
            btnStart.classList.add('hidden'); btnAdvance.classList.add('hidden');

            const assignments = state.groupAssignments || {};
            const pairList = Object.keys(assignments);
            const groupCount = (state.config && state.config.numGroups) ? state.config.numGroups : 2;

            let html = `<div style="background:#1e272e; padding:15px; border-radius:10px;">`;
            html += `<h3 style="color:#74b9ff; margin-top:0;">Asignar parejas a grupos</h3>`;

            if (pairList.length === 0) {
                html += `<p style="color:#aaa;">No hay parejas para asignar. Vuelve a paso anterior.</p>`;
            } else if (state.config && state.config.format === 'GROUPS') {
                pairList.forEach(pair => {
                    const selected = assignments[pair] || '';
                    html += `<div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;"><span style="flex:1; color:#fff;">${window.escapeHtml(pair)}</span><select data-pair="${window.escapeHtml(pair)}" style="background:#333; color:#fff; border:1px solid #555; border-radius:4px; padding:4px;" onchange="app.mus.assignTournamentPair(this)">`;
                    html += `<option value="">Sin grupo</option>`;
                    for (let i = 1; i <= groupCount; i++) {
                        html += `<option value="${i}" ${selected == i ? 'selected' : ''}>Grupo ${i}</option>`;
                    }
                    html += `</select></div>`;
                });
            } else {
                html += `<p style="color:#aaa;">Formato eliminatorias: ya se ha generado el cuadro.</p>`;
            }

            html += `<div style="display:flex; gap:8px; margin-top:12px;"><button class="main-btn" style="flex:1;" onclick="app.mus.finalizeGroupAssignmentUI()">▶️ Finalizar Asignación</button><button class="kick-btn" style="flex:1;" onclick="app.mus.tourneyAction(\'start\', null)">⟲ Reiniciar</button></div>`;
            html += `</div>`;
            cArea.innerHTML = html;
        }
        else if (state.phase === 'GROUPS') {
            document.getElementById('musTInfo').innerText = "Fase: Liguilla de Grupos";
            btnStart.classList.add('hidden'); btnAdvance.classList.remove('hidden');

            let html = `<div style="display:flex; flex-direction:column; gap:20px;">`;
            Object.keys(state.groups).forEach(gName => {
                const g = state.groups[gName];
                html += `<div class="card" style="background:#222; border-left:4px solid #3498db; padding:15px;">
                    <h3 style="color:#3498db; margin-top:0;">Grupo ${window.escapeHtml(gName)}</h3>
                    <table class="mus-table" style="width:100%; margin-bottom:15px;">
                        <tr><th>Pareja</th><th>PTS</th><th>G</th><th>P</th><th>Dif</th></tr>
                        ${g.standings.map(s => `<tr>
                            <td style="text-align:left; font-weight:bold;">${window.escapeHtml(s.pair)}</td>
                            <td style="color:#f1c40f; font-weight:900;">${Number(s.pts) || 0}</td>
                            <td style="color:#2ed573;">${Number(s.w) || 0}</td><td style="color:#ff4757;">${Number(s.l) || 0}</td>
                            <td>${Number(s.diff) > 0 ? '+' + Number(s.diff) : Number(s.diff) || 0}</td>
                        </tr>`).join('')}
                    </table>
                    <h4 style="color:#aaa;">Partidos del Grupo:</h4>
                    <div style="display:flex; flex-direction:column; gap:5px;">
                        ${g.matches.map(m => `
                            <div style="background:#1e272e; padding:10px; border-radius:5px; display:flex; justify-content:space-between; align-items:center; ${m.winner?'opacity:0.6;':''}">
                                <div style="flex:1; text-align:right; font-size:0.9em; ${m.winner===m.p1?'color:#2ed573; font-weight:bold;':''}">${window.escapeHtml(m.p1)}</div>
                                <div style="padding:0 10px; font-weight:bold; color:#f1c40f;">${m.winner ? `${m.s1} - ${m.s2}` : 'vs'}</div>
                                <div style="flex:1; text-align:left; font-size:0.9em; ${m.winner===m.p2?'color:#2ed573; font-weight:bold;':''}">${window.escapeHtml(m.p2)}</div>
                                ${!m.winner && !m.p1.includes('BYE') && !m.p2.includes('BYE') ? `<button class="main-btn" data-match-id="${window.escapeHtml(m.id)}" style="width:auto; padding:5px 10px; margin:0; font-size:0.8em; background:#2ed573;" onclick="app.mus.showAddMatchModal(this.dataset.matchId)">JUGAR</button>` : ''}
                            </div>
                        `).join('')}
                    </div>
                </div>`;
            });
            html += `</div>`;
            cArea.innerHTML = html;
        }
        else if (state.phase === 'BRACKET') {
            document.getElementById('musTInfo').innerText = "Fase: Eliminatorias";
            btnStart.classList.add('hidden'); btnAdvance.classList.add('hidden');

            let html = `<div style="display:flex; overflow-x:auto; gap:30px; padding:20px; min-height:300px; align-items:center;">`;
            state.bracket.rounds.forEach((round, rIndex) => {
                const firstMatch = (round.matches && round.matches[0]) || {};
                let roundTitle = 'RONDA ' + (rIndex + 1);
                if (firstMatch.isFinal) roundTitle = 'GRAN FINAL';
                else if (firstMatch.isSemi) roundTitle = 'SEMIFINAL';

                html += `<div style="display:flex; flex-direction:column; justify-content:space-around; min-width:180px; gap:20px;">`;
                html += `<h4 style="text-align:center; color:#aaa; margin:0;">${roundTitle}</h4>`;
                
                (round.matches || []).forEach(m => {
                    const border = m.winner ? 'border-color:#555;' : 'border-color:#e1b12c; box-shadow:0 0 10px rgba(225,177,44,0.3);';
                    html += `<div class="card" style="padding:10px; background:#222; border:2px solid; ${border} margin:0;">
                        <div style="font-size:0.9em; ${m.winner===m.p1?'color:#2ed573; font-weight:bold;':(m.winner?'color:#555; text-decoration:line-through;':'color:#fff;')} border-bottom:1px solid #444; padding-bottom:5px; margin-bottom:5px;">${window.escapeHtml(m.p1 || '???')}</div>
                        <div style="font-size:0.9em; ${m.winner===m.p2?'color:#2ed573; font-weight:bold;':(m.winner?'color:#555; text-decoration:line-through;':'color:#fff;')}">${window.escapeHtml(m.p2 || '???')}</div>
                        <div style="margin-top:8px; font-size:0.9em; color:#f1c40f; font-weight:700;">${(m.s1 || m.s2 || m.winner) ? `${Number(m.s1) || 0} - ${Number(m.s2) || 0}` : 'sin resultado'}</div>
                        ${!m.winner && m.p1 && m.p2 && m.p1!=='???' && m.p2!=='???' && !m.p1.includes('BYE') && !m.p2.includes('BYE') ? `<button class="main-btn" data-match-id="${window.escapeHtml(m.id)}" style="width:100%; padding:5px; margin-top:10px; font-size:0.8em; background:#2ed573;" onclick="app.mus.showAddMatchModal(this.dataset.matchId)">JUGAR</button>` : ''}
                    </div>`;
                });
                html += `</div>`;
            });

            if (state.bracket.champion) {
                html += `<div style="display:flex; flex-direction:column; justify-content:center; padding-left:20px;">
                    <h2 style="color:#f1c40f; margin:0; text-align:center;">🏆 CAMPEÓN</h2>
                    <div class="card" style="background:#f1c40f; color:#000; font-weight:900; font-size:1.5em; text-align:center;">${window.escapeHtml(state.bracket.champion)}</div>
                </div>`;
            }
            html += `</div>`;
            cArea.innerHTML = html;
        }
    },

    // --- NUEVA FUNCIÓN: CARGAR PLANTILLA ---
    loadPredefinedPlayers: () => {
        const players = ['Xarlie', 'Japa', 'Luis', 'Marcos', 'Acebo', 'Nacho', 'Lucas', 'Mario', 'Javimali', 'Dani', 'Clau', 'Maria'];
        if (confirm("¿Añadir a los 12 jugadores predefinidos de golpe?")) {
            app.mus.tourneyAction('addPlayers', players);
        }
    },

    // --- MANEJO LOCAL DE PAREJAS ---
    removePlayerFromPair: (pairIdx, slotIdx) => {
        if (!app.mus.tempPairs || !app.mus.tempPairs[pairIdx]) return;
        app.mus.tempPairs[pairIdx][slotIdx] = '';
        app.mus.changeView();
    },

    assignToEmptySlot: (pairIdx, playerName, slotIdx) => {
        if (!app.mus.tempPairs || !app.mus.tempPairs[pairIdx] || !playerName) return;
        if (slotIdx !== 0 && slotIdx !== 1) return;
        app.mus.tempPairs[pairIdx][slotIdx] = playerName;
        app.mus.changeView();
    },

    addPlayerToPair: (pairIdx, slotIdx, playerName) => {
        if(!playerName) return;
        app.mus.tempPairs[pairIdx][slotIdx] = playerName;
        app.mus.changeView();
    },

    normalizeTextForCompare: (str) => {
        return String(str || '')
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ');
    },

    formatDisplayPlayerName: (str) => {
        const clean = String(str || '').trim().replace(/\s+/g, ' ');
        if (!clean) return '';
        return clean.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    },

    computeNameSimilarity: (a, b) => {
        const s1 = app.mus.normalizeTextForCompare(a);
        const s2 = app.mus.normalizeTextForCompare(b);
        if (!s1 || !s2) return 0;
        if (s1 === s2) return 1;
        const m = s1.length;
        const n = s2.length;
        const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
        for (let i = 0; i <= m; i++) dp[i][0] = i;
        for (let j = 0; j <= n; j++) dp[0][j] = j;
        for (let i = 1; i <= m; i++) {
            for (let j = 1; j <= n; j++) {
                const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
                dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
            }
        }
        const maxLen = Math.max(m, n);
        return maxLen === 0 ? 1 : (1 - dp[m][n] / maxLen);
    },

    findClosestPlayerMatch: (rawName) => {
        const fromPlayers = (app.mus.data && Array.isArray(app.mus.data.players)) ? app.mus.data.players : [];
        const fromMatches = (app.mus.data && Array.isArray(app.mus.data.matches))
            ? app.mus.data.matches.flatMap(m => [m.p1, m.p2, m.p3, m.p4])
            : [];
        const existing = Array.from(new Set([...fromPlayers, ...fromMatches].filter(Boolean)));
        let best = null;
        for (const candidate of existing) {
            const sim = app.mus.computeNameSimilarity(rawName, candidate);
            if (!best || sim > best.similarity) {
                best = { name: candidate, similarity: sim };
            }
        }
        return best;
    },

    resolvePlayerNameWithSimilarity: (rawName, onConfirmed) => {
        const formatted = app.mus.formatDisplayPlayerName(rawName);
        if (!formatted) return;

        const best = app.mus.findClosestPlayerMatch(formatted);
        if (best && best.similarity === 1) {
            onConfirmed(best.name, true);
            return;
        }

        if (best && best.similarity >= 0.75) {
            const pct = Math.round(best.similarity * 100);
            const modal = document.getElementById('musNameSimilarityModal');
            const msgEl = document.getElementById('musSimilarityMsg');
            const useBtn = document.getElementById('musSimUseExistingBtn');
            const createBtn = document.getElementById('musSimCreateNewBtn');

            if (modal && msgEl && useBtn && createBtn) {
                msgEl.innerHTML = 'Has introducido <b>"' + window.escapeHtml(formatted) + '"</b>, que tiene un <b>' + pct + '%</b> de coincidencia con el jugador ya registrado <b>"' + window.escapeHtml(best.name) + '"</b>.<br><br>¿Se trata de la misma persona?';
                useBtn.textContent = '✅ Sí, usar "' + best.name + '"';
                createBtn.textContent = '➕ No, crear "' + formatted + '" como nuevo';

                useBtn.onclick = () => {
                    modal.classList.add('hidden');
                    onConfirmed(best.name, true);
                };
                createBtn.onclick = () => {
                    modal.classList.add('hidden');
                    onConfirmed(formatted, false);
                };
                modal.classList.remove('hidden');
                return;
            }
            if (confirm('"' + formatted + '" coincide en un ' + pct + '% con "' + best.name + '".\nAceptar = Usar "' + best.name + '" | Cancelar = Crear "' + formatted + '" como distinto.')) {
                onConfirmed(best.name, true);
                return;
            }
        }

        onConfirmed(formatted, false);
    },

    addPlayer: () => {
        if (app.mus.isReadOnly()) return alert('👁️ Con el rango Habitual solo puedes consultar las estadísticas de Mus.');
        const modal = document.getElementById('musAddPlayerModal');
        if (!modal) return alert('No se encuentra el formulario de jugadores.');
        if (!app.mus.currentRoom || app.mus.currentRoom === 'ABSOLUTA') {
            return alert('Selecciona primero una sala concreta de Mus.');
        }
        modal.classList.remove('hidden');
        app.mus.setPlayerAddMode('existing');
    },

    closeAddPlayerModal: () => {
        document.getElementById('musAddPlayerModal')?.classList.add('hidden');
    },

    setPlayerAddMode: (mode) => {
        const existing = mode === 'existing';
        document.getElementById('musAddExistingPanel')?.classList.toggle('hidden', !existing);
        document.getElementById('musCreateNewPanel')?.classList.toggle('hidden', existing);

        const existingBtn = document.getElementById('musAddExistingTab');
        const newBtn = document.getElementById('musCreateNewTab');

        if (existingBtn) {
            existingBtn.classList.toggle('selected', existing);
            existingBtn.setAttribute('aria-pressed', String(existing));
        }
        if (newBtn) {
            newBtn.classList.toggle('selected', !existing);
            newBtn.setAttribute('aria-pressed', String(!existing));
        }

        const feedback = document.getElementById('musAddPlayerFeedback');
        if (feedback) feedback.textContent = '';

        if (existing) {
            const input = document.getElementById('musExistingPlayerSearch');
            if (input) input.value = '';
            app.mus.renderPlayerSearchResults();
        } else {
            const input = document.getElementById('musNewPlayerName');
            if (input) input.focus();
        }
    },

    renderPlayerSearchResults: () => {
        const results = document.getElementById('musExistingPlayerResults');
        const input = document.getElementById('musExistingPlayerSearch');
        const feedback = document.getElementById('musAddPlayerFeedback');
        if (!results || !input) return;

        results.replaceChildren();

        const query = app.mus.normalizeTextForCompare(input.value);
        if (!query) {
            results.textContent = 'Escribe para buscar jugadores registrados.';
            return;
        }

        const room = app.mus.data?.rooms?.find(r => r.name === app.mus.currentRoom);
        const members = new Set(
            (Array.isArray(room?.state?.players) ? room.state.players : [])
                .map(name => app.mus.normalizeTextForCompare(name))
        );

        const players = Array.isArray(app.mus.data?.players) ? app.mus.data.players : [];
        const matches = [...new Set(players.filter(name =>
            typeof name === 'string' &&
            app.mus.normalizeTextForCompare(name).includes(query) &&
            !members.has(app.mus.normalizeTextForCompare(name))
        ))].sort((a, b) => {
            const an = app.mus.normalizeTextForCompare(a);
            const bn = app.mus.normalizeTextForCompare(b);
            return Number(!an.startsWith(query)) - Number(!bn.startsWith(query)) ||
                a.localeCompare(b, 'es');
        }).slice(0, 30);

        if (!matches.length) {
            results.textContent = 'No hay jugadores disponibles que coincidan.';
            return;
        }

        matches.forEach(name => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'main-btn';
            button.style.cssText = 'width:100%;margin:0 0 7px;padding:12px;text-align:left;background:#174b35;color:#fff;border:1px solid #34d399;';
            button.textContent = '👤 ' + name;
            button.addEventListener('click', () => app.mus.addExistingPlayer(name));
            results.appendChild(button);
        });
    },

    addExistingPlayer: (name) => {
        socket.emit('mus_action', {
            type: 'addExistingPlayerToRoom',
            room: app.mus.currentRoom,
            value: name
        }, result => {
            const feedback = document.getElementById('musAddPlayerFeedback');
            if (!result?.success) {
                if (feedback) feedback.textContent = result?.error || 'No se pudo añadir el jugador.';
                return;
            }

            app.mus.closeAddPlayerModal();
            alert('Jugador añadido a la sala: ' + result.name);
        });
    },

    createNewPlayer: () => {
        const input = document.getElementById('musNewPlayerName');
        const name = app.mus.formatDisplayPlayerName(input?.value || '');
        const feedback = document.getElementById('musAddPlayerFeedback');

        if (!name) {
            if (feedback) feedback.textContent = 'Introduce un nombre.';
            return;
        }

        socket.emit('mus_action', {
            type: 'createPlayerAndAddToRoom',
            room: app.mus.currentRoom,
            value: name
        }, result => {
            if (!result?.success) {
                if (feedback) feedback.textContent = result?.error || 'No se pudo crear el jugador.';
                return;
            }

            app.mus.closeAddPlayerModal();
            alert('Jugador creado y añadido: ' + result.name);
        });
    },

    // Formularios propios de Mus: evitan los prompt nativos del navegador.
    _textFormCallback: null,
    _textFormFields: [],

    openTextFormModal: (options = {}) => {
        const modal = document.getElementById('musTextFormModal');
        const container = document.getElementById('musTextFormFields');
        const title = document.getElementById('musTextFormTitle');
        const description = document.getElementById('musTextFormDescription');
        const submit = document.getElementById('musTextFormSubmit');
        const feedback = document.getElementById('musTextFormFeedback');

        if (!modal || !container) {
            alert('No se encuentra el formulario de Mus.');
            return;
        }

        app.mus._textFormCallback = options.onSubmit;
        app.mus._textFormFields = Array.isArray(options.fields) ? options.fields : [];

        if (title) title.textContent = options.title || 'Editar datos';
        if (description) description.textContent = options.description || '';
        if (submit) submit.textContent = options.submitLabel || 'Guardar';
        if (feedback) feedback.textContent = '';

        container.replaceChildren();

        app.mus._textFormFields.forEach((field, index) => {
            const wrapper = document.createElement('div');
            wrapper.style.cssText = 'margin-bottom:13px;width:100%;';

            const label = document.createElement('label');
            const input = document.createElement('input');
            const inputId = 'musTextFormInput' + index;

            label.htmlFor = inputId;
            label.textContent = field.label || field.key;
            label.style.cssText =
                'display:block;color:#a7f3d0;font-weight:800;font-size:.85em;margin-bottom:6px;';

            input.id = inputId;
            input.type = ['text', 'password', 'number'].includes(field.type)
                ? field.type : 'text';
            input.dataset.formKey = field.key;
            input.value = field.value == null ? '' : String(field.value);
            input.placeholder = field.placeholder || '';
            input.autocomplete = field.type === 'password' ? 'new-password' : 'off';
            input.required = field.required !== false;
            input.style.cssText =
                'width:100%;box-sizing:border-box;margin:0;padding:13px;' +
                'border-radius:10px;background:#0f3823;color:white;' +
                'border:1px solid rgba(197,160,73,.65);font-size:16px;';

            if (field.maxLength) input.maxLength = field.maxLength;
            if (field.min != null) input.min = String(field.min);
            if (field.max != null) input.max = String(field.max);
            if (field.step != null) input.step = String(field.step);

            input.addEventListener('keydown', event => {
                if (event.key === 'Enter' && app.mus._textFormFields.length === 1) {
                    event.preventDefault();
                    app.mus.submitTextFormModal();
                }
            });

            wrapper.append(label, input);
            container.appendChild(wrapper);
        });

        modal.classList.remove('hidden');
        modal.scrollTop = 0;

        const firstInput = container.querySelector('input');
        if (firstInput) {
            setTimeout(() => {
                firstInput.focus({ preventScroll: true });
                modal.scrollTop = 0;
            }, 120);
        }
    },

    closeTextFormModal: () => {
        document.getElementById('musTextFormModal')?.classList.add('hidden');
        app.mus._textFormCallback = null;
        app.mus._textFormFields = [];
    },

    submitTextFormModal: () => {
        const container = document.getElementById('musTextFormFields');
        const feedback = document.getElementById('musTextFormFeedback');
        if (!container) return;

        const inputs = [...container.querySelectorAll('input')];
        const values = {};

        for (let i = 0; i < inputs.length; i++) {
            const input = inputs[i];
            const field = app.mus._textFormFields[i];
            const value = input.value.trim();

            if (field.required !== false && !value) {
                if (feedback) feedback.textContent = 'Completa todos los campos obligatorios.';
                input.focus({ preventScroll: true });
                return;
            }

            if (input.type === 'number' && value !== '' && !Number.isFinite(Number(value))) {
                if (feedback) feedback.textContent = 'Introduce un número válido.';
                input.focus({ preventScroll: true });
                return;
            }

            values[field.key] = value;
        }

        const callback = app.mus._textFormCallback;
        app.mus.closeTextFormModal();

        if (typeof callback === 'function') callback(values);
    },

    quickAddPlayerInMatch: () => {
        if (!app.mus.currentRoom || app.mus.currentRoom === 'ABSOLUTA') {
            return alert('Selecciona primero una sala concreta de Mus.');
        }

        app.mus.openTextFormModal({
            title: '👤 Añadir jugador',
            description: 'Escribe el nombre del jugador que quieres incorporar a esta sala.',
            submitLabel: 'Buscar y añadir',
            fields: [{
                key: 'name',
                label: 'Nombre del jugador',
                placeholder: 'Nombre y apellidos...',
                maxLength: 80
            }],
            onSubmit: ({ name }) => {
                app.mus.resolvePlayerNameWithSimilarity(name, finalName => {
                    socket.emit('mus_action', {
                        type: 'addPlayerToRoom',
                        room: app.mus.currentRoom,
                        value: finalName
                    });

                    if (!Array.isArray(app.mus.currentMatchPlayers)) {
                        app.mus.currentMatchPlayers = [];
                    }
                    if (!app.mus.currentMatchPlayers.includes(finalName)) {
                        app.mus.currentMatchPlayers.push(finalName);
                        app.mus.currentMatchPlayers.sort();
                    }
                    app.mus.updateMatchSelects();
                    app.mus.toggleQuickPlayerChip(finalName);
                });
            }
        });
    },

    savePairsAndContinue: () => {
        const finalPairs = [];
        for (let p of app.mus.tempPairs) {
            if (p[0] && p[1]) finalPairs.push([p[0], p[1]].sort().join(' y '));
            else if (p[0] || p[1]) return alert("⚠️ Hay parejas incompletas. Por favor, asigna los huecos vacíos o elimina al jugador para que sea impar.");
        }
        app.mus.tempPairs = null; 
        app.mus.tourneyAction('updatePairs', { pairs: finalPairs });
        
        setTimeout(() => {
            app.mus.tourneyAction('proceedToGroupAssignment', null);
        }, 500);
    },

    addEmptyPair: () => {
        if (!Array.isArray(app.mus.tempPairs)) app.mus.tempPairs = [];
        app.mus.tempPairs.push(['', '']);
        app.mus.changeView();
    },

    shuffleArray: (arr) => {
        const list = arr.slice();
        for (let i = list.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [list[i], list[j]] = [list[j], list[i]];
        }
        return list;
    },

    randomizeArrayIndices: (length) => {
        const indices = Array.from({ length }, (_, i) => i);
        for (let i = indices.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [indices[i], indices[j]] = [indices[j], indices[i]];
        }
        return indices;
    },

    finalizeGroupAssignmentUI: () => {
        app.mus.tourneyAction('finalizeGroupAssignment', null);
    },

    proceedToGroupAssignment: () => {
        app.mus.tourneyAction('proceedToGroupAssignment', null);
    },

    assignTournamentPair: (select) => {
        if (!select || !select.dataset) return;
        app.mus.tourneyAction('assignPairToGroup', { pair: select.dataset.pair, group: select.value });
    },

    tourneyAction: (action, payload) => {
        // Solo sobrescribimos payload con el input si NO se está mandando por código (como en la plantilla)
        if (action === 'addPlayer' && typeof payload !== 'string') {
            const inputEl = document.getElementById('tAddPlayerName');
            if (inputEl) {
                const rawVal = inputEl.value.trim();
                if (!rawVal) return;
                inputEl.value = '';
                app.mus.resolvePlayerNameWithSimilarity(rawVal, (finalName) => {
                    app.mus.tourneyAction('addPlayer', finalName);
                });
                return;
            }
        }

        if (!payload && !['start','advanceToBracket','proceedToGroupAssignment','finalizeGroupAssignment','deleteTournament'].includes(action)) return;
        
        socket.emit('mus_action', { 
            type: 'tourneyAction', 
            user: app.myPlayerName, 
            room: app.mus.currentRoom, 
            actionType: action, 
            value: payload,
            pair: payload?.pair,
            group: payload?.group,
            pairs: payload?.pairs
        });
        
        // Limpiar el input solo si existe
        if (action === 'addPlayer' && document.getElementById('tAddPlayerName')) {
            document.getElementById('tAddPlayerName').value = "";
        }

        // Función auxiliar para usar en todo el Mus
        app.mus.helperNormalize = (str) => {
            if (!str) return str;
            const clean = str.trim();
            return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
        };
    },

    startTournament: () => { if(confirm("¿Cerrar inscripciones e iniciar el torneo?")) app.mus.tourneyAction('start', null); },
    advanceToBracket: () => { if(confirm("¿Finalizar fase de grupos y crear eliminatorias?")) app.mus.tourneyAction('advanceToBracket', null); },
    downloadPDF: () => {
        const msgEl = document.getElementById('musTStatusMsg');
        if(msgEl) msgEl.innerText = "⏳ Generando PDF...";

        socket.emit('mus_deleteTournamentPDF', { room: app.mus.currentRoom, user: app.myPlayerName }, (result) => {
            if (result.success) {
                const a = document.createElement('a');
                a.href = `/downloads/${result.fileName}`;
                a.download = result.fileName;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                if(msgEl) msgEl.innerText = "✅ PDF descargado con éxito.";
            } else {
                if(msgEl) msgEl.innerText = "❌ Error al generar PDF.";
            }
            // Limpiar mensaje a los 3 segundos
            setTimeout(() => { if(msgEl) msgEl.innerText = ""; }, 3000);
        });
    },

    deleteTournament: () => {
        if(confirm("⚠️ ¿Seguro que quieres ELIMINAR este torneo? (Esta acción no generará PDF)")) {
            socket.emit('mus_action', { type: 'deleteTournament', room: app.mus.currentRoom, user: app.myPlayerName });
        }
    },

    toggleAdminControls: () => {
        const panel = document.getElementById('musAdminPanel');
        if (panel) panel.classList.toggle('hidden');
    },

    modifyPairs: () => {
        console.log('modifyPairs called');
        if (!app.mus.isAdmin()) return;
        const roomData = app.mus.data.rooms.find(r => r.name === app.mus.currentRoom);
        if (!roomData || !roomData.isTournament) return;

        const state = JSON.parse(roomData.tournamentState || "{}");
        console.log('state:', state);

        const modal = document.getElementById('musModifyPairsModal');
        const list = document.getElementById('musPairsList');
        list.innerHTML = '';
        console.log('list cleared');

        if (!Array.isArray(state.pairs)) state.pairs = [];
        

        state.pairs.forEach((pair, idx) => {
            const parts = pair.split(' y ');
            const div = document.createElement('div');
            div.style.cssText = 'background:#222; padding:10px; border-radius:5px; margin-bottom:10px;';
            div.innerHTML = `
                <strong>Pareja ${idx+1}:</strong><br>
                <input type="text" value="${window.escapeHtml(parts[0] || '')}" placeholder="Jugador 1" style="width:45%; margin-right:5%; padding:5px;">
                <input type="text" value="${window.escapeHtml(parts[1] || '')}" placeholder="Jugador 2" style="width:45%; padding:5px;">
            `;
            list.appendChild(div);
        });

        modal.classList.remove('hidden');
        console.log('pairs modal opened');
    },

    submitModifyPairs: () => {
        const list = document.getElementById('musPairsList');
        const inputs = list.querySelectorAll('input');
        const newPairs = [];
        for (let i = 0; i < inputs.length; i += 2) {
            const p1 = inputs[i].value.trim();
            const p2 = inputs[i+1].value.trim();
            if (p1 && p2) {
                newPairs.push([p1, p2].sort().join(' y '));
            }
        }
        app.mus.tourneyAction('updatePairs', { pairs: newPairs });
        document.getElementById('musModifyPairsModal').classList.add('hidden');
    },

    modifyResults: () => {
        console.log('modifyResults called');
        if (!app.mus.isAdmin()) return;
        const roomData = app.mus.data.rooms.find(r => r.name === app.mus.currentRoom);
        if (!roomData || !roomData.isTournament) return;

        const state = JSON.parse(roomData.tournamentState || "{}");
        console.log('state for results:', state);
        const modal = document.getElementById('musModifyResultsModal');
        const list = document.getElementById('musResultsList');
        list.innerHTML = '';
        console.log('results list cleared');

        // Obtener partidos jugados (o partidos del estado de grupos/ bracket si todavía no hay resultados en DB)
        let matches = app.mus.data.matches.filter(m => m.roomId === app.mus.currentRoom);
        if (matches.length === 0) {
            if (state.groups) {
                Object.values(state.groups).forEach(group => {
                    (group.matches || []).forEach(m => {
                        if (m.p1 && m.p2 && m.p1 !== 'BYE' && m.p2 !== 'BYE') {
                            matches.push({ id: m.id || `G_${m.p1}_${m.p2}`, p1: m.p1, p2: m.p2, p3: '', p4: '', s1: m.s1 || 0, s2: m.s2 || 0, fromState: true });
                        }
                    });
                });
            }
            if (state.phase === 'BRACKET' && state.bracket && state.bracket.rounds) {
                state.bracket.rounds.forEach(round => {
                    (round.matches || []).forEach(m => {
                        if (m.p1 && m.p2 && m.p1 !== 'BYE' && m.p2 !== 'BYE') {
                            matches.push({ id: m.id, p1: m.p1, p2: m.p2, p3: '', p4: '', s1: m.s1 || 0, s2: m.s2 || 0, fromState: true });
                        }
                    });
                });
            }
        }

        if (matches.length === 0) {
            list.innerHTML = '<p style="color:#ccc;">No hay partidos para editar todavía. Añade partidos jugados o avanza fases.</p>';
        } else {
            matches.forEach(m => {
                const div = document.createElement('div');
                div.style.cssText = 'background:#222; padding:10px; border-radius:5px; margin-bottom:10px;';
                const title = m.fromState ? `${m.p1} vs ${m.p2}` : `${m.p1} y ${m.p2} vs ${m.p3} y ${m.p4}`;
                div.innerHTML = `
                    <strong>${window.escapeHtml(title)}</strong><br>
                    Resultado: <input type="number" value="${m.s1 || 0}" min="0" style="width:40px;"> - <input type="number" value="${m.s2 || 0}" min="0" style="width:40px;">
                    <input type="hidden" value="${window.escapeHtml(m.id)}">
                `;
                list.appendChild(div);
            });
        }

        modal.classList.remove('hidden');
        console.log('results modal opened');
    },

    submitModifyResults: () => {
        const list = document.getElementById('musResultsList');
        const divs = list.querySelectorAll('div');
        divs.forEach(div => {
            const inputs = div.querySelectorAll('input');
            const id = inputs[2].value;
            const s1 = parseInt(inputs[0].value);
            const s2 = parseInt(inputs[1].value);
            console.log('[submitModifyResults] matchId', id, 's1', s1, 's2', s2);
            if (!isNaN(s1) && !isNaN(s2)) {
                app.mus.tourneyAction('updateMatchResult', { matchId: id, s1, s2 });
            }
        });
        document.getElementById('musModifyResultsModal').classList.add('hidden');
        // Re-render de inmediato en cliente para asegurar efecto sin depender de delay de socket
        app.mus.changeView();
    },

    modifyMatchups: () => {
        console.log('modifyMatchups called');
        if (!app.mus.isAdmin()) return;
        const roomData = app.mus.data.rooms.find(r => r.name === app.mus.currentRoom);
        if (!roomData || !roomData.isTournament) return;

        const state = JSON.parse(roomData.tournamentState || "{}");
        console.log('state for matchups:', state);
        const modal = document.getElementById('musModifyMatchupsModal');
        const list = document.getElementById('musMatchupsList');
        list.innerHTML = '';
        console.log('matchups list cleared');

        let assignments = {...(state.groupAssignments || {})};
        if (!Object.keys(assignments).length && state.groups) {
            Object.entries(state.groups).forEach(([gName, group]) => {
                (group.pairs || []).forEach(pair => { assignments[pair] = gName; });
            });
        }

        if (!Object.keys(assignments).length) {
            list.innerHTML = '<p style="color:#ccc;">No hay asignaciones de grupos. Avanza o crea una configuración de grupos primero.</p>';
        } else {
            Object.keys(assignments).forEach(pair => {
                const currentGroup = assignments[pair];
                const div = document.createElement('div');
                div.style.cssText = 'background:#222; padding:10px; border-radius:5px; margin-bottom:10px;';
                div.innerHTML = `
                    <strong>${window.escapeHtml(pair)}:</strong>
                    <select style="margin-left:10px; padding:5px;">
                        <option value="">Sin asignar</option>
                        ${Object.keys(state.groups || {}).map(g => `<option value="${window.escapeHtml(g)}" ${g === currentGroup ? 'selected' : ''}>Grupo ${window.escapeHtml(g)}</option>`).join('')}
                    </select>
                    <input type="hidden" value="${window.escapeHtml(pair)}">
                `;
                list.appendChild(div);
            });
        }

        if (state.phase === 'BRACKET' && state.bracket && state.bracket.rounds) {
            // tambien permitir editar bracket directamente
            list.innerHTML = '';

            const pairCandidates = Array.from(new Set(state.pairs || []));
            state.bracket.rounds.forEach((round, ri) => {
                const header = document.createElement('div');
                header.innerHTML = `<h3 style="color:#fff;">Ronda ${ri + 1}</h3>`;
                list.appendChild(header);

                (round.matches || []).forEach(m => {
                    const div = document.createElement('div');
                    div.style.cssText = 'background:#222; padding:10px; border-radius:5px; margin-bottom:10px;';

                    const currentP1 = pairCandidates.includes(m.p1) ? m.p1 : '';
                    const currentP2 = pairCandidates.includes(m.p2) ? m.p2 : '';

                    const options = ['<option value="">--Selecciona--</option>'].concat(pairCandidates.map(p => `<option value="${window.escapeHtml(p)}" ${p===currentP1?'selected':''}>${window.escapeHtml(p)}</option>`)).join('');
                    const options2 = ['<option value="">--Selecciona--</option>'].concat(pairCandidates.map(p => `<option value="${window.escapeHtml(p)}" ${p===currentP2?'selected':''}>${window.escapeHtml(p)}</option>`)).join('');

                    div.innerHTML = `
                        <strong>${window.escapeHtml(m.id)}:</strong><br>
                        P1: <select data-field="p1" style="width:40%; margin-right:5px; padding:5px;">${options}</select>
                        P2: <select data-field="p2" style="width:40%; padding:5px;">${options2}</select><br>
                        <input type="hidden" value="${window.escapeHtml(m.id)}" data-match-id="true">
                    `;
                    list.appendChild(div);
                });
            });
        }

        modal.classList.remove('hidden');
        console.log('matchups modal opened');
    },

    submitModifyMatchups: () => {
        const list = document.getElementById('musMatchupsList');
        const divs = list.querySelectorAll('div');

        // Detectar si estamos editando bracket o asignación de grupos
        const isBracket = !!list.querySelector('select[data-field="p1"], select[data-field="p2"]');

        if (isBracket) {
            let hasError = false;
            divs.forEach(div => {
                const matchIdInput = div.querySelector('input[data-match-id]');
                if (!matchIdInput) return; // header row

                const selectP1 = div.querySelector('select[data-field="p1"]');
                const selectP2 = div.querySelector('select[data-field="p2"]');
                const matchId = matchIdInput.value;
                const p1 = selectP1 ? selectP1.value.trim() : '';
                const p2 = selectP2 ? selectP2.value.trim() : '';

                if (!p1 || !p2 || p1 === p2) {
                    hasError = true;
                } else {
                    app.mus.tourneyAction('updateBracketMatchup', { matchId, p1, p2 });
                }
            });

            if (hasError) {
                alert('Todos los enfrentamientos deben tener dos parejas distintas y no vacías.');
                return;
            }
        } else {
            const updates = {};
            divs.forEach(div => {
                const select = div.querySelector('select');
                const pairInput = div.querySelector('input[type="hidden"]');
                if (pairInput && select) {
                    const pair = pairInput.value;
                    updates[pair] = select.value;
                }
            });
            app.mus.tourneyAction('updateGroupAssignments', updates);
        }

        document.getElementById('musModifyMatchupsModal').classList.add('hidden');
    },

    getRoomMatches: () => {
        if (!app.mus.data) return [];
        
        if (app.mus.currentRoom === 'ABSOLUTA') {
            // Retorna todas las partidas EXCEPTO las de la sala "mofas" (ignorando mayúsculas/minúsculas)
            return app.mus.data.matches.filter(m => m.roomId && m.roomId.toLowerCase() !== 'mofas');
        }
        
        // Si estás en una sala específica (incluida "mofas"), muestra solo las de esa sala
        return app.mus.data.matches.filter(m => m.roomId === app.mus.currentRoom);
    },

    getFilteredMatches: () => {
        const roomMatches = app.mus.getRoomMatches();
        const period = document.getElementById('musPeriodFilter').value;
        const now = new Date();
        let limitDate = null;
        
        if(period === '7days') limitDate = new Date(now.setDate(now.getDate() - 7));
        else if(period === '30days') limitDate = new Date(now.setDate(now.getDate() - 30));
        else if(period === 'year') limitDate = new Date(now.setFullYear(now.getFullYear() - 1));
        
        if (!limitDate) return roomMatches;
        return roomMatches.filter(m => new Date(m.date) >= limitDate);
    },

    canConfirmMatches: () => {
        const lowerName = (app.myPlayerName || '').trim().toLowerCase();
        return Boolean(app.mus.isAdmin() || (lowerName && typeof app.hasTag === 'function' && app.hasTag('musero')));
    },

    confirmPendingMatch: (id) => {
        if (!app.mus.canConfirmMatches()) return alert('No tienes permisos para confirmar partidas.');
        socket.emit('mus_action', { type: 'confirmPendingMatch', id: String(id), user: app.myPlayerName });
    },

    rejectPendingMatch: (id) => {
        if (!app.mus.canConfirmMatches()) return alert('No tienes permisos para rechazar partidas.');
        if (!confirm('¿Rechazar y eliminar esta partida pendiente?')) return;
        socket.emit('mus_action', { type: 'rejectPendingMatch', id: String(id), user: app.myPlayerName });
    },

    renderPendingMatches: () => {
        const box = document.getElementById('musPendingMatchesContainer');
        if (!box) return;
        const allPending = Array.isArray(app.mus.data?.pendingMatches) ? app.mus.data.pendingMatches : [];
        const roomPending = app.mus.currentRoom === 'ABSOLUTA'
            ? allPending
            : allPending.filter(m => m.roomId === app.mus.currentRoom);

        if (allPending.length === 0) {
            box.innerHTML = '';
            return;
        }

        if (!app.mus.canConfirmMatches()) {
            if (roomPending.length === 0) {
                box.innerHTML = '';
                return;
            }
            box.innerHTML =
                '<div class="card" style="background: rgba(245, 158, 11, 0.14); border: 1px solid rgba(251, 191, 36, 0.45); padding: 9px 12px; margin: 0; text-align: left; font-size: 0.78rem; color: #fde68a;">' +
                    '⏳ <strong>' + roomPending.length + (roomPending.length === 1 ? ' partida pendiente' : ' partidas pendientes') + ' de confirmación</strong> por un usuario autorizado en esta sala.' +
                '</div>';
            return;
        }

        const listToShow = roomPending.length > 0 ? roomPending : allPending;
        box.innerHTML =
            '<div class="card" style="background: rgba(120, 53, 15, 0.35); border: 1.5px solid #f59e0b; padding: 10px 12px; margin: 0; text-align: left;">' +
                '<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">' +
                    '<span style="font-weight: 900; font-size: 0.84rem; color: #fbbf24;">⏳ Partidas pendientes de confirmar (' + listToShow.length + ')</span>' +
                '</div>' +
                '<div style="display: flex; flex-direction: column; gap: 8px;">' +
                    listToShow.map(pm => {
                        const d = new Date(pm.date);
                        const dateStr = isNaN(d.getTime()) ? '' : (d.getDate() + '/' + (d.getMonth() + 1) + ' ' + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes());
                        return '<div style="background: rgba(15, 23, 42, 0.75); border: 1px solid rgba(251, 191, 36, 0.3); border-radius: 10px; padding: 8px 10px;">' +
                            '<div style="display: flex; justify-content: space-between; font-size: 0.72rem; color: #cbd5e1; margin-bottom: 4px;">' +
                                '<span>🏠 <strong>' + window.escapeHtml(pm.roomId) + '</strong> · 👤 ' + window.escapeHtml(pm.addedBy || 'Invitado') + '</span>' +
                                '<span>' + window.escapeHtml(dateStr) + '</span>' +
                            '</div>' +
                            '<div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">' +
                                '<div style="font-size: 0.82rem; color: #fff; font-weight: 700;">' +
                                    '<span style="color: #93c5fd;">' + window.escapeHtml(pm.p1) + ' y ' + window.escapeHtml(pm.p2) + '</span> ' +
                                    '<span style="color: #fbbf24; font-weight: 900;">(' + Number(pm.s1) + ' - ' + Number(pm.s2) + ')</span> ' +
                                    '<span style="color: #fca5a5;">' + window.escapeHtml(pm.p3) + ' y ' + window.escapeHtml(pm.p4) + '</span>' +
                                '</div>' +
                                '<div style="display: flex; gap: 6px;">' +
                                    '<button type="button" data-pending-id="' + window.escapeHtml(pm.id) + '" onclick="app.mus.confirmPendingMatch(this.dataset.pendingId)" style="background: #16a34a; color: #fff; border: none; border-radius: 8px; padding: 5px 9px; font-size: 0.75rem; font-weight: 800; cursor: pointer;">✅ Confirmar</button>' +
                                    '<button type="button" data-pending-id="' + window.escapeHtml(pm.id) + '" onclick="app.mus.rejectPendingMatch(this.dataset.pendingId)" style="background: #dc2626; color: #fff; border: none; border-radius: 8px; padding: 5px 9px; font-size: 0.75rem; font-weight: 800; cursor: pointer;">🗑️ Rechazar</button>' +
                                '</div>' +
                            '</div>' +
                        '</div>';
                    }).join('') +
                '</div>' +
            '</div>';
    },

    showAddMatchModal: (tourneyMatchId = null) => {
        if (app.mus.isReadOnly()) return alert('👁️ Con el rango Habitual solo puedes consultar las estadísticas de Mus.');
        if(!app.myPlayerName) return alert("Identifícate primero.");

        const canConfirm = app.mus.canConfirmMatches();
        const noticeEl = document.getElementById('musPendingMatchNotice');
        if (noticeEl) noticeEl.classList.toggle('hidden', canConfirm);

        if(app.mus.currentRoom === 'ABSOLUTA') return alert("Selecciona una sala específica.");
        
        document.getElementById('musAddMatchModal').classList.remove('hidden');
        document.getElementById('matchRoomIndicator').innerText = "Sala: " + app.mus.currentRoom;
        document.getElementById('musS1').innerText = "0"; 
        document.getElementById('musS2').innerText = "0";

        app.mus.renderMatchPlayerSelects();

        const modal = document.getElementById('musAddMatchModal');
        delete modal.dataset.tourneyMatchId;

        // Auto rellenar si venimos de un cuadro de torneo
        if (tourneyMatchId && typeof tourneyMatchId === 'string') {
            modal.dataset.tourneyMatchId = tourneyMatchId;
            const roomData = app.mus.data.rooms.find(r => r.name === app.mus.currentRoom);
            if(roomData) {
                const state = JSON.parse(roomData.tournamentState || "{}");
                let match = null;
                if (state.phase === 'GROUPS' && state.groups) {
                    Object.values(state.groups).forEach(g => { const m = g.matches.find(x=>x.id===tourneyMatchId); if(m) match=m; });
                }
                else if (state.phase === 'BRACKET' && state.bracket && state.bracket.rounds) {
                    state.bracket.rounds.forEach(r => { const m = r.matches.find(x=>x.id===tourneyMatchId); if(m) match=m; });
                }

                if (match) {
                    const [p1A, p1B] = (match.p1 || '').split(' y ');
                    const [p2A, p2B] = (match.p2 || '').split(' y ');
                    setTimeout(() => {
                        app.mus.forceSelectValue('musP1', p1A); app.mus.forceSelectValue('musP2', p1B);
                        app.mus.forceSelectValue('musP3', p2A); app.mus.forceSelectValue('musP4', p2B);
                    }, 50);
                }
            }
        }
    },

    forceSelectValue: (id, val) => {
        const el = document.getElementById(id);
        if (!el) return;
        if (!Array.from(el.options).some(o => o.value === val)) {
            el.innerHTML += `<option value="${val}">${val}</option>`;
        }
        el.value = val;
    },

    submitMatch: () => {
        const p1 = document.getElementById('musP1').value; const p2 = document.getElementById('musP2').value;
        const p3 = document.getElementById('musP3').value; const p4 = document.getElementById('musP4').value;
        const s1 = document.getElementById('musS1').innerText; const s2 = document.getElementById('musS2').innerText;

        if (!p1 || !p2 || !p3 || !p4 || s1==="" || s2==="") return alert("Datos incompletos.");
        if (new Set([p1,p2,p3,p4]).size !== 4) return alert("Jugadores duplicados.");

        const tourneyMatchId = document.getElementById('musAddMatchModal').dataset.tourneyMatchId || null;

        socket.emit('mus_action', { 
            type: 'addMatch', 
            value: { roomId: app.mus.currentRoom, p1, p2, p3, p4, s1: parseInt(s1), s2: parseInt(s2), addedBy: app.myPlayerName, tourneyMatchId } 
        });
        document.getElementById('musAddMatchModal').classList.add('hidden');
    },

    changeScore: (team, delta) => {
        const el = document.getElementById('musS' + team);
        let val = parseInt(el.innerText) + delta;
        if (val < 0) val = 0;
        el.innerText = val;
    },

    setScore: (team, value) => {
        const el = document.getElementById('musS' + team);
        if (el) el.innerText = Math.max(0, parseInt(value, 10) || 0);
    },

    fillLastMatchPlayers: () => {
        const roomMatches = app.mus.getRoomMatches().slice().sort((a, b) => Number(b.id) - Number(a.id));
        if (!roomMatches.length) return alert('No hay partidas previas en esta sala.');
        const last = roomMatches[0];
        [last.p1, last.p2, last.p3, last.p4].forEach(p => {
            if (p && !app.mus.currentMatchPlayers.includes(p)) {
                app.mus.currentMatchPlayers.push(p);
            }
        });
        app.mus.currentMatchPlayers.sort();
        app.mus.forceSelectValue('musP1', last.p1);
        app.mus.forceSelectValue('musP2', last.p2);
        app.mus.forceSelectValue('musP3', last.p3);
        app.mus.forceSelectValue('musP4', last.p4);
        app.mus.updateMatchSelects();
    },

    swapMatchTeams: () => {
        const p2 = document.getElementById('musP2')?.value || '';
        const p3 = document.getElementById('musP3')?.value || '';
        if (document.getElementById('musP2')) document.getElementById('musP2').value = p3;
        if (document.getElementById('musP3')) document.getElementById('musP3').value = p2;
        app.mus.updateMatchSelects();
    },

    clearMatchForm: () => {
        ['musP1', 'musP2', 'musP3', 'musP4'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        app.mus.setScore(1, 0);
        app.mus.setScore(2, 0);
        app.mus.updateMatchSelects();
    },

    toggleQuickPlayerChip: (playerName) => {
        const ids = ['musP1', 'musP2', 'musP3', 'musP4'];
        const existingId = ids.find(id => document.getElementById(id)?.value === playerName);
        if (existingId) {
            document.getElementById(existingId).value = '';
            app.mus.updateMatchSelects();
            return;
        }
        const emptyId = ids.find(id => !document.getElementById(id)?.value);
        if (!emptyId) return;
        app.mus.forceSelectValue(emptyId, playerName);
        app.mus.updateMatchSelects();
    },

    updateMatchModalClock: () => {
        const dtEl = document.getElementById('matchCurrentDateTime');
        if (!dtEl) return;
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        dtEl.textContent = pad(now.getDate()) + '/' + pad(now.getMonth() + 1) + '/' + now.getFullYear() + ' · ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    },

    renderQuickPlayerChips: () => {
        app.mus.updateMatchModalClock();
        const box = document.getElementById('musQuickPlayerChips');
        if (!box) return;
        const selected = ['musP1', 'musP2', 'musP3', 'musP4'].map(id => document.getElementById(id)?.value || '');
        const freq = {};
        const sourceMatches = (app.mus.data && Array.isArray(app.mus.data.matches)) ? app.mus.data.matches : app.mus.getRoomMatches();
        sourceMatches.forEach(m => {
            [m.p1, m.p2, m.p3, m.p4].forEach(p => {
                const key = String(p || '').trim().toLowerCase();
                if (key) freq[key] = (freq[key] || 0) + 1;
            });
        });
        const ordered = [...app.mus.currentMatchPlayers].sort((a, b) => {
            const fa = freq[String(a || '').trim().toLowerCase()] || 0;
            const fb = freq[String(b || '').trim().toLowerCase()] || 0;
            return (fb - fa) || a.localeCompare(b);
        });
        box.innerHTML = ordered.map(p => {
            const idx = selected.indexOf(p);
            const isTeam1 = idx === 0 || idx === 1;
            const isTeam2 = idx === 2 || idx === 3;
            const badge = isTeam1 ? '<span style="font-size:0.82em;">🔵</span>' : (isTeam2 ? '<span style="font-size:0.82em;">🔴</span>' : '');
            const activeClass = isTeam1 ? 'is-team1' : (isTeam2 ? 'is-team2' : '');
            const avatarSvg = window.UserAvatar ? window.UserAvatar.render(p, 18) : '';
            return '<button type="button" class="mus-player-chip ' + activeClass + '" style="display:inline-flex; align-items:center; gap:5px; padding:4px 9px;" data-player="' + window.escapeHtml(p) + '" onclick="app.mus.toggleQuickPlayerChip(this.dataset.player)">' +
                badge +
                '<span style="display:inline-flex; align-items:center; pointer-events:none;">' + avatarSvg + '</span>' +
                '<span>' + window.escapeHtml(p) + '</span>' +
            '</button>';
        }).join('');
    },

    currentMatchPlayers: [],

    renderMatchPlayerSelects: () => {
        if (!app.mus.data) return;

        let playersToList = [];

        if (app.mus.currentRoom === 'ABSOLUTA') {
            playersToList = [...app.mus.data.players];
        } else {
            const roomData = app.mus.data.rooms.find(r => r.name === app.mus.currentRoom);
            if (roomData && roomData.state && roomData.state.players) {
                playersToList = [...roomData.state.players];
            } else {
                playersToList = [];
            }

            const roomMatches = app.mus.getRoomMatches();
            roomMatches.forEach(m => {
                if(!playersToList.includes(m.p1)) playersToList.push(m.p1);
                if(!playersToList.includes(m.p2)) playersToList.push(m.p2);
                if(!playersToList.includes(m.p3)) playersToList.push(m.p3);
                if(!playersToList.includes(m.p4)) playersToList.push(m.p4);
            });
        }

        const allMatchesForSort = (app.mus.data && Array.isArray(app.mus.data.matches)) ? app.mus.data.matches : [];
        const globalFreq = {};
        allMatchesForSort.forEach(m => {
            [m.p1, m.p2, m.p3, m.p4].forEach(p => {
                const k = String(p || '').trim().toLowerCase();
                if (k) globalFreq[k] = (globalFreq[k] || 0) + 1;
            });
        });
        playersToList.sort((a, b) => {
            const fa = globalFreq[String(a || '').trim().toLowerCase()] || 0;
            const fb = globalFreq[String(b || '').trim().toLowerCase()] || 0;
            return (fb - fa) || a.localeCompare(b);
        });
        app.mus.currentMatchPlayers = playersToList;

        ['musP1', 'musP2', 'musP3', 'musP4'].forEach(id => {
            const el = document.getElementById(id);
            if(el) {
                el.innerHTML = '<option value="">-- Elige --</option>' + playersToList.map(p => '<option value="' + window.escapeHtml(p) + '">' + window.escapeHtml(p) + '</option>').join('');
                el.value = "";
                el.setAttribute("onchange", "app.mus.updateMatchSelects()");
            }
        });
        app.mus.renderQuickPlayerChips();
    },

    updateMatchSelects: () => {
        const selects = ['musP1', 'musP2', 'musP3', 'musP4'];
        const selectedValues = selects.map(id => document.getElementById(id).value).filter(v => v !== "");

        selects.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            const currentVal = el.value;

            let html = '<option value="">-- Elige --</option>';
            app.mus.currentMatchPlayers.forEach(p => {
                if (!selectedValues.includes(p) || p === currentVal) {
                    html += '<option value="' + window.escapeHtml(p) + '" ' + (p === currentVal ? 'selected' : '') + '>' + window.escapeHtml(p) + '</option>';
                }
            });
            el.innerHTML = html;
        });
        app.mus.renderQuickPlayerChips();
    },

    // --- FUNCIONES DE ANÁLISIS, RANKING Y LOGS ---
    toggleDayByDay: (active, max) => {
        app.mus.dayByDayActive = active;
        if (active) app.mus.dayByDayLimit = max;
        app.mus.changeView();
    },

    changeDayByDay: (delta) => {
        const max = app.mus.getFilteredMatches().length;
        app.mus.dayByDayLimit += delta;
        if (app.mus.dayByDayLimit < 0) app.mus.dayByDayLimit = 0;
        if (app.mus.dayByDayLimit > max) app.mus.dayByDayLimit = max;
        app.mus.changeView();
    },

    toggleMin3Rounds: (active) => {
        app.mus.min3RoundsActive = active;
        app.mus.changeView();
    },

    toggleNormalize: (active) => {
        app.mus.normalizeActive = active;
        app.mus.changeView();
    },

    renderLog: (container, filterAuthor = 'ALL') => {
        const allMatches = app.mus.getRoomMatches();
        if(allMatches.length === 0) { container.innerHTML = "<p>Sin partidas registradas.</p>"; return; }

        const authors = [...new Set(allMatches.map(m => m.addedBy).filter(Boolean))].sort();
        let matches = [...allMatches].sort((a,b) => b.id - a.id);
        if (filterAuthor !== 'ALL') matches = matches.filter(m => m.addedBy === filterAuthor);
        
        matches = matches.slice(0, 30);

        let html = `
        <div style="margin-bottom:15px; text-align:left;">
            <label style="color:#aaa; font-size:0.8em; margin-right:5px;">Filtrar autor:</label>
            <select id="logAuthorFilter" onchange="app.mus.renderLog(document.getElementById('musStatsContainer'), this.value)" style="padding:5px; border-radius:5px; background:#222; color:#fff; border:1px solid #444;">
                <option value="ALL">🌟 Todos</option>
                ${authors.map(a => `<option value="${window.escapeHtml(a)}" ${a===filterAuthor?'selected':''}>${window.escapeHtml(a)}</option>`).join('')}
            </select>
        </div>
        <div class="mus-table-wrapper"><table class="mus-table">
            <tr>
                <th style="width:25%">Fecha</th>
                <th>Resultado</th>
                <th>Autor</th>
                <th style="width:10%"></th>
            </tr>`;
            
        matches.forEach(m => {
            const d = new Date(m.date);
            const dateStr = `${d.getDate()}/${d.getMonth()+1} ${d.getHours()}:${d.getMinutes()<10?'0':''}${d.getMinutes()}`;
            const res = `<span style="color:#74b9ff">${window.escapeHtml(m.p1)}+${window.escapeHtml(m.p2)}</span> (${Number(m.s1) || 0}) <br>vs<br> <span style="color:#ff7675">${window.escapeHtml(m.p3)}+${window.escapeHtml(m.p4)}</span> (${Number(m.s2) || 0})`;
            let delBtn = "";
            
            const reqUser = app.myPlayerName ? app.myPlayerName.toLowerCase() : "";
            const addedByUser = m.addedBy ? m.addedBy.toLowerCase() : "";
            const isAdmin = app.mus.isAdmin();
            const isOwner = reqUser !== "" && reqUser === addedByUser;

            if (isAdmin || isOwner) {
                delBtn = `<button data-match-id="${window.escapeHtml(m.id)}" onclick="if(confirm('¿Borrar partida?')) socket.emit('mus_action', { type: 'deleteMatch', id: this.dataset.matchId, user: app.myPlayerName })" style="padding:4px 8px; background:#e74c3c; font-size:0.8em; cursor:pointer;">🗑️</button>`;
            }
            html += `<tr>
                <td style="font-size:0.8em; color:#aaa">${dateStr}</td>
                <td style="line-height:1.2">${res}</td>
                <td style="font-size:0.8em; color:#e1b12c">${window.escapeHtml(m.addedBy || '?')}</td>
                <td>${delBtn}</td>
            </tr>`;
        });
        html += `</table></div>`;
        container.innerHTML = html;
    },

    runAnalysis: () => {
        const mode = document.getElementById('musViewMode').value;
        const container = document.getElementById('musStatsContainer');
        const chartSection = document.getElementById('musChartSection');
        
        container.innerHTML = "";
        chartSection.classList.add('hidden');

        if (mode === 'examinar_persona') {
            const player = document.getElementById('musExamPlayer').value;
            const examType = document.getElementById('musExamTypeP').value;
            if (!player || player === 'all') return;

            if (examType === 'vs_win') {
                chartSection.classList.remove('hidden');
                app.mus.renderChart(player);
            } else {
                app.mus.renderDetailedAnalysis(container, player, examType);
            }
        } 
        else if (mode === 'examinar_pareja') {
            const p1 = document.getElementById('musExamPair1').value;
            const p2 = document.getElementById('musExamPair2').value;
            const examType = document.getElementById('musExamTypePair').value;
            
            if (!p1 || p1 === 'all' || !p2 || p2 === 'all') return;

            const pair = [p1, p2].sort().join(' y ');

            if (examType === 'vs_pair_win') {
                chartSection.classList.remove('hidden');
                app.mus.renderChart(pair);
            } else {
                app.mus.renderDetailedAnalysis(container, pair, examType);
            }
        }
    },

    renderAdminPanel: (container) => {
        if (!app.mus.isAdmin()) return;
        
        let html = `<h3 style="color:#f1c40f">⚙️ Panel de Administración</h3>`;
        
        html += `
            <div class="card" style="background: rgba(46, 213, 115, 0.1); border: 1px solid #2ed573; margin-bottom: 20px;">
                <p style="font-size: 0.8em; color: #ccc; margin-bottom: 10px;">Corrige nombres (ej: "carlos" -> "Carlos") y fusiona duplicados.</p>
                <button onclick="app.mus.adminNormalizeNames()" class="main-btn" style="background:#2ed573; padding: 10px; margin:0;">✨ Normalizar Nombres</button>
            </div>
        `;

        html += `<h4 style="color:#aaa; border-bottom:1px solid #444; padding-bottom:5px; text-align:left;">👤 Jugadores</h4>`;
        html += `<ul style="list-style:none; padding:0; text-align:left; max-height: 250px; overflow-y: auto;">`;
        app.mus.data.players.forEach(p => {
            const safeP = window.escapeHtml(p);
            const miniMonigote = window.UserAvatar ? window.UserAvatar.render(p, 22) : '';
            html += `<li style="margin-bottom:8px; background:rgba(15, 23, 42, 0.88); border:1px solid rgba(255, 255, 255, 0.12); padding:10px 12px; border-radius:10px; display:flex; flex-direction:column; gap:8px;">
                <div style="display:flex; align-items:center; gap:6px; width:100%; min-width:0;">
                    <span style="color:#fff; font-weight:800; font-size:0.96em; word-break:break-word;">${safeP}</span>
                    ${miniMonigote}
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:6px; width:100%;">
                    <button type="button" data-player="${safeP}" onclick="window.UserAvatar && window.UserAvatar.openEditor(this.dataset.player)" style="flex:1; min-width:92px; background:#8e44ad; color:#fff; padding:6px 8px; font-size:0.78em; margin:0;">🧑 Monigote</button>
                    <button type="button" data-player="${safeP}" onclick="app.mus.adminRenamePlayer(this.dataset.player)" style="flex:1; min-width:92px; background:#3498db; color:#fff; padding:6px 8px; font-size:0.78em; margin:0;">✏️ Modificar</button>
                    <button type="button" data-player="${safeP}" onclick="app.mus.adminDeletePlayer(this.dataset.player)" style="flex:1; min-width:86px; background:#e74c3c; color:#fff; padding:6px 8px; font-size:0.78em; margin:0;">🗑️ Eliminar</button>
                </div>
            </li>`;
        });
        html += `</ul>`;

        html += `<h4 style="color:#aaa; border-bottom:1px solid #444; padding-bottom:5px; margin-top:20px; text-align:left;">📝 Partidas (Sala: ${app.mus.currentRoom})</h4>`;
        const matches = app.mus.getRoomMatches().sort((a,b) => b.id - a.id);
        
        if (matches.length === 0) {
            html += `<p style="text-align:left;">No hay partidas registradas en esta sala.</p>`;
        } else {
            html += `<div style="display:flex; flex-direction:column; gap:10px; max-height: 500px; overflow-y: auto;">`;
            matches.forEach(m => {
                const d = new Date(m.date);
                const dateStr = `${d.getDate()}/${d.getMonth()+1} ${d.getHours()}:${d.getMinutes()<10?'0':''}${d.getMinutes()}`;
                
                html += `<div style="background:#222; padding:10px; border-radius:5px; text-align:left; border-left:3px solid #f1c40f;">
                    <div style="font-size:0.8em; color:#aaa; margin-bottom:5px; display:flex; justify-content:space-between;">
                        <span>🗓️ ${dateStr}</span>
                        <span>ID: ${m.id}</span>
                    </div>
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <div style="color:#fff; font-size:0.9em; flex:1;">
                            <span style="color:#74b9ff">${m.p1} y ${m.p2}</span> (<span style="color:#fff; font-weight:bold">${m.s1}</span>)<br>
                            <span style="color:#aaa; font-size:0.8em">VS</span><br>
                            <span style="color:#ff7675">${m.p3} y ${m.p4}</span> (<span style="color:#fff; font-weight:bold">${m.s2}</span>)
                        </div>
                        <div style="display:flex; flex-direction:column; gap:5px; align-items:flex-end;">
                            <button onclick="app.mus.adminEditMatchPlayers('${m.id}')" style="background:#9b59b6; padding:4px 8px; font-size:0.8em; width:auto;">👥 Jugadores</button>
                            <button onclick="app.mus.adminEditMatchScore('${m.id}')" style="background:#e67e22; padding:4px 8px; font-size:0.8em; width:auto;">🔢 Resultado</button>
                        </div>
                    </div>
                </div>`;
            });
            html += `</div>`;
        }
        container.innerHTML = html;
    },

    adminRenamePlayer: (oldName) => {
        app.mus.openTextFormModal({
            title: '✏️ Cambiar nombre del jugador',
            description: 'El cambio se aplicará al registro global del jugador.',
            submitLabel: 'Guardar nombre',
            fields: [{
                key: 'newName',
                label: 'Nuevo nombre',
                value: oldName,
                maxLength: 80
            }],
            onSubmit: ({ newName }) => {
                const normalized = app.mus.formatDisplayPlayerName(newName);
                if (!normalized || normalized === oldName) return;

                socket.emit('mus_action', {
                    type: 'adminEditPlayer',
                    user: app.myPlayerName,
                    value: { oldName, newName: normalized }
                });
            }
        });
    },

    adminDeletePlayer: (name) => {
        if(confirm(`¿Seguro que quieres eliminar al jugador "${name}" de la lista?\n(Las partidas que haya jugado se mantendrán intactas en el historial)`)) {
            socket.emit('mus_action', { type: 'adminDeletePlayer', user: app.myPlayerName, value: name });
        }
    },
    
    adminEditMatchPlayers: (id) => {
        const m = app.mus.data.matches.find(x => String(x.id) === String(id));
        if (!m) return alert("Error: Partida no encontrada en los datos locales.");

        app.mus.openTextFormModal({
            title: '👥 Editar jugadores de la partida',
            description: 'Modifica los cuatro jugadores y guarda el resultado.',
            submitLabel: 'Guardar cambios',
            fields: [
                { key: 'p1', label: 'Jugador 1 · Equipo Azul', value: m.p1, maxLength: 80 },
                { key: 'p2', label: 'Jugador 2 · Equipo Azul', value: m.p2, maxLength: 80 },
                { key: 'p3', label: 'Jugador 3 · Equipo Rojo', value: m.p3, maxLength: 80 },
                { key: 'p4', label: 'Jugador 4 · Equipo Rojo', value: m.p4, maxLength: 80 }
            ],
            onSubmit: ({ p1, p2, p3, p4 }) => {
                socket.emit('mus_action', {
                    type: 'adminEditMatch',
                    user: app.myPlayerName,
                    value: {
                        id: String(id),
                        p1: app.mus.formatDisplayPlayerName(p1),
                        p2: app.mus.formatDisplayPlayerName(p2),
                        p3: app.mus.formatDisplayPlayerName(p3),
                        p4: app.mus.formatDisplayPlayerName(p4),
                        s1: m.s1,
                        s2: m.s2
                    }
                });
            }
        });
    },

    adminEditMatchScore: (id) => {
        // Aseguramos que la comparación sea entre Textos
        const m = app.mus.data.matches.find(x => String(x.id) === String(id));
        if(!m) return alert("Error: Partida no encontrada en los datos locales.");
        
        const s1 = prompt(`Puntuación Equipo Azul (${m.p1} y ${m.p2}):`, m.s1);
        const s2 = prompt(`Puntuación Equipo Rojo (${m.p3} y ${m.p4}):`, m.s2);
        
        if(s1 !== null && s2 !== null) {
            socket.emit('mus_action', { 
                type: 'adminEditMatch', 
                user: app.myPlayerName, 
                value: { 
                    id: String(id), 
                    p1: m.p1, p2: m.p2, p3: m.p3, p4: m.p4, 
                    s1: parseInt(s1), s2: parseInt(s2) 
                } 
            });
        }
    },

    computeChessEloStats: (matchesToProcess, mode) => {
        const BASE_ELO = 1000;
        const K_FACTOR = 32;
        const ratings = {};
        const lastDelta = {};
        const peaks = {};

        const ensure = (key) => {
            if (ratings[key] === undefined) {
                ratings[key] = BASE_ELO;
                lastDelta[key] = 0;
                peaks[key] = BASE_ELO;
            }
        };

        const ordered = [...matchesToProcess].sort((a, b) => Number(a.id) - Number(b.id));

        ordered.forEach(m => {
            const s1 = Number(m.s1) || 0;
            const s2 = Number(m.s2) || 0;
            if (s1 + s2 === 0) return;

            const totalRounds = s1 + s2;
            const actual1 = s1 > s2 ? 1 : (s1 < s2 ? 0 : 0.5);
            const movMultiplier = s1 === s2 ? 1 : (1 + 0.15 * (Math.abs(s1 - s2) / totalRounds));
            const team1Players = [m.p1, m.p2].filter(Boolean);
            const team2Players = [m.p3, m.p4].filter(Boolean);
            if (!team1Players.length || !team2Players.length) return;

            const isPairMode = mode === 'ranking_pair';
            const k1 = isPairMode ? [m.p1, m.p2].sort().join(' y ') : null;
            const k2 = isPairMode ? [m.p3, m.p4].sort().join(' y ') : null;

            if (isPairMode) {
                ensure(k1);
                ensure(k2);
                const r1 = ratings[k1];
                const r2 = ratings[k2];
                const expected1 = 1 / (1 + Math.pow(10, (r2 - r1) / 400));
                const delta = K_FACTOR * movMultiplier * (actual1 - expected1);
                ratings[k1] += delta;
                lastDelta[k1] = delta;
                peaks[k1] = Math.max(peaks[k1], ratings[k1]);
                ratings[k2] -= delta;
                lastDelta[k2] = -delta;
                peaks[k2] = Math.max(peaks[k2], ratings[k2]);
            } else {
                team1Players.forEach(ensure);
                team2Players.forEach(ensure);
                const avg1 = team1Players.reduce((acc, p) => acc + ratings[p], 0) / team1Players.length;
                const avg2 = team2Players.reduce((acc, p) => acc + ratings[p], 0) / team2Players.length;
                const expected1 = 1 / (1 + Math.pow(10, (avg2 - avg1) / 400));
                const delta = K_FACTOR * movMultiplier * (actual1 - expected1);
                team1Players.forEach(p => {
                    ratings[p] += delta;
                    lastDelta[p] = delta;
                    peaks[p] = Math.max(peaks[p], ratings[p]);
                });
                team2Players.forEach(p => {
                    ratings[p] -= delta;
                    lastDelta[p] = -delta;
                    peaks[p] = Math.max(peaks[p], ratings[p]);
                });
            }
        });

        return { ratings, lastDelta, peaks, base: BASE_ELO };
    },

    computeStreaksEngine: (matchesToProcess, mode) => {
        const ascMatches = [...matchesToProcess].sort((a, b) => Number(a.id) - Number(b.id));
        const streaks = {};
        const allWinStreaks = [];
        const allLossStreaks = [];

        ascMatches.forEach(m => {
            if (m.s1 + m.s2 <= 1) return;
            let t1Won = null;
            if (m.s1 > m.s2) t1Won = true;
            else if (m.s1 < m.s2) t1Won = false;

            const processEntity = (entity, won, myScore, oppScore) => {
                if (won === null) return;
                if (!streaks[entity]) streaks[entity] = { type: null, val: 0, matches: 0 };

                if (won) {
                    if (streaks[entity].type === 'loss') {
                        allLossStreaks.push({ n: entity, val: streaks[entity].val, matches: streaks[entity].matches, active: false });
                        streaks[entity] = { type: 'win', val: myScore, matches: 1 };
                    } else {
                        streaks[entity].type = 'win';
                        streaks[entity].val += myScore;
                        streaks[entity].matches += 1;
                    }
                } else {
                    if (streaks[entity].type === 'win') {
                        allWinStreaks.push({ n: entity, val: streaks[entity].val, matches: streaks[entity].matches, active: false });
                        streaks[entity] = { type: 'loss', val: oppScore, matches: 1 };
                    } else {
                        streaks[entity].type = 'loss';
                        streaks[entity].val += oppScore;
                        streaks[entity].matches += 1;
                    }
                }
            };

            if (mode === 'ranking_pair') {
                const [n1, n2] = r.name.split(' y ');
                const m1 = window.UserAvatar ? window.UserAvatar.render(n1 || '', 30, null, 'left') : '';
                const m2 = window.UserAvatar ? window.UserAvatar.render(n2 || '', 30, null, 'left') : '';
                nameHtml =
                    '<div style="display:flex; flex-direction:column; gap:5px; width:100%;">' +
                        '<div style="display:flex; align-items:center; min-height:30px;">' +
                            m1 + '<span style="white-space:nowrap;">' + window.escapeHtml(n1 || '') + ' &amp;</span>' +
                        '</div>' +
                        '<div style="display:flex; align-items:center; min-height:30px;">' +
                            m2 + '<span style="white-space:nowrap;">' + window.escapeHtml(n2 || '') + '</span>' +
                        '</div>' +
                    '</div>';
            } else {
                [m.p1, m.p2].forEach(p => processEntity(p, t1Won, m.s1, m.s2));
                [m.p3, m.p4].forEach(p => processEntity(p, t1Won === null ? null : !t1Won, m.s2, m.s1));
            }
        });

        Object.entries(streaks).forEach(([n, data]) => {
            if (data.type === 'win') allWinStreaks.push({ n, val: data.val, matches: data.matches, active: true });
            if (data.type === 'loss') allLossStreaks.push({ n, val: data.val, matches: data.matches, active: true });
        });

        return { allWinStreaks, allLossStreaks };
    },

    updateFloatingStreakBadge: () => {
        const badge = document.getElementById('musFloatingStreakBadge');
        if (!badge || !app.mus.data) return;
        const matches = app.mus.getFilteredMatches();
        const { allWinStreaks } = app.mus.computeStreaksEngine(matches, 'ranking_player');
        const topActive = allWinStreaks.filter(s => s.active).sort((a, b) => b.val - a.val)[0];
        badge.textContent = topActive ? ('+' + topActive.val + ' ' + topActive.n) : 'Rachas';
    },

    openActiveStreaksModal: () => {
        app.mus.dayByDayActive = false;
        app.mus.min3RoundsActive = false;
        app.mus.normalizeActive = false;
        const modal = document.getElementById('musActiveStreaksModal');
        const content = document.getElementById('musActiveStreaksContent');
        const sub = document.getElementById('musActiveStreaksSubtitle');
        if (!modal || !content) return;

        let matches = app.mus.getFilteredMatches();
        if (app.mus.min3RoundsActive) matches = matches.filter(m => (m.s1 + m.s2) >= 3);

        const playerStreaks = app.mus.computeStreaksEngine(matches, 'ranking_player');
        const pairStreaks = app.mus.computeStreaksEngine(matches, 'ranking_pair');

        const activePlayerWins = playerStreaks.allWinStreaks.filter(s => s.active).sort((a, b) => b.val - a.val);
        const activePlayerLosses = playerStreaks.allLossStreaks.filter(s => s.active).sort((a, b) => b.val - a.val);
        const activePairWins = pairStreaks.allWinStreaks.filter(s => s.active).sort((a, b) => b.val - a.val);
        const activePairLosses = pairStreaks.allLossStreaks.filter(s => s.active).sort((a, b) => b.val - a.val);

        if (sub) {
            const periodLabel = document.getElementById('musPeriodFilter')?.selectedOptions?.[0]?.text || 'Siempre';
            sub.textContent = 'Sala: ' + app.mus.currentRoom + ' · Periodo: ' + periodLabel;
        }

        const renderList = (items, isWin) => {
            if (!items.length) return '<div style="color:#94a3b8; font-size:0.84em; padding:6px 0;">Sin rachas activas actualmente.</div>';
            return items.slice(0, 8).map((s, idx) =>
                '<div style="display:flex; justify-content:space-between; align-items:center; padding:7px 10px; margin-bottom:5px; background:rgba(0,0,0,0.28); border-radius:10px; border-left:3px solid ' + (isWin ? '#34d399' : '#f87171') + ';">' +
                    '<div style="min-width:0; padding-right:8px;">' +
                        '<div style="font-weight:800; color:#fff; font-size:0.92em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">' + (idx + 1) + '. ' + window.escapeHtml(s.n) + '</div>' +
                        '<div style="font-size:0.74em; color:#a7f3d0;">' + s.matches + ' ' + (s.matches === 1 ? 'partida seguida' : 'partidas seguidas') + '</div>' +
                    '</div>' +
                    '<div style="font-weight:900; font-size:1em; color:' + (isWin ? '#4ade80' : '#fca5a5') + '; white-space:nowrap;">' +
                        (isWin ? '🔥 +' : '❄️ -') + s.val + ' r.' +
                    '</div>' +
                '</div>'
            ).join('');
        };

        content.innerHTML =
            '<div style="margin-bottom:14px;">' +
                '<div style="font-size:0.82em; font-weight:900; color:#4ade80; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:6px;">👤 Jugadores en Racha Positiva</div>' +
                renderList(activePlayerWins, true) +
            '</div>' +
            '<div style="margin-bottom:14px;">' +
                '<div style="font-size:0.82em; font-weight:900; color:#fbbf24; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:6px;">Parejas en Racha Positiva</div>' +
                renderList(activePairWins, true) +
            '</div>' +
            '<div style="margin-bottom:14px;">' +
                '<div style="font-size:0.82em; font-weight:900; color:#fca5a5; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:6px;">❄️ Jugadores en Racha Negativa</div>' +
                renderList(activePlayerLosses, false) +
            '</div>' +
            '<div>' +
                '<div style="font-size:0.82em; font-weight:900; color:#fda4af; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:6px;">🧊 Parejas en Racha Negativa</div>' +
                renderList(activePairLosses, false) +
            '</div>';

        modal.classList.remove('hidden');
    },

    lastClassificationMap: {},

    getPlayerClassificationSummary: (playerName) => {
        const target = String(playerName || '').trim().toLowerCase();
        if (!target || !app.mus || !app.mus.data) return null;

        // 1. Si ya está en la tabla de clasificación renderizada, extraerla directamente
        if (app.mus.lastClassificationMap && app.mus.lastClassificationMap[target]) {
            return app.mus.lastClassificationMap[target];
        }

        // 2. Si estamos en otra pestaña de Mus (Logs, Rachas, Predictor), extraer con los mismos filtros activos
        const matches = app.mus.getFilteredMatches();
        let matchesToProcess = [...matches].sort((a, b) => Number(a.id) - Number(b.id));
        if (app.mus.dayByDayActive) {
            matchesToProcess = matchesToProcess.slice(0, app.mus.dayByDayLimit);
        }
        if (app.mus.min3RoundsActive) {
            matchesToProcess = matchesToProcess.filter(m => (Number(m.s1) + Number(m.s2)) >= 3);
        }

        const eloData = app.mus.computeChessEloStats(matchesToProcess, 'ranking_player');
        const streakData = app.mus.computeStreaksEngine(matchesToProcess, 'ranking_player');

        let displayName = playerName;
        let roundsWon = 0;
        let roundsLost = 0;
        let matchesPlayed = 0;

        matchesToProcess.forEach(m => {
            const s1 = Number(m.s1) || 0;
            const s2 = Number(m.s2) || 0;
            [m.p1, m.p2, m.p3, m.p4].forEach((p, idx) => {
                if (String(p || '').trim().toLowerCase() === target) {
                    displayName = p;
                    matchesPlayed += 1;
                    if (idx < 2) {
                        roundsWon += s1;
                        roundsLost += s2;
                    } else {
                        roundsWon += s2;
                        roundsLost += s1;
                    }
                }
            });
        });

        const eloKey = Object.keys(eloData.ratings || {}).find(k => k.toLowerCase() === target);
        const elo = eloKey ? Math.round(eloData.ratings[eloKey]) : (eloData.base || 1000);
        const eloDelta = eloKey ? Math.round(eloData.lastDelta[eloKey] || 0) : 0;

        const winEntries = (streakData.allWinStreaks || []).filter(s => String(s.n || '').trim().toLowerCase() === target);
        const lossEntries = (streakData.allLossStreaks || []).filter(s => String(s.n || '').trim().toLowerCase() === target);

        const activeWin = winEntries.find(s => s.active);
        const activeLoss = lossEntries.find(s => s.active);
        const bestWinStreak = winEntries.length ? Math.max(...winEntries.map(s => Number(s.val) || 0)) : 0;
        const bestLossStreak = lossEntries.length ? Math.max(...lossEntries.map(s => Number(s.val) || 0)) : 0;

        const totalR = roundsWon + roundsLost;
        const winRate = totalR > 0 ? Number(((roundsWon / totalR) * 100).toFixed(1)) : 0;

        return {
            displayName,
            roundsWon,
            roundsLost,
            matchesPlayed,
            winRate,
            elo,
            eloDelta,
            currentWinStreak: activeWin ? (Number(activeWin.val) || 0) : 0,
            currentLossStreak: activeLoss ? (Number(activeLoss.val) || 0) : 0,
            bestWinStreak,
            bestLossStreak
        };
    },

    renderRanking: (container, mode) => {
        app.mus.dayByDayActive = false;
        app.mus.min3RoundsActive = false;
        app.mus.normalizeActive = false;
        const matches = app.mus.getFilteredMatches();
        let matchesToProcess = [...matches].sort((a,b) => Number(a.id) - Number(b.id));
        const totalMatches = matchesToProcess.length;

        if (app.mus.dayByDayActive) {
            matchesToProcess = matchesToProcess.slice(0, app.mus.dayByDayLimit);
        }

        if (app.mus.min3RoundsActive) {
            matchesToProcess = matchesToProcess.filter(m => (m.s1 + m.s2) >= 3);
        }

        const isEloMode = app.mus.metricMode === 'elo';
        const eloData = app.mus.computeChessEloStats(matchesToProcess, mode);

        let stats = {};

        if (app.mus.normalizeActive) {
            const uniquePlayers = Array.from(new Set(matchesToProcess.flatMap(m => [m.p1, m.p2, m.p3, m.p4])));
            const allPairs = [];
            for (let i = 0; i < uniquePlayers.length; i++) {
                for (let j = i + 1; j < uniquePlayers.length; j++) {
                    allPairs.push([uniquePlayers[i], uniquePlayers[j]].sort().join(' y '));
                }
            }

            const getForce = (pairStr) => {
                let won = 0, lost = 0, recentWon = 0, recentLost = 0;
                const limit14 = Date.now() - (14 * 24 * 3600 * 1000);
                matchesToProcess.forEach(m => {
                    const t1 = [m.p1, m.p2].sort().join(' y ');
                    const t2 = [m.p3, m.p4].sort().join(' y ');
                    const isRecent = new Date(m.date).getTime() > limit14;
                    if (t1 === pairStr) { won += m.s1; lost += m.s2; if(isRecent) { recentWon += m.s1; recentLost += m.s2; } }
                    else if (t2 === pairStr) { won += m.s2; lost += m.s1; if(isRecent) { recentWon += m.s2; recentLost += m.s1; } }
                });
                const total = won + lost;
                if (total === 0) return 0.5;
                const histWR = won / total;
                const recentTotal = recentWon + recentLost;
                const recentWR = recentTotal > 0 ? (recentWon / recentTotal) : histWR;
                return (histWR * 0.4) + (recentWR * 0.6);
            };

            const pairForces = {};
            allPairs.forEach(p => pairForces[p] = getForce(p));

            const addSim = (k, w, l) => {
                if(!stats[k]) stats[k] = {rWon:0, rLost:0, pPlayed:0};
                stats[k].pPlayed += 1;
                stats[k].rWon += w;
                stats[k].rLost += l;
            };

            for(let i=0; i<allPairs.length; i++){
                for(let j=i+1; j<allPairs.length; j++){
                    const pA = allPairs[i];
                    const pB = allPairs[j];
                    const pA_arr = pA.split(' y ');
                    const pB_arr = pB.split(' y ');

                    if (pA_arr.some(player => pB_arr.includes(player))) continue;

                    let f1 = pairForces[pA];
                    let f2 = pairForces[pB];

                    let h2hW1 = 0, h2hW2 = 0;
                    matchesToProcess.forEach(m => {
                        const t1 = [m.p1, m.p2].sort().join(' y ');
                        const t2 = [m.p3, m.p4].sort().join(' y ');
                        if (t1 === pA && t2 === pB) { h2hW1 += m.s1; h2hW2 += m.s2; }
                        else if (t2 === pA && t1 === pB) { h2hW1 += m.s2; h2hW2 += m.s1; }
                    });
                    if (h2hW1 + h2hW2 > 0) {
                        const h2hRatio1 = h2hW1 / (h2hW1 + h2hW2);
                        f1 = (f1 * 0.7) + (h2hRatio1 * 0.3);
                        f2 = (f2 * 0.7) + ((1 - h2hRatio1) * 0.3);
                    }
                    if (f1===0 && f2===0) { f1=0.5; f2=0.5; }

                    const probA = f1 / (f1 + f2);
                    const probB = f2 / (f1 + f2);

                    const wA = probA * 10;
                    const wB = probB * 10;

                    if (mode === 'ranking_pair') {
                        addSim(pA, wA, wB);
                        addSim(pB, wB, wA);
                    } else {
                        addSim(pA_arr[0], wA, wB);
                        addSim(pA_arr[1], wA, wB);
                        addSim(pB_arr[0], wB, wA);
                        addSim(pB_arr[1], wB, wA);
                    }
                }
            }
        } else {
            const add = (k, myS, oppS) => {
                if(!stats[k]) stats[k] = {rWon:0, rLost:0, pPlayed:0};
                stats[k].pPlayed++;
                stats[k].rWon += myS;
                stats[k].rLost += oppS;
            };

            if (mode === 'ranking_pair') {
                 matchesToProcess.forEach(m => {
                    add([m.p1, m.p2].sort().join(' y '), m.s1, m.s2);
                    add([m.p3, m.p4].sort().join(' y '), m.s2, m.s1);
                });
            } else {
                matchesToProcess.forEach(m => {
                    [m.p1, m.p2, m.p3, m.p4].forEach((p, idx) => {
                        const pTeam = (idx < 2) ? 1 : 2;
                        add(p, pTeam === 1 ? m.s1 : m.s2, pTeam === 1 ? m.s2 : m.s1);
                    });
                });
            }
        }

        let rows = Object.keys(stats).map(k => {
             const s = stats[k];
             const totalR = s.rWon + s.rLost;
             const elo = eloData.ratings[k] !== undefined ? eloData.ratings[k] : eloData.base;
             const delta = eloData.lastDelta[k] || 0;
             return {
                 name: k,
                 rWon: s.rWon,
                 rLost: s.rLost,
                 pPlayed: s.pPlayed,
                 pct: totalR > 0 ? (s.rWon / totalR) * 100 : 0,
                 dgp: s.rWon - s.rLost,
                 elo,
                 delta
             };
        });

        rows.sort((a,b) => {
            if (isEloMode) {
                if (Math.abs(b.elo - a.elo) > 0.1) return b.elo - a.elo;
            }
            if (Math.abs(b.pct - a.pct) > 0.01) return b.pct - a.pct;
            const totalA = a.rWon + a.rLost;
            const totalB = b.rWon + b.rLost;
            if (a.pct > 50) return totalB - totalA;
            if (a.pct < 50) return totalA - totalB;
            if (b.dgp !== a.dgp) return b.dgp - a.dgp;
            return totalB - totalA;
        });

        const percentages = rows.map(r => r.pct);
        const maxPct = percentages.length > 0 ? Math.max(...percentages) : 100;
        const minPct = percentages.length > 0 ? Math.min(...percentages) : 0;
        const range = (maxPct - minPct) || 1;

        if (mode !== 'ranking_pair') {
            const streakSnapshot = app.mus.computeStreaksEngine(matchesToProcess, 'ranking_player');
            const nextMap = {};
            rows.forEach(r => {
                const key = String(r.name || '').trim().toLowerCase();
                if (!key) return;
                const winEntries = (streakSnapshot.allWinStreaks || []).filter(s => String(s.n || '').trim().toLowerCase() === key);
                const lossEntries = (streakSnapshot.allLossStreaks || []).filter(s => String(s.n || '').trim().toLowerCase() === key);
                const activeWin = winEntries.find(s => s.active);
                const activeLoss = lossEntries.find(s => s.active);
                nextMap[key] = {
                    displayName: r.name,
                    roundsWon: Number.isInteger(r.rWon) ? r.rWon : Number(r.rWon.toFixed(1)),
                    roundsLost: Number.isInteger(r.rLost) ? r.rLost : Number(r.rLost.toFixed(1)),
                    matchesPlayed: r.pPlayed,
                    winRate: Number(r.pct.toFixed(1)),
                    elo: Math.round(r.elo),
                    eloDelta: Math.round(r.delta),
                    currentWinStreak: activeWin ? (Number(activeWin.val) || 0) : 0,
                    currentLossStreak: activeLoss ? (Number(activeLoss.val) || 0) : 0,
                    bestWinStreak: winEntries.length ? Math.max(...winEntries.map(s => Number(s.val) || 0)) : 0,
                    bestLossStreak: lossEntries.length ? Math.max(...lossEntries.map(s => Number(s.val) || 0)) : 0
                };
            });
            app.mus.lastClassificationMap = nextMap;
        }

        const formatNumber = num => Number.isInteger(num) ? num : num.toFixed(1);

        let html =
            '<div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px;">' +
                '<div class="mus-metric-switch" role="group" aria-label="Métrica de clasificación">' +
                    "<button type=\"button\" class=\"mus-metric-pill " + (app.mus.rankingMode === 'individual' ? "is-active" : "") + "\" onclick=\"app.mus.setRankingMode('individual')\">Individual</button>" +
                    "<button type=\"button\" class=\"mus-metric-pill " + (app.mus.rankingMode === 'pair' ? "is-active" : "") + "\" onclick=\"app.mus.setRankingMode('pair')\">Parejas</button>" +
                    "<button type=\"button\" class=\"mus-metric-pill " + (app.mus.rankingMode === 'elo' ? "is-active" : "") + "\" onclick=\"app.mus.setRankingMode('elo')\">ELO</button>" +
                '</div>' +
                '<span style="font-size:0.74em; color:#d1fae5; background:rgba(10,38,24,0.65); padding:4px 9px; border-radius:999px; border:1px solid rgba(255,255,255,0.12);">' +
                    (isEloMode ? 'Base 1000 · K=32' : (totalMatches + ' partidas')) +
                '</span>' +
            '</div>' +
            '<div class="mus-table-wrapper"><table class="mus-table">' +
                '<tr>' +
                    '<th>Pareja / Jugador</th>' +
                    '<th>' + (isEloMode ? 'ELO' : '% WR') + '</th>' +
                    '<th>' + (isEloMode ? 'Δ' : 'DGP') + '</th>' +
                    '<th>R.G.</th>' +
                    '<th>R.P.</th>' +
                '</tr>';

        rows.forEach((r) => {
            let nameHtml = "";
            if (mode === 'ranking_pair') {
                const [n1, n2] = r.name.split(' y ');
                const m1 = window.UserAvatar ? window.UserAvatar.render(n1, 15, null, 'left') : '';
                const m2 = window.UserAvatar ? window.UserAvatar.render(n2, 15, null, 'left') : '';
                nameHtml = '<span class="mus-pair-inline">' + m1 + '<span>' + window.escapeHtml(n1) + '</span><span class="mus-pair-amp">&amp;</span>' + m2 + '<span>' + window.escapeHtml(n2) + '</span></span>';
            } else {
                const monigote = window.UserAvatar ? window.UserAvatar.render(r.name, 36, null, 'left') : '';
                nameHtml = '<button type="button" data-avatar-user="' + window.escapeHtml(r.name.trim().toLowerCase()) + '" title="Ver ficha de ' + window.escapeHtml(r.name) + '" style="display:inline-flex; align-items:center; gap:6px; background:transparent; border:none; color:#fff; font:inherit; font-weight:bold; padding:0; margin:0; cursor:pointer; text-align:left; box-shadow:none; text-shadow:inherit;">' + monigote + '<span style="text-decoration:underline dotted rgba(125,211,252,0.55); text-underline-offset:3px;">' + window.escapeHtml(r.name) + '</span></button>';
            }

            const norm = (r.pct - minPct) / range;
            const hue = 120 + ((1 - norm) * 240);
            const winRateColor = 'hsl(' + hue + ', 85%, 60%)';

            const dgpColor = r.dgp > 0 ? '#4ade80' : (r.dgp < 0 ? '#f87171' : '#cbd5e1');
            const dgpStr = r.dgp > 0 ? ('+' + formatNumber(r.dgp)) : formatNumber(r.dgp);

            const eloRounded = Math.round(r.elo);
            const eloColor = eloRounded >= 1060 ? '#fbbf24' : (eloRounded >= 1000 ? '#38bdf8' : '#fca5a5');
            const deltaRounded = Math.round(r.delta);
            const deltaStr = deltaRounded > 0 ? ('+' + deltaRounded) : String(deltaRounded);
            const deltaColor = deltaRounded > 0 ? '#4ade80' : (deltaRounded < 0 ? '#f87171' : '#94a3b8');

            html += '<tr>' +
                '<td style="font-weight:bold; color:#fff" title="' + window.escapeHtml(r.name) + '">' + nameHtml + '</td>' +
                '<td style="color:' + (isEloMode ? eloColor : winRateColor) + '; font-weight:900">' + (isEloMode ? eloRounded : (r.pct.toFixed(1) + '%')) + '</td>' +
                '<td style="color:' + (isEloMode ? deltaColor : dgpColor) + '; font-weight:bold;">' + (isEloMode ? deltaStr : dgpStr) + '</td>' +
                '<td style="color:#4ade80">' + formatNumber(r.rWon) + '</td>' +
                '<td style="color:#fca5a5">' + formatNumber(r.rLost) + '</td>' +
            '</tr>';
        });
        html += '</table></div>';


        // --- HISTORIAL DE RACHAS (ACTIVAS Y TERMINADAS) ---
        const ascMatches = [...matchesToProcess].sort((a,b) => a.id - b.id);
        let streaks = {}; 
        let allWinStreaks = [];
        let allLossStreaks = [];

        ascMatches.forEach(m => {
            if (m.s1 + m.s2 <= 1) return; // Ignorar partidas nulas o incompletas
            let t1Won = null;
            if (m.s1 > m.s2) t1Won = true;
            else if (m.s1 < m.s2) t1Won = false;

            const processEntity = (entity, won, myScore, oppScore) => {
                if (won === null) return; 
                if (!streaks[entity]) streaks[entity] = { type: null, val: 0 };
                
                if (won) {
                    if (streaks[entity].type === 'loss') {
                        // Racha de derrota cortada
                        allLossStreaks.push({ n: entity, val: streaks[entity].val, active: false });
                        streaks[entity] = { type: 'win', val: myScore };
                    } else {
                        // Sigue ganando
                        streaks[entity].type = 'win';
                        streaks[entity].val += myScore;
                    }
                } else {
                    if (streaks[entity].type === 'win') {
                        // Racha de victoria cortada
                        allWinStreaks.push({ n: entity, val: streaks[entity].val, active: false });
                        streaks[entity] = { type: 'loss', val: oppScore };
                    } else {
                        // Sigue perdiendo
                        streaks[entity].type = 'loss';
                        streaks[entity].val += oppScore;
                    }
                }
            };

            if (mode === 'ranking_pair') {
                const t1 = [m.p1, m.p2].sort().join(' y ');
                const t2 = [m.p3, m.p4].sort().join(' y ');
                processEntity(t1, t1Won, m.s1, m.s2);
                processEntity(t2, t1Won === null ? null : !t1Won, m.s2, m.s1);
            } else {
                [m.p1, m.p2].forEach(p => processEntity(p, t1Won, m.s1, m.s2));
                [m.p3, m.p4].forEach(p => processEntity(p, t1Won === null ? null : !t1Won, m.s2, m.s1));
            }
        });

        // Al terminar de iterar, guardamos las rachas actuales y las marcamos como ACTIVAS
        Object.entries(streaks).forEach(([n, data]) => {
            if (data.type === 'win') allWinStreaks.push({ n, val: data.val, active: true });
            if (data.type === 'loss') allLossStreaks.push({ n, val: data.val, active: true });
        });

        // Función constructora del HTML separando Activas y Terminadas
        const formatStreakSection = (allStreaks, color, isWin) => {
            let actives = allStreaks.filter(s => s.active).sort((a,b) => b.val - a.val);
            let ended = allStreaks.filter(s => !s.active).sort((a,b) => b.val - a.val);

            // Obtener solo la MEJOR racha terminada por jugador/pareja para no repetirlos
            let bestEnded = [];
            let seen = new Set();
            for (let s of ended) {
                if (!seen.has(s.n)) {
                    bestEnded.push(s);
                    seen.add(s.n);
                }
            }

            let top5Ended = bestEnded.slice(0, 3);
            // Referencia para saber el valor mínimo de entrada al Top 5 histórico
            let threshold = top5Ended.length === 3 ? top5Ended[2].val : 0;
            
            let top5Active = actives.slice(0, 3);

            let secHtml = '';

            if (top5Active.length > 0) {
                secHtml += `<div style="font-size:0.85em; color:var(--text-main); margin-bottom:10px; background:var(--mus-badge-bg); padding:4px 8px; border-radius:5px; border:1px solid var(--mus-input-border); box-shadow:0 2px 4px rgba(0,0,0,0.1);">🔥 ACTIVAS</div>`;
                top5Active.forEach((s, i) => {
                    let pBestEnded = bestEnded.find(x => x.n === s.n);
                    let historicalText = '';
                    
                    // Si su mejor racha histórica es suficiente para el top 5 histórico Y es mayor que su actual
                    if (pBestEnded && pBestEnded.val >= threshold && pBestEnded.val > s.val) {
                        historicalText = ` <span style="font-size:0.8em; color:#aaa; font-weight:normal;">(Máx: ${isWin?'+':'-'}${pBestEnded.val})</span>`;
                    }
                    
                    secHtml += `
                    <div style="margin-bottom:8px; font-size:0.95em; border-bottom:1px solid #333; padding-bottom:5px;">
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <span><b>${i+1}. ${s.n}</b>${historicalText}</span>
                            <span style="color:${color}; font-weight:bold;">${isWin ? '+' : '-'}${s.val} rondas</span>
                        </div>
                    </div>`;
                });
            }

            if (top5Ended.length > 0) {
                secHtml += `<div style="font-size:0.85em; color:var(--text-main); margin-top:20px; margin-bottom:10px; background:var(--mus-badge-bg); padding:4px 8px; border-radius:5px; border:1px solid var(--mus-input-border); box-shadow:0 2px 4px rgba(0,0,0,0.1);">🛑 TERMINADAS (Mejores Históricas)</div>`;
                top5Ended.forEach((s, i) => {
                    secHtml += `
                    <div style="margin-bottom:8px; font-size:0.95em; border-bottom:1px solid #333; padding-bottom:5px;">
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <span><b>${i+1}. ${s.n}</b></span>
                            <span style="color:${color}; font-weight:bold;">${isWin ? '+' : '-'}${s.val} rondas</span>
                        </div>
                    </div>`;
                });
            }

            if (top5Active.length === 0 && top5Ended.length === 0) {
                secHtml += `<div style="color:#aaa; font-size:0.9em;">Sin rachas registradas.</div>`;
            }

            return secHtml;
        };

        const titleText = mode === 'ranking_pair' ? 'Parejas' : 'Individual';

        html += `
            <h3 style="color:#e1b12c; margin-top:20px; margin-bottom:5px;">🔥 Rachas Actuales e Históricas (${titleText})</h3>
            <div style="display:grid; grid-template-columns: 1fr; gap:10px; text-align:left; margin-bottom:20px;">
                <div class="card" style="background:#222; border-left: 4px solid #2ed573; max-height:450px; overflow-y:auto;">
                    <div style="font-size:1.1em; font-weight:bold; color:#2ed573; margin-bottom:15px;">🏆 Rachas de Victoria</div>
                    ${formatStreakSection(allWinStreaks, '#2ed573', true)}
                </div>
                
                <div class="card" style="background:#222; border-left: 4px solid #ff4757; max-height:450px; overflow-y:auto;">
                    <div style="font-size:1.1em; font-weight:bold; color:#ff4757; margin-bottom:15px;">💀 Rachas de Derrota</div>
                    ${formatStreakSection(allLossStreaks, '#ff4757', false)}
                </div>
            </div>
        `;

        container.innerHTML = html;
    }, // <-- Aquí termina la función renderRanking original

    updateRachasPlayer: (playerName) => {
        app.mus.rachasPlayerSelected = playerName;
        app.mus.changeView();
    },

    renderRachas: (container) => {
        try {
            const matches = app.mus.getFilteredMatches();
            const ascMatches = [...matches].sort((a,b) => a.id - b.id);
            
            let pStreaks = {}; 
            let pairStreaks = {};
            let allWinStreaks = [];
            let allLossStreaks = [];
            let pDiffHistory = {}; 
            let pairDiffHistory = {};

            ascMatches.forEach(m => {
                if (m.s1 + m.s2 <= 1) return;
                let t1Won = null;
                if (m.s1 > m.s2) t1Won = true;
                else if (m.s1 < m.s2) t1Won = false;

                const d = new Date(m.date);
                const dateStr = `${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()}`;

                const processEntity = (entity, won, myScore, oppScore, oppNames, isPair) => {
                    let dict = isPair ? pairStreaks : pStreaks;
                    let hist = isPair ? pairDiffHistory : pDiffHistory;
                    
                    if (!hist[entity]) hist[entity] = [];
                    hist[entity].push(myScore - oppScore);

                    if (won === null) return; 

                    if (!dict[entity]) dict[entity] = { type: null, val: 0, start: dateStr };
                    
                    if (won) {
                        if (dict[entity].type === 'loss') {
                            allLossStreaks.push({ n: entity, val: dict[entity].val, endedBy: oppNames });
                            dict[entity] = { type: 'win', val: myScore };
                        } else {
                            dict[entity].type = 'win';
                            dict[entity].val += myScore;
                        }
                    } else {
                        if (dict[entity].type === 'win') {
                            allWinStreaks.push({ n: entity, val: dict[entity].val, endedBy: oppNames });
                            dict[entity] = { type: 'loss', val: oppScore };
                        } else {
                            dict[entity].type = 'loss';
                            dict[entity].val += oppScore;
                        }
                    }
                };

                const t1Names = `${m.p1} & ${m.p2}`;
                const t2Names = `${m.p3} & ${m.p4}`;

                const t1 = [m.p1, m.p2].sort().join(' y ');
                const t2 = [m.p3, m.p4].sort().join(' y ');
                
                [m.p1, m.p2].forEach(p => processEntity(p, t1Won, m.s1, m.s2, t2Names, false));
                [m.p3, m.p4].forEach(p => processEntity(p, t1Won === null ? null : !t1Won, m.s2, m.s1, t1Names, false));

                processEntity(t1, t1Won, m.s1, m.s2, t2Names, true);
                processEntity(t2, t1Won === null ? null : !t1Won, m.s2, m.s1, t1Names, true);
            });

            let maxWinP = {n: '-', val: 0}, maxLossP = {n: '-', val: 0};
            let maxWinPair = {n: '-', val: 0}, maxLossPair = {n: '-', val: 0};

            Object.entries(pStreaks).forEach(([n, data]) => {
                if (data.type === 'win' && data.val > maxWinP.val) maxWinP = {n, val: data.val};
                if (data.type === 'loss' && data.val > maxLossP.val) maxLossP = {n, val: data.val}; 
            });
            Object.entries(pairStreaks).forEach(([n, data]) => {
                if (data.type === 'win' && data.val > maxWinPair.val) maxWinPair = {n, val: data.val};
                if (data.type === 'loss' && data.val > maxLossPair.val) maxLossPair = {n, val: data.val}; 
            });

            Object.entries(pStreaks).forEach(([n, data]) => {
                if (data.type === 'win') allWinStreaks.push({ n, val: data.val, end: 'AÚN ACTIVA', endedBy: '-' });
                if (data.type === 'loss') allLossStreaks.push({ n, val: data.val, end: 'AÚN ACTIVA', endedBy: '-' });
            });
            Object.entries(pairStreaks).forEach(([n, data]) => {
                if (data.type === 'win') allWinStreaks.push({ n, val: data.val, end: 'AÚN ACTIVA', endedBy: '-' });
                if (data.type === 'loss') allLossStreaks.push({ n, val: data.val, end: 'AÚN ACTIVA', endedBy: '-' });
            });

            allWinStreaks.sort((a,b) => b.val - a.val);
            allLossStreaks.sort((a,b) => b.val - a.val);

            const getStdDev = (arr) => {
                if(!arr || arr.length < 5) return 0;
                const mean = arr.reduce((a, b) => a + b) / arr.length;
                return Math.sqrt(arr.reduce((sq, n) => sq + Math.pow(n - mean, 2), 0) / arr.length);
            };
            
            let mostIrregularP = {n: '-', dev: 0};
            Object.keys(pDiffHistory).forEach(p => {
                const dev = getStdDev(pDiffHistory[p]);
                if (dev > mostIrregularP.dev) mostIrregularP = {n: p, dev};
            });
            let mostIrregularPair = {n: '-', dev: 0};
            Object.keys(pairDiffHistory).forEach(pair => {
                const dev = getStdDev(pairDiffHistory[pair]);
                if (dev > mostIrregularPair.dev) mostIrregularPair = {n: pair, dev};
            });

            const limit7 = Date.now() - (7 * 24 * 3600 * 1000);
            const recentMatches7 = ascMatches.filter(m => new Date(m.date).getTime() > limit7);
            
            let pRoundsCount = {};
            recentMatches7.forEach(m => {
                const totalRounds = m.s1 + m.s2;
                [m.p1, m.p2, m.p3, m.p4].forEach(p => pRoundsCount[p] = (pRoundsCount[p] || 0) + totalRounds);
            });
            let pRoundsArray = Object.entries(pRoundsCount).map(([n, c]) => ({n, c})).sort((a,b) => b.c - a.c);
            const top3Viciados = pRoundsArray.slice(0, 3);
            
            let viciadosHtml = "";
            const medals = ['🥇', '🥈', '🥉'];
            top3Viciados.forEach((v, i) => {
                viciadosHtml += `<div style="font-size:1.2em; font-weight:bold; color:#fff; margin-bottom:5px;">
                    ${medals[i] || '🎖️'} ${v.n} <span style="color:#74b9ff; font-weight:900; font-size:0.9em;">(${v.c} Rondas)</span>
                </div>`;
            });
            if(top3Viciados.length === 0) viciadosHtml = "<span style='color:#aaa;'>Nadie ha jugado esta semana.</span>";

            let histPairRounds = {};
            ascMatches.forEach(m => {
                const t1 = [m.p1, m.p2].sort().join(' y ');
                const t2 = [m.p3, m.p4].sort().join(' y ');
                const total = m.s1 + m.s2;
                histPairRounds[t1] = (histPairRounds[t1] || 0) + total;
                histPairRounds[t2] = (histPairRounds[t2] || 0) + total;
            });
            const top3Pairs = Object.entries(histPairRounds).sort((a,b) => b[1] - a[1]).slice(0, 3);

            let stomps = [];
            ascMatches.forEach(m => {
                const diff = Math.abs(m.s1 - m.s2);
                const t1 = [m.p1, m.p2].sort().join(' y ');
                const t2 = [m.p3, m.p4].sort().join(' y ');
                const d = new Date(m.date);
                const dateStr = `${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()}`;
                
                if (m.s1 > m.s2) {
                    stomps.push({ winner: t1, loser: t2, wScore: m.s1, lScore: m.s2, diff, date: dateStr });
                } else if (m.s2 > m.s1) {
                    stomps.push({ winner: t2, loser: t1, wScore: m.s2, lScore: m.s1, diff, date: dateStr });
                }
            });
            stomps.sort((a,b) => b.diff - a.diff);
            const top15Stomps = stomps.slice(0, 15);

            let stompsTableHtml = `<div class="mus-table-wrapper"><table class="mus-table mus-compact-table">
                <tr><th>#</th><th>Fecha</th><th>Ganadores</th><th>Perdedores</th><th>Dif</th></tr>`;
            top15Stomps.forEach((s, i) => {
                const shortDate = s.date.replace(/\/20(\d{2})$/, '/$1');
                stompsTableHtml += `<tr>
                    <td style="font-weight:900; color:#cbd5e1;">${i+1}</td>
                    <td style="color:#94a3b8; font-size:0.78em;">${shortDate}</td>
                    <td style="color:#4ade80; font-weight:800;">${window.escapeHtml(s.winner)} <span style="color:#fff">(${s.wScore})</span></td>
                    <td style="color:#fca5a5;">${window.escapeHtml(s.loser)} <span style="color:#fff">(${s.lScore})</span></td>
                    <td style="color:#fbbf24; font-weight:900;">+${s.diff}</td>
                </tr>`;
            });
            stompsTableHtml += `</table></div>`;

            let playersList = [...new Set(ascMatches.flatMap(m => [m.p1, m.p2, m.p3, m.p4]))].sort();
            let playerSelectHtml = `<select id="rachasPlayerSelect" onchange="app.mus.updateRachasPlayer(this.value)" style="padding:5px; background:#fff; color:#000; border-radius:5px;">
                <option value="">-- Selecciona jugador --</option>
                ${playersList.map(p => `<option value="${p}" ${p===app.mus.rachasPlayerSelected?'selected':''}>${p}</option>`).join('')}
            </select>`;

            let playerVictoriesHtml = "";
            if (app.mus.rachasPlayerSelected) {
                let pWins = [];
                ascMatches.forEach(m => {
                    let p12 = [m.p1, m.p2];
                    let p34 = [m.p3, m.p4];
                    let isT1 = p12.includes(app.mus.rachasPlayerSelected);
                    let isT2 = p34.includes(app.mus.rachasPlayerSelected);
                    
                    if (isT1 && m.s1 > m.s2) {
                        pWins.push({ partner: p12.find(x => x !== app.mus.rachasPlayerSelected), rivals: p34.join(' y '), sW: m.s1, sL: m.s2, diff: m.s1 - m.s2, date: m.date });
                    } else if (isT2 && m.s2 > m.s1) {
                        pWins.push({ partner: p34.find(x => x !== app.mus.rachasPlayerSelected), rivals: p12.join(' y '), sW: m.s2, sL: m.s1, diff: m.s2 - m.s1, date: m.date });
                    }
                });
                pWins.sort((a,b) => b.diff - a.diff);
                
                playerVictoriesHtml = `<div class="mus-table-wrapper" style="margin-top:10px;"><table class="mus-table mus-compact-table">
                    <tr><th>#</th><th>Fecha</th><th>Pareja</th><th>Contra</th><th>Res.</th><th>Dif</th></tr>`;
                pWins.slice(0, 10).forEach((w, i) => {
                    const d = new Date(w.date);
                    const dateStr = `${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()}`;
                    playerVictoriesHtml += `<tr>
                        <td style="font-weight:bold;">${i+1}</td>
                        <td style="color:#aaa;">${dateStr}</td>
                        <td style="color:#74b9ff;">${w.partner}</td>
                        <td style="color:#ff7675;">${w.rivals}</td>
                        <td><span style="color:#2ed573; font-weight:bold">${w.sW}</span> - <span style="color:#ff4757; font-weight:bold">${w.sL}</span></td>
                        <td style="color:#f1c40f; font-weight:900;">+${w.diff}</td>
                    </tr>`;
                });
                if(pWins.length === 0) playerVictoriesHtml += `<tr><td colspan="6">No tiene victorias registradas.</td></tr>`;
                playerVictoriesHtml += `</table></div>`;
            }

            let rHTML = `
                <h3 style="color:#0984e3; margin-bottom:5px;">📅 Más Viciados (Últimos 7 Días)</h3>
                <div style="display:grid; grid-template-columns: 1fr; gap:10px; text-align:left; margin-bottom:20px;">
                    <div class="card" style="background:#222; border-left: 4px solid #74b9ff;">
                        ${viciadosHtml}
                    </div>
                </div>

                <h3 style="color:#ffa502; margin-bottom:5px;">🔥 Rachas Actuales (Activas)</h3>
                <div style="display:grid; grid-template-columns: 1fr 1fr; gap:10px; text-align:left; margin-bottom:20px;">
                    <div class="card" style="background:#222; border-left: 4px solid #2ed573;">
                        <div style="font-size:0.8em; color:#aaa;">👤 Rondas Ganadas Seguidas</div>
                        <div style="font-size:1.2em; font-weight:bold; color:#fff;">${maxWinP.n}</div>
                        <div style="color:#2ed573; font-weight:900; font-size:1.3em;">+${maxWinP.val}</div>
                    </div>
                    <div class="card" style="background:#222; border-left: 4px solid #ff4757;">
                        <div style="font-size:0.8em; color:#aaa;">👤 Rondas Perdidas Seguidas</div>
                        <div style="font-size:1.2em; font-weight:bold; color:#fff;">${maxLossP.n}</div>
                        <div style="color:#ff4757; font-weight:900; font-size:1.3em;">-${maxLossP.val}</div>
                    </div>
                    <div class="card" style="background:#222; border-left: 4px solid #2ed573;">
                        <div style="font-size:0.8em; color:#aaa;">👥 Pareja Ganadora Seguidas</div>
                        <div style="font-size:1em; font-weight:bold; color:#fff;">${maxWinPair.n}</div>
                        <div style="color:#2ed573; font-weight:900; font-size:1.3em;">+${maxWinPair.val}</div>
                    </div>
                    <div class="card" style="background:#222; border-left: 4px solid #ff4757;">
                        <div style="font-size:0.8em; color:#aaa;">👥 Pareja Perdedora Seguidas</div>
                        <div style="font-size:1em; font-weight:bold; color:#fff;">${maxLossPair.n}</div>
                        <div style="color:#ff4757; font-weight:900; font-size:1.3em;">-${maxLossPair.val}</div>
                    </div>
                </div>

                <h3 style="color:#e1b12c; margin-bottom:5px;">📜 Salón de la Fama: Top 20 Rachas Históricas</h3>
                <div style="display:grid; grid-template-columns: 1fr; gap:10px; text-align:left; margin-bottom:20px;">
                    <div class="card" style="background:#222; border-left: 4px solid #2ed573; max-height:300px; overflow-y:auto;">
                        <div style="font-size:1em; font-weight:bold; color:#2ed573; margin-bottom:10px;">🏆 Mayores Rachas de Victoria</div>
                        ${allWinStreaks.slice(0,20).map((s, i) => `
                            <div style="margin-bottom:8px; font-size:0.95em; border-bottom:1px solid #333; padding-bottom:5px;">
                                <div style="display:flex; justify-content:space-between;">
                                    <span><b>${i+1}. ${s.n}</b></span>
                                    <span style="color:#2ed573; font-weight:bold;">+${s.val} rondas</span>
                                </div>
                                <div style="font-size:0.85em; color:#aaa; margin-top:2px;">
                                    ${s.end === 'AÚN ACTIVA' ? '<span style="color:#2ed573">🟢 AÚN ACTIVA</span>' : ``}
                                </div>
                            </div>
                        `).join('')}
                    </div>
                    
                    <div class="card" style="background:#222; border-left: 4px solid #ff4757; max-height:300px; overflow-y:auto;">
                        <div style="font-size:1em; font-weight:bold; color:#ff4757; margin-bottom:10px;">💀 Mayores Rachas de Derrota</div>
                        ${allLossStreaks.slice(0,20).map((s, i) => `
                            <div style="margin-bottom:8px; font-size:0.95em; border-bottom:1px solid #333; padding-bottom:5px;">
                                <div style="display:flex; justify-content:space-between;">
                                    <span><b>${i+1}. ${s.n}</b></span>
                                    <span style="color:#ff4757; font-weight:bold;">-${s.val} rondas</span>
                                </div>
                                <div style="font-size:0.85em; color:#aaa; margin-top:2px;">
                                    ${s.end === 'AÚN ACTIVA' ? '<span style="color:#ff4757">🔴 AÚN ACTIVA</span>' : ``}
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <h3 style="color:#f1c40f; margin-bottom:5px;">🥊 Top 15 Mayores Palizas (Stomps)</h3>
                <div style="margin-bottom:20px;">
                    ${stompsTableHtml}
                </div>
                
                <h3 style="color:#3498db; margin-bottom:5px;">🎖️ Mejores Victorias Individuales</h3>
                <div class="card" style="background:#222; border-left: 4px solid #3498db; text-align:left; margin-bottom:20px;">
                    <label style="color:#aaa; font-size:0.9em; margin-right:10px;">Elige a un jugador:</label>
                    ${playerSelectHtml}
                    ${playerVictoriesHtml}
                </div>

                <h3 style="color:#a55eea; margin-bottom:5px;">⚖️ Curiosidades Históricas</h3>
                <div style="display:grid; grid-template-columns: 1fr; gap:10px; text-align:left; margin-bottom:20px;">
                    <div class="card" style="background:#222; border-left: 4px solid #a55eea;">
                        <div style="font-size:0.9em; font-weight:bold; color:#a55eea; margin-bottom:10px;">🤝 Top 3 Parejas Históricas (Total Rondas)</div>
                        ${top3Pairs.map((p, i) => `
                            <div style="margin-bottom:5px; font-size:0.9em;">
                                <b>${i+1}. ${p[0]}</b> <span style="color:#aaa;">(${p[1]} rondas juntos)</span>
                            </div>
                        `).join('')}
                    </div>
                    <div class="card" style="background:#222; border-left: 4px solid #e056fd;">
                        <div style="font-size:0.8em; color:#aaa;">🎢 Jugador más irregular (Desv. Est.)</div>
                        <div style="font-size:1.2em; font-weight:bold; color:#fff;">${mostIrregularP.n}</div>
                        <div style="color:#e056fd; font-weight:900; font-size:0.9em;">${mostIrregularP.dev.toFixed(2)}</div>
                    </div>
                    <div class="card" style="background:#222; border-left: 4px solid #e056fd;">
                        <div style="font-size:0.8em; color:#aaa;">🎢 Pareja más irregular (Desv. Est.)</div>
                        <div style="font-size:1.2em; font-weight:bold; color:#fff;">${mostIrregularPair.n}</div>
                        <div style="color:#e056fd; font-weight:900; font-size:0.9em;">${mostIrregularPair.dev.toFixed(2)}</div>
                    </div>
                </div>
            `;
            container.innerHTML = rHTML;
        } catch(e) {
            console.error(e);
            container.innerHTML = `<div style="padding:20px; color:#ff4757; background:#222; border-radius:10px;">Hubo un error cargando las estadísticas: ${e.message}</div>`;
        }
    },

    updatePredictorOpponents: () => {
        const p1Str = document.getElementById('predPair1').value;
        const p2Select = document.getElementById('predPair2');
        if (!p2Select) return;

        const currentP2Str = p2Select.value;
        const matches = app.mus.getRoomMatches();
        const pairStats = {};
        
        matches.forEach(m => {
            const t1 = [m.p1, m.p2].sort().join(' y ');
            const t2 = [m.p3, m.p4].sort().join(' y ');
            pairStats[t1] = (pairStats[t1] || 0) + m.s1 + m.s2;
            pairStats[t2] = (pairStats[t2] || 0) + m.s1 + m.s2;
        });

        const validPairs = Object.keys(pairStats).filter(p => pairStats[p] >= 10).sort();
        const p1Players = p1Str ? p1Str.split(' y ') : [];

        let optionsHtml = `<option value="">-- Selecciona --</option>`;
        
        validPairs.forEach(pair => {
            if (p1Str && pair === p1Str) return; 
            const pairPlayers = pair.split(' y ');
            if (p1Players.some(player => pairPlayers.includes(player))) return;
            optionsHtml += `<option value="${pair}">${pair}</option>`;
        });

        p2Select.innerHTML = optionsHtml;

        if (Array.from(p2Select.options).some(o => o.value === currentP2Str)) {
            p2Select.value = currentP2Str;
        } else {
            p2Select.value = "";
        }
    },

    renderPredictor: (container) => {
        const matches = app.mus.getRoomMatches();
        const pairStats = {};
        matches.forEach(m => {
            const t1 = [m.p1, m.p2].sort().join(' y ');
            const t2 = [m.p3, m.p4].sort().join(' y ');
            pairStats[t1] = (pairStats[t1] || 0) + m.s1 + m.s2;
            pairStats[t2] = (pairStats[t2] || 0) + m.s1 + m.s2;
        });

        const validPairs = Object.keys(pairStats).filter(p => pairStats[p] >= 10).sort();
        const pairOpts = `<option value="">-- Selecciona --</option>` + validPairs.map(p => `<option value="${p}">${p}</option>`).join('');

        let html = `
            <h3 style="color:#a55eea;">🔮 Oráculo de Partidas</h3>
            <p style="color:#aaa; font-size:0.8em; margin-bottom:15px;">Simula un enfrentamiento basándose en el historial. <br><span style="font-size:0.8em;">(Solo parejas con >10 rondas registradas)</span></p>
            
            <div class="card" style="background:#2f3542; padding:15px; border-radius:10px;">
                <label style="color:#74b9ff; font-weight:bold;">Equipo Azul:</label>
                <select id="predPair1" onchange="app.mus.updatePredictorOpponents()" style="width:100%; margin-bottom:10px; background:#fff; color:#000;">${pairOpts}</select>
                
                <label style="color:#ff7675; font-weight:bold;">Equipo Rojo:</label>
                <select id="predPair2" style="width:100%; margin-bottom:10px; background:#fff; color:#000;">${pairOpts}</select>
                
                <label style="color:#f1c40f; font-weight:bold;">Rondas objetivo (ej. 40):</label>
                <input type="number" id="predTarget" value="40" min="1" max="100" style="width:100%; text-align:center; margin-bottom:15px; background:#fff; color:#000; padding:8px; border-radius:5px;">
                
                <button class="main-btn" style="background:#a55eea;" onclick="app.mus.calculatePrediction()">✨ PREDECIR RESULTADO ✨</button>
            </div>
            
            <div id="predResultArea" style="margin-top:20px;"></div>
        `;
        container.innerHTML = html;
        
        setTimeout(app.mus.updatePredictorOpponents, 50);
    },

    calculatePrediction: () => {
        const p1Str = document.getElementById('predPair1').value;
        const p2Str = document.getElementById('predPair2').value;
        const target = parseInt(document.getElementById('predTarget').value);
        const resArea = document.getElementById('predResultArea');

        if (!p1Str || !p2Str || p1Str === p2Str) {
            resArea.innerHTML = "<p style='color:#ff4757;'>Selecciona dos parejas distintas.</p>";
            return;
        }

        const matches = app.mus.getRoomMatches();
        
        const getPairStats = (pairStr) => {
            let won = 0, lost = 0, recentWon = 0, recentLost = 0;
            const limit14 = Date.now() - (14 * 24 * 3600 * 1000);
            
            matches.forEach(m => {
                const t1 = [m.p1, m.p2].sort().join(' y ');
                const t2 = [m.p3, m.p4].sort().join(' y ');
                const isRecent = new Date(m.date).getTime() > limit14;

                if (t1 === pairStr) {
                    won += m.s1; lost += m.s2;
                    if(isRecent) { recentWon += m.s1; recentLost += m.s2; }
                } else if (t2 === pairStr) {
                    won += m.s2; lost += m.s1;
                    if(isRecent) { recentWon += m.s2; recentLost += m.s1; }
                }
            });
            return { won, lost, total: won+lost, recentWon, recentLost, recentTotal: recentWon+recentLost };
        };

        const stats1 = getPairStats(p1Str);
        const stats2 = getPairStats(p2Str);

        const getForce = (s) => {
            const histWR = s.won / s.total;
            const recentWR = s.recentTotal > 0 ? (s.recentWon / s.recentTotal) : histWR;
            return (histWR * 0.4) + (recentWR * 0.6); 
        };

        let f1 = getForce(stats1);
        let f2 = getForce(stats2);

        let h2hW1 = 0, h2hW2 = 0;
        matches.forEach(m => {
            const t1 = [m.p1, m.p2].sort().join(' y ');
            const t2 = [m.p3, m.p4].sort().join(' y ');
            if (t1 === p1Str && t2 === p2Str) { h2hW1 += m.s1; h2hW2 += m.s2; }
            else if (t2 === p1Str && t1 === p2Str) { h2hW1 += m.s2; h2hW2 += m.s1; }
        });

        if ((h2hW1 + h2hW2) > 0) {
            const h2hRatio1 = h2hW1 / (h2hW1 + h2hW2);
            f1 = (f1 * 0.7) + (h2hRatio1 * 0.3); 
            f2 = (f2 * 0.7) + ((1 - h2hRatio1) * 0.3);
        }

        const prob1 = f1 / (f1 + f2);
        const prob2 = f2 / (f1 + f2);

        let predScore1, predScore2;
        if (prob1 > prob2) {
            predScore1 = target;
            predScore2 = Math.round(target * (prob2 / prob1));
        } else {
            predScore2 = target;
            predScore1 = Math.round(target * (prob1 / prob2));
        }

        const confidence = Math.min(100, Math.max(50, Math.round(Math.max(prob1, prob2) * 100)));
        const winnerColor = prob1 > prob2 ? '#74b9ff' : '#ff7675';
        const winnerName = prob1 > prob2 ? p1Str : p2Str;

        resArea.innerHTML = `
            <div style="background:#222; padding:20px; border-radius:10px; border:2px solid ${winnerColor};">
                <div style="font-size:0.9em; color:#aaa; margin-bottom:10px;">VENCEDOR ESTIMADO:</div>
                <div style="font-size:1.5em; font-weight:bold; color:${winnerColor}; margin-bottom:20px;">${winnerName}</div>
                
                <div style="display:flex; justify-content:space-around; align-items:center; margin-bottom:15px;">
                    <div style="text-align:center;">
                        <div style="font-size:3em; font-weight:900; color:#74b9ff;">${predScore1}</div>
                        <div style="font-size:0.7em; color:#aaa;">AZUL</div>
                    </div>
                    <div style="font-size:1.5em; color:#555; font-weight:bold;">-</div>
                    <div style="text-align:center;">
                        <div style="font-size:3em; font-weight:900; color:#ff7675;">${predScore2}</div>
                        <div style="font-size:0.7em; color:#aaa;">ROJO</div>
                    </div>
                </div>
                
                <div style="font-size:0.8em; color:#e1b12c; background:rgba(225,177,44,0.1); padding:5px; border-radius:5px;">
                    📈 Nivel de confianza: <b>${confidence}%</b>
                </div>
            </div>
        `;
    },

    renderDetailedAnalysis: (container, entity, type) => {
        const matches = app.mus.getFilteredMatches();
        const stats = {}; 
        
        const add = (k, myS, oppS) => {
            if(!stats[k]) stats[k] = {rWon:0, rLost:0, matches:0, pWon:0};
            stats[k].matches++;
            stats[k].rWon += myS;
            stats[k].rLost += oppS;
            if(myS > oppS) stats[k].pWon++;
        };

        if (type === 'best_partner') {
            matches.forEach(m => {
                let partner = null, myS = 0, oppS = 0;
                if (m.p1 === entity) { partner = m.p2; myS = m.s1; oppS = m.s2; }
                else if (m.p2 === entity) { partner = m.p1; myS = m.s1; oppS = m.s2; }
                else if (m.p3 === entity) { partner = m.p4; myS = m.s2; oppS = m.s1; }
                else if (m.p4 === entity) { partner = m.p3; myS = m.s2; oppS = m.s1; }
                if (partner) add(partner, myS, oppS);
            });
        } 
        else if (type === 'best_rival') {
            matches.forEach(m => {
                let rivals = [], myS = 0, oppS = 0;
                const t1Has = (m.p1 === entity || m.p2 === entity);
                const t2Has = (m.p3 === entity || m.p4 === entity);
                
                if (t1Has) { rivals = [m.p3, m.p4]; myS = m.s1; oppS = m.s2; }
                else if (t2Has) { rivals = [m.p1, m.p2]; myS = m.s2; oppS = m.s1; }
                
                rivals.forEach(r => add(r, myS, oppS));
            });
        }
        else if (type === 'vs_pair_performance') {
             const [pA, pB] = entity.split(' y ');
             matches.forEach(m => {
                 let oppPair = null, myS = 0, oppS = 0;
                 const t1 = (m.p1===pA && m.p2===pB) || (m.p1===pB && m.p2===pA);
                 const t2 = (m.p3===pA && m.p4===pB) || (m.p3===pB && m.p4===pA);
                 
                 if (t1) { oppPair = [m.p3, m.p4].sort().join(' y '); myS = m.s1; oppS = m.s2; }
                 else if (t2) { oppPair = [m.p1, m.p2].sort().join(' y '); myS = m.s2; oppS = m.s1; }
                 
                 if (oppPair) add(oppPair, myS, oppS);
             });
        }

        let rows = Object.keys(stats).map(k => {
            const s = stats[k];
            const totalR = s.rWon + s.rLost;
            return {
                name: k,
                rWon: s.rWon,
                rLost: s.rLost,
                matches: s.matches,
                pct: totalR > 0 ? ((s.rWon / totalR) * 100).toFixed(1) : 0
            };
        });

        rows.sort((a,b) => b.pct - a.pct);

        let html = `<div class="mus-table-wrapper"><table class="mus-table">
            <tr><th>Nombre</th><th>% Rondas</th><th>G</th><th>P</th><th>Partidas</th></tr>`;
            
        rows.forEach(r => {
            const color = r.pct >= 55 ? '#2ed573' : (r.pct < 45 ? '#ff4757' : '#ffa502');
            html += `<tr>
                <td style="text-align:left; font-weight:bold">${app.mus.getAvatar(r.name)} ${r.name}</td>
                <td style="color:${color}">${r.pct}%</td>
                <td>${r.rWon}</td>
                <td style="color:#aaa">${r.rLost}</td>
                <td>${r.matches}</td>
            </tr>`;
        });
        html += `</table></div>`;
        container.innerHTML = html;
    },

    renderChart: (entity, period) => {
        const ctx = document.getElementById('musChartCanvas').getContext('2d');
        if (app.mus.chartInstance) app.mus.chartInstance.destroy();
        
        const matches = app.mus.getFilteredMatches();
        const dataMap = {}; 
        
        matches.forEach(m => {
            let myScore = 0, oppScore = 0;
            let participated = false;

            if (entity.includes(' y ')) { 
                 const [pA, pB] = entity.split(' y ');
                 const t1 = (m.p1===pA && m.p2===pB) || (m.p1===pB && m.p2===pA);
                 const t2 = (m.p3===pA && m.p4===pB) || (m.p3===pB && m.p4===pA);
                 if (t1 || t2) {
                     participated = true;
                     myScore = t1 ? m.s1 : m.s2;
                     oppScore = t1 ? m.s2 : m.s1;
                 }
            } else { 
                 const team = (m.p1 === entity || m.p2 === entity) ? 1 : (m.p3 === entity || m.p4 === entity) ? 2 : 0;
                 if (team !== 0) {
                     participated = true;
                     myScore = (team === 1) ? m.s1 : m.s2;
                     oppScore = (team === 1) ? m.s2 : m.s1;
                 }
            }
            
            if (participated) {
                const d = new Date(m.date).toLocaleDateString('es-ES'); 
                if (!dataMap[d]) dataMap[d] = { won: 0, total: 0 };
                dataMap[d].won += myScore;
                dataMap[d].total += (myScore + oppScore);
            }
        });
        
        const labels = Object.keys(dataMap).sort((a,b) => {
             const [da, ma, ya] = a.split('/');
             const [db, mb, yb] = b.split('/');
             return new Date(`${ya}-${ma}-${da}`) - new Date(`${yb}-${mb}-${db}`);
        });
        
        const dataPoints = labels.map(l => {
            const d = dataMap[l];
            return ((d.won / d.total) * 100).toFixed(1);
        });

        app.mus.chartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: '% Victorias (Rondas)',
                    data: dataPoints,
                    borderColor: '#e1b12c',
                    backgroundColor: 'rgba(225, 177, 44, 0.2)',
                    tension: 0.3,
                    fill: true
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { labels: { color: '#fff' } } },
                scales: {
                    x: { ticks: { color: '#ccc' }, grid: { color: '#444' } },
                    y: { ticks: { color: '#ccc' }, grid: { color: '#444' }, min: 0, max: 100 }
                }
            }
        });

        app.mus.applyChartTheme();
        app.mus.watchChartTheme();
    },

    // Colores de la gráfica según el tema (texto del tapete de Mus).
    applyChartTheme: () => {
        const chart = app.mus.chartInstance;
        if (!chart?.options) return;

        const styles = getComputedStyle(document.documentElement);
        const text = (styles.getPropertyValue('--mus-text') || styles.getPropertyValue('--text-main') || '#e8f5e9').trim();
        const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
        const grid = dark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.12)';

        chart.options.plugins.legend.labels.color = text;
        for (const axis of ['x', 'y']) {
            chart.options.scales[axis].ticks.color = text;
            chart.options.scales[axis].grid.color = grid;
        }
        chart.update('none');
    },

    // Al cambiar de tema (ajustes del Arcade o del sistema) se repinta.
    watchChartTheme: () => {
        if (app.mus._chartThemeWatched) return;
        app.mus._chartThemeWatched = true;

        const refresh = () => requestAnimationFrame(() => app.mus.applyChartTheme());
        window.ArcadeSettings?.onChange?.(refresh);
        window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', refresh);
    },

    inspectPlayerFromProfile: (playerName) => {
        const target = String(playerName || '').trim();
        if (!target) return;

        if (window.app && typeof window.app.closePlayerProfile === 'function') {
            window.app.closePlayerProfile();
        }

        const viewSel = document.getElementById('musViewMode');
        if (!viewSel || !app.mus.data) {
            alert('No se puede abrir el historial de Mus en este momento.');
            return;
        }

        viewSel.value = 'examinar_persona';
        app.mus.changeView();

        const examP = document.getElementById('musExamPlayer');
        if (!examP) {
            alert('No se ha encontrado el selector de jugadores de Mus.');
            return;
        }

        const findPlayerOption = () => Array.from(examP.options).find(
            o => String(o.value || '').trim().toLowerCase() === target.toLowerCase()
        );

        let opt = findPlayerOption();

        if (!opt && typeof app.mus.renderPlayerSelects === 'function') {
            app.mus.renderPlayerSelects();
            opt = findPlayerOption();
        }

        if (!opt) {
            alert('No se han encontrado partidas de ' + target + ' en la sala seleccionada.');
            return;
        }

        examP.value = opt.value;
        app.mus.runAnalysis();

        const stats = document.getElementById('musStatsContainer');
        if (stats) stats.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },

    renderPlayerSelects: () => {
        if (!app.mus.data) return;
        
        const matches = app.mus.getRoomMatches();
        const activePlayersSet = new Set();
        matches.forEach(m => {
            activePlayersSet.add(m.p1);
            activePlayersSet.add(m.p2);
            activePlayersSet.add(m.p3);
            activePlayersSet.add(m.p4);
        });
        const activePlayers = Array.from(activePlayersSet).sort();
        
        const activeOpts = activePlayers.map(p => `<option value="${p}">${p}</option>`).join('');
        
        // Llenar el de "Examinar Persona"
        const examP = document.getElementById('musExamPlayer');
        if(examP) examP.innerHTML = `<option value="all">-- Selecciona --</option>` + activeOpts;

        // Llenar el Jugador 1 de "Examinar Pareja"
        const examPair1 = document.getElementById('musExamPair1');
        const examPair2 = document.getElementById('musExamPair2');
        if(examPair1 && examPair2) {
            examPair1.innerHTML = `<option value="all">-- Jugador 1 --</option>` + activeOpts;
            examPair2.innerHTML = `<option value="all">-- Jugador 2 --</option>`;
        }
    },

    updateExamPairSelects: () => {
        const p1 = document.getElementById('musExamPair1').value;
        const p2Select = document.getElementById('musExamPair2');
        
        if (!p2Select) return;

        if (p1 === 'all' || !p1) {
            p2Select.innerHTML = `<option value="all">-- Jugador 2 --</option>`;
            app.mus.runAnalysis(); // Limpia la pantalla
            return;
        }

        const matches = app.mus.getRoomMatches();
        const partnersSet = new Set();

        matches.forEach(m => {
            if (m.p1 === p1) partnersSet.add(m.p2);
            if (m.p2 === p1) partnersSet.add(m.p1);
            if (m.p3 === p1) partnersSet.add(m.p4);
            if (m.p4 === p1) partnersSet.add(m.p3);
        });

        const partnerOpts = Array.from(partnersSet).sort().map(p => `<option value="${p}">${p}</option>`).join('');
        p2Select.innerHTML = `<option value="all">-- Jugador 2 --</option>` + partnerOpts;
        
        app.mus.runAnalysis(); 
    },

    getUniquePairs: () => {
        if(!app.mus.data) return [];
        const matches = app.mus.getRoomMatches();
        const stats = {};
        matches.forEach(m => {
            stats[[m.p1, m.p2].sort().join(' y ')] = 1;
            stats[[m.p3, m.p4].sort().join(' y ')] = 1;
        });
        return Object.keys(stats).sort();
    },


    MUS_DECK_RANKS: [
        { code: 'R', label: 'R', name: 'Rey', grande: 8, point: 10, color: '#fbbf24' },
        { code: '3', label: '3', name: 'Tres', grande: 8, point: 10, color: '#fbbf24' },
        { code: 'C', label: 'C', name: 'Caballo', grande: 7, point: 10, color: '#60a5fa' },
        { code: 'S', label: 'S', name: 'Sota', grande: 6, point: 10, color: '#34d399' },
        { code: '7', label: '7', name: 'Siete', grande: 5, point: 7, color: '#e2e8f0' },
        { code: '6', label: '6', name: 'Seis', grande: 4, point: 6, color: '#e2e8f0' },
        { code: '5', label: '5', name: 'Cinco', grande: 3, point: 5, color: '#e2e8f0' },
        { code: '4', label: '4', name: 'Cuatro', grande: 2, point: 4, color: '#e2e8f0' },
        { code: '2', label: '2', name: 'Dos', grande: 1, point: 1, color: '#f87171' },
        { code: 'A', label: 'A', name: 'As', grande: 1, point: 1, color: '#f87171' }
    ],

    getCardMeta: (code, eightKings = true) => {
        const base = app.mus.MUS_DECK_RANKS.find(c => c.code === code) || app.mus.MUS_DECK_RANKS[9];
        if (!eightKings) {
            const fourKingGrande = { 'R': 10, 'C': 9, 'S': 8, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2, 'A': 1 };
            const fourKingPoint = { 'R': 10, 'C': 10, 'S': 10, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2, 'A': 1 };
            return { ...base, grande: fourKingGrande[code] || 1, point: fourKingPoint[code] || 1 };
        }
        return base;
    },

    evaluateMusHand: (cards, eightKings = true) => {
        if (!Array.isArray(cards) || cards.length < 4) {
            return { complete: false, label: (cards ? cards.length : 0) + '/4 cartas' };
        }
        const metas = cards.map(c => app.mus.getCardMeta(c, eightKings));
        const grandeDesc = [...metas].map(m => m.grande).sort((a, b) => b - a);
        const chicaAsc = [...metas].map(m => m.grande).sort((a, b) => a - b);

        const counts = {};
        grandeDesc.forEach(g => { counts[g] = (counts[g] || 0) + 1; });
        const groups = Object.entries(counts)
            .map(([g, cnt]) => ({ g: Number(g), cnt }))
            .sort((a, b) => b.cnt - a.cnt || b.g - a.g);

        let paresType = 0;
        let paresName = 'Sin pares';
        let paresPts = 0;
        let paresScore = [0, 0, 0];

        if (groups[0].cnt === 4) {
            paresType = 3; paresName = 'Duples (4 iguales)'; paresPts = 3;
            paresScore = [3, groups[0].g, groups[0].g];
        } else if (groups[0].cnt === 2 && groups[1] && groups[1].cnt === 2) {
            paresType = 3; paresName = 'Duples'; paresPts = 3;
            paresScore = [3, groups[0].g, groups[1].g];
        } else if (groups[0].cnt === 3) {
            paresType = 2; paresName = 'Medias'; paresPts = 2;
            paresScore = [2, groups[0].g, 0];
        } else if (groups[0].cnt === 2) {
            paresType = 1; paresName = 'Par'; paresPts = 1;
            paresScore = [1, groups[0].g, 0];
        }

        const totalPoints = metas.reduce((acc, m) => acc + m.point, 0);
        const hasJuego = totalPoints >= 31;
        let juegoRank = 0;
        let juegoLabel = '';
        let juegoPts = 0;

        if (hasJuego) {
            const order = { 31: 100, 32: 90, 40: 80, 37: 70, 36: 60, 35: 50, 34: 40, 33: 30 };
            juegoRank = order[totalPoints] || totalPoints;
            juegoLabel = totalPoints === 31 ? 'Juego 31 (La Una)' : ('Juego ' + totalPoints);
            juegoPts = totalPoints === 31 ? 3 : 2;
        } else {
            juegoRank = totalPoints;
            juegoLabel = 'Punto ' + totalPoints;
            juegoPts = 1;
        }

        return {
            complete: true,
            grandeDesc,
            chicaAsc,
            paresType,
            paresName,
            paresPts,
            paresScore,
            totalPoints,
            hasJuego,
            juegoRank,
            juegoLabel,
            juegoPts
        };
    },

    compareVector: (a, b) => {
        const len = Math.max(a.length, b.length);
        for (let i = 0; i < len; i++) {
            const va = a[i] || 0;
            const vb = b[i] || 0;
            if (va !== vb) return va > vb ? 1 : -1;
        }
        return 0;
    },

    computeFullSituationAnalysis: (draft) => {
        const evals = draft.hands.map(h => app.mus.evaluateMusHand(h, draft.eightKings));
        if (evals.some(e => !e.complete)) return null;

        const turnOrder = [0, 1, 2, 3].map(offset => (draft.manoIndex + offset) % 4);
        const seatTeam = (seat) => (seat === 0 || seat === 2) ? 1 : 2;

        const pickBestSeat = (scoreFn, activeFilter = () => true) => {
            let bestSeat = null;
            let bestVec = null;
            let tiedByMano = false;

            turnOrder.forEach(seat => {
                if (!activeFilter(evals[seat], seat)) return;
                const vec = scoreFn(evals[seat]);
                if (bestSeat === null) {
                    bestSeat = seat;
                    bestVec = vec;
                } else {
                    const cmp = app.mus.compareVector(vec, bestVec);
                    if (cmp > 0) {
                        bestSeat = seat;
                        bestVec = vec;
                        tiedByMano = false;
                    } else if (cmp === 0 && seatTeam(seat) !== seatTeam(bestSeat)) {
                        tiedByMano = true;
                    }
                }
            });
            return { seat: bestSeat, team: bestSeat !== null ? seatTeam(bestSeat) : 0, tiedByMano };
        };

        const grande = pickBestSeat(e => e.grandeDesc);
        const chica = pickBestSeat(e => e.chicaAsc.map(x => -x));
        const pares = pickBestSeat(e => e.paresScore, e => e.paresType > 0);
        const hasAnyJuego = evals.some(e => e.hasJuego);
        const juego = pickBestSeat(e => [e.juegoRank], e => (hasAnyJuego ? e.hasJuego : true));

        let paresTantos = 0;
        if (pares.team > 0) {
            [0, 1, 2, 3].forEach(s => {
                if (seatTeam(s) === pares.team) paresTantos += evals[s].paresPts;
            });
        }

        let juegoTantos = 0;
        if (juego.team > 0) {
            if (hasAnyJuego) {
                [0, 1, 2, 3].forEach(s => {
                    if (seatTeam(s) === juego.team && evals[s].hasJuego) juegoTantos += evals[s].juegoPts;
                });
            } else {
                juegoTantos = 1;
            }
        }

        const lanceMap = {
            grande: grande.team,
            chica: chica.team,
            pares: pares.team,
            juego: juego.team,
            ordago: null
        };

        const totalBluePts = (grande.team === 1 ? 1 : 0) + (chica.team === 1 ? 1 : 0) + (pares.team === 1 ? paresTantos : 0) + (juego.team === 1 ? juegoTantos : 0);
        const totalRedPts = (grande.team === 2 ? 1 : 0) + (chica.team === 2 ? 1 : 0) + (pares.team === 2 ? paresTantos : 0) + (juego.team === 2 ? juegoTantos : 0);

        const insights = [];
        const targetLanceWinner = lanceMap[draft.lance];
        if (targetLanceWinner === 1) {
            insights.push('🔵 La Pareja Azul (' + draft.players[0] + ' y ' + draft.players[2] + ') dominaba este lance' + (draft.lance === 'grande' && grande.tiedByMano ? ' gracias a ser Mano' : '') + '.');
        } else if (targetLanceWinner === 2) {
            insights.push('🔴 La Pareja Roja (' + draft.players[1] + ' y ' + draft.players[3] + ') dominaba este lance.');
        } else if (draft.lance === 'pares' && pares.team === 0) {
            insights.push('⚪ Ningún jugador llevaba Pares en esta mano.');
        } else {
            insights.push('⚖️ Balance de tantos en paso: Pareja Azul suma ' + totalBluePts + ' tantos y Pareja Roja ' + totalRedPts + ' tantos.');
        }

        if (draft.tantos1 >= 34 || draft.tantos2 >= 34) {
            const nearTeam = draft.tantos1 >= 34 ? 'Pareja Azul' : 'Pareja Roja';
            insights.push('🚨 Zona de cierre (' + draft.tantos1 + ' - ' + draft.tantos2 + '): ' + nearTeam + ' estaba a un paso de cerrar el chico; un órdago regala ventaja asimétrica al rival que va por detrás.');
        }
        if (draft.chicos1 === draft.chicos2 && draft.chicos1 > 0) {
            insights.push('🔥 Chico empatado (' + draft.chicos1 + ' - ' + draft.chicos2 + '): máxima tensión competitiva.');
        }

        return {
            evals,
            grande,
            chica,
            pares: { ...pares, tantos: paresTantos },
            juego: { ...juego, hasAnyJuego, tantos: juegoTantos },
            totalBluePts,
            totalRedPts,
            insights
        };
    },

    dealCardToActiveSeat: (code) => {
        const d = app.mus.situationDraft;
        const validCodes = new Set(['R','3','C','S','7','6','5','4','2','A']);
        d.hands = (d.hands || [[],[],[],[]]).map(h => Array.isArray(h) ? h.filter(c => validCodes.has(c)) : []);
        const allDealt = d.hands.flat();
        const usedCount = allDealt.filter(c => c === code).length;
        if (usedCount >= 4) return alert('Ya están repartidas las 4 cartas de "' + code + '" de la baraja.');

        let seat = d.activeSeat;
        if (d.hands[seat].length >= 4) {
            const nextEmpty = [0, 1, 2, 3].find(i => d.hands[i].length < 4);
            if (nextEmpty === undefined) return alert('Ya están repartidas las 16 cartas (4 por jugador). Pulsa una carta de un jugador para quitarla.');
            seat = nextEmpty;
            d.activeSeat = seat;
        }

        d.hands[seat].push(code);
        if (d.hands[seat].length === 4) {
            const nextEmpty = [0, 1, 2, 3].find(i => d.hands[i].length < 4);
            if (nextEmpty !== undefined) d.activeSeat = nextEmpty;
        }
        app.mus.changeView();
    },

    removeCardFromSeat: (seat, cardIdx) => {
        const d = app.mus.situationDraft;
        if (!d.hands[seat]) return;
        d.hands[seat].splice(cardIdx, 1);
        d.activeSeat = seat;
        app.mus.changeView();
    },

    setSituationActiveSeat: (seat) => {
        app.mus.situationDraft.activeSeat = seat;
        app.mus.changeView();
    },

    rotateSituationMano: () => {
        app.mus.situationDraft.manoIndex = (app.mus.situationDraft.manoIndex + 1) % 4;
        app.mus.changeView();
    },

    setSituationMano: (seat) => {
        app.mus.situationDraft.manoIndex = seat;
        app.mus.changeView();
    },

    randomizeSituationDeal: () => {
        const deck = [];
        app.mus.MUS_DECK_RANKS.forEach(r => {
            for (let i = 0; i < 4; i++) deck.push(r.code);
        });
        for (let i = deck.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [deck[i], deck[j]] = [deck[j], deck[i]];
        }
        app.mus.situationDraft.hands = [
            deck.slice(0, 4),
            deck.slice(4, 8),
            deck.slice(8, 12),
            deck.slice(12, 16)
        ];
        app.mus.changeView();
    },

    clearSituationHands: () => {
        app.mus.situationDraft.hands = [[], [], [], []];
        app.mus.situationDraft.activeSeat = 0;
        app.mus.changeView();
    },

    saveCurrentSituation: () => {
        const d = app.mus.situationDraft;
        if (d.players.some(p => !p || !p.trim())) {
            return alert('Selecciona o escribe los 4 jugadores en mesa antes de guardar.');
        }
        if (new Set(d.players.map(p => p.trim().toLowerCase())).size !== 4) {
            return alert('Los 4 jugadores de la mesa deben ser distintos.');
        }
        if (d.hands.some(h => h.length !== 4)) {
            return alert('Reparte las 4 cartas a cada uno de los 4 jugadores (16 cartas en total).');
        }
        const analysis = app.mus.computeFullSituationAnalysis(d);
        socket.emit('mus_action', {
            type: 'saveSituation',
            user: app.myPlayerName,
            value: {
                roomId: app.mus.currentRoom,
                p1: d.players[0].trim(),
                p2: d.players[1].trim(),
                p3: d.players[2].trim(),
                p4: d.players[3].trim(),
                manoIndex: d.manoIndex,
                eightKings: d.eightKings ? 1 : 0,
                handsJson: JSON.stringify(d.hands),
                chicos1: d.chicos1,
                chicos2: d.chicos2,
                tantos1: d.tantos1,
                tantos2: d.tantos2,
                lance: d.lance,
                betAction: d.betAction,
                resultText: d.resultText,
                notes: d.notes,
                analysisJson: JSON.stringify(analysis || {})
            }
        });
    },

    loadSituationIntoEditor: (sitId) => {
        const sit = (app.mus.data?.situations || []).find(s => String(s.id) === String(sitId));
        if (!sit) return;
        let parsedHands = [[], [], [], []];
        try { parsedHands = JSON.parse(sit.handsJson || '[[],[],[],[]]'); } catch (e) {}
        app.mus.situationDraft = {
            players: [sit.p1 || '', sit.p2 || '', sit.p3 || '', sit.p4 || ''],
            manoIndex: Number(sit.manoIndex) || 0,
            eightKings: Boolean(sit.eightKings),
            hands: parsedHands,
            activeSeat: 0,
            chicos1: Number(sit.chicos1) || 0,
            chicos2: Number(sit.chicos2) || 0,
            tantos1: Number(sit.tantos1) || 0,
            tantos2: Number(sit.tantos2) || 0,
            lance: sit.lance || 'grande',
            betAction: sit.betAction || 'Órdago',
            resultText: sit.resultText || '',
            notes: sit.notes || ''
        };
        app.mus.changeView();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    },

    setSituationPlayer: (seatIdx, playerName) => {
        const d = app.mus.situationDraft;
        const clean = (playerName || '').trim();
        if (clean) {
            const alreadyUsed = d.players.some((p, idx) => idx !== seatIdx && (p || '').trim().toLowerCase() === clean.toLowerCase());
            if (alreadyUsed) {
                alert('Ese jugador ya está seleccionado en otro asiento.');
                app.mus.changeView();
                return;
            }
        }
        d.players[seatIdx] = clean;
        app.mus.changeView();
    },

    renderSituationDescriptor: (container) => {
        const d = app.mus.situationDraft;
        const allPlayers = Array.from(new Set([
            ...(app.mus.data?.players || []),
            ...app.mus.getRoomMatches().flatMap(m => [m.p1, m.p2, m.p3, m.p4])
        ])).filter(Boolean).sort();

        if (d.players.every(x => !x) && allPlayers.length >= 4) {
            d.players = [allPlayers[0], allPlayers[1], allPlayers[2], allPlayers[3]];
        }

        const allDealt = d.hands.flat();
        const usedCounts = {};
        allDealt.forEach(c => { usedCounts[c] = (usedCounts[c] || 0) + 1; });

        const turnNames = ['✋ MANO', '2º Interior', '3º Trasmano', '🔚 POSTRE'];
        const getSeatRole = (seatIdx) => {
            const offset = (seatIdx - d.manoIndex + 4) % 4;
            return turnNames[offset];
        };

        const analysis = app.mus.computeFullSituationAnalysis(d);

        const renderSeatCard = (seatIdx) => {
            const isBlue = seatIdx === 0 || seatIdx === 2;
            const isActive = d.activeSeat === seatIdx;
            const isMano = d.manoIndex === seatIdx;
            const hand = d.hands[seatIdx] || [];
            const evalInfo = app.mus.evaluateMusHand(hand, d.eightKings);
            const borderCol = isActive ? '#fbbf24' : (isBlue ? '#60a5fa' : '#f87171');
            const bgCol = isBlue ? 'rgba(30, 58, 138, 0.32)' : 'rgba(153, 27, 27, 0.32)';

            const otherSelected = new Set(
                d.players
                    .filter((_, idx) => idx !== seatIdx)
                    .map(p => (p || '').trim().toLowerCase())
                    .filter(Boolean)
            );
            const availablePlayers = allPlayers.filter(p => !otherSelected.has(p.trim().toLowerCase()) || d.players[seatIdx] === p);
            const playerOptions = '<option value="">-- Jugador ' + (seatIdx + 1) + ' --</option>' +
                availablePlayers.map(p => '<option value="' + window.escapeHtml(p) + '" ' + (d.players[seatIdx] === p ? 'selected' : '') + '>' + window.escapeHtml(p) + '</option>').join('');

            const cardsHtml = [0, 1, 2, 3].map(ci => {
                const code = hand[ci];
                if (!code) {
                    return '<div class="mus-card-slot is-empty" onclick="event.stopPropagation(); app.mus.setSituationActiveSeat(' + seatIdx + ')">?</div>';
                }
                const meta = app.mus.getCardMeta(code, d.eightKings);
                return '<button type="button" class="mus-card-slot is-filled" style="color:' + meta.color + ';" title="Quitar carta" onclick="event.stopPropagation(); app.mus.removeCardFromSeat(' + seatIdx + ', ' + ci + ')">' + code + '</button>';
            }).join('');

            return '<div class="mus-sit-seat ' + (isActive ? 'is-focused' : '') + '" onclick="app.mus.setSituationActiveSeat(' + seatIdx + ')" style="min-width:0; overflow:hidden; background:' + bgCol + '; border:1.5px solid ' + borderCol + '; border-radius:14px; padding:7px; text-align:left;">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:3px; margin-bottom:5px;">' +
                    '<span style="font-size:0.72em; font-weight:900; color:' + (isBlue ? '#93c5fd' : '#fca5a5') + ';">' + (isBlue ? '🔵 Azul' : '🔴 Roja') + ' · ' + getSeatRole(seatIdx) + '</span>' +
                    '<button type="button" onclick="event.stopPropagation(); app.mus.setSituationMano(' + seatIdx + ')" style="background:' + (isMano ? '#fbbf24' : 'rgba(255,255,255,0.12)') + '; color:' + (isMano ? '#111827' : '#e2e8f0') + '; border:none; border-radius:999px; padding:2px 7px; font-size:0.68em; font-weight:900; cursor:pointer;">' +
                        (isMano ? '✋ MANO' : 'Hacer Mano') +
                    '</button>' +
                '</div>' +
                '<select onchange="app.mus.setSituationPlayer(' + seatIdx + ', this.value)" onclick="event.stopPropagation()" style="width:100%; min-height:34px !important; padding:4px 6px !important; font-size:0.8em !important; margin-bottom:6px;">' +
                    playerOptions +
                '</select>' +
                '<div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:4px; margin-bottom:5px;">' +
                    cardsHtml +
                '</div>' +
                '<div style="font-size:0.7em; color:#d1fae5; min-height:1.2em; display:flex; justify-content:space-between;">' +
                    '<span>' + (evalInfo.complete ? evalInfo.paresName : ('Repartiendo (' + hand.length + '/4)')) + '</span>' +
                    '<span style="font-weight:800; color:#fbbf24;">' + (evalInfo.complete ? evalInfo.juegoLabel : '') + '</span>' +
                '</div>' +
            '</div>';
        };

        const deckButtonsHtml = app.mus.MUS_DECK_RANKS.map(r => {
            const used = usedCounts[r.code] || 0;
            const rem = 4 - used;
            return '<button type="button" class="mus-deck-btn" ' + (rem <= 0 ? 'disabled' : '') + ' onclick="app.mus.dealCardToActiveSeat(\'' + r.code + '\')" style="opacity:' + (rem <= 0 ? '0.35' : '1') + ';">' +
                '<span style="font-size:1.05em; font-weight:900; color:' + r.color + ';">' + r.label + '</span>' +
                '<span style="font-size:0.62em; color:#cbd5e1;">x' + rem + '</span>' +
            '</button>';
        }).join('');

        const lances = [
            { id: 'grande', label: '👑 Grande' },
            { id: 'chica', label: '🐭 Chica' },
            { id: 'pares', label: '👯 Pares' },
            { id: 'juego', label: '🎯 Juego' },
            { id: 'ordago', label: '🔥 Órdago' }
        ];

        const bets = ['Paso', 'Envido (2)', 'Envido +5', '¡ÓRDAGO!', 'Quiero', 'No quiero'];

        let analysisHtml = '';
        if (analysis) {
            const teamLabel = (t) => t === 1
                ? ('🔵 Azul (' + window.escapeHtml(d.players[0] || 'J1') + ' & ' + window.escapeHtml(d.players[2] || 'J3') + ')')
                : (t === 2 ? ('🔴 Roja (' + window.escapeHtml(d.players[1] || 'J2') + ' & ' + window.escapeHtml(d.players[3] || 'J4') + ')') : '⚪ Nadie');
            analysisHtml =
                '<div style="background:rgba(8, 32, 20, 0.85); border:1.5px solid #fbbf24; border-radius:16px; padding:12px; margin-top:12px; text-align:left;">' +
                    '<div style="font-weight:900; color:#fbbf24; font-size:0.95em; margin-bottom:8px;">⚖️ Resolución Exacta de los 4 Lances</div>' +
                    '<div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; font-size:0.8em; margin-bottom:10px;">' +
                        '<div style="background:rgba(255,255,255,0.06); padding:7px; border-radius:10px;">' +
                            '<div style="color:#94a3b8; font-size:0.85em;">👑 GRANDE</div>' +
                            '<div style="font-weight:800; color:#fff;">' + teamLabel(analysis.grande.team) + '</div>' +
                            (analysis.grande.tiedByMano ? '<div style="color:#fbbf24; font-size:0.8em;">✋ Desempate por Mano</div>' : '') +
                        '</div>' +
                        '<div style="background:rgba(255,255,255,0.06); padding:7px; border-radius:10px;">' +
                            '<div style="color:#94a3b8; font-size:0.85em;">🐭 CHICA</div>' +
                            '<div style="font-weight:800; color:#fff;">' + teamLabel(analysis.chica.team) + '</div>' +
                            (analysis.chica.tiedByMano ? '<div style="color:#fbbf24; font-size:0.8em;">✋ Desempate por Mano</div>' : '') +
                        '</div>' +
                        '<div style="background:rgba(255,255,255,0.06); padding:7px; border-radius:10px;">' +
                            '<div style="color:#94a3b8; font-size:0.85em;">👯 PARES (' + analysis.pares.tantos + ' pts)</div>' +
                            '<div style="font-weight:800; color:#fff;">' + teamLabel(analysis.pares.team) + '</div>' +
                        '</div>' +
                        '<div style="background:rgba(255,255,255,0.06); padding:7px; border-radius:10px;">' +
                            '<div style="color:#94a3b8; font-size:0.85em;">🎯 ' + (analysis.juego.hasAnyJuego ? 'JUEGO' : 'PUNTO') + ' (' + analysis.juego.tantos + ' pts)</div>' +
                            '<div style="font-weight:800; color:#fff;">' + teamLabel(analysis.juego.team) + '</div>' +
                        '</div>' +
                    '</div>' +
                    '<div style="background:rgba(251,191,36,0.12); border-left:3px solid #fbbf24; padding:8px 10px; border-radius:8px; font-size:0.82em; color:#fef3c7; line-height:1.4;">' +
                        analysis.insights.map(line => '<div style="margin-bottom:3px;">' + line + '</div>').join('') +
                    '</div>' +
                '</div>';
        }

        const savedSituations = (app.mus.data?.situations || []).filter(s => app.mus.currentRoom === 'ABSOLUTA' || s.roomId === app.mus.currentRoom);
        const savedHtml = savedSituations.length === 0
            ? '<p style="color:#cbd5e1; font-size:0.84em; text-align:center;">Aún no hay situaciones guardadas en esta sala.</p>'
            : savedSituations.map(s => {
                let h = [[], [], [], []];
                try { h = JSON.parse(s.handsJson || '[[],[],[],[]]'); } catch (e) {}
                const canDel = app.mus.isAdmin() || (app.myPlayerName && app.myPlayerName.toLowerCase() === (s.addedBy || '').toLowerCase());
                return '<div style="background:rgba(10,36,23,0.72); border:1px solid rgba(255,255,255,0.14); border-radius:14px; padding:10px; margin-bottom:8px; text-align:left;">' +
                    '<div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:5px;">' +
                        '<span style="font-size:0.76em; font-weight:900; color:#fbbf24; text-transform:uppercase;">' + window.escapeHtml(s.lance || 'Lance') + ' · ' + window.escapeHtml(s.betAction || '') + '</span>' +
                        '<span style="font-size:0.72em; color:#a7f3d0;">Chicos: ' + s.chicos1 + '-' + s.chicos2 + ' · Tantos: ' + s.tantos1 + '-' + s.tantos2 + '</span>' +
                    '</div>' +
                    '<div style="font-size:0.82em; color:#fff; margin-bottom:5px; line-height:1.35;">' +
                        '🔵 <b>' + window.escapeHtml(s.p1) + ' & ' + window.escapeHtml(s.p3) + '</b> [' + (h[0]||[]).join('-') + '] / [' + (h[2]||[]).join('-') + ']<br>' +
                        '🔴 <b>' + window.escapeHtml(s.p2) + ' & ' + window.escapeHtml(s.p4) + '</b> [' + (h[1]||[]).join('-') + '] / [' + (h[3]||[]).join('-') + ']' +
                    '</div>' +
                    (s.resultText ? ('<div style="font-size:0.8em; color:#4ade80; font-weight:700; margin-bottom:4px;">🏁 Resultado: ' + window.escapeHtml(s.resultText) + '</div>') : '') +
                    (s.notes ? ('<div style="font-size:0.76em; color:#cbd5e1; font-style:italic; margin-bottom:6px;">"' + window.escapeHtml(s.notes) + '"</div>') : '') +
                    '<div style="display:flex; justify-content:space-between; align-items:center;">' +
                        '<span style="font-size:0.7em; color:#94a3b8;">Por ' + window.escapeHtml(s.addedBy || '?') + '</span>' +
                        '<div style="display:flex; gap:6px;">' +
                            '<button type="button" onclick="app.mus.loadSituationIntoEditor(\'' + window.escapeHtml(s.id) + '\')" style="background:rgba(56,189,248,0.22); border:1px solid #38bdf8; color:#bae6fd; border-radius:8px; padding:3px 8px; font-size:0.74em; font-weight:800; cursor:pointer;">🔄 Cargar en Mesa</button>' +
                            (canDel ? ('<button type="button" onclick="if(confirm(\'¿Eliminar esta situación?\')) socket.emit(\'mus_action\', { type: \'deleteSituation\', id: \'' + window.escapeHtml(s.id) + '\', user: app.myPlayerName })" style="background:rgba(239,68,68,0.22); border:1px solid #ef4444; color:#fca5a5; border-radius:8px; padding:3px 8px; font-size:0.74em; font-weight:800; cursor:pointer;">🗑️</button>') : '') +
                        '</div>' +
                    '</div>' +
                '</div>';
            }).join('');

        container.innerHTML =
            '<div class="card mus-filters-card" style="padding:12px; margin-bottom:14px; text-align:left;">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:10px;">' +
                    '<div>' +
                        '<h3 style="margin:0; color:#fbbf24; font-size:1.05em;">🧠 Descriptor de Situaciones</h3>' +
                        '<div style="font-size:0.74em; color:#a7f3d0;">Configura mesa, mano, cartas, chicos y lance para analizar la jugada</div>' +
                    '</div>' +
                    '<div style="display:flex; gap:5px; flex-wrap:wrap;">' +
                        '<button type="button" class="mus-quick-tool-btn" onclick="app.mus.rotateSituationMano()">🔄 Rotar Mano</button>' +
                        '<button type="button" class="mus-quick-tool-btn" onclick="app.mus.randomizeSituationDeal()">🎲 Repartir</button>' +
                        '<button type="button" class="mus-quick-tool-btn" onclick="app.mus.clearSituationHands()">🧹 Cartas</button>' +
                    '</div>' +
                '</div>' +

                '<div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:6px; margin-bottom:10px; width:100%;">' +
                    renderSeatCard(0) +
                    renderSeatCard(1) +
                    renderSeatCard(2) +
                    renderSeatCard(3) +
                '</div>' +

                '<div style="background:rgba(0,0,0,0.28); border-radius:14px; padding:8px; margin-bottom:10px;">' +
                    '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; font-size:0.74em;">' +
                        '<span style="color:#fef3c7; font-weight:800;">🃏 Repartiendo a: <u>' + window.escapeHtml(d.players[d.activeSeat] || ('Jugador ' + (d.activeSeat + 1))) + '</u></span>' +
                        '<label style="color:#a7f3d0; cursor:pointer;">' +
                            '<input type="checkbox" ' + (d.eightKings ? 'checked' : '') + ' onchange="app.mus.situationDraft.eightKings = this.checked; app.mus.changeView();" style="vertical-align:middle;"> 8 Reyes' +
                        '</label>' +
                    '</div>' +
                    '<div style="display:grid; grid-template-columns:repeat(5, 1fr); gap:5px;">' +
                        deckButtonsHtml +
                    '</div>' +
                '</div>' +

                '<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:10px;">' +
                    '<div style="background:rgba(30,58,138,0.28); border:1px solid rgba(96,165,250,0.45); border-radius:12px; padding:8px; text-align:center;">' +
                        '<div style="font-size:0.74em; color:#93c5fd; font-weight:800; margin-bottom:4px;">🔵 Pareja Azul</div>' +
                        '<div style="display:flex; justify-content:space-around; align-items:center; font-size:0.8em;">' +
                            '<div>' +
                                '<div style="color:#cbd5e1; font-size:0.8em;">Chicos</div>' +
                                '<input type="number" min="0" max="5" value="' + d.chicos1 + '" onchange="app.mus.situationDraft.chicos1 = parseInt(this.value)||0; app.mus.changeView();" style="width:48px; text-align:center; padding:4px; border-radius:8px; background:#0f3823; color:#fff; border:1px solid #60a5fa; font-weight:900;">' +
                            '</div>' +
                            '<div>' +
                                '<div style="color:#cbd5e1; font-size:0.8em;">Tantos</div>' +
                                '<input type="number" min="0" max="40" value="' + d.tantos1 + '" onchange="app.mus.situationDraft.tantos1 = parseInt(this.value)||0; app.mus.changeView();" style="width:54px; text-align:center; padding:4px; border-radius:8px; background:#0f3823; color:#fff; border:1px solid #60a5fa; font-weight:900;">' +
                            '</div>' +
                        '</div>' +
                    '</div>' +

                    '<div style="background:rgba(153,27,27,0.28); border:1px solid rgba(248,113,113,0.45); border-radius:12px; padding:8px; text-align:center;">' +
                        '<div style="font-size:0.74em; color:#fca5a5; font-weight:800; margin-bottom:4px;">🔴 Pareja Roja</div>' +
                        '<div style="display:flex; justify-content:space-around; align-items:center; font-size:0.8em;">' +
                            '<div>' +
                                '<div style="color:#cbd5e1; font-size:0.8em;">Chicos</div>' +
                                '<input type="number" min="0" max="5" value="' + d.chicos2 + '" onchange="app.mus.situationDraft.chicos2 = parseInt(this.value)||0; app.mus.changeView();" style="width:48px; text-align:center; padding:4px; border-radius:8px; background:#0f3823; color:#fff; border:1px solid #f87171; font-weight:900;">' +
                            '</div>' +
                            '<div>' +
                                '<div style="color:#cbd5e1; font-size:0.8em;">Tantos</div>' +
                                '<input type="number" min="0" max="40" value="' + d.tantos2 + '" onchange="app.mus.situationDraft.tantos2 = parseInt(this.value)||0; app.mus.changeView();" style="width:54px; text-align:center; padding:4px; border-radius:8px; background:#0f3823; color:#fff; border:1px solid #f87171; font-weight:900;">' +
                            '</div>' +
                        '</div>' +
                    '</div>' +
                '</div>' +

                '<div style="margin-bottom:8px;">' +
                    '<div style="font-size:0.75em; color:#d1fae5; font-weight:800; margin-bottom:5px;">🎯 Situación / Lance:</div>' +
                    '<div style="display:flex; flex-wrap:wrap; gap:5px; margin-bottom:8px;">' +
                        lances.map(l => '<button type="button" class="mus-lance-pill ' + (d.lance === l.id ? 'is-active' : '') + '" onclick="app.mus.situationDraft.lance = \'' + l.id + '\'; app.mus.changeView();">' + l.label + '</button>').join('') +
                    '</div>' +

                    '<div style="display:grid; grid-template-columns:1fr 1.4fr; gap:6px; margin-bottom:8px;">' +
                        '<select onchange="app.mus.situationDraft.betAction = this.value;" style="width:100%; min-height:38px !important; padding:6px !important; font-size:0.82em !important;">' +
                            bets.map(b => '<option value="' + b + '" ' + (d.betAction === b ? 'selected' : '') + '>' + b + '</option>').join('') +
                        '</select>' +
                        '<input type="text" value="' + window.escapeHtml(d.resultText) + '" oninput="app.mus.situationDraft.resultText = this.value;" placeholder="Resultado (ej: Quiero y ganó Azul +4)" style="width:100%; min-height:38px; padding:6px 10px; border-radius:12px; background:#0f3823; color:#fff; border:1px solid rgba(197,160,73,0.48); font-size:0.82em;">' +
                    '</div>' +

                    '<input type="text" value="' + window.escapeHtml(d.notes) + '" oninput="app.mus.situationDraft.notes = this.value;" placeholder="Notas tácticas opcionales (ej: Postre cortó con 31...)" style="width:100%; min-height:36px; padding:6px 10px; border-radius:12px; background:#0f3823; color:#fff; border:1px solid rgba(255,255,255,0.16); font-size:0.8em; margin-bottom:10px;">' +

                    '<button type="button" onclick="app.mus.saveCurrentSituation()" class="main-btn" style="width:100%; margin:0; padding:11px; background:linear-gradient(180deg, #34d399 0%, #16a34a 100%); color:#fff; font-weight:900; border-radius:14px;">' +
                        '💾 Guardar Situación en Historial' +
                    '</button>' +
                '</div>' +

                analysisHtml +
            '</div>' +

            '<div style="text-align:left; margin-bottom:24px;">' +
                '<h4 style="color:#fbbf24; margin:0 0 8px 4px; font-size:0.95em;">📚 Jugadas y Situaciones Guardadas (' + savedSituations.length + ')</h4>' +
                savedHtml +
            '</div>';
    },

    adminNormalizeNames: () => {
        if(confirm("¿Quieres normalizar todos los nombres? (Primera letra mayúscula, resto minúsculas). Esto fusionará registros duplicados automáticamente.")) {
            socket.emit('mus_action', { type: 'adminNormalizeNames', user: app.myPlayerName });
        }
    },
};

socket.on('mus_data', (d) => {
    app.mus.data = d;
    
    // Si el torneo actual fue eliminado, cambiar a ABSOLUTA
    if (app.mus.currentRoom !== 'ABSOLUTA' && !d.rooms.find(r => r.name === app.mus.currentRoom)) {
        app.mus.currentRoom = 'ABSOLUTA';
        // alert('El torneo ha sido eliminado correctamente.');
    }
    
    app.mus.renderRoomSelector();
    app.mus.updateFloatingStreakBadge();
    app.mus.changeView(); 
});
socket.on('mus_msg', (msg) => alert(msg));
