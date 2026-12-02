app.contexto = {
    currentGameId: null,
    guesses: [],

    generateContextoHTML: (g) => {
        let colorClass = 'ctx-red';
        if (g.distance === 0) colorClass = 'ctx-win';
        else if (g.distance <= 300) colorClass = 'ctx-green';
        else if (g.distance <= 3000) colorClass = 'ctx-orange';

        const firstBonusBadge = g.firstDailyBonus
            ? `<span style="font-size:0.68em; background:#facc15; color:#0f172a; padding:2px 6px; border-radius:999px; margin-left:6px; font-weight:900;">1.º +20</span>`
            : '';
        const ptsDisplay = (g.points > 0) ? `<span style="font-size:0.7em; color:#fff; margin-left:5px;">+${g.points}pts</span>` : '';

        return `
            <div class="contexto-item ${colorClass}" style="display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; border-radius: 8px; font-weight: bold; box-shadow: 0 4px 6px rgba(0,0,0,0.3); min-width: 0;">
                <div style="text-align:left; min-width:0; overflow:hidden; text-overflow:ellipsis;">
                    <span class="ctx-word">${window.escapeHtml(g.word)}</span>
                    ${ptsDisplay}
                    ${firstBonusBadge}
                </div>
                <span class="ctx-dist" style="flex-shrink:0; margin-left:8px;">#${g.distance}</span>
            </div>
        `;
    },

    init: () => {
        const now = new Date();
        const refDate = new Date('2026-02-11T00:00:00');
        const refId = 992;

        const diffTime = now - refDate;
        const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
        const todayId = refId + diffDays;

        app.contexto.currentGameId = todayId;

        document.getElementById('ctxGameId').value = todayId;
        app.contexto.guesses = [];
        document.getElementById('contextoList').innerHTML = "";
        const latestDiv = document.getElementById('contextoLatestGuess');
        if (latestDiv) latestDiv.innerHTML = "";
        document.getElementById('contextoWinner').classList.add('hidden');
    },

    stepGameId: (delta) => {
        const inp = document.getElementById('ctxGameId');
        if (!inp) return;
        const current = parseInt(inp.value, 10) || app.contexto.currentGameId || 1;
        const nextVal = Math.max(1, current + Number(delta || 0));
        inp.value = nextVal;
        app.contexto.changeGameId();
    },

    changeGameId: () => {
        const val = document.getElementById('ctxGameId').value;
        if (val && parseInt(val, 10) > 0) {
            app.contexto.currentGameId = parseInt(val, 10);
            app.contexto.guesses = [];
            document.getElementById('contextoList').innerHTML = "";
            const latestDiv = document.getElementById('contextoLatestGuess');
            if (latestDiv) latestDiv.innerHTML = "";
            document.getElementById('contextoWinner').classList.add('hidden');
        }
    },

    submit: () => {
        const inp = document.getElementById('contextoInput');
        const word = inp.value.trim();

        if(!word) return;
        if(!app.contexto.currentGameId) return alert("Error: No hay ID de juego definido.");

        inp.value = "Pensando...";
        inp.disabled = true;

        socket.emit('contexto_action', {
            type: 'guess',
            word: word,
            gameId: app.contexto.currentGameId,
            playerName: app.myPlayerName || "Anónimo"
        });
    },

    showRanking: () => {
        socket.emit('contexto_action', { type: 'getRanking' });
        document.getElementById('contextoRankingModal').classList.remove('hidden');
    },

    closeRanking: () => {
        document.getElementById('contextoRankingModal').classList.add('hidden');
    },

    resetRanking: () => {
        if(confirm("¿Borrar ranking semanal?")) socket.emit('contexto_action', { type: 'resetRanking' });
    }
};

socket.on('contexto_result', (data) => {
    const inp = document.getElementById('contextoInput');
    inp.value = "";
    inp.disabled = false;
    inp.focus();

    if (app.contexto.guesses.find(g => g.word === data.word)) return;

    app.contexto.guesses.push(data);

    const latestContainer = document.getElementById('contextoLatestGuess');
    if (latestContainer) {
        latestContainer.innerHTML = app.contexto.generateContextoHTML(data);
    }

    const list = document.getElementById('contextoList');
    const previousGuesses = app.contexto.guesses.filter(g => g.word !== data.word);
    previousGuesses.sort((a, b) => a.distance - b.distance);
    list.innerHTML = previousGuesses.map(g => app.contexto.generateContextoHTML(g)).join('');

    if (data.win) {
        const winDiv = document.getElementById('contextoWinner');
        winDiv.classList.remove('hidden');
        const bonusTxt = data.firstDailyBonus ? ' · ¡1.º del día (+20 pts extra)!' : '';
        winDiv.innerText = `¡ENCONTRADO! (+${data.points} pts${bonusTxt})`;
        document.getElementById('revealSound').play().catch(()=>{});
    }
});

socket.on('errorMsg', (msg) => {
    alert(msg);
    const inp = document.getElementById('contextoInput');
    inp.value = "";
    inp.disabled = false;
    inp.focus();
});

socket.on('contextoRankingData', (list) => {
    const container = document.getElementById('contextoRankingList');
    if (!container || !Array.isArray(list)) return;
    container.replaceChildren();
    list.forEach((player, index) => {
        const row = document.createElement('div');
        row.style.cssText = `display:flex;justify-content:space-between;padding:8px;border-bottom:1px solid #444;${index === 0 ? 'color:#f1c40f;font-weight:bold;' : ''}`;
        const name = document.createElement('span');
        name.textContent = `${index + 1}. ${player.name}`;
        const points = document.createElement('span');
        points.textContent = `${player.pts} pts`;
        row.append(name, points);
        container.appendChild(row);
    });

    if (app.isAuthenticatedUser && app.myPlayerName &&
        ['administrador m', 'administrador g', 'administrador de mus', 'xarlie', 'musero', 'japa'].includes(app.myPlayerName.toLowerCase())) {
        document.getElementById('btnWipeRanking')?.classList.remove('hidden');
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !document.getElementById('contextoScreen').classList.contains('hidden')) {
        app.contexto.submit();
    }
});
