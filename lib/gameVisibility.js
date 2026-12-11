'use strict';

// Juegos visibles en el hub.
//
// Los administradores (verificados en el servidor) deciden qué juegos están
// activos. Un juego inactivo no aparece en el hub de ningún usuario y el
// servidor no deja entrar en él (crear sala o unirse); las partidas que ya
// estaban en marcha no se cortan.
//
// La configuración se guarda en SQLite (tabla game_visibility) y se envía a
// cada cliente al conectarse y a todos cuando cambia.
//
// Modo beta (dic 2026): un juego activo puede marcarse como beta. Entonces
// solo lo ven y pueden entrar Whitelist y Admin (acceso anticipado).

const VISIBILITY_EVENT = 'games:visibility';

// Juegos del hub que se pueden activar o desactivar, en el orden del panel.
const GAMES = Object.freeze([
    { key: 'impostor', label: 'El Impostor' },
    { key: 'tabu', label: 'Tabú' },
    { key: 'guerra7', label: 'Guerra 7' },
    { key: 'elmas', label: 'El MÁS...' },
    { key: 'orden', label: 'Orden' },
    { key: 'anecdotas', label: 'Anécdotas' },
    { key: 'cifrasyletras', label: 'Cifras y Letras' },
    { key: 'pinturilloImp', label: 'El Falso Artista' },
    { key: 'torres', label: 'Torres' },
    { key: 'perfilia', label: 'PERFILIA' },
    { key: 'unanimix', label: 'UNANIMIX' },
    { key: 'axf', label: 'A-X-F' },
    { key: 'subastax', label: 'SUBASTAX' },
    { key: 'contexto', label: 'Contexto' },
    { key: 'wordle', label: 'Wordle' },
    { key: 'sudoku', label: 'Sudoku' },
    { key: 'fiesta', label: 'Fiesta' },
    { key: 'darkstories', label: 'Dark Stories' },
    { key: 'trivial', label: 'Trivial' },
    { key: 'consejo', label: 'Consejo de Sabios' },
    { key: 'torneos', label: 'Torneos' },
    { key: 'give', label: 'Give XP' },
    { key: 'feedback', label: 'Feedback' }
]);

const GAME_KEYS = new Set(GAMES.map(game => game.key));

// Hasta que un admin decida otra cosa, se respeta lo que el hub ya ocultaba.
const DEFAULT_DISABLED = Object.freeze(['trivial', 'consejo']);

// Juegos nuevos que empiezan en beta (solo Whitelist y Admin) hasta que un
// admin lo cambie desde el panel.
const DEFAULT_BETA = Object.freeze(['perfilia', 'unanimix', 'axf', 'subastax']);

function ensureSchema(db) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS game_visibility (
            game TEXT PRIMARY KEY,
            enabled INTEGER NOT NULL,
            updated_at TEXT NOT NULL,
            updated_by TEXT
        )
    `);
    const columns = db.prepare('PRAGMA table_info(game_visibility)').all().map(c => c.name);
    if (!columns.includes('beta')) {
        db.exec('ALTER TABLE game_visibility ADD COLUMN beta INTEGER NOT NULL DEFAULT 0');
    }
}

function createGameVisibility({ db, io = null, isAdmin = () => false, canSeeBeta = null } = {}) {
    const betaAllowed = typeof canSeeBeta === 'function' ? canSeeBeta : isAdmin;
    if (!db || typeof db.prepare !== 'function') {
        throw new Error('gameVisibility necesita una base SQLite.');
    }
    ensureSchema(db);

    function disabledGames() {
        const stored = new Map(
            db.prepare('SELECT game, enabled FROM game_visibility').all()
                .map(row => [row.game, Boolean(row.enabled)])
        );
        return GAMES
            .map(game => game.key)
            .filter(key => stored.has(key) ? !stored.get(key) : DEFAULT_DISABLED.includes(key));
    }

    function isEnabled(game) {
        return !disabledGames().includes(String(game || ''));
    }

    function betaGames() {
        const disabled = new Set(disabledGames());
        const rows = db.prepare('SELECT game, beta FROM game_visibility').all();
        const stored = new Map(rows.map(row => [row.game, Boolean(row.beta)]));
        return GAMES
            .map(game => game.key)
            .filter(key => stored.has(key) ? stored.get(key) : DEFAULT_BETA.includes(key))
            .filter(key => !disabled.has(key));
    }

    function isBeta(game) {
        return betaGames().includes(String(game || ''));
    }

    // ¿Puede este socket entrar en el juego? (inactivo: solo admin; beta:
    // Whitelist y Admin).
    function canEnter(game, socket) {
        if (isAdmin(socket)) return true;
        if (!isEnabled(game)) return false;
        if (isBeta(game)) return Boolean(betaAllowed(socket));
        return true;
    }

    function payload() {
        return { disabled: disabledGames(), beta: betaGames() };
    }

    function setBeta(game, beta, adminName = '') {
        const key = String(game || '');
        if (!GAME_KEYS.has(key)) throw new Error('Juego desconocido.');
        const enabled = isEnabled(key) ? 1 : 0;
        db.prepare(`
            INSERT INTO game_visibility (game, enabled, updated_at, updated_by, beta)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(game) DO UPDATE SET
                beta = excluded.beta,
                updated_at = excluded.updated_at,
                updated_by = excluded.updated_by
        `).run(key, enabled, new Date().toISOString(), String(adminName || '').slice(0, 64), beta ? 1 : 0);
        const next = payload();
        if (io && typeof io.emit === 'function') io.emit(VISIBILITY_EVENT, next);
        return next;
    }

    function setEnabled(game, enabled, adminName = '') {
        const key = String(game || '');
        if (!GAME_KEYS.has(key)) throw new Error('Juego desconocido.');
        // Al crear la fila se conserva el modo beta vigente (p. ej. el de
        // DEFAULT_BETA); si ya existe, solo cambia «activo».
        const beta = isBeta(key) ? 1 : 0;
        db.prepare(`
            INSERT INTO game_visibility (game, enabled, updated_at, updated_by, beta)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(game) DO UPDATE SET
                enabled = excluded.enabled,
                updated_at = excluded.updated_at,
                updated_by = excluded.updated_by
        `).run(key, enabled ? 1 : 0, new Date().toISOString(), String(adminName || '').slice(0, 64), beta);

        const next = payload();
        if (io && typeof io.emit === 'function') io.emit(VISIBILITY_EVENT, next);
        return next;
    }

    function attachSocket(socket) {
        socket.emit(VISIBILITY_EVENT, payload());

        socket.on('admin:getGameVisibility', reply => {
            if (typeof reply !== 'function') return;
            if (!isAdmin(socket)) return reply({ success: false, error: 'Solo los administradores.' });
            reply({ success: true, games: GAMES, ...payload() });
        });

        socket.on('admin:setGameBeta', (data, reply) => {
            const respond = typeof reply === 'function' ? reply : () => {};
            if (!isAdmin(socket)) return respond({ success: false, error: 'Solo los administradores.' });
            if (!data || typeof data !== 'object' || typeof data.beta !== 'boolean') {
                return respond({ success: false, error: 'Datos no válidos.' });
            }
            try {
                const next = setBeta(data.game, data.beta, socket.data?.authenticatedUsername);
                respond({ success: true, games: GAMES, ...next });
            } catch (error) {
                respond({ success: false, error: error.message });
            }
        });

        socket.on('admin:setGameVisibility', (data, reply) => {
            const respond = typeof reply === 'function' ? reply : () => {};
            if (!isAdmin(socket)) return respond({ success: false, error: 'Solo los administradores.' });
            if (!data || typeof data !== 'object' || typeof data.enabled !== 'boolean') {
                return respond({ success: false, error: 'Datos no válidos.' });
            }
            try {
                const next = setEnabled(data.game, data.enabled, socket.data?.authenticatedUsername);
                respond({ success: true, games: GAMES, ...next });
            } catch (error) {
                respond({ success: false, error: error.message });
            }
        });
    }

    return { GAMES, disabledGames, betaGames, isEnabled, isBeta, canEnter, setEnabled, setBeta, payload, attachSocket };
}

module.exports = {
    VISIBILITY_EVENT,
    GAMES,
    DEFAULT_DISABLED,
    DEFAULT_BETA,
    createGameVisibility
};
