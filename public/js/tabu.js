app.tabu = {
    team: null,
    iAmAdmin: false, 

    // Tarjeta de juego: palabra objetivo protagonista y una tarjeta por cada
    // palabra prohibida. Se construye con nodos de texto (sin HTML).
    buildCard: (card) => {
        const stage = document.createElement('div');
        stage.className = 'tabu-card-stage';

        const target = document.createElement('div');
        target.className = 'tabu-target-card';
        const label = document.createElement('span');
        label.className = 'tabu-target-label';
        label.textContent = 'Palabra a describir';
        const word = document.createElement('div');
        word.className = 'tabu-target-word';
        word.textContent = String(card && card.word || '');
        target.append(label, word);

        const forbiddenLabel = document.createElement('div');
        forbiddenLabel.className = 'tabu-forbidden-label';
        forbiddenLabel.textContent = '🚫 No puedes decir';

        const grid = document.createElement('div');
        grid.className = 'tabu-forbidden-grid';
        const forbidden = Array.isArray(card && card.forbidden) ? card.forbidden : [];
        forbidden.forEach(item => {
            const tile = document.createElement('div');
            tile.className = 'tabu-forbidden-card';
            tile.textContent = String(item);
            grid.appendChild(tile);
        });

        stage.append(target, forbiddenLabel, grid);
        return stage;
    },
    
    send: (type, payload) => socket.emit('tabu_action', { type, ...payload }),
    
    joinTeam: (teamColor) => {
        app.tabu.send('joinTeam', { team: teamColor });
        document.querySelectorAll('.team-btn').forEach(b => b.classList.remove('selected'));
        const btn = document.getElementById('btnTeam' + teamColor);
        if(btn) btn.classList.add('selected');
    },

    syncSettings: () => {
        const r = document.getElementById('tabuRounds').value;
        const d = document.getElementById('tabuDuration').value;
        const s = document.getElementById('tabuSkips').value;
        const p = document.getElementById('tabuPause').checked;
        app.tabu.send('updateSettings', { rounds: r, duration: d, skips: s, pauseOn: p });
    },

    start: () => {
        app.tabu.send('start', {});
    },
    
    resume: () => app.tabu.send('start', {}),
    randomize: () => { if(confirm("¿Mezclar equipos aleatoriamente?")) app.tabu.send('randomizeTeams', {}); },
    kick: (id) => { if(confirm("¿Echar jugador?")) app.tabu.send('kick', { targetId: id }); },
    
    correct: () => app.tabu.send('correct', {}),
    taboo: () => app.tabu.send('taboo', {}),
    skip: () => app.tabu.send('skip', {}),
    reset: () => app.tabu.send('reset', {}),

    // Modo unicelular: un solo teléfono, jugadores apuntados en él.
    setMode: (mode) => {
        if (!app.tabu.iAmAdmin) return;
        if (mode === 'SOLO' && !confirm('📱 Modo unicelular: se juega solo con este teléfono, que os iréis pasando. Nadie más podrá unirse a la sala. ¿Activarlo?')) return;
        app.tabu.send('setMode', { mode });
    },
    addLocal: () => {
        const input = document.getElementById('tabuSoloName');
        const name = input ? input.value.trim() : '';
        if (!name) return;
        app.tabu.send('addLocalPlayer', { name });
        input.value = '';
        input.focus();
    },
    removeLocal: (id) => app.tabu.send('removeLocalPlayer', { id }),

    renderSoloLobby: (localPlayers, isHost) => {
        const list = document.getElementById('tabuSoloList');
        if (!list) return;
        list.replaceChildren();
        localPlayers.forEach((p, i) => {
            const li = document.createElement('li');
            const label = document.createElement('span');
            label.textContent = `${i + 1}. ${p.name}`;
            li.appendChild(label);
            if (isHost) {
                const del = document.createElement('button');
                del.type = 'button';
                del.textContent = '✖';
                del.setAttribute('aria-label', `Quitar a ${p.name}`);
                del.onclick = () => app.tabu.removeLocal(p.id);
                li.appendChild(del);
            }
            list.appendChild(li);
        });
        if (!localPlayers.length) {
            const li = document.createElement('li');
            li.textContent = 'Aún no hay nadie apuntado.';
            list.appendChild(li);
        }
        const form = document.getElementById('tabuSoloForm');
        if (form) form.classList.toggle('hidden', !isHost);
    }
};

document.addEventListener('DOMContentLoaded', () => {
    const attachSync = (id) => {
        const el = document.getElementById(id);
        if(el) {
            el.addEventListener('change', () => { if(app.tabu.iAmAdmin) app.tabu.syncSettings(); });
            el.addEventListener('input', () => { if(app.tabu.iAmAdmin) app.tabu.syncSettings(); });
        }
    };
    attachSync('tabuRounds');
    attachSync('tabuDuration');
    attachSync('tabuSkips');
    attachSync('tabuPause');
});

socket.on('updateTabuState', (data) => {
    if (app.currentRoom !== 'tabu') return;

    const { players, gameInProgress, turnData, settings, isPaused } = data;
    const me = players.find(p => p.id === app.myPlayerId);
    if(me) app.tabu.iAmAdmin = me.isAdmin;
    const solo = Boolean(settings && settings.mode === 'SOLO');
    const localPlayers = Array.isArray(data.localPlayers) ? data.localPlayers : [];

    // 1. RENDER LOBBY
    if (!gameInProgress && turnData.status !== 'ENDED') {
        app.showScreen('tabuLobby');
        document.getElementById('tabuGameOverModal').classList.add('hidden');
        if (window.RoomFinale) window.RoomFinale.hideFor('tabu');
        
        const blues = players.filter(p => p.team === 'BLUE');
        const reds = players.filter(p => p.team === 'RED');
        const spect = players.filter(p => !p.team);

        const renderList = (arr, id) => {
            const el = document.getElementById(id);
            if(el) {
                el.innerHTML = arr.map(p => {
                    const kickBtn = (app.tabu.iAmAdmin && p.id !== me.id) 
                        ? `<button onclick="app.tabu.kick('${p.id}')" style="background:none; border:none; color:red; cursor:pointer;">❌</button>` 
                        : '';
                    return `<li><span style="display:inline-flex; align-items:center; gap:6px;">${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} ${window.UserAvatar && typeof window.UserAvatar.renderName === 'function' ? window.UserAvatar.renderName(p.name) : window.escapeHtml(p.name)} ${p.isAdmin?'👑':''}</span> ${kickBtn}</li>`;
                }).join('');
            }
        };

        renderList(blues, 'listBlue');
        renderList(reds, 'listRed');
        renderList(spect, 'listSpectators');

        ['TEAMS', 'SOLO'].forEach(mode => {
            const btn = document.getElementById('btnMode' + mode);
            if (!btn) return;
            btn.classList.toggle('selected', (settings && settings.mode || 'TEAMS') === mode);
            btn.disabled = !(me && me.isAdmin);
        });
        document.getElementById('tabuTeamsLobby')?.classList.toggle('hidden', solo);
        document.getElementById('tabuSoloLobby')?.classList.toggle('hidden', !solo);
        if (solo) app.tabu.renderSoloLobby(localPlayers, Boolean(me && me.isAdmin));

        const adminPanel = document.getElementById('tabuAdminPanel');
        const waitMsg = document.getElementById('tabuWaitMsg');
        
        const updateInput = (id, val) => {
            const el = document.getElementById(id);
            if (el && document.activeElement !== el) {
                if(el.type === 'checkbox') el.checked = val;
                else el.value = val;
            }
        };

        if (settings) {
            updateInput('tabuRounds', settings.totalRounds);
            updateInput('tabuDuration', settings.turnDuration);
            updateInput('tabuSkips', settings.skipsPerTurn);
            updateInput('tabuPause', settings.pauseBetweenRounds);
        }

        if (me && me.isAdmin) {
            adminPanel.classList.remove('hidden');
            waitMsg.classList.add('hidden');
            adminPanel.querySelectorAll('input').forEach(i => i.disabled = false);
            document.getElementById('btnRandomTeams').classList.toggle('hidden', solo);
            document.getElementById('btnStartTabu').classList.remove('hidden');
        } else {
            adminPanel.classList.remove('hidden');
            waitMsg.classList.remove('hidden');
            adminPanel.querySelectorAll('input').forEach(i => i.disabled = true);
            document.getElementById('btnRandomTeams').classList.add('hidden');
            document.getElementById('btnStartTabu').classList.add('hidden');
        }
    } 
    
    // 2. RENDER JUEGO
    else {
        app.showScreen('tabuGame');
        
        document.getElementById('scoreBlue').innerText = turnData.score.BLUE;
        document.getElementById('scoreRed').innerText = turnData.score.RED;
        ['tabuScoreBlueBox', 'tabuScoreRedBox'].forEach(id => document.getElementById(id)?.classList.toggle('hidden', solo));
        ['tabuScoreSoloBox', 'tabuScoreTurnBox'].forEach(id => document.getElementById(id)?.classList.toggle('hidden', !solo));
        const holder = localPlayers.find(p => p.id === turnData.describerId);
        if (solo) {
            const scoreSolo = document.getElementById('scoreSolo');
            if (scoreSolo) scoreSolo.textContent = String(Number(turnData.score.SOLO) || 0);
            const holderEl = document.getElementById('tabuSoloHolder');
            if (holderEl) holderEl.textContent = holder ? holder.name : '…';
        }
        document.getElementById('roundDisp').innerText = `Ronda ${turnData.roundNumber} / ${settings.totalRounds}`;
        document.getElementById('timerDisp').innerText = turnData.timer;

        const gameContainer = document.getElementById('tabuGame');
        gameContainer.className = solo ? 'bg-solo-turn' : (turnData.currentTeam === 'BLUE' ? 'bg-blue-turn' : 'bg-red-turn');

        const cardArea = document.getElementById('tabuCardArea');
        const actionButtons = document.getElementById('tabuActionButtons');
        
        if (isPaused) {
            cardArea.innerHTML = `
                <div style="margin-top:50px; text-align:center;">
                    <h1>⏸️ PAUSA</h1>
                    <p>Esperando al administrador...</p>
                    ${app.tabu.iAmAdmin ? `<button onclick="app.tabu.resume()" class="main-btn" style="background:#2ed573; margin-top:20px;">▶️ REANUDAR</button>` : ''}
                </div>`;
            actionButtons.classList.add('hidden');
            return;
        }

        // Unicelular: el teléfono pasa de mano; quien lo tiene describe.
        if (solo && turnData.status === 'PRE_TURN') {
            cardArea.replaceChildren();
            const box = document.createElement('div');
            box.className = 'tabu-solo-pass';
            const big = document.createElement('div');
            big.className = 'tabu-solo-pass-icon';
            big.textContent = '📱➡️';
            const title = document.createElement('h2');
            title.textContent = `Pasa el teléfono a ${holder ? holder.name : '…'}`;
            const sub = document.createElement('p');
            sub.textContent = 'Describe sin decir las palabras prohibidas. El resto adivina.';
            const order = document.createElement('p');
            order.className = 'tabu-solo-order';
            order.textContent = localPlayers.map(p => `${p.id === turnData.describerId ? '👉 ' : ''}${p.name} (${Number(p.individualScore) || 0})`).join(' · ');
            box.append(big, title, sub, order);
            cardArea.appendChild(box);
            actionButtons.classList.add('hidden');
        }
        else if (solo && turnData.status === 'PLAYING') {
            cardArea.replaceChildren();
            const who = document.createElement('div');
            who.className = 'tabu-solo-who';
            who.textContent = `🗣️ Describe: ${holder ? holder.name : '…'}`;
            cardArea.appendChild(who);
            if (turnData.currentCard) cardArea.appendChild(app.tabu.buildCard(turnData.currentCard));
            const canMark = Boolean(me && me.isAdmin);
            actionButtons.classList.toggle('hidden', !canMark);
            const btnSkip = document.getElementById('btnSkip');
            if (btnSkip) {
                btnSkip.classList.toggle('hidden', !(turnData.skipsRemaining > 0));
                btnSkip.textContent = `⏭️ SALTAR (${turnData.skipsRemaining})`;
            }
        }
        else if (turnData.status === 'PRE_TURN') {
            const teamName = turnData.currentTeam === 'BLUE' ? 'AZUL' : 'ROJO';
            const teamColor = turnData.currentTeam === 'BLUE' ? '#54a0ff' : '#ff6b6b';
            
            const describerObj = players.find(p => p.id === turnData.describerId);
            const describerName = describerObj ? describerObj.name : '...';
            const guessers = players.filter(p => p.team === turnData.currentTeam && p.id !== turnData.describerId);
            const guessersNames = guessers.length > 0 ? guessers.map(g => g.name).join(', ') : 'Nadie';
            const esc = window.escapeHtml;
            
            cardArea.innerHTML = `
                <div style="margin-top:40px; text-shadow: 0 2px 4px rgba(0,0,0,0.5);">
                    <h2 style="margin:0; font-size:2em; color:white;">TURNO EQUIPO <span style="color:${teamColor}">${teamName}</span></h2>
                    <hr style="border-color:#555; margin: 20px auto; width: 50%;">
                    
                    <div style="margin-bottom: 20px;">
                        <span style="display:block; font-size:0.9em; color:#aaa; margin-bottom:5px;">🗣️ EL QUE DEFINE</span>
                        <span style="font-size:1.6em; font-weight:bold; color:#fff;">${esc(describerName)}</span>
                    </div>
                    
                    <div>
                        <span style="display:block; font-size:0.9em; color:#aaa; margin-bottom:5px;">🤔 EL QUE ADIVINA</span>
                        <span style="font-size:1.3em; color:#ddd;">${esc(guessersNames)}</span>
                    </div>

                    <div style="margin-top: 30px; color: ${teamColor}; font-style: italic; font-size: 0.9em;">
                        ¡Preparaos!
                    </div>
                </div>`;
            actionButtons.classList.add('hidden');
        }
        
        else if (turnData.status === 'PLAYING') {
            const isMyTurnTeam = (me.team === turnData.currentTeam);
            const isDescriber = (me.id === turnData.describerId);

            const describerObj = players.find(p => p.id === turnData.describerId);
            const describerName = describerObj ? describerObj.name : '...';
            const guessersNames = players.filter(p => p.team === turnData.currentTeam && p.id !== turnData.describerId).map(g => g.name).join(', ') || 'Nadie';
            
            const playerInfoHtml = `
                <div style="margin-bottom: 20px; text-shadow: 1px 1px 3px rgba(0,0,0,0.5);">
                    <div style="font-size: 1.2em;">🗣️ Describe: <strong>${window.escapeHtml(describerName)}</strong></div>
                    <div style="font-size: 1em; color: #ddd;">🤔 Adivina(n): ${window.escapeHtml(guessersNames)}</div>
                </div>`;

            if (isDescriber || !isMyTurnTeam) { 
                if (turnData.currentCard) {
                    if(isDescriber) {
                        actionButtons.classList.remove('hidden');
                        const btnSkip = document.getElementById('btnSkip');
                        if (turnData.skipsRemaining > 0) {
                            btnSkip.classList.remove('hidden');
                            btnSkip.innerHTML = `⏭️ SALTAR (${turnData.skipsRemaining})`;
                        } else {
                            btnSkip.classList.add('hidden'); 
                        }
                    } else {
                        actionButtons.classList.add('hidden');
                    }

                    cardArea.innerHTML = playerInfoHtml;
                    cardArea.appendChild(app.tabu.buildCard(turnData.currentCard));
                }
            } else {
                cardArea.innerHTML = playerInfoHtml + `
                    <div style="margin-top:30px; animation: pulse 1s infinite;">
                        <div style="font-size:4em;">❓</div>
                        <h1>¡ADIVINA!</h1>
                        <p style="font-size:1.2em">Escucha a <strong>${window.escapeHtml(describerName)}</strong></p>
                    </div>
                `;
                actionButtons.classList.add('hidden');
            }
        }
    }
});

socket.on('tabu_error', (msg) => { 
    if (app.currentRoom === 'tabu') alert(msg); 
});

socket.on('timerTick', (val) => {
    if (app.currentRoom !== 'tabu') return;
    const el = document.getElementById('timerDisp');
    if(el) {
        el.innerText = val;
        el.style.color = (val <= 10) ? "#ff4757" : "#fff";
    }
});

socket.on('playSound', (type) => {
    if (app.currentRoom !== 'tabu') return;
    if(type === 'correct') document.getElementById('revealSound').play().catch(()=>{}); 
    if(type === 'wrong') document.getElementById('dieSound').play().catch(()=>{});
    if(type === 'timeout') document.getElementById('dieSound').play().catch(()=>{});
});

socket.on('gameOver', (data) => {
    if (app.currentRoom !== 'tabu') return;
    if (window.RoomFinale && data) {
        const scores = data.finalScores || {};
        const draw = data.winner === 'DRAW';
        const blue = data.winner === 'BLUE';
        const mvp = Array.isArray(data.mvp) ? data.mvp : [];
        const winnersList = Array.isArray(data.winners) ? data.winners : [];
        window.RoomFinale.show({
            game: 'tabu',
            emoji: draw ? '🤝' : '🏆',
            title: data.solo ? `¡${Number(scores.SOLO) || 0} ACIERTOS!` : (draw ? '¡EMPATE!' : `¡GANA EL EQUIPO ${blue ? 'AZUL' : 'ROJO'}!`),
            subtitle: data.solo ? 'Partida unicelular con un solo teléfono' : `Azul ${Number(scores.BLUE) || 0} – ${Number(scores.RED) || 0} Rojo`,
            tone: draw || data.solo ? 'purple' : (blue ? 'blue' : 'red'),
            winners: winnersList,
            rowsTitle: 'Aciertos por jugador',
            rows: mvp.map((p, i) => ({ name: p.name, detail: p.team === 'BLUE' ? 'Azul' : (p.team === 'RED' ? 'Rojo' : ''), score: `${Number(p.individualScore) || 0}`, highlight: i < 3 && Number(p.individualScore) > 0 })),
            isHost: app.tabu.iAmAdmin === true,
            lobby: { label: '🔁 Volver al lobby', onClick: () => app.tabu.reset() },
            waitingText: '⏳ Esperando a que el anfitrión vuelva al lobby...'
        });
        return;
    }
    const modal = document.getElementById('tabuGameOverModal');
    modal.classList.remove('hidden');
    
    const btnReset = document.getElementById('tabuAdminResetBtn');
    if(app.tabu.iAmAdmin) btnReset.classList.remove('hidden');
    else btnReset.classList.add('hidden');

    document.getElementById('winnerText').innerText = data.winner === 'DRAW' ? '¡EMPATE!' : `¡EQUIPO ${data.winner === 'BLUE'?'AZUL':'ROJO'} GANA!`;
    document.getElementById('finalScoreText').innerText = `${data.finalScores.BLUE} - ${data.finalScores.RED}`;
    
    const list = document.getElementById('mvpList');
    list.innerHTML = data.mvp.map(p => `<li>${window.UserAvatar && typeof window.UserAvatar.renderName === 'function' ? window.UserAvatar.renderName(p.name) : window.escapeHtml(p.name)} <span style="float:right">${Number(p.individualScore) || 0} pts</span></li>`).join('');
});
