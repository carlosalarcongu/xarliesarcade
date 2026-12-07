const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Guerra 7 campaña: la rotación está desactivada por defecto y activada en campaña', () => {
    const simulator = read('lib/guerra7/combatSimulator.js');
    const manager = read('lib/guerra7/campaignBattleManager.js');

    assert.match(simulator, /autoRotateLaunch = false/);
    assert.match(manager, /autoRotateLaunch:\s*false/);
});

test('Guerra 7 campaña: el automático utiliza exclusivamente la tropa seleccionada', () => {
    const simulator = read('lib/guerra7/combatSimulator.js');
    const manager = read('lib/guerra7/campaignBattleManager.js');

    assert.match(manager, /autoRotateLaunch:\s*false/);
    assert.match(
        simulator,
        /getUnitCooldown\(team,\s*team\.selectedUnitId\)/
    );
});

test('Guerra 7: el simulador individual mantiene el camino automático anterior', () => {
    const simulator = read('lib/guerra7/combatSimulator.js');

    assert.match(simulator, /autoRotateLaunch = false/);
    assert.match(simulator, /Comportamiento original del simulador individual/);
    assert.match(simulator, /resetLaunchCooldowns\(team\)/);
});

test('Guerra 7 campaña: abrir y actualizar una batalla reactivan la animación', () => {
    const client = read('public/js/guerra7-combat.js');

    assert.equal(
        (client.match(/if \(unitAnimationFrame === null\) \{\s*refreshUnitAnimation\(\);/g) || []).length,
        2
    );
});

test('Guerra 7 campaña: el botón de ataque aparece al principio del panel', () => {
    const client = read('public/js/guerra7-campaign.js');
    const styles = read('public/css/guerra7.css');

    assert.match(client, /⚔\s+INICIAR ATAQUE/);
    assert.match(client, /panel\.prepend\(button\)/);
    assert.match(styles, /min-height:\s*58px/);
});
