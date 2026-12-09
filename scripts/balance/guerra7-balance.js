'use strict';

/*
 * Guerra 7 — batería de simulaciones de equilibrio.
 *
 * Ejecuta miles de batallas deterministas con lib/guerra7/balanceLab.js y
 * genera un informe en Markdown y un resumen JSON.
 *
 * Uso:
 *   node scripts/balance/guerra7-balance.js [--seeds N] [--out docs/balance]
 *
 * --seeds multiplica las repeticiones de cada experimento (por defecto 1).
 */

const fs = require('node:fs');
const path = require('node:path');

const Lab = require('../../lib/guerra7/balanceLab');
const { CLANS, UNITS, RULES, getDefaultSelectedUnitId } = require('../../lib/guerra7/combatConfig');

const args = process.argv.slice(2);
const option = (name, fallback) => {
    const index = args.indexOf(name);
    return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const SEED_FACTOR = Math.max(1, Number(option('--seeds', 1)) || 1);
const OUT_DIR = path.resolve(option('--out', path.join(__dirname, '../../docs/balance')));

const CLAN_IDS = Object.keys(CLANS);
const POLICY_IDS = Object.keys(Lab.POLICIES).filter(id => !id.startsWith('cpu_'));
const CPU_POLICY_IDS = ['auto', 'cpu_easy', 'cpu_normal'];
const CPU_LABELS = { auto: 'CPU anterior', cpu_easy: 'IA fácil', cpu_normal: 'IA normal' };
const UNIT_IDS = Object.keys(UNITS);

const pct = value => `${Math.round(value * 100)} %`;
// Victoria / empate / derrota del atacante, en porcentaje.
const ved = item => {
    const n = item.battles || 1;
    const r = value => Math.round((value / n) * 100);
    return `${r(item.attackerWins)}·${r(item.draws)}·${r(item.defenderWins)}`;
};
const secs = ms => `${Math.round(ms / 1000)} s`;
const clanName = id => CLANS[id].name.replace(/^Clan (del )?/, '');

let battleCount = 0;
const started = Date.now();

function matchup(attacker, defender, seeds, prefix) {
    const summary = Lab.runMatchup({ attacker, defender, seeds: seeds * SEED_FACTOR, seedPrefix: prefix });
    battleCount += summary.battles;
    return summary;
}

function matrixTable(rowIds, colIds, rowLabel, colLabel, cell, label = id => id) {
    const header = `| ${rowLabel} \\ ${colLabel} | ${colIds.map(label).join(' | ')} |`;
    const lines = [header, `|${' --- |'.repeat(colIds.length + 1)}`];

    for (const row of rowIds) {
        lines.push(`| **${label(row)}** | ${colIds.map(col => cell(row, col)).join(' | ')} |`);
    }

    return lines.join('\n');
}

function progress(label) {
    process.stderr.write(`· ${label} (${battleCount} batallas, ${Math.round((Date.now() - started) / 1000)} s)\n`);
}

// ---------------------------------------------------------------- E1
progress('E1: batalla de campaña actual');

const e1 = {};
for (const attackerClan of CLAN_IDS) {
    for (const defenderClan of CLAN_IDS) {
        e1[`${attackerClan}|${defenderClan}`] = matchup(
            { clanId: attackerClan, policyId: 'auto' },
            { clanId: defenderClan, policyId: 'auto', isCpu: true },
            3,
            'E1'
        );
    }
}

// ---------------------------------------------------------------- E2
progress('E2: estrategias contra la CPU (anterior e IA)');

const e2 = {};
for (const policyId of POLICY_IDS) {
    e2[policyId] = {};

    for (const cpuPolicy of CPU_POLICY_IDS) {
        const all = [];

        for (const defenderClan of CLAN_IDS) {
            for (const attackerClan of CLAN_IDS) {
                all.push(...matchup(
                    { clanId: attackerClan, policyId },
                    { clanId: defenderClan, policyId: cpuPolicy, isCpu: true },
                    1,
                    'E2'
                ).results);
            }
        }

        e2[policyId][cpuPolicy] = Lab.summarize(all);
    }
}

// ---------------------------------------------------------------- E3
progress('E3: estrategia contra estrategia (dos humanos)');

const e3 = {};
for (const attackerPolicy of POLICY_IDS) {
    for (const defenderPolicy of POLICY_IDS) {
        const all = [];

        for (const attackerClan of CLAN_IDS) {
            for (const defenderClan of CLAN_IDS) {
                all.push(...matchup(
                    { clanId: attackerClan, policyId: attackerPolicy },
                    { clanId: defenderClan, policyId: defenderPolicy },
                    1,
                    'E3'
                ).results);
            }
        }

        e3[`${attackerPolicy}|${defenderPolicy}`] = Lab.summarize(all);
    }
}

// ---------------------------------------------------------------- E4
progress('E4: clanes con juego táctico');

const e4 = {};
const e4Results = [];
for (const attackerClan of CLAN_IDS) {
    for (const defenderClan of CLAN_IDS) {
        const result = matchup(
            { clanId: attackerClan, policyId: 'tactical' },
            { clanId: defenderClan, policyId: 'tactical' },
            4,
            'E4'
        );
        e4[`${attackerClan}|${defenderClan}`] = result;
        e4Results.push(...result.results);
    }
}

const clanScore = Object.fromEntries(CLAN_IDS.map(clanId => {
    let wins = 0;
    let games = 0;

    for (const other of CLAN_IDS) {
        const asAttacker = e4[`${clanId}|${other}`];
        const asDefender = e4[`${other}|${clanId}`];
        wins += asAttacker.attackerWins + asDefender.defenderWins;
        wins += (asAttacker.draws + asDefender.draws) / 2;
        games += asAttacker.battles + asDefender.battles;
    }

    return [clanId, wins / games];
}));

// ---------------------------------------------------------------- E5
progress('E5: duelos de una sola unidad en el mismo carril');

const unitClan = unitId => UNITS[unitId].clanId || 'cazador';
const e5 = {};
for (const a of UNIT_IDS) {
    for (const b of UNIT_IDS) {
        e5[`${a}|${b}`] = matchup(
            { clanId: unitClan(a), policyId: 'auto', unitIds: [a] },
            { clanId: unitClan(b), policyId: 'auto', unitIds: [b] },
            2,
            'E5'
        );
    }
}

const unitDuelScore = Object.fromEntries(UNIT_IDS.map(unitId => {
    let wins = 0;
    let games = 0;

    for (const other of UNIT_IDS) {
        if (other === unitId) continue;
        const asAttacker = e5[`${unitId}|${other}`];
        const asDefender = e5[`${other}|${unitId}`];
        wins += asAttacker.attackerWins + asDefender.defenderWins + (asAttacker.draws + asDefender.draws) / 2;
        games += asAttacker.battles + asDefender.battles;
    }

    return [unitId, wins / games];
}));

// ---------------------------------------------------------------- E6
progress('E6: simetría de lados en espejo');

const e6 = Object.fromEntries(UNIT_IDS.map(unitId => {
    const result = matchup(
        { clanId: unitClan(unitId), policyId: 'auto', unitIds: [unitId] },
        { clanId: unitClan(unitId), policyId: 'auto', unitIds: [unitId] },
        3,
        'E6'
    );

    const sum = side => result.results.reduce((total, item) => total + item[side].frontImpacts, 0) / result.battles;
    return [unitId, { attackerImpacts: sum('attacker'), defenderImpacts: sum('defender'), summary: result }];
}));

progress('fin');

// ---------------------------------------------------------------- Informe
const unitStats = Lab.aggregateUnitStats(e4Results);
const mirrorBias = (() => {
    const mirror = CLAN_IDS.map(clanId => e4[`${clanId}|${clanId}`]);
    const wins = mirror.reduce((total, item) => total + item.attackerWins, 0);
    const games = mirror.reduce((total, item) => total + item.battles, 0);
    return wins / games;
})();

const date = new Date().toISOString().slice(0, 10);
const lines = [];
const push = (...items) => lines.push(...items);

push(
    `# Guerra 7 — Informe de equilibrio (${date})`,
    '',
    `Generado con \`npm run balance:g7\` (${battleCount} batallas deterministas, ${Math.round((Date.now() - started) / 1000)} s). ` +
    `Cada batalla usa el simulador real de campaña (\`autoRotateLaunch: false\`, ${RULES.battlefield.laneCount} carriles, 180 s máximo). ` +
    `Las políticas deciden cada ${Lab.DECISION_MS} ms. "Atacante" es el equipo humano que inicia la batalla; ` +
    'la CPU usa la recarga ×1,1 de las reglas actuales.',
    '',
    '## Políticas simuladas',
    '',
    ...[...POLICY_IDS, 'cpu_easy', 'cpu_normal'].map(id => `- **${id}** — ${Lab.POLICIES[id].description}`),
    '',
    '## Unidad que lanza el automático por defecto en cada clan',
    '',
    '| Clan | Unidad por defecto |',
    '| --- | --- |',
    ...CLAN_IDS.map(id => `| ${clanName(id)} | ${UNITS[getDefaultSelectedUnitId(CLANS[id].initialUnitIds)].name} |`),
    '',
    '## E1 · Batalla de campaña actual (humano en automático contra la CPU)',
    '',
    'Resultado del atacante humano (victoria·empate·derrota, %); los dos lanzan en automático su tropa por defecto en el carril 0.',
    '',
    matrixTable(CLAN_IDS, CLAN_IDS, 'Atacante', 'Defensor', (a, d) => ved(e1[`${a}|${d}`]), clanName),
    '',
    '## E2 · Estrategias del atacante contra la CPU',
    '',
    'Resultado del atacante humano (victoria·empate·derrota, %) contra la CPU defensora: la anterior (tropa por defecto en el carril 0) y la IA de carriles (`lib/guerra7/battleAi.js`) en sus dos niveles. Todos los clanes contra todos.',
    '',
    `| Política | ${CPU_POLICY_IDS.map(id => CPU_LABELS[id]).join(' | ')} | Duración media (IA normal) |`,
    `|${' --- |'.repeat(CPU_POLICY_IDS.length + 2)}`,
    ...POLICY_IDS.map(id => `| ${id} | ${CPU_POLICY_IDS.map(cpu => ved(e2[id][cpu])).join(' | ')} | ${secs(e2[id].cpu_normal.averageDurationMs)} |`),
    '',
    '## E3 · Estrategia contra estrategia (dos humanos, todos los clanes)',
    '',
    'Resultado de la política de la fila (atacante) contra la de la columna (defensor), en victoria·empate·derrota (%).',
    '',
    matrixTable(POLICY_IDS, POLICY_IDS, 'Atacante', 'Rival', (a, d) => ved(e3[`${a}|${d}`])),
    '',
    '## E4 · Equilibrio entre clanes con juego táctico',
    '',
    `Ambos bandos humanos con la política táctica. En espejo (mismo clan), el atacante gana el ${pct(mirrorBias)} de las batallas.`,
    '',
    '| Clan | Puntuación global (victorias + ½ empates) |',
    '| --- | --- |',
    ...CLAN_IDS
        .slice()
        .sort((a, b) => clanScore[b] - clanScore[a])
        .map(id => `| ${clanName(id)} | ${pct(clanScore[id])} |`),
    '',
    'Resultado del clan de la fila como atacante (victoria·empate·derrota, %):',
    '',
    matrixTable(CLAN_IDS, CLAN_IDS, 'Atacante', 'Defensor', (a, d) => ved(e4[`${a}|${d}`]), clanName),
    '',
    '### Eficacia por unidad (partidas tácticas de E4)',
    '',
    '| Unidad | Lanzadas | Daño por lanzamiento | Impactos de frente por lanzamiento |',
    '| --- | --- | --- | --- |',
    ...Object.entries(unitStats)
        .sort((a, b) => b[1].frontImpactsPerLaunch - a[1].frontImpactsPerLaunch)
        .map(([, item]) => `| ${item.name} | ${item.launched} | ${item.damagePerLaunch.toFixed(1)} | ${item.frontImpactsPerLaunch.toFixed(2)} |`),
    '',
    '## E5 · Duelos de una sola unidad en el mismo carril',
    '',
    'Cada ejército tiene un único tipo de unidad; ambos en automático en el carril 0.',
    '',
    '| Unidad | Victoria media en duelos | Recarga | Velocidad | Vida | Daño |',
    '| --- | --- | --- | --- | --- | --- |',
    ...UNIT_IDS
        .slice()
        .sort((a, b) => unitDuelScore[b] - unitDuelScore[a])
        .map(id => `| ${UNITS[id].name} | ${pct(unitDuelScore[id])} | ${UNITS[id].launchCooldownMs} ms | ${UNITS[id].speedMps} m/s | ${UNITS[id].health} | ${UNITS[id].damage} |`),
    '',
    '## E6 · Simetría de lados (espejo cara a cara)',
    '',
    'Mismo ejército de una unidad en los dos lados, en automático en el carril 0. En un simulador simétrico, ambos lados deberían sumar los mismos impactos.',
    '',
    '| Unidad | Impactos del atacante (avanza →) | Impactos del defensor (avanza ←) | Victoria·empate·derrota |',
    '| --- | --- | --- | --- |',
    ...UNIT_IDS.map(id => `| ${UNITS[id].name} | ${e6[id].attackerImpacts.toFixed(1)} | ${e6[id].defenderImpacts.toFixed(1)} | ${ved(e6[id].summary)} |`),
    '',
    '### Carrera teórica en un carril vacío',
    '',
    `Una carrera sin oposición necesita ${Math.ceil(50 / RULES.battle.frontImpactPercent)} impactos (${RULES.battle.frontImpactPercent} % cada uno) para ganar desde el 50 %.`,
    '',
    '| Unidad | Impactos por minuto | Tiempo hasta la victoria |',
    '| --- | --- | --- |',
    ...UNIT_IDS
        .map(id => {
            const unit = UNITS[id];
            const needed = Math.ceil(50 / RULES.battle.frontImpactPercent);
            const travelMs = (RULES.battlefield.laneLengthM / unit.speedMps) * 1000;
            const totalMs = travelMs + (needed - 1) * unit.launchCooldownMs;
            return { id, perMinute: 60000 / unit.launchCooldownMs, totalMs };
        })
        .sort((a, b) => a.totalMs - b.totalMs)
        .map(item => `| ${UNITS[item.id].name} | ${item.perMinute.toFixed(0)} | ${item.totalMs > RULES.battle.maximumDurationMs ? 'no llega (límite 180 s)' : secs(item.totalMs)} |`),
    ''
);

fs.mkdirSync(OUT_DIR, { recursive: true });

const stripResults = value => {
    const { results, ...rest } = value;
    return rest;
};

const json = {
    generatedAt: new Date().toISOString(),
    battles: battleCount,
    seedFactor: SEED_FACTOR,
    e1: Object.fromEntries(Object.entries(e1).map(([key, value]) => [key, stripResults(value)])),
    e2: Object.fromEntries(Object.entries(e2).map(([policyId, byCpu]) => [policyId, Object.fromEntries(
        Object.entries(byCpu).map(([cpu, value]) => [cpu, stripResults(value)])
    )])),
    e3: Object.fromEntries(Object.entries(e3).map(([key, value]) => [key, stripResults(value)])),
    e4: { clanScore, mirrorBias, matchups: Object.fromEntries(Object.entries(e4).map(([key, value]) => [key, stripResults(value)])), unitStats },
    e5: { unitDuelScore, matchups: Object.fromEntries(Object.entries(e5).map(([key, value]) => [key, stripResults(value)])) },
    e6: Object.fromEntries(Object.entries(e6).map(([key, value]) => [key, { attackerImpacts: value.attackerImpacts, defenderImpacts: value.defenderImpacts, summary: stripResults(value.summary) }]))
};

fs.writeFileSync(path.join(OUT_DIR, 'guerra7-balance.md'), lines.join('\n'));
fs.writeFileSync(path.join(OUT_DIR, 'guerra7-balance.json'), JSON.stringify(json, null, 2) + '\n');

console.log(`Informe: ${path.relative(process.cwd(), path.join(OUT_DIR, 'guerra7-balance.md'))} (${battleCount} batallas)`);
