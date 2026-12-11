'use strict';

const {
    LANE_LENGTH_M,
    MELEE_REACH_BEHIND_M,
    isUnitAvailable
} = require('./combatEngine');

const {
    getEffectiveAttributeValue,
    addEffect
} = require('./combatAbilities');

const { RULES } = require('./combatConfig');

const EPSILON = 1e-9;

function assertFinite(value, name) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new TypeError(`${name} debe ser un número finito.`);
    }
}

function roundValue(value) {
    return Math.round(value * 1e9) / 1e9;
}

function advanceCombatTimers(unit, deltaMs, { timeScale = 1 } = {}) {
    if (!unit || typeof unit !== 'object') {
        throw new TypeError('Unidad no válida.');
    }

    assertFinite(deltaMs, 'deltaMs');
    assertFinite(timeScale, 'timeScale');

    if (deltaMs < 0 || timeScale <= 0) {
        throw new RangeError('Tiempo o multiplicador no válidos.');
    }

    const elapsed = deltaMs * timeScale;

    unit.attackCooldownRemainingMs = Math.max(
        0,
        (unit.attackCooldownRemainingMs || 0) - elapsed
    );

    unit.conversionCooldownRemainingMs = Math.max(
        0,
        (unit.conversionCooldownRemainingMs || 0) - elapsed
    );

    return {
        attackReady: unit.attackCooldownRemainingMs <= EPSILON,
        conversionReady: unit.conversionCooldownRemainingMs <= EPSILON
    };
}

function getDamageReceivedMultiplier(target) {
    let multiplier = 1;

    for (const ability of target.abilities || []) {
        if (ability.type !== 'damage_reduction') continue;

        const value = ability.parameters?.damageReceivedMultiplier;

        if (
            typeof value === 'number' &&
            Number.isFinite(value) &&
            value >= 0 &&
            value <= 1
        ) {
            multiplier *= value;
        }
    }

    multiplier *= getEffectiveAttributeValue(
        target,
        'damageTakenMultiplier',
        1
    );

    return multiplier;
}

function applyDamage(target, amount, { sourceTeamId } = {}) {
    if (!target || typeof target !== 'object') {
        throw new TypeError('Objetivo no válido.');
    }

    assertFinite(amount, 'amount');

    if (amount < 0) {
        throw new RangeError('El daño no puede ser negativo.');
    }

    if (typeof sourceTeamId !== 'string' || !sourceTeamId.trim()) {
        throw new TypeError('sourceTeamId es obligatorio.');
    }

    if (!isUnitAvailable(target)) {
        return {
            applied: false,
            reason: 'target_unavailable',
            damage: 0,
            defeated: false
        };
    }

    if (target.teamId === sourceTeamId) {
        return {
            applied: false,
            reason: 'friendly_fire_blocked',
            damage: 0,
            defeated: false
        };
    }

    const multiplier = getDamageReceivedMultiplier(target);
    const actualDamage = roundValue(amount * multiplier);

    const previousHealth = target.currentHealth;

    target.currentHealth = Math.max(
        0,
        roundValue(previousHealth - actualDamage)
    );

    const damageApplied = roundValue(
        previousHealth - target.currentHealth
    );

    const defeated = target.currentHealth <= 0;

    // Espadachín: cada golpe recibido le acelera.
    if (!defeated && damageApplied > 0) {
        const frenzy = (target.abilities || []).find(ability => ability.type === 'frenzy_on_hit');
        if (frenzy) {
            const max = Number(frenzy.parameters?.maxStacks) || 10;
            target.frenzyStacks = Math.min(max, (Number(target.frenzyStacks) || 0) + 1);
        }
    }

    if (defeated) {
        target.currentHealth = 0;
        target.status = 'defeated';
        target.available = false;
        target.targetId = null;
    }

    return {
        applied: true,
        reason: null,
        baseDamage: amount,
        damage: damageApplied,
        remainingHealth: target.currentHealth,
        defeated
    };
}

// Comprueba si un atacante cuerpo a cuerpo puede golpear ahora a su
// objetivo, sin aplicar daño. Mantiene los efectos secundarios previos
// (soltar un objetivo inválido o fuera de alcance).
function planMeleeAttack(attacker, units) {
    if (!attacker || !Array.isArray(units)) {
        throw new TypeError('Atacante y unidades no válidos.');
    }

    if (!isUnitAvailable(attacker) || attacker.attack?.mode !== 'melee') {
        return { planned: false, attacked: false, reason: 'invalid_attacker' };
    }

    if ((attacker.attackCooldownRemainingMs || 0) > EPSILON) {
        return { planned: false, attacked: false, reason: 'cooldown' };
    }

    if (!attacker.targetId) {
        return { planned: false, attacked: false, reason: 'no_target' };
    }

    const target = units.find(unit => unit.id === attacker.targetId);

    if (
        !isUnitAvailable(target) ||
        target.teamId === attacker.teamId ||
        target.laneIndex !== attacker.laneIndex ||
        target.capabilities.canBeAttacked === false
    ) {
        attacker.targetId = null;
        return { planned: false, attacked: false, reason: 'invalid_target' };
    }

    const distance = (target.x - attacker.x) * attacker.direction;
    const maximumRange = attacker.attack.rangeM + 0.05;

    if (distance < -MELEE_REACH_BEHIND_M - EPSILON || distance > maximumRange + EPSILON) {
        attacker.targetId = null;
        return { planned: false, attacked: false, reason: 'out_of_range' };
    }

    return { planned: true, attacker, target };
}

// Daño de un golpe con el estandarte de un abanderado cerca (el simulador
// calcula damageAuraMultiplier en cada paso).
function getOutgoingDamage(attacker) {
    const aura = Number(attacker.damageAuraMultiplier);
    const multiplier = Number.isFinite(aura) && aura > 0 ? aura : 1;
    return Math.round(attacker.damage * multiplier * 100) / 100;
}

// Recarga del golpe; el espadachín la acorta con cada golpe recibido.
function getMeleeCooldownMs(attacker) {
    const frenzy = (attacker.abilities || []).find(ability => ability.type === 'frenzy_on_hit');
    const stacks = Number(attacker.frenzyStacks) || 0;
    if (!frenzy || !stacks) return attacker.attack.cooldownMs;
    const perHit = Number(frenzy.parameters?.attackSpeedPerHit) || 0;
    return Math.round(attacker.attack.cooldownMs / (1 + perHit * stacks));
}

function applyMeleePlan(plan) {
    const { attacker, target } = plan;

    const result = applyDamage(target, getOutgoingDamage(attacker), {
        sourceTeamId: attacker.teamId
    });

    if (result.applied) {
        attacker.attackCooldownRemainingMs = getMeleeCooldownMs(attacker);
    }

    return {
        attacked: result.applied,
        attackerId: attacker.id,
        targetId: target.id,
        damage: result.damage,
        defeated: result.defeated,
        reason: result.reason
    };
}

function performMeleeAttack(attacker, units) {
    const plan = planMeleeAttack(attacker, units);

    if (!plan.planned) {
        const { planned, ...result } = plan;
        return result;
    }

    return applyMeleePlan(plan);
}

// Resuelve los ataques cuerpo a cuerpo de un mismo instante de forma
// simultánea: todos los golpes se planifican con el estado previo y
// después se aplican. Una unidad derrotada en este instante también
// golpea, de modo que el orden de las unidades (y por tanto qué equipo
// lanzó antes) no decide quién gana un intercambio.
function resolveMeleeAttacks(attackers, units) {
    if (!Array.isArray(attackers) || !Array.isArray(units)) {
        throw new TypeError('Atacantes y unidades no válidos.');
    }

    const plans = [];

    for (const attacker of attackers) {
        const plan = planMeleeAttack(attacker, units);
        if (plan.planned) plans.push(plan);
    }

    return plans.map(applyMeleePlan);
}

function createProjectile(attacker, { projectileId }) {
    if (!attacker || typeof attacker !== 'object') {
        throw new TypeError('Atacante no válido.');
    }

    if (typeof projectileId !== 'string' || !projectileId.trim()) {
        throw new TypeError('projectileId es obligatorio.');
    }

    if (!isUnitAvailable(attacker)) return null;

    const attack = attacker.attack;

    if (
        !attack ||
        !['projectile', 'conversion_projectile', 'boulder'].includes(attack.mode)
    ) {
        return null;
    }

    if (!attacker.targetId) return null;

    if ((attacker.attackCooldownRemainingMs || 0) > EPSILON) {
        return null;
    }

    const splashAbility = (attacker.abilities || []).find(
        ability => ability.type === 'area_damage'
    );

    const splash = splashAbility
        ? {
            radiusM: splashAbility.parameters.radiusM,
            damageMultiplier: splashAbility.parameters.secondaryDamageMultiplier
        }
        : null;

    const snareAbility = (attacker.abilities || []).find(
        ability => ability.type === 'snare_on_hit'
    );

    const projectile = {
        id: projectileId,
        sourceUnitId: attacker.id,
        sourceUnitTypeId: attacker.unitTypeId,

        ownerTeamId: attacker.teamId,
        laneIndex: attacker.laneIndex,
        direction: attacker.direction,

        x: attacker.x,
        // Desde dónde sale (para dibujar la parábola en el cliente).
        originX: attacker.x,
        speedMps: attack.projectileSpeedMps,
        damage: getOutgoingDamage(attacker),
        mode: attack.mode,

        targetIdAtLaunch: attacker.targetId,
        splash,
        snare: snareAbility
            ? {
                speedMultiplier: snareAbility.parameters.speedMultiplier,
                durationMs: snareAbility.parameters.durationMs,
                priority: snareAbility.priority || 3
            }
            : null,
        knockback: attack.mode === 'boulder' ? getKnockback(attacker) : null,
        hitUnitIds: attack.mode === 'boulder' ? [] : undefined,

        status: 'active'
    };

    attacker.attackCooldownRemainingMs = attack.cooldownMs;

    return projectile;
}

function getKnockback(attacker) {
    const ability = (attacker.abilities || []).find(
        item => item.type === 'knockback'
    );

    return {
        distanceM: Number(ability?.parameters?.knockbackM) || 0,
        immunityMs: Number(ability?.parameters?.knockbackImmunityMs) || 0
    };
}

function roundToStep(value) {
    const step = RULES.battlefield.movementStepM;
    return roundValue(Math.round(value / step) * step);
}

// Roca del golem: atraviesa todo el carril, golpea una vez a cada enemigo
// que encuentra y lo empuja hacia su propia base.
function advanceBoulder(projectile, units, destinationX, events, nowMs) {
    const direction = projectile.direction;
    const travelled = Math.abs(destinationX - projectile.x);
    projectile.hitUnitIds ||= [];

    const hits = units
        .filter(unit => {
            if (!isUnitAvailable(unit)) return false;
            if (unit.teamId === projectile.ownerTeamId) return false;
            if (unit.laneIndex !== projectile.laneIndex) return false;
            if (unit.capabilities.canBeAttacked === false) return false;
            if (projectile.hitUnitIds.includes(unit.id)) return false;

            const distance = (unit.x - projectile.x) * direction;
            return distance >= -EPSILON && distance <= travelled + EPSILON;
        })
        .sort((a, b) =>
            (a.x - projectile.x) * direction - (b.x - projectile.x) * direction
        );

    for (const unit of hits) {
        projectile.hitUnitIds.push(unit.id);

        const damage = applyDamage(unit, projectile.damage, {
            sourceTeamId: projectile.ownerTeamId
        });

        let pushedToX = unit.x;
        let knockedBack = false;

        const immune = Number.isFinite(nowMs) &&
            Number(unit.knockbackImmuneUntilMs) > nowMs;

        if (isUnitAvailable(unit) && projectile.knockback?.distanceM > 0 && !immune) {
            // La base de la unidad empujada es el borde del que salió.
            pushedToX = roundToStep(Math.max(
                0,
                Math.min(
                    LANE_LENGTH_M,
                    unit.x + direction * projectile.knockback.distanceM
                )
            ));

            knockedBack = pushedToX !== unit.x;
            unit.x = pushedToX;
            unit.movementRemainderM = 0;
            unit.targetId = null;

            if (Number.isFinite(nowMs)) {
                unit.knockbackImmuneUntilMs = nowMs + (projectile.knockback.immunityMs || 0);
            }
        }

        events.push({
            type: 'boulder_hit',
            projectileId: projectile.id,
            sourceUnitId: projectile.sourceUnitId,
            targetUnitId: unit.id,
            damage,
            pushedToX,
            knockedBack
        });
    }

    projectile.x = destinationX;

    if (destinationX <= 0 + EPSILON || destinationX >= LANE_LENGTH_M - EPSILON) {
        projectile.status = 'expired';
        events.push({ type: 'projectile_expired', projectileId: projectile.id });
    }
}

// Cada proyectil va a por un único blanco: el que tenía el tirador al
// disparar. Si ese blanco cae o deja de estar disponible, el proyectil sigue
// hasta donde lo vio por última vez y cae sin dañar a nadie.
function findProjectileTarget(projectile, units) {
    const target = units.find(unit => unit.id === projectile.targetIdAtLaunch);

    if (
        !target ||
        !isUnitAvailable(target) ||
        target.teamId === projectile.ownerTeamId ||
        target.laneIndex !== projectile.laneIndex ||
        target.capabilities?.canBeAttacked === false
    ) {
        return null;
    }

    return target;
}

function applyMageSplash(projectile, primaryTarget, units) {
    if (!projectile.splash) return [];

    const { radiusM, damageMultiplier } = projectile.splash;
    const primaryX = primaryTarget.x;

    // v0.4 no especifica la separación física entre franjas.
    // Hasta disponer de esa geometría, el área se calcula dentro
    // de la misma franja y sobre la coordenada longitudinal.
    const affected = units.filter(unit =>
        isUnitAvailable(unit) &&
        unit.id !== primaryTarget.id &&
        unit.teamId !== projectile.ownerTeamId &&
        unit.laneIndex === projectile.laneIndex &&
        Math.abs(unit.x - primaryX) <= radiusM + EPSILON
    );

    return affected.map(unit => ({
        unitId: unit.id,
        result: applyDamage(
            unit,
            projectile.damage * damageMultiplier,
            { sourceTeamId: projectile.ownerTeamId }
        )
    }));
}

function applyConversion(projectile, target, units) {
    const previousTeamId = target.teamId;

    // La conversión no crea otra unidad: conserva sus estadísticas,
    // vida y efectos activos.
    target.teamId = projectile.ownerTeamId;
    target.direction = projectile.direction;
    target.targetId = null;

    const judas = units.find(unit =>
        unit.id === projectile.sourceUnitId
    );

    if (
        judas &&
        isUnitAvailable(judas) &&
        judas.unitTypeId === 'judas'
    ) {
        judas.targetId = null;
        judas.attackCooldownRemainingMs = 10000;
        judas.conversionCooldownRemainingMs = 10000;
    }

    return {
        converted: true,
        unitId: target.id,
        previousTeamId,
        newTeamId: target.teamId,
        preservedHealth: target.currentHealth,
        preservedDamage: target.damage
    };
}

// Red del trampero: deja quieto al blanco (si sigue en pie) un momento.
function applySnare(projectile, target, nowMs) {
    if (!projectile.snare || !isUnitAvailable(target)) return false;
    if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) return false;

    addEffect(target, {
        id: `net:${projectile.id}`,
        type: 'snare',
        attribute: 'speedMps',
        operation: 'multiply',
        value: projectile.snare.speedMultiplier,
        priority: projectile.snare.priority,
        durationMs: projectile.snare.durationMs,
        compatibility: 'compatible',
        sourceUnitId: projectile.sourceUnitId
    }, nowMs);

    return true;
}

function advanceProjectiles(projectiles, units, deltaMs, {
    timeScale = 1,
    nowMs = null
} = {}) {
    if (!Array.isArray(projectiles) || !Array.isArray(units)) {
        throw new TypeError('Proyectiles y unidades deben ser arrays.');
    }

    assertFinite(deltaMs, 'deltaMs');
    assertFinite(timeScale, 'timeScale');

    if (deltaMs < 0 || timeScale <= 0) {
        throw new RangeError('Tiempo o multiplicador no válidos.');
    }

    const elapsedSeconds = deltaMs * timeScale / 1000;
    const events = [];

    for (const projectile of projectiles) {
        if (projectile.status !== 'active') continue;

        if (projectile.mode === 'boulder') {
            const proposedX = roundValue(
                projectile.x + projectile.direction *
                projectile.speedMps * elapsedSeconds
            );
            const destinationX = Math.max(0, Math.min(LANE_LENGTH_M, proposedX));
            advanceBoulder(projectile, units, destinationX, events, nowMs);
            continue;
        }

        const step = projectile.speedMps * elapsedSeconds;
        const target = findProjectileTarget(projectile, units);

        if (target) {
            projectile.targetX = target.x;
        } else {
            projectile.targetLost = true;
        }

        const aimX = target ? target.x : projectile.targetX;

        // Sin blanco ni sitio al que ir: desaparece.
        if (!Number.isFinite(aimX)) {
            projectile.status = 'expired';
            events.push({ type: 'projectile_expired', projectileId: projectile.id, reason: 'target_lost' });
            continue;
        }

        const gap = aimX - projectile.x;
        const arrives = Math.abs(gap) <= step + EPSILON;

        if (!arrives) {
            projectile.x = roundValue(projectile.x + Math.sign(gap) * step);
            continue;
        }

        if (!target) {
            // Llega al sitio donde estaba su blanco: cae sin dañar a nadie.
            projectile.x = aimX;
            projectile.status = 'expired';
            events.push({ type: 'projectile_expired', projectileId: projectile.id, reason: 'target_lost' });
            continue;
        }

        if (target) {
            projectile.x = target.x;
            projectile.status = 'hit';
            projectile.hitUnitId = target.id;

            if (projectile.mode === 'conversion_projectile') {
                const conversion = applyConversion(
                    projectile,
                    target,
                    units
                );

                events.push({
                    type: 'unit_converted',
                    projectileId: projectile.id,
                    ...conversion
                });

                continue;
            }

            const damage = applyDamage(
                target,
                projectile.damage,
                { sourceTeamId: projectile.ownerTeamId }
            );

            const splash = applyMageSplash(
                projectile,
                target,
                units
            );

            const snared = applySnare(projectile, target, nowMs);

            events.push({
                type: 'projectile_hit',
                projectileId: projectile.id,
                sourceUnitId: projectile.sourceUnitId,
                targetUnitId: target.id,
                damage,
                splash,
                // Proyectil de área (mago, catapulta): el cliente hace
                // destellar a todos los afectados.
                ...(projectile.splash ? { area: true } : {}),
                ...(snared ? { snared: true } : {})
            });

            continue;
        }

    }

    return events;
}

module.exports = {
    getMeleeCooldownMs,
    getOutgoingDamage,
    applySnare,
    advanceCombatTimers,
    applyDamage,
    performMeleeAttack,
    resolveMeleeAttacks,
    createProjectile,
    advanceProjectiles
};
