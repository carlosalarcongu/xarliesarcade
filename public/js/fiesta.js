window.app = window.app || {};

(function() {
    const FIESTA_DATA = {
    "ORACULO": [
        "El jugador más bajo bebe 2 tragos.",
        "{target} debe imitar a {player} hasta el siguiente turno.",
        "Todos beben, pero {target} bebe doble por ser el elegido.",
        "{player} y {target} deben mirarse a los ojos 10s. El primero que ría bebe.",
        "El que tenga menos batería en el móvil bebe 3 tragos.",
        "{target}, confiésalo: ¿Cuál es el peor regalo que has fingido que te gustaba?",
        "Guerra de pulgares entre {player} y {target}. El perdedor bebe.",
        "El último en tocar su nariz bebe.",
        "{target} es el nuevo 'Rey': si él bebe, todos beben.",
        "Ronda de 'Yo nunca': {player} empieza.",
        "El Oráculo decreta: Silencio absoluto hasta el próximo turno. Quien hable, fondo.",
        "{target}, ¿con quién de aquí sobrevivirías a un apocalipsis zombie? El resto bebe por inútiles."
    ],
    "RONDA_5S": [
        "3 Excusas para no ir a trabajar",
        "3 Cosas que no deberías decir en una primera cita",
        "3 Maneras de ocultar un cadáver",
        "3 Nombres de actores porno (o parecidos)",
        "3 Cosas que harías si fueras invisible",
        "3 Insultos en otro idioma",
        "3 Razones para cortar con alguien por WhatsApp",
        "3 Sitios donde NO deberías tener sexo",
        "3 Cosas ilegales que has hecho (o harías)",
        "3 Búsquedas vergonzosas en Google"
    ],
    "LA_PUERTA": [
        "¿Qué es algo de ti que cambiarías si pudieras?",
        "¿Cuál es el error que sigues cometiendo una y otra vez?",
        "¿Crees que eres una buena persona? ¿Por qué?",
        "Si murieras hoy, ¿de qué te arrepentirías más?",
        "¿Qué opinión tienes que sabes que te cancelaría en Twitter?",
        "¿Has roto el corazón a alguien a propósito?",
        "¿Cuál es tu rasgo más tóxico?",
        "¿Qué envidias secretamente de la persona a tu derecha?",
        "¿Cuándo fue la última vez que lloraste y por qué?",
        "¿Prefieres ser respetado o querido? Sé honesto."
    ],
    "ACUSADO": {
        "actions": [
            "Verdad: ¿Cuál es tu mayor inseguridad física?",
            "Reto: Deja que el grupo envíe un mensaje a quien quieran desde tu móvil.",
            "Confesión: Di el nombre de alguien de aquí que te haya atraído alguna vez.",
            "Reto: Haz un baile sexy sin música durante 15 segundos.",
            "Verdad: ¿Cuánto es lo máximo que has gastado en algo estúpido?",
            "Reto: Lame el codo de la persona a tu izquierda (o bebe 5 tragos).",
            "Confesión: ¿Qué es lo peor que has hecho en el trabajo/clase?",
            "Reto: Foto vergonzosa a Instagram Stories durante 10 minutos."
        ]
    }
};
    const STORAGE_KEY = 'arcade_fiesta_local_players';

    app.fiesta = {
        players: [],
        currentGame: 'MENU',
        timerInterval: null,
        puertaVotes: { fake: 0, honest: 0, brutal: 0 },
        conexionVotes: { tension: 0, nada: 0 },
        decks: {},

        init: () => {
            app.fiesta.loadPlayers();
            app.fiesta.renderPlayers();
            app.fiesta.selectGame('MENU');
        },

        loadPlayers: () => {
            try {
                const raw = localStorage.getItem(STORAGE_KEY);
                const parsed = raw ? JSON.parse(raw) : [];
                app.fiesta.players = Array.isArray(parsed) ? parsed.filter(x => typeof x === 'string' && x.trim()) : [];
            } catch (e) {
                app.fiesta.players = [];
            }
        },

        savePlayers: () => {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(app.fiesta.players));
            } catch (e) {}
            app.fiesta.renderPlayers();
        },

        addPlayer: () => {
            const inp = document.getElementById('fiestaPlayerInput');
            if (!inp) return;
            const val = inp.value.trim().slice(0, 24);
            if (!val) return;
            if (!app.fiesta.players.some(p => p.toLowerCase() === val.toLowerCase())) {
                app.fiesta.players.push(val);
                app.fiesta.savePlayers();
            }
            inp.value = '';
            inp.focus();
        },

        removePlayer: (idx) => {
            app.fiesta.players.splice(idx, 1);
            app.fiesta.savePlayers();
        },

        renderPlayers: () => {
            const listEl = document.getElementById('fiestaPlayersList');
            const countEl = document.getElementById('fiestaCount');
            const pool = app.fiesta.getActivePool();
            if (countEl) countEl.innerText = pool.length;
            if (!listEl) return;

            listEl.innerHTML = '';
            if (app.fiesta.players.length === 0) {
                const empty = document.createElement('span');
                empty.style.cssText = 'font-size:0.8em; color:var(--text-muted); font-style:italic;';
                empty.textContent = 'Añade los nombres de quienes están contigo (opcional)';
                listEl.appendChild(empty);
                return;
            }
            app.fiesta.players.forEach((name, i) => {
                const pill = document.createElement('span');
                pill.style.cssText = 'display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px; background:var(--glass-subsurface); border:1px solid var(--border-card); font-size:0.85em; font-weight:bold;';

                const label = document.createElement('span');
                label.textContent = name;

                const delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.textContent = '✕';
                delBtn.style.cssText = 'background:none; border:none; color:var(--accent-red); font-weight:900; cursor:pointer; padding:0 2px; box-shadow:none;';
                delBtn.onclick = () => app.fiesta.removePlayer(i);

                pill.appendChild(label);
                pill.appendChild(delBtn);
                listEl.appendChild(pill);
            });
        },

        getActivePool: () => {
            if (app.fiesta.players.length > 0) return [...app.fiesta.players];
            const host = (app.myPlayerName && app.myPlayerName !== 'Anónimo') ? app.myPlayerName : 'Jugador 1';
            return [host, 'Jugador 2', 'Jugador 3', 'Jugador 4'];
        },

        pickPair: () => {
            const pool = app.fiesta.getActivePool();
            const i1 = Math.floor(Math.random() * pool.length);
            let i2 = Math.floor(Math.random() * pool.length);
            if (pool.length > 1) {
                while (i2 === i1) i2 = Math.floor(Math.random() * pool.length);
            }
            return [pool[i1], pool[i2]];
        },

        drawFromDeck: (key) => {
            const source = FIESTA_DATA[key] || [];
            if (source.length === 0) return '';
            if (!app.fiesta.decks[key] || app.fiesta.decks[key].length === 0) {
                const copy = [...source];
                for (let i = copy.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [copy[i], copy[j]] = [copy[j], copy[i]];
                }
                app.fiesta.decks[key] = copy;
            }
            return app.fiesta.decks[key].pop();
        },

        clearTimers: () => {
            if (app.fiesta.timerInterval) {
                clearInterval(app.fiesta.timerInterval);
                app.fiesta.timerInterval = null;
            }
        },

        hideAllSubScreens: () => {
            const ids = [
                'fiestaMenu', 'fiestaGameORACULO', 'fiestaGameRONDA',
                'fiestaGamePUERTA', 'fiestaGameACUSADO',
                'fiestaGameCONEXION', 'fiestaGameCADENA'
            ];
            ids.forEach(id => {
                const el = document.getElementById(id);
                if (el) el.classList.add('hidden');
            });
        },

        selectGame: (game) => {
            app.fiesta.clearTimers();
            app.fiesta.currentGame = game || 'MENU';
            app.fiesta.hideAllSubScreens();

            const map = {
                'MENU': 'fiestaMenu',
                'ORACULO': 'fiestaGameORACULO',
                'RONDA': 'fiestaGameRONDA',
                'PUERTA': 'fiestaGamePUERTA',
                'ACUSADO': 'fiestaGameACUSADO',
                'CONEXION': 'fiestaGameCONEXION',
                'CADENA': 'fiestaGameCADENA'
            };
            const target = document.getElementById(map[app.fiesta.currentGame] || 'fiestaMenu');
            if (target) target.classList.remove('hidden');

            if (app.fiesta.currentGame === 'RONDA') {
                document.getElementById('rondaActive')?.classList.add('hidden');
                document.getElementById('rondaIdle')?.classList.remove('hidden');
            } else if (app.fiesta.currentGame === 'PUERTA') {
                app.fiesta.puertaOpen();
            } else if (app.fiesta.currentGame === 'ACUSADO') {
                app.fiesta.acusadoSpin();
            } else if (app.fiesta.currentGame === 'CONEXION') {
                document.getElementById('conexionGazing')?.classList.add('hidden');
                document.getElementById('conexionVoting')?.classList.add('hidden');
                document.getElementById('conexionLobby')?.classList.remove('hidden');
            } else if (app.fiesta.currentGame === 'CADENA') {
                document.getElementById('cadenaPlaying')?.classList.add('hidden');
                document.getElementById('cadenaFailed')?.classList.add('hidden');
                document.getElementById('cadenaStart')?.classList.remove('hidden');
            }
        },

        oraculoSpin: () => {
            const template = app.fiesta.drawFromDeck('ORACULO') || '¡Todos beben!';
            const [p1, p2] = app.fiesta.pickPair();
            const esc = window.escapeHtml || (s => s);
            const text = template
                .replace(/\{player\}/g, `<strong>${esc(p1)}</strong>`)
                .replace(/\{target\}/g, `<strong>${esc(p2)}</strong>`);
            const el = document.getElementById('oraculoText');
            if (el) el.innerHTML = text;
        },

        rondaSpin: () => {
            app.fiesta.clearTimers();
            const cat = app.fiesta.drawFromDeck('RONDA_5S');
            const [victim] = app.fiesta.pickPair();
            let count = 5;

            const active = document.getElementById('rondaActive');
            const idle = document.getElementById('rondaIdle');
            const timerEl = document.getElementById('rondaTimer');
            const catEl = document.getElementById('rondaCategory');
            const vicEl = document.getElementById('rondaVictim');

            if (catEl) catEl.innerText = cat;
            if (vicEl) vicEl.innerText = victim;
            if (timerEl) timerEl.innerText = count;
            if (active) active.classList.remove('hidden');
            if (idle) idle.classList.add('hidden');

            app.fiesta.timerInterval = setInterval(() => {
                count -= 1;
                if (timerEl) timerEl.innerText = Math.max(0, count);
                if (count <= 0) {
                    app.fiesta.clearTimers();
                    if (active) active.classList.add('hidden');
                    if (idle) idle.classList.remove('hidden');
                }
            }, 1000);
        },

        puertaOpen: () => {
            const q = app.fiesta.drawFromDeck('LA_PUERTA');
            const [victim] = app.fiesta.pickPair();
            app.fiesta.puertaVotes = { fake: 0, honest: 0, brutal: 0 };

            const qEl = document.getElementById('puertaQuestion');
            const vEl = document.getElementById('puertaVictim');
            if (qEl) qEl.innerText = q;
            if (vEl) vEl.innerText = victim;
            app.fiesta.renderPuertaVotes();
        },

        puertaVote: (v) => {
            if (app.fiesta.puertaVotes[v] !== undefined) {
                app.fiesta.puertaVotes[v] += 1;
                app.fiesta.renderPuertaVotes();
            }
        },

        renderPuertaVotes: () => {
            const vo = app.fiesta.puertaVotes;
            const b1 = document.getElementById('btnVoteFake');
            const b2 = document.getElementById('btnVoteHonest');
            const b3 = document.getElementById('btnVoteBrutal');
            if (b1) b1.innerText = `🤥 Falso (${vo.fake})`;
            if (b2) b2.innerText = `🙂 Honesto (${vo.honest})`;
            if (b3) b3.innerText = `🔥 Brutal (${vo.brutal})`;
        },

        acusadoSpin: () => {
            const [victim] = app.fiesta.pickPair();
            const task = app.fiesta.drawFromDeck('ACUSADO');
            const vicEl = document.getElementById('acusadoVictim');
            const tskEl = document.getElementById('acusadoTask');
            if (vicEl) vicEl.innerText = victim;
            if (tskEl) tskEl.innerText = task;
        },

        conexionStart: () => {
            app.fiesta.clearTimers();
            const [p1, p2] = app.fiesta.pickPair();
            app.fiesta.conexionVotes = { tension: 0, nada: 0 };
            let count = 7;

            const g = document.getElementById('conexionGazing');
            const v = document.getElementById('conexionVoting');
            const l = document.getElementById('conexionLobby');
            const pEl = document.getElementById('conexionPlayers');
            const tEl = document.getElementById('conexionTimer');

            if (pEl) pEl.innerText = `${p1} 👁️ ${p2}`;
            if (tEl) tEl.innerText = count;
            g?.classList.remove('hidden');
            v?.classList.add('hidden');
            l?.classList.add('hidden');

            app.fiesta.timerInterval = setInterval(() => {
                count -= 1;
                if (tEl) tEl.innerText = Math.max(0, count);
                if (count <= 0) {
                    app.fiesta.clearTimers();
                    g?.classList.add('hidden');
                    v?.classList.remove('hidden');
                    app.fiesta.renderConexionVotes();
                }
            }, 1000);
        },

        conexionVote: (vote) => {
            if (app.fiesta.conexionVotes[vote] !== undefined) {
                app.fiesta.conexionVotes[vote] += 1;
                app.fiesta.renderConexionVotes();
            }
        },

        renderConexionVotes: () => {
            const votes = app.fiesta.conexionVotes;
            const b1 = document.getElementById('btnVoteTension');
            const b2 = document.getElementById('btnVoteNada');
            if (b1) b1.innerText = `🔥 SÍ (${votes.tension})`;
            if (b2) b2.innerText = `❄️ NO (${votes.nada})`;
        },

        cadenaStart: () => {
            const word = app.fiesta.drawFromDeck('CADENA');
            const wEl = document.getElementById('cadenaWord');
            if (wEl) wEl.innerText = word;
            document.getElementById('cadenaPlaying')?.classList.remove('hidden');
            document.getElementById('cadenaFailed')?.classList.add('hidden');
            document.getElementById('cadenaStart')?.classList.add('hidden');
        },

        cadenaFail: () => {
            document.getElementById('cadenaPlaying')?.classList.add('hidden');
            document.getElementById('cadenaFailed')?.classList.remove('hidden');
            document.getElementById('cadenaStart')?.classList.add('hidden');
        }
    };
})();
