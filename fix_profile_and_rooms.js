'use strict';

const fs = require('fs');
const path = require('path');

function readFile(relPath) {
    return fs.readFileSync(path.join(__dirname, relPath), 'utf8');
}

function writeFile(relPath, content) {
    fs.writeFileSync(path.join(__dirname, relPath), content, 'utf8');
    console.log('✅ Actualizado:', relPath);
}

// 1. lib/socketAuthorization.js — Permitir crear salas a todos los usuarios (base y registrados)
let authLib = readFile('lib/socketAuthorization.js');
authLib = authLib.replace(
    /function canSocketCreateRoom\(socket\) \{[\s\S]*?\}/,
    `function canSocketCreateRoom(socket) {
    return Boolean(socket);
}`
);
writeFile('lib/socketAuthorization.js', authLib);

// 2. public/js/main.js — Rehabilitar creación de salas para usuarios base y abrir Página de Perfil al clicar el widget
let mainJs = readFile('public/js/main.js');

// 2a. Permitir crear salas en cliente a todos los usuarios
mainJs = mainJs.replace(
    /canCreateRoomsClient:\s*\(\)\s*=>\s*\{[\s\S]*?\},/,
    `canCreateRoomsClient: () => true,`
);

// Eliminar alerta de bloqueo al crear sala en joinGame
mainJs = mainJs.replace(
    /if \(\(targetId === 'NEW' \|\| \(!targetId && app\.currentRoom === 'isoitil'\)\) && !app\.canCreateRoomsClient\(\)\) \{[\s\S]*?return;\s*\}\s*/,
    ''
);

// Limpiar banner anterior en loginScreen y dejar un acceso directo discreto al perfil/registro
mainJs = mainJs.replace(
    /if \(roomSelect\) \{[\s\S]*?createBtns\.forEach[\s\S]*?\}\);[\s\S]*?\}/,
    `if (roomSelect) {
            const rank = app.getUserRank();
            let rankBar = document.getElementById('loginRankBanner');
            if (!rankBar) {
                rankBar = document.createElement('div');
                rankBar.id = 'loginRankBanner';
                rankBar.style.cssText = 'margin: 10px 0 14px 0; padding: 10px 12px; border-radius: 10px; background: rgba(15, 23, 42, 0.72); border: 1px solid rgba(255,255,255,0.14); text-align: left; font-size: 0.85em;';
                roomSelect.insertBefore(rankBar, roomSelect.firstChild);
            }
            const safeMyName = window.escapeHtml(app.myPlayerName || '');
            const avatarPreview = (window.UserAvatar && app.myPlayerName) ? window.UserAvatar.render(app.myPlayerName, 26) : '';
            rankBar.innerHTML = app.isAuthenticatedUser
                ? \`<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                        <div style="display:flex; align-items:center; gap:8px;">
                            \${avatarPreview}
                            <div>
                                <div style="font-weight:bold; color:\${rank.color};">\${rank.badge}</div>
                                <div style="font-size:0.82em; color:#cbd5e1;">Cuenta verificada</div>
                            </div>
                        </div>
                        <button type="button" data-player="\${safeMyName}" onclick="window.UserAvatar && window.UserAvatar.openEditor(this.dataset.player)" style="width:auto; margin:0; padding:6px 10px; font-size:0.8em; background:#8e44ad; color:#fff;">🧑 Mi Monigote</button>
                   </div>\`
                : \`<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                        <div>
                            <div style="font-weight:bold; color:\${rank.color};">\${rank.badge}</div>
                            <div style="font-size:0.82em; color:#cbd5e1;">Registra tu nombre para protegerlo y personalizar tu monigote.</div>
                        </div>
                        <button type="button" onclick="app.auth.openRegister()" style="width:auto; margin:0; padding:6px 10px; font-size:0.8em; background:#3498db; color:#fff;">📝 Registrarme</button>
                   </div>\`;
        }`
);

// 2b. Hacer que clicar el widget flotante abra app.openProfile() en lugar de borrar el nombre
mainJs = mainJs.replace(
    /if \(!hasMoved\) \{\s*setTimeout\(\(\) => app\.changeName\(\), 50\);\s*\}/,
    `if (!hasMoved) {
                setTimeout(() => app.openProfile(), 50);
            }`
);

// 2c. Registrar 'profileScreen' en showScreen y profileScreens
mainJs = mainJs.replace(
    /'analyticsScreen', 'authAdminScreen', 'tierlistScreen',/,
    `'analyticsScreen', 'authAdminScreen', 'tierlistScreen', 'profileScreen',`
);
mainJs = mainJs.replace(
    /const profileScreens = \['hubScreen', 'loginScreen', 'statsSelectionScreen', 'authAdminScreen'\];/,
    `const profileScreens = ['hubScreen', 'loginScreen', 'profileScreen', 'statsSelectionScreen', 'authAdminScreen'];`
);

// 2d. Añadir app.openProfile() y app.renderProfileScreen() si no existen aún
if (!mainJs.includes('openProfile:')) {
    mainJs = mainJs.replace(
        /changeName:\s*\(\)\s*=>\s*\{/,
        `openProfile: () => {
        if (!app.myPlayerName) {
            app.renderLoginScreen(null);
            return;
        }
        app.renderProfileScreen();
        app.showScreen('profileScreen');
    },

    renderProfileScreen: () => {
        let screen = document.getElementById('profileScreen');
        if (!screen) {
            screen = document.createElement('div');
            screen.id = 'profileScreen';
            screen.className = 'hidden';
            const hub = document.getElementById('hubScreen');
            if (hub && hub.parentNode) {
                hub.parentNode.insertBefore(screen, hub.nextSibling);
            } else {
                document.body.appendChild(screen);
            }
        }

        const name = app.myPlayerName || 'Anónimo';
        const safeName = window.escapeHtml(name);
        const rank = app.getUserRank();
        const isVerified = app.isAuthenticatedUser === true;
        const avatarHtml = window.UserAvatar ? window.UserAvatar.render(name, 84) : '<div style="font-size:3em;">👤</div>';

        const perksHtml = isVerified
            ? \`<ul style="list-style:none; padding:0; margin:12px 0 0 0; text-align:left; font-size:0.88em; color:#dfe6e9; display:flex; flex-direction:column; gap:6px;">
                    <li>✅ Nickname protegido con contraseña</li>
                    <li>✅ Crear y unirse a todas las salas de juego</li>
                    <li>✅ Personalizar tu propio Monigote</li>
                    <li>✅ Crear torneos personalizados</li>
                    <li>\${(rank.code === 'WHITELIST' || rank.code === 'ADMIN') ? '✅ Acceso a Mus y Tier List (Whitelist)' : '🔒 Mus y Tier List (requiere Whitelist)'}</li>
               </ul>\`
            : \`<ul style="list-style:none; padding:0; margin:12px 0 0 0; text-align:left; font-size:0.88em; color:#dfe6e9; display:flex; flex-direction:column; gap:6px;">
                    <li>✅ Crear y unirse a todas las salas de juego</li>
                    <li>✅ Consultar rankings públicos (FIFA)</li>
                    <li>🔒 Personalizar tu Monigote (requiere cuenta registrada)</li>
                    <li>🔒 Proteger tu nombre con contraseña y crear torneos</li>
               </ul>\`;

        const primaryActionBtn = isVerified
            ? \`<button type="button" data-player="\${safeName}" onclick="window.UserAvatar && window.UserAvatar.openEditor(this.dataset.player)" class="main-btn" style="background:#8e44ad; margin-bottom:10px;">
                    🧑 Personalizar mi Monigote
               </button>\`
            : \`<button type="button" onclick="app.auth.openRegister()" class="main-btn" style="background:#3498db; margin-bottom:10px;">
                    📝 Registrar y Proteger mi Nombre
               </button>\`;

        screen.innerHTML = \`
            <div class="back-nav">
                <button onclick="app.goBackToHub(false)">⬅ Volver al Inicio</button>
            </div>

            <h2 style="color:#ffa502; margin-bottom:15px;">👤 Mi Perfil</h2>

            <div class="card" style="max-width:440px; margin:0 auto; border:2px solid \${rank.color};">
                <div style="display:flex; flex-direction:column; align-items:center; gap:10px; padding-bottom:15px; border-bottom:1px solid rgba(255,255,255,0.12);">
                    <div style="background:rgba(15,23,42,0.85); padding:14px; border-radius:50%; border:2px solid \${rank.color}; display:flex; align-items:center; justify-content:center;">
                        \${avatarHtml}
                    </div>
                    <div style="font-size:1.5em; font-weight:bold; color:#fff;">\${safeName}</div>
                    <span style="background:rgba(15,23,42,0.9); color:\${rank.color}; border:1px solid \${rank.color}; padding:4px 12px; border-radius:20px; font-size:0.85em; font-weight:bold;">
                        \${rank.badge}
                    </span>
                </div>

                <div style="margin:15px 0;">
                    <div style="font-size:0.8em; text-transform:uppercase; letter-spacing:1px; color:var(--text-muted); text-align:left;">Permisos de tu cuenta</div>
                    \${perksHtml}
                </div>

                <div style="margin-top:20px;">
                    \${primaryActionBtn}
                    <button type="button" onclick="app.changeName()" class="main-btn" style="background:#57606f; margin:0;">
                        ✏️ Cambiar de Nombre / Cerrar Sesión
                    </button>
                </div>
            </div>
        \`;
    },

    changeName: () => {`
    );

    // Refrescar la pantalla de perfil automáticamente cuando se guarda el monigote
    mainJs = mainJs.replace(
        /window\.onload = function\(\) \{/,
        `if (window.UserAvatar && typeof window.UserAvatar.onChange === 'function') {
    window.UserAvatar.onChange(() => {
        if (app.currentScreenId === 'profileScreen' && typeof app.renderProfileScreen === 'function') {
            app.renderProfileScreen();
        }
    });
}

window.onload = function() {`
    );
}

writeFile('public/js/main.js', mainJs);

// 3. test/ranksAndPermissions.test.js — Actualizar tests al nuevo modelo de permisos y pasar mockSocket correcto a impostor
writeFile('test/ranksAndPermissions.test.js', `'use strict';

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

test('Usuarios base y registrados pueden crear salas y unirse a ellas', () => {
    const setupDb = new Database(loadGameIsolated.databasePath);
    setupDb.exec('CREATE TABLE IF NOT EXISTS impostor_data (categoria TEXT, aux1 TEXT)');
    setupDb.close();
    delete require.cache[require.resolve('../games/impostor')];
    const impostor = loadGameIsolated('impostor');

    const mockIo = { on() {}, to() { return { emit() {} }; } };
    const baseSocket = createMockSocket('base-1', true);
    assert.equal(canSocketCreateRoom(baseSocket), true);
    impostor(mockIo, baseSocket);

    impostor.handleJoin(baseSocket, 'edgeaaa', 'NEW', {});
    const joinedMsg = baseSocket.emitted.find(e => e.event === 'joinedSuccess');
    assert.ok(joinedMsg, 'Usuario base debe poder crear sala');

    const guestJoinSocket = createMockSocket('base-2', true);
    impostor(mockIo, guestJoinSocket);
    impostor.handleJoin(guestJoinSocket, 'Invitado2', joinedMsg.payload.roomId, {});
    assert.ok(guestJoinSocket.emitted.some(e => e.event === 'joinedSuccess'), 'Otro usuario debe poder entrar a sala existente');

    // ISO & ITIL Challenge también permite crear sala a usuarios base
    const engine = createEngine({ startCleanup: false });
    engine.init(mockIo);
    const isoBase = createMockSocket('iso-base', true);
    engine.handleSocket(mockIo, isoBase);
    let isoRes = null;
    isoBase.trigger('iso:host:create', { name: 'edgeaaa', mode: 'CLASSIC' }, (res) => { isoRes = res; });
    assert.equal(isoRes?.ok, true);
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

console.log('\n🎉 Parche aplicado correctamente.');
