// public/js/wordle.js
// Cliente de Wordle. Funciona como el de Contexto: solo presenta. El número
// del reto, la corrección de cada intento, el saldo, las pistas y las
// recompensas los decide el servidor (games/wordle.js); la solución no llega
// al navegador hasta que la partida termina.

app.wordle = {
    currentGameId: null,
    todayGameId: null,
    maxAttempts: 6,
    wordLength: 5,
    hintCost: 2,
    balance: null,
    guesses: [],
    hints: [],
    finished: false,
    answer: null,
    pendingHint: null,
    sending: false,

    KEY_ROWS: ['qwertyuiop', 'asdfghjklñ', '⏎zxcvbnm⌫'],

    // Número de reto calculado en local solo hasta que responde el servidor.
    localTodayId: () => {
        const refDate = new Date('2026-12-09T00:00:00');
        const diffDays = Math.floor((new Date() - refDate) / 86400000);
        return Math.max(1, 1 + diffDays);
    },

    normalize: (value) => String(value || '')
        .trim()
        .toLowerCase()
        .replace(/ñ/g, '\u0000')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/\u0000/g, 'ñ')
        .replace(/[^a-zñ]/g, ''),

    // --- Pintado ------------------------------------------------------------

    renderBoard: () => {
        const board = document.getElementById('wordleBoard');
        if (!board) return;
        const w = app.wordle;
        const typed = w.normalize(document.getElementById('wordleInput')?.value).slice(0, w.wordLength);
        const hintAt = new Map(w.hints.map(h => [h.position, h.letter]));
        const rows = [];

        for (let r = 0; r < w.maxAttempts; r++) {
            const row = document.createElement('div');
            row.className = 'wordle-row';
            const guess = w.guesses[r];
            const isCurrent = !guess && r === w.guesses.length && !w.finished;
            for (let c = 0; c < w.wordLength; c++) {
                const tile = document.createElement('div');
                tile.className = 'wordle-tile';
                if (guess) {
                    tile.textContent = guess.word[c].toUpperCase();
                    tile.classList.add({ g: 'is-correct', y: 'is-present', x: 'is-absent' }[guess.pattern[c]] || 'is-absent');
                } else if (isCurrent) {
                    if (typed[c]) {
                        tile.textContent = typed[c].toUpperCase();
                        tile.classList.add('is-typed');
                    } else if (hintAt.has(c)) {
                        tile.textContent = hintAt.get(c).toUpperCase();
                        tile.classList.add('is-hint');
                    }
                }
                row.appendChild(tile);
            }
            rows.push(row);
        }
        board.replaceChildren(...rows);
    },

    // Color de cada tecla: el mejor visto (verde > amarillo > gris).
    keyStates: () => {
        const rank = { g: 3, y: 2, x: 1 };
        const states = {};
        for (const guess of app.wordle.guesses) {
            [...guess.word].forEach((letter, i) => {
                const state = guess.pattern[i];
                if (!states[letter] || rank[state] > rank[states[letter]]) states[letter] = state;
            });
        }
        for (const hint of app.wordle.hints) states[hint.letter] = 'g';
        return states;
    },

    renderKeyboard: () => {
        const box = document.getElementById('wordleKeyboard');
        if (!box) return;
        const states = app.wordle.keyStates();
        box.replaceChildren(...app.wordle.KEY_ROWS.map(letters => {
            const row = document.createElement('div');
            row.className = 'wordle-key-row';
            for (const key of letters) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'wordle-key';
                if (key === '⏎') {
                    button.textContent = 'ENVIAR';
                    button.classList.add('is-wide');
                    button.setAttribute('aria-label', 'Enviar');
                    button.addEventListener('click', () => app.wordle.submit());
                } else if (key === '⌫') {
                    button.textContent = '⌫';
                    button.classList.add('is-wide');
                    button.setAttribute('aria-label', 'Borrar');
                    button.addEventListener('click', () => app.wordle.typeKey('back'));
                } else {
                    button.textContent = key.toUpperCase();
                    const state = states[key];
                    if (state) button.classList.add({ g: 'is-correct', y: 'is-present', x: 'is-absent' }[state]);
                    button.addEventListener('click', () => app.wordle.typeKey(key));
                }
                row.appendChild(button);
            }
            return row;
        }));
    },

    render: () => {
        app.wordle.renderBoard();
        app.wordle.renderKeyboard();
        const w = app.wordle;
        const input = document.getElementById('wordleInput');
        const hintBtn = document.getElementById('wordleHintBtn');
        const sendBtn = document.getElementById('wordleSendBtn');
        if (input) input.disabled = w.finished || w.sending;
        if (sendBtn) sendBtn.disabled = w.finished || w.sending;
        if (hintBtn) hintBtn.disabled = w.finished;
    },

    typeKey: (key) => {
        const input = document.getElementById('wordleInput');
        if (!input || input.disabled) return;
        const value = app.wordle.normalize(input.value);
        input.value = key === 'back' ? value.slice(0, -1) : (value + key).slice(0, app.wordle.wordLength);
        app.wordle.renderBoard();
    },

    setMessage: (text) => {
        const box = document.getElementById('wordleMessage');
        if (box) box.textContent = text || '';
    },

    setWallet: (message) => {
        const wallet = document.getElementById('wordleWallet');
        if (!wallet) return;
        if (message) {
            wallet.textContent = message;
        } else if (Number.isFinite(app.wordle.balance)) {
            wallet.textContent = `Saldo: ${app.wordle.balance} pts · 💡 Pista: ${app.wordle.hintCost} pts`;
        } else {
            wallet.textContent = '';
        }
    },

    showEnd: (text) => {
        const box = document.getElementById('wordleWinner');
        if (!box) return;
        box.textContent = text;
        box.classList.remove('hidden');
    },

    // --- Estado y progreso -------------------------------------------------

    resetBoard: () => {
        const w = app.wordle;
        w.guesses = [];
        w.hints = [];
        w.finished = false;
        w.answer = null;
        w.pendingHint = null;
        const input = document.getElementById('wordleInput');
        if (input) input.value = '';
        document.getElementById('wordleWinner')?.classList.add('hidden');
        w.setMessage('');
        w.setWallet();
        w.render();
    },

    loadProgress: () => {
        const gameId = app.wordle.currentGameId;
        if (!gameId) return;
        socket.emit('wordle_action', { type: 'getProgress', gameId }, (res) => {
            if (!res || !res.success) {
                if (res && res.error) app.wordle.setMessage(res.error);
                return;
            }
            if (res.gameId !== app.wordle.currentGameId) return;
            app.wordle.guesses = Array.isArray(res.guesses) ? res.guesses : [];
            app.wordle.hints = Array.isArray(res.hints) ? res.hints : [];
            app.wordle.finished = Boolean(res.finished);
            app.wordle.answer = res.answer || null;
            if (res.won) app.wordle.showEnd('¡Ya encontraste la palabra de este reto!');
            else if (res.lost) app.wordle.showEnd(`Se acabaron los intentos. La palabra era «${String(res.answer || '').toUpperCase()}».`);
            app.wordle.render();
        });
    },

    init: () => {
        const w = app.wordle;
        const todayId = w.localTodayId();
        w.currentGameId = todayId;
        document.getElementById('wordleGameId').value = todayId;
        w.resetBoard();

        socket.emit('wordle_action', { type: 'getState' }, (res) => {
            if (!res || !res.success) return;
            w.hintCost = Number(res.hintCost) || 2;
            w.maxAttempts = Number(res.maxAttempts) || 6;
            w.wordLength = Number(res.wordLength) || 5;
            w.balance = Number.isFinite(res.balance) ? res.balance : null;
            if (Number.isSafeInteger(res.todayGameId)) {
                w.todayGameId = res.todayGameId;
                w.currentGameId = res.todayGameId;
                document.getElementById('wordleGameId').value = res.todayGameId;
            }
            w.setWallet();
            w.loadProgress();
        });
    },

    stepGameId: (delta) => {
        const inp = document.getElementById('wordleGameId');
        if (!inp) return;
        const current = parseInt(inp.value, 10) || app.wordle.currentGameId || 1;
        const max = app.wordle.todayGameId || app.wordle.localTodayId();
        inp.value = Math.min(max, Math.max(1, current + Number(delta || 0)));
        app.wordle.changeGameId();
    },

    changeGameId: () => {
        const inp = document.getElementById('wordleGameId');
        const max = app.wordle.todayGameId || app.wordle.localTodayId();
        let val = parseInt(inp.value, 10);
        if (!(val > 0)) val = max;
        if (val > max) {
            val = max;
            app.wordle.setMessage('Ese reto aún no existe.');
        }
        inp.value = val;
        if (val !== app.wordle.currentGameId) {
            app.wordle.currentGameId = val;
            app.wordle.resetBoard();
            app.wordle.loadProgress();
        }
    },

    // --- Intentos y pistas -------------------------------------------------

    submit: () => {
        const w = app.wordle;
        if (w.finished || w.sending) return;
        const input = document.getElementById('wordleInput');
        const word = w.normalize(input.value);
        if (word.length !== w.wordLength) return w.setMessage(`Escribe una palabra de ${w.wordLength} letras.`);

        const gameId = w.currentGameId;
        w.sending = true;
        w.setMessage('Comprobando…');
        w.render();

        socket.emit('wordle_action', { type: 'guess', word, gameId, playerName: app.myPlayerName || 'Anónimo' }, (res) => {
            w.sending = false;
            if (gameId !== w.currentGameId) return w.render();
            if (!res || !res.success) {
                w.setMessage((res && res.error) || 'No se pudo comprobar la palabra.');
                return w.render();
            }

            w.guesses.push({ word: res.word, pattern: res.pattern });
            input.value = '';
            w.setMessage('');
            if (res.reward && Number.isFinite(res.reward.balance)) {
                w.balance = res.reward.balance;
                w.setWallet();
            }

            if (res.win) {
                w.finished = true;
                w.answer = res.answer;
                let text = `¡ENCONTRADA en ${res.attempt} ${res.attempt === 1 ? 'intento' : 'intentos'}! Ranking semanal: +${Number(res.points) || 0} pts.`;
                if (res.reward) {
                    const r = res.reward;
                    text += ` Arcade: +${r.total} pts`;
                    if (r.bonus) text += ` (${r.base} + ${r.bonus} por ser el ${r.position === 1 ? '1.º' : '2.º'} del día)`;
                    text += '.';
                } else if (res.rewardNote) {
                    text += ` ${res.rewardNote}`;
                }
                w.showEnd(text);
                document.getElementById('revealSound')?.play?.().catch(() => {});
            } else if (res.lost) {
                w.finished = true;
                w.answer = res.answer;
                w.showEnd(`Se acabaron los intentos. La palabra era «${String(res.answer || '').toUpperCase()}».`);
            }
            w.render();
            if (!w.finished) input.focus();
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
        const w = app.wordle;
        const btn = document.getElementById('wordleHintBtn');
        const gameId = w.currentGameId;
        if (!gameId || w.finished) return;

        let pending = w.pendingHint;
        if (pending && pending.inFlight) return;
        if (!pending || pending.gameId !== gameId) pending = { id: w.newRequestId(), gameId };
        pending.inFlight = true;
        w.pendingHint = pending;
        if (btn) btn.disabled = true;
        w.setWallet('Buscando una pista...');

        const release = () => {
            pending.inFlight = false;
            if (btn) btn.disabled = w.finished;
        };
        const timeout = setTimeout(() => {
            release();
            w.setWallet('Sin respuesta del servidor. Vuelve a pulsar: no se cobrará dos veces.');
        }, 12000);

        socket.emit('wordle_action', { type: 'hint', gameId, requestId: pending.id }, (res) => {
            clearTimeout(timeout);
            release();
            if (res && res.busy) return;
            w.pendingHint = null;

            if (!res || !res.success) {
                if (res && Number.isFinite(res.balance)) w.balance = res.balance;
                w.setWallet((res && res.error) || 'No se pudo obtener la pista.');
                return;
            }
            if (Number.isFinite(res.balance)) w.balance = res.balance;
            if (res.gameId !== w.currentGameId) return w.setWallet();

            const hint = { position: Number(res.hint.position), letter: String(res.hint.letter) };
            if (!w.hints.some(h => h.position === hint.position)) w.hints.push(hint);
            w.render();
            const where = `${hint.position + 1}.ª letra: ${hint.letter.toUpperCase()}`;
            w.setWallet(res.charged
                ? `💡 Pista: ${where} · −${res.cost} pts · Saldo: ${w.balance} pts`
                : `💡 Pista: ${where} · ya estaba pagada`);
        });
    },

    // --- Modales ------------------------------------------------------------

    showHelp: () => document.getElementById('wordleHelpModal')?.classList.remove('hidden'),
    closeHelp: () => document.getElementById('wordleHelpModal')?.classList.add('hidden'),

    showRanking: () => {
        document.getElementById('wordleRankingModal').classList.remove('hidden');
        socket.emit('wordle_action', { type: 'getRanking' }, (res) => {
            const container = document.getElementById('wordleRankingList');
            if (!container || !res || !Array.isArray(res.ranking)) return;
            window.ArcadeRankingCards.render(container, res.ranking, {
                emptyText: 'Aún no hay puntos esta semana.'
            });
            if (app.isAuthenticatedUser && app.myPlayerName &&
                ['administrador m', 'administrador g', 'administrador de mus', 'xarlie', 'musero', 'japa'].includes(app.myPlayerName.toLowerCase())) {
                document.getElementById('btnWipeWordleRanking')?.classList.remove('hidden');
            }
        });
    },

    closeRanking: () => document.getElementById('wordleRankingModal').classList.add('hidden'),

    resetRanking: () => {
        if (!confirm('¿Borrar ranking semanal de Wordle?')) return;
        socket.emit('wordle_action', { type: 'resetRanking' }, (res) => {
            if (res && res.success) app.wordle.showRanking();
            else alert((res && res.error) || 'No se pudo borrar el ranking.');
        });
    }
};

document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'wordleInput') {
        e.target.value = app.wordle.normalize(e.target.value).slice(0, app.wordle.wordLength);
        app.wordle.renderBoard();
    }
});

document.addEventListener('keydown', (e) => {
    const screen = document.getElementById('wordleScreen');
    if (!screen || screen.classList.contains('hidden')) return;
    if (document.querySelector('#wordleHelpModal:not(.hidden), #wordleRankingModal:not(.hidden)')) return;
    if (e.target && e.target.id === 'wordleGameId') {
        if (e.key === 'Enter') app.wordle.changeGameId();
        return;
    }
    if (e.key === 'Enter') {
        e.preventDefault();
        app.wordle.submit();
        return;
    }
    // Teclado físico sin el campo enfocado: se escribe igualmente.
    if (e.target && e.target.id === 'wordleInput') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Backspace') app.wordle.typeKey('back');
    else if (/^[a-zñA-ZÑ]$/.test(e.key)) app.wordle.typeKey(e.key.toLowerCase());
});
