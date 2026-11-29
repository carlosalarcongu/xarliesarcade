// public/js/points.js
(function () {
    const SOURCE_LABELS = {
        manual: "👑 Manual",
        torneos: "🏆 Torneos",
        juego: "🎮 Juego",
        bonus: "✨ Bonus",
        penalizacion: "⚠️ Penalización"
    };

    function formatShortDate(raw) {
        if (!raw) return "";
        const d = new Date(raw);
        if (Number.isNaN(d.getTime())) return String(raw).slice(0, 16);
        const pad = (n) => String(n).padStart(2, "0");
        return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }

    function updateDatalist(knownPlayers) {
        const dl = document.getElementById("pointsKnownPlayersList");
        if (!dl || !Array.isArray(knownPlayers)) return;
        dl.innerHTML = knownPlayers
            .map((p) => `<option value="${window.escapeHtml(p)}"></option>`)
            .join("");
    }

    window.app = window.app || {};
    app.points = {
        leaderboard: [],
        recentMovements: [],
        knownPlayers: [],

        init: () => {
            const rank = typeof app.getUserRank === "function" ? app.getUserRank() : { code: "ANONYMOUS" };
            const adminBox = document.getElementById("pointsAdminQuickBox");
            if (adminBox) {
                adminBox.classList.toggle("hidden", rank.code !== "ADMIN");
            }
            app.points.load();
        },

        load: () => {
            if (!socket || !socket.connected) return;
            const source = document.getElementById("pointsSourceFilter")?.value || "all";
            socket.emit("points:getLeaderboard", { source, limit: 100 }, (res) => {
                if (!res || !res.success) return;
                app.points.leaderboard = Array.isArray(res.leaderboard) ? res.leaderboard : [];
                app.points.recentMovements = Array.isArray(res.recentMovements) ? res.recentMovements : [];
                app.points.knownPlayers = Array.isArray(res.knownPlayers) ? res.knownPlayers : [];
                updateDatalist(app.points.knownPlayers);
                app.points.render();
            });
        },

        loadAdminCandidates: () => {
            if (!socket || !socket.connected) return;
            socket.emit("points:getLeaderboard", { source: "all", limit: 100 }, (res) => {
                if (res && res.success && Array.isArray(res.knownPlayers)) {
                    app.points.knownPlayers = res.knownPlayers;
                    updateDatalist(res.knownPlayers);
                }
            });
        },

        award: ({ player, points, source, room, reason }, onSuccess) => {
            const cleanPlayer = String(player || "").trim().toLowerCase();
            const numPoints = Number(points);
            if (!cleanPlayer) return alert("Indica el nombre del jugador.");
            if (!Number.isInteger(numPoints) || numPoints === 0) {
                return alert("Introduce una cantidad entera de puntos distinta de 0.");
            }
            const sessionToken = localStorage.getItem("arcade_session_token") || app.sessionToken || "";
            socket.emit(
                "points:award",
                {
                    player: cleanPlayer,
                    points: numPoints,
                    source: source || "manual",
                    room: String(room || "").trim(),
                    reason: String(reason || "").trim(),
                    sessionToken
                },
                (res) => {
                    if (!res || !res.success) {
                        return alert("❌ " + (res?.error || "No se pudieron registrar los puntos."));
                    }
                    if (typeof onSuccess === "function") onSuccess(res);
                    app.points.load();
                    if (app.regAdmin && app.currentScreenId === "authAdminScreen") {
                        app.regAdmin.load();
                    }
                }
            );
        },

        submitFromScreen: () => {
            const playerEl = document.getElementById("ptsScreenPlayerInput");
            const amountEl = document.getElementById("ptsScreenAmountInput");
            const sourceEl = document.getElementById("ptsScreenSourceInput");
            const roomEl = document.getElementById("ptsScreenRoomInput");
            const reasonEl = document.getElementById("ptsScreenReasonInput");
            app.points.award(
                {
                    player: playerEl?.value,
                    points: amountEl?.value,
                    source: sourceEl?.value,
                    room: roomEl?.value,
                    reason: reasonEl?.value
                },
                (res) => {
                    if (amountEl) amountEl.value = "";
                    if (reasonEl) reasonEl.value = "";
                    alert(`✅ Registrado: ${res.entry.points > 0 ? "+" : ""}${res.entry.points} pts a ${res.entry.player} (Total: ${res.totalPoints} pts)`);
                }
            );
        },

        submitFromAdmin: () => {
            const playerEl = document.getElementById("ptsAdminPlayerInput");
            const amountEl = document.getElementById("ptsAdminAmountInput");
            const sourceEl = document.getElementById("ptsAdminSourceInput");
            const roomEl = document.getElementById("ptsAdminRoomInput");
            const reasonEl = document.getElementById("ptsAdminReasonInput");
            app.points.award(
                {
                    player: playerEl?.value,
                    points: amountEl?.value,
                    source: sourceEl?.value,
                    room: roomEl?.value,
                    reason: reasonEl?.value
                },
                (res) => {
                    if (amountEl) amountEl.value = "";
                    if (reasonEl) reasonEl.value = "";
                    alert(`✅ ${res.entry.points > 0 ? "+" : ""}${res.entry.points} pts registrados para ${res.entry.player} (Saldo total: ${res.totalPoints} pts).`);
                }
            );
        },

        render: () => {
            const podiumEl = document.getElementById("pointsPodiumContainer");
            const listEl = document.getElementById("pointsLeaderboardContainer");
            const recentEl = document.getElementById("pointsRecentMovementsContainer");
            const countBadge = document.getElementById("pointsTotalPlayersBadge");
            if (!listEl) return;

            const query = (document.getElementById("pointsPlayerSearch")?.value || "").trim().toLowerCase();
            const filtered = query
                ? app.points.leaderboard.filter((r) => r.player.includes(query))
                : app.points.leaderboard;

            if (countBadge) {
                countBadge.textContent = `${filtered.length} jugador(es)`;
            }

            if (podiumEl) {
                const top3 = app.points.leaderboard.slice(0, 3);
                if (!query && top3.length > 0) {
                    const medals = ["🥇", "🥈", "🥉"];
                    const borders = ["#f1c40f", "#cbd5e1", "#d97706"];
                    podiumEl.innerHTML = `<div style="display:grid; grid-template-columns:repeat(${top3.length}, minmax(0, 1fr)); gap:8px;">` +
                        top3.map((item, idx) => {
                            const av = window.UserAvatar ? window.UserAvatar.render(item.player, 42) : "";
                            const ptsColor = item.totalPoints >= 0 ? "#22c55e" : "#ef4444";
                            return `
                                <div class="card" style="margin:0; padding:12px 8px; border:1.5px solid ${borders[idx]}; text-align:center;">
                                    <div style="font-size:1.35em; margin-bottom:4px;">${medals[idx]}</div>
                                    <div style="margin-bottom:6px;">${av}</div>
                                    <div style="font-weight:800; font-size:0.9em; word-break:break-word;">${window.escapeHtml(item.player)}</div>
                                    <div style="font-weight:900; font-size:1.15em; color:${ptsColor}; margin-top:3px;">${item.totalPoints} pts</div>
                                    <div style="font-size:0.7em; color:var(--text-muted, #94a3b8);">${item.movements} mov.</div>
                                </div>
                            `;
                        }).join("") +
                    `</div>`;
                } else {
                    podiumEl.innerHTML = "";
                }
            }

            if (filtered.length === 0) {
                listEl.innerHTML = `<div style="text-align:center; padding:18px; color:var(--text-muted, #94a3b8); font-size:0.88em;">No hay registros de puntos para mostrar.</div>`;
            } else {
                const myName = (app.myPlayerName || "").trim().toLowerCase();
                listEl.innerHTML = filtered.map((row) => {
                    const isMe = myName && row.player === myName;
                    const av = window.UserAvatar ? window.UserAvatar.render(row.player, 28) : "";
                    const ptsColor = row.totalPoints >= 0 ? "#22c55e" : "#ef4444";
                    const posBadge = row.rank === 1 ? "🥇" : row.rank === 2 ? "🥈" : row.rank === 3 ? "🥉" : `#${row.rank}`;
                    return `
                        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:9px 10px; border-radius:10px; margin-bottom:6px; background:${isMe ? "rgba(241, 196, 15, 0.14)" : "rgba(255,255,255,0.04)"}; border:1px solid ${isMe ? "rgba(241, 196, 15, 0.45)" : "rgba(148,163,184,0.14)"};">
                            <div style="display:flex; align-items:center; gap:9px; min-width:0;">
                                <span style="font-weight:900; min-width:30px; text-align:center; color:#f1c40f;">${posBadge}</span>
                                ${av}
                                <div style="min-width:0;">
                                    <div style="font-weight:800; font-size:0.92em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${window.escapeHtml(row.player)}</div>
                                    <div style="font-size:0.72em; color:var(--text-muted, #94a3b8);">${row.movements} movimiento(s)</div>
                                </div>
                            </div>
                            <div style="font-weight:900; font-size:1.05em; color:${ptsColor}; flex-shrink:0;">
                                ${row.totalPoints} pts
                            </div>
                        </div>
                    `;
                }).join("");
            }

            if (recentEl) {
                const movs = query
                    ? app.points.recentMovements.filter((m) => m.player.includes(query))
                    : app.points.recentMovements;

                if (movs.length === 0) {
                    recentEl.innerHTML = `<div style="text-align:center; padding:14px; color:var(--text-muted, #94a3b8); font-size:0.84em;">Sin movimientos recientes.</div>`;
                } else {
                    recentEl.innerHTML = movs.map((m) => {
                        const isPos = m.points >= 0;
                        const badgeColor = isPos ? "#22c55e" : "#ef4444";
                        const srcLabel = SOURCE_LABELS[m.source] || m.source;
                        const av = window.UserAvatar ? window.UserAvatar.render(m.player, 22) : "";
                        return `
                            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 10px; border-radius:9px; margin-bottom:6px; background:rgba(255,255,255,0.03); border-left:3px solid ${badgeColor};">
                                <div style="min-width:0; flex:1;">
                                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                                        ${av}
                                        <strong style="font-size:0.86em;">${window.escapeHtml(m.player)}</strong>
                                        <span style="font-size:0.72em; padding:2px 6px; border-radius:6px; background:rgba(148,163,184,0.16);">${window.escapeHtml(srcLabel)}</span>
                                        ${m.room ? `<span style="font-size:0.72em; color:#38bdf8;">· ${window.escapeHtml(m.room)}</span>` : ""}
                                    </div>
                                    ${m.reason ? `<div style="font-size:0.78em; color:var(--text-muted, #cbd5e1); margin-top:3px; word-break:break-word;">${window.escapeHtml(m.reason)}</div>` : ""}
                                    <div style="font-size:0.68em; color:var(--text-muted, #94a3b8); margin-top:2px;">${window.escapeHtml(formatShortDate(m.createdAt))}</div>
                                </div>
                                <div style="font-weight:900; font-size:0.96em; color:${badgeColor}; flex-shrink:0;">
                                    ${isPos ? "+" : ""}${m.points} pts
                                </div>
                            </div>
                        `;
                    }).join("");
                }
            }
        }
    };

    if (socket) {
        socket.on("points:updated", () => {
            if (app.currentScreenId === "pointsScreen") {
                app.points.load();
            }
            if (app.currentScreenId === "profileScreen" && typeof app.renderProfileScreen === "function") {
                app.renderProfileScreen();
            }
        });
    }
})();
