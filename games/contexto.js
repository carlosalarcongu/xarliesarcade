const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { isSocketAdmin } = require('../lib/socketAuthorization');

const RANKING_FILE = path.join(__dirname, '../ranking_contexto.json');
let wordCache = {};
const userSessions = {};

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
}

// Configuración de Headers (User-Agent genérico)
const AXIOS_CONFIG = {
    headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Referer': 'https://contexto.me/',
        'Origin': 'https://contexto.me'
    },
    timeout: 5000 // 5 segundos máximo de espera
};

function loadRanking() {
    try { if (fs.existsSync(RANKING_FILE)) return JSON.parse(fs.readFileSync(RANKING_FILE, 'utf8')); } catch (e) {}; return {};
}

function saveRanking(data) {
    try { fs.writeFileSync(RANKING_FILE, JSON.stringify(data, null, 2)); } catch (e) {};
}

const FIRST_SOLVERS_FILE = path.join(__dirname, '../contexto_first_solvers.json');
const FIRST_SOLVER_BONUS_POINTS = 20;

function loadFirstSolvers() {
    try { if (fs.existsSync(FIRST_SOLVERS_FILE)) return JSON.parse(fs.readFileSync(FIRST_SOLVERS_FILE, 'utf8')); } catch (e) {}
    return {};
}

function saveFirstSolvers(data) {
    try { fs.writeFileSync(FIRST_SOLVERS_FILE, JSON.stringify(data, null, 2)); } catch (e) {}
}

function claimFirstDailySolver(gameId, playerName) {
    const key = String(gameId);
    const solvers = loadFirstSolvers();
    if (solvers[key]) return false;
    solvers[key] = {
        winner: playerName,
        claimedAt: new Date().toISOString()
    };
    saveFirstSolvers(solvers);
    return true;
}

function addPoints(playerName, amount) {
    const ranking = loadRanking();
    if (!ranking[playerName]) ranking[playerName] = 0;
    ranking[playerName] += amount;
    saveRanking(ranking);
}

async function fetchWordDistance(gameId, word) {
    const cleanWord = word.toLowerCase().trim();
    const cacheKey = `${gameId}_${cleanWord}`;

    // Si ya lo sabemos, devolvemos memoria
    if (wordCache[cacheKey]) return wordCache[cacheKey];

    const url = `https://api.contexto.me/machado/es/game/${gameId}/${encodeURIComponent(cleanWord)}`;
    console.log(`[Contexto] API Request: ${url}`);

    try {
        const response = await axios.get(url, AXIOS_CONFIG);
        const data = {
            lemma: response.data.lemma,
            distance: response.data.distance,
            word: cleanWord
        };
        wordCache[cacheKey] = data;
        return data;
    } catch (error) {
        // Manejo de errores específicos
        if (error.response) {
            console.error(`[Contexto API Fail] Status: ${error.response.status}`);
            
            if (error.response.status === 404) {
                return { unknown: true }; // Palabra no existe
            }
            if (error.response.status === 500) {
                // Error interno de ellos: Probablemente ID de juego inválido
                return { error: true, message: `El juego #${gameId} no está disponible o no existe.` };
            }
        }
        return { error: true, message: "Error de conexión con Contexto." };
    }
}

const handleSocket = (io, socket) => {
    if (!userSessions[socket.id]) userSessions[socket.id] = {};

    socket.on('contexto_action', async (action) => {
        if (!action || typeof action !== 'object' || Array.isArray(action)) return;
        if (action.type === 'guess') {
            const { word, gameId, playerName } = action;
            const cleanPlayerName = typeof playerName === 'string' && playerName.trim()
                ? playerName.trim().slice(0, 32)
                : 'Anónimo';
            const normalizedGameId = Number(gameId);
            if (typeof word !== 'string' || !word.trim() || word.length > 80 ||
                !Number.isSafeInteger(normalizedGameId) || normalizedGameId < 1) {
                return socket.emit('errorMsg', 'Palabra o número de partida no válido.');
            }

            console.log(`[Contexto] ${cleanPlayerName} -> ${word} (Juego ${normalizedGameId})`);

            if (!userSessions[socket.id][normalizedGameId]) userSessions[socket.id][normalizedGameId] = [];

            const result = await fetchWordDistance(normalizedGameId, word.trim());

            // GESTIÓN DE ERRORES AL CLIENTE
            if (result.error) {
                return socket.emit('errorMsg', result.message || 'Error desconocido.');
            }
            if (result.unknown) {
                return socket.emit('errorMsg', `La palabra "${word}" no está en el diccionario.`);
            }

            const alreadyGuessed = userSessions[socket.id][normalizedGameId].includes(result.lemma);
            let points = 0;

            if (!alreadyGuessed) {
                userSessions[socket.id][normalizedGameId].push(result.lemma);
                
                if (result.distance === 0) points = 500;
                else if (result.distance <= 300) points = 20;
                else if (result.distance <= 3000) points = 5;
                else points = 1;

            if (points > 0) addPoints(cleanPlayerName, points);
            }

            socket.emit('contexto_result', {
                word: result.lemma,
                distance: result.distance,
                points: points,
                win: result.distance === 0
            });
        }

        if (action.type === 'getRanking') {
            const data = loadRanking();
            const sorted = Object.entries(data)
                .map(([name, pts]) => ({ name, pts }))
                .sort((a, b) => b.pts - a.pts)
                .slice(0, 20);
            socket.emit('contextoRankingData', sorted);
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
};

module.exports = { init: (io) => {}, handleSocket, escapeHtml };
