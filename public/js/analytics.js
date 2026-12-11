// Xarlie's Arcade · analytics (solo administradores; el servidor lo valida).
//
// Pensado para leerse de un vistazo:
// - Resumen arriba: usuarios, visitas, activos hoy y en 7 días, juego estrella.
// - Periodo con botones rápidos (esta semana, la anterior, global) y el
//   selector con todas las semanas.
// - Ranking de juegos por visitas.
// - Un solo buscador (nick, IP o sala) y orden (visitas, última visita, nombre).
// - Lista compacta: una fila por jugador que se despliega con el detalle
//   (IPs, salas recientes, navegador y borrado de registros).
// Todo el texto que viene de usuarios se escapa.

window.app = window.app || {};

(function () {
    const esc = value => (typeof window.escapeHtml === 'function'
        ? window.escapeHtml(String(value ?? ''))
        : String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

    const ROOM_LABELS = {
        impostor: 'El Impostor', tabu: 'Tabú', guerra7: 'Guerra 7', elmas: 'El MÁS...', orden: 'Orden',
        anecdotas: 'Anécdotas', cifrasyletras: 'Cifras y Letras', pinturilloImp: 'El Falso Artista',
        torres: 'Torres', contexto: 'Contexto', wordle: 'Wordle', sudoku: 'Sudoku', fiesta: 'Fiesta',
        darkstories: 'Dark Stories', trivial: 'Trivial', consejo: 'Consejo', torneos: 'Torneos',
        give: 'Give XP', feedback: 'Feedback', mus: 'Mus', fifa: 'FIFA', beber: 'Beber',
        tierlist: 'Tier List', lobo: 'El Lobo', points: 'Xarcoins', analytics: 'Analytics',
        perfilia: 'PERFILIA', unanimix: 'UNANIMIX', axf: 'A-X-F', subastax: 'SUBASTAX'
    };
    const roomLabel = room => ROOM_LABELS[room] || room;

    function isoWeek(date) {
        const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
        const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
        const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
        return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
    }

    function relativeTime(iso) {
        const time = new Date(iso).getTime();
        if (!Number.isFinite(time)) return '—';
        const minutes = Math.round((Date.now() - time) / 60000);
        if (minutes < 1) return 'ahora';
        if (minutes < 60) return `hace ${minutes} min`;
        const hours = Math.round(minutes / 60);
        if (hours < 24) return `hace ${hours} h`;
        const days = Math.round(hours / 24);
        if (days < 30) return `hace ${days} d`;
        return new Date(time).toLocaleDateString('es-ES');
    }

    const analytics = {
        data: {},
        currentWeek: 'ALL',
        query: '',
        sort: 'visits',

        isAdmin: () => {
            if (!app.myPlayerName) return false;
            const lower = app.myPlayerName.toLowerCase();
            return lower === 'xarlie';
        },

        init: () => {
            if (!analytics.isAdmin()) {
                alert('Acceso denegado. Solo administradores.');
                app.goBackToHub(false);
                return;
            }
            socket.emit('analytics_requestData', { admin: app.myPlayerName });
        },

        setWeek: week => {
            analytics.currentWeek = week || 'ALL';
            const select = document.getElementById('analyticsWeekSelect');
            if (select) select.value = analytics.data[analytics.currentWeek] ? analytics.currentWeek : 'ALL';
            analytics.render();
        },

        // Compatibilidad con el onchange del selector de la vista.
        changeWeek: () => {
            const select = document.getElementById('analyticsWeekSelect');
            analytics.setWeek(select ? select.value : 'ALL');
        },

        setQuery: value => {
            analytics.query = String(value || '').trim().toLowerCase();
            analytics.renderList();
        },

        setSort: value => {
            analytics.sort = value;
            analytics.renderList();
        },

        // En «Global» se suman todas las semanas por jugador.
        getAggregatedData: () => {
            if (analytics.currentWeek !== 'ALL') return analytics.data[analytics.currentWeek] || [];
            const users = new Map();
            for (const week of Object.values(analytics.data)) {
                for (const u of week) {
                    const current = users.get(u.name);
                    if (!current) {
                        users.set(u.name, { ...u, ips: [...(u.ips || [])], recentRooms: [...(u.recentRooms || [])] });
                        continue;
                    }
                    current.visits += u.visits;
                    current.ips = [...new Set([...current.ips, ...(u.ips || [])])];
                    current.recentRooms = [...(u.recentRooms || []), ...current.recentRooms];
                    if (new Date(u.lastVisit) > new Date(current.lastVisit)) {
                        current.lastVisit = u.lastVisit;
                        current.userAgent = u.userAgent;
                    }
                }
            }
            return [...users.values()];
        },

        render: () => {
            analytics.renderPeriods();
            analytics.renderSummary();
            analytics.renderList();
        },

        renderPeriods: () => {
            const box = document.getElementById('analyticsPeriods');
            if (!box) return;
            const thisWeek = isoWeek(new Date());
            const lastWeek = isoWeek(new Date(Date.now() - 7 * 86400000));
            const options = [
                ['ALL', '🌍 Global'],
                [thisWeek, '📅 Esta semana'],
                [lastWeek, '⏮ Semana pasada']
            ];
            box.innerHTML = options.map(([value, label]) => `
                <button type="button" class="analytics-chip${analytics.currentWeek === value ? ' is-active' : ''}"
                    data-week="${esc(value)}" ${value !== 'ALL' && !analytics.data[value] ? 'disabled title="Sin datos"' : ''}>${label}</button>
            `).join('');
            box.querySelectorAll('[data-week]').forEach(button => {
                button.addEventListener('click', () => analytics.setWeek(button.dataset.week));
            });
        },

        renderSummary: () => {
            const box = document.getElementById('analyticsSummary');
            if (!box) return;
            const users = analytics.getAggregatedData();
            const visits = users.reduce((sum, u) => sum + (Number(u.visits) || 0), 0);
            const now = Date.now();
            const today = new Date().toDateString();
            const activeToday = users.filter(u => new Date(u.lastVisit).toDateString() === today).length;
            const active7 = users.filter(u => now - new Date(u.lastVisit).getTime() <= 7 * 86400000).length;

            const roomCounts = new Map();
            for (const u of users) {
                for (const room of u.recentRooms || []) roomCounts.set(room, (roomCounts.get(room) || 0) + 1);
            }
            const ranking = [...roomCounts.entries()].sort((a, b) => b[1] - a[1]);
            const top = ranking[0];
            const max = top ? top[1] : 1;

            box.innerHTML = `
                <div class="analytics-kpis">
                    <div><strong>${users.length}</strong><span>Usuarios</span></div>
                    <div><strong>${visits}</strong><span>Visitas</span></div>
                    <div><strong>${activeToday}</strong><span>Activos hoy</span></div>
                    <div><strong>${active7}</strong><span>Activos 7 días</span></div>
                </div>
                <div class="analytics-card">
                    <h4>🎮 Juegos más visitados${top ? ` · estrella: ${esc(roomLabel(top[0]))}` : ''}</h4>
                    ${ranking.length ? ranking.slice(0, 8).map(([room, count]) => `
                        <button type="button" class="analytics-bar" data-room="${esc(room)}" title="Filtrar por ${esc(roomLabel(room))}">
                            <span class="analytics-bar-label">${esc(roomLabel(room))}</span>
                            <span class="analytics-bar-track"><i style="width:${Math.max(4, Math.round(count / max * 100))}%"></i></span>
                            <span class="analytics-bar-value">${count}</span>
                        </button>`).join('') : '<p class="analytics-empty">Sin visitas a juegos en este periodo.</p>'}
                </div>
            `;
            box.querySelectorAll('[data-room]').forEach(button => {
                button.addEventListener('click', () => {
                    const input = document.getElementById('analyticsSearch');
                    if (input) input.value = button.dataset.room;
                    analytics.setQuery(button.dataset.room);
                });
            });
        },

        renderList: () => {
            const box = document.getElementById('analyticsResultsArea');
            if (!box) return;
            const q = analytics.query;
            let users = analytics.getAggregatedData().filter(u => {
                if (!q) return true;
                return String(u.name).toLowerCase().includes(q) ||
                    (u.ips || []).some(ip => String(ip).toLowerCase().includes(q)) ||
                    (u.recentRooms || []).some(room => String(room).toLowerCase().includes(q) || roomLabel(room).toLowerCase().includes(q));
            });

            const sorters = {
                visits: (a, b) => b.visits - a.visits,
                recent: (a, b) => new Date(b.lastVisit) - new Date(a.lastVisit),
                name: (a, b) => String(a.name).localeCompare(String(b.name), 'es')
            };
            users.sort(sorters[analytics.sort] || sorters.visits);

            const count = document.getElementById('analyticsCount');
            if (count) count.textContent = `${users.length} ${users.length === 1 ? 'jugador' : 'jugadores'}`;

            if (!users.length) {
                box.innerHTML = '<p class="analytics-empty">Ningún jugador coincide con la búsqueda.</p>';
                return;
            }

            box.innerHTML = users.map((u, index) => {
                const rooms = [...new Set(u.recentRooms || [])];
                return `
                <details class="analytics-row">
                    <summary>
                        <span class="analytics-row-name">${esc(u.name)}</span>
                        <span class="analytics-row-when">${esc(relativeTime(u.lastVisit))}</span>
                        <span class="analytics-row-visits">${Number(u.visits) || 0}</span>
                    </summary>
                    <div class="analytics-row-body">
                        <div><b>Última visita:</b> ${esc(new Date(u.lastVisit).toLocaleString('es-ES'))}</div>
                        <div><b>Juegos recientes:</b> ${rooms.length ? rooms.map(r => `<span class="analytics-tag">${esc(roomLabel(r))}</span>`).join(' ') : 'ninguno'}</div>
                        <div><b>IPs:</b> ${(u.ips || []).map(ip => `<code>${esc(ip)}</code>`).join(' ') || 'desconocida'}</div>
                        <div class="analytics-ua">${esc(u.userAgent || '')}</div>
                        <div class="analytics-row-actions">
                            <button type="button" data-delete="last" data-index="${index}">🗑️ Borrar último registro</button>
                            <button type="button" data-delete="all" data-index="${index}" class="is-danger">🚨 Borrar todo su historial</button>
                        </div>
                    </div>
                </details>`;
            }).join('');

            box.querySelectorAll('[data-delete]').forEach(button => {
                button.addEventListener('click', () => {
                    const user = users[Number(button.dataset.index)];
                    if (user) app.deleteAnalyticsRecord(user.name, button.dataset.delete);
                });
            });
        },

        // Compatibilidad con llamadas antiguas.
        renderControls: () => analytics.render(),
        renderResults: () => analytics.renderList()
    };

    window.app.analytics = analytics;

    socket.on('analytics_data', data => {
        analytics.data = data && typeof data === 'object' ? data : {};

        const select = document.getElementById('analyticsWeekSelect');
        if (select) {
            const weeks = Object.keys(analytics.data).sort((a, b) => b.localeCompare(a));
            select.replaceChildren(...[['ALL', '🌍 Global (todas las semanas)'], ...weeks.map(w => [w, `📅 Semana ${w}`])].map(([value, label]) => {
                const option = document.createElement('option');
                option.value = value;
                option.textContent = label;
                return option;
            }));
            if (!analytics.data[analytics.currentWeek]) analytics.currentWeek = 'ALL';
            select.value = analytics.currentWeek;
        }

        analytics.render();
    });
})();
