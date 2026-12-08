'use strict';

// Regenera test/fixtures/guerra7-sprites-golden.json a partir de
// public/js/guerra7-combat-sprites.js. Úsalo solo cuando un cambio en el
// dibujo de las unidades sea intencionado.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const Sprites = require('../public/js/guerra7-combat-sprites');
const { UNITS } = require('../lib/guerra7/combatConfig');

const sha = value => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 16);
const MOTIONS = [{ lunge: 0, swing: 0 }, { lunge: 7.5, swing: 12 }, { lunge: -3, swing: -20 }];
const output = {};

for (const definition of Object.values(UNITS)) {
    for (const teamId of ['attacker', 'defender', 'player', 'cpu']) {
        MOTIONS.forEach((attackMotion, index) => {
            const unit = {
                id: 'u', unitTypeId: definition.id, teamId,
                currentHealth: definition.health / 2, maxHealth: definition.health,
                status: 'alive', laneIndex: 2, x: 5
            };
            output[`sprite:${definition.id}:${teamId}:${index}`] =
                sha(Sprites.renderUnitSprite(unit, 120, 80, { type: definition, attackMotion }));
        });
    }
}

for (const definition of Object.values(UNITS)) {
    output[`portrait:${definition.id}`] = sha(Sprites.renderUnitPortrait(definition));
    output[`short:${definition.id}`] = Sprites.getUnitShortName(definition);
}

const target = path.join(__dirname, '..', 'test', 'fixtures', 'guerra7-sprites-golden.json');
fs.writeFileSync(target, JSON.stringify(output, null, 1) + '\n');
console.log(`${Object.keys(output).length} entradas → ${path.relative(process.cwd(), target)}`);
