'use strict';

const fs = require('fs');
const path = require('path');

function readFile(rel) {
    return fs.readFileSync(path.join(__dirname, rel), 'utf8');
}

function writeFile(rel, content) {
    fs.writeFileSync(path.join(__dirname, rel), content, 'utf8');
    console.log('✅ Actualizado:', rel);
}

// 1. public/js/main.js — Leer el input dentro de #passwordModal, restaurar sesión real en onload y limpiar sesión al cambiar nombre
let mainJs = readFile('public/js/main.js');

mainJs = mainJs.replace(
    /submitPassword:\s*\(\)\s*=>\s*\{[\s\S]*?if \(callback\) callback\(\);\s*\}\);\s*\},/,
    `submitPassword: () => {
        const modal = document.getElementById('passwordModal');
        const input = modal ? modal.querySelector('input[type="password"]') : document.getElementById('adminPasswordInput');
        const pwd = input ? input.value : '';
        const name = (app.auth.pendingName || app.myPlayerName || '').trim().toLowerCase();
        const callback = app.auth.pendingCallback;

        if (!pwd) return alert("Introduce la contraseña.");
        if (!name) return alert("Nombre de usuario no especificado.");

        socket.emit('verifyPassword', { username: name, password: pwd }, (response) => {
            if (!response || !response.success) {
                alert("Contraseña incorrecta.");
                if (input) input.value = '';
                return;
            }
            app.myPlayerName = name;
            localStorage.setItem('global_username', name);
            app.isAuthenticatedUser = true;
            app.syncSession();
            if (typeof app.updateRestrictedButtons === 'function') app.updateRestrictedButtons();
            if (modal) modal.classList.add('hidden');
            if (input) input.value = '';
            if (callback) callback();
        });
    },`
);

mainJs = mainJs.replace(
    /showPasswordModal:\s*\(name,\s*callback\)\s*=>\s*\{[\s\S]*?setTimeout\(\(\) => input\.focus\(\), 100\);\s*\}\s*\},/,
    `showPasswordModal: (name, callback) => {
        app.auth.pendingName = (name || '').trim().toLowerCase();
        app.auth.pendingCallback = callback;
        const modal = document.getElementById('passwordModal');
        if (modal) modal.classList.remove('hidden');
        const input = modal ? modal.querySelector('input[type="password"]') : document.getElementById('adminPasswordInput');
        if (input) {
            input.value = '';
            setTimeout(() => input.focus(), 100);
        }
    },`
);

// Sincronizar sesión real con el servidor en window.onload
mainJs = mainJs.replace(
    /socket\.emit\('checkAuthRequirement',\s*correctedName,\s*\(res\)\s*=>\s*\{[\s\S]*?if\(app\.currentScreenId\) app\.showScreen\(app\.currentScreenId, true\);\s*\}\);/,
    `app.restoreAuthSession((restored) => {
                if (!restored) {
                    app.isAuthenticatedUser = false;
                }
                if (typeof app.updateRestrictedButtons === 'function') app.updateRestrictedButtons();
                if (app.currentScreenId) app.showScreen(app.currentScreenId, true);
            });`
);

// Al cambiar de nombre / cerrar sesión, invalidar también el token en el servidor
mainJs = mainJs.replace(
    /localStorage\.removeItem\('global_username'\);\s*app\.myPlayerName = null;\s*app\.isAuthenticatedUser = false;/g,
    `const oldTok = localStorage.getItem('arcade_session_token');
        if (oldTok) socket.emit('logoutSession', oldTok);
        localStorage.removeItem('global_username');
        const uInp = document.getElementById('username');
        if (uInp) uInp.value = '';
        app.myPlayerName = null;
        app.isAuthenticatedUser = false;`
);

writeFile('public/js/main.js', mainJs);

// 2. test/ranksAndPermissions.test.js — Enlazar regSocket.server = mockIo
let testJs = readFile('test/ranksAndPermissions.test.js');
testJs = testJs.replace(
    "const regSocket = createMockSocket('reg-1', true);",
    "const regSocket = createMockSocket('reg-1', true); regSocket.server = mockIo;"
);
writeFile('test/ranksAndPermissions.test.js', testJs);
