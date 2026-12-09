'use strict';

const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');

const {
    CLANS,
    RULES,
    getInitialUnitIdsForClan,
    getDefaultSelectedUnitId
} = require('./combatConfig');

const {
    createBattle,
    getBattleSnapshot,
    advanceBattle,
    BATTLE_PACE
} = require('./combatSimulator');

const DEFAULT_TTL_MS = 30 * 60 * 1000;
const DEFAULT_MAX_SESSIONS = 100;

function sessionError(message, code) {
    const error = new Error(message);
    error.code = code;
    return error;
}

function createCombatSessionManager(options = {}) {
    const clock = options.clock || (() => performance.now());
    const idFactory = options.idFactory || (() => crypto.randomUUID());
    const tokenFactory = options.tokenFactory || (
        () => crypto.randomBytes(32).toString('base64url')
    );
    const seedFactory = options.seedFactory || (
        () => crypto.randomBytes(4).readUInt32LE(0)
    );

    const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    const maxSessions = options.maxSessions ?? DEFAULT_MAX_SESSIONS;

    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
        throw new RangeError('ttlMs debe ser positivo.');
    }

    if (!Number.isInteger(maxSessions) || maxSessions < 1) {
        throw new RangeError('maxSessions debe ser un entero positivo.');
    }

    const sessions = new Map();

    function cleanupExpired(now = clock()) {
        let removed = 0;

        for (const [id, session] of sessions) {
            if (now - session.lastActivityAtMs >= ttlMs) {
                sessions.delete(id);
                removed += 1;
            }
        }

        return removed;
    }

    function normalizeTeams(inputTeams) {
        if (!Array.isArray(inputTeams) || inputTeams.length !== 2) {
            throw new TypeError('Se necesitan exactamente dos equipos.');
        }

        return inputTeams.map((input, index) => {
            if (!input || typeof input !== 'object' || Array.isArray(input)) {
                throw new TypeError('Configuración de equipo no válida.');
            }

            const expectedId = index === 0 ? 'player' : 'opponent';

            if (input.id !== expectedId) {
                throw new TypeError(
                    `El equipo ${index + 1} debe identificarse como ${expectedId}.`
                );
            }

            if (!Object.hasOwn(CLANS, input.clanId)) {
                throw new TypeError(`Clan no válido: ${input.clanId}`);
            }

            const allowedKeys = new Set([
                'id',
                'clanId',
                'selectedUnitIds',
                'selectedUnitId'
            ]);

            for (const key of Object.keys(input)) {
                if (!allowedKeys.has(key)) {
                    throw new TypeError(
                        `Propiedad de equipo no permitida: ${key}`
                    );
                }
            }

            const unlockedUnitIds = getInitialUnitIdsForClan(input.clanId);

            const selectedUnitIds = input.selectedUnitIds === undefined
                ? [...unlockedUnitIds]
                : input.selectedUnitIds;

            if (!Array.isArray(selectedUnitIds)) {
                throw new TypeError('selectedUnitIds debe ser un array.');
            }

            const selectedUnitId = input.selectedUnitId ||
                getDefaultSelectedUnitId(selectedUnitIds);

            if (
                typeof selectedUnitId !== 'string' ||
                !selectedUnitIds.includes(selectedUnitId)
            ) {
                throw new TypeError('Unidad seleccionada no válida.');
            }

            return {
                id: expectedId,
                name: index === 0 ? 'Jugador' : 'Rival automático',
                clanId: input.clanId,
                unlockedUnitIds,
                selectedUnitIds: [...selectedUnitIds],
                selectedUnitId,
                autoLaunch: index === 1
                ? true
                : RULES.launching.automaticByDefault,
                isCpu: index === 1
            };
        });
    }

    function create(config, clientKey = 'default') {
        const now = clock();

        cleanupExpired(now);

        if (sessions.size >= maxSessions) {
            throw sessionError(
                'Se ha alcanzado el límite de batallas simultáneas.',
                'capacity'
            );
        }

        if (!config || typeof config !== 'object' || Array.isArray(config)) {
            throw new TypeError('Configuración de batalla no válida.');
        }

        const allowedKeys = new Set([
            'teams',
            'laneSpacingM'
        ]);

        for (const key of Object.keys(config)) {
            if (!allowedKeys.has(key)) {
                throw new TypeError(
                    `Propiedad de batalla no permitida: ${key}`
                );
            }
        }

        const id = idFactory();
        const accessToken = tokenFactory();

        if (
            typeof id !== 'string' ||
            !id.trim() ||
            typeof accessToken !== 'string' ||
            accessToken.length < 32
        ) {
            throw new Error('No se pudo generar una credencial de batalla segura.');
        }

        if (sessions.has(id)) {
            throw new Error('Identificador de batalla duplicado.');
        }

        const battle = createBattle({
            battleId: id,
            laneSpacingM: config.laneSpacingM,
            randomSeed: seedFactory(),
            teams: normalizeTeams(config.teams)
        });

        const tokenDigest = crypto
            .createHash('sha256')
            .update(accessToken)
            .digest();

        sessions.set(id, {
            id,
            tokenDigest,
            clientKey,
            battle,
            lastAdvancedAtMs: now,
            lastActivityAtMs: now
        });

        return {
            battleId: id,
            accessToken,
            snapshot: getBattleSnapshot(battle)
        };
    }

    function get(battleId, accessToken, clientKey = 'default') {
        if (
            typeof battleId !== 'string' ||
            typeof accessToken !== 'string' ||
            accessToken.length < 32 ||
            accessToken.length > 128
        ) {
            return null;
        }

        const now = clock();
        cleanupExpired(now);

        const session = sessions.get(battleId);

        if (!session || session.clientKey !== clientKey) {
            return null;
        }

        const candidateDigest = crypto
            .createHash('sha256')
            .update(accessToken)
            .digest();

        if (!crypto.timingSafeEqual(
            session.tokenDigest,
            candidateDigest
        )) {
            return null;
        }

        if (session.battle.status === 'active') {
            if (!session.battle.paused) {
                const deltaMs = Math.max(
                    0,
                    now - session.lastAdvancedAtMs
                );

                if (deltaMs > 0) {
                    advanceBattle(session.battle, deltaMs * BATTLE_PACE);
                }
            }

            // También se actualiza el reloj durante la pausa:
            // el tiempo pausado nunca se recupera al reanudar.
            session.lastAdvancedAtMs = now;
        }

        session.lastActivityAtMs = now;

        return session.battle;
    }

    function remove(battleId, accessToken, clientKey = 'default') {
        const battle = get(battleId, accessToken, clientKey);

        if (!battle) {
            return false;
        }

        return sessions.delete(battleId);
    }

    return Object.freeze({
        create,
        get,
        remove,
        cleanupExpired,
        get size() {
            return sessions.size;
        }
    });
}

module.exports = {
    createCombatSessionManager,
    DEFAULT_TTL_MS,
    DEFAULT_MAX_SESSIONS
};
