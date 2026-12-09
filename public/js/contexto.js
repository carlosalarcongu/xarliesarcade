// public/js/contexto.js
// Cliente de Contexto. Solo presenta: el número del reto del día, el saldo,
// las pistas y las recompensas los decide el servidor.

app.contexto = {
    currentGameId: null,
    todayGameId: null,
    guesses: [],
    hintCost: 2,
    balance: null,
    pendingHint: null,

    // Número de reto calculado en local solo hasta que responde el servidor.
    localTodayId: () => {
        const refDate = new Date('2026-02-11T00:00:00');
        const diffDays = Math.floor((new Date() - refDate) / (1000 * 60 * 60 * 24));
        return 992 + diffDays;
    },

    colorClass: (distance) => {
        if (distance === 0) return 'ctx-win';
        if (distance <= 300) return 'ctx-green';
        if (distance <= 3000) return 'ctx-orange';
        return 'ctx-red';
    },

    buildCard: (g) => {
        const card = document.createElement('div');
        card.className = `ctx-card ${app.contexto.colorClass(g.distance)}`;

        const main = document.createElement('div');
        main.className = 'ctx-card-main';

        const word = document.createElement('span');
        word.className = 'ctx-card-word';
        word.textContent = String(g.word || '');
        main.appendChild(word);

        if (g.points > 0) {
            const pts = document.createElement('span');
            pts.className = 'ctx-card-points';
            pts.textContent = `+${Number(g.points)}pts`;
            main.appendChild(pts);
        }

        if (g.hint) {
            const badge = document.createElement('span');
            badge.className = 'ctx-card-badge';
            badge.textContent = '💡 pista';
            main.appendChild(badge);
        }

        const rank = document.createElement('span');
        rank.className = 'ctx-card-rank';
        rank.textContent = `#${Number(g.distance)}`;

        card.append(main, rank);
        return card;
    },

    render: (latest) => {
        const latestContainer = document.getElementById('contextoLatestGuess');
        if (latestContainer) {
            latestContainer.replaceChildren(...(latest ? [app.contexto.buildCard(latest)] : []));
        }

        const list = document.getElementById('contextoList');
        if (!list) return;
        const others = app.contexto.guesses
            .filter(g => !latest || g.word !== latest.word)
            .sort((a, b) => a.distance - b.distance);
        list.replaceChildren(...others.map(app.contexto.buildCard));
    },

    setWallet: (message) => {
        const wallet = document.getElementById('contextoWallet');
        if (!wallet) return;
        if (message) {
            wallet.textContent = message;
        } else if (Number.isFinite(app.contexto.balance)) {
            wallet.textContent = app.contexto.freeHints > 0
                ? `Saldo: ${app.contexto.balance} xarcoins · 💡 Pistas gratis hoy: ${app.contexto.freeHints}`
                : `Saldo: ${app.contexto.balance} xarcoins · 💡 Pista: ${app.contexto.hintCost} xarcoins`;
        } else {
            wallet.textContent = '';
        }
    },

    // Progreso: el servidor guarda las palabras de quien tiene sesión; sin
    // sesión se guardan en este navegador. Solo las verdes (#0 a #300).
    GREEN_MAX: 300,
    progressVerified: false,
    localKey: (gameId) => `ctx_progress_v1:${gameId}`,

    readLocal: (gameId) => {
        try {
            const list = JSON.parse(localStorage.getItem(app.contexto.localKey(gameId)) || '[]');
            return Array.isArray(list) ? list.filter(g => g && typeof g.word === 'string' &&
                Number.isInteger(g.distance) && g.distance >= 0 && g.distance <= app.contexto.GREEN_MAX).slice(0, 500) : [];
        } catch (_) {
            return [];
        }
    },

    saveLocal: (gameId, entry) => {
        if (app.contexto.progressVerified || !(entry.distance <= app.contexto.GREEN_MAX)) return;
        try {
            const list = app.contexto.readLocal(gameId);
            if (list.some(g => g.word === entry.word)) return;
            list.push({ word: String(entry.word), distance: Number(entry.distance), hint: Boolean(entry.hint) });
            localStorage.setItem(app.contexto.localKey(gameId), JSON.stringify(list.slice(0, 500)));
            // Solo se conservan los retos de las dos últimas semanas.
            const oldest = (app.contexto.todayGameId || app.contexto.localTodayId()) - 14;
            Object.keys(localStorage).forEach(key => {
                const m = /^ctx_progress_v1:(\d+)$/.exec(key);
                if (m && Number(m[1]) < oldest) localStorage.removeItem(key);
            });
        } catch (_) {}
    },

    mergeProgress: (gameId, words) => {
        if (gameId !== app.contexto.currentGameId || !words.length) return;
        for (const w of words) {
            if (!app.contexto.guesses.some(g => g.word === w.word)) {
                app.contexto.guesses.push({ word: w.word, distance: w.distance, points: 0, hint: Boolean(w.hint) });
            }
        }
        app.contexto.render(null);
        if (app.contexto.guesses.some(g => g.distance === 0)) {
            const winDiv = document.getElementById('contextoWinner');
            if (winDiv) {
                winDiv.textContent = '¡Ya encontraste la palabra de este reto!';
                winDiv.classList.remove('hidden');
            }
        }
    },

    loadProgress: () => {
        const gameId = app.contexto.currentGameId;
        if (!gameId) return;
        socket.emit('contexto_action', { type: 'getProgress', gameId }, (res) => {
            if (!res || !res.success) return;
            app.contexto.progressVerified = Boolean(res.verified);
            const words = res.verified ? res.words : app.contexto.readLocal(gameId);
            app.contexto.mergeProgress(gameId, Array.isArray(words) ? words : []);
        });
    },

    resetBoard: () => {
        app.contexto.guesses = [];
        app.contexto.pendingHint = null;
        app.contexto.render(null);
        document.getElementById('contextoWinner')?.classList.add('hidden');
        app.contexto.setWallet();
    },

    init: () => {
        const todayId = app.contexto.localTodayId();
        app.contexto.currentGameId = todayId;
        document.getElementById('ctxGameId').value = todayId;
        app.contexto.resetBoard();

        socket.emit('contexto_action', { type: 'getState' }, (res) => {
            if (!res || !res.success) return;
            app.contexto.hintCost = Number(res.hintCost) || 2;
            app.contexto.freeHints = Math.max(0, Number(res.freeHints) || 0);
            app.contexto.balance = Number.isFinite(res.balance) ? res.balance : null;
            if (Number.isSafeInteger(res.todayGameId)) {
                app.contexto.todayGameId = res.todayGameId;
                if (!app.contexto.guesses.length) {
                    app.contexto.currentGameId = res.todayGameId;
                    document.getElementById('ctxGameId').value = res.todayGameId;
                }
            }
            app.contexto.setWallet();
            app.contexto.loadProgress();
        });
    },

    stepGameId: (delta) => {
        const inp = document.getElementById('ctxGameId');
        if (!inp) return;
        const current = parseInt(inp.value, 10) || app.contexto.currentGameId || 1;
        inp.value = Math.max(1, current + Number(delta || 0));
        app.contexto.changeGameId();
    },

    changeGameId: () => {
        const val = parseInt(document.getElementById('ctxGameId').value, 10);
        if (val > 0 && val !== app.contexto.currentGameId) {
            app.contexto.currentGameId = val;
            app.contexto.resetBoard();
            app.contexto.loadProgress();
        }
    },

    submit: () => {
        const inp = document.getElementById('contextoInput');
        const word = inp.value.trim();

        if (!word) return;
        if (!app.contexto.currentGameId) return alert("Error: No hay ID de juego definido.");

        inp.value = "Pensando...";
        inp.disabled = true;

        socket.emit('contexto_action', {
            type: 'guess',
            word: word,
            gameId: app.contexto.currentGameId,
            playerName: app.myPlayerName || "Anónimo"
        });
    },

    newRequestId: () => {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID().replace(/-/g, '');
        }
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
    },

    // Una sola petición a la vez. Si no llega respuesta, el siguiente intento
    // reutiliza el mismo identificador: el servidor nunca cobra dos veces.
    requestHint: () => {
        const btn = document.getElementById('contextoHintBtn');
        const gameId = app.contexto.currentGameId;
        if (!gameId) return;

        let pending = app.contexto.pendingHint;
        if (pending && pending.inFlight) return;
        if (!pending || pending.gameId !== gameId) {
            pending = { id: app.contexto.newRequestId(), gameId };
        }
        pending.inFlight = true;
        app.contexto.pendingHint = pending;
        if (btn) btn.disabled = true;
        app.contexto.setWallet('Buscando una pista...');

        const release = () => {
            pending.inFlight = false;
            if (btn) btn.disabled = false;
        };
        const timeout = setTimeout(() => {
            release();
            app.contexto.setWallet('Sin respuesta del servidor. Vuelve a pulsar: no se cobrará dos veces.');
        }, 12000);

        socket.emit('contexto_action', { type: 'hint', gameId, requestId: pending.id }, (res) => {
            clearTimeout(timeout);
            release();
            if (res && res.busy) return;
            app.contexto.pendingHint = null;

            if (!res || !res.success) {
                if (res && Number.isFinite(res.balance)) app.contexto.balance = res.balance;
                app.contexto.setWallet((res && res.error) || 'No se pudo obtener la pista.');
                return;
            }

            if (Number.isFinite(res.balance)) app.contexto.balance = res.balance;
            if (res.gameId !== app.contexto.currentGameId) return app.contexto.setWallet();

            const hint = { word: res.hint.word, distance: res.hint.distance, points: 0, hint: true };
            if (!app.contexto.guesses.find(g => g.word === hint.word)) app.contexto.guesses.push(hint);
            app.contexto.saveLocal(res.gameId, hint);
            app.contexto.render(hint);
            if (res.free) app.contexto.freeHints = Math.max(0, (app.contexto.freeHints || 0) - 1);
            app.contexto.setWallet(res.free
                ? `💡 Pista: «${hint.word}» (#${hint.distance}) · gratis por tu rango`
                : res.charged
                    ? `💡 Pista: «${hint.word}» (#${hint.distance}) · −${res.cost} xarcoins · Saldo: ${app.contexto.balance} xarcoins`
                    : `💡 Pista: «${hint.word}» (#${hint.distance}) · ya estaba pagada`);
        });
    },

    showHelp: () => document.getElementById('contextoHelpModal')?.classList.remove('hidden'),
    closeHelp: () => document.getElementById('contextoHelpModal')?.classList.add('hidden'),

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

    const existing = app.contexto.guesses.find(g => g.word === data.word);
    if (!existing) app.contexto.guesses.push(data);
    app.contexto.saveLocal(app.contexto.currentGameId, data);
    app.contexto.render(existing || data);

    if (data.reward && Number.isFinite(data.reward.balance)) {
        app.contexto.balance = data.reward.balance;
        app.contexto.setWallet();
    }

    if (data.win) {
        const winDiv = document.getElementById('contextoWinner');
        winDiv.classList.remove('hidden');
        let text = `¡ENCONTRADO! Ranking semanal: +${Number(data.points) || 0} pts.`;
        if (data.reward) {
            const r = data.reward;
            text += ` Arcade: +${r.total} &`;
            if (r.bonus) text += ` (${r.base} + ${r.bonus} por ser el ${r.position === 1 ? '1.º' : '2.º'} del día)`;
            if (r.past) text += ' (reto pasado)';
            text += '.';
        } else if (data.rewardNote) {
            text += ` ${data.rewardNote}`;
        }
        winDiv.textContent = text;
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
    // Tarjetas con monigote y personalizaciones (public/js/rankingCards.js).
    window.ArcadeRankingCards.render(container, list, {
        emptyText: 'Aún no hay puntos esta semana.'
    });

    if (app.isAuthenticatedUser && app.myPlayerName &&
        ['xarlie'].includes(app.myPlayerName.toLowerCase())) {
        document.getElementById('btnWipeRanking')?.classList.remove('hidden');
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || document.getElementById('contextoScreen').classList.contains('hidden')) return;
    if (e.target && e.target.id === 'ctxGameId') {
        app.contexto.changeGameId();
        return;
    }
    app.contexto.submit();
});
