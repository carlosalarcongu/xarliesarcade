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
        socket.emit('torneos_checkPremium', app.myPlayerName, (quota) => {
            const info = quota && typeof quota === 'object' ? quota : { allowed: Boolean(quota) };
            app.torneos.catalog = info.catalog || app.torneos.catalog;
            app.torneos.maxIterations = info.maxIterations || 12;
            app.torneos.showQuota(info);
            if (!info.allowed) {
                return alert(info.limit
                    ? `🔒 Con el rango ${info.rankLabel} puedes crear ${info.limit} torneo${info.limit === 1 ? '' : 's'} al día y hoy ya no te quedan. Mañana podrás crear más.`
                    : "🔒 Solo los usuarios registrados pueden crear torneos.");
            }
            document.getElementById('torneosCreateModal')?.classList.remove('hidden');
            const list = document.getElementById('tcGamesList');
            if (list && !list.children.length) app.torneos.addGameRow();
            app.torneos.toggleWhitelists();
            app.torneos.toggleFormatOptions();
            app.torneos.onModeChange();
            app.torneos.updatePrizePreview();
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
            participants: document.getElementById('tcParticipants')?.value || '',
            mode: document.getElementById('tcMode')?.value === 'TIMED' ? 'TIMED' : 'MANUAL',
            games: app.torneos.readGames(),
            prizeTotal: Math.max(0, Math.min(100, parseInt(document.getElementById('tcPrizeTotal')?.value || '0', 10) || 0)),
            prizeSplit: document.getElementById('tcPrizeSplit')?.value || 'TOP1'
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

        if (payload.mode === 'TIMED' && !payload.games.length) return alert("Añade al menos una prueba de Sudoku, Wordle o Contexto.");

        socket.emit('torneos_create', payload, (res) => {
            if (!res || !res.success) return alert('⚠️ ' + (res?.error || 'No se pudo crear el torneo.'));
            document.getElementById('torneosCreateModal')?.classList.add('hidden');
            if (res.left !== null && res.left !== undefined) {
                app.torneos.showQuota({ allowed: res.left > 0, left: res.left, limit: app.torneos.lastQuota?.limit });
            }
        });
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
        app.torneos.isAdminGlobal = ['xarlie'].includes(safeUser);
        const isCreator = Boolean(safeUser) && safeUser === (t.creator || "").trim().toLowerCase();

        let canEdit = Boolean(t.isPublicEdit) || isCreator || app.torneos.isAdminGlobal;
        if (!canEdit && t.editWhitelist) {
            try {
                const list = JSON.parse(t.editWhitelist).map(x => String(x).trim().toLowerCase());
                if (list.includes(safeUser)) canEdit = true;
            } catch (_) {}
        }

        const isManager = isCreator || app.torneos.isAdminGlobal;
        const finished = t.status === 'FINISHED';
        const timed = t.mode === 'TIMED';
        document.getElementById('tvEditControls')?.classList.toggle('hidden', !canEdit || finished);
        document.getElementById('btnTorneoAdmin')?.classList.toggle('hidden', !isManager);
        document.getElementById('btnTorneoFinish')?.classList.toggle('hidden', !isManager || finished);
        document.getElementById('btnTorneoFormat')?.classList.toggle('hidden', !isManager || finished || app.torneos.hasResults(t));
        const resultBtn = document.getElementById('btnTorneoResult');
        if (resultBtn) {
            // Contrarreloj: el servidor anota; el organizador solo resuelve empates en el cuadro.
            const bracketPhase = t.format === 'BRACKET' || (t.format === 'GROUPS_BRACKET' && (() => { try { return JSON.parse(t.bracketData).phase === 'BRACKET'; } catch (_) { return false; } })());
            resultBtn.classList.toggle('hidden', timed && !(isManager && bracketPhase));
            resultBtn.innerText = timed ? '⚖️ Resolver empate / abandono' : '🖊️ Anotar/Editar Resultado';
        }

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
        app.torneos.renderView(t);
    },

    renderView: (t) => {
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

        const program = app.torneos.programText(t);
        const tvProgram = document.getElementById('tvProgram');
        if (tvProgram) {
            tvProgram.innerText = program
                ? `${t.mode === 'TIMED' ? '⏱️ Contrarreloj' : '🎮 Programa'}: ${program}`
                : '';
        }
        const tvPrize = document.getElementById('tvPrize');
        const prize = t.prizeInfo || {};
        if (tvPrize) {
            tvPrize.classList.toggle('hidden', !prize.total);
            tvPrize.innerText = prize.total
                ? '🪙 Premio: ' + prize.amounts.map((a, i) => `${['🥇', '🥈', '🥉'][i]} ${a} &`).join('  ·  ')
                : '';
        }

        app.torneos.syncViewControls(t);
        app.torneos.renderTournamentView(t);
        app.torneos.renderPrizeResult(t);
        app.torneos.refreshTimedPanel(t);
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
        app.torneos.renderTournamentBody(t);
        const container = document.getElementById('tvContentArea');
        if (container && t.mode === 'TIMED') container.insertAdjacentHTML('beforeend', app.torneos.timesTableHtml(t));
    },

    renderTournamentBody: (t) => {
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

        socket.emit('torneos_addResult', payload, (res) => {
            if (res && res.success === false) alert('⚠️ ' + (res.error || 'No se pudo guardar.'));
        });
        document.getElementById('torneosResultModal')?.classList.add('hidden');
    },

    advanceToBracket: () => {
        if (!app.torneos.currentTournament) return;
        if (confirm("¿Cerrar la fase de grupos y generar el cuadro de eliminatorias?")) {
            socket.emit('torneos_advanceToBracket', { id: app.torneos.currentTournament.id });
        }
    }
};

// --- Programa de juegos, premio, contrarreloj, formato y PDF (dic 2026) ---
Object.assign(app.torneos, {
    catalog: null,
    lastQuota: null,
    challenge: null,
    challengeTimer: null,

    gameLabels: () => {
        const labels = {};
        const cat = app.torneos.catalog || {};
        (cat.timed || []).forEach(g => { labels[g.key] = `${g.icon || ''} ${g.label}`.trim(); });
        (cat.manual || []).forEach(g => { labels[g.key] = g.label; });
        return labels;
    },

    showQuota: (info) => {
        app.torneos.lastQuota = info || null;
        let text = '';
        if (info && info.limit === null && info.allowed) text = 'Sin límite diario de torneos.';
        else if (info && info.limit) text = `Hoy te quedan ${Number(info.left) || 0} de ${Number(info.limit)} torneo${info.limit === 1 ? '' : 's'}.`;
        ['tcQuota', 'torneosQuotaLine'].forEach(id => { const el = document.getElementById(id); if (el) el.innerText = text; });
    },

    onModeChange: () => {
        const timed = document.getElementById('tcMode')?.value === 'TIMED';
        const hint = document.getElementById('tcModeHint');
        if (hint) {
            hint.innerText = timed
                ? 'Cada ronda tiene retos aleatorios iguales para todos. Gana cada prueba quien la resuelve en menos tiempo; el servidor anota los resultados. Estas partidas no dan xarcoins: solo el premio.'
                : 'Los partidos se juegan en las salas del Arcade y el resultado lo anota el organizador o los editores.';
        }
        const partsHint = document.getElementById('tcParticipantsHint');
        if (partsHint) {
            partsHint.innerText = timed
                ? 'Nombres de usuario registrados, separados por comas (cada uno juega con su cuenta).'
                : 'Separados por comas. (Mínimo 3, o 4 para fase de grupos). Con premio, deben ser usuarios registrados.';
        }
        document.querySelectorAll('#tcGamesList .torneos-game-row select').forEach(select => app.torneos.fillGameSelect(select, timed));
    },

    fillGameSelect: (select, timed) => {
        const cat = app.torneos.catalog || { timed: [], manual: [] };
        const options = timed ? (cat.timed || []) : (cat.manual || []);
        const current = select.value;
        select.innerHTML = options.map(g => `<option value="${window.escapeHtml(g.key)}">${window.escapeHtml(((g.icon || '') + ' ' + g.label).trim())}</option>`).join('');
        if (options.some(g => g.key === current)) select.value = current;
    },

    addGameRow: () => {
        const list = document.getElementById('tcGamesList');
        if (!list) return;
        const total = app.torneos.readGames().reduce((sum, g) => sum + g.count, 0);
        if (total >= (app.torneos.maxIterations || 12)) return alert('Máximo 12 iteraciones por enfrentamiento.');
        const row = document.createElement('div');
        row.className = 'torneos-game-row';
        row.innerHTML = `<select class="torneos-compact-select" aria-label="Juego"></select>
            <label class="torneos-game-count">×<input type="number" min="1" max="12" value="1" aria-label="Veces"></label>
            <button type="button" class="kick-btn torneos-game-remove" aria-label="Quitar juego">✖</button>`;
        row.querySelector('button').addEventListener('click', () => row.remove());
        list.appendChild(row);
        app.torneos.fillGameSelect(row.querySelector('select'), document.getElementById('tcMode')?.value === 'TIMED');
    },

    readGames: () => Array.from(document.querySelectorAll('#tcGamesList .torneos-game-row')).map(row => ({
        game: row.querySelector('select')?.value || '',
        count: Math.max(1, Math.min(12, parseInt(row.querySelector('input')?.value || '1', 10) || 1))
    })).filter(g => g.game),

    updatePrizePreview: () => {
        const total = Math.max(0, Math.min(100, parseInt(document.getElementById('tcPrizeTotal')?.value || '0', 10) || 0));
        const split = document.getElementById('tcPrizeSplit')?.value || 'TOP1';
        const shares = { TOP1: [1], TOP2: [0.6, 0.4], TOP3: [0.5, 0.3, 0.2] }[split] || [1];
        const amounts = shares.map(sh => Math.floor(total * sh));
        amounts[0] += total - amounts.reduce((a, b) => a + b, 0);
        const el = document.getElementById('tcPrizePreview');
        if (el) {
            el.innerText = total
                ? 'Reparto: ' + amounts.map((a, i) => `${['🥇', '🥈', '🥉'][i]} ${a} &`).join('  ·  ') +
                  '. Se paga al cerrar el torneo, solo a cuentas registradas.' +
                  (split === 'TOP3' ? ' En eliminatorias se añade el partido por el 3.er puesto.' : '')
                : 'Sin premio.';
        }
    },

    programText: (t) => {
        let games = [];
        try { games = JSON.parse(t.games || '[]'); } catch (_) {}
        const labels = app.torneos.gameLabels();
        const fallback = { sudoku: '🔢 Sudoku', wordle: '🟩 Wordle', contexto: '🧠 Contexto' };
        return games.map(g => `${labels[g.game] || fallback[g.game] || g.game} ×${Number(g.count) || 1}`).join(' + ');
    },

    hasResults: (t) => {
        try {
            if (JSON.parse(t.matches || '[]').length) return true;
            const b = JSON.parse(t.bracketData || '{}');
            if (t.format === 'BRACKET' && (b.rounds || []).some(r => (r.matches || []).some(m => m.winner))) return true;
            if (t.format === 'GROUPS_BRACKET' && (b.phase !== 'GROUPS' || (b.groups || []).some(g => (g.matches || []).some(m => m.played)))) return true;
        } catch (_) {}
        return Object.keys(t.timedResults || {}).length > 0;
    },

    formatMs: (ms) => {
        if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return '—';
        const total = Math.floor(Number(ms) / 1000);
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const sec = total % 60;
        return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
    },

    roundName: (key) => key === 'L' ? 'Liguilla' : key === 'G' ? 'Fase de grupos' : `Ronda ${String(key).slice(1)}`,

    // Tiempos de cada prueba por ronda (contrarreloj).
    timesTableHtml: (t) => {
        const results = t.timedResults || {};
        const byRound = {};
        Object.entries(results).forEach(([key, run]) => {
            const [round, leg, player] = key.split('|');
            byRound[round] = byRound[round] || {};
            byRound[round][player] = byRound[round][player] || {};
            byRound[round][player][leg] = run;
        });
        let legs = [];
        try { legs = JSON.parse(t.games || '[]').flatMap(g => Array(Number(g.count) || 1).fill(g.game)); } catch (_) {}
        const icons = { sudoku: '🔢', wordle: '🟩', contexto: '🧠' };
        const rounds = Object.keys(byRound).sort();
        if (!rounds.length) return '<div class="torneos-history-box"><h4 class="torneos-history-title">⏱️ Tiempos</h4><p class="torneos-modal-hint">Todavía nadie ha empezado sus pruebas.</p></div>';
        let html = '<div class="torneos-history-box"><h4 class="torneos-history-title">⏱️ Tiempos por prueba</h4>';
        rounds.forEach(round => {
            html += `<h5 class="torneos-times-round">${window.escapeHtml(app.torneos.roundName(round))}</h5><div class="torneos-times-scroll"><table class="mus-table torneos-table torneos-times-table"><tr><th style="text-align:left;">Jugador</th>`;
            legs.forEach((game, i) => { html += `<th>${icons[game] || ''} ${i + 1}</th>`; });
            html += '<th>Total</th></tr>';
            Object.entries(byRound[round]).forEach(([player, runs]) => {
                let total = 0;
                let solved = 0;
                html += `<tr><td style="text-align:left;">${window.escapeHtml(player)}</td>`;
                legs.forEach((_, i) => {
                    const run = runs[i];
                    let cell = '·';
                    if (run?.status === 'solved') { cell = app.torneos.formatMs(run.ms); total += Number(run.ms) || 0; solved++; }
                    else if (run?.status === 'failed') cell = '❌';
                    else if (run?.status === 'playing') cell = '⏳';
                    html += `<td>${cell}</td>`;
                });
                html += `<td><strong>${solved}</strong> · ${app.torneos.formatMs(total)}</td></tr>`;
            });
            html += '</table></div>';
        });
        return html + '</div>';
    },

    renderPrizeResult: (t) => {
        const box = document.getElementById('tvPrizeResult');
        if (!box) return;
        let state = null;
        try { state = JSON.parse(t.prizeState || 'null'); } catch (_) {}
        if (t.status !== 'FINISHED') { box.classList.add('hidden'); box.innerHTML = ''; return; }
        box.classList.remove('hidden');
        const awards = state?.awards || [];
        const podium = state?.podium || [];
        const medals = ['🥇', '🥈', '🥉'];
        box.innerHTML = `<div class="torneos-prize-title">🏁 Torneo cerrado</div>` + (awards.length
            ? awards.map(a => `<div>${medals[a.place - 1] || a.place + '.º'} ${window.escapeHtml(a.name)} ${a.paid ? `<strong>+${Number(a.points)} &amp;</strong>` : '<em>(sin cuenta: no cobra)</em>'}</div>`).join('')
            : podium.filter(Boolean).map((name, i) => `<div>${medals[i] || ''} ${window.escapeHtml(name)}</div>`).join(''));
    },

    refreshTimedPanel: (t) => {
        const panel = document.getElementById('tvTimedPanel');
        if (!panel) return;
        if (!t || t.mode !== 'TIMED' || t.status === 'FINISHED' || !app.myPlayerName) {
            panel.classList.add('hidden');
            panel.innerHTML = '';
            return;
        }
        socket.emit('torneos_challengeList', { id: t.id }, (res) => {
            if (app.torneos.currentTournament?.id !== t.id) return;
            if (!res || !res.success) {
                const isParticipant = (() => {
                    try { return JSON.parse(t.participants || '[]').some(p => String(p).toLowerCase() === String(app.myPlayerName).toLowerCase()); } catch (_) { return false; }
                })();
                panel.classList.toggle('hidden', !isParticipant);
                panel.innerHTML = isParticipant ? `<p class="torneos-modal-hint">⏳ ${window.escapeHtml(res?.error || 'Sin pruebas pendientes.')}</p>` : '';
                return;
            }
            panel.classList.remove('hidden');
            const statusText = { new: '▶ Empezar', playing: '⏳ Continuar', solved: '✅', failed: '❌' };
            panel.innerHTML = `<h3 class="torneos-timed-title">⏱️ Tus pruebas · ${window.escapeHtml(res.roundLabel)}${res.opponent ? ` <span class="torneos-timed-vs">vs ${window.escapeHtml(res.opponent)}</span>` : ''}</h3>
                <p class="torneos-modal-hint">El crono empieza al abrir cada prueba y no se para si la cierras. Retos iguales para todos en esta ronda.</p>
                <div class="torneos-timed-legs">` + res.legs.map(leg => {
                    const done = leg.status === 'solved' || leg.status === 'failed';
                    const time = leg.status === 'solved' ? ` ${app.torneos.formatMs(leg.ms)}` : '';
                    return `<button type="button" class="torneos-leg-btn is-${window.escapeHtml(leg.status)}" data-leg="${Number(leg.leg)}" ${done ? 'disabled' : ''}>
                        <span class="torneos-leg-num">${Number(leg.leg) + 1}</span> ${window.escapeHtml(leg.label)}
                        <span class="torneos-leg-state">${statusText[leg.status] || ''}${time}</span></button>`;
                }).join('') + '</div>';
            panel.querySelectorAll('[data-leg]').forEach(btn => btn.addEventListener('click', () => app.torneos.openChallenge(Number(btn.dataset.leg))));
        });
    },

    // --- Ventana de prueba -------------------------------------------------
    openChallenge: (leg) => {
        const t = app.torneos.currentTournament;
        if (!t) return;
        if (!confirm('⏱️ El crono empieza al abrir la prueba y no se detiene aunque la cierres. ¿Empezar?')) return;
        socket.emit('torneos_challengeOpen', { id: t.id, leg }, (res) => {
            if (!res || !res.success) return alert('⚠️ ' + (res?.error || 'No se pudo abrir la prueba.'));
            app.torneos.challenge = { id: t.id, leg, label: res.label, view: res.view, openedAt: Date.now() };
            document.getElementById('torneosChallengeModal')?.classList.remove('hidden');
            app.torneos.renderChallenge('');
            clearInterval(app.torneos.challengeTimer);
            app.torneos.challengeTimer = setInterval(app.torneos.tickChallenge, 500);
        });
    },

    tickChallenge: () => {
        const c = app.torneos.challenge;
        const el = document.getElementById('tchTimer');
        if (!c || !el) return;
        const ms = c.view.status === 'playing' ? c.view.elapsed + (Date.now() - c.openedAt) : (c.view.ms ?? c.view.elapsed);
        el.innerText = app.torneos.formatMs(ms);
    },

    closeChallenge: () => {
        const c = app.torneos.challenge;
        if (c && c.view.game === 'sudoku' && c.view.status === 'playing') {
            socket.emit('torneos_challengeAction', { id: c.id, leg: c.leg, type: 'save', board: app.torneos.readSudokuBoard() }, () => {});
        }
        clearInterval(app.torneos.challengeTimer);
        app.torneos.challenge = null;
        document.getElementById('torneosChallengeModal')?.classList.add('hidden');
        if (app.torneos.currentTournament) app.torneos.refreshTimedPanel(app.torneos.currentTournament);
    },

    giveUpChallenge: () => {
        const c = app.torneos.challenge;
        if (!c || c.view.status !== 'playing') return;
        if (!confirm('¿Rendirte en esta prueba? Contará como no resuelta.')) return;
        app.torneos.sendChallenge({ type: 'giveUp' });
    },

    sendChallenge: (extra) => {
        const c = app.torneos.challenge;
        if (!c) return;
        socket.emit('torneos_challengeAction', { id: c.id, leg: c.leg, ...extra }, (res) => {
            if (!app.torneos.challenge || app.torneos.challenge !== c) return;
            if (!res || !res.success) return app.torneos.renderChallenge('⚠️ ' + (res?.error || 'Error.'), true);
            c.view = res.view;
            c.openedAt = Date.now();
            let msg = res.message || '';
            if (res.view.status === 'solved') msg = `🎉 ¡Resuelto en ${app.torneos.formatMs(res.view.ms)}!`;
            if (res.view.status === 'failed') msg = '❌ Prueba no resuelta.';
            app.torneos.renderChallenge(msg);
        });
    },

    readSudokuBoard: () => {
        const cells = Array.from(document.querySelectorAll('#tchBody .tch-sudoku input'));
        if (cells.length !== 81) return app.torneos.challenge?.view?.board || '';
        return cells.map(input => /^[1-9]$/.test(input.value) ? input.value : '0').join('');
    },

    renderChallenge: (message, keepBody) => {
        const c = app.torneos.challenge;
        const body = document.getElementById('tchBody');
        const msg = document.getElementById('tchMsg');
        const title = document.getElementById('tchTitle');
        if (!c || !body) return;
        const v = c.view;
        if (title) title.innerText = `Prueba ${c.leg + 1}: ${c.label}`;
        if (msg) msg.innerText = message || '';
        document.getElementById('tchGiveUp')?.classList.toggle('hidden', v.status !== 'playing');
        app.torneos.tickChallenge();
        if (keepBody) return;
        const playing = v.status === 'playing';

        if (v.game === 'sudoku') {
            const board = (playing ? v.board : (v.solution || v.board)) || '';
            let html = '<div class="tch-sudoku">';
            for (let i = 0; i < 81; i++) {
                const fixed = v.puzzle[i] !== '0';
                const val = board[i] && board[i] !== '0' ? board[i] : '';
                const cls = `${fixed ? 'is-fixed' : ''} ${(i % 9) % 3 === 2 && i % 9 !== 8 ? 'br' : ''} ${Math.floor(i / 9) % 3 === 2 && i < 72 ? 'bb' : ''}`;
                html += `<input class="${cls}" inputmode="numeric" maxlength="1" value="${val}" ${fixed || !playing ? 'readonly' : ''} aria-label="Casilla ${i + 1}">`;
            }
            html += '</div>';
            if (playing) html += '<button type="button" class="main-btn tch-action-btn" id="tchCheck">✔ Comprobar</button>';
            body.innerHTML = html;
            body.querySelectorAll('.tch-sudoku input:not([readonly])').forEach(input => {
                input.addEventListener('input', () => { input.value = input.value.replace(/[^1-9]/g, '').slice(-1); });
            });
            body.querySelector('#tchCheck')?.addEventListener('click', () => app.torneos.sendChallenge({ type: 'check', board: app.torneos.readSudokuBoard() }));
            return;
        }

        if (v.game === 'wordle') {
            let html = '<div class="tch-wordle">';
            for (let row = 0; row < (v.maxAttempts || 6); row++) {
                const guess = v.guesses[row];
                html += '<div class="tch-wordle-row">';
                for (let i = 0; i < 5; i++) {
                    const letter = guess ? guess.word[i] : '';
                    const state = guess ? guess.pattern[i] : '';
                    html += `<span class="tch-tile is-${state || 'empty'}">${window.escapeHtml((letter || '').toUpperCase())}</span>`;
                }
                html += '</div>';
            }
            html += '</div>';
            if (!playing && v.answer) html += `<p class="torneos-modal-hint">La palabra era <strong>${window.escapeHtml(String(v.answer).toUpperCase())}</strong>.</p>`;
            if (playing) html += '<form class="tch-input-row" id="tchForm"><input id="tchWord" maxlength="5" autocomplete="off" placeholder="Palabra de 5 letras" aria-label="Palabra"><button type="submit" class="main-btn">Enviar</button></form>';
            body.innerHTML = html;
        } else if (v.game === 'contexto') {
            const sorted = [...(v.guesses || [])].sort((a, b) => a.distance - b.distance);
            const last = (v.guesses || [])[v.guesses.length - 1];
            let html = `<p class="torneos-modal-hint">Contexto #${Number(v.contextoId)} · ${v.guesses.length} intentos</p>`;
            if (playing) html += '<form class="tch-input-row" id="tchForm"><input id="tchWord" maxlength="40" autocomplete="off" placeholder="Escribe una palabra" aria-label="Palabra"><button type="submit" class="main-btn">Probar</button></form>';
            if (last) html += `<div class="tch-ctx-last">Última: <strong>${window.escapeHtml(last.word)}</strong> → ${Number(last.distance) + 1}</div>`;
            html += '<div class="tch-ctx-list">' + sorted.slice(0, 60).map(g => {
                const d = Number(g.distance);
                const cls = d === 0 ? 'is-win' : d < 300 ? 'is-hot' : d < 1500 ? 'is-warm' : 'is-cold';
                const width = Math.max(4, 100 - Math.min(100, Math.log10(d + 1) * 25));
                return `<div class="tch-ctx-row ${cls}"><span class="tch-ctx-bar" style="width:${width}%"></span><span>${window.escapeHtml(g.word)}</span><span>${d + 1}</span></div>`;
            }).join('') + '</div>';
            body.innerHTML = html;
        }
        const form = body.querySelector('#tchForm');
        if (form) {
            form.addEventListener('submit', (event) => {
                event.preventDefault();
                const input = body.querySelector('#tchWord');
                const word = (input?.value || '').trim();
                if (!word) return;
                if (input) input.value = '';
                app.torneos.sendChallenge({ type: 'guess', word });
            });
            body.querySelector('#tchWord')?.focus();
        }
    },

    // --- Formato, cierre y PDF ---------------------------------------------------
    openFormatModal: () => {
        const t = app.torneos.currentTournament;
        if (!t) return;
        const settings = (() => { try { return JSON.parse(t.settings || '{}'); } catch (_) { return {}; } })();
        const fmt = document.getElementById('tfFormat');
        if (fmt) fmt.value = t.format;
        const groups = document.getElementById('tfNumGroups');
        if (groups) groups.value = String(settings.numGroups || 2);
        const third = document.getElementById('tfThirdPlace');
        if (third) third.checked = Boolean(settings.thirdPlace);
        app.torneos.toggleFormatModalOptions();
        document.getElementById('torneosFormatModal')?.classList.remove('hidden');
    },

    toggleFormatModalOptions: () => {
        const format = document.getElementById('tfFormat')?.value || 'BRACKET';
        document.getElementById('tfGroupsRow')?.classList.toggle('hidden', format !== 'GROUPS_BRACKET');
        document.getElementById('tfBracketRow')?.classList.toggle('hidden', format === 'LEAGUE');
    },

    submitFormat: () => {
        const t = app.torneos.currentTournament;
        if (!t) return;
        const settings = (() => { try { return JSON.parse(t.settings || '{}'); } catch (_) { return {}; } })();
        const payload = {
            id: t.id,
            format: document.getElementById('tfFormat')?.value || 'BRACKET',
            numGroups: document.getElementById('tfNumGroups')?.value || '2',
            thirdPlace: Boolean(document.getElementById('tfThirdPlace')?.checked),
            layout: settings.layout || 'SINGLE',
            advanceMethod: settings.advanceMethod || 'ORDER',
            icon: settings.icon || '🏆'
        };
        socket.emit('torneos_setFormat', payload, (res) => {
            if (!res || !res.success) return alert('⚠️ ' + (res?.error || 'No se pudo cambiar el formato.'));
            document.getElementById('torneosFormatModal')?.classList.add('hidden');
        });
    },

    finishCurrent: () => {
        const t = app.torneos.currentTournament;
        if (!t) return;
        const prize = t.prizeInfo || {};
        const text = prize.total
            ? `¿Cerrar el torneo y repartir ${prize.total} xarcoins entre el podio? No se puede deshacer.`
            : '¿Cerrar el torneo? Ya no se podrán anotar resultados.';
        if (!confirm(text)) return;
        socket.emit('torneos_finish', { id: t.id }, (res) => {
            if (!res || !res.success) return alert('⚠️ ' + (res?.error || 'No se pudo cerrar.'));
            const paid = (res.awards || []).filter(a => a.paid);
            alert(paid.length
                ? '🏁 Torneo cerrado. Premios: ' + paid.map(a => `${a.place}.º ${a.name} +${a.points} &`).join(', ')
                : '🏁 Torneo cerrado.');
        });
    },

    downloadPdf: () => {
        const t = app.torneos.currentTournament;
        if (!t) return;
        socket.emit('torneos_pdf', { id: t.id }, (res) => {
            if (!res || !res.success) return alert('⚠️ ' + (res?.error || 'No se pudo generar el PDF.'));
            const bytes = Uint8Array.from(atob(res.data), ch => ch.charCodeAt(0));
            const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = res.fileName || 'torneo.pdf';
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
        });
    }
});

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
                        <p class="torneos-list-badges">${t.mode === 'TIMED' ? '<span class="torneos-badge is-timed">⏱️ Contrarreloj</span>' : ''}${t.prizeInfo?.total ? `<span class="torneos-badge is-prize">🪙 ${Number(t.prizeInfo.total)} &amp;</span>` : ''}${t.status === 'FINISHED' ? '<span class="torneos-badge is-done">✅ Cerrado</span>' : ''}</p>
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
            app.torneos.renderView(updated);
        } else {
            alert("Este torneo ha sido eliminado.");
            app.torneos.backToLobby();
        }
    }
});
