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

// 1. public/js/main.js — Priorizar app.myPlayerName sobre #username oculto y mostrar usuario en passwordModal
let mainJs = readFile('public/js/main.js');

mainJs = mainJs.replace(
    /const nameInput = document\.getElementById\('username'\);\s*let name = "";\s*if \(nameInput && nameInput\.value\.trim\(\)\.length > 0\) \{\s*name = nameInput\.value\.trim\(\)\.toLowerCase\(\);\s*\} else if \(app\.myPlayerName\) \{\s*name = app\.myPlayerName\.toLowerCase\(\);\s*\}/,
    `const nameEntryArea = document.getElementById('nameEntryArea');
        const nameEntryVisible = nameEntryArea && !nameEntryArea.classList.contains('hidden');
        const nameInput = document.getElementById('username');
        let name = "";

        if (app.myPlayerName && !nameEntryVisible) {
            name = app.myPlayerName.trim().toLowerCase();
        } else if (nameInput && nameInput.value.trim().length > 0) {
            name = nameInput.value.trim().toLowerCase();
        } else if (app.myPlayerName) {
            name = app.myPlayerName.trim().toLowerCase();
        }`
);

mainJs = mainJs.replace(
    /showPasswordModal:\s*\(name,\s*callback\)\s*=>\s*\{[\s\S]*?setTimeout\(\(\) => input\.focus\(\), 100\);\s*\}\s*\},/,
    `showPasswordModal: (name, callback) => {
        const cleanName = (name || '').trim().toLowerCase();
        app.auth.pendingName = cleanName;
        app.auth.pendingCallback = callback;
        const modal = document.getElementById('passwordModal');
        if (modal) modal.classList.remove('hidden');
        const userLabel = document.getElementById('passwordModalUsername');
        if (userLabel) userLabel.textContent = cleanName;
        const input = modal ? modal.querySelector('input[type="password"]') : document.getElementById('adminPasswordInput');
        if (input) {
            input.value = '';
            setTimeout(() => input.focus(), 100);
        }
    },`
);

writeFile('public/js/main.js', mainJs);

// 2. views/partials/modals.ejs — Mostrar usuario en el modal y evitar autofill cruzado
let modalsEjs = readFile('views/partials/modals.ejs');
modalsEjs = modalsEjs.replace(
    '<p style="color:#aaa; font-size:0.9em; margin-bottom:15px;">Introduce la contraseña para verificar tu identidad:</p>',
    '<p style="color:#aaa; font-size:0.9em; margin-bottom:15px;">Introduce la contraseña de <strong id="passwordModalUsername" style="color:#fff;"></strong> para verificar tu identidad:</p>'
);
modalsEjs = modalsEjs.replace(
    'id="adminPasswordInput" placeholder="********"',
    'id="adminPasswordInput" name="arcade_verify_pwd" autocomplete="new-password" placeholder="********"'
);
writeFile('views/partials/modals.ejs', modalsEjs);

// 3. views/partials/login.ejs — Evitar autofill de Edge en #username
let loginEjs = readFile('views/partials/login.ejs');
loginEjs = loginEjs.replace(
    'id="username" placeholder="Tu nombre..." maxlength="18" autocomplete="off"',
    'id="username" name="arcade_player_nick" placeholder="Tu nombre..." maxlength="18" autocomplete="off"'
);
writeFile('views/partials/login.ejs', loginEjs);
