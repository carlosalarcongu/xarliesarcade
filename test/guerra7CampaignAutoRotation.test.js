const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// Fase 5: comprobaciones de comportamiento en lugar de buscar texto.
const Simulator = require('../lib/guerra7/combatSimulator');
const { getInitialUnitIdsForClan } = require('../lib/guerra7/combatConfig');

function soloBattle(options = {}) {
    const side = (id, isCpu) => ({
        id,
        name: id,
        clanId: 'cazador',
        unlockedUnitIds: getInitialUnitIdsForClan('cazador'),
        autoLaunch: true,
        isCpu
    });

    return Simulator.createBattle({
        battleId: 'rotation',
        laneSpacingM: 1,
        randomSeed: 5,
        teams: [side('attacker', false), side('defender', true)],
        ...options
    });
}

function launchedTypes(battle, teamId) {
    return new Set(battle.units.filter(unit => unit.teamId === teamId).map(unit => unit.unitTypeId));
}

test('Guerra 7: la rotación automática está desactivada por defecto y en campaña', () => {
    assert.equal(soloBattle().autoRotateLaunch, false);

    // La campaña la desactiva expresamente (decisión D3 de la Fase 2).
    const manager = read('lib/guerra7/campaignBattleManager.js');
    assert.match(manager, /autoRotateLaunch:\s*false/);
});

test('Guerra 7: el automático lanza exclusivamente la tropa seleccionada', () => {
    const battle = soloBattle();
    const selected = battle.teams.find(team => team.id === 'attacker').selectedUnitId;

    for (let i = 0; i < 400; i++) Simulator.advanceBattle(battle, 50);

    assert.deepEqual([...launchedTypes(battle, 'attacker')], [selected]);
});

test('Guerra 7: con la rotación activada se lanza el ejército completo', () => {
    const battle = soloBattle({ autoRotateLaunch: true });

    for (let i = 0; i < 1200; i++) Simulator.advanceBattle(battle, 50);

    assert.ok(launchedTypes(battle, 'attacker').size > 1);
});

test('Guerra 7: lanzar reinicia todas las recargas (simulación individual)', () => {
    const battle = soloBattle();
    Simulator.setAutoLaunch(battle, 'attacker', false);
    Simulator.advanceBattle(battle, 5000);

    const team = battle.teams.find(item => item.id === 'attacker');
    assert.ok(Object.values(team.launchCooldowns).every(value => value === 0), 'recargas listas');

    assert.equal(Simulator.launchUnit(battle, 'attacker', { laneIndex: 3 }).launched, true);
    assert.ok(Object.values(team.launchCooldowns).every(value => value > 0), 'todas reiniciadas');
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
