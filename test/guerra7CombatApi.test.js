'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const {
    CLANS,
    getInitialUnitIdsForClan
} = require('../lib/guerra7/combatConfig');

const {
    createCombatSessionManager
} = require('../lib/guerra7/combatSessions');

const {
    createCombatRouter
} = require('../lib/guerra7/combatApi');

let sequence = 0;

function findClan(unitId) {
    return Object.keys(CLANS).find(id =>
        getInitialUnitIdsForClan(id).includes(unitId)
    );
}

async function createTestServer(t) {
    const manager = createCombatSessionManager({
        idFactory: () => `http-battle-${++sequence}`,
        tokenFactory: () => `${'a'.repeat(42)}${sequence}`,
        seedFactory: () => 12345,
        maxSessions: 100
    });

    const app = express();

    app.use('/api/guerra7/battles', createCombatRouter({
        sessionManager: manager,
        laneSpacingM: 1,
        randomInt: () => 0
    }));

    const server = http.createServer(app);

    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });

    t.after(() => new Promise(resolve => {
        server.close(resolve);
    }));

    return {
        manager,
        baseUrl: `http://127.0.0.1:${server.address().port}/api/guerra7/battles`
    };
}

function playerConfig() {
    return {
        clanId: findClan('warrior'),
        selectedUnitIds: ['warrior', 'archer'],
        selectedUnitId: 'warrior'
    };
}

async function createBattle(baseUrl) {
    const response = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(playerConfig())
    });

    assert.equal(response.status, 201);
    return response.json();
}

function authHeaders(token) {
    return {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
    };
}

test('Guerra 7 API: publica el catálogo de diez clanes y veinticuatro unidades (sin las retiradas)', async t => {
    const { baseUrl } = await createTestServer(t);
    const response = await fetch(`${baseUrl}/catalog`);

    assert.equal(response.status, 200);

    const catalog = await response.json();

    assert.equal(catalog.clans.length, 10);
    assert.equal(catalog.units.length, 24);
    assert.ok(!catalog.units.some(unit => ['judas', 'healer', 'spiked_squire', 'unshielded_warrior'].includes(unit.id)));
    assert.equal(catalog.rules.maximumSelectedUnitTypes, 6);
    assert.equal(catalog.rules.initialUnlockedUnitTypes, 5);
    assert.equal(catalog.rules.initiallyEmptySlots, 1);

    for (const clan of catalog.clans) {
        // Rayo y Titán no tienen tropas propias: solo las tres comunes.
        const doctrineOnly = ['rayo', 'titan'].includes(clan.id);
        assert.equal(clan.initialUnitIds.length, doctrineOnly ? 3 : 5, clan.id);
        assert.equal(
            clan.initialUnitIds.filter(id =>
                catalog.units.find(unit => unit.id === id)?.shared
            ).length,
            3
        );
    }
});

test('Guerra 7 API: crea una batalla y entrega una credencial privada', async t => {
    const { baseUrl } = await createTestServer(t);

    const created = await createBattle(baseUrl);

    assert.ok(created.battleId);
    assert.equal(created.accessToken.length, 43);
    assert.equal(created.snapshot.status, 'active');

    assert.equal(
        created.snapshot.teams.find(team => team.id === 'player').clanId,
        playerConfig().clanId
    );

    assert.equal(
        created.snapshot.teams.find(team => team.id === 'opponent').isCpu,
        true
    );

    const player = created.snapshot.teams.find(team => team.id === 'player');

    assert.equal(player.autoLaunch, true);
    assert.ok(created.snapshot.units.some(unit => unit.teamId === 'player'));

});

test('Guerra 7 API: rechaza el acceso sin token o con un token incorrecto', async t => {
    const { baseUrl } = await createTestServer(t);
    const created = await createBattle(baseUrl);

    const missing = await fetch(`${baseUrl}/${created.battleId}`);
    assert.equal(missing.status, 401);

    const invalid = await fetch(`${baseUrl}/${created.battleId}`, {
        headers: authHeaders('x'.repeat(43))
    });

    assert.equal(invalid.status, 404);
});

test('Guerra 7 API: consulta el snapshot con el token correcto', async t => {
    const { baseUrl } = await createTestServer(t);
    const created = await createBattle(baseUrl);

    const response = await fetch(`${baseUrl}/${created.battleId}`, {
        headers: authHeaders(created.accessToken)
    });

    assert.equal(response.status, 200);

    const payload = await response.json();

    assert.equal(payload.snapshot.id, created.battleId);
    assert.equal(payload.snapshot.status, 'active');
    assert.equal(payload.snapshot.teams.length, 2);

    assert.equal(
        Object.hasOwn(payload, 'accessToken'),
        false
    );
});

test('Guerra 7 API: permite desplegar una unidad y obtener el nuevo estado', async t => {
    const { baseUrl } = await createTestServer(t);
    const created = await createBattle(baseUrl);

    // Desactivar el automático permite comprobar el lanzamiento manual
    // después de la recarga inicial compartida.
    const disabled = await fetch(
        `${baseUrl}/${created.battleId}/auto-launch`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ enabled: false })
        }
    );

    assert.equal(disabled.status, 200);

    const player = created.snapshot.teams.find(team => team.id === 'player');
    const initialCooldown = player.launchCooldowns[player.selectedUnitId] || 0;

    if (initialCooldown > 0) {
        // La batalla avanza a RULES.speed.battlePace (0,9): la recarga tarda algo más en tiempo real.
        const { BATTLE_PACE } = require('../lib/guerra7/combatSimulator');
        await new Promise(resolve => setTimeout(resolve, Math.ceil(initialCooldown / BATTLE_PACE) + 75));
    }

    const refreshed = await fetch(`${baseUrl}/${created.battleId}`, {
        headers: authHeaders(created.accessToken)
    });

    assert.equal(refreshed.status, 200);

    const response = await fetch(
        `${baseUrl}/${created.battleId}/launch`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ laneIndex: 3 })
        }
    );

    assert.equal(response.status, 200);

    const payload = await response.json();

    assert.equal(payload.accepted, true);
    assert.ok(payload.unitId);

    assert.ok(payload.snapshot.units.some(unit =>
        unit.id === payload.unitId &&
        unit.teamId === 'player' &&
        unit.laneIndex === 3
    ));
});

test('Guerra 7 API: pausa la batalla, bloquea órdenes y permite reanudar', async t => {
    const { baseUrl } = await createTestServer(t);
    const created = await createBattle(baseUrl);

    const pauseResponse = await fetch(
        `${baseUrl}/${created.battleId}/pause`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ paused: true })
        }
    );

    assert.equal(pauseResponse.status, 200);

    const pausedPayload = await pauseResponse.json();

    assert.equal(pausedPayload.accepted, true);
    assert.equal(pausedPayload.paused, true);
    assert.equal(pausedPayload.snapshot.paused, true);

    const blockedLaunch = await fetch(
        `${baseUrl}/${created.battleId}/launch`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ laneIndex: 3 })
        }
    );

    assert.equal(blockedLaunch.status, 409);

    const resumeResponse = await fetch(
        `${baseUrl}/${created.battleId}/pause`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ paused: false })
        }
    );

    assert.equal(resumeResponse.status, 200);

    const resumedPayload = await resumeResponse.json();

    assert.equal(resumedPayload.accepted, true);
    assert.equal(resumedPayload.paused, false);
    assert.equal(resumedPayload.snapshot.paused, false);
});

test('Guerra 7 API: guarda el carril elegido y lo devuelve en el snapshot', async t => {
    const { baseUrl } = await createTestServer(t);
    const created = await createBattle(baseUrl);

    const response = await fetch(
        `${baseUrl}/${created.battleId}/lane`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ laneIndex: 2 })
        }
    );

    assert.equal(response.status, 200);

    const payload = await response.json();

    assert.equal(payload.accepted, true);
    assert.equal(payload.laneIndex, 2);
    assert.equal(payload.snapshot.teams[0].selectedLaneIndex, 2);

    const invalid = await fetch(
        `${baseUrl}/${created.battleId}/lane`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ laneIndex: 4 })
        }
    );

    assert.equal(invalid.status, 400);
});

test('Guerra 7 API: permite cambiar unidad, velocidad y automático', async t => {
    const { baseUrl } = await createTestServer(t);
    const created = await createBattle(baseUrl);

    const select = await fetch(
        `${baseUrl}/${created.battleId}/select`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ unitTypeId: 'archer' })
        }
    );

    assert.equal(select.status, 200);
    assert.equal((await select.json()).snapshot.teams[0].selectedUnitId, 'archer');

    const speed = await fetch(
        `${baseUrl}/${created.battleId}/speed`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ multiplier: 2 })
        }
    );

    assert.equal(speed.status, 200);
    assert.equal((await speed.json()).snapshot.speedMultiplier, 2);

    const automatic = await fetch(
        `${baseUrl}/${created.battleId}/auto-launch`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ enabled: true })
        }
    );

    assert.equal(automatic.status, 200);
    assert.equal((await automatic.json()).snapshot.teams[0].autoLaunch, true);
});

test('Guerra 7 API: rechaza propiedades no permitidas y selecciones inválidas', async t => {
    const { baseUrl } = await createTestServer(t);

    const injected = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            ...playerConfig(),
            opponentClanId: 'forged'
        })
    });

    assert.equal(injected.status, 400);

    const created = await createBattle(baseUrl);

    const invalid = await fetch(
        `${baseUrl}/${created.battleId}/speed`,
        {
            method: 'POST',
            headers: authHeaders(created.accessToken),
            body: JSON.stringify({ multiplier: 99 })
        }
    );

    assert.equal(invalid.status, 400);
});

test('Guerra 7 API: limita la creación de batallas por IP', async t => {
    const { baseUrl } = await createTestServer(t);

    for (let i = 0; i < 5; i += 1) {
        const response = await fetch(baseUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(playerConfig())
        });

        assert.equal(response.status, 201);
    }

    const blocked = await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(playerConfig())
    });

    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get('retry-after'));
});

test('Guerra 7 API: permite abandonar una batalla con el token correcto', async t => {
    const { baseUrl } = await createTestServer(t);
    const created = await createBattle(baseUrl);

    const deleted = await fetch(
        `${baseUrl}/${created.battleId}`,
        {
            method: 'DELETE',
            headers: authHeaders(created.accessToken)
        }
    );

    assert.equal(deleted.status, 204);

    const subsequent = await fetch(
        `${baseUrl}/${created.battleId}`,
        { headers: authHeaders(created.accessToken) }
    );

    assert.equal(subsequent.status, 404);
});
