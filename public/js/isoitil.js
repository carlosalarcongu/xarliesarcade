window.app = window.app || {};

window.app.isoitil = {
    sessionKey: 'isoItilChallengeSession',
    session: null,
    mode: 'QUIZ',
    teamMode: 'NONE',
    teams: [],
    rouletteStep: 'SPIN',
    listenerAttached: false,
    playersList: [],
    countdownInterval: null,

    modeLabels: {
        QUIZ: '⚡ Clásico Quiz',
        HANGMAN: '🪢 Ahorcado',
        TABOO: '🚫 Tabú',
        ROULETTE: '🎡 La Ruleta'
    },

    teamModeLabels: {
        NONE: '👤 Individual',
        RANDOM: '🎲 Equipos Aleatorios',
        MANUAL: '✋ Equipos Manuales'
    },

    init: (shouldResume = false) => {
        app.currentRoom = 'isoitil';
        app.isoitil.attachSocketListeners();
        if (shouldResume) {
            app.isoitil.resumeSession();
        }
    },

    onTeamModeChange: () => {
        const val = document.getElementById('isoItilTeamMode').value;
        document.getElementById('isoItilTeamCountRow').classList.toggle('hidden', val === 'NONE');
    },

    showView: (viewId) => {
        const allViews = [
            'isoItilLobbyView',
            'isoItilQuizView',
            'isoItilHangmanView',
            'isoItilTabooView',
            'isoItilRouletteView',
            'isoItilResultView',
            'isoItilFinalView'
        ];
        allViews.forEach((id) => {
            document.getElementById(id)?.classList.toggle('hidden', id !== viewId);
        });

        const inPlayView = ['isoItilQuizView', 'isoItilHangmanView', 'isoItilTabooView', 'isoItilRouletteView'].includes(viewId);
        const isHost = app.isoitil.session?.role === 'host';
        const timerBar = document.getElementById('isoItilTimerBar');
        if (timerBar) timerBar.classList.toggle('hidden', !inPlayView);
        if (!inPlayView && viewId !== 'isoItilResultView') {
            app.isoitil.stopCountdown();
        }
        document.getElementById('isoItilHostForceReveal')?.classList.toggle('hidden', !(inPlayView && isHost));
    },

    stopCountdown: () => {
        if (app.isoitil.countdownInterval) {
            clearInterval(app.isoitil.countdownInterval);
            app.isoitil.countdownInterval = null;
        }
    },

    startCountdown: (deadlineAt, targetElId, prefix = '', suffix = 's') => {
        app.isoitil.stopCountdown();
        const el = document.getElementById(targetElId);
        if (!el || !deadlineAt) return;
        const update = () => {
            const leftMs = Math.max(0, Number(deadlineAt) - Date.now());
            const secs = Math.ceil(leftMs / 1000);
            el.textContent = `${prefix}${secs}${suffix}`;
            if (targetElId === 'isoItilTimerValue') {
                el.style.color = secs <= 5 ? '#ff4757' : '#ffa502';
            }
            if (leftMs <= 0) {
                app.isoitil.stopCountdown();
            }
        };
        update();
        app.isoitil.countdownInterval = setInterval(update, 250);
    },

    isMyTurn: (activePlayerId, activeTeamId) => {
        const myId = app.isoitil.session?.playerId;
        if (!myId) return false;
        if (app.isoitil.teamMode === 'NONE' || !activeTeamId) {
            return myId === activePlayerId;
        }
        const me = (app.isoitil.playersList || []).find((p) => p.id === myId);
        return Boolean(me && me.teamId && me.teamId === activeTeamId);
    },

    clearLocalSession: (notifyServer = true) => {
        let currentSession = app.isoitil.session;
        if (!currentSession) {
            try { currentSession = JSON.parse(localStorage.getItem(app.isoitil.sessionKey) || 'null'); } catch (_) {}
        }
        if (notifyServer && currentSession && window.socket) {
            window.socket.emit('iso:leave', currentSession);
        }
        app.isoitil.session = null;
        localStorage.removeItem(app.isoitil.sessionKey);
        if (app.currentRoom === 'isoitil') {
            app.currentRoomId = null;
        }
    },

    leaveToHub: () => {
        app.isoitil.clearLocalSession(true);
        app.goBackToHub(true);
    },

    resetToHome: () => {
        app.isoitil.clearLocalSession(true);
        app.currentRoom = 'isoitil';
        if (window.socket) window.socket.emit('requestHubRooms');
        app.renderLoginScreen('isoitil');
    },

    createGame: () => {
        if (app.isoitil._creating) return;
        app.isoitil._creating = true;
        const mode = document.getElementById('isoItilGameMode').value;
        const teamMode = document.getElementById('isoItilTeamMode').value;
        const teamCount = Number(document.getElementById('isoItilTeamCount').value);
        const questionCount = Number(document.getElementById('isoItilQuestionCount').value);
        const seconds = Number(document.getElementById('isoItilTimerSeconds').value);

        const name = (app.myPlayerName || '').trim();
        window.socket.emit('iso:host:create', { name, mode, teamMode, teamCount, questionCount, seconds }, (res) => {
            app.isoitil._creating = false;
            if (!res?.ok) return alert(res?.error || 'No se pudo crear la sala.');
            app.isoitil.session = {
                role: 'host',
                code: res.code,
                token: res.hostToken,
                playerId: res.playerId || null,
                playerToken: res.playerToken || null
            };
            app.isoitil.mode = res.mode;
            app.isoitil.teamMode = res.teamMode;
            app.isoitil.teams = res.teams || [];
            app.currentRoomId = res.code;
            localStorage.setItem(app.isoitil.sessionKey, JSON.stringify(app.isoitil.session));
            app.showScreen('isoitilScreen');
            app.isoitil.openLobby(res.code, res.players || []);
        });
    },

    joinRoomByCapital: (capitalCode, playerName) => {
        app.isoitil.attachSocketListeners();
        const code = String(capitalCode || '').trim().toUpperCase();
        const name = String(playerName || app.myPlayerName || '').trim();
        window.socket.emit('iso:player:join', { code, name }, (res) => {
            if (!res?.ok) {
                alert(res?.error || 'No se pudo entrar en la sala.');
                if (window.socket) window.socket.emit('requestHubRooms');
                app.renderLoginScreen('isoitil');
                return;
            }
            app.isoitil.session = { role: 'player', code: res.code, token: res.playerToken, playerId: res.playerId };
            app.isoitil.mode = res.mode;
            app.isoitil.teamMode = res.teamMode;
            app.isoitil.teams = res.teams || [];
            localStorage.setItem(app.isoitil.sessionKey, JSON.stringify(app.isoitil.session));
            app.showScreen('isoitilScreen');
            app.isoitil.openLobby(res.code, []);
        });
    },

    resumeSession: () => {
        if (!app.isoitil.session) {
            try {
                const raw = localStorage.getItem(app.isoitil.sessionKey);
                if (raw) app.isoitil.session = JSON.parse(raw);
            } catch (_) {}
        }
        if (app.isoitil.session && window.socket) {
            window.socket.emit('iso:resume', app.isoitil.session, (res) => {
                if (!res?.ok) {
                    app.isoitil.resetToHome();
                    return;
                }
                const st = res.state || {};
                app.currentRoomId = st.code || app.currentRoomId;
                if (st.playerId && !app.isoitil.session.playerId) app.isoitil.session.playerId = st.playerId;
                if (st.playerToken && !app.isoitil.session.playerToken) app.isoitil.session.playerToken = st.playerToken;
                localStorage.setItem(app.isoitil.sessionKey, JSON.stringify(app.isoitil.session));
                app.isoitil.mode = st.mode || app.isoitil.mode;
                app.isoitil.teamMode = st.teamMode || app.isoitil.teamMode;
                app.isoitil.teams = st.teams || app.isoitil.teams;
                app.isoitil.playersList = st.players || [];
                app.showScreen('isoitilScreen');
                if (st.phase === 'lobby') app.isoitil.openLobby(st.code, st.players || []);
            });
        }
    },

    selectTeam: (teamId, playerId = null) => {
        window.socket.emit('iso:team:select', { teamId, playerId }, (res) => {
            if (!res?.ok && res?.error) alert(res.error);
        });
    },

    randomizeTeams: () => {
        window.socket.emit('iso:team:randomize', app.isoitil.session, (res) => {
            if (!res?.ok && res?.error) alert(res.error);
        });
    },

    startGame: () => {
        window.socket.emit('iso:host:start', app.isoitil.session, (res) => {
            if (!res?.ok) alert(res?.error || 'No se pudo iniciar.');
        });
    },

    nextStep: () => {
        window.socket.emit('iso:host:next', app.isoitil.session, (res) => {
            if (!res?.ok) alert(res?.error || 'No se pudo avanzar.');
        });
    },

    endLobby: () => {
        window.socket.emit('iso:host:end', app.isoitil.session, () => app.isoitil.resetToHome());
    },

    copyCode: async () => {
        const code = document.getElementById('isoItilRoomCode').textContent;
        try {
            await navigator.clipboard.writeText(code);
            alert(`Código copiado: ${code}`);
        } catch (_) {
            alert(`Código: ${code}`);
        }
    },

    openLobby: (code, players) => {
        const isHost = app.isoitil.session?.role === 'host';
        document.getElementById('isoItilRoomCode').textContent = code;
        document.getElementById('isoItilLobbyBadges').innerHTML = `
            <span style="background: var(--bg-main); padding: 4px 10px; border-radius: 12px; font-size: 0.8em; font-weight: 800;">${app.isoitil.modeLabels[app.isoitil.mode] || app.isoitil.mode}</span>
            <span style="background: var(--bg-main); padding: 4px 10px; border-radius: 12px; font-size: 0.8em; font-weight: 800;">${app.isoitil.teamModeLabels[app.isoitil.teamMode] || app.isoitil.teamMode}</span>
        `;
        document.getElementById('isoItilHostTools').classList.toggle('hidden', !isHost);
        document.getElementById('isoItilPlayerWaiting').classList.toggle('hidden', isHost);
        app.isoitil.showView('isoItilLobbyView');
        app.isoitil.renderLobbyPlayers(players);
    },

    renderLobbyPlayers: (players) => {
        const list = players || [];
        app.isoitil.playersList = list;
        const progressEl = document.getElementById('isoItilQuizProgress');
        if (progressEl && list.length > 0) {
            const answeredCount = list.filter((p) => p.answered).length;
            progressEl.innerHTML = answeredCount >= list.length
                ? `<strong style="color:#2ed573;">✅ ¡Todos han respondido (${answeredCount}/${list.length})!</strong>`
                : `Respuestas registradas: <strong>${answeredCount} / ${list.length}</strong>`;
        }
        document.getElementById('isoItilPlayerCount').textContent = String(list.length);

        const teamsPanel = document.getElementById('isoItilTeamsLobbyPanel');
        const shuffleBtn = document.getElementById('isoItilShuffleTeamsBtn');
        const teamButtons = document.getElementById('isoItilTeamSelectorButtons');
        const isHost = app.isoitil.session?.role === 'host';

        if (app.isoitil.teamMode !== 'NONE' && app.isoitil.teams.length > 0) {
            teamsPanel.classList.remove('hidden');
            shuffleBtn.classList.toggle('hidden', !isHost);

            if (app.isoitil.teamMode === 'MANUAL' && (!isHost || app.isoitil.session?.playerId)) {
                const me = list.find((p) => p.id === app.isoitil.session?.playerId);
                teamButtons.innerHTML = app.isoitil.teams.map((t) => `
                    <button type="button" onclick="app.isoitil.selectTeam('${window.escapeHtml(t.id)}')"
                        style="background: ${t.color}; color: #fff; padding: 10px; opacity: ${me?.teamId === t.id ? '1' : '0.6'}; border: ${me?.teamId === t.id ? '3px solid var(--text-main)' : 'none'};">
                        ${window.escapeHtml(t.name)} ${me?.teamId === t.id ? '✅' : ''}
                    </button>
                `).join('');
            } else {
                teamButtons.innerHTML = app.isoitil.teams.map((t) => `
                    <div style="background: var(--bg-card); border-left: 5px solid ${t.color}; padding: 8px; border-radius: var(--btn-radius); font-size: 0.85em; font-weight: 800;">
                        ${window.escapeHtml(t.name)} (${list.filter((p) => p.teamId === t.id).length})
                    </div>
                `).join('');
            }
        } else {
            teamsPanel.classList.add('hidden');
        }

        const ul = document.getElementById('isoItilPlayers');
        if (list.length === 0) {
            ul.innerHTML = `<li style="justify-content: center; color: var(--text-muted); font-weight: normal;">Esperando jugadores...</li>`;
            return;
        }

        ul.innerHTML = list.map((p) => {
            const team = app.isoitil.teams.find((t) => t.id === p.teamId);
            const teamTag = team
                ? `<span style="background: ${team.color}; color: #fff; padding: 2px 8px; border-radius: 10px; font-size: 0.75em;">${window.escapeHtml(team.name)}</span>`
                : (app.isoitil.teamMode !== 'NONE' ? `<span style="color: var(--text-muted); font-size: 0.75em;">Sin equipo</span>` : '');

            const hostSelect = (isHost && app.isoitil.teamMode === 'MANUAL')
                ? `<select onchange="app.isoitil.selectTeam(this.value, '${window.escapeHtml(p.id)}')" style="padding: 4px; font-size: 0.75em; border-radius: 4px;">
                    <option value="">Equipo...</option>
                    ${app.isoitil.teams.map((t) => `<option value="${window.escapeHtml(t.id)}" ${p.teamId === t.id ? 'selected' : ''}>${window.escapeHtml(t.name)}</option>`).join('')}
                   </select>`
                : '';

            return `
                <li>
                    <span style="display:inline-flex; align-items:center; gap:6px;">${p.online ? '🟢' : '⚪'} ${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} ${window.UserAvatar && typeof window.UserAvatar.renderName === 'function' ? window.UserAvatar.renderName(p.name) : window.escapeHtml(p.name)}</span>
                    <div style="display: flex; align-items: center; gap: 6px;">${teamTag}${hostSelect}</div>
                </li>
            `;
        }).join('');
    },

    renderQuiz: (data) => {
        const isHost = app.isoitil.session?.role === 'host';
        const canPlay = Boolean(app.isoitil.session?.playerId) || !isHost;
        document.getElementById('isoItilQuestionCategory').textContent = data.category;
        document.getElementById('isoItilQuestionCounter').textContent = `${data.number} / ${data.total}`;
        document.getElementById('isoItilDifficulty').textContent = String(data.difficulty || '').toUpperCase();
        document.getElementById('isoItilQuestionText').textContent = data.question;

        const alreadyAnswered = Boolean(data.answered);
        const colors = ['#e84118', '#0097e6', '#16a085', '#e67e22'];
        const grid = document.getElementById('isoItilAnswerGrid');
        grid.innerHTML = data.answers.map((ans, idx) => `
            <button type="button" onclick="app.isoitil.submitQuizAnswer(${idx}, this)" ${(!canPlay || alreadyAnswered) ? 'disabled' : ''}
                style="background: ${colors[idx % 4]}; color: #fff; padding: 14px; text-align: left; opacity: ${alreadyAnswered ? '0.55' : '1'};">
                ${String.fromCharCode(65 + idx)}. ${window.escapeHtml(ans)}
            </button>
        `).join('');

        document.getElementById('isoItilAnswerFeedback').textContent = alreadyAnswered
            ? '✅ Respuesta registrada.'
            : (canPlay ? 'Elige una opción.' : 'Esperando respuestas...');
        app.isoitil.startCountdown(data.deadlineAt, 'isoItilTimerValue');
        app.isoitil.showView('isoItilQuizView');
    },

    submitQuizAnswer: (idx, btn) => {
        document.querySelectorAll('#isoItilAnswerGrid button').forEach((b) => { b.disabled = true; b.style.opacity = '0.5'; });
        btn.style.opacity = '1';
        window.socket.emit('iso:player:answer', { answerIndex: idx }, (res) => {
            if (res?.ok) document.getElementById('isoItilAnswerFeedback').textContent = '✅ Respuesta registrada.';
        });
    },

    renderHangman: (data) => {
        document.getElementById('isoHangmanCategory').textContent = `${data.category} (${data.number}/${data.total})`;
        document.getElementById('isoHangmanLives').textContent = '❤️'.repeat(data.livesLeft) + '🖤'.repeat(data.maxErrors - data.livesLeft);
        document.getElementById('isoHangmanHint').textContent = `💡 Pista: ${data.hint}`;

        const myTurn = app.isoitil.isMyTurn(data.activePlayerId, data.activeTeamId);
        const turnOwner = data.activeTeamName ? `${data.activeTeamName} (${data.activePlayerName})` : data.activePlayerName;
        const banner = document.getElementById('isoHangmanTurnBanner');
        banner.style.borderColor = myTurn ? '#2ed573' : '#ffa502';
        banner.innerHTML = myTurn
            ? `🎯 <strong style="color:#2ed573;">¡ES TU TURNO!</strong> Elige una letra (${window.escapeHtml(turnOwner)})`
            : `⏳ Turno de: <strong>${window.escapeHtml(turnOwner)}</strong>`;

        document.getElementById('isoHangmanWord').innerHTML = data.masked.map((ch) =>
            ch === ' '
                ? `<span style="width: 14px;"></span>`
                : `<span style="border-bottom: 3px solid var(--text-main); min-width: 24px; text-align: center;">${window.escapeHtml(ch)}</span>`
        ).join('');

        document.getElementById('isoHangmanWrong').textContent = data.wrongLetters.length > 0
            ? `Fallos: ${data.wrongLetters.join(', ')}`
            : '';

        const alphabet = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ'.split('');
        const used = new Set([...data.masked, ...data.wrongLetters]);
        document.getElementById('isoHangmanKeyboard').innerHTML = alphabet.map((letter) => `
            <button type="button" onclick="app.isoitil.guessHangmanLetter('${letter}')" ${used.has(letter) || !myTurn ? 'disabled' : ''}
                style="padding: 10px 4px; background: ${used.has(letter) ? 'var(--bg-main)' : 'var(--bg-card)'}; color: var(--text-main); border: 2px solid var(--border-input); opacity: ${used.has(letter) ? '0.35' : (myTurn ? '1' : '0.65')};">
                ${letter}
            </button>
        `).join('');

        app.isoitil.startCountdown(data.deadlineAt, 'isoItilTimerValue');
        app.isoitil.showView('isoItilHangmanView');
    },

    guessHangmanLetter: (letter) => {
        window.socket.emit('iso:hangman:guess', { letter }, (res) => {
            if (!res?.ok && res?.error) alert(res.error);
        });
    },

    renderTaboo: (data) => {
        const teamLabel = data.activeTeamName ? ` (${data.activeTeamName})` : '';
        document.getElementById('isoTabooTurnBanner').innerHTML = `
            Describe: <strong>${window.escapeHtml(data.describerName)}${window.escapeHtml(teamLabel)}</strong> · Ronda ${data.number}/${data.total}
        `;

        const cardBox = document.getElementById('isoTabooCardBox');
        const controls = document.getElementById('isoTabooControls');
        const isHost = app.isoitil.session?.role === 'host';
        const isSpectatorHost = isHost && !app.isoitil.session?.playerId;
        const isDescriber = app.isoitil.session?.playerId === data.describerId;

        if (data.canSeeCard && data.card) {
            cardBox.innerHTML = `
                <div style="font-size: 0.75em; color: var(--text-muted); margin-bottom: 6px;">${window.escapeHtml(data.category)}</div>
                <h3 style="color: var(--accent-green); font-size: 1.4em; margin-bottom: 12px;">${window.escapeHtml(data.card.word)}</h3>
                <div style="font-size: 0.75em; color: var(--accent-red); font-weight: 800; margin-bottom: 6px;">🚫 PALABRAS PROHIBIDAS</div>
                <ul style="gap: 6px;">
                    ${data.card.forbidden.map((w) => `<li style="justify-content: center; border-color: var(--accent-red); color: var(--accent-red);">${window.escapeHtml(w)}</li>`).join('')}
                </ul>
            `;
        } else {
            cardBox.innerHTML = `
                <div style="font-size: 2.5em; margin-bottom: 10px;">🤔</div>
                <h3>¡Adivina el concepto!</h3>
                <p style="color: var(--text-muted); font-size: 0.9em;">Escucha las pistas de ${window.escapeHtml(data.describerName)}.</p>
            `;
        }

        if (isSpectatorHost || isDescriber) {
            controls.innerHTML = `
                <button type="button" class="main-btn-aux" onclick="app.isoitil.tabooAction('correct')">✅ ¡Acertada! (+150 pts)</button>
                <button type="button" class="main-btn" onclick="app.isoitil.tabooAction('taboo')">🚨 Palabra Tabú (-50 pts)</button>
            `;
        } else if (data.canSeeCard || data.isIndividual) {
            controls.innerHTML = `
                <div class="waiting-text" style="margin-bottom:6px;">${data.isIndividual ? 'Adivina de viva voz o vigila si dice una palabra prohibida:' : 'Vigila que no diga palabras prohibidas:'}</div>
                <button type="button" class="main-btn" onclick="app.isoitil.tabooAction('taboo')">🚨 ¡Ha dicho palabra Tabú!</button>
            `;
        } else {
            controls.innerHTML = `<div class="waiting-text">Di la respuesta en voz alta a tu equipo.</div>`;
        }

        app.isoitil.startCountdown(data.deadlineAt, 'isoItilTimerValue');
        app.isoitil.showView('isoItilTabooView');
    },

    tabooAction: (type) => {
        window.socket.emit('iso:taboo:action', { type }, (res) => {
            if (!res?.ok && res?.error) alert(res.error);
        });
    },

    renderRoulette: (data) => {
        app.isoitil.rouletteStep = data.step;
        const myTurn = app.isoitil.isMyTurn(data.activePlayerId, data.activeTeamId);
        const turnOwner = data.activeTeamName ? `${data.activeTeamName} (${data.activePlayerName})` : data.activePlayerName;
        const banner = document.getElementById('isoRouletteTurnBanner');
        banner.style.borderColor = myTurn ? '#2ed573' : '#ffa502';
        banner.innerHTML = myTurn
            ? `🎯 <strong style="color:#2ed573;">¡ES TU TURNO!</strong> (${window.escapeHtml(turnOwner)})`
            : `⏳ Turno de: <strong>${window.escapeHtml(turnOwner)}</strong>`;
        document.getElementById('isoRouletteCategory').textContent = `${data.category} (${data.number}/${data.total})`;
        document.getElementById('isoRoulettePot').textContent = String(data.roundPot);

        document.getElementById('isoRouletteBoard').innerHTML = data.masked.map((ch) =>
            ch === ' '
                ? `<span style="width: 14px;"></span>`
                : `<span style="background: var(--bg-main); border: 2px solid var(--border-input); padding: 4px 8px; border-radius: 4px; min-width: 28px; text-align: center;">${window.escapeHtml(ch)}</span>`
        ).join('');

        const wedgeBox = document.getElementById('isoRouletteWedgeDisplay');
        if (data.step === 'SPIN') {
            wedgeBox.textContent = data.currentWedge ? `Resultado anterior: ${data.currentWedge} · ¡Tira la ruleta!` : '🎡 Tira la ruleta para jugar';
        } else if (data.step === 'GUESS_CONSONANT') {
            wedgeBox.textContent = `🎯 Casilla: ${data.currentWedge} pts · Elige una consonante`;
        } else {
            wedgeBox.textContent = `✅ ¡Acierto! Puedes volver a tirar, comprar vocal (${data.vowelCost} pts) o resolver`;
        }
        document.getElementById('isoRouletteControls').classList.toggle('hidden', !myTurn);
        document.getElementById('isoRouletteSpinBtn').classList.toggle('hidden', data.step === 'GUESS_CONSONANT');
        document.getElementById('isoRouletteLetterArea').classList.toggle('hidden', data.step === 'SPIN');

        app.isoitil.startCountdown(data.deadlineAt, 'isoItilTimerValue');
        app.isoitil.showView('isoItilRouletteView');
    },

    rouletteSpin: () => {
        window.socket.emit('iso:roulette:action', { type: 'spin' }, (res) => {
            if (!res?.ok && res?.error) alert(res.error);
        });
    },

    rouletteSubmitLetter: () => {
        const input = document.getElementById('isoRouletteLetterInput');
        const letter = (input.value || '').trim().toUpperCase();
        input.value = '';
        const type = app.isoitil.rouletteStep === 'GUESS_CONSONANT' ? 'consonant' : 'vowel';
        window.socket.emit('iso:roulette:action', { type, letter }, (res) => {
            if (!res?.ok && res?.error) alert(res.error);
        });
    },

    rouletteSolve: () => {
        const input = document.getElementById('isoRouletteSolveInput');
        const guess = (input.value || '').trim();
        input.value = '';
        window.socket.emit('iso:roulette:action', { type: 'solve', guess }, (res) => {
            if (!res?.ok && res?.error) alert(res.error);
            else if (res?.solved === false) alert('❌ Solución incorrecta. Pierdes el turno.');
        });
    },

    renderResult: (data) => {
        const isHost = app.isoitil.session?.role === 'host';
        document.getElementById('isoItilResultTitle').textContent = `Ronda ${data.number} / ${data.total}`;
        document.getElementById('isoItilCorrectAnswer').textContent = `✅ ${data.answers[data.correctIndex]}`;
        document.getElementById('isoItilResultExplanation').textContent = data.explanation || '';
        document.getElementById('isoItilSourceInfo').innerHTML = `Referencia: ${window.escapeHtml(data.edition)} · <a href="${window.escapeHtml(data.source)}" target="_blank" rel="noopener" style="color: var(--accent-blue);">Fuente ↗</a>`;

        const teamSection = document.getElementById('isoItilTeamLeaderboardSection');
        if (Array.isArray(data.teamLeaderboard) && data.teamLeaderboard.length > 0) {
            teamSection.classList.remove('hidden');
            document.getElementById('isoItilTeamLeaderboard').innerHTML = data.teamLeaderboard.map((t, idx) => `
                <li style="border-left: 6px solid ${t.color};">
                    <span>${idx === 0 ? '🏆' : `#${idx + 1}`} ${window.escapeHtml(t.name)}</span>
                    <strong>${Number(t.score) || 0} pts</strong>
                </li>
            `).join('');
        } else {
            teamSection.classList.add('hidden');
        }

        document.getElementById('isoItilLeaderboard').innerHTML = (data.leaderboard || []).map((p, idx) => `
            <li>
                <span>${idx === 0 ? '👑' : `#${idx + 1}`} ${window.UserAvatar && typeof window.UserAvatar.renderName === 'function' ? window.UserAvatar.renderName(p.name) : window.escapeHtml(p.name)}</span>
                <span style="color: var(--accent-blue);">${Number(p.score) || 0} pts</span>
            </li>
        `).join('');

        const nextBtn = document.getElementById('isoItilHostNextRound');
        nextBtn.classList.toggle('hidden', !isHost);
        nextBtn.textContent = data.isLastRound ? '🏆 Ver Podio Final' : '➡️ Siguiente ronda';
        const countdownEl = document.getElementById('isoItilNextCountdown');
        if (countdownEl) {
            if (data.nextRoundAt) {
                const label = data.isLastRound ? '🏆 Podio final en ' : '⏳ Siguiente ronda en ';
                app.isoitil.startCountdown(data.nextRoundAt, 'isoItilNextCountdown', label, 's...');
            } else {
                countdownEl.textContent = '';
            }
        }
        app.isoitil.showView('isoItilResultView');
    },

    renderFinal: (data) => {
        const podium = data.podium || [];
        const order = podium.length > 1 ? [podium[1], podium[0], podium[2]].filter(Boolean) : podium;
        const classes = podium.length > 1 ? ['p-silver', 'p-gold', 'p-bronze'] : ['p-gold', 'p-silver', 'p-bronze'];
        const medals = { 'p-gold': '🥇', 'p-silver': '🥈', 'p-bronze': '🥉' };

        document.getElementById('isoItilPodium').innerHTML = order.map((item, idx) => `
            <div class="podium-bar ${classes[idx]}" style="width: 95px; padding: 8px 4px;">
                <div style="font-size: 1.4em;">${medals[classes[idx]]}</div>
                <div class="p-name">${window.escapeHtml(item.name)}</div>
                <div style="font-size: 0.75em; color: #fff;">${Number(item.score) || 0} pts</div>
            </div>
        `).join('');

        app.isoitil.stopCountdown();
        const teamHtml = (Array.isArray(data.teamLeaderboard) && data.teamLeaderboard.length > 0)
            ? data.teamLeaderboard.map((t, idx) => `
                <li style="border-left: 6px solid ${t.color};">
                    <span>${idx === 0 ? '🏆' : '#' + (idx + 1)} ${window.escapeHtml(t.name)}</span>
                    <strong>${Number(t.score) || 0} pts</strong>
                </li>
            `).join('')
            : '';
        const indivHtml = (data.leaderboard || []).map((p, idx) => `
            <li>
                <span>#${idx + 1} ${window.UserAvatar && typeof window.UserAvatar.renderName === 'function' ? window.UserAvatar.renderName(p.name) : window.escapeHtml(p.name)}</span>
                <span>${Number(p.score) || 0} pts</span>
            </li>
        `).join('');
        document.getElementById('isoItilFinalLeaderboard').innerHTML = teamHtml + indivHtml;

        app.isoitil.showView('isoItilFinalView');
    },

    attachSocketListeners: () => {
        if (app.isoitil.listenerAttached || !window.socket) return;
        app.isoitil.listenerAttached = true;

        window.socket.on('iso:players', (players) => app.isoitil.renderLobbyPlayers(players));
        window.socket.on('iso:lobby:update', (data) => {
            app.isoitil.mode = data.mode || app.isoitil.mode;
            app.isoitil.teamMode = data.teamMode || app.isoitil.teamMode;
            app.isoitil.teams = data.teams || app.isoitil.teams;
            app.isoitil.renderLobbyPlayers(data.players);
        });
        window.socket.on('iso:question', (data) => app.isoitil.renderQuiz(data));
        window.socket.on('iso:hangman:state', (data) => app.isoitil.renderHangman(data));
        window.socket.on('iso:taboo:state', (data) => app.isoitil.renderTaboo(data));
        window.socket.on('iso:roulette:state', (data) => app.isoitil.renderRoulette(data));
        window.socket.on('iso:result', (data) => app.isoitil.renderResult(data));
        window.socket.on('iso:final', (data) => app.isoitil.renderFinal(data));
        window.socket.on('iso:room:closed', () => {
            app.isoitil.clearLocalSession(false);
            if (app.currentScreenId === 'isoitilScreen') {
                alert('El anfitrión ha cerrado la sala.');
                app.currentRoom = 'isoitil';
                if (window.socket) window.socket.emit('requestHubRooms');
                app.renderLoginScreen('isoitil');
            }
        });
    }
};
