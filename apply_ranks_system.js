'use strict';

const fs = require('fs');
const path = require('path');

const backupDir = path.join(__dirname, '.bak_ranks_system');
if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });

function backupAndWrite(relPath, content) {
    const fullPath = path.join(__dirname, relPath);
    const bakPath = path.join(backupDir, relPath.replace(/\//g, '__'));
    if (fs.existsSync(fullPath) && !fs.existsSync(bakPath)) {
        fs.copyFileSync(fullPath, bakPath);
    }
    fs.writeFileSync(fullPath, content, 'utf8');
    console.log('✅ Actualizado:', relPath);
}

function readFile(relPath) {
    return fs.readFileSync(path.join(__dirname, relPath), 'utf8');
}

// 1. lib/socketAuthorization.js — Jerarquía de rangos y helpers de permisos
backupAndWrite('lib/socketAuthorization.js', `'use strict';

const ADMIN_USERNAMES = new Set([
    'administrador m', 'administrador g', 'administrador de mus',
    'xarlie', 'musero', 'japa'
]);

const RANKS = Object.freeze({
    ANONYMOUS: 'ANONYMOUS',
    REGISTERED: 'REGISTERED',
    WHITELIST: 'WHITELIST',
    ADMIN: 'ADMIN'
});

const RANK_LEVELS = Object.freeze({
    ANONYMOUS: 0,
    REGISTERED: 1,
    WHITELIST: 2,
    ADMIN: 3
});

function markSocketAuthenticated(socket, username, authenticated) {
    if (!socket || !socket.data) return false;
    if (!authenticated || typeof username !== 'string' || !username.trim()) {
        delete socket.data.authenticatedUsername;
        socket.data.isMusWhitelisted = false;
        return false;
    }
    socket.data.authenticatedUsername = username.trim().toLowerCase();
    return true;
}

function isSocketAdmin(socket, allowedUsers = ADMIN_USERNAMES) {
    const username = socket?.data?.authenticatedUsername;
    return typeof username === 'string' && allowedUsers.has(username);
}

function isSocketRegistered(socket) {
    const username = socket?.data?.authenticatedUsername;
    return typeof username === 'string' && username.trim().length > 0;
}

function canSocketCreateRoom(socket) {
    if (!socket || !socket.data || socket.data.enforceRegisteredRoomCreation !== true) {
        return true;
    }
    return isSocketRegistered(socket);
}

function getSocketRank(socket, options = {}) {
    if (isSocketAdmin(socket, options.adminUsers || ADMIN_USERNAMES)) {
        return RANKS.ADMIN;
    }
    if (!isSocketRegistered(socket)) {
        return RANKS.ANONYMOUS;
    }
    const username = socket.data.authenticatedUsername;
    const wl = options.whitelistSet;
    if (socket?.data?.isMusWhitelisted === true || (wl && typeof wl.has === 'function' && wl.has(username))) {
        return RANKS.WHITELIST;
    }
    return RANKS.REGISTERED;
}

function hasMinimumRank(socket, minRank, options = {}) {
    const current = RANK_LEVELS[getSocketRank(socket, options)] ?? 0;
    const required = RANK_LEVELS[minRank] ?? 0;
    return current >= required;
}

module.exports = {
    ADMIN_USERNAMES,
    RANKS,
    RANK_LEVELS,
    markSocketAuthenticated,
    isSocketAdmin,
    isSocketRegistered,
    canSocketCreateRoom,
    getSocketRank,
    hasMinimumRank
};
`);

// 2. server.js — Activación de creación de salas solo para verificados, edición de monigote propio y gestión de rangos
let serverCode = readFile('server.js');

if (!serverCode.includes('enforceRegisteredRoomCreation')) {
    serverCode = serverCode.replace(
        /io\.on\('connection',\s*\(socket\)\s*=>\s*\{/,
        `io.on('connection', (socket) => {\n    if (socket && socket.data) socket.data.enforceRegisteredRoomCreation = true;`
    );
}

// Actualizar saveUserAvatar para permitir admins O el propio usuario verificado
serverCode = serverCode.replace(
    /socket\.on\('saveUserAvatar',\s*\(data,\s*callback\)\s*=>\s*\{[\s\S]*?if \(typeof callback === 'function'\) callback\(\{ success: true, username: cleanUser, config: cleanConfig \}\);\s*\}\);/,
    `socket.on('saveUserAvatar', (data, callback) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.username !== 'string') {
            if (typeof callback === 'function') callback({ success: false, error: 'Datos no válidos.' });
            return;
        }
        const cleanUser = data.username.trim().toLowerCase();
        if (!cleanUser || cleanUser.length > 60) {
            if (typeof callback === 'function') callback({ success: false, error: 'Nombre de jugador no válido.' });
            return;
        }
        let verifiedUser = typeof socket?.data?.authenticatedUsername === 'string' ? socket.data.authenticatedUsername.toLowerCase() : '';
        if (!verifiedUser && data.sessionToken && typeof data.sessionToken === 'string') {
            try {
                const sess = db.prepare('SELECT username FROM sessions WHERE token = ? AND is_authenticated = 1').get(data.sessionToken);
                if (sess && sess.username) verifiedUser = String(sess.username).trim().toLowerCase();
            } catch (_) {}
        }
        const isAdmin = isAuthorizedAdminSocket(socket, db, data && data.sessionToken);
        const isSelf = Boolean(verifiedUser && verifiedUser === cleanUser);
        if (!isAdmin && !isSelf) {
            if (typeof callback === 'function') callback({ success: false, error: 'Solo puedes modificar tu propio monigote con cuenta verificada o siendo administrador.' });
            return;
        }
        const cleanConfig = sanitizeAvatarConfig(data.config);
        db.prepare('INSERT OR REPLACE INTO user_avatars (username, config, updatedAt) VALUES (?, ?, ?)')
          .run(cleanUser, JSON.stringify(cleanConfig), new Date().toISOString());

        const allAvatars = getAllUserAvatars(db);
        io.emit('userAvatarsUpdate', allAvatars);
        if (typeof callback === 'function') callback({ success: true, username: cleanUser, config: cleanConfig });
    });`
);

// Enriquecer getAuthRequests, resolveAuthRequest, addMusWhitelist, removeMusWhitelist con registeredUsers y añadir deleteRegisteredUser
serverCode = serverCode.replace(
    /socket\.on\('getAuthRequests'[\s\S]*?socket\.on\('removeMusWhitelist'[\s\S]*?io\.emit\('updateMusWhitelist', musWhitelist\);\s*\}\);/,
    `const emitAdminAuthSnapshot = (targetSocket) => {
        const requests = getRequests();
        const musWhitelist = db.prepare('SELECT username FROM mus_whitelist ORDER BY username').all().map(r => r.username);
        const registeredUsers = db.prepare('SELECT username, email FROM users ORDER BY username').all();
        targetSocket.emit('authRequestsList', { requests, musWhitelist, registeredUsers });
    };

    socket.on('getAuthRequests', (adminName) => {
        if (!isSocketAdmin(socket, AUTH_MANAGERS)) return;
        emitAdminAuthSnapshot(socket);
    });

    socket.on('resolveAuthRequest', (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) return;
        const { reqId, action } = data;

        let reqs = getRequests();
        const request = reqs.find(r => r.id === reqId);

        if (request) {
            if (action === 'approve') {
                db.prepare('INSERT OR REPLACE INTO users (username, password, email) VALUES (?, ?, ?)')
                  .run(request.username, request.password, request.email);
                if (request.type === 'register') io.emit('forceKickIfUnregistered', request.username);
            }
            reqs = reqs.filter(r => r.id !== reqId);
            saveRequests(reqs);
        }

        emitAdminAuthSnapshot(socket);
    });

    socket.on('deleteRegisteredUser', (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) return;
        if (typeof data.username !== 'string' || !data.username.trim()) return;
        const target = data.username.trim().toLowerCase();
        if (AUTH_MANAGERS.has(target)) return;
        db.prepare('DELETE FROM users WHERE username = ?').run(target);
        db.prepare('DELETE FROM mus_whitelist WHERE username = ?').run(target);
        db.prepare('DELETE FROM sessions WHERE username = ?').run(target);
        io.emit('forceKickIfUnregistered', target);
        const musWhitelist = db.prepare('SELECT username FROM mus_whitelist ORDER BY username').all().map(r => r.username);
        io.emit('updateMusWhitelist', musWhitelist);
        emitAdminAuthSnapshot(socket);
    });

    socket.on('addMusWhitelist', (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) return;
        if (typeof data.name !== 'string' || !data.name.trim()) return;
        db.prepare('INSERT OR IGNORE INTO mus_whitelist (username) VALUES (?)').run(data.name.trim().toLowerCase());

        const musWhitelist = db.prepare('SELECT username FROM mus_whitelist ORDER BY username').all().map(r => r.username);
        emitAdminAuthSnapshot(socket);
        io.emit('updateMusWhitelist', musWhitelist);
    });

    socket.on('removeMusWhitelist', (data) => {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !isSocketAdmin(socket, AUTH_MANAGERS)) return;
        if (typeof data.name !== 'string' || !data.name.trim()) return;
        db.prepare('DELETE FROM mus_whitelist WHERE username = ?').run(data.name.trim().toLowerCase());

        const musWhitelist = db.prepare('SELECT username FROM mus_whitelist ORDER BY username').all().map(r => r.username);
        emitAdminAuthSnapshot(socket);
        io.emit('updateMusWhitelist', musWhitelist);
    });`
);

backupAndWrite('server.js', serverCode);

// 3. Juegos de sala: exigir cuenta verificada para crear salas nuevas (manteniendo compatibilidad con tests aislados)
const standardRoomGames = [
    'games/impostor.js',
    'games/tabu.js',
    'games/orden.js',
    'games/elmas.js',
    'games/cifrasyletras.js',
    'games/torres.js',
    'games/anecdotas.js',
    'games/lobo.js'
];

for (const gameFile of standardRoomGames) {
    let code = readFile(gameFile);
    if (!code.includes('canSocketCreateRoom')) {
        code = code.replace(
            /const\s*\{\s*isSocketAdmin\s*\}\s*=\s*require\('\.\.\/lib\/socketAuthorization'\);/,
            `const { isSocketAdmin, canSocketCreateRoom } = require('../lib/socketAuthorization');`
        );
        code = code.replace(
            /(const handleJoin = \(socket,\s*nameRaw,\s*targetRoomId[^)]*\)\s*=>\s*\{)/,
            `$1\n    if ((!targetRoomId || targetRoomId === 'NEW' || !Object.prototype.hasOwnProperty.call(rooms, targetRoomId)) && !canSocketCreateRoom(socket)) {\n        return socket.emit('joinError', '🔒 Solo los usuarios registrados con cuenta verificada pueden crear salas. Inicia sesión o únete a una sala activa.');\n    }`
        );
        backupAndWrite(gameFile, code);
    }
}

// PinturilloImp
let pintuCode = readFile('games/pinturilloImp.js');
if (!pintuCode.includes('canSocketCreateRoom')) {
    pintuCode = pintuCode.replace(
        /const\s*\{\s*isSocketAdmin\s*\}\s*=\s*require\('\.\.\/lib\/socketAuthorization'\);/,
        `const { isSocketAdmin, canSocketCreateRoom } = require('../lib/socketAuthorization');`
    );
    pintuCode = pintuCode.replace(
        /if \(!roomId \|\| roomId === 'NEW'\) \{/,
        `if ((!roomId || roomId === 'NEW' || !Object.prototype.hasOwnProperty.call(rooms, roomId)) && !canSocketCreateRoom(socket)) {\n        return socket.emit('joinError', '🔒 Solo los usuarios registrados con cuenta verificada pueden crear salas.');\n    }\n    if (!roomId || roomId === 'NEW') {`
    );
    backupAndWrite('games/pinturilloImp.js', pintuCode);
}

// ISO & ITIL Challenge
let isoServerCode = readFile('games/isoItilChallenge.js');
if (!isoServerCode.includes('canSocketCreateRoom')) {
    isoServerCode = `const { canSocketCreateRoom } = require('../lib/socketAuthorization');\n` + isoServerCode;
    isoServerCode = isoServerCode.replace(
        /(socket\.on\('iso:host:create',\s*\(payload = \{\},\s*callback\)\s*=>\s*\{)/,
        `$1\n            if (!canSocketCreateRoom(socket)) return sendError(socket, '🔒 Solo los usuarios registrados con cuenta verificada pueden crear salas.', callback);`
    );
    backupAndWrite('games/isoItilChallenge.js', isoServerCode);
}

// FIFA: lectura abierta, escritura (crear sala, añadir jugador, añadir partido) requiere cuenta registrada
let fifaServerCode = readFile('games/fifa.js');
if (!fifaServerCode.includes('isSocketRegistered')) {
    fifaServerCode = fifaServerCode.replace(
        /const\s*\{\s*isSocketAdmin\s*\}\s*=\s*require\('\.\.\/lib\/socketAuthorization'\);/,
        `const { isSocketAdmin, isSocketRegistered } = require('../lib/socketAuthorization');`
    );
    fifaServerCode = fifaServerCode.replace(
        /if \(action\.type === 'addRoom'\) \{/,
        `if (['addRoom', 'addPlayer', 'addMatch'].includes(action.type) && socket?.data?.enforceRegisteredRoomCreation && !isSocketRegistered(socket)) {\n            socket.emit('fifa_msg', '🔒 Solo los usuarios registrados con cuenta verificada pueden registrar salas, jugadores o partidos en FIFA.');\n            return;\n        }\n\n        if (action.type === 'addRoom') {`
    );
    backupAndWrite('games/fifa.js', fifaServerCode);
}

// 4. public/js/avatar.js — Permitir que usuarios verificados editen su propio monigote
let avatarClientCode = readFile('public/js/avatar.js');
if (!avatarClientCode.includes('Solo puedes editar tu propio monigote')) {
    avatarClientCode = avatarClientCode.replace(
        /openEditor\(username\)\s*\{/,
        `openEditor(username) {
            const cleanTarget = String(username || '').trim().toLowerCase();
            if (!cleanTarget) return;
            const currentUser = (global.app && global.app.myPlayerName) ? String(global.app.myPlayerName).trim().toLowerCase() : '';
            const isAuth = Boolean(global.app && global.app.isAuthenticatedUser);
            const isAdmin = Boolean(global.app && global.app.mus && typeof global.app.mus.isAdmin === 'function' && global.app.mus.isAdmin());
            if (!isAuth || (!isAdmin && currentUser !== cleanTarget)) {
                if (typeof alert === 'function') {
                    alert('🔒 Inicia sesión con una cuenta verificada para personalizar tu propio monigote.');
                }
                return;
            }`
    );
    backupAndWrite('public/js/avatar.js', avatarClientCode);
}

// 5. Renderizar monigotes (UserAvatar) en todas las salas de juego
const avatarRenderPatches = [
    {
        file: 'public/js/impostor.js',
        replacements: [
            [
                `<span>\${window.escapeHtml(p.name)} \${p.isAdmin ? '👑' : ''} \${p.isObserver ? '👁️' : ''}</span>`,
                `<span style="display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${p.isAdmin ? '👑' : ''} \${p.isObserver ? '👁️' : ''}</span>`
            ],
            [
                `\${window.escapeHtml(p.name)} \${isTurn ? '🖊️' : ''}`,
                `\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${isTurn ? '🖊️' : ''}`
            ]
        ]
    },
    {
        file: 'public/js/tabu.js',
        replacements: [
            [
                `return \`<li><span>\${p.name} \${p.isAdmin?'👑':''}</span> \${kickBtn}</li>\`;`,
                `return \`<li><span style="display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${p.isAdmin?'👑':''}</span> \${kickBtn}</li>\`;`
            ]
        ]
    },
    {
        file: 'public/js/elmas.js',
        replacements: [
            [
                `li.innerHTML = \`<span>\${window.escapeHtml(p.name)} \${p.isAdmin ? '👑' : ''}</span><span>\${p.score} pts</span>\`;`,
                `li.innerHTML = \`<span style="display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${p.isAdmin ? '👑' : ''}</span><span>\${p.score} pts</span>\`;`
            ],
            [
                `div.innerHTML = \`<div style="font-weight:bold">\${window.escapeHtml(p.name)}</div>`,
                `div.innerHTML = \`<div style="font-weight:bold; display:flex; align-items:center; justify-content:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)}</div>`
            ]
        ]
    },
    {
        file: 'public/js/orden.js',
        replacements: [
            [
                `<span>\${window.escapeHtml(p.name)} \${p.isAdmin?'👑':''}</span>`,
                `<span style="display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${p.isAdmin?'👑':''}</span>`
            ],
            [
                `<span style="font-weight:bold;">\${window.escapeHtml(p.name)}</span>`,
                `<span style="font-weight:bold; display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)}</span>`
            ]
        ]
    },
    {
        file: 'public/js/anecdotas.js',
        replacements: [
            [
                `li.innerHTML = \`<span>\${window.escapeHtml(p.name)} \${p.isAdmin ? '👑' : ''}</span> <span>\${p.score} pts \${check}</span>\`;`,
                `li.innerHTML = \`<span style="display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${p.isAdmin ? '👑' : ''}</span> <span>\${p.score} pts \${check}</span>\`;`
            ],
            [
                `div.innerHTML = \`<div style="font-weight:bold">\${window.escapeHtml(p.name)}</div>`,
                `div.innerHTML = \`<div style="font-weight:bold; display:flex; align-items:center; justify-content:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)}</div>`
            ]
        ]
    },
    {
        file: 'public/js/cifrasyletras.js',
        replacements: [
            [
                `<span>\${p.name} \${p.isAdmin?'👑':''}</span>`,
                `<span style="display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${p.isAdmin?'👑':''}</span>`
            ]
        ]
    },
    {
        file: 'public/js/pinturilloImp.js',
        replacements: [
            [
                `<span>\${p.name} \${p.isAdmin ? '👑' : ''} \${p.isDead ? '💀' : ''}</span>\`;`,
                `<span style="display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${p.isAdmin ? '👑' : ''} \${p.isDead ? '💀' : ''}</span>\`;`
            ],
            [
                `document.getElementById('pintuImpList').innerHTML = players.map(p => \`<li>\${window.escapeHtml(p.name)} \${p.isAdmin?'👑':''}`,
                `document.getElementById('pintuImpList').innerHTML = players.map(p => \`<li><span style="display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${p.isAdmin?'👑':''}</span>`
            ],
            [
                `let html = \`<div style="font-weight:bold; font-size:0.8em">\${p.name}</div>\`;`,
                `let html = \`<div style="font-weight:bold; font-size:0.8em; display:flex; align-items:center; justify-content:center; gap:4px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 20) : ''} \${window.escapeHtml(p.name)}</div>\`;`
            ]
        ]
    },
    {
        file: 'public/js/torres.js',
        replacements: [
            [
                `<span>\${window.escapeHtml(p.name)} \${p.isAdmin ? '👑' : ''}</span>`,
                `<span style="display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${p.isAdmin ? '👑' : ''}</span>`
            ],
            [
                `let html = \`<div style="font-weight:bold; font-size:1.1em; color:#74b9ff;">\${window.escapeHtml(p.name)}</div>\`;`,
                `let html = \`<div style="font-weight:bold; font-size:1.1em; color:#74b9ff; display:flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)}</div>\`;`
            ]
        ]
    },
    {
        file: 'public/js/lobo.js',
        replacements: [
            [
                `li.innerHTML = \`<span>\${window.escapeHtml(p.name)} \${p.isAdmin?'👑':''}</span>\`;`,
                `li.innerHTML = \`<span style="display:inline-flex; align-items:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)} \${p.isAdmin?'👑':''}</span>\`;`
            ],
            [
                `let html = \`<div style="font-weight:bold;">\${window.escapeHtml(p.name)}</div>\`;`,
                `let html = \`<div style="font-weight:bold; display:flex; align-items:center; justify-content:center; gap:6px;">\${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)}</div>\`;`
            ]
        ]
    },
    {
        file: 'public/js/isoitil.js',
        replacements: [
            [
                `<span>\${p.online ? '🟢' : '⚪'} \${window.escapeHtml(p.name)}</span>`,
                `<span style="display:inline-flex; align-items:center; gap:6px;">\${p.online ? '🟢' : '⚪'} \${window.UserAvatar ? window.UserAvatar.render(p.name, 22) : ''} \${window.escapeHtml(p.name)}</span>`
            ]
        ]
    }
];

for (const item of avatarRenderPatches) {
    let code = readFile(item.file);
    let changed = false;
    for (const [from, to] of item.replacements) {
        if (code.includes(from) && !code.includes(to)) {
            code = code.replace(from, to);
            changed = true;
        }
    }
    if (changed) backupAndWrite(item.file, code);
}

// 6. views/games/stats.ejs — Iconos de bloqueo dinámicos según rango
backupAndWrite('views/games/stats.ejs', `<div id="statsSelectionScreen" class="hidden">
        <div class="back-nav">
            <button onclick="app.goBackToHub()">⬅ Volver</button>
        </div>

        <h2 style="color:#00d2d3; font-family:'Poppins', sans-serif;">Rankings de juegos</h2>
        <p style="color:#aaa; font-size:0.9em; margin-bottom:30px;">Selecciona el registro:</p>

        <div class="hub-grid">

            <div id="cardMusStats" class="hub-card" onclick="app.selectRoom('mus')" style="border-left-color: #e1b12c;">
                <div class="hub-icon"><img src="/img/games/cards.png" alt="Mus" style="width:44px;height:44px;object-fit:cover;border-radius:10px;display:block;"></div>
                <div class="hub-info">
                    <div class="hub-title">Mus</div>
                    <div class="hub-desc">Ranking y Parejas (Whitelist).</div>
                </div>
                <div id="musLockIcon" style="font-size:1.5em; color:#09c432">🔒</div>
            </div>

            <div id="cardFifaStats" class="hub-card" onclick="app.selectRoom('fifa')" style="border-left-color: #2ed573;">
                <div class="hub-icon">⚽</div>
                <div class="hub-info">
                    <div class="hub-title">FIFA</div>
                    <div class="hub-desc">Partidos 1vs1 y 2vs2.</div>
                </div>
                <div id="fifaLockIcon" style="font-size:1.5em; color:#09c432">➜</div>
            </div>

            <div id="tierlistBtn" class="hub-card" style="border-left-color: #00cec9;">
                <div class="hub-icon">🏆</div>
                <div class="hub-info">
                    <div class="hub-title">Tier List</div>
                    <div class="hub-desc">Frases Célebres (Whitelist).</div>
                </div>
                <div id="tierlistLockIcon" style="font-size:1.5em; color:#00cec9">🔒</div>
            </div>

            <!-- escondido por ahora, en el futuro solo un whitelist podrá verla -->
            <div class="hub-card hidden" onclick="app.selectRoom('beber')" style="border-left-color: #f368e0;">
                <div class="hub-icon">🍻</div>
                <div class="hub-info">
                    <div class="hub-title">Beber</div>
                    <div class="hub-desc">Registro y Ranking de alcohol.</div>
                </div>
                <div style="font-size:1.5em; color:#09c432">➜</div>
            </div>

            <div class="hub-card hidden" style="border-left-color: #57606f; opacity: 0.5;">
                <div class="hub-icon">➕</div>
                <div class="hub-info">
                    <div class="hub-title">Otro</div>
                </div>
            </div>

        </div>
    </div>
`);

// 7. public/js/main.js — Badges de rango, control UI de creación de sala, botón de monigote propio y gestión de rangos en Admins
let mainCode = readFile('public/js/main.js');

if (!mainCode.includes('getUserRank:')) {
    mainCode = mainCode.replace(
        /updateRestrictedButtons:\s*\(\)\s*=>\s*\{[\s\S]*?\},\s*currentNews:\s*null,/,
        `getUserRank: () => {
        const lowerName = (app.myPlayerName || '').trim().toLowerCase();
        const isSuperAdmin = app.isAuthenticatedUser === true && ['administrador m', 'administrador g', 'administrador de mus', 'xarlie', 'musero', 'japa'].includes(lowerName);
        if (isSuperAdmin) {
            return { code: 'ADMIN', label: 'Super Admin', badge: '👑 Super Admin', color: '#f1c40f' };
        }
        const inWhitelist = app.isAuthenticatedUser === true && Array.isArray(app.musWhitelist) && app.musWhitelist.includes(lowerName);
        if (inWhitelist) {
            return { code: 'WHITELIST', label: 'Whitelist', badge: '⭐ Whitelist', color: '#00cec9' };
        }
        if (app.isAuthenticatedUser === true && lowerName) {
            return { code: 'REGISTERED', label: 'Registrado', badge: '✅ Registrado', color: '#2ed573' };
        }
        return { code: 'ANONYMOUS', label: 'Invitado', badge: '👤 Invitado', color: '#a4b0be' };
    },

    canCreateRoomsClient: () => {
        const rank = app.getUserRank();
        return rank.code !== 'ANONYMOUS';
    },

    updateRestrictedButtons: () => {
        const rank = app.getUserRank();
        const hasWhitelistAccess = rank.code === 'ADMIN' || rank.code === 'WHITELIST';

        const musCard = document.getElementById('cardMusStats');
        const musIcon = document.getElementById('musLockIcon');
        if (musCard) {
            if (!hasWhitelistAccess) {
                musCard.classList.add('disabled');
                if (musIcon) musIcon.textContent = '🔒';
                musCard.onclick = () => {
                    alert("🔒 Acceso Restringido.\\nSolo usuarios verificados en la Whitelist pueden acceder a Mus.");
                };
            } else {
                musCard.classList.remove('disabled');
                if (musIcon) musIcon.textContent = '➜';
                musCard.onclick = () => app.selectRoom('mus');
            }
        }

        const btn = document.getElementById('tierlistBtn');
        const tlIcon = document.getElementById('tierlistLockIcon');
        if (btn) {
            if (!hasWhitelistAccess) {
                btn.classList.add('disabled');
                if (tlIcon) tlIcon.textContent = '🔒';
                btn.onclick = () => {
                    alert("🔒 Acceso Restringido.\\nSolo usuarios verificados en la Whitelist pueden acceder a la Tier List.");
                };
            } else {
                btn.classList.remove('disabled');
                if (tlIcon) tlIcon.textContent = '➜';
                btn.onclick = () => app.selectRoom('tierlist');
            }
        }
    },

    currentNews: null,`
    );

    // Actualizar widget flotante para mostrar rango y monigote
    mainCode = mainCode.replace(
        /if \(profileScreens\.includes\(id\)\) \{[\s\S]*?\} else if \(globalScreens\.includes\(id\) \|\| !app\.currentRoom\) \{[\s\S]*?\} else \{/,
        `const userRank = app.getUserRank();
            const miniAv = window.UserAvatar ? window.UserAvatar.render(playerName, 20) : '';

            if (profileScreens.includes(id)) {
                if (widgetText) {
                    widgetText.innerHTML = \`
                        <div style="font-size:0.75em; opacity:0.9; color:\${userRank.color}; font-weight:bold;">\${userRank.badge}</div>
                        <div style="font-weight:bold; font-size:1.05em; color:var(--accent-green); display:inline-flex; align-items:center; gap:5px; justify-content:flex-end;">\${miniAv} <span>\${window.escapeHtml(playerName)}</span></div>
                    \`;
                }
            } else if (globalScreens.includes(id) || !app.currentRoom) {
                if (widgetText) {
                    widgetText.innerHTML = \`
                        <div style="font-size:0.72em; opacity:0.85; color:\${userRank.color}; font-weight:bold;">\${userRank.badge}</div>
                        <div style="font-weight:bold; font-size:1.05em; color:var(--accent-green); display:inline-flex; align-items:center; gap:5px; justify-content:flex-end;">\${miniAv} <span>\${window.escapeHtml(playerName)}</span></div>
                    \`;
                }
            } else {`
    );

    // En renderLoginScreen: mostrar estado del rango, botón de monigote propio y bloqueo visual de "Crear Sala" para anónimos
    mainCode = mainCode.replace(
        /if \(app\.myPlayerName\) \{\s*nameEntry\.classList\.add\('hidden'\);\s*roomSelect\.classList\.remove\('hidden'\);\s*if\(nameDisplay\) nameDisplay\.innerText = app\.myPlayerName;\s*\} else \{\s*nameEntry\.classList\.remove\('hidden'\);\s*roomSelect\.classList\.add\('hidden'\);\s*setTimeout\(\(\) => document\.getElementById\('username'\)\?\.focus\(\), 100\);\s*\}/,
        `if (app.myPlayerName) {
            nameEntry.classList.add('hidden');
            roomSelect.classList.remove('hidden');
            if(nameDisplay) nameDisplay.innerText = app.myPlayerName;
        } else {
            nameEntry.classList.remove('hidden');
            roomSelect.classList.add('hidden');
            setTimeout(() => document.getElementById('username')?.focus(), 100);
        }

        if (roomSelect) {
            const rank = app.getUserRank();
            let rankBar = document.getElementById('loginRankBanner');
            if (!rankBar) {
                rankBar = document.createElement('div');
                rankBar.id = 'loginRankBanner';
                rankBar.style.cssText = 'margin: 10px 0 14px 0; padding: 10px 12px; border-radius: 10px; background: rgba(15, 23, 42, 0.72); border: 1px solid rgba(255,255,255,0.14); text-align: left; font-size: 0.85em;';
                roomSelect.insertBefore(rankBar, roomSelect.firstChild);
            }
            const canCreate = app.canCreateRoomsClient();
            const safeMyName = window.escapeHtml(app.myPlayerName || '');
            const avatarPreview = (window.UserAvatar && app.myPlayerName) ? window.UserAvatar.render(app.myPlayerName, 26) : '';
            rankBar.innerHTML = canCreate
                ? \`<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                        <div style="display:flex; align-items:center; gap:8px;">
                            \${avatarPreview}
                            <div>
                                <div style="font-weight:bold; color:\${rank.color};">\${rank.badge}</div>
                                <div style="font-size:0.85em; color:#cbd5e1;">Puedes crear salas y editar tu monigote.</div>
                            </div>
                        </div>
                        <button type="button" data-player="\${safeMyName}" onclick="window.UserAvatar && window.UserAvatar.openEditor(this.dataset.player)" style="width:auto; margin:0; padding:6px 10px; font-size:0.8em; background:#8e44ad; color:#fff;">🧑 Mi Monigote</button>
                   </div>\`
                : \`<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                        <div>
                            <div style="font-weight:bold; color:\${rank.color};">\${rank.badge}</div>
                            <div style="font-size:0.85em; color:#cbd5e1;">Puedes unirte a salas activas. Para <b>crear salas</b> o editar tu monigote, inicia sesión con cuenta verificada.</div>
                        </div>
                        <button type="button" onclick="app.auth.openRegister()" style="width:auto; margin:0; padding:6px 10px; font-size:0.8em; background:#3498db; color:#fff;">📝 Registrarme</button>
                   </div>\`;

            const createBtns = Array.from(roomSelect.querySelectorAll('button')).filter(b => (b.getAttribute('onclick') || '').includes("'NEW'"));
            createBtns.forEach(btn => {
                if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.innerText;
                if (!canCreate) {
                    btn.innerText = '🔒 Crear Sala (Solo Registrados)';
                    btn.style.opacity = '0.72';
                } else {
                    btn.innerText = btn.dataset.origLabel;
                    btn.style.opacity = '1';
                }
            });
        }`
    );

    // Bloquear en frontend si intenta crear sala siendo invitado
    mainCode = mainCode.replace(
        /const finalizeJoin = \(\) => \{/,
        `if ((targetId === 'NEW' || (!targetId && app.currentRoom === 'isoitil')) && !app.canCreateRoomsClient()) {
            alert("🔒 Solo los usuarios registrados con cuenta verificada pueden crear salas.\\nÚnete a una sala activa o inicia sesión con una cuenta registrada.");
            return;
        }
        const finalizeJoin = () => {`
    );

    // Añadir panel de Usuarios Registrados y Rangos en authRequestsList
    mainCode = mainCode.replace(
        /const requests = data\.requests \|\| \[\];\s*const musWhitelist = data\.musWhitelist \|\| \[\];/,
        `const requests = data.requests || [];
    const musWhitelist = data.musWhitelist || [];
    const registeredUsers = data.registeredUsers || [];`
    );

    mainCode = mainCode.replace(
        /musHtml \+= `<\/ul><\/div>`;\s*list\.innerHTML = reqHtml \+ musHtml;/,
        `musHtml += \`</ul></div>\`;

    const superAdmins = new Set(['administrador m', 'administrador g', 'administrador de mus', 'xarlie', 'musero', 'japa']);
    let usersHtml = \`<div class="admin-glass-box">
        <h3 class="admin-gold-title">👥 Usuarios Registrados y Rangos (\${registeredUsers.length})</h3>
        <ul style="list-style:none; padding:0; margin:0; max-height:300px; overflow-y:auto;">\`;

    registeredUsers.forEach(u => {
        const uname = String(u.username || '').toLowerCase();
        const safeU = window.escapeHtml(uname);
        const isSuper = superAdmins.has(uname);
        const isWl = musWhitelist.includes(uname);
        const badge = isSuper
            ? '<span style="color:#f1c40f; font-weight:bold;">👑 Super Admin</span>'
            : isWl
                ? '<span style="color:#00cec9; font-weight:bold;">⭐ Whitelist</span>'
                : '<span style="color:#2ed573; font-weight:bold;">✅ Registrado</span>';
        const wlBtn = isSuper ? '' : isWl
            ? \`<button data-u="\${safeU}" onclick="socket.emit('removeMusWhitelist', {admin: app.myPlayerName, name: this.dataset.u})" style="background:#e67e22; padding:4px 8px; font-size:0.75em; width:auto; margin:0;">Quitar WL</button>\`
            : \`<button data-u="\${safeU}" onclick="socket.emit('addMusWhitelist', {admin: app.myPlayerName, name: this.dataset.u})" style="background:#00cec9; color:#111; padding:4px 8px; font-size:0.75em; width:auto; margin:0;">+ Whitelist</button>\`;
        const delBtn = isSuper ? '' : \`<button data-u="\${safeU}" onclick="if(confirm('¿Eliminar cuenta registrada ' + this.dataset.u + '?')) socket.emit('deleteRegisteredUser', {username: this.dataset.u})" style="background:var(--accent-red); padding:4px 8px; font-size:0.75em; width:auto; margin:0;">🗑️</button>\`;

        usersHtml += \`
            <li class="admin-glass-item" style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 12px; margin-bottom:8px; flex-wrap:wrap;">
                <div>
                    <b style="font-size:1em;">\${safeU}</b>
                    <div style="font-size:0.8em;">\${badge}</div>
                </div>
                <div style="display:flex; gap:6px; align-items:center;">\${wlBtn}\${delBtn}</div>
            </li>\`;
    });

    if (registeredUsers.length === 0) usersHtml += "<p style='color:var(--text-muted); text-align:center;'>No hay usuarios registrados.</p>";
    usersHtml += \`</ul></div>\`;

    list.innerHTML = reqHtml + musHtml + usersHtml;`
    );

    backupAndWrite('public/js/main.js', mainCode);
}

// 8. test/ranksAndPermissions.test.js — Suite de tests para rangos, creación de salas y avatares
backupAndWrite('test/ranksAndPermissions.test.js', `'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const Database = require('better-sqlite3');
const loadGameIsolated = require('./helpers/loadGameIsolated');
const {
    RANKS,
    markSocketAuthenticated,
    isSocketAdmin,
    isSocketRegistered,
    canSocketCreateRoom,
    getSocketRank,
    hasMinimumRank
} = require('../lib/socketAuthorization');
const impostor = require('../games/impostor');
const { createEngine } = require('../games/isoItilChallenge');

function createMockSocket(id, enforceRooms = true) {
    const emitter = new EventEmitter();
    const emitted = [];
    const joined = new Set();
    return {
        id,
        data: enforceRooms ? { enforceRegisteredRoomCreation: true } : {},
        emitted,
        joined,
        on: emitter.on.bind(emitter),
        emit(event, payload) {
            emitted.push({ event, payload });
            return true;
        },
        trigger(event, ...args) {
            emitter.emit(event, ...args);
        },
        join(room) {
            joined.add(room);
        },
        leave(room) {
            joined.delete(room);
        },
        to() {
            return { emit() {} };
        }
    };
}

test('Jerarquía de rangos distingue Anónimo, Registrado, Whitelist y Super Admin', () => {
    const whitelist = new Set(['carlos']);
    const anon = { data: {} };
    assert.equal(getSocketRank(anon, { whitelistSet: whitelist }), RANKS.ANONYMOUS);
    assert.equal(hasMinimumRank(anon, RANKS.REGISTERED, { whitelistSet: whitelist }), false);

    const reg = { data: {} };
    markSocketAuthenticated(reg, 'ana', true);
    assert.equal(isSocketRegistered(reg), true);
    assert.equal(getSocketRank(reg, { whitelistSet: whitelist }), RANKS.REGISTERED);
    assert.equal(hasMinimumRank(reg, RANKS.REGISTERED, { whitelistSet: whitelist }), true);
    assert.equal(hasMinimumRank(reg, RANKS.WHITELIST, { whitelistSet: whitelist }), false);

    const wl = { data: {} };
    markSocketAuthenticated(wl, 'Carlos', true);
    assert.equal(getSocketRank(wl, { whitelistSet: whitelist }), RANKS.WHITELIST);
    assert.equal(hasMinimumRank(wl, RANKS.WHITELIST, { whitelistSet: whitelist }), true);
    assert.equal(hasMinimumRank(wl, RANKS.ADMIN, { whitelistSet: whitelist }), false);

    const admin = { data: {} };
    markSocketAuthenticated(admin, 'xarlie', true);
    assert.equal(isSocketAdmin(admin), true);
    assert.equal(getSocketRank(admin, { whitelistSet: whitelist }), RANKS.ADMIN);
    assert.equal(hasMinimumRank(admin, RANKS.ADMIN, { whitelistSet: whitelist }), true);
});

test('Solo usuarios registrados pueden crear salas en servidor, pero invitados pueden unirse a salas activas', () => {
    const anonSocket = createMockSocket('anon-1', true);
    assert.equal(canSocketCreateRoom(anonSocket), false);

    impostor.handleJoin(anonSocket, 'Invitado', 'NEW', {});
    assert.ok(anonSocket.emitted.some(e => e.event === 'joinError' && /registrados/i.test(e.payload)));

    const regSocket = createMockSocket('reg-1', true);
    markSocketAuthenticated(regSocket, 'usuarioverificado', true);
    assert.equal(canSocketCreateRoom(regSocket), true);

    impostor.handleJoin(regSocket, 'usuarioverificado', 'NEW', {});
    const joinedMsg = regSocket.emitted.find(e => e.event === 'joinedSuccess');
    assert.ok(joinedMsg, 'Usuario verificado debe poder crear sala');

    // Ahora el invitado SÍ puede unirse a esa sala ya creada
    const guestJoinSocket = createMockSocket('anon-2', true);
    impostor.handleJoin(guestJoinSocket, 'Invitado2', joinedMsg.payload.roomId, {});
    assert.ok(guestJoinSocket.emitted.some(e => e.event === 'joinedSuccess'), 'Invitado debe poder entrar a sala existente');

    // ISO & ITIL Challenge también bloquea creación a invitados en servidor
    const io = { on() {}, to() { return { emit() {} }; } };
    const engine = createEngine({ startCleanup: false });
    engine.init(io);
    const isoAnon = createMockSocket('iso-anon', true);
    engine.handleSocket(io, isoAnon);
    let isoRes = null;
    isoAnon.trigger('iso:host:create', { name: 'Invitado', mode: 'CLASSIC' }, (res) => { isoRes = res; });
    assert.equal(isoRes?.ok, false);
    assert.match(isoRes?.error || '', /registrados/i);
});

test('FIFA permite consultar datos a invitados pero bloquea crear salas o partidos sin cuenta verificada', () => {
    const db = new Database(loadGameIsolated.databasePath);
    db.exec('DROP TABLE IF EXISTS fifa_rooms; DROP TABLE IF EXISTS fifa_players; DROP TABLE IF EXISTS fifa_matches;');
    db.close();

    delete require.cache[require.resolve('../games/fifa')];
    const fifa = loadGameIsolated('fifa');
    const io = { emit() {} };

    const anon = createMockSocket('fifa-anon', true);
    fifa(io, anon);
    anon.trigger('fifa_action', { type: 'addRoom', value: 'Liga Pirata' });
    assert.ok(anon.emitted.some(e => e.event === 'fifa_msg' && /registrados/i.test(e.payload)));

    const reg = createMockSocket('fifa-reg', true);
    markSocketAuthenticated(reg, 'jugadora', true);
    fifa(io, reg);
    reg.trigger('fifa_action', { type: 'addRoom', value: 'Liga Oficial' });
    reg.trigger('fifa_action', { type: 'getData' });
    const data = reg.emitted.find(e => e.event === 'fifa_data')?.payload;
    assert.ok(data?.rooms?.includes('Liga Oficial'));
});
`);

console.log('\n🎉 Todos los archivos actualizados correctamente.');
