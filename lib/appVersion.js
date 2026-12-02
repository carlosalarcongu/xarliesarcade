const fs = require('fs');
const path = require('path');

const VERSION_FILE_PATH = path.join(__dirname, '..', 'version.json');
const DEFAULT_VERSION = {
    temporada: 1,
    versionJuegos: 0,
    versionMiscelaneos: 0,
    versionFixes: 0
};

function readVersionParts() {
    try {
        const raw = fs.readFileSync(VERSION_FILE_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        return {
            temporada: Math.max(0, Number(parsed.temporada) || 0),
            versionJuegos: Math.max(0, Number(parsed.versionJuegos) || 0),
            versionMiscelaneos: Math.max(0, Number(parsed.versionMiscelaneos) || 0),
            versionFixes: Math.max(0, Number(parsed.versionFixes) || 0)
        };
    } catch (_) {
        return { ...DEFAULT_VERSION };
    }
}

function getAppVersion() {
    const v = readVersionParts();
    return `${v.temporada}.${v.versionJuegos}.${v.versionMiscelaneos}.${v.versionFixes}`;
}

module.exports = {
    VERSION_FILE_PATH,
    readVersionParts,
    getAppVersion
};
