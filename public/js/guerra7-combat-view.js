'use strict';

// Guerra 7 · utilidades de presentación del combate (Fase 5).
//
// Extraídas de guerra7-combat.js sin cambios de comportamiento. Son
// funciones puras: lo que antes leían del navegador (matchMedia) o del
// catálogo se recibe ahora como parámetro.

(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.guerra7CombatView = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    function formatTime(milliseconds) {
        const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
        const minutes = Math.floor(seconds / 60);
        return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    }

    function getTeamDisplayName(team, clan, fallback) {
        const candidates = [
            team.playerDisplayName,
            team.username,
            team.displayName,
            team.playerName,
            team.name
        ];

        for (const candidate of candidates) {
            if (typeof candidate !== 'string') continue;

            const value = candidate.trim();
            if (!value) continue;

            const normalized = value.toLocaleLowerCase('es-ES');

            if (
                normalized === 'jugador' ||
                normalized === 'rival automático' ||
                normalized === 'rival automatico'
            ) {
                continue;
            }

            return value.slice(0, 40);
        }

        return clan?.name || fallback;
    }

    function getTeamTerritoryLabel(team) {
        const territory = team.territory || {};

        const provinceValue =
            team.provinceName ||
            team.province?.name ||
            territory.provinceName ||
            territory.province?.name ||
            (typeof territory.province === 'string'
                ? territory.province
                : '');

        const countryValue =
            team.countryName ||
            team.country?.name ||
            team.country?.displayName ||
            territory.countryName ||
            territory.country?.name ||
            territory.country?.displayName ||
            '';

        const province = typeof provinceValue === 'string'
            ? provinceValue.trim()
            : '';

        const country = typeof countryValue === 'string'
            ? countryValue.trim()
            : '';

        return [province, country]
            .filter(Boolean)
            .join(', ');
    }

    function getAbilityIds(abilities) {
        if (Array.isArray(abilities)) {
            return abilities.map(item =>
                typeof item === 'string' ? item : item?.id
            ).filter(Boolean);
        }

        if (typeof abilities === 'string') {
            return [abilities];
        }

        if (abilities && typeof abilities === 'object') {
            return Object.keys(abilities).filter(key => abilities[key]);
        }

        return [];
    }

    function getBattlefieldGeometry({ compact = false } = {}) {

        // Cuatro carriles que ocupan todo el alto del campo; las tropas se
        // dibujan más grandes (unitScale) para llenar carriles más anchos.
        if (compact) {
            return {
                width: 1000,
                height: 1000,
                left: 34,
                right: 34,
                top: 127,
                laneHeight: 228,
                unitScale: 2.3
            };
        }

        return {
            width: 1600,
            height: 760,
            left: 55,
            right: 55,
            top: 102,
            laneHeight: 171,
            unitScale: 1.7
        };
    }

    function getVisualUnitX(unit, sourceSnapshot, { definition = null, fieldLengthM = 12 } = {}) {

        if (
            definition?.attack?.mode !== 'melee' ||
            !unit.targetId
        ) {
            return Number(unit.x) || 0;
        }

        const target = (sourceSnapshot?.units || []).find(
            item => item.id === unit.targetId
        );

        if (
            !target ||
            target.laneIndex !== unit.laneIndex ||
            target.teamId === unit.teamId ||
            target.available === false
        ) {
            return Number(unit.x) || 0;
        }

        const gap = (target.x - unit.x) * unit.direction;

        if (gap < 0 || gap > 0.7) {
            return Number(unit.x) || 0;
        }

        // Los cuerpos se detienen visualmente antes de superponerse.
        return Math.max(
            0,
            Math.min(
                fieldLengthM,
                target.x - unit.direction * 0.23
            )
        );
    }

    return {
        formatTime,
        getTeamDisplayName,
        getTeamTerritoryLabel,
        getAbilityIds,
        getBattlefieldGeometry,
        getVisualUnitX
    };
});
