'use strict';

const crypto = require('node:crypto');
const express = require('express');

const {
    CLANS,
    UNITS,
    RULES,
    getInitialUnitIdsForClan,
    getDefaultSelectedUnitId
} = require('./combatConfig');

const {
    getBattleSnapshot,
    launchUnit,
    selectUnit,
    setAutoLaunch,
    setSpeedMultiplier,
    setBattlePaused,
    setSelectedLane,
    activateSpartacus
} = require('./combatSimulator');

const MAX_CREATIONS_PER_MINUTE = 5;
const CREATION_WINDOW_MS = 60_000;
const HTTP_CLIENT_KEY = 'guerra7-http-api';

function rejectUnknownKeys(body, allowedKeys) {
    for (const key of Object.keys(body)) {
        if (!allowedKeys.includes(key)) {
            throw new TypeError(`Propiedad no permitida: ${key}`);
        }
    }
}

function createCombatRouter({
    sessionManager,
    laneSpacingM = 1,
    randomInt = crypto.randomInt,
    isSimulationEnabled = () => true,
    getGameMode = () => isSimulationEnabled()
        ? 'simulation'
        : 'encyclopedia'
} = {}) {
    if (!sessionManager) {
        throw new TypeError('sessionManager es obligatorio.');
    }

    if (typeof isSimulationEnabled !== 'function') {
        throw new TypeError('isSimulationEnabled debe ser una función.');
    }

    if (typeof getGameMode !== 'function') {
        throw new TypeError('getGameMode debe ser una función.');
    }

    if (!Number.isFinite(laneSpacingM) || laneSpacingM <= 0) {
        throw new RangeError('laneSpacingM debe ser positivo.');
    }

    const router = express.Router();
    const jsonParser = express.json({
        limit: '8kb',
        strict: true
    });

    const creationAttempts = new Map();

    function requireSimulationEnabled(req, res, next) {
        if (!isSimulationEnabled()) {
            return res.status(404).json({
                error: 'La simulación de batalla de Guerra 7 está desactivada.'
            });
        }

        next();
    }

    router.use((req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Pragma', 'no-cache');
        next();
    });

    function parseJson(req, res, next) {
        jsonParser(req, res, error => {
            if (error) {
                const status = error.status === 413 ? 413 : 400;
                return res.status(status).json({
                    error: status === 413
                        ? 'Solicitud demasiado grande.'
                        : 'JSON no válido.'
                });
            }

            if (req.body === undefined) {
                req.body = {};
            }

            if (
                !req.body ||
                typeof req.body !== 'object' ||
                Array.isArray(req.body)
            ) {
                return res.status(400).json({
                    error: 'El cuerpo debe ser un objeto JSON.'
                });
            }

            next();
        });
    }

    function limitCreations(req, res, next) {
        const now = Date.now();
        const key = req.ip || req.socket.remoteAddress || 'unknown';

        let record = creationAttempts.get(key);

        if (!record || now - record.startedAtMs >= CREATION_WINDOW_MS) {
            record = {
                startedAtMs: now,
                count: 0
            };
        }

        if (record.count >= MAX_CREATIONS_PER_MINUTE) {
            const remaining = Math.max(
                1,
                Math.ceil(
                    (record.startedAtMs + CREATION_WINDOW_MS - now) / 1000
                )
            );

            res.setHeader('Retry-After', String(remaining));

            return res.status(429).json({
                error: 'Demasiadas solicitudes de creación.',
                retryAfterSeconds: remaining
            });
        }

        record.count += 1;
        creationAttempts.set(key, record);

        if (creationAttempts.size > 1000) {
            for (const [entryKey, entry] of creationAttempts) {
                if (now - entry.startedAtMs >= CREATION_WINDOW_MS) {
                    creationAttempts.delete(entryKey);
                }
            }
        }

        next();
    }

    function requireBattle(req, res, next) {
        const authorization = req.get('authorization') || '';
        const match = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(authorization);

        if (!match) {
            return res.status(401).json({
                error: 'Se necesita una credencial de batalla válida.'
            });
        }

        const battle = sessionManager.get(
            req.params.battleId,
            match[1],
            HTTP_CLIENT_KEY
        );

        if (!battle) {
            return res.status(404).json({
                error: 'Batalla inexistente o credencial no válida.'
            });
        }

        req.guerra7Battle = battle;
        next();
    }

    function requireNotPaused(req, res, next) {
        if (req.guerra7Battle?.paused) {
            return res.status(409).json({
                error: 'La batalla está pausada. Reanúdala para continuar.'
            });
        }

        next();
    }

    function respondError(res, error) {
        const status =
            /terminado/.test(error.message) ? 409 :
            error.code === 'capacity' ? 503 :
            400;

        return res.status(status).json({
            error: error.message || 'No se pudo ejecutar la operación.'
        });
    }

    // Catálogo público: no expone sesiones ni credenciales.
    router.get('/catalog', (req, res) => {
        return res.json({
            features: {
                gameMode: getGameMode(),
                battleSimulationEnabled: Boolean(isSimulationEnabled())
            },
            rules: {
                maximumSelectedUnitTypes: RULES.army.maximumSelectedUnitTypes,
                initialUnlockedUnitTypes: RULES.army.initialUnlockedUnitTypes,
                initiallyEmptySlots: RULES.army.initiallyEmptySlots
            },
            clans: Object.values(CLANS).map(clan => ({
                id: clan.id,
                name: clan.name,
                initialUnitIds: getInitialUnitIdsForClan(clan.id),
                exclusiveUnitIds: [...clan.exclusiveUnitIds],
                motto: clan.motto || '',
                doctrine: clan.doctrine
                    ? {
                        id: clan.doctrine.id,
                        name: clan.doctrine.name,
                        description: clan.doctrine.description,
                        summary: clan.doctrine.summary || clan.doctrine.description
                    }
                    : null
            })),
            units: Object.values(UNITS).filter(unit => !unit.retired).map(unit => ({
                id: unit.id,
                name: unit.name,
                clanId: unit.clanId,
                shared: unit.shared,
                role: unit.role,
                health: unit.health,
                damage: unit.damage,
                speedMps: unit.speedMps,
                attack: unit.attack,
                launchCooldownMs: unit.launchCooldownMs,
                abilities: unit.abilities,
                // Tropa de capital (se gana al conquistar una capital).
                capitalReward: unit.capabilities?.capitalReward === true,
                // Tropa aleatoria (se gana al azar tras una victoria).
                randomReward: unit.capabilities?.randomReward === true,
                appearance: {
                    profileId: unit.appearance.profileId,
                    disguiseOnly: unit.appearance.disguiseOnly,
                    combatIdentityUnitId: unit.appearance.combatIdentityUnitId || null
                }
            }))
        });
    });

    router.post(
        '/',
        requireSimulationEnabled,
        limitCreations,
        parseJson,
        (req, res) => {
            try {
                rejectUnknownKeys(req.body, [
                    'clanId',
                    'selectedUnitIds',
                    'selectedUnitId'
                ]);

                const { clanId } = req.body;

                if (
                    typeof clanId !== 'string' ||
                    !Object.hasOwn(CLANS, clanId)
                ) {
                    return res.status(400).json({
                        error: 'Clan no válido.'
                    });
                }

                const unlockedUnitIds =
                    getInitialUnitIdsForClan(clanId);

                const selectedUnitIds =
                    req.body.selectedUnitIds ?? unlockedUnitIds;

                if (
                    !Array.isArray(selectedUnitIds) ||
                    selectedUnitIds.length < 1 ||
                    selectedUnitIds.length > 6
                ) {
                    return res.status(400).json({
                        error: 'Selecciona entre una y seis unidades.'
                    });
                }

                const selectedUnitId =
                    req.body.selectedUnitId ||
                    getDefaultSelectedUnitId(selectedUnitIds);

                if (
                    typeof selectedUnitId !== 'string' ||
                    !selectedUnitIds.includes(selectedUnitId)
                ) {
                    return res.status(400).json({
                        error: 'La unidad seleccionada no pertenece al ejército.'
                    });
                }

                const opponents = Object.keys(CLANS).filter(
                    id => id !== clanId
                );

                const opponentClanId =
                    opponents[randomInt(opponents.length)];

                const created = sessionManager.create({
                    laneSpacingM,
                    teams: [
                        {
                            id: 'player',
                            clanId,
                            selectedUnitIds,
                            selectedUnitId
                        },
                        {
                            id: 'opponent',
                            clanId: opponentClanId
                        }
                    ]
                }, HTTP_CLIENT_KEY);

                return res.status(201).json(created);
            } catch (error) {
                return respondError(res, error);
            }
        }
    );

    router.post(
        '/:battleId/pause',
        requireSimulationEnabled,
        requireBattle,
        parseJson,
        (req, res) => {
            try {
                rejectUnknownKeys(req.body, ['paused']);

                if (typeof req.body.paused !== 'boolean') {
                    throw new TypeError('paused debe ser booleano.');
                }

                if (req.guerra7Battle.status !== 'active') {
                    return res.status(409).json({
                        error: 'La batalla ya ha terminado.'
                    });
                }

                const paused = setBattlePaused(
                    req.guerra7Battle,
                    req.body.paused
                );

                return res.json({
                    accepted: true,
                    paused,
                    snapshot: getBattleSnapshot(req.guerra7Battle)
                });
            } catch (error) {
                return respondError(res, error);
            }
        }
    );

    router.get('/:battleId', requireSimulationEnabled, requireBattle, (req, res) => {
        return res.json({
            snapshot: getBattleSnapshot(req.guerra7Battle)
        });
    });

    router.post(
        '/:battleId/lane',
        requireSimulationEnabled,
        requireBattle,
        requireNotPaused,
        parseJson,
        (req, res) => {
            try {
                rejectUnknownKeys(req.body, ['laneIndex']);

                const laneIndex = setSelectedLane(
                    req.guerra7Battle,
                    'player',
                    req.body.laneIndex
                );

                return res.json({
                    accepted: true,
                    laneIndex,
                    snapshot: getBattleSnapshot(req.guerra7Battle)
                });
            } catch (error) {
                return respondError(res, error);
            }
        }
    );

    router.post(
        '/:battleId/launch',
        requireSimulationEnabled,
        requireBattle,
        requireNotPaused,
        parseJson,
        (req, res) => {
            try {
                rejectUnknownKeys(req.body, ['laneIndex']);

                const result = launchUnit(
                    req.guerra7Battle,
                    'player',
                    {
                        laneIndex: req.body.laneIndex,
                        source: 'manual'
                    }
                );

                return res.status(result.launched ? 200 : 409).json({
                    accepted: result.launched,
                    reason: result.reason,
                    unitId: result.unit?.id || null,
                    snapshot: getBattleSnapshot(req.guerra7Battle)
                });
            } catch (error) {
                return respondError(res, error);
            }
        }
    );

    router.post(
        '/:battleId/select',
        requireSimulationEnabled,
        requireBattle,
        requireNotPaused,
        parseJson,
        (req, res) => {
            try {
                rejectUnknownKeys(req.body, ['unitTypeId']);

                if (typeof req.body.unitTypeId !== 'string') {
                    throw new TypeError('unitTypeId debe ser un texto.');
                }

                const result = selectUnit(
                    req.guerra7Battle,
                    'player',
                    req.body.unitTypeId
                );

                return res.status(result.selected ? 200 : 409).json({
                    accepted: result.selected,
                    reason: result.reason || null,
                    snapshot: getBattleSnapshot(req.guerra7Battle)
                });
            } catch (error) {
                return respondError(res, error);
            }
        }
    );

    router.post(
        '/:battleId/auto-launch',
        requireSimulationEnabled,
        requireBattle,
        requireNotPaused,
        parseJson,
        (req, res) => {
            try {
                rejectUnknownKeys(req.body, ['enabled']);

                setAutoLaunch(
                    req.guerra7Battle,
                    'player',
                    req.body.enabled
                );

                return res.json({
                    accepted: true,
                    enabled: req.body.enabled,
                    snapshot: getBattleSnapshot(req.guerra7Battle)
                });
            } catch (error) {
                return respondError(res, error);
            }
        }
    );

    router.post(
        '/:battleId/speed',
        requireSimulationEnabled,
        requireBattle,
        requireNotPaused,
        parseJson,
        (req, res) => {
            try {
                rejectUnknownKeys(req.body, ['multiplier']);

                const multiplier = setSpeedMultiplier(
                    req.guerra7Battle,
                    req.body.multiplier
                );

                return res.json({
                    accepted: true,
                    multiplier,
                    snapshot: getBattleSnapshot(req.guerra7Battle)
                });
            } catch (error) {
                return respondError(res, error);
            }
        }
    );

    router.post(
        '/:battleId/spartacus',
        requireSimulationEnabled,
        requireBattle,
        requireNotPaused,
        (req, res) => {
        try {
            const result = activateSpartacus(
                req.guerra7Battle,
                'player'
            );

            return res.status(result.activated ? 200 : 409).json({
                accepted: result.activated,
                reason: result.reason || null,
                unitIds: result.units?.map(unit => unit.id) || [],
                chargesRemaining: result.chargesRemaining ??
                    req.guerra7Battle.teams[0].spartacus.chargesRemaining,
                snapshot: getBattleSnapshot(req.guerra7Battle)
            });
        } catch (error) {
            return respondError(res, error);
        }
    });

    router.delete('/:battleId', requireBattle, (req, res) => {
        const authorization = req.get('authorization') || '';
        const token = authorization.slice(7);

        sessionManager.remove(
            req.params.battleId,
            token,
            HTTP_CLIENT_KEY
        );

        return res.status(204).end();
    });

    return router;
}

module.exports = {
    createCombatRouter,
    MAX_CREATIONS_PER_MINUTE,
    CREATION_WINDOW_MS
};
