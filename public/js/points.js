// public/js/points.js
(function () {
    function updateDatalist(knownPlayers) {
        const dl = document.getElementById("pointsKnownPlayersList");
        if (!dl || !Array.isArray(knownPlayers)) return;

        dl.innerHTML = knownPlayers
            .map(p => `<option value="${window.escapeHtml(p)}"></option>`)
            .join("");
    }

    window.app = window.app || {};

    app.points = {
        leaderboard: [],
        knownPlayers: [],

        init: () => {
            app.points.load();
        },

        load: () => {
            if (!socket || !socket.connected) return;

            socket.emit("points:getLeaderboard", { limit: 100 }, res => {
                if (!res || !res.success) return;

                app.points.leaderboard = Array.isArray(res.leaderboard)
                    ? res.leaderboard : [];

                app.points.knownPlayers = Array.isArray(res.knownPlayers)
                    ? res.knownPlayers : [];

                updateDatalist(app.points.knownPlayers);
                app.points.render();
            });
        },

        loadAdminCandidates: () => {
            if (!socket || !socket.connected) return;

            socket.emit("points:getLeaderboard", { limit: 100 }, res => {
                if (res?.success && Array.isArray(res.knownPlayers)) {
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
                return alert("Introduce una cantidad entera de xarcoins distinta de 0.");
            }

            const sessionToken = localStorage.getItem("arcade_session_token")
                || app.sessionToken || "";

            socket.emit("points:award", {
                player: cleanPlayer,
                points: numPoints,
                source: source || "manual",
                room: String(room || "").trim(),
                reason: String(reason || "").trim(),
                sessionToken
            }, res => {
                if (!res || !res.success) {
                    return alert("❌ " + (res?.error || "No se pudieron registrar los xarcoins."));
                }

                if (typeof onSuccess === "function") onSuccess(res);

                app.points.load();

                if (app.regAdmin && app.currentScreenId === "authAdminScreen") {
                    app.regAdmin.load();
                }
            });
        },

        submitFromAdmin: () => {
            const playerEl = document.getElementById("ptsAdminPlayerInput");
            const amountEl = document.getElementById("ptsAdminAmountInput");
            const sourceEl = document.getElementById("ptsAdminSourceInput");
            const roomEl = document.getElementById("ptsAdminRoomInput");
            const reasonEl = document.getElementById("ptsAdminReasonInput");

            app.points.award({
                player: playerEl?.value,
                points: amountEl?.value,
                source: sourceEl?.value,
                room: roomEl?.value,
                reason: reasonEl?.value
            }, res => {
                if (amountEl) amountEl.value = "";
                if (reasonEl) reasonEl.value = "";

                alert(`✅ ${res.entry.points > 0 ? "+" : ""}${res.entry.points} xarcoins registrados para ${res.entry.player} (Saldo total: ${res.totalPoints} xarcoins).`);
            });
        },

        render: () => {
            const podiumEl = document.getElementById("pointsPodiumContainer");
            const listEl = document.getElementById("pointsLeaderboardContainer");
            const countBadge = document.getElementById("pointsTotalPlayersBadge");

            if (!listEl) return;

            const query = (
                document.getElementById("pointsPlayerSearch")?.value || ""
            ).trim().toLowerCase();

            const filtered = query
                ? app.points.leaderboard.filter(row => row.player.includes(query))
                : app.points.leaderboard;

            if (countBadge) {
                countBadge.textContent = `${filtered.length} jugador(es)`;
            }

            if (podiumEl) {
                const top3 = app.points.leaderboard.slice(0, 3);

                if (!query && top3.length) {
                    const medals = ["🥇", "🥈", "🥉"];
                    const borders = ["#f1c40f", "#cbd5e1", "#d97706"];

                    podiumEl.innerHTML =
                        `<div style="display:grid; grid-template-columns:repeat(${top3.length},minmax(0,1fr)); gap:8px;">` +
                        top3.map((item, idx) => {
                            const av = window.UserAvatar
                                ? window.UserAvatar.render(item.player, 42) : "";

                            const ptsColor = item.totalPoints >= 0
                                ? "#22c55e" : "#ef4444";

                            return `
                                <div class="card" style="margin:0; padding:12px 6px; border:1.5px solid ${borders[idx]}; text-align:center; min-width:0; overflow:hidden;">
                                    <div style="font-size:1.35em; margin-bottom:4px;">${medals[idx]}</div>
                                    <div style="margin-bottom:6px;">${av}</div>
                                    <div data-avatar-user="${window.escapeHtml(item.player)}" style="font-weight:800; font-size:0.9em; overflow-wrap:anywhere; cursor:pointer;">${window.UserAvatar && typeof window.UserAvatar.renderName === "function" ? window.UserAvatar.renderName(item.player) : window.escapeHtml(item.player)}</div>
                                    <div style="font-weight:900; font-size:1.15em; line-height:1.15; color:${ptsColor}; margin-top:3px; overflow-wrap:anywhere;">${item.totalPoints}<div style="font-size:0.62em; font-weight:800; opacity:0.85;">xarcoins</div></div>
                                </div>
                            `;
                        }).join("") +
                        `</div>`;
                } else {
                    podiumEl.innerHTML = "";
                }
            }

            if (!filtered.length) {
                listEl.innerHTML = `
                    <div style="text-align:center; padding:18px; color:var(--text-muted,#94a3b8);">
                        No hay jugadores para mostrar.
                    </div>`;
                return;
            }

            const myName = (app.myPlayerName || "").trim().toLowerCase();

            listEl.innerHTML = filtered.map(row => {
                const isMe = myName && row.player === myName;
                const av = window.UserAvatar
                    ? window.UserAvatar.render(row.player, 28) : "";

                const ptsColor = row.totalPoints >= 0
                    ? "#22c55e" : "#ef4444";

                const posBadge = row.rank === 1 ? "🥇"
                    : row.rank === 2 ? "🥈"
                    : row.rank === 3 ? "🥉"
                    : `#${row.rank}`;

                return `
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:9px 10px; border-radius:10px; margin-bottom:6px; background:${isMe ? "rgba(241,196,15,0.14)" : "rgba(255,255,255,0.04)"}; border:1px solid ${isMe ? "rgba(241,196,15,0.45)" : "rgba(148,163,184,0.14)"};">
                        <div style="display:flex; align-items:center; gap:9px; flex:1 1 auto; min-width:0;">
                            <span style="font-weight:900; min-width:30px; flex-shrink:0; text-align:center; color:#f1c40f;">${posBadge}</span>
                            ${av}
                            <div data-avatar-user="${window.escapeHtml(row.player)}" style="min-width:0; font-weight:800; font-size:0.92em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; cursor:pointer;">
                                ${window.UserAvatar && typeof window.UserAvatar.renderName === "function" ? window.UserAvatar.renderName(row.player) : window.escapeHtml(row.player)}
                            </div>
                        </div>
                        <div style="font-weight:900; font-size:1.05em; color:${ptsColor}; flex-shrink:0; white-space:nowrap;">
                            ${row.totalPoints} <span style="font-size:0.72em; font-weight:800;">xarcoins</span>
                        </div>
                    </div>`;
            }).join("");
        }
    };

    if (socket) {
        socket.on("points:updated", () => {
            if (app.currentScreenId === "pointsScreen") {
                app.points.load();
            }

            if (app.currentScreenId === "profileScreen" &&
                typeof app.renderProfileScreen === "function") {
                app.renderProfileScreen();
            }
        });
    }
})();
