const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

const geometry = JSON.parse(
    fs.readFileSync(path.join(root, 'volcanic_provinces.json'), 'utf8')
);

const world = JSON.parse(
    fs.readFileSync(path.join(root, 'guerra7_world.json'), 'utf8')
);

const scenario = JSON.parse(
    fs.readFileSync(path.join(root, 'guerra7_scenario.json'), 'utf8')
);

test('Guerra 7: el escenario contiene seis países y dieciséis provincias', () => {
    assert.equal(scenario.metadata.countryCount, 6);
    assert.equal(scenario.metadata.provinceCount, 16);
    assert.equal(scenario.metadata.capitalCount, 6);
});

test('Guerra 7: hay cuatro naciones jugables y dos neutrales', () => {
    assert.equal(
        scenario.countryStates.filter(c => c.type === 'player').length,
        4
    );

    assert.equal(
        scenario.countryStates.filter(c => c.type === 'neutral').length,
        2
    );
});

test('Guerra 7: todas las provincias conservan su país y control inicial', () => {
    const original = new Map(
        geometry.provinces.map(p => [p.id, p])
    );

    assert.equal(scenario.provinceStates.length, 16);

    for (const state of scenario.provinceStates) {
        const province = original.get(state.provinceId);

        assert.ok(province, `Provincia desconocida: ${state.provinceId}`);
        assert.equal(state.homeCountryId, province.zoneId);
        assert.equal(state.initialControllerCountryId, province.zoneId);
        assert.equal(state.capital, Boolean(province.capital));
    }
});

test('Guerra 7: cada país conserva sus provincias y su capital', () => {
    const provinces = new Map(
        geometry.provinces.map(p => [p.id, p])
    );

    for (const country of scenario.countryStates) {
        const members = country.provinceIds.map(id => provinces.get(id));

        assert.ok(members.every(Boolean));
        assert.equal(members.length, country.provinceCount);
        assert.equal(country.capitalProvinceId in Object.fromEntries(
            country.provinceIds.map(id => [id, true])
        ), true);

        assert.equal(
            members.filter(p => p.capital).length,
            1
        );
    }
});

test('Guerra 7: el escenario no activa campaña ni asigna jugadores', () => {
    assert.equal(scenario.status, 'DRAFT');
    assert.equal(scenario.enabled, false);
    assert.equal(scenario.campaignStarted, false);
    assert.deepEqual(scenario.participation.assignments, []);

    for (const country of scenario.countryStates) {
        assert.equal(country.playerAssignment.playerId, null);
        assert.equal(country.playerAssignment.playerName, null);

        if (country.type === 'player') {
            assert.equal(country.playerAssignment.status, 'pending_design');
        } else {
            assert.equal(country.playerAssignment.status, 'not_applicable');
        }
    }
});

test('Guerra 7: las conexiones coinciden con el modelo político', () => {
    assert.deepEqual(
        scenario.countryConnections,
        world.interCountryConnections
    );

    assert.equal(
        scenario.metadata.countryConnectionCount,
        world.metadata.connectionCount
    );
});

test('Guerra 7: el escenario no mezcla recursos militares con territorios', () => {
    for (const country of scenario.countryStates) {
        assert.equal('initialAssets' in country, false);
    }

    for (const province of scenario.provinceStates) {
        assert.equal('resources' in province, false);
        assert.equal('militaryForces' in province, false);
        assert.equal('fortifications' in province, false);
    }

    assert.equal('resourceEconomy' in scenario.rules, false);
    assert.equal('militaryForces' in scenario.rules, false);
    assert.equal('turnSystem' in scenario.rules, false);
});
