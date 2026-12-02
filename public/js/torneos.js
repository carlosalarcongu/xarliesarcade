window.app = window.app || {};

app.torneos = {
    data: [],
    currentTournament: null,
    isAdminGlobal: false,

    init: () => {
        socket.emit('torneos_requestData', app.myPlayerName);
    },

    adjPt: (type, delta) => {
        const el = document.getElementById('pt' + type);
        if (!el) return;
        let val = (parseInt(el.innerText, 10) || 0) + delta;
        if (val < -10) val = -10;
        if (val > 50) val = 50;
        el.innerText = val;
    },

    openCreateModal: () => {
        if (!app.myPlayerName) return alert("Debes iniciar sesión para crear torneos.");
        socket.emit('torneos_checkPremium', app.myPlayerName, (isPremium) => {
            if (!isPremium) return alert("🔒 Solo los usuarios registrados con contraseña (Premium) pueden crear torneos.");
            document.getElementById('torneosCreateModal')?.classList.remove('hidden');
            app.torneos.toggleWhitelists();
            app.torneos.toggleFormatOptions();
        });
    },

    toggleWhitelists: () => {
        const vis = document.getElementById('tcVis')?.value || 'public';
        const edit = document.getElementById('tcEdit')?.value || 'public';
        const area = document.getElementById('tcWhitelistsArea');

        area?.classList.toggle('hidden', vis !== 'private' && edit !== 'restricted');
        document.getElementById('tcVisList')?.classList.toggle('hidden', vis !== 'private');
        document.getElementById('tcEditList')?.classList.toggle('hidden', edit !== 'restricted');
    },

    toggleFormatOptions: () => {
        const format = document.getElementById('tcFormat')?.value || 'BRACKET';
        document.getElementById('tcLeagueConfig')?.classList.toggle('hidden', format !== 'LEAGUE');
        document.getElementById('tcGroupsConfig')?.classList.toggle('hidden', format !== 'GROUPS_BRACKET');
        document.getElementById('tcBracketConfig')?.classList.toggle('hidden', format === 'LEAGUE');
    },

    submitCreate: () => {
        const payload = {
            creator: app.myPlayerName,
            icon: document.getElementById('tcIcon')?.value || '🏆',
            name: (document.getElementById('tcName')?.value || '').trim(),
            description: (document.getElementById('tcDesc')?.value || '').trim(),
            isPublicView: document.getElementById('tcVis')?.value === 'public',
            viewWhitelist: document.getElementById('tcVisList')?.value || '',
            isPublicEdit: document.getElementById('tcEdit')?.value === 'public',
            editWhitelist: document.getElementById('tcEditList')?.value || '',
            format: document.getElementById('tcFormat')?.value || 'BRACKET',
            ptsWin: document.getElementById('ptW')?.innerText || '3',
            ptsDraw: document.getElementById('ptD')?.innerText || '1',
            ptsLoss: document.getElementById('ptL')?.innerText || '0',
            layout: document.getElementById('tcBracketLayout')?.value || 'SINGLE',
            thirdPlace: Boolean(document.getElementById('tcThirdPlace')?.checked),
            numGroups: document.getElementById('tcNumGroups')?.value || '2',
            advanceMethod: document.getElementById('tcAdvanceMethod')?.value || 'ORDER',
            playersPerGroup: document.getElementById('tcPlayersPerGroup')?.value || '4',
            participants: document.getElementById('tcParticipants')?.value || ''
        };

        if (!payload.name) return alert("Ponle un nombre al torneo.");
        const parts = [...new Set(payload.participants.split(',').map(p => p.trim()).filter(Boolean))];
        if (parts.length < 3) return alert("Introduce al menos 3 participantes distintos separados por comas.");
        if (payload.format === 'GROUPS_BRACKET') {
            const groupsCount = Number(payload.numGroups) || 2;
            if (parts.length < groupsCount * 2) {
                return alert(`Para ${groupsCount} grupos necesitas al menos ${groupsCount * 2} participantes.`);
            }
        }

        socket.emit('torneos_create', payload);
        document.getElementById('torneosCreateModal')?.classList.add('hidden');
    },

    deleteCurrent: () => {
        const t = app.torneos.currentTournament;
        if (!t) return;
        if (confirm(`¿Eliminar definitivamente el torneo "${t.name}"?`)) {
            socket.emit('torneos_delete', { id: t.id });
            app.torneos.backToLobby();
        }
    },

    backToLobby: () => {
        document.getElementById('torneosViewScreen')?.classList.add('hidden');
        app.torneos.currentTournament = null;
        if (typeof app.showScreen === 'function') {
            app.showScreen('torneosLobby');
        } else {
            document.getElementById('torneosLobby')?.classList.remove('hidden');
        }
    },

    syncViewControls: (t) => {
        const safeUser = (app.myPlayerName || "").trim().toLowerCase();
        app.torneos.isAdminGlobal = ['xarlie', 'administrador m', 'administrador g', 'musero'].includes(safeUser);
        const isCreator = Boolean(safeUser) && safeUser === (t.creator || "").trim().toLowerCase();

        let canEdit = Boolean(t.isPublicEdit) || isCreator || app.torneos.isAdminGlobal;
        if (!canEdit && t.editWhitelist) {
            try {
                const list = JSON.parse(t.editWhitelist).map(x => String(x).trim().toLowerCase());
                if (list.includes(safeUser)) canEdit = true;
            } catch (_) {}
        }

        document.getElementById('tvEditControls')?.classList.toggle('hidden', !canEdit);
        document.getElementById('btnTorneoAdmin')?.classList.toggle('hidden', !(isCreator || app.torneos.isAdminGlobal));

        const isBracket = t.format === 'BRACKET';
        const isGroupsBracket = t.format === 'GROUPS_BRACKET';
        let hasMatchesPlayed = false;
        let isInGroupsPhase = false;

        if (isBracket && t.bracketData) {
            try {
                const b = JSON.parse(t.bracketData);
                hasMatchesPlayed = Array.isArray(b.rounds) && b.rounds.some(r => Array.isArray(r.matches) && r.matches.some(m => m.winner));
            } catch (_) {}
        }
        if (isGroupsBracket && t.bracketData) {
            try {
                const b = JSON.parse(t.bracketData);
                isInGroupsPhase = b.phase === 'GROUPS';
                hasMatchesPlayed = Array.isArray(b.groups) && b.groups.some(g => Array.isArray(g.matches) && g.matches.some(m => m.played === true || m.winner));
            } catch (_) {}
        }

        document.getElementById('btnRandBracket')?.classList.toggle('hidden', !isBracket || hasMatchesPlayed);
        document.getElementById('btnManualBye')?.classList.toggle('hidden', !isBracket || hasMatchesPlayed);
        document.getElementById('btnAdvanceBracket')?.classList.toggle('hidden', !isGroupsBracket || !isInGroupsPhase);
    },

    openTournament: (id) => {
        const t = app.torneos.data.find(x => x.id === id);
        if (!t) return;
        app.torneos.currentTournament = t;

        if (typeof app.showScreen === 'function') {
            app.showScreen('torneosViewScreen');
        } else {
            document.getElementById('torneosLobby')?.classList.add('hidden');
            document.getElementById('torneosViewScreen')?.classList.remove('hidden');
        }

        const settings = JSON.parse(t.settings || "{}");
        const tvIcon = document.getElementById('tvIcon');
        const tvName = document.getElementById('tvName');
        const tvDesc = document.getElementById('tvDesc');
        const tvCreator = document.getElementById('tvCreator');
        const tvFormat = document.getElementById('tvFormat');

        if (tvIcon) tvIcon.innerText = settings.icon || "🏆";
        if (tvName) tvName.innerText = t.name;
        if (tvDesc) tvDesc.innerText = t.description || "Sin descripción.";
        if (tvCreator) tvCreator.innerText = t.creator;
        if (tvFormat) {
            tvFormat.innerText = t.format === 'LEAGUE'
                ? 'Liguilla'
                : t.format === 'GROUPS_BRACKET'
                    ? 'Grupos + Eliminatorias'
                    : 'Eliminatorias';
        }

        app.torneos.syncViewControls(t);
        app.torneos.renderTournamentView(t);
    },

    renderBracketHtml: (bracket, settings) => {
        if (!bracket || !Array.isArray(bracket.rounds)) {
            return '<div class="torneos-empty-box">Error cargando cuadro.</div>';
        }

        const isDouble = settings.layout === 'DOUBLE';

        const renderMatch = (m, label) => {
            const w1 = Boolean(m.winner) && m.winner === m.p1;
            const w2 = Boolean(m.winner) && m.winner === m.p2;
            const p1Class = w1 ? 'is-winner' : (m.winner ? 'is-loser' : '');
            const p2Class = w2 ? 'is-winner' : (m.winner ? 'is-loser' : '');
            const cardClass = m.winner ? 'is-done' : (m.isFinal ? 'is-final' : '');

            const labHTML = label ? `<div class="torneos-match-label">${window.escapeHtml(label)}</div>` : '';
            return `<div class="card torneos-match-card ${cardClass}">
                ${labHTML}
                <div class="torneos-match-slot is-top ${p1Class}">${window.escapeHtml(m.p1 || '???')}</div>
                <div class="torneos-match-slot ${p2Class}">${window.escapeHtml(m.p2 || '???')}</div>
            </div>`;
        };

        let html = `<div class="torneos-bracket-stage">`;

        if (isDouble && bracket.rounds.length > 1) {
            const totalRounds = bracket.rounds.length;
            const leftCols = [];
            const rightCols = [];

            for (let i = 0; i < totalRounds - 1; i++) {
                const matches = bracket.rounds[i].matches || [];
                const half = Math.ceil(matches.length / 2);
                leftCols.push(matches.slice(0, half));
                rightCols.push(matches.slice(half));
            }

            leftCols.forEach((matches) => {
                html += `<div class="torneos-bracket-col is-spread">`;
                matches.forEach(m => { html += renderMatch(m); });
                html += `</div>`;
            });

            html += `<div class="torneos-final-hub">`;
            const finalMatch = bracket.rounds[totalRounds - 1]?.matches?.[0];
            if (finalMatch) {
                html += `<div>${renderMatch(finalMatch, "🏆 GRAN FINAL")}</div>`;
            }
            if (bracket.champion) {
                html += `<div class="torneos-champion-banner">👑 ${window.escapeHtml(bracket.champion)}</div>`;
            }
            if (bracket.thirdPlaceMatch) {
                html += `<div>${renderMatch(bracket.thirdPlaceMatch, "🥉 3er y 4to Puesto")}</div>`;
            }
            html += `</div>`;

            rightCols.reverse().forEach((matches) => {
                html += `<div class="torneos-bracket-col is-spread">`;
                matches.forEach(m => { html += renderMatch(m); });
                html += `</div>`;
            });
        } else {
            bracket.rounds.forEach((round, rIndex) => {
                const roundTitle = round.matches?.[0]?.isFinal ? 'FINAL' : `Ronda ${rIndex + 1}`;
                html += `<div class="torneos-bracket-col">`;
                html += `<h4 class="torneos-round-heading">${window.escapeHtml(roundTitle)}</h4>`;
                (round.matches || []).forEach(m => { html += renderMatch(m); });

                if (rIndex === bracket.rounds.length - 1 && bracket.thirdPlaceMatch) {
                    html += renderMatch(bracket.thirdPlaceMatch, "🥉 3er Puesto");
                }
                html += `</div>`;
            });
            if (bracket.champion) {
                html += `<div class="torneos-champion-col">
                    <div class="torneos-champion-tag">🏆 CAMPEÓN</div>
                    <div class="torneos-champion-name">${window.escapeHtml(bracket.champion)}</div>
                </div>`;
            }
        }

        html += `</div>`;
        return html;
    },

    renderTournamentView: (t) => {
        const container = document.getElementById('tvContentArea');
        if (!container) return;

        if (t.format === 'LEAGUE') {
            const parts = JSON.parse(t.participants || "[]");
            const matches = JSON.parse(t.matches || "[]");
            const config = JSON.parse(t.pointsConfig || "{}");

            const stats = {};
            parts.forEach(p => { stats[p] = { p, pts: 0, w: 0, d: 0, l: 0, pf: 0, pc: 0 }; });

            matches.forEach(m => {
                if (!stats[m.p1] || !stats[m.p2]) return;
                stats[m.p1].pf += m.s1; stats[m.p1].pc += m.s2;
                stats[m.p2].pf += m.s2; stats[m.p2].pc += m.s1;
                if (m.s1 > m.s2) { stats[m.p1].w++; stats[m.p2].l++; stats[m.p1].pts += (config.win ?? 3); stats[m.p2].pts += (config.loss ?? 0); }
                else if (m.s1 < m.s2) { stats[m.p2].w++; stats[m.p1].l++; stats[m.p2].pts += (config.win ?? 3); stats[m.p1].pts += (config.loss ?? 0); }
                else { stats[m.p1].d++; stats[m.p2].d++; stats[m.p1].pts += (config.draw ?? 1); stats[m.p2].pts += (config.draw ?? 1); }
            });

            const sorted = Object.values(stats).sort((a, b) => {
                if (b.pts !== a.pts) return b.pts - a.pts;
                return (b.pf - b.pc) - (a.pf - a.pc);
            });

            let html = `<table class="mus-table torneos-table">
                <tr><th>#</th><th style="text-align:left;">Participante</th><th>PTS</th><th>G</th><th>E</th><th>P</th><th>Dif</th></tr>`;
            sorted.forEach((s, i) => {
                const diff = s.pf - s.pc;
                html += `<tr class="${i === 0 ? 'is-leader' : ''}">
                    <td>${i + 1}</td><td style="text-align:left;">${window.escapeHtml(s.p)}</td>
                    <td style="font-weight:bold;">${s.pts}</td>
                    <td class="torneos-stat-w">${s.w}</td><td class="torneos-stat-d">${s.d}</td>
                    <td class="torneos-stat-l">${s.l}</td><td>${diff > 0 ? '+' + diff : diff}</td>
                </tr>`;
            });
            html += `</table>`;

            if (matches.length > 0) {
                html += `<div class="torneos-history-box"><h4 class="torneos-history-title">Partidos registrados (${matches.length})</h4><div class="torneos-history-list">`;
                matches.slice().reverse().forEach(m => {
                    html += `<div class="torneos-fixture-row"><span>${window.escapeHtml(m.p1)}</span><strong>${Number(m.s1)} - ${Number(m.s2)}</strong><span>${window.escapeHtml(m.p2)}</span></div>`;
                });
                html += `</div></div>`;
            }

            container.innerHTML = html;

        } else if (t.format === 'GROUPS_BRACKET') {
            const bData = JSON.parse(t.bracketData || "{}");
            const settings = JSON.parse(t.settings || "{}");
            if (bData.phase === 'GROUPS') {
                let html = '<div class="torneos-groups-grid">';
                (bData.groups || []).forEach(group => {
                    const players = group.players || [];
                    const matches = group.matches || [];
                    const standings = players.map(p => ({ name: p, pts: 0, w: 0, d: 0, l: 0, pf: 0, pc: 0 }));

                    matches.forEach(m => {
                        if (m.played === false) return;
                        const p1 = standings.find(s => s.name === m.p1);
                        const p2 = standings.find(s => s.name === m.p2);
                        if (p1 && p2) {
                            p1.pf += m.s1; p1.pc += m.s2;
                            p2.pf += m.s2; p2.pc += m.s1;
                            if (m.s1 > m.s2) { p1.w++; p1.pts += 3; p2.l++; }
                            else if (m.s1 < m.s2) { p2.w++; p2.pts += 3; p1.l++; }
                            else { p1.d++; p2.d++; p1.pts += 1; p2.pts += 1; }
                        }
                    });

                    standings.sort((a, b) => b.pts - a.pts || (b.pf - b.pc) - (a.pf - a.pc));

                    html += `<div class="card torneos-group-card">
                        <h3 class="torneos-group-title">${window.escapeHtml(group.id)}</h3>
                        <table class="mus-table torneos-table">
                            <tr><th>#</th><th style="text-align:left;">Jugador</th><th>PTS</th><th>G</th><th>E</th><th>P</th></tr>`;
                    standings.forEach((s, i) => {
                        html += `<tr class="${i < 2 ? 'is-qualifying' : ''}">
                            <td>${i + 1}</td><td style="text-align:left;">${window.escapeHtml(s.name)}</td>
                            <td>${s.pts}</td><td class="torneos-stat-w">${s.w}</td><td class="torneos-stat-d">${s.d}</td><td class="torneos-stat-l">${s.l}</td>
                        </tr>`;
                    });
                    html += `</table>`;

                    if (matches.length > 0) {
                        html += `<div class="torneos-group-fixtures">`;
                        matches.forEach(m => {
                            const score = m.played === false ? 'vs' : `${Number(m.s1)} - ${Number(m.s2)}`;
                            html += `<div class="torneos-fixture-row ${m.played === false ? 'is-pending' : ''}"><span>${window.escapeHtml(m.p1)}</span><strong>${score}</strong><span>${window.escapeHtml(m.p2)}</span></div>`;
                        });
                        html += `</div>`;
                    }
                    html += `</div>`;
                });
                html += '</div>';
                container.innerHTML = html;
            } else {
                container.innerHTML = app.torneos.renderBracketHtml(bData.bracket, settings);
            }
        } else {
            const bracket = JSON.parse(t.bracketData || "{}");
            const settings = JSON.parse(t.settings || "{}");
            container.innerHTML = app.torneos.renderBracketHtml(bracket, settings);
        }
    },

    randomizeBracket: () => {
        if (!app.torneos.currentTournament) return;
        if (confirm("¿Volver a sortear los enfrentamientos al azar?")) {
            socket.emit('torneos_randomize', { id: app.torneos.currentTournament.id });
        }
    },

    openManualByeModal: () => {
        const t = app.torneos.currentTournament;
        if (!t) return;
        const parts = JSON.parse(t.participants || "[]").sort();
        let nextPowerOf2 = 2;
        while (nextPowerOf2 < parts.length) nextPowerOf2 *= 2;
        const numByes = nextPowerOf2 - parts.length;

        if (numByes === 0) return alert("El número de jugadores es par perfecto, no hay repescas.");

        const modal = document.getElementById('torneosByeModal');
        const countEl = document.getElementById('byeCountNum');
        const box = document.getElementById('byeCheckboxes');
        if (!modal || !countEl || !box) return;

        modal.classList.remove('hidden');
        countEl.innerText = numByes;
        modal.dataset.max = numByes;

        box.innerHTML = parts.map(p => `
            <label class="torneos-bye-option">
                <input type="checkbox" class="bye-chk" value="${window.escapeHtml(p)}"> <span>${window.escapeHtml(p)}</span>
            </label>`).join('');
    },

    submitManualByes: () => {
        const modal = document.getElementById('torneosByeModal');
        const max = parseInt(modal?.dataset.max || '0', 10);
        const selected = Array.from(document.querySelectorAll('.bye-chk:checked')).map(c => c.value);
        if (selected.length !== max) return alert(`Debes seleccionar EXACTAMENTE ${max} jugadores.`);

        socket.emit('torneos_setByes', { id: app.torneos.currentTournament.id, byes: selected });
        modal?.classList.add('hidden');
    },

    openAddResultModal: () => {
        const t = app.torneos.currentTournament;
        if (!t) return;
        document.getElementById('torneosResultModal')?.classList.remove('hidden');

        const leagueArea = document.getElementById('trLeagueInputs');
        const bracketArea = document.getElementById('trBracketInputs');
        const bParsed = t.bracketData ? JSON.parse(t.bracketData) : {};

        if (t.format === 'LEAGUE' || (t.format === 'GROUPS_BRACKET' && bParsed.phase === 'GROUPS')) {
            leagueArea?.classList.remove('hidden');
            bracketArea?.classList.add('hidden');
            let parts = JSON.parse(t.participants || "[]").sort();
            if (t.format === 'GROUPS_BRACKET' && Array.isArray(bParsed.groups)) {
                parts = bParsed.groups.flatMap(g => g.players || []).sort();
            }
            const opts = `<option value="">-- Elige --</option>` + parts.map(p => `<option value="${window.escapeHtml(p)}">${window.escapeHtml(p)}</option>`).join('');
            const trP1 = document.getElementById('trP1');
            const trP2 = document.getElementById('trP2');
            if (trP1) trP1.innerHTML = opts;
            if (trP2) trP2.innerHTML = opts;
        } else {
            leagueArea?.classList.add('hidden');
            bracketArea?.classList.remove('hidden');

            const bracket = t.format === 'GROUPS_BRACKET' ? (bParsed.bracket || {}) : bParsed;
            const mSelect = document.getElementById('trMatchSelect');
            const wSelect = document.getElementById('trWinnerSelect');
            if (!mSelect || !wSelect) return;

            const allMatches = [];
            (bracket.rounds || []).forEach((r, rIdx) => {
                (r.matches || []).forEach(m => {
                    if (m.p1 && m.p2 && m.p1 !== '???' && m.p2 !== '???') {
                        allMatches.push({ ...m, label: m.isFinal ? 'Final' : 'R' + (rIdx + 1) });
                    }
                });
            });
            if (bracket.thirdPlaceMatch && bracket.thirdPlaceMatch.p1 !== '???' && bracket.thirdPlaceMatch.p2 !== '???') {
                allMatches.push({ ...bracket.thirdPlaceMatch, label: '3er Puesto' });
            }

            if (allMatches.length === 0) {
                mSelect.innerHTML = `<option value="">-- No hay partidos jugables --</option>`;
                wSelect.innerHTML = ``;
            } else {
                mSelect.innerHTML = `<option value="">-- Elige Partido --</option>` +
                    allMatches.map(m => `<option value="${window.escapeHtml(m.id)}">${window.escapeHtml(m.label)}: ${window.escapeHtml(m.p1)} vs ${window.escapeHtml(m.p2)} ${m.winner ? '(Ya jugado)' : ''}</option>`).join('');

                mSelect.onchange = () => {
                    const match = allMatches.find(m => String(m.id) === mSelect.value);
                    if (match) {
                        wSelect.innerHTML = `<option value="">-- ¿Quién ganó? --</option><option value="${window.escapeHtml(match.p1)}">${window.escapeHtml(match.p1)}</option><option value="${window.escapeHtml(match.p2)}">${window.escapeHtml(match.p2)}</option>`;
                    } else {
                        wSelect.innerHTML = ``;
                    }
                };
            }
        }
    },

    submitResult: () => {
        const t = app.torneos.currentTournament;
        if (!t) return;
        const payload = { tournamentId: t.id, format: t.format };
        const bParsed = t.bracketData ? JSON.parse(t.bracketData) : {};

        if (t.format === 'LEAGUE' || (t.format === 'GROUPS_BRACKET' && bParsed.phase === 'GROUPS')) {
            payload.p1 = document.getElementById('trP1')?.value || '';
            payload.p2 = document.getElementById('trP2')?.value || '';
            payload.s1 = parseInt(document.getElementById('trS1')?.value || '', 10);
            payload.s2 = parseInt(document.getElementById('trS2')?.value || '', 10);
            if (!payload.p1 || !payload.p2 || Number.isNaN(payload.s1) || Number.isNaN(payload.s2)) return alert("Faltan campos.");
            if (payload.p1 === payload.p2) return alert("Equipos iguales.");
        } else {
            payload.matchId = document.getElementById('trMatchSelect')?.value || '';
            payload.winner = document.getElementById('trWinnerSelect')?.value || '';
            if (!payload.matchId || !payload.winner) return alert("Selecciona partido y ganador.");
        }

        socket.emit('torneos_addResult', payload);
        document.getElementById('torneosResultModal')?.classList.add('hidden');
    },

    advanceToBracket: () => {
        if (!app.torneos.currentTournament) return;
        if (confirm("¿Cerrar la fase de grupos y generar el cuadro de eliminatorias?")) {
            socket.emit('torneos_advanceToBracket', { id: app.torneos.currentTournament.id });
        }
    }
};

socket.on('torneos_data', (data) => {
    app.torneos.data = Array.isArray(data) ? data : [];
    const listArea = document.getElementById('torneosListArea');
    const lobbyEl = document.getElementById('torneosLobby');
    if (listArea && lobbyEl && !lobbyEl.classList.contains('hidden')) {
        if (app.torneos.data.length === 0) {
            listArea.innerHTML = `<p class="torneos-empty-box">No hay torneos activos ahora mismo.</p>`;
        } else {
            listArea.innerHTML = app.torneos.data.map(t => {
                const s = JSON.parse(t.settings || "{}");
                const formatLabel = t.format === 'LEAGUE'
                    ? 'Liguilla'
                    : t.format === 'GROUPS_BRACKET'
                        ? 'Grupos + Eliminatorias'
                        : 'Eliminatorias';
                return `<div class="card torneos-list-card" data-tournament-id="${window.escapeHtml(t.id)}" role="button" tabindex="0">
                    <div class="torneos-list-icon">${window.escapeHtml(s.icon || '🏆')}</div>
                    <div class="torneos-list-body">
                        <h3 class="torneos-list-title">${window.escapeHtml(t.name)}</h3>
                        <p class="torneos-list-meta">${formatLabel} | <span class="torneos-list-creator">${window.escapeHtml(t.creator)}</span></p>
                    </div>
                    <div class="torneos-list-arrow">➡</div>
                </div>`;
            }).join('');
            listArea.querySelectorAll('[data-tournament-id]').forEach(card => {
                const open = () => app.torneos.openTournament(card.dataset.tournamentId);
                card.addEventListener('click', open);
                card.addEventListener('keydown', event => {
                    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
                });
            });
        }
    }
    const viewScreen = document.getElementById('torneosViewScreen');
    if (app.torneos.currentTournament && viewScreen && !viewScreen.classList.contains('hidden')) {
        const updated = app.torneos.data.find(x => x.id === app.torneos.currentTournament.id);
        if (updated) {
            app.torneos.currentTournament = updated;
            app.torneos.syncViewControls(updated);
            app.torneos.renderTournamentView(updated);
        } else {
            alert("Este torneo ha sido eliminado.");
            app.torneos.backToLobby();
        }
    }
});
