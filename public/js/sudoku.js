'use strict';

app.sudoku = {
    dayNumber: null,
    todayDayNumber: null,
    dateStr: '',
    puzzle: '',
    board: [],
    hintsMask: [],
    notes: Array.from({ length: 81 }, () => new Set()),
    selectedIdx: -1,
    notesMode: false,
    completed: false,
    hintsUsed: 0,
    playerPoints: 0,
    archive: [],
    saveTimer: null,
    submittingAuto: false,

    init: () => {
        app.sudoku.notesMode = false;
        app.sudoku.submittingAuto = false;
        app.sudoku.updateNotesButton();
        const details = document.getElementById('sudokuArchiveDetails');
        if (details) details.open = false;
        app.sudoku.loadDay(null);
    },

    loadDay: (dayNumber) => {
        app.sudoku.submittingAuto = false;
        socket.emit('sudoku_action', {
            type: 'loadDay',
            dayNumber: dayNumber,
            playerName: app.myPlayerName || 'Anónimo'
        });
    },

    selectDay: (val) => {
        const num = Number(val);
        if (!Number.isSafeInteger(num) || num < 1) return;
        if (app.sudoku.todayDayNumber && num > app.sudoku.todayDayNumber) return;
        const details = document.getElementById('sudokuArchiveDetails');
        if (details) details.open = false;
        app.sudoku.loadDay(num);
    },

    prevDay: () => {
        if (!app.sudoku.dayNumber || app.sudoku.dayNumber <= 1) return;
        app.sudoku.loadDay(app.sudoku.dayNumber - 1);
    },

    goToday: () => {
        const details = document.getElementById('sudokuArchiveDetails');
        if (details) details.open = false;
        app.sudoku.loadDay(null);
    },

    toggleNotes: () => {
        app.sudoku.notesMode = !app.sudoku.notesMode;
        app.sudoku.updateNotesButton();
    },

    updateNotesButton: () => {
        const btn = document.getElementById('sudokuNotesBtn');
        if (!btn) return;
        btn.textContent = app.sudoku.notesMode ? '✏️ Notas: ON' : '✏️ Notas: OFF';
        btn.style.background = app.sudoku.notesMode ? '#f39c12' : '#2f3542';
        btn.style.color = app.sudoku.notesMode ? '#0f172a' : '#ffffff';
    },

    isLockedCell: (idx) => {
        if (idx < 0 || idx >= 81) return true;
        if (app.sudoku.completed) return true;
        if (app.sudoku.puzzle[idx] && app.sudoku.puzzle[idx] !== '0') return true;
        if (app.sudoku.hintsMask[idx] === '1') return true;
        return false;
    },

    selectCell: (idx) => {
        if (idx < 0 || idx >= 81) return;
        app.sudoku.selectedIdx = idx;
        app.sudoku.renderBoard();
    },

    computeConflicts: (boardArr) => {
        const conflicts = new Set();
        for (let i = 0; i < 81; i++) {
            const v = boardArr[i];
            if (!v || v === '0') continue;
            const r1 = Math.floor(i / 9);
            const c1 = i % 9;
            const b1 = Math.floor(r1 / 3) * 3 + Math.floor(c1 / 3);

            for (let j = i + 1; j < 81; j++) {
                if (boardArr[j] !== v) continue;
                const r2 = Math.floor(j / 9);
                const c2 = j % 9;
                const b2 = Math.floor(r2 / 3) * 3 + Math.floor(c2 / 3);
                if (r1 === r2 || c1 === c2 || b1 === b2) {
                    conflicts.add(i);
                    conflicts.add(j);
                }
            }
        }
        return conflicts;
    },

    checkAutoComplete: () => {
        if (app.sudoku.completed || app.sudoku.submittingAuto || !app.sudoku.dayNumber) return;
        if (app.sudoku.board.length !== 81 || app.sudoku.board.includes('0')) return;

        const conflicts = app.sudoku.computeConflicts(app.sudoku.board);
        if (conflicts.size > 0) return;

        if (!app.myPlayerName || app.myPlayerName.trim().toLowerCase() === 'anónimo') {
            alert('¡Has rellenado el Sudoku! Ponte un nombre para guardar tu victoria y sumar 20 puntos.');
            return;
        }

        app.sudoku.submittingAuto = true;
        socket.emit('sudoku_action', {
            type: 'submitSolution',
            dayNumber: app.sudoku.dayNumber,
            boardState: app.sudoku.board.join(''),
            playerName: app.myPlayerName
        });
    },

    getRemainingDigitCounts: () => {
        const counts = { "1": 9, "2": 9, "3": 9, "4": 9, "5": 9, "6": 9, "7": 9, "8": 9, "9": 9 };
        if (Array.isArray(app.sudoku.board)) {
            for (let i = 0; i < app.sudoku.board.length; i++) {
                const v = app.sudoku.board[i];
                if (counts[v] !== undefined) counts[v] = Math.max(0, counts[v] - 1);
            }
        }
        return counts;
    },

    renderNumpad: () => {
        const remaining = app.sudoku.getRemainingDigitCounts();
        for (let n = 1; n <= 9; n++) {
            const rem = remaining[String(n)] ?? 9;
            const remEl = document.getElementById("sudokuRem" + n);
            if (remEl) remEl.textContent = String(rem);
            const btn = document.querySelector("#sudokuNumpad .sudoku-numpad-btn[data-digit=\"" + n + "\"]");
            if (btn) {
                const depleted = rem <= 0;
                btn.disabled = depleted;
                btn.classList.toggle("is-depleted", depleted);
            }
        }
    },

    inputDigit: (digit) => {
        const idx = app.sudoku.selectedIdx;
        if (idx < 0 || idx >= 81) return;
        if (app.sudoku.isLockedCell(idx)) return;

        const dStr = String(digit);
        if (!/^[1-9]$/.test(dStr)) return;
        if ((app.sudoku.getRemainingDigitCounts()[dStr] ?? 0) <= 0) return;

        if (app.sudoku.notesMode) {
            if (app.sudoku.board[idx] !== '0') {
                app.sudoku.board[idx] = '0';
            }
            if (app.sudoku.notes[idx].has(dStr)) {
                app.sudoku.notes[idx].delete(dStr);
            } else {
                app.sudoku.notes[idx].add(dStr);
            }
            app.sudoku.renderBoard();
        } else {
            app.sudoku.notes[idx].clear();
            app.sudoku.board[idx] = app.sudoku.board[idx] === dStr ? '0' : dStr;
            app.sudoku.scheduleSave();
            app.sudoku.renderBoard();
            app.sudoku.checkAutoComplete();
        }
    },

    eraseCell: () => {
        const idx = app.sudoku.selectedIdx;
        if (idx < 0 || idx >= 81) return;
        if (app.sudoku.isLockedCell(idx)) return;

        app.sudoku.board[idx] = '0';
        app.sudoku.notes[idx].clear();
        app.sudoku.scheduleSave();
        app.sudoku.renderBoard();
    },

    scheduleSave: () => {
        if (app.sudoku.completed || !app.sudoku.dayNumber) return;
        clearTimeout(app.sudoku.saveTimer);
        app.sudoku.saveTimer = setTimeout(() => {
            socket.emit('sudoku_action', {
                type: 'saveProgress',
                dayNumber: app.sudoku.dayNumber,
                boardState: app.sudoku.board.join(''),
                playerName: app.myPlayerName || 'Anónimo'
            });
        }, 350);
    },

    requestHint: () => {
        if (app.sudoku.completed || !app.sudoku.dayNumber) return;
        if (!app.myPlayerName || app.myPlayerName.trim().toLowerCase() === 'anónimo') {
            alert('Por favor, ponte un nombre antes de pedir una pista.');
            return;
        }
        socket.emit('sudoku_action', {
            type: 'useHint',
            dayNumber: app.sudoku.dayNumber,
            boardState: app.sudoku.board.join(''),
            playerName: app.myPlayerName
        });
    },

    renderArchive: () => {
        const select = document.getElementById('sudokuDaySelect');
        if (select) {
            select.replaceChildren();
            app.sudoku.archive.forEach(item => {
                const opt = document.createElement('option');
                opt.value = String(item.dayNumber);
                const tag = item.isToday ? ' (Hoy)' : '';
                const status = item.completed ? ' ✅' : '';
                opt.textContent = `Sudoku #${item.dayNumber} · ${item.dateStr}${tag}${status}`;
                if (item.dayNumber === app.sudoku.dayNumber) opt.selected = true;
                select.appendChild(opt);
            });
        }

        const summaryEl = document.getElementById('sudokuCurrentSummary');
        if (summaryEl && app.sudoku.dayNumber) {
            const isToday = app.sudoku.dayNumber === app.sudoku.todayDayNumber;
            const check = app.sudoku.completed ? ' ✅' : '';
            summaryEl.textContent = `📅 Sudoku #${app.sudoku.dayNumber}${isToday ? ' (Hoy)' : ' · ' + app.sudoku.dateStr}${check}`;
        }

        const prevBtn = document.getElementById('sudokuPrevDayBtn');
        if (prevBtn) prevBtn.disabled = !app.sudoku.dayNumber || app.sudoku.dayNumber <= 1;
    },

    renderStatus: () => {
        const ptsEl = document.getElementById('sudokuMyPoints');
        const bannerEl = document.getElementById('sudokuWinnerBanner');
        const hintBtn = document.getElementById('sudokuHintBtn');

        if (ptsEl) ptsEl.textContent = String(app.sudoku.playerPoints);
        if (bannerEl) {
            bannerEl.classList.toggle('hidden', !app.sudoku.completed);
        }
        if (hintBtn) hintBtn.disabled = app.sudoku.completed;
    },

    renderBoard: () => {
        const grid = document.getElementById('sudokuGrid');
        if (!grid || app.sudoku.board.length !== 81) return;
        grid.replaceChildren();

        const sel = app.sudoku.selectedIdx;
        const selRow = sel >= 0 ? Math.floor(sel / 9) : -1;
        const selCol = sel >= 0 ? sel % 9 : -1;
        const selBox = sel >= 0 ? Math.floor(selRow / 3) * 3 + Math.floor(selCol / 3) : -1;
        const selVal = sel >= 0 ? app.sudoku.board[sel] : '0';
        const conflicts = app.sudoku.computeConflicts(app.sudoku.board);

        for (let idx = 0; idx < 81; idx++) {
            const r = Math.floor(idx / 9);
            const c = idx % 9;
            const box = Math.floor(r / 3) * 3 + Math.floor(c / 3);
            const val = app.sudoku.board[idx];
            const isGiven = app.sudoku.puzzle[idx] !== '0';
            const isHint = app.sudoku.hintsMask[idx] === '1';
            const isEditable = !isGiven && !isHint;
            const hasConflict = isEditable && val !== '0' && conflicts.has(idx);

            const cell = document.createElement('div');
            cell.dataset.idx = String(idx);
            cell.className = 'sudoku-cell';

            if (c === 2 || c === 5) cell.classList.add('box-right');
            if (r === 2 || r === 5) cell.classList.add('box-bottom');

            if (isGiven) cell.classList.add('is-given');
            else if (isHint) cell.classList.add('is-hint');
            else cell.classList.add('is-user');

            if (idx === sel) {
                cell.classList.add('is-selected');
            } else if (selVal !== '0' && val === selVal) {
                cell.classList.add('is-same-digit');
            } else if (r === selRow || c === selCol || box === selBox) {
                cell.classList.add('is-peer');
            }

            if (hasConflict) {
                cell.classList.add('has-conflict');
            }

            cell.onclick = () => app.sudoku.selectCell(idx);

            if (val !== '0') {
                cell.textContent = val;
                if (hasConflict) {
                    const xOverlay = document.createElement('span');
                    xOverlay.className = 'sudoku-conflict-x';
                    xOverlay.textContent = '✕';
                    cell.appendChild(xOverlay);
                }
            } else if (app.sudoku.notes[idx] && app.sudoku.notes[idx].size > 0) {
                const notesGrid = document.createElement('div');
                notesGrid.className = 'sudoku-notes-grid';
                for (let n = 1; n <= 9; n++) {
                    const span = document.createElement('span');
                    span.textContent = app.sudoku.notes[idx].has(String(n)) ? String(n) : '';
                    notesGrid.appendChild(span);
                }
                cell.appendChild(notesGrid);
            }

            grid.appendChild(cell);
        }
        app.sudoku.renderNumpad();
    },

    showRanking: () => {
        socket.emit('sudoku_action', { type: 'getRanking' });
        document.getElementById('sudokuRankingModal')?.classList.remove('hidden');
    },

    closeRanking: () => {
        document.getElementById('sudokuRankingModal')?.classList.add('hidden');
    },

    resetRanking: () => {
        if (confirm('¿Borrar todo el ranking de Sudoku?')) {
            socket.emit('sudoku_action', { type: 'resetRanking' });
        }
    }
};

socket.on('sudoku_state', (data) => {
    if (!data || typeof data !== 'object') return;
    app.sudoku.dayNumber = data.dayNumber;
    app.sudoku.todayDayNumber = data.todayDayNumber;
    app.sudoku.dateStr = data.dateStr;
    app.sudoku.puzzle = data.puzzle;
    app.sudoku.board = String(data.boardState || data.puzzle).split('');
    app.sudoku.hintsMask = String(data.hintsMask || '0'.repeat(81)).split('');
    app.sudoku.notes = Array.from({ length: 81 }, () => new Set());
    app.sudoku.completed = Boolean(data.completed);
    app.sudoku.hintsUsed = Number(data.hintsUsed || 0);
    app.sudoku.playerPoints = Number(data.playerPoints || 0);
    app.sudoku.archive = Array.isArray(data.archive) ? data.archive : [];

    if (app.sudoku.selectedIdx < 0 || app.sudoku.selectedIdx >= 81) {
        const firstEmpty = app.sudoku.board.findIndex(ch => ch === '0');
        app.sudoku.selectedIdx = firstEmpty >= 0 ? firstEmpty : 0;
    }

    app.sudoku.renderArchive();
    app.sudoku.renderStatus();
    app.sudoku.renderBoard();
});

socket.on('sudoku_hint_result', (data) => {
    if (!data || data.dayNumber !== app.sudoku.dayNumber) return;
    app.sudoku.board = String(data.boardState).split('');
    app.sudoku.hintsMask = String(data.hintsMask).split('');
    app.sudoku.hintsUsed = Number(data.hintsUsed || 0);
    app.sudoku.playerPoints = Number(data.playerPoints || 0);
    if (typeof data.index === 'number' && data.index >= 0 && data.index < 81) {
        app.sudoku.notes[data.index]?.clear();
        app.sudoku.selectedIdx = data.index;
    }
    app.sudoku.renderArchive();
    app.sudoku.renderStatus();
    app.sudoku.renderBoard();
    app.sudoku.checkAutoComplete();
});

socket.on('sudoku_complete_result', (data) => {
    if (!data || data.dayNumber !== app.sudoku.dayNumber) return;
    app.sudoku.submittingAuto = false;
    app.sudoku.completed = true;
    app.sudoku.playerPoints = Number(data.playerPoints || 0);
    if (Array.isArray(data.archive)) app.sudoku.archive = data.archive;
    app.sudoku.renderArchive();
    app.sudoku.renderStatus();
    app.sudoku.renderBoard();
    document.getElementById('revealSound')?.play().catch(() => {});
});

socket.on('sudoku_error', (msg) => {
    app.sudoku.submittingAuto = false;
    if (!document.getElementById('sudokuScreen')?.classList.contains('hidden')) {
        alert(msg);
    }
});

socket.on('points:updated', (data) => {
    if (!data || typeof data !== 'object') return;
    const myNorm = String(app.myPlayerName || '').trim().toLowerCase();
    if (myNorm && String(data.player || '').trim().toLowerCase() === myNorm && typeof data.totalPoints === 'number') {
        app.sudoku.playerPoints = data.totalPoints;
        app.sudoku.renderStatus();
    }
});

socket.on('sudokuRankingData', (list) => {
    const container = document.getElementById('sudokuRankingList');
    if (!container || !Array.isArray(list)) return;
    container.replaceChildren();

    if (list.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'opacity:0.75; padding:12px; text-align:center;';
        empty.textContent = 'Aún no hay puntuaciones registradas.';
        container.appendChild(empty);
    } else {
        list.forEach((player, index) => {
            const row = document.createElement('div');
            row.style.cssText = `display:flex;justify-content:space-between;align-items:center;padding:8px;border-bottom:1px solid rgba(148,163,184,0.28);${index === 0 ? 'color:#d97706;font-weight:bold;' : ''}`;
            const left = document.createElement('span');
            left.textContent = `${index + 1}. ${player.name} (${player.solved || 0} ✔)`;
            const right = document.createElement('span');
            right.textContent = `${player.pts} pts`;
            row.append(left, right);
            container.appendChild(row);
        });
    }

    if (app.isAuthenticatedUser && app.myPlayerName &&
        ['administrador m', 'administrador g', 'administrador de mus', 'xarlie', 'musero', 'japa'].includes(app.myPlayerName.toLowerCase())) {
        document.getElementById('btnWipeSudokuRanking')?.classList.remove('hidden');
    }
});

document.addEventListener('keydown', (e) => {
    const screen = document.getElementById('sudokuScreen');
    if (!screen || screen.classList.contains('hidden')) return;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

    if (e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        app.sudoku.inputDigit(Number(e.key));
    } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
        e.preventDefault();
        app.sudoku.eraseCell();
    } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        app.sudoku.toggleNotes();
    } else if (app.sudoku.selectedIdx >= 0) {
        const r = Math.floor(app.sudoku.selectedIdx / 9);
        const c = app.sudoku.selectedIdx % 9;
        if (e.key === 'ArrowUp' && r > 0) { e.preventDefault(); app.sudoku.selectCell((r - 1) * 9 + c); }
        else if (e.key === 'ArrowDown' && r < 8) { e.preventDefault(); app.sudoku.selectCell((r + 1) * 9 + c); }
        else if (e.key === 'ArrowLeft' && c > 0) { e.preventDefault(); app.sudoku.selectCell(r * 9 + (c - 1)); }
        else if (e.key === 'ArrowRight' && c < 8) { e.preventDefault(); app.sudoku.selectCell(r * 9 + (c + 1)); }
    }
});
