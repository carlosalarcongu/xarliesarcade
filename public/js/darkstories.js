window.app = window.app || {};

window.app.darkstories = {
    fullCatalog: [],
    filteredCatalog: [],
    currentCard: null,
    currentDifficulty: 'ALL',
    currentCategory: null,
    progress: { acertadas: [], aburridas: [] },
    isFlipped: false,

    getStorageKey: () => {
        const rawName = (app.myPlayerName || '').trim();
        return `ds_prog_${(rawName || 'guest').toLowerCase()}`;
    },

    init: () => {
        app.darkstories.loadProgress();
        if (Array.isArray(app.darkstories.fullCatalog) && app.darkstories.fullCatalog.length > 0) {
            app.darkstories.setDifficulty(app.darkstories.currentDifficulty || 'ALL');
        }
        socket.emit('darkstories_requestCatalog');
    },

    loadProgress: () => {
        const key = app.darkstories.getStorageKey();
        const legacyKey = app.myPlayerName ? `ds_prog_${app.myPlayerName}` : null;
        const saved = localStorage.getItem(key) || (legacyKey ? localStorage.getItem(legacyKey) : null);
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                app.darkstories.progress = {
                    acertadas: Array.isArray(parsed.acertadas) ? parsed.acertadas : [],
                    aburridas: Array.isArray(parsed.aburridas) ? parsed.aburridas : []
                };
            } catch (e) {
                app.darkstories.progress = { acertadas: [], aburridas: [] };
            }
        } else {
            app.darkstories.progress = { acertadas: [], aburridas: [] };
        }
    },

    saveProgress: () => {
        localStorage.setItem(app.darkstories.getStorageKey(), JSON.stringify(app.darkstories.progress));
        app.darkstories.updateTogglesUI();
    },

    setDifficulty: (diff) => {
        app.darkstories.currentDifficulty = diff;

        ['all', 'easy', 'medium', 'hard'].forEach(d => {
            const btn = document.getElementById(`dsDiff_${d}`);
            if (btn) {
                const active = d.toUpperCase() === diff;
                if (btn.classList && typeof btn.classList.toggle === 'function') {
                    btn.classList.toggle('is-active', active);
                }
            }
        });

        if (diff === 'ALL') {
            app.darkstories.filteredCatalog = [...app.darkstories.fullCatalog];
        } else {
            app.darkstories.filteredCatalog = app.darkstories.fullCatalog.filter(c => c.dificultad === diff);
        }
        app.darkstories.renderCategoryGrid();
    },

    renderCategoryGrid: () => {
        const grid = document.getElementById('dsCategoryGrid');
        if (!grid) return;

        const categories = {};
        app.darkstories.filteredCatalog.forEach(c => {
            if (!categories[c.categoria]) categories[c.categoria] = [];
            categories[c.categoria].push(c);
        });

        if (Object.keys(categories).length === 0) {
            grid.innerHTML = `<div class="ds-empty-note" style="grid-column:1/-1;">No hay historias en esta dificultad.</div>`;
            return;
        }

        let html = '';
        Object.keys(categories).sort().forEach(cat => {
            const total = categories[cat].length;
            const completed = categories[cat].filter(c =>
                app.darkstories.progress.acertadas.includes(c.id_unitario) ||
                app.darkstories.progress.aburridas.includes(c.id_unitario)
            ).length;

            const isDone = completed >= total;
            const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;

            html += `
                <div class="card ds-cat-card ${isDone ? 'is-done' : ''}" role="button" tabindex="0" data-ds-category="${window.escapeHtml(cat)}" onclick="app.darkstories.drawCard(this.dataset.dsCategory)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();app.darkstories.drawCard(this.dataset.dsCategory);}">
                    <h4 class="ds-cat-title">${window.escapeHtml(cat)}</h4>
                    <p class="ds-cat-progress">${completed} / ${total} completadas</p>
                    <div class="ds-progress-track"><div class="ds-progress-fill" style="width:${pct}%"></div></div>
                    ${isDone ? `<div class="ds-cat-done-badge">¡Completado!</div>` : ''}
                </div>
            `;
        });
        grid.innerHTML = html;
    },

    drawCard: (category) => {
        app.darkstories.currentCategory = category;
        const pool = app.darkstories.filteredCatalog.filter(c => c.categoria === category);
        if (pool.length === 0) return;

        let available = pool.filter(c =>
            !app.darkstories.progress.acertadas.includes(c.id_unitario) &&
            !app.darkstories.progress.aburridas.includes(c.id_unitario)
        );

        if (available.length === 0) {
            available = pool;
            alert("¡Has visto todas las historias de esta categoría en esta dificultad! Se mostrarán repetidas.");
        }

        app.darkstories.currentCard = available[Math.floor(Math.random() * available.length)];
        app.darkstories.isFlipped = false;

        app.darkstories.showGameView();
        app.darkstories.renderCard();
    },

    drawRandomCard: () => {
        app.darkstories.currentCategory = 'Aleatorio';
        const pool = app.darkstories.filteredCatalog;
        if (pool.length === 0) return;

        let available = pool.filter(c =>
            !app.darkstories.progress.acertadas.includes(c.id_unitario) &&
            !app.darkstories.progress.aburridas.includes(c.id_unitario)
        );

        if (available.length === 0) {
            available = pool;
            alert("¡Has visto todas las historias en esta dificultad! Se mostrarán repetidas.");
        }

        app.darkstories.currentCard = available[Math.floor(Math.random() * available.length)];
        app.darkstories.isFlipped = false;

        app.darkstories.showGameView();
        app.darkstories.renderCard();
    },

    drawNextCard: () => {
        if (app.darkstories.currentCategory === 'Aleatorio') {
            app.darkstories.drawRandomCard();
        } else {
            app.darkstories.drawCard(app.darkstories.currentCategory);
        }
    },

    renderCard: () => {
        if (!app.darkstories.currentCard) return;

        const content = document.getElementById('dsCardContent');
        const controls = document.getElementById('dsCardControls');
        const kickerEl = document.getElementById('dsCurrentCategoryKicker');
        const titleEl = document.getElementById('dsCurrentCategoryTitle');
        const diffBadge = document.getElementById('dsCurrentDifficultyBadge');
        const c = app.darkstories.currentCard;

        if (kickerEl) kickerEl.innerText = c.categoria || '';
        if (titleEl) titleEl.innerText = c.nombre || '';
        if (diffBadge) {
            const labels = { EASY: 'Fácil', MEDIUM: 'Medio', HARD: 'Difícil' };
            diffBadge.innerText = labels[c.dificultad] || c.dificultad || '';
            diffBadge.className = `ds-diff-badge is-${String(c.dificultad || 'all').toLowerCase()}`;
        }
        if (controls) controls.classList.remove('hidden');

        let html = `
            <div class="ds-tape-tag"><span>🕵️</span> Enunciado:</div>
            <div class="ds-prompt-text">“${window.escapeHtml(c.enunciado)}”</div>
        `;

        if (app.darkstories.isFlipped) {
            html += `
                <div class="ds-answer-box">
                    <div class="ds-tape-tag is-solution"><span>👁️</span> Respuesta:</div>
                    <div class="ds-answer-text">${window.escapeHtml(c.texto)}</div>
                </div>
            `;
            const btnFlip = document.getElementById('dsBtnFlip');
            if (btnFlip) btnFlip.innerText = "🙈 OCULTAR SOLUCIÓN";
        } else {
            const btnFlip = document.getElementById('dsBtnFlip');
            if (btnFlip) btnFlip.innerText = "👁 REVELAR SOLUCIÓN";
        }

        if (content) content.innerHTML = html;
        app.darkstories.updateTogglesUI();
    },

    toggleFlip: () => {
        app.darkstories.isFlipped = !app.darkstories.isFlipped;
        app.darkstories.renderCard();
    },

    toggleProgress: (type) => {
        if (!app.darkstories.currentCard) return;
        const id = app.darkstories.currentCard.id_unitario;
        const otherType = type === 'acertadas' ? 'aburridas' : 'acertadas';

        const idx = app.darkstories.progress[type].indexOf(id);
        if (idx === -1) {
            app.darkstories.progress[type].push(id);
            const otherIdx = app.darkstories.progress[otherType].indexOf(id);
            if (otherIdx !== -1) app.darkstories.progress[otherType].splice(otherIdx, 1);
        } else {
            app.darkstories.progress[type].splice(idx, 1);
        }

        app.darkstories.saveProgress();
    },

    updateTogglesUI: () => {
        if (!app.darkstories.currentCard) return;
        const id = app.darkstories.currentCard.id_unitario;
        const btnAcertada = document.getElementById('dsBtnAcertada');
        const btnAburrida = document.getElementById('dsBtnAburrida');

        if (btnAcertada && btnAcertada.classList && typeof btnAcertada.classList.toggle === 'function') {
            btnAcertada.classList.toggle('is-active', app.darkstories.progress.acertadas.includes(id));
        }
        if (btnAburrida && btnAburrida.classList && typeof btnAburrida.classList.toggle === 'function') {
            btnAburrida.classList.toggle('is-active', app.darkstories.progress.aburridas.includes(id));
        }
    },

    showLobbyView: () => {
        document.getElementById('dsLobbyView').classList.remove('hidden');
        document.getElementById('dsGameView').classList.add('hidden');
        document.getElementById('dsCompletedView').classList.add('hidden');
        app.darkstories.renderCategoryGrid();
    },

    showGameView: () => {
        document.getElementById('dsLobbyView').classList.add('hidden');
        document.getElementById('dsGameView').classList.remove('hidden');
        document.getElementById('dsCompletedView').classList.add('hidden');
    },

    showCompletedView: () => {
        document.getElementById('dsLobbyView').classList.add('hidden');
        document.getElementById('dsGameView').classList.add('hidden');
        document.getElementById('dsCompletedView').classList.remove('hidden');
        app.darkstories.renderCompletedList();
    },

    renderCompletedList: () => {
        const list = document.getElementById('dsCompletedList');
        if (!list) return;
        const allCompletedIds = [...app.darkstories.progress.acertadas, ...app.darkstories.progress.aburridas];

        if (allCompletedIds.length === 0) {
            list.innerHTML = "<p class='ds-empty-note'>No has completado ninguna historia aún.</p>";
            return;
        }

        let html = '';
        allCompletedIds.forEach(id => {
            const story = app.darkstories.fullCatalog.find(c => c.id_unitario === id);
            if (!story) return;

            const isAcertada = app.darkstories.progress.acertadas.includes(id);
            const statusIcon = isAcertada ? '✅' : '🥱';
            const stateClass = isAcertada ? 'is-acertada' : 'is-aburrida';

            html += `
                <div class="ds-completed-item ${stateClass}">
                    <div>
                        <div class="ds-completed-name">${statusIcon} ${window.escapeHtml(story.nombre)}</div>
                        <div class="ds-completed-cat">${window.escapeHtml(story.categoria)}</div>
                    </div>
                    <button type="button" class="ds-unmark-btn" data-story-id="${window.escapeHtml(id)}" onclick="app.darkstories.unmarkStory(this.dataset.storyId)" aria-label="Desmarcar historia">✖</button>
                </div>
            `;
        });
        list.innerHTML = html || "<p class='ds-empty-note'>No has completado ninguna historia aún.</p>";
    },

    unmarkStory: (id) => {
        app.darkstories.progress.acertadas = app.darkstories.progress.acertadas.filter(x => x !== id);
        app.darkstories.progress.aburridas = app.darkstories.progress.aburridas.filter(x => x !== id);
        app.darkstories.saveProgress();
        app.darkstories.renderCompletedList();
    },

    clearAllCompleted: () => {
        if (confirm("¿Estás seguro de que quieres borrar tu progreso en todas las historias?")) {
            app.darkstories.progress = { acertadas: [], aburridas: [] };
            app.darkstories.saveProgress();
            app.darkstories.renderCompletedList();
        }
    }
};

socket.on('darkstories_catalog', (data) => {
    app.darkstories.fullCatalog = Array.isArray(data) ? data : [];
    app.darkstories.loadProgress();
    app.darkstories.setDifficulty(app.darkstories.currentDifficulty || 'ALL');
});
