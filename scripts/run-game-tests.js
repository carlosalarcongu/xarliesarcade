'use strict';

const fs = require('node:fs');
const path = require('node:path');

const game = process.argv[2];
const knownGames = [
    'impostor', 'lobo', 'anecdotas', 'elmas', 'tabu', 'pinturilloImp', 'mus',
    'cifrasyletras', 'give', 'orden', 'contexto', 'wordle', 'consejo', 'fiesta', 'trivial',
    'fifa', 'torres', 'darkstories', 'beber', 'analytics', 'tierlist', 'feedback',
    'torneos', 'perfilia', 'unanimix', 'axf', 'subastax'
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
    orden: ['roomAdminAuthorization.test.js'],
    perfilia: ['perfiliaEngine.test.js', 'perfiliaBoard.test.js', 'perfiliaMultiplayer.test.js', 'perfiliaClient.test.js', 'perfiliaIntegration.test.js'],
    unanimix: ['unanimixEngine.test.js', 'unanimixMultiplayer.test.js', 'unanimixClient.test.js', 'unanimixIntegration.test.js'],
    axf: ['axfEngine.test.js', 'axfMultiplayer.test.js', 'axfClient.test.js', 'axfIntegration.test.js', 'axfHubIntegration.test.js'],
    subastax: ['subastaxEngine.test.js', 'subastaxMultiplayer.test.js', 'subastaxClient.test.js', 'subastaxIntegration.test.js']
};
const shared = [...(sharedSuites[game] || []), ...(['elmas', 'impostor', 'pinturilloImp', 'torres', 'cifrasyletras', 'orden'].includes(game) ? ['roomAdminAuthorization.test.js'] : [])]
    .map(file => path.join(testDir, file));
if (focused.length === 0) {
    process.env.ARCADE_TEST_GAME = game;
    require(path.join(testDir, 'gameModule.contract.test.js'));
}
[...focused, ...shared].forEach(require);
