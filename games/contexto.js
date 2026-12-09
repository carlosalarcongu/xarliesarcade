'use strict';

// Contexto: adivinar la palabra del día por proximidad semántica.
//
// La distancia de cada palabra la da la API de contexto.me (como hasta
// ahora). Sobre eso, el servidor añade (docs/contexto/PISTAS_Y_RECOMPENSAS.md):
//
// - Pistas de pago (HINT_COST = 2 puntos del saldo del Arcade): devuelven una
//   palabra real, más cercana que la mejor del jugador y nunca la solución.
// - Recompensas por acertar el reto del día: +20 a todos, +20 al primero y
//   +10 al segundo. El orden es global y se asigna en una transacción.
// - Acertar un reto de un día pasado da PAST_SOLVE_REWARD (5) puntos, una vez
//   por reto (todos los retos históricos de contexto.me cuentan).
//
// Todo lo económico exige una cuenta verificada (la identidad sale del
// socket, nunca del nombre que envía el cliente) y usa el libro de puntos
// común (player_points).

const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const Database = require('better-sqlite3');
const { isSocketAdmin } = require('../lib/socketAuthorization');
const { ensurePlayerPointsTable } = require('../lib/playerPoints');
const { addRankBonus, publishRankBonus, consumeFreeHint, freeHintsLeft } = require('../lib/rankPerks');
const {
    ensureAccountPointsSchema,
    getAccountPointsTotal,
    getLegacyPlayerPointsTotal
} = require('../lib/accountPoints');
const {
    getDefaultNotificationCenter
} = require('../lib/arcadeNotifications');

const RANKING_FILE = path.join(__dirname, '../ranking_contexto.json');

const HINT_COST = 2;
// Palabras «verdes» (#0 a #300): las que se guardan como progreso del día.
const GREEN_MAX_DISTANCE = 300;
const PROGRESS_MAX_WORDS = 500;
const SOLVE_REWARD = 20;
const POSITION_BONUS = Object.freeze({ 1: 20, 2: 10 });
const PAST_SOLVE_REWARD = 5;
const FIRST_HINT_TARGET = 300;
const TIME_ZONE = 'Europe/Madrid';

// Referencia del número de reto: el 11-02-2026 (hora de Madrid) fue el #992.
// Es la misma que usaba el cliente; ahora la calcula el servidor.
const REFERENCE_DATE = '2026-02-11';
const REFERENCE_GAME_ID = 992;

// Configuración de Headers (User-Agent genérico)
const AXIOS_CONFIG = {
    headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': 'https://contexto.me/',
        'Origin': 'https://contexto.me'
    },
    timeout: 5000 // 5 segundos máximo de espera
};

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

function loadRanking() {
    try { if (fs.existsSync(RANKING_FILE)) return JSON.parse(fs.readFileSync(RANKING_FILE, 'utf8')); } catch (e) {} return {};
}

function saveRanking(data) {
    try { fs.writeFileSync(RANKING_FILE, JSON.stringify(data, null, 2)); } catch (e) {}
}

const RANKING_TOP = 5;

// Top 5 del ranking semanal y, si quien lo mira (sesión verificada) está
// fuera, su propia fila con su puesto real. Nunca se usa un nombre del cliente.
function buildRankingView(data, viewerName = '') {
    const sorted = Object.entries(data || {})
        .map(([name, pts]) => ({ name, pts: Number(pts) || 0 }))
        .sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name, 'es'))
        .map((entry, index) => ({ ...entry, rank: index + 1 }));
    const viewer = String(viewerName || '').trim().toLowerCase();
    const isViewer = entry => viewer !== '' && entry.name.trim().toLowerCase() === viewer;
    const view = sorted.slice(0, RANKING_TOP).map(entry => ({ ...entry, isMe: isViewer(entry) }));
    if (viewer && !view.some(entry => entry.isMe)) {
        const mine = sorted.find(isViewer);
        if (mine) view.push({ ...mine, isMe: true });
    }
    return view;
}

function addPoints(playerName, amount) {
    const ranking = loadRanking();
    if (!ranking[playerName]) ranking[playerName] = 0;
    ranking[playerName] += amount;
    saveRanking(ranking);
}

// --- Día y número de reto ---------------------------------------------------

function madridDateString(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(date);
    const get = type => parts.find(part => part.type === type)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
}

function utcMidnight(dateString) {
    const [year, month, day] = dateString.split('-').map(Number);
    return Date.UTC(year, month - 1, day);
}

function gameIdForDate(dateString) {
    const days = Math.round((utcMidnight(dateString) - utcMidnight(REFERENCE_DATE)) / 86400000);
    return REFERENCE_GAME_ID + days;
}

function getTodayGameId(now = new Date()) {
    return gameIdForDate(madridDateString(now));
}

// --- API de contexto.me -----------------------------------------------------

const wordCache = new Map();

async function fetchWordDistance(gameId, word) {
    const cleanWord = word.toLowerCase().trim();
    const cacheKey = `${gameId}_${cleanWord}`;

    if (wordCache.has(cacheKey)) return wordCache.get(cacheKey);

    const url = `https://api.contexto.me/machado/es/game/${gameId}/${encodeURIComponent(cleanWord)}`;
    console.log(`[Contexto] API Request: ${url}`);

    try {
        const response = await axios.get(url, AXIOS_CONFIG);
        const data = {
            lemma: response.data.lemma,
            distance: response.data.distance,
            word: cleanWord
        };
        wordCache.set(cacheKey, data);
        return data;
    } catch (error) {
        if (error.response) {
            console.error(`[Contexto API Fail] Status: ${error.response.status}`);
            if (error.response.status === 404) return { unknown: true };
            if (error.response.status === 500) {
                return { error: true, message: `El juego #${gameId} no está disponible o no existe.` };
            }
        }
        return { error: true, message: 'Error de conexión con Contexto.' };
    }
}

// Mecanismo de pistas del propio Contexto: la palabra que ocupa una posición
// dada. Solo se usa si no hay ninguna palabra conocida que sirva de pista; si
// falla, no hay pista y no se cobra.
async function fetchTipAtDistance(gameId, distance) {
    const url = `https://api.contexto.me/machado/es/tip/${gameId}/${distance}`;
    try {
        const response = await axios.get(url, AXIOS_CONFIG);
        const lemma = typeof response.data?.lemma === 'string' ? response.data.lemma
            : typeof response.data?.word === 'string' ? response.data.word : '';
        const value = Number(response.data?.distance ?? distance);
        if (!lemma || !Number.isInteger(value) || value <= 0) return null;
        return { lemma: lemma.toLowerCase().trim(), distance: value };
    } catch (error) {
        console.error(`[Contexto] Pista no disponible (#${gameId}, ${distance}): ${error.response?.status || error.message}`);
        return null;
    }
}

// --- Persistencia -----------------------------------------------------------

function ensureContextoSchema(db) {
    ensurePlayerPointsTable(db);
    ensureAccountPointsSchema(db);
    db.exec(`
        -- Palabras ya resueltas por la API para cada reto (de cualquier jugador).
        CREATE TABLE IF NOT EXISTS contexto_words (
            game_id INTEGER NOT NULL,
            lemma TEXT NOT NULL,
            distance INTEGER NOT NULL,
            PRIMARY KEY (game_id, lemma)
        );
        CREATE INDEX IF NOT EXISTS idx_contexto_words_distance
        ON contexto_words(game_id, distance);

        -- Palabras que conoce cada jugador verificado (intentos y pistas).
        CREATE TABLE IF NOT EXISTS contexto_player_words (
            player_key TEXT NOT NULL,
            game_id INTEGER NOT NULL,
            lemma TEXT NOT NULL,
            distance INTEGER NOT NULL,
            source TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (player_key, game_id, lemma)
        );

        -- Pistas compradas: una fila por cargo.
        CREATE TABLE IF NOT EXISTS contexto_hints (
            id TEXT PRIMARY KEY,
            player_key TEXT NOT NULL,
            account_id TEXT,
            game_id INTEGER NOT NULL,
            lemma TEXT NOT NULL,
            distance INTEGER NOT NULL,
            cost INTEGER NOT NULL,
            request_id TEXT NOT NULL,
            points_entry_id TEXT NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE (player_key, request_id),
            UNIQUE (player_key, game_id, lemma)
        );

        -- Aciertos del reto diario: posición global única por reto.
        CREATE TABLE IF NOT EXISTS contexto_daily_solves (
            game_id INTEGER NOT NULL,
            player_key TEXT NOT NULL,
            account_id TEXT,
            position INTEGER NOT NULL,
            base_points INTEGER NOT NULL,
            bonus_points INTEGER NOT NULL,
            day_key TEXT NOT NULL,
            solved_at TEXT NOT NULL,
            PRIMARY KEY (game_id, player_key),
            UNIQUE (game_id, position)
        );

        -- Aciertos de retos de días pasados: 5 puntos, una vez por reto.
        CREATE TABLE IF NOT EXISTS contexto_past_solves (
            game_id INTEGER NOT NULL,
            player_key TEXT NOT NULL,
            account_id TEXT,
            points INTEGER NOT NULL,
            points_entry_id TEXT NOT NULL,
            solved_at TEXT NOT NULL,
            PRIMARY KEY (game_id, player_key)
        );
    `);
}

function hasUsersAccountColumn(db) {
    return Boolean(db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'"
    ).get()) && db.pragma('table_info("users")').some(column => column.name === 'account_id');
}

// Identidad económica: solo sesiones verificadas. Con cuenta vinculada la
// clave es la cuenta (sobrevive a cambios de nombre); si no, el usuario.
function resolveIdentity(db, socket) {
    const username = typeof socket?.data?.authenticatedUsername === 'string'
        ? socket.data.authenticatedUsername.trim().toLowerCase()
        : '';
    if (!username) return null;

    let accountId = null;
    if (hasUsersAccountColumn(db)) {
        accountId = db.prepare(
            'SELECT account_id FROM users WHERE LOWER(TRIM(username)) = ?'
        ).get(username)?.account_id || null;
    }

    return {
        key: accountId ? 'account:' + accountId : 'user:' + username,
        accountId,
        player: username
    };
}

function balanceOf(db, identity) {
    return identity.accountId
        ? getAccountPointsTotal(db, identity.accountId)
        : getLegacyPlayerPointsTotal(db, identity.player);
}

function insertLedgerEntry(db, identity, points, source, reason) {
    const entry = {
        id: 'pts_' + Date.now() + '_' + randomUUID().slice(0, 12),
        player: identity.player,
        points,
        source,
        room: 'contexto',
        reason,
        createdAt: new Date().toISOString()
    };
    db.prepare(`
        INSERT INTO player_points (id, player, points, source, room, reason, createdAt, account_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(entry.id, entry.player, entry.points, entry.source, entry.room,
        entry.reason, entry.createdAt, identity.accountId);
    return entry;
}

// --- Pistas -----------------------------------------------------------------

// Posición objetivo, como en Contexto: la mitad de la mejor distancia
// conocida; sin intentos, la 300; si ya está en la 1, la primera libre.
function hintTargetDistance(knownDistances) {
    const positive = knownDistances.filter(distance => distance > 0);
    if (!positive.length) return FIRST_HINT_TARGET;
    const best = Math.min(...positive);
    if (best > 1) return Math.max(1, Math.floor(best / 2));

    const known = new Set(positive);
    let candidate = 2;
    while (known.has(candidate)) candidate++;
    return candidate;
}

function pickPoolHint(db, gameId, known, target) {
    const positive = [...known.values()].filter(distance => distance > 0);
    const best = positive.length ? Math.min(...positive) : Infinity;
    const rows = db.prepare(`
        SELECT lemma, distance FROM contexto_words
        WHERE game_id = ? AND distance > 0
        ORDER BY ABS(distance - ?) ASC, distance ASC
        LIMIT 200
    `).all(gameId, target);

    return rows.find(row => !known.has(row.lemma) && (best === 1 || row.distance < best)) || null;
}

function createContexto(options = {}) {
    const fetchDistance = options.fetchDistance || fetchWordDistance;
    const fetchTip = options.fetchTip || fetchTipAtDistance;
    const now = options.now || (() => new Date());
    const addRankingPoints = options.addRankingPoints || addPoints;
    const notificationCenter = options.notificationCenter || null;
    let db = options.db || null;

    function getDb() {
        if (!db) {
            db = new Database(path.join(__dirname, '../arcade.db'));
            db.pragma('busy_timeout = 5000');
        }
        if (!db.__contextoSchemaReady) {
            ensureContextoSchema(db);
            db.__contextoSchemaReady = true;
        }
        return db;
    }

    const userSessions = {};
    const hintsInFlight = new Set();

    function center() {
        return notificationCenter || getDefaultNotificationCenter();
    }

    function knownWords(database, identity, gameId) {
        const rows = database.prepare(`
            SELECT lemma, distance FROM contexto_player_words
            WHERE player_key = ? AND game_id = ?
        `).all(identity.key, gameId);
        return new Map(rows.map(row => [row.lemma, row.distance]));
    }

    function rememberWord(database, gameId, lemma, distance) {
        database.prepare(`
            INSERT OR IGNORE INTO contexto_words (game_id, lemma, distance) VALUES (?, ?, ?)
        `).run(gameId, lemma, distance);
    }

    function rememberPlayerWord(database, identity, gameId, lemma, distance, source) {
        database.prepare(`
            INSERT OR IGNORE INTO contexto_player_words
                (player_key, game_id, lemma, distance, source, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(identity.key, gameId, lemma, distance, source, new Date().toISOString());
    }

    function emitBalance(io, identity, entry, total) {
        try {
            io?.emit?.('points:updated', { player: identity.player, totalPoints: total, entry });
        } catch (_) {}
    }

    // Asigna el acierto del reto del día en una sola transacción: posición
    // global, recompensa y registro. Devuelve null si ya estaba premiado.
    function claimDailySolve(database, identity, gameId) {
        const tx = database.transaction(() => {
            const already = database.prepare(`
                SELECT 1 FROM contexto_daily_solves WHERE game_id = ? AND player_key = ?
            `).get(gameId, identity.key);
            if (already) return null;

            const { count } = database.prepare(`
                SELECT COUNT(*) AS count FROM contexto_daily_solves WHERE game_id = ?
            `).get(gameId);
            const position = count + 1;
            const bonus = POSITION_BONUS[position] || 0;
            const solvedAt = new Date().toISOString();

            database.prepare(`
                INSERT INTO contexto_daily_solves
                    (game_id, player_key, account_id, position, base_points, bonus_points, day_key, solved_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `).run(gameId, identity.key, identity.accountId, position, SOLVE_REWARD, bonus,
                madridDateString(now()), solvedAt);

            const entries = [insertLedgerEntry(database, identity, SOLVE_REWARD, 'juego',
                `Contexto #${gameId} acertado`)];
            if (bonus) {
                entries.push(insertLedgerEntry(database, identity, bonus, 'bonus',
                    `Contexto #${gameId}: ${position === 1 ? 'primer' : 'segundo'} acertante del día`));
            }

            const rankBonus = addRankBonus(database, {
                accountId: identity.accountId, player: identity.player, basePoints: SOLVE_REWARD + bonus, room: 'contexto'
            });
            if (rankBonus) entries.push(rankBonus);
            return { position, base: SOLVE_REWARD, bonus, total: SOLVE_REWARD + bonus, rankBonus, entries };
        });
        return tx.immediate();
    }

    // Reto de un día pasado: 5 puntos una sola vez (ni si ya se premió ese
    // reto en su día ni si ya se cobró antes).
    function claimPastSolve(database, identity, gameId) {
        const tx = database.transaction(() => {
            const already = database.prepare(`
                SELECT 1 FROM contexto_daily_solves WHERE game_id = ? AND player_key = ?
                UNION ALL
                SELECT 1 FROM contexto_past_solves WHERE game_id = ? AND player_key = ?
            `).get(gameId, identity.key, gameId, identity.key);
            if (already) return null;
            const entry = insertLedgerEntry(database, identity, PAST_SOLVE_REWARD, 'juego',
                `Contexto #${gameId} acertado (reto pasado)`);
            database.prepare(`
                INSERT INTO contexto_past_solves (game_id, player_key, account_id, points, points_entry_id, solved_at)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(gameId, identity.key, identity.accountId, PAST_SOLVE_REWARD, entry.id, new Date().toISOString());
            const rankBonus = addRankBonus(database, {
                accountId: identity.accountId, player: identity.player, basePoints: PAST_SOLVE_REWARD, room: 'contexto'
            });
            const entries = rankBonus ? [entry, rankBonus] : [entry];
            return { position: null, base: PAST_SOLVE_REWARD, bonus: 0, total: PAST_SOLVE_REWARD, rankBonus, entries, past: true };
        });
        return tx.immediate();
    }

    function notifySolve(identity, gameId, reward) {
        const notifier = center();
        if (!notifier) return;
        if (reward.rankBonus) publishRankBonus(notifier, reward.rankBonus, { accountId: identity.accountId, game: 'contexto' });
        if (reward.past) {
            notifier.publishGeneral({
                id: `contexto:past:${gameId}:${identity.key}`,
                accountId: identity.accountId,
                player: identity.player,
                type: 'points',
                game: 'contexto',
                summary: `+${PAST_SOLVE_REWARD} & Contexto`,
                description: `Has adivinado la palabra del Contexto #${gameId} (reto pasado): ${PAST_SOLVE_REWARD} xarcoins.`
            });
            return;
        }
        const breakdown = reward.bonus
            ? `${SOLVE_REWARD} por acertar + ${reward.bonus} por ser el ${reward.position === 1 ? 'primero' : 'segundo'} del día = ${reward.total} xarcoins.`
            : `${SOLVE_REWARD} xarcoins por acertar.`;

        notifier.publishGeneral({
            id: `contexto:solve:${gameId}:${identity.key}`,
            accountId: identity.accountId,
            player: identity.player,
            type: 'points',
            game: 'contexto',
            summary: `+${SOLVE_REWARD} & Contexto`,
            description: `Has adivinado la palabra del Contexto #${gameId}. Recompensa: ${breakdown}`
        });

        if (reward.bonus) {
            notifier.publishGeneral({
                id: `contexto:bonus:${gameId}:${identity.key}`,
                accountId: identity.accountId,
                player: identity.player,
                type: 'reward',
                game: 'contexto',
                summary: reward.position === 1 ? '🥇 1.º Contexto' : '🥈 2.º Contexto',
                description: `Eres el ${reward.position === 1 ? 'primer' : 'segundo'} jugador en adivinar el Contexto #${gameId}: ` +
                    `+${reward.bonus} xarcoins extra. Desglose: ${breakdown}`
            });
        }
    }

    async function handleGuess(io, socket, action) {
        const { word, gameId } = action;
        const normalizedGameId = Number(gameId);
        if (typeof word !== 'string' || !word.trim() || word.length > 80 ||
            !Number.isSafeInteger(normalizedGameId) || normalizedGameId < 1) {
            return socket.emit('errorMsg', 'Palabra o número de partida no válido.');
        }

        // El nombre del ranking semanal es el de la sesión verificada si la hay.
        const verifiedName = typeof socket.data?.authenticatedUsername === 'string'
            ? socket.data.authenticatedUsername.trim()
            : '';
        const cleanPlayerName = verifiedName ||
            (typeof action.playerName === 'string' && action.playerName.trim()
                ? action.playerName.trim().slice(0, 32)
                : 'Anónimo');

        console.log(`[Contexto] ${cleanPlayerName} -> ${word} (Juego ${normalizedGameId})`);

        if (!userSessions[socket.id]) userSessions[socket.id] = {};
        if (!userSessions[socket.id][normalizedGameId]) userSessions[socket.id][normalizedGameId] = [];

        const result = await fetchDistance(normalizedGameId, word.trim());

        if (result.error) return socket.emit('errorMsg', result.message || 'Error desconocido.');
        if (result.unknown) return socket.emit('errorMsg', `La palabra "${word}" no está en el diccionario.`);

        const lemma = String(result.lemma || '').toLowerCase().trim();
        const distance = Number(result.distance);
        if (!lemma || !Number.isInteger(distance) || distance < 0) {
            return socket.emit('errorMsg', 'Respuesta de Contexto no válida.');
        }

        // Una palabra ya intentada en este reto (en esta conexión o, con
        // sesión verificada, guardada en otra visita) no vuelve a puntuar.
        let alreadyGuessed = userSessions[socket.id][normalizedGameId].includes(lemma);
        if (!alreadyGuessed) {
            try {
                const database = getDb();
                const identity = resolveIdentity(database, socket);
                alreadyGuessed = Boolean(identity && database.prepare(`
                    SELECT 1 FROM contexto_player_words
                    WHERE player_key = ? AND game_id = ? AND lemma = ? AND source = 'guess'
                `).get(identity.key, normalizedGameId, lemma));
            } catch (_) {}
        }

        // Ranking semanal de Contexto.
        let points = 0;
        if (!alreadyGuessed) {
            userSessions[socket.id][normalizedGameId].push(lemma);
            if (distance === 0) points = 500;
            else if (distance <= 300) points = 20;
            else if (distance <= 3000) points = 5;
            else points = 1;
            // Los invitados no entran en el ranking (solo cuentas verificadas).
            if (points > 0 && verifiedName) addRankingPoints(cleanPlayerName, points);
        }

        let reward = null;
        let rewardNote = '';
        try {
            const database = getDb();
            rememberWord(database, normalizedGameId, lemma, distance);

            const identity = resolveIdentity(database, socket);
            if (identity) {
                rememberPlayerWord(database, identity, normalizedGameId, lemma, distance, 'guess');

                if (distance === 0) {
                    const todayGameId = getTodayGameId(now());
                    if (normalizedGameId > todayGameId) {
                        rewardNote = 'Los retos futuros no dan xarcoins.';
                    } else {
                        const claimed = normalizedGameId === todayGameId
                            ? claimDailySolve(database, identity, normalizedGameId)
                            : claimPastSolve(database, identity, normalizedGameId);
                        if (claimed) {
                            const balance = balanceOf(database, identity);
                            for (const entry of claimed.entries) emitBalance(io, identity, entry, balance);
                            notifySolve(identity, normalizedGameId, claimed);
                            reward = {
                                position: claimed.position,
                                base: claimed.base,
                                bonus: claimed.bonus,
                                total: claimed.total + (claimed.rankBonus ? claimed.rankBonus.points : 0),
                                rankBonus: claimed.rankBonus ? claimed.rankBonus.points : 0,
                                past: Boolean(claimed.past),
                                balance
                            };
                        } else {
                            rewardNote = 'Ya recibiste la recompensa de este reto.';
                        }
                    }
                }
            } else if (distance === 0) {
                rewardNote = 'Regístrate o inicia sesión para guardar tus xarcoins y aparecer en el ranking.';
            }
        } catch (error) {
            console.error('[Contexto] Error registrando el intento:', error);
            if (distance === 0) rewardNote = 'No se pudo registrar la recompensa. Inténtalo de nuevo.';
        }

        socket.emit('contexto_result', {
            word: lemma,
            distance,
            points,
            win: distance === 0,
            reward,
            rewardNote
        });
    }

    async function handleHint(io, socket, action, reply) {
        const gameId = Number(action.gameId);
        const requestId = typeof action.requestId === 'string' ? action.requestId.trim() : '';

        if (!Number.isSafeInteger(gameId) || gameId < 1 || gameId > getTodayGameId(now())) {
            return reply({ success: false, error: 'Número de reto no válido.' });
        }
        if (!/^[A-Za-z0-9_-]{8,64}$/.test(requestId)) {
            return reply({ success: false, error: 'Solicitud no válida.' });
        }

        let database;
        try {
            database = getDb();
        } catch (error) {
            return reply({ success: false, error: 'Base de datos no disponible.' });
        }

        const identity = resolveIdentity(database, socket);
        if (!identity) {
            return reply({ success: false, error: 'Inicia sesión con tu cuenta para pedir pistas.' });
        }

        // Reintento de una solicitud ya cobrada: se devuelve la misma pista.
        const previous = database.prepare(`
            SELECT lemma, distance FROM contexto_hints WHERE player_key = ? AND request_id = ?
        `).get(identity.key, requestId);
        if (previous) {
            return reply({
                success: true, charged: false, cost: 0, gameId,
                hint: { word: previous.lemma, distance: previous.distance },
                balance: balanceOf(database, identity)
            });
        }

        // Una sola pista en curso por jugador: evita dobles cargos al pulsar
        // varias veces o desde dos pestañas.
        if (hintsInFlight.has(identity.key)) {
            return reply({ success: false, busy: true, error: 'Ya se está preparando tu pista.' });
        }
        hintsInFlight.add(identity.key);

        try {
            const known = knownWords(database, identity, gameId);
            if ([...known.values()].includes(0)) {
                return reply({ success: false, error: 'Ya has adivinado esta palabra.' });
            }

            // Pistas gratis del día por rango (Habitual 1, Whitelist 2).
            const dayKey = madridDateString(now());
            const freeAvailable = freeHintsLeft(database, identity.accountId, 'contexto', dayKey) > 0;
            const balance = balanceOf(database, identity);
            if (!freeAvailable && balance < HINT_COST) {
                return reply({
                    success: false, insufficient: true, balance,
                    error: `Necesitas ${HINT_COST} xarcoins para una pista (tienes ${balance}).`
                });
            }

            const target = hintTargetDistance([...known.values()]);
            let hint = pickPoolHint(database, gameId, known, target);
            if (!hint) {
                const tip = await fetchTip(gameId, target);
                if (tip && tip.distance > 0 && !known.has(tip.lemma)) hint = tip;
            }
            if (!hint || !(hint.distance > 0)) {
                return reply({ success: false, error: 'Ahora mismo no hay ninguna pista disponible. No se te ha cobrado nada.' });
            }

            // Cargo y registro en una sola transacción; el saldo se vuelve a
            // comprobar dentro para que nada se cuele entre medias.
            const charge = database.transaction(() => {
                const free = consumeFreeHint(database, identity.accountId, 'contexto', dayKey);
                const current = balanceOf(database, identity);
                if (!free && current < HINT_COST) {
                    const error = new Error(`Necesitas ${HINT_COST} xarcoins para una pista (tienes ${current}).`);
                    error.insufficient = true;
                    throw error;
                }
                const entry = free
                    ? { id: 'free_' + randomUUID().slice(0, 12), createdAt: new Date().toISOString() }
                    : insertLedgerEntry(database, identity, -HINT_COST, 'tienda',
                    `Pista de Contexto #${gameId}`);
                database.prepare(`
                    INSERT INTO contexto_hints
                        (id, player_key, account_id, game_id, lemma, distance, cost, request_id, points_entry_id, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `).run('hint_' + randomUUID(), identity.key, identity.accountId, gameId, hint.lemma,
                    hint.distance, free ? 0 : HINT_COST, requestId, entry.id, entry.createdAt);
                rememberPlayerWord(database, identity, gameId, hint.lemma, hint.distance, 'hint');
                rememberWord(database, gameId, hint.lemma, hint.distance);
                return { entry, free, balance: balanceOf(database, identity) };
            });

            let charged;
            try {
                charged = charge.immediate();
            } catch (error) {
                if (error.insufficient) {
                    return reply({ success: false, insufficient: true, error: error.message });
                }
                console.error('[Contexto] Error cobrando la pista:', error);
                return reply({ success: false, error: 'No se pudo completar la pista. No se te ha cobrado nada.' });
            }

            if (!charged.free) emitBalance(io, identity, charged.entry, charged.balance);
            return reply({
                success: true, charged: !charged.free, free: charged.free,
                cost: charged.free ? 0 : HINT_COST, gameId,
                hint: { word: hint.lemma, distance: hint.distance },
                balance: charged.balance
            });
        } finally {
            hintsInFlight.delete(identity.key);
        }
    }

    function handleState(socket, reply) {
        const todayGameId = getTodayGameId(now());
        let balance = null;
        let freeHints = 0;
        let solved = null;
        try {
            const database = getDb();
            const identity = resolveIdentity(database, socket);
            if (identity) {
                balance = balanceOf(database, identity);
                freeHints = freeHintsLeft(database, identity.accountId, 'contexto', madridDateString(now()));
                solved = database.prepare(`
                    SELECT position, base_points + bonus_points AS total
                    FROM contexto_daily_solves WHERE game_id = ? AND player_key = ?
                `).get(todayGameId, identity.key) || null;
            }
        } catch (error) {
            console.error('[Contexto] Error leyendo el estado:', error);
        }
        reply({ success: true, todayGameId, hintCost: HINT_COST, freeHints, balance, solvedToday: solved });
    }

    // Progreso guardado de un reto: solo las palabras verdes (#0 a #300) que
    // el jugador verificado ya encontró, por intentos o pistas pagadas. La
    // identidad sale de la sesión del socket, nunca de lo que envíe el cliente.
    function handleProgress(socket, action, reply) {
        const gameId = Number(action.gameId);
        if (!Number.isSafeInteger(gameId) || gameId < 1 || gameId > getTodayGameId(now())) {
            return reply({ success: false, error: 'Número de reto no válido.' });
        }
        try {
            const database = getDb();
            const identity = resolveIdentity(database, socket);
            if (!identity) return reply({ success: true, gameId, verified: false, words: [] });
            const words = database.prepare(`
                SELECT lemma, distance, source FROM contexto_player_words
                WHERE player_key = ? AND game_id = ? AND distance <= ?
                ORDER BY distance ASC LIMIT ?
            `).all(identity.key, gameId, GREEN_MAX_DISTANCE, PROGRESS_MAX_WORDS)
                .map(row => ({ word: row.lemma, distance: row.distance, hint: row.source === 'hint' }));
            return reply({ success: true, gameId, verified: true, words });
        } catch (error) {
            console.error('[Contexto] Error leyendo el progreso:', error);
            return reply({ success: false, error: 'No se pudo cargar tu progreso.' });
        }
    }

    function handleSocket(io, socket) {
        if (!userSessions[socket.id]) userSessions[socket.id] = {};

        socket.on('contexto_action', async (action, callback) => {
            if (!action || typeof action !== 'object' || Array.isArray(action)) return;
            const reply = typeof callback === 'function' ? callback : () => {};

            if (action.type === 'guess') return handleGuess(io, socket, action);
            if (action.type === 'hint') return handleHint(io, socket, action, reply);
            if (action.type === 'getState') return handleState(socket, reply);
            if (action.type === 'getProgress') return handleProgress(socket, action, reply);

            if (action.type === 'getRanking') {
                const viewer = typeof socket.data?.authenticatedUsername === 'string'
                    ? socket.data.authenticatedUsername.trim()
                    : '';
                socket.emit('contextoRankingData', buildRankingView(loadRanking(), viewer));
            }

            if (action.type === 'resetRanking') {
                if (!isSocketAdmin(socket)) return socket.emit('errorMsg', 'No tienes permisos para reiniciar el ranking.');
                saveRanking({});
                socket.emit('errorMsg', 'Ranking reiniciado.');
            }
        });

        socket.on('disconnect', () => {
            delete userSessions[socket.id];
        });
    }

    return { handleSocket, getDb };
}

const defaultContexto = createContexto();

module.exports = {
    init: () => {},
    handleSocket: defaultContexto.handleSocket,
    createContexto,
    escapeHtml,
    getTodayGameId,
    fetchWordDistance,
    hintTargetDistance,
    buildRankingView,
    ensureContextoSchema,
    HINT_COST,
    SOLVE_REWARD,
    PAST_SOLVE_REWARD,
    GREEN_MAX_DISTANCE,
    POSITION_BONUS
};
