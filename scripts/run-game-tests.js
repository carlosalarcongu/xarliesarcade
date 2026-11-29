'use strict';

const fs = require('node:fs');
const path = require('node:path');

const game = process.argv[2];
const knownGames = [
    'impostor', 'lobo', 'anecdotas', 'elmas', 'tabu', 'pinturilloImp', 'mus',
    'cifrasyletras', 'give', 'orden', 'contexto', 'consejo', 'fiesta', 'trivial',
    'fifa', 'torres', 'darkstories', 'beber', 'analytics', 'tierlist', 'feedback',
    'torneos', 'isoItilChallenge'
];

if (!game || !knownGames.includes(game)) {
    console.error(`Uso: npm run test:game -- <${knownGames.join('|')}>`);
    process.exit(2);
}

const testDir = path.join(__dirname, '..', 'test');
const files = fs.readdirSync(testDir);
const focused = files
    .filter(file => file.endsWith('.test.js') &&
        (file.toLowerCase() === `${game.toLowerCase()}.test.js` || file.toLowerCase().startsWith(`${game.toLowerCase()}security.test.js`)))
    .map(file => path.join(testDir, file));
const sharedSuites = {
    darkstories: ['darkstoriesClientSafety.test.js'],
    fifa: ['fifaClientSafety.test.js'],
    mus: ['musClientSafety.test.js'],
    impostor: ['impostorSecrets.test.js'],
    tabu: ['tabuSecrets.test.js'],
    elmas: ['roomAdminAuthorization.test.js'],
    pinturilloImp: ['roomAdminAuthorization.test.js'],
    torres: ['roomAdminAuthorization.test.js'],
    cifrasyletras: ['roomAdminAuthorization.test.js'],
    orden: ['roomAdminAuthorization.test.js']
};
const shared = [...(sharedSuites[game] || []), ...(['elmas', 'impostor', 'pinturilloImp', 'torres', 'cifrasyletras', 'orden'].includes(game) ? ['roomAdminAuthorization.test.js'] : [])]
    .map(file => path.join(testDir, file));
if (focused.length === 0) {
    process.env.ARCADE_TEST_GAME = game;
    require(path.join(testDir, 'gameModule.contract.test.js'));
}
[...focused, ...shared].forEach(require);
