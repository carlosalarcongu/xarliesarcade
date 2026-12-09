'use strict';

// Wordle: adivinar la palabra de 5 letras del día en 6 intentos.
//
// Funciona igual que Contexto (games/contexto.js):
// - Reto diario numerado (#1 = 25-11-2026, hora de Madrid); se puede jugar
//   cualquier reto anterior con el selector ◀ nº ▶. Acertar un reto de un día
//   pasado da PAST_SOLVE_REWARD (5) puntos del Arcade, una vez por reto.
// - Las palabras salen de la tabla wordle_words (1000 palabras, lib/wordle/wordSource.js): la
//   solución nunca sale del servidor hasta que la partida termina.
// - Pistas de pago (HINT_COST = 2 puntos del saldo): descubren una letra en
//   su sitio que aún no conocías. Nunca descubren la última letra que falta.
// - Recompensas por acertar el reto del día: +20 a todos, +20 al primero y
//   +10 al segundo. El orden es global y se asigna en una transacción.
// - Ranking semanal: al acertar, 10 puntos por cada intento que sobre más uno
//   (1.er intento: 60; 6.º: 10).
// - Progreso guardado para las sesiones verificadas (intentos y pistas).
//
// Todo lo económico exige una cuenta verificada (la identidad sale del
// socket, nunca del nombre que envía el cliente) y usa el libro de puntos
// común (player_points).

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
const { getDefaultNotificationCenter } = require('../lib/arcadeNotifications');
const {
    WORD_LENGTH,
    normalizeWord,
    isWellFormed,
    createDbWordSource
} = require('../lib/wordle/wordSource');

const RANKING_FILE = path.join(__dirname, '../ranking_wordle.json');
const RANKING_TOP = 5;

const MAX_ATTEMPTS = 6;
const HINT_COST = 2;
const SOLVE_REWARD = 20;
const POSITION_BONUS = Object.freeze({ 1: 20, 2: 10 });
// Acertar un reto de un día pasado: 5 puntos, una sola vez por reto.
const PAST_SOLVE_REWARD = 5;
const TIME_ZONE = 'Europe/Madrid';

const REFERENCE_DATE = '2026-11-25';
const REFERENCE_GAME_ID = 1;
// Hasta el 09-12-2026 el #1 era ese mismo día. Los retos guardados con la
// numeración antigua se desplazan una vez (+14) al crear el esquema.
const LEGACY_REFERENCE_DATE = '2026-12-09';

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

function getTodayGameId(now = new Date()) {
    const days = Math.round((utcMidnight(madridDateString(now)) - utcMidnight(REFERENCE_DATE)) / 86400000);
    return Math.max(1, REFERENCE_GAME_ID + days);
}

// --- Lógica del tablero -------------------------------------------------------

// Resultado de un intento: 'g' (letra en su sitio), 'y' (está en otro sitio)
// o 'x' (no está, o ya se han marcado todas sus apariciones).
function scoreGuess(guess, answer) {
    const result = Array(WORD_LENGTH).fill('x');
    const remaining = {};
    for (let i = 0; i < WORD_LENGTH; i++) {
        if (guess[i] === answer[i]) result[i] = 'g';
        else remaining[answer[i]] = (remaining[answer[i]] || 0) + 1;
    }
    for (let i = 0; i < WORD_LENGTH; i++) {
        if (result[i] === 'g') continue;
        if (remaining[guess[i]] > 0) {
            result[i] = 'y';
            remaining[guess[i]]--;
        }
    }
    return result.join('');
}

// Posiciones que el jugador aún no conoce (ni por intentos ni por pistas).
function unknownPositions(guesses, hints) {
    const known = new Set(hints.map(hint => hint.position));
    for (const guess of guesses) {
        for (let i = 0; i < WORD_LENGTH; i++) if (guess.pattern[i] === 'g') known.add(i);
    }
    return [...Array(WORD_LENGTH).keys()].filter(i => !known.has(i));
}

function rankingPointsFor(attempt) {
    return 10 * (MAX_ATTEMPTS + 1 - attempt);
}

// --- Ranking semanal (como el de Contexto) -------------------------------------

function createJsonRanking(file = RANKING_FILE) {
    return {
        load() {
            try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {}
            return {};
        },
        save(data) {
            try { fs.writeFileSync(file, JSON.stringify(data, null, 2)); } catch (_) {}
        },
        add(name, amount) {
            const data = this.load();
            data[name] = (Number(data[name]) || 0) + amount;
            this.save(data);
        }
    };
}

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

// --- Persistencia -------------------------------------------------------------

function ensureWordleSchema(db) {
    ensurePlayerPointsTable(db);
    ensureAccountPointsSchema(db);
    db.exec(`
        -- Intentos de cada jugador verificado.
        CREATE TABLE IF NOT EXISTS wordle_player_guesses (
            player_key TEXT NOT NULL,
            game_id INTEGER NOT NULL,
            attempt INTEGER NOT NULL,
            word TEXT NOT NULL,
            pattern TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (player_key, game_id, attempt),
            UNIQUE (player_key, game_id, word)
        );

        -- Pistas compradas: una fila por cargo.
        CREATE TABLE IF NOT EXISTS wordle_hints (
            id TEXT PRIMARY KEY,
            player_key TEXT NOT NULL,
            account_id TEXT,
            game_id INTEGER NOT NULL,
            position INTEGER NOT NULL,
            letter TEXT NOT NULL,
            cost INTEGER NOT NULL,
            request_id TEXT NOT NULL,
            points_entry_id TEXT NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE (player_key, request_id),
            UNIQUE (player_key, game_id, position)
        );

        -- Aciertos del reto diario: posición global única por reto.
        CREATE TABLE IF NOT EXISTS wordle_daily_solves (
            game_id INTEGER NOT NULL,
            player_key TEXT NOT NULL,
            account_id TEXT,
            position INTEGER NOT NULL,
            base_points INTEGER NOT NULL,
            bonus_points INTEGER NOT NULL,
            attempts INTEGER NOT NULL,
            day_key TEXT NOT NULL,
            solved_at TEXT NOT NULL,
            PRIMARY KEY (game_id, player_key),
            UNIQUE (game_id, position)
        );
        -- Aciertos de retos de días pasados: 5 puntos, una vez por reto.
        CREATE TABLE IF NOT EXISTS wordle_past_solves (
            game_id INTEGER NOT NULL,
            player_key TEXT NOT NULL,
            account_id TEXT,
            points INTEGER NOT NULL,
            points_entry_id TEXT NOT NULL,
            solved_at TEXT NOT NULL,
            PRIMARY KEY (game_id, player_key)
        );
        CREATE TABLE IF NOT EXISTS wordle_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
    `);
    migrateGameNumbering(db);
}

// Pasa los retos guardados con #1 = 09-12-2026 a #1 = 25-11-2026, una vez.
// En dos pasos (negativo y luego positivo) para no chocar con las claves
// únicas mientras se actualiza fila a fila.
function migrateGameNumbering(db) {
    const done = db.prepare("SELECT value FROM wordle_meta WHERE key = 'epoch'").get();
    if (done && done.value === REFERENCE_DATE) return;
    const shift = Math.round((utcMidnight(LEGACY_REFERENCE_DATE) - utcMidnight(REFERENCE_DATE)) / 86400000);
    db.transaction(() => {
        for (const table of ['wordle_player_guesses', 'wordle_hints', 'wordle_daily_solves']) {
            db.prepare(`UPDATE ${table} SET game_id = -(game_id + ?) WHERE game_id > 0`).run(shift);
            db.prepare(`UPDATE ${table} SET game_id = -game_id WHERE game_id < 0`).run();
        }
        db.prepare(`
            INSERT INTO wordle_meta (key, value) VALUES ('epoch', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
        `).run(REFERENCE_DATE);
    }).immediate();
}

function hasUsersAccountColumn(db) {
    return Boolean(db.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'"
    ).get()) && db.pragma('table_info("users")').some(column => column.name === 'account_id');
}

// Identidad económica: solo sesiones verificadas (igual que en Contexto).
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
        room: 'wordle',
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

function createWordle(options = {}) {
    const now = options.now || (() => new Date());
    const ranking = options.ranking || createJsonRanking(options.rankingFile);
    const notificationCenter = options.notificationCenter || null;
    let db = options.db || null;
    // Palabras: tabla wordle_words de la BD (100 palabras), salvo que se
    // inyecte otro proveedor.
    const wordSource = options.wordSource || createDbWordSource({ getDb: () => getDb() });

    function getDb() {
        if (!db) {
            db = new Database(path.join(__dirname, '../arcade.db'));
            db.pragma('busy_timeout = 5000');
        }
        if (!db.__wordleSchemaReady) {
            ensureWordleSchema(db);
            db.__wordleSchemaReady = true;
        }
        return db;
    }

    // Partidas sin sesión verificada: solo en memoria, por conexión.
    const userSessions = {};
    const hintsInFlight = new Set();
    const guessesInFlight = new Set();

    function center() {
        return notificationCenter || getDefaultNotificationCenter();
    }

    function emitBalance(io, identity, entry, total) {
        try {
            io?.emit?.('points:updated', { player: identity.player, totalPoints: total, entry });
        } catch (_) {}
    }

    function validGameId(value) {
        const gameId = Number(value);
        return Number.isSafeInteger(gameId) && gameId >= 1 && gameId <= getTodayGameId(now()) ? gameId : null;
    }

    function loadBoard(database, identity, socket, gameId) {
        if (identity) {
            const guesses = database.prepare(`
                SELECT word, pattern FROM wordle_player_guesses
                WHERE player_key = ? AND game_id = ? ORDER BY attempt ASC
            `).all(identity.key, gameId);
            const hints = database.prepare(`
                SELECT position, letter FROM wordle_hints
                WHERE player_key = ? AND game_id = ? ORDER BY position ASC
            `).all(identity.key, gameId);
            return { guesses, hints };
        }
        const session = (userSessions[socket.id] ||= {});
        return (session[gameId] ||= { guesses: [], hints: [] });
    }

    function boardStatus(board) {
        const won = board.guesses.some(guess => guess.pattern === 'g'.repeat(WORD_LENGTH));
        const lost = !won && board.guesses.length >= MAX_ATTEMPTS;
        return { won, lost, finished: won || lost };
    }

    function claimDailySolve(database, identity, gameId, attempts) {
        const tx = database.transaction(() => {
            const already = database.prepare(`
                SELECT 1 FROM wordle_daily_solves WHERE game_id = ? AND player_key = ?
            `).get(gameId, identity.key);
            if (already) return null;

            const { count } = database.prepare(`
                SELECT COUNT(*) AS count FROM wordle_daily_solves WHERE game_id = ?
            `).get(gameId);
            const position = count + 1;
            const bonus = POSITION_BONUS[position] || 0;

            database.prepare(`
                INSERT INTO wordle_daily_solves
                    (game_id, player_key, account_id, position, base_points, bonus_points, attempts, day_key, solved_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(gameId, identity.key, identity.accountId, position, SOLVE_REWARD, bonus, attempts,
                madridDateString(now()), new Date().toISOString());

            const entries = [insertLedgerEntry(database, identity, SOLVE_REWARD, 'juego',
                `Wordle #${gameId} acertado`)];
            if (bonus) {
                entries.push(insertLedgerEntry(database, identity, bonus, 'bonus',
                    `Wordle #${gameId}: ${position === 1 ? 'primer' : 'segundo'} acertante del día`));
            }
            const rankBonus = addRankBonus(database, {
                accountId: identity.accountId, player: identity.player, basePoints: SOLVE_REWARD + bonus, room: 'wordle'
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
                SELECT 1 FROM wordle_daily_solves WHERE game_id = ? AND player_key = ?
                UNION ALL
                SELECT 1 FROM wordle_past_solves WHERE game_id = ? AND player_key = ?
            `).get(gameId, identity.key, gameId, identity.key);
            if (already) return null;
            const entry = insertLedgerEntry(database, identity, PAST_SOLVE_REWARD, 'juego',
                `Wordle #${gameId} acertado (reto pasado)`);
            database.prepare(`
                INSERT INTO wordle_past_solves (game_id, player_key, account_id, points, points_entry_id, solved_at)
                VALUES (?, ?, ?, ?, ?, ?)
            `).run(gameId, identity.key, identity.accountId, PAST_SOLVE_REWARD, entry.id, new Date().toISOString());
            const rankBonus = addRankBonus(database, {
                accountId: identity.accountId, player: identity.player, basePoints: PAST_SOLVE_REWARD, room: 'wordle'
            });
            const entries = rankBonus ? [entry, rankBonus] : [entry];
            return { position: null, base: PAST_SOLVE_REWARD, bonus: 0, total: PAST_SOLVE_REWARD, rankBonus, entries, past: true };
        });
        return tx.immediate();
    }

    function notifySolve(identity, gameId, reward) {
        const notifier = center();
        if (!notifier) return;
        if (reward.rankBonus) publishRankBonus(notifier, reward.rankBonus, { accountId: identity.accountId, game: 'wordle' });
        if (reward.past) {
            notifier.publishGeneral({
                id: `wordle:past:${gameId}:${identity.key}`,
                accountId: identity.accountId,
                player: identity.player,
                type: 'points',
                game: 'wordle',
                summary: `+${PAST_SOLVE_REWARD} & Wordle`,
                description: `Has adivinado la palabra del Wordle #${gameId} (reto pasado): ${PAST_SOLVE_REWARD} xarcoins.`
            });
            return;
        }
        const breakdown = reward.bonus
            ? `${SOLVE_REWARD} por acertar + ${reward.bonus} por ser el ${reward.position === 1 ? 'primero' : 'segundo'} del día = ${reward.total} xarcoins.`
            : `${SOLVE_REWARD} xarcoins por acertar.`;

        notifier.publishGeneral({
            id: `wordle:solve:${gameId}:${identity.key}`,
            accountId: identity.accountId,
            player: identity.player,
            type: 'points',
            game: 'wordle',
            summary: `+${SOLVE_REWARD} & Wordle`,
            description: `Has adivinado la palabra del Wordle #${gameId}. Recompensa: ${breakdown}`
        });

        if (reward.bonus) {
            notifier.publishGeneral({
                id: `wordle:bonus:${gameId}:${identity.key}`,
                accountId: identity.accountId,
                player: identity.player,
                type: 'reward',
                game: 'wordle',
                summary: reward.position === 1 ? '🥇 1.º Wordle' : '🥈 2.º Wordle',
                description: `Eres el ${reward.position === 1 ? 'primer' : 'segundo'} jugador en adivinar el Wordle #${gameId}: ` +
                    `+${reward.bonus} xarcoins extra. Desglose: ${breakdown}`
            });
        }
    }

    async function handleGuess(io, socket, action, reply) {
        const gameId = validGameId(action.gameId);
        if (!gameId) return reply({ success: false, error: 'Número de reto no válido.' });

        const word = normalizeWord(typeof action.word === 'string' ? action.word.slice(0, 40) : '');
        if (!isWellFormed(word)) {
            return reply({ success: false, error: `Escribe una palabra de ${WORD_LENGTH} letras.` });
        }
        if (!(await wordSource.isValidWord(word))) {
            return reply({ success: false, error: `«${word.toUpperCase()}» no está en el diccionario.` });
        }

        let database;
        try {
            database = getDb();
        } catch (_) {
            return reply({ success: false, error: 'Base de datos no disponible.' });
        }
        const identity = resolveIdentity(database, socket);
        const lockKey = (identity ? identity.key : 'socket:' + socket.id) + ':' + gameId;
        if (guessesInFlight.has(lockKey)) return reply({ success: false, busy: true, error: 'Espera a que se compruebe el intento anterior.' });
        guessesInFlight.add(lockKey);

        try {
            const answer = await wordSource.getAnswer(gameId);
            const board = loadBoard(database, identity, socket, gameId);
            if (boardStatus(board).finished) {
                return reply({ success: false, error: 'Esta partida ya ha terminado.' });
            }
            if (board.guesses.some(guess => guess.word === word)) {
                return reply({ success: false, error: 'Ya has probado esa palabra.' });
            }

            const pattern = scoreGuess(word, answer);
            const attempt = board.guesses.length + 1;
            if (identity) {
                database.prepare(`
                    INSERT INTO wordle_player_guesses (player_key, game_id, attempt, word, pattern, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                `).run(identity.key, gameId, attempt, word, pattern, new Date().toISOString());
            } else {
                board.guesses.push({ word, pattern });
            }

            const win = pattern === 'g'.repeat(WORD_LENGTH);
            const lost = !win && attempt >= MAX_ATTEMPTS;

            // Ranking semanal: nombre de la sesión verificada si la hay.
            let points = 0;
            if (win) {
                const verifiedName = typeof socket.data?.authenticatedUsername === 'string'
                    ? socket.data.authenticatedUsername.trim()
                    : '';
                const playerName = verifiedName ||
                    (typeof action.playerName === 'string' && action.playerName.trim()
                        ? action.playerName.trim().slice(0, 32)
                        : 'Anónimo');
                points = rankingPointsFor(attempt);
                // Los invitados no entran en el ranking (solo cuentas verificadas).
                if (verifiedName) ranking.add(playerName, points);
            }

            let reward = null;
            let rewardNote = '';
            if (win) {
                if (!identity) {
                    rewardNote = 'Regístrate o inicia sesión para guardar tus xarcoins y aparecer en el ranking.';
                } else {
                    try {
                        const claimed = gameId === getTodayGameId(now())
                            ? claimDailySolve(database, identity, gameId, attempt)
                            : claimPastSolve(database, identity, gameId);
                        if (claimed) {
                            const balance = balanceOf(database, identity);
                            for (const entry of claimed.entries) emitBalance(io, identity, entry, balance);
                            notifySolve(identity, gameId, claimed);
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
                    } catch (error) {
                        console.error('[Wordle] Error registrando la recompensa:', error);
                        rewardNote = 'No se pudo registrar la recompensa.';
                    }
                }
            }

            return reply({
                success: true,
                gameId,
                word,
                pattern,
                attempt,
                maxAttempts: MAX_ATTEMPTS,
                win,
                lost,
                answer: win || lost ? answer : null,
                points,
                reward,
                rewardNote
            });
        } catch (error) {
            console.error('[Wordle] Error en el intento:', error);
            return reply({ success: false, error: 'No se pudo comprobar la palabra.' });
        } finally {
            guessesInFlight.delete(lockKey);
        }
    }

    async function handleHint(io, socket, action, reply) {
        const gameId = validGameId(action.gameId);
        const requestId = typeof action.requestId === 'string' ? action.requestId.trim() : '';
        if (!gameId) return reply({ success: false, error: 'Número de reto no válido.' });
        if (!/^[A-Za-z0-9_-]{8,64}$/.test(requestId)) {
            return reply({ success: false, error: 'Solicitud no válida.' });
        }

        let database;
        try {
            database = getDb();
        } catch (_) {
            return reply({ success: false, error: 'Base de datos no disponible.' });
        }
        const identity = resolveIdentity(database, socket);
        if (!identity) return reply({ success: false, error: 'Inicia sesión con tu cuenta para pedir pistas.' });

        // Reintento de una solicitud ya cobrada: la misma pista, sin cobrar.
        const previous = database.prepare(`
            SELECT position, letter FROM wordle_hints WHERE player_key = ? AND request_id = ?
        `).get(identity.key, requestId);
        if (previous) {
            return reply({
                success: true, charged: false, cost: 0, gameId,
                hint: { position: previous.position, letter: previous.letter },
                balance: balanceOf(database, identity)
            });
        }

        if (hintsInFlight.has(identity.key)) {
            return reply({ success: false, busy: true, error: 'Ya se está preparando tu pista.' });
        }
        hintsInFlight.add(identity.key);

        try {
            const answer = await wordSource.getAnswer(gameId);
            const board = loadBoard(database, identity, socket, gameId);
            if (boardStatus(board).finished) {
                return reply({ success: false, error: 'Esta partida ya ha terminado.' });
            }
            const unknown = unknownPositions(board.guesses, board.hints);
            if (unknown.length <= 1) {
                return reply({ success: false, error: 'Solo te falta una letra: ¡a por ella! No se te ha cobrado nada.' });
            }

            // Pistas gratis del día por rango (Habitual 1, Whitelist 2).
            const dayKey = madridDateString(now());
            const freeAvailable = freeHintsLeft(database, identity.accountId, 'wordle', dayKey) > 0;
            const balance = balanceOf(database, identity);
            if (!freeAvailable && balance < HINT_COST) {
                return reply({
                    success: false, insufficient: true, balance,
                    error: `Necesitas ${HINT_COST} xarcoins para una pista (tienes ${balance}).`
                });
            }

            const position = unknown[0];
            const letter = answer[position];

            const charge = database.transaction(() => {
                const free = consumeFreeHint(database, identity.accountId, 'wordle', dayKey);
                const current = balanceOf(database, identity);
                if (!free && current < HINT_COST) {
                    const error = new Error(`Necesitas ${HINT_COST} xarcoins para una pista (tienes ${current}).`);
                    error.insufficient = true;
                    throw error;
                }
                const entry = free
                    ? { id: 'free_' + randomUUID().slice(0, 12), createdAt: new Date().toISOString() }
                    : insertLedgerEntry(database, identity, -HINT_COST, 'tienda', `Pista de Wordle #${gameId}`);
                database.prepare(`
                    INSERT INTO wordle_hints
                        (id, player_key, account_id, game_id, position, letter, cost, request_id, points_entry_id, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `).run('whint_' + randomUUID(), identity.key, identity.accountId, gameId, position, letter,
                    free ? 0 : HINT_COST, requestId, entry.id, entry.createdAt);
                return { entry, free, balance: balanceOf(database, identity) };
            });

            let charged;
            try {
                charged = charge.immediate();
            } catch (error) {
                if (error.insufficient) return reply({ success: false, insufficient: true, error: error.message });
                console.error('[Wordle] Error cobrando la pista:', error);
                return reply({ success: false, error: 'No se pudo completar la pista. No se te ha cobrado nada.' });
            }

            if (!charged.free) emitBalance(io, identity, charged.entry, charged.balance);
            return reply({
                success: true, charged: !charged.free, free: charged.free,
                cost: charged.free ? 0 : HINT_COST, gameId,
                hint: { position, letter },
                balance: charged.balance
            });
        } catch (error) {
            console.error('[Wordle] Error en la pista:', error);
            return reply({ success: false, error: 'No se pudo completar la pista. No se te ha cobrado nada.' });
        } finally {
            hintsInFlight.delete(identity.key);
        }
    }

    function handleState(socket, reply) {
        const todayGameId = getTodayGameId(now());
        let balance = null;
        let freeHints = 0;
        let solvedToday = null;
        try {
            const database = getDb();
            const identity = resolveIdentity(database, socket);
            if (identity) {
                balance = balanceOf(database, identity);
                freeHints = freeHintsLeft(database, identity.accountId, 'wordle', madridDateString(now()));
                solvedToday = database.prepare(`
                    SELECT position, base_points + bonus_points AS total
                    FROM wordle_daily_solves WHERE game_id = ? AND player_key = ?
                `).get(todayGameId, identity.key) || null;
            }
        } catch (error) {
            console.error('[Wordle] Error leyendo el estado:', error);
        }
        reply({ success: true, todayGameId, hintCost: HINT_COST, freeHints, maxAttempts: MAX_ATTEMPTS, wordLength: WORD_LENGTH, balance, solvedToday });
    }

    // Progreso de un reto (intentos y pistas). Sin sesión verificada, el de
    // esta conexión. La solución solo se envía si la partida ha terminado.
    async function handleProgress(socket, action, reply) {
        const gameId = validGameId(action.gameId);
        if (!gameId) return reply({ success: false, error: 'Número de reto no válido.' });
        try {
            const database = getDb();
            const identity = resolveIdentity(database, socket);
            const board = loadBoard(database, identity, socket, gameId);
            const status = boardStatus(board);
            return reply({
                success: true,
                gameId,
                verified: Boolean(identity),
                guesses: board.guesses.map(guess => ({ word: guess.word, pattern: guess.pattern })),
                hints: board.hints.map(hint => ({ position: hint.position, letter: hint.letter })),
                ...status,
                answer: status.finished ? await wordSource.getAnswer(gameId) : null
            });
        } catch (error) {
            console.error('[Wordle] Error leyendo el progreso:', error);
            return reply({ success: false, error: 'No se pudo cargar tu progreso.' });
        }
    }

    function handleSocket(io, socket) {
        socket.on('wordle_action', async (action, callback) => {
            if (!action || typeof action !== 'object' || Array.isArray(action)) return;
            const reply = typeof callback === 'function' ? callback : () => {};

            if (action.type === 'guess') return handleGuess(io, socket, action, reply);
            if (action.type === 'hint') return handleHint(io, socket, action, reply);
            if (action.type === 'getState') return handleState(socket, reply);
            if (action.type === 'getProgress') return handleProgress(socket, action, reply);

            if (action.type === 'getRanking') {
                const viewer = typeof socket.data?.authenticatedUsername === 'string'
                    ? socket.data.authenticatedUsername.trim()
                    : '';
                return reply({ success: true, ranking: buildRankingView(ranking.load(), viewer) });
            }

            if (action.type === 'resetRanking') {
                if (!isSocketAdmin(socket)) return reply({ success: false, error: 'No tienes permisos para reiniciar el ranking.' });
                ranking.save({});
                return reply({ success: true });
            }
        });

        socket.on('disconnect', () => {
            delete userSessions[socket.id];
        });
    }

    return { handleSocket, getDb };
}

const defaultWordle = createWordle();

module.exports = {
    init: () => {},
    handleSocket: defaultWordle.handleSocket,
    createWordle,
    createJsonRanking,
    buildRankingView,
    ensureWordleSchema,
    getTodayGameId,
    scoreGuess,
    unknownPositions,
    rankingPointsFor,
    MAX_ATTEMPTS,
    HINT_COST,
    SOLVE_REWARD,
    PAST_SOLVE_REWARD,
    POSITION_BONUS
};
