'use strict';

// Guerra 7 · dibujo SVG de unidades y retratos de tropa (Fase 5).
//
// Extraído de guerra7-combat.js sin cambios de comportamiento. Funciones
// puras: reciben la unidad y devuelven el marcado; no leen estado global.
// - renderUnitSprite(unit, x, y, { type, attackMotion, scale }): figura en el
//   campo de batalla. `type` es la definición del catálogo y
//   `attackMotion` el desplazamiento de la animación de ataque.
// - renderUnitPortrait(unit): retrato del botón de tropa.
// - getUnitShortName(unit): nombre corto para controles.

(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.guerra7CombatSprites = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[char]);
    }

    // ---------------------------------------------------------------
    // Animación de armas (dic 2026). Funciones puras compartidas con el
    // bucle de guerra7-combat.js, que las llama en cada fotograma.
    // ---------------------------------------------------------------

    // Golpe cuerpo a cuerpo propio de cada arma. `windup`: fin de la
    // preparación (el arma se echa atrás); `strike`: fin del golpe;
    // después vuelve a su sitio. Ángulos en grados (positivo = hacia
    // delante y abajo, porque la figura ya está orientada).
    const MELEE_STYLES = Object.freeze({
        sword: { windup: 0.28, strike: 0.46, back: 40, forward: 78 },
        mace: { windup: 0.42, strike: 0.56, back: 62, forward: 104 },
        longsword: { windup: 0.3, strike: 0.44, back: 58, forward: 124 },
        saber: { windup: 0.26, strike: 0.42, back: 34, forward: 70 }
    });

    // Arco de luz de cada golpe (sigue la trayectoria del arma).
    const SWING_PATHS = Object.freeze({
        sword: 'M 8 -25 Q 33 -13 23 7',
        mace: 'M 20 -30 Q 36 -10 26 14',
        longsword: 'M 2 -40 Q 44 -22 28 16',
        saber: 'M 12 -28 Q 34 -16 26 4',
        default: 'M 8 -25 Q 33 -13 23 7'
    });

    function getMeleeStyle(profile) {
        const id = String(profile || '').toLowerCase();
        if (id === 'swordsman') return 'longsword';
        if (id.includes('mace')) return 'mace';
        if (id === 'horse_warrior') return 'saber';
        if (id === 'warrior' || id === 'unshielded_warrior') return 'sword';
        return null;
    }

    // -1 = echado atrás, +1 = golpe dado, 0 = reposo.
    function meleeCurve(style, progress) {
        const pose = MELEE_STYLES[style];
        const p = Number(progress) || 0;
        if (!pose || p <= 0 || p >= 1) return 0;
        const ease = t => t * t * (3 - 2 * t);
        if (p < pose.windup) return -ease(p / pose.windup);
        if (p < pose.strike) {
            const t = (p - pose.windup) / (pose.strike - pose.windup);
            return -1 + 2 * t * t;
        }
        return 1 - ease((p - pose.strike) / (1 - pose.strike));
    }

    function meleeWeaponTransform(style, progress, pivotX, pivotY) {
        const pose = MELEE_STYLES[style];
        if (!pose) return '';
        const v = meleeCurve(style, progress);
        const angle = v < 0 ? v * pose.back : v * pose.forward;
        return `rotate(${angle.toFixed(1)} ${pivotX} ${pivotY})`;
    }

    // Polvo en el suelo al caer la maza.
    function meleeImpactOpacity(style, progress) {
        if (style !== 'mace') return 0;
        const pose = MELEE_STYLES.mace;
        const t = (Number(progress) - pose.strike) / 0.22;
        if (!(t >= 0 && t <= 1)) return 0;
        return Number((1 - t).toFixed(2));
    }

    // Arco: la cuerda se dobla hacia atrás `pull × draw` y la flecha va
    // montada en ella. draw 0 = suelta (sin flecha), 1 = tensado del todo.
    function bowGeometry(bx, top, bottom, pull, draw) {
        const d = Math.max(0, Math.min(1, Number(draw) || 0));
        const mid = (top + bottom) / 2;
        const nockX = bx - pull * d;
        return {
            stringD: `M ${bx} ${top} L ${nockX.toFixed(1)} ${mid} L ${bx} ${bottom}`,
            arrowTransform: `translate(${nockX.toFixed(1)} ${mid})`,
            arrowOpacity: d > 0.04 ? '1' : '0'
        };
    }

    function bowMarkup(bx, top, bottom, pull, draw, arrowColor) {
        const geo = bowGeometry(bx, top, bottom, pull, draw);
        return `
            <g class="g7-bow" data-bx="${bx}" data-top="${top}"
                data-bottom="${bottom}" data-pull="${pull}">
                <path class="g7-bow-string" d="${geo.stringD}"
                    fill="none" stroke="#fff0ca" stroke-width="1.3"/>
                <g class="g7-bow-arrow" transform="${geo.arrowTransform}"
                    opacity="${geo.arrowOpacity}">
                    <path d="M -1 0 L 22 0" stroke="#d8c29a" stroke-width="1.5"/>
                    <path d="M 18 -2.8 L 23.5 0 L 18 2.8" fill="none"
                        stroke="${arrowColor}" stroke-width="1.5"/>
                    <path d="M 0 0 L -3 -2.4 M 0 0 L -3 2.4"
                        stroke="${arrowColor}" stroke-width="1.2"/>
                </g>
            </g>`;
    }

    // Colores de nación de la batalla en curso (campaña). Sin ellos se usan
    // el rojo del atacante y el azul del defensor.
    let teamColors = { attacker: null, defender: null };

    function parseHex(color) {
        const match = /^#([0-9a-f]{6})$/i.exec(String(color || ''));
        if (!match) return null;
        const value = parseInt(match[1], 16);
        return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    }

    function mixHex(rgb, target, amount) {
        const out = rgb.map((channel, index) =>
            Math.round(channel + (target[index] - channel) * amount));
        return `#${out.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
    }

    function setTeamColors(colors = {}) {
        teamColors = {
            attacker: parseHex(colors.attacker) ? colors.attacker : null,
            defender: parseHex(colors.defender) ? colors.defender : null
        };
    }

    function teamPalette(player) {
        const rgb = parseHex(player ? teamColors.attacker : teamColors.defender);
        if (!rgb) {
            return player
                ? { fill: '#bd4035', light: '#ffd0a5', dark: '#581d1b', armor: '#8b2926' }
                : { fill: '#327db7', light: '#c1e6ff', dark: '#173e62', armor: '#205783' };
        }
        return {
            fill: mixHex(rgb, [0, 0, 0], 0.05),
            light: mixHex(rgb, [255, 255, 255], 0.65),
            dark: mixHex(rgb, [0, 0, 0], 0.6),
            armor: mixHex(rgb, [0, 0, 0], 0.32)
        };
    }

    function renderUnitSprite(unit, x, y, { type = null, attackMotion = null, scale = 1 } = {}) {
        const player = unit.teamId === 'player' || unit.teamId === 'attacker';

        const profile = String(
            type?.appearance?.profileId || unit.unitTypeId
        ).toLowerCase();

        const { fill, light, dark, armor } = teamPalette(player);
        const facing = player ? 1 : -1;

        const isArcher = profile.includes('archer');
        const isMage = profile.includes('mage');
        const isHealer = profile.includes('healer');
        const isJudas = profile.includes('judas');
        const isMace = profile.includes('mace');
        const isMounted = profile.includes('horse');
        const isDove = profile.includes('dove');
        const isHare = profile.includes('hare');
        const isGolem = profile === 'golem';
        const isCatapult = profile === 'catapult';
        const isGunner = profile === 'machine_gunner';
        const isTrainer = profile === 'dove_trainer';
        const isFalcon = profile === 'falcon';
        const isSlinger = profile === 'slinger';
        const isBearer = profile === 'standard_bearer';
        const isTrapper = profile === 'trapper';
        const isRam = profile === 'battering_ram';
        const isSwordsman = profile === 'swordsman';
        const isDizzyHorse = profile === 'dizzy_horse';

        const hasShield =
            profile.includes('shield') ||
            profile.includes('squire');

        const hasSpikes = profile.includes('spiked');
        const isHeavy = profile.includes('heavy');

        const draw = Number(attackMotion?.draw) || 0;
        const strike = Number(attackMotion?.strike) || 0;
        const meleeStyle = getMeleeStyle(profile);
        const wrapWeapon = (markup, pivotX, pivotY) => meleeStyle
            ? `<g class="g7-weapon" data-style="${meleeStyle}"
                    data-px="${pivotX}" data-py="${pivotY}"
                    transform="${meleeWeaponTransform(meleeStyle, strike, pivotX, pivotY)}">
                    ${markup}
               </g>`
            : markup;

        let figure = '';

        if (isSwordsman) {
            // Espadachín: capa al viento y espada larga en alto.
            figure = `
                <path d="M -6 18 L -7 6 M 5 18 L 6 6" stroke="${dark}" stroke-width="4" stroke-linecap="round"/>
                <path d="M -9 -10 Q -18 0 -14 12 L -6 6 Z" fill="${fill}" stroke="${dark}" stroke-width="1.3"/>
                <path d="M -10 7 L -8 -10 Q 0 -14 8 -10 L 10 7 Z" fill="#d9d2c3" stroke="${dark}" stroke-width="1.7"/>
                <path d="M -8 -2 L 9 -2" stroke="${fill}" stroke-width="2.6"/>
                <circle cx="0" cy="-18" r="7" fill="${light}" stroke="${dark}" stroke-width="1.4"/>
                <path d="M -8 -20 Q -7 -27 0 -27 Q 8 -27 8 -20 Z" fill="#3a2a1c"/>
                <path d="M 7 -6 L 13 -12" stroke="${light}" stroke-width="3" stroke-linecap="round"/>
                ${wrapWeapon(`
                <path d="M 12 -11 L 28 -36" stroke="#e8ecef" stroke-width="2.6" stroke-linecap="round"/>
                <path d="M 9 -14 L 16 -8" stroke="#b08a3c" stroke-width="2.4" stroke-linecap="round"/>
                `, 12, -11)}
            `;
        } else if (isDizzyHorse) {
            // Caballo mareado: caballo sin jinete con ojos en espiral y
            // estrellitas girando sobre la cabeza.
            figure = `
                <path d="M -16 4 L -18 18 M -8 6 L -9 18 M 8 6 L 9 18 M 15 4 L 17 18" stroke="${dark}" stroke-width="3.4" stroke-linecap="round"/>
                <path d="M -20 -6 Q -18 -14 -4 -13 L 12 -12 Q 18 -10 17 2 Q 10 8 -14 7 Q -21 4 -20 -6 Z" fill="#8a5a36" stroke="${dark}" stroke-width="1.7"/>
                <path d="M -6 -12 L 6 -12" stroke="${fill}" stroke-width="3"/>
                <path d="M 12 -12 L 18 -26 Q 26 -28 28 -20 L 22 -12 Z" fill="#8a5a36" stroke="${dark}" stroke-width="1.6"/>
                <path d="M 13 -14 Q 14 -24 19 -27" fill="none" stroke="#3a2418" stroke-width="2.4"/>
                <circle cx="23" cy="-21" r="2.6" fill="#fff" stroke="${dark}" stroke-width=".8"/>
                <path d="M 23 -21 m -1.2 0 a 1.2 1.2 0 1 1 1.2 1.2" fill="none" stroke="${dark}" stroke-width=".8"/>
                <path d="M 14 -34 l 1.4 2.8 l 3 .4 l -2.2 2 l .6 3 l -2.8 -1.5 l -2.8 1.5 l .6 -3 l -2.2 -2 l 3 -.4 Z" fill="#ffe08a"/>
                <path d="M 27 -32 l 1 2 l 2.2 .3 l -1.6 1.4 l .4 2.2 l -2 -1.1 l -2 1.1 l .4 -2.2 l -1.6 -1.4 l 2.2 -.3 Z" fill="#ffe08a"/>
                <path d="M -20 -6 Q -27 -2 -25 8" fill="none" stroke="#3a2418" stroke-width="2.6" stroke-linecap="round"/>
            `;
        } else if (isFalcon) {
            // Halcón: ave de presa en vuelo, alas abiertas con las puntas
            // del color del equipo y garras por delante.
            figure = `
                <path d="M -22 -12 Q -10 -22 -2 -10 Q 6 -24 22 -16 Q 12 -8 4 -4 L -4 -4 Q -12 -6 -22 -12 Z"
                    fill="#8a6a46" stroke="${dark}" stroke-width="1.6"/>
                <path d="M -22 -12 L -15 -11 M 22 -16 L 15 -13" stroke="${fill}" stroke-width="3" stroke-linecap="round"/>
                <ellipse cx="0" cy="-4" rx="6" ry="8" fill="#b08a5c" stroke="${dark}" stroke-width="1.4"/>
                <circle cx="5" cy="-12" r="4.5" fill="#6d5236" stroke="${dark}" stroke-width="1.3"/>
                <path d="M 9 -12 L 13 -10 L 9 -9 Z" fill="#e8b84a" stroke="${dark}" stroke-width=".8"/>
                <circle cx="6" cy="-13" r="1" fill="#151515"/>
                <path d="M -2 4 L -3 9 M 2 4 L 4 9" stroke="#e8b84a" stroke-width="1.6" stroke-linecap="round"/>
                <path d="M -6 2 L -11 8 L -4 6 Z" fill="${dark}"/>
            `;
        } else if (isSlinger) {
            // Hondero: pieles, melena y una honda girando sobre la cabeza.
            figure = `
                <path d="M -6 18 L -7 6 M 5 18 L 6 6" stroke="${dark}" stroke-width="4" stroke-linecap="round"/>
                <path d="M -10 7 L -9 -10 Q 0 -14 9 -10 L 10 7 Z"
                    fill="#8b6a45" stroke="${dark}" stroke-width="1.7"/>
                <path d="M -9 -4 L 9 -2 M -8 2 L 9 4" stroke="${fill}" stroke-width="2"/>
                <circle cx="0" cy="-18" r="7" fill="${light}" stroke="${dark}" stroke-width="1.4"/>
                <path d="M -8 -20 Q -6 -28 1 -27 Q 9 -27 8 -19 L 6 -22 L 3 -20 L 0 -23 L -3 -20 L -6 -23 Z"
                    fill="#4a3424" stroke="${dark}" stroke-width="1"/>
                <path d="M 6 -8 L 12 -24" stroke="${fill}" stroke-width="3.6" stroke-linecap="round"/>
                <path d="M 12 -24 Q 20 -36 26 -26" fill="none" stroke="#6d5236" stroke-width="1.4"/>
                <circle cx="26" cy="-25" r="2.6" fill="#8f8a84" stroke="${dark}" stroke-width="1"/>
            `;
        } else if (isBearer) {
            // Abanderado: túnica, asta alta y un estandarte del color del
            // equipo con una estrella.
            figure = `
                <path d="M -6 18 L -7 6 M 5 18 L 6 6" stroke="${dark}" stroke-width="4" stroke-linecap="round"/>
                <path d="M -11 8 L -9 -11 Q 0 -15 9 -11 L 11 8 Z"
                    fill="#e9e2cf" stroke="${dark}" stroke-width="1.7"/>
                <path d="M 0 -11 L 0 8" stroke="${fill}" stroke-width="3"/>
                <circle cx="0" cy="-19" r="7" fill="${light}" stroke="${dark}" stroke-width="1.4"/>
                <path d="M -8 -21 Q 0 -29 8 -21 Z" fill="${armor}" stroke="${dark}" stroke-width="1.2"/>
                <path d="M 12 18 L 12 -38" stroke="#8a6a3c" stroke-width="2.6" stroke-linecap="round"/>
                <path d="M 12 -37 L 30 -33 L 25 -27 L 30 -21 L 12 -21 Z"
                    fill="${fill}" stroke="${dark}" stroke-width="1.4"/>
                <path d="M 19 -32 L 20.5 -29 L 23.5 -29 L 21 -27 L 22 -24 L 19 -26 L 16.5 -24 L 17.5 -27 L 15 -29 L 18 -29 Z"
                    fill="#ffe08a"/>
                <path d="M 6 -6 L 12 -10" stroke="${light}" stroke-width="3" stroke-linecap="round"/>
            `;
        } else if (isTrapper) {
            // Trampero: gorro de piel, capa verde y una red plegada en la mano.
            figure = `
                <path d="M -6 18 L -7 6 M 5 18 L 6 6" stroke="${dark}" stroke-width="4" stroke-linecap="round"/>
                <path d="M -12 8 L -10 -11 Q 0 -15 10 -11 L 12 8 Z"
                    fill="#4f6b3c" stroke="${dark}" stroke-width="1.7"/>
                <path d="M -10 -4 L 10 -4" stroke="${fill}" stroke-width="2.4"/>
                <circle cx="0" cy="-18" r="7" fill="${light}" stroke="${dark}" stroke-width="1.4"/>
                <path d="M -9 -19 Q -8 -29 1 -29 Q 10 -28 9 -19 Z" fill="#7a5a38" stroke="${dark}" stroke-width="1.2"/>
                <path d="M -9 -19 L -14 -12" stroke="#7a5a38" stroke-width="3" stroke-linecap="round"/>
                <path d="M 7 -6 L 15 -10" stroke="${fill}" stroke-width="3.4" stroke-linecap="round"/>
                <circle cx="20" cy="-12" r="7" fill="none" stroke="#d8c79a" stroke-width="1.3"/>
                <path d="M 13 -12 L 27 -12 M 20 -19 L 20 -5 M 15 -17 L 25 -7 M 15 -7 L 25 -17"
                    stroke="#d8c79a" stroke-width=".9"/>
            `;
        } else if (isRam) {
            // Ariete: tronco con cabeza de hierro sobre un carro con ruedas
            // y un techo de madera del color del equipo.
            figure = `
                <path d="M -22 2 L 18 2 L 22 -2 L 22 8 L 18 6 L -22 6 Z"
                    fill="#7a5532" stroke="${dark}" stroke-width="1.6"/>
                <path d="M 18 -3 L 28 -1 L 28 9 L 18 11 Z" fill="#5e6266" stroke="${dark}" stroke-width="1.5"/>
                <path d="M -20 -2 L -16 -18 L 14 -18 L 18 -2 Z"
                    fill="${armor}" stroke="${dark}" stroke-width="1.6"/>
                <path d="M -16 -18 L 0 -26 L 14 -18" fill="${fill}" stroke="${dark}" stroke-width="1.4"/>
                <path d="M -18 8 L -18 14 M 14 8 L 14 14" stroke="${dark}" stroke-width="2"/>
                <circle cx="-14" cy="15" r="5" fill="#5b3d22" stroke="${dark}" stroke-width="1.4"/>
                <circle cx="10" cy="15" r="5" fill="#5b3d22" stroke="${dark}" stroke-width="1.4"/>
                <circle cx="-14" cy="15" r="1.4" fill="${light}"/>
                <circle cx="10" cy="15" r="1.4" fill="${light}"/>
            `;
        } else if (isGunner) {
            // Ametrallador: casco, cinta de balas cruzada y un arma de cañón
            // largo apoyada en la cadera.
            figure = `
                <path d="M -7 18 L -9 6 M 5 18 L 7 6" stroke="${dark}" stroke-width="4.2" stroke-linecap="round"/>
                <path d="M -11 7 L -10 -12 Q 0 -16 10 -12 L 11 7 Z"
                    fill="${armor}" stroke="${dark}" stroke-width="1.7"/>
                <path d="M -9 -11 L 9 5" stroke="#c9a24a" stroke-width="3.2" stroke-dasharray="2 1.6"/>
                <circle cx="0" cy="-20" r="7" fill="${light}" stroke="${dark}" stroke-width="1.4"/>
                <path d="M -9 -20 Q -8 -31 1 -31 Q 10 -30 10 -20 L 7 -18 L -8 -18 Z"
                    fill="#4c5a3a" stroke="${dark}" stroke-width="1.4"/>
                <path d="M -4 -1 L 25 -5 L 25 0 L -3 3 Z" fill="#3a3d42" stroke="${dark}" stroke-width="1.3"/>
                <path d="M 25 -4.5 L 31 -4.5 M 25 -0.5 L 31 -0.5" stroke="#2a2c30" stroke-width="1.6"/>
                <path d="M 3 2 H 9 V 9 H 3 Z" fill="#5b4a2e" stroke="${dark}" stroke-width="1"/>
                <path d="M -2 1 L 4 2" stroke="${fill}" stroke-width="2.2" stroke-linecap="round"/>
            `;
        } else if (isTrainer) {
            // Instructor de palomas: gorra, silbato y una paloma posada en
            // el brazo extendido; una jaula pequeña a la espalda.
            figure = `
                <path d="M -6 18 L -7 6 M 5 18 L 6 6" stroke="${dark}" stroke-width="4" stroke-linecap="round"/>
                <path d="M -19 -10 H -10 V 2 H -19 Z" fill="none" stroke="#8a6a3c" stroke-width="1.6"/>
                <path d="M -16 -10 V 2 M -13 -10 V 2" stroke="#8a6a3c" stroke-width="1"/>
                <path d="M -10 7 L -9 -11 Q 0 -15 9 -11 L 10 7 Z"
                    fill="${fill}" stroke="${dark}" stroke-width="1.7"/>
                <circle cx="0" cy="-19" r="7" fill="${light}" stroke="${dark}" stroke-width="1.4"/>
                <path d="M -8 -21 Q -6 -29 2 -28 Q 9 -27 9 -21 Z" fill="${armor}" stroke="${dark}" stroke-width="1.3"/>
                <path d="M 6 -22 L 15 -21" stroke="${armor}" stroke-width="2.4" stroke-linecap="round"/>
                <path d="M 6 -16 L 10 -15" stroke="#d9c27a" stroke-width="1.6"/>
                <path d="M 7 -6 L 20 -12" stroke="${fill}" stroke-width="4" stroke-linecap="round"/>
                <ellipse cx="22" cy="-16" rx="6" ry="4" fill="#efe9dc" stroke="${dark}" stroke-width="1.2"/>
                <path d="M 18 -17 Q 14 -26 22 -22" fill="#fff7e6" stroke="${dark}" stroke-width="1"/>
                <path d="M 27 -17 L 31 -16 L 27 -15 Z" fill="#e0a348"/>
                <circle cx="25" cy="-17.5" r="0.9" fill="#151515"/>
            `;
        } else if (isGolem) {
            // Golem: un bloque de roca con vetas del color del equipo.
            figure = `
                <path d="M -15 -22 Q -2 -34 14 -24 L 19 -6 L 15 16
                    L -14 17 L -19 -3 Z"
                    fill="#6f6a63" stroke="${dark}" stroke-width="2"/>
                <path d="M -9 -27 Q 0 -36 9 -28 L 7 -18 L -7 -18 Z"
                    fill="#837d74" stroke="${dark}" stroke-width="1.6"/>
                <circle cx="-3" cy="-24" r="1.8" fill="${light}"/>
                <circle cx="4" cy="-24" r="1.8" fill="${light}"/>
                <path d="M -11 -10 L -3 -4 L -8 6 M 6 -14 L 11 -2 L 5 9"
                    fill="none" stroke="${fill}" stroke-width="2.2"
                    stroke-linecap="round"/>
                <path d="M -19 -3 L -27 8 L -21 14 M 19 -6 L 27 4 L 22 12"
                    fill="none" stroke="#5c5751" stroke-width="5.5"
                    stroke-linecap="round"/>
                <path d="M -11 17 L -12 24 M 10 16 L 11 24"
                    stroke="#4d4944" stroke-width="5" stroke-linecap="round"/>
            `;
        } else if (isCatapult) {
            // Catapulta: bastidor de madera, brazo y una piedra en la cuchara.
            figure = `
                <path d="M -20 14 L 20 14 L 16 6 L -16 6 Z"
                    fill="#7a5532" stroke="${dark}" stroke-width="1.7"/>
                <circle cx="-13" cy="17" r="5" fill="#5b3d22" stroke="${dark}" stroke-width="1.5"/>
                <circle cx="13" cy="17" r="5" fill="#5b3d22" stroke="${dark}" stroke-width="1.5"/>
                <path d="M -6 6 L 0 -8 L 6 6" fill="none" stroke="#8d6640"
                    stroke-width="3" stroke-linejoin="round"/>
                <path d="M -14 4 L 15 -22" stroke="#a37a4c" stroke-width="3.4"
                    stroke-linecap="round"/>
                <path d="M 11 -25 Q 16 -30 21 -24 Q 17 -18 11 -25 Z"
                    fill="${armor}" stroke="${light}" stroke-width="1.2"/>
                <circle cx="16" cy="-26" r="3.6" fill="#8a8580" stroke="${dark}" stroke-width="1"/>
                <path d="M -16 6 L -16 -2 L -10 -2" fill="none" stroke="${fill}" stroke-width="2.2"/>
            `;
        } else if (isDove) {
            figure = `
                <path d="M -5 1 Q -24 -20 -23 -5 Q -18 10 -4 9 Z"
                    fill="#eee7d8" stroke="${dark}" stroke-width="1.5"/>
                <path d="M 1 1 Q 18 -17 21 -5 Q 18 10 3 9 Z"
                    fill="#fff5df" stroke="${dark}" stroke-width="1.5"/>
                <ellipse cx="0" cy="5" rx="12" ry="7"
                    fill="#e8e3d8" stroke="${dark}" stroke-width="1.5"/>
                <path d="M 7 0 Q 10 -12 17 -10 L 20 -4 L 14 1"
                    fill="#e8e3d8" stroke="${dark}" stroke-width="1.3"/>
                <path d="M 18 -5 L 26 -2 L 18 1 Z" fill="#e0a348"/>
                <circle cx="17" cy="-7" r="1.5" fill="#151515"/>
                <path d="M -5 11 L -8 16 M 3 11 L 5 16"
                    stroke="#c58f55" stroke-width="2"/>
            `;
        } else if (isHare) {
            figure = `
                <ellipse cx="-1" cy="5" rx="12" ry="8"
                    fill="#a88d6d" stroke="${dark}" stroke-width="1.4"/>
                <path d="M 3 1 Q 2 -16 8 -22 Q 13 -25 12 -5 L 10 2 Z"
                    fill="#c6a889" stroke="${dark}" stroke-width="1.4"/>
                <path d="M 12 0 Q 14 -16 20 -17 Q 24 -14 17 2 Z"
                    fill="#d2b292" stroke="${dark}" stroke-width="1.4"/>
                <circle cx="12" cy="0" r="1.5" fill="#171414"/>
                <path d="M -10 8 L -15 15 M -1 11 L -3 17 M 7 8 L 12 14"
                    stroke="${dark}" stroke-width="3" stroke-linecap="round"/>
            `;
        } else if (isMounted) {
            const mountedWeapon = isArcher
                ? `<path d="M 12 -17 Q 27 -3 12 13"
                       fill="none" stroke="#f4d6a5" stroke-width="2.4"/>
                   ${bowMarkup(12, -17, 13, 11, draw, light)}`
                : wrapWeapon(`<path d="M 10 -11 L 21 -25 M 17 -24 L 24 -19"
                       fill="none" stroke="#e9ddc9" stroke-width="3"
                       stroke-linecap="round"/>`, 10, -11);

            figure = `
                <path d="M -17 1 Q -19 -9 -8 -9 L 6 -5
                    Q 16 -8 20 -3 L 19 5 L 9 10
                    L -13 9 Z"
                    fill="#77563e" stroke="${dark}" stroke-width="1.7"/>
                <path d="M 9 -5 Q 16 -13 22 -17 L 28 -13
                    L 21 -5 L 14 0"
                    fill="#987252" stroke="${dark}" stroke-width="1.5"/>
                <path d="M 20 -16 L 24 -25 L 28 -19
                    M 22 -14 L 30 -22"
                    fill="none" stroke="${dark}" stroke-width="2"/>
                <path d="M -12 7 L -15 19 M -4 8 L -5 19
                    M 8 7 L 11 19 M 16 4 L 20 17"
                    fill="none" stroke="${dark}" stroke-width="3.2"
                    stroke-linecap="round"/>
                <path d="M -8 -6 Q 0 -12 9 -5 L 8 5 L -7 5 Z"
                    fill="${armor}" stroke="${light}" stroke-width="1.4"/>
                <path d="M -2 -16 Q 0 -26 9 -20 L 13 -13 L 4 -9 Z"
                    fill="#d8ae87" stroke="${dark}" stroke-width="1.3"/>
                <path d="M -4 -19 Q 3 -29 13 -20 L 12 -15 L -3 -14 Z"
                    fill="${dark}" stroke="${light}" stroke-width="1.1"/>
                <path d="M 5 -5 L 11 4 L 15 0"
                    stroke="${light}" stroke-width="2.2" fill="none"/>
                ${mountedWeapon}
            `;
        } else {
            const headgear = isMage
                ? `
                    <path d="M -10 -16 L 1 -37 L 13 -15 Z"
                        fill="#292443" stroke="${light}" stroke-width="1.5"/>
                    <path d="M -12 -15 Q 1 -20 15 -14 L 14 -10 L -12 -10 Z"
                        fill="#51426e" stroke="${light}" stroke-width="1.2"/>
                  `
                : isJudas
                    ? `
                        <path d="M -11 -13 Q -9 -29 3 -29
                            Q 16 -25 12 -10 L 8 -7 L -11 -8 Z"
                            fill="#25252b" stroke="${light}" stroke-width="1.4"/>
                        <path d="M -8 -16 Q 0 -21 9 -15"
                            fill="none" stroke="#997a58" stroke-width="1.2"/>
                      `
                    : `
                        <path d="M -10 -16 Q -9 -26 1 -27
                            Q 12 -26 12 -15 L 10 -11 L -10 -11 Z"
                            fill="${dark}" stroke="${light}" stroke-width="1.4"/>
                        <path d="M -9 -16 L 11 -16"
                            stroke="${light}" stroke-width="1.5"/>
                        <path d="M -3 -21 L 3 -21"
                            stroke="#e6d5bd" stroke-width="1.3"/>
                      `;

            const shield = hasShield
                ? `
                    <path d="M -12 -2 L -23 1 L -22 14
                        Q -17 22 -8 16 L -7 2 Z"
                        fill="${isHeavy ? '#a4a8aa' : dark}"
                        stroke="${light}" stroke-width="1.8"/>
                    <path d="M -19 3 L -12 7 L -17 15"
                        fill="none" stroke="${isHeavy ? '#e1c48b' : light}"
                        stroke-width="1.4"/>
                    ${hasSpikes
                        ? `<path d="M -21 2 L -25 -3 L -18 0
                                  M -9 3 L -6 -3 L -7 5"
                               fill="${light}" stroke="${dark}" stroke-width="1"/>`
                        : ''}
                  `
                : '';

            const weapon = isMage || isHealer || isJudas
                ? `
                    <path d="M 13 -22 L 14 19"
                        stroke="#9e7042" stroke-width="3.3"
                        stroke-linecap="round"/>
                    <path d="M 10 -21 Q 14 -29 18 -21 Q 14 -14 10 -21 Z"
                        fill="${isHealer ? '#85d8a1' : '#e8b967'}"
                        stroke="#fff0bd" stroke-width="1.3"/>
                    ${isHealer
                        ? `<path d="M 14 -23 L 14 -17 M 11 -20 L 17 -20"
                               stroke="#fff7df" stroke-width="1.8"/>`
                        : ''}
                  `
                : isArcher
                    ? `
                        <path d="M 14 -16 Q 29 -2 14 17"
                            fill="none" stroke="#d7ae75" stroke-width="2.7"/>
                        ${bowMarkup(14, -16, 17, 13, draw, light)}
                      `
                    : isMace
                        ? `
                            <path d="M 12 -5 L 22 -25"
                                stroke="#bc9868" stroke-width="3.2"
                                stroke-linecap="round"/>
                            <path d="M 19 -29 L 29 -26 L 25 -17
                                L 17 -19 Z"
                                fill="#999da1" stroke="#e0d7c7"
                                stroke-width="1.5"/>
                            <path d="M 21 -27 L 26 -20"
                                stroke="#5d6064" stroke-width="1.5"/>
                          `
                        : `
                            <path d="M 11 -6 L 24 -27"
                                stroke="#dcc9a4" stroke-width="2.8"
                                stroke-linecap="round"/>
                            <path d="M 21 -27 L 27 -31"
                                stroke="#f5e6bf" stroke-width="1.7"/>
                            <path d="M 8 -8 L 14 -3"
                                stroke="#80552e" stroke-width="3"/>
                          `;

            const torso = isHeavy
                ? `<path d="M -10 -9 Q 0 -15 10 -9
                         L 13 10 Q 0 17 -13 10 Z"`
                : `<path d="M -8 -9 Q 0 -14 8 -9
                         L 10 10 Q 0 14 -10 10 Z"`;

            figure = `
                <path d="M -5 10 L -8 22 L -3 23
                    L 0 14 L 4 23 L 9 22 L 6 10"
                    fill="${dark}" stroke="${light}" stroke-width="1.1"/>
                <path d="M -9 -9 L -14 -3 L -10 5 L -6 2
                    M 8 -8 L 14 -1 L 11 5 L 7 2"
                    fill="${fill}" stroke="${light}" stroke-width="1.7"
                    stroke-linecap="round"/>
                ${torso}
                    fill="${fill}" stroke="${light}" stroke-width="1.7"/>
                <path d="M -7 -3 L 7 -3 M -6 3 L 6 3"
                    stroke="${armor}" stroke-width="2"/>
                <path d="M -6 10 L 6 10"
                    stroke="#e2bb83" stroke-width="1.5"/>
                <path d="M -2 -12 Q 0 -16 2 -12"
                    fill="none" stroke="#e7d4be" stroke-width="1.1"/>
                <circle cx="0" cy="-17" r="7"
                    fill="#d9ad88" stroke="${dark}" stroke-width="1.3"/>
                <path d="M -5 -18 L -2 -18 M 3 -18 L 5 -18"
                    stroke="#38251f" stroke-width="1.2"/>
                ${headgear}
                ${shield}
                ${isMace ? wrapWeapon(weapon, 12, -5) : wrapWeapon(weapon, 10, -6)}
                ${meleeStyle === 'mace'
                    ? `<ellipse class="g7-weapon-impact" cx="25" cy="19" rx="9" ry="2.6"
                           fill="#d9c7a4" opacity="${meleeImpactOpacity('mace', strike)}"/>`
                    : ''}
            `;
        }

        // Sin barra de vida (dic 2026): la salud no se muestra en el campo.
        const label = type?.name || unit.unitTypeId;
        const title = `${label} · ${player ? 'Atacante' : 'Defensor'}`;
        const swing = Math.max(0, Math.min(1, Number(attackMotion?.swing) || 0));
        const lunge = Number(attackMotion?.lunge) || 0;

        // .g7-unit-body lleva las animaciones CSS (andar, atacar, recibir y
        // morir); el <g> exterior solo la posición. El tajo siempre existe y
        // se muestra con su opacidad.
        return `
            <g
                class="g7-unit-sprite ${
                    player ? 'is-player' : 'is-opponent'
                }"
                transform="translate(${x + facing * lunge} ${y})${scale !== 1 ? ` scale(${scale})` : ''}"
            >
                <title>${escapeHtml(title)}</title>

                <ellipse class="g7-unit-shadow" cx="0" cy="19" rx="17" ry="3.5"
                    fill="#000" fill-opacity=".52"/>

                <g class="g7-unit-body">
                    <g transform="scale(${facing} 1.08)">
                        ${figure}

                        <path
                            class="g7-melee-swing"
                            d="${SWING_PATHS[meleeStyle] || SWING_PATHS.default}"
                            fill="none"
                            stroke="#fff0b5"
                            stroke-width="3"
                            stroke-linecap="round"
                            opacity="${swing}"
                            filter="url(#g7ProjectileGlow)"/>
                    </g>
                </g>
            </g>
        `;
    }

    const G7_UNIT_SHORT_NAMES = Object.freeze({
        warrior: 'Guerrero',
        archer: 'Arquero',
        squire: 'Escudero',
        shield_archer: 'ACE',
        spiked_squire: 'ECC',
        heavy_squire: 'EP',
        hare: 'Liebre',
        unshielded_warrior: 'GSE',
        mace_warrior: 'GCM',
        mage: 'Mago',
        healer: 'Curandero',
        horse_warrior: 'GCC',
        horse_archer: 'ACC',
        dove: 'Paloma',
        judas: 'Judas',
        illusionist_warrior: 'GAA',
        illusionist_dove: 'PAGC',
        golem: 'Golem',
        catapult: 'Catapulta',
        machine_gunner: 'Ametrallador',
        dove_trainer: 'Instructor',
        falcon: 'Halcón',
        slinger: 'Hondero',
        standard_bearer: 'Abanderado',
        trapper: 'Trampero',
        battering_ram: 'Ariete',
        swordsman: 'Espadachín',
        dizzy_horse: 'Caballo'
    });

    function getUnitShortName(unit) {
        if (!unit) return '';
        return G7_UNIT_SHORT_NAMES[unit.id] || unit.name || '';
    }

    /*
     * Cada perfil tiene una silueta y equipamiento propios.
     * Se utiliza appearance.profileId, no el identificador de
     * combate, para representar correctamente los disfraces.
     */

    function renderUnitPortrait(unit) {
        const profileId =
            unit?.appearance?.profileId ||
            unit?.id ||
            'warrior';

        const figures = {

            warrior: `
                <ellipse cx="24" cy="45" rx="12" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M18 22 L14 34 L17 43
                         M30 22 L34 34 L31 43"
                    fill="none" stroke="#48382c"
                    stroke-width="4" stroke-linecap="round"/>
                <path d="M16 19 Q24 14 32 19
                         L33 33 Q24 38 15 33 Z"
                    fill="#9c754c" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="11.5" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.4"/>
                <path d="M17 11 Q18 2 24 3 Q31 2 32 11
                         L29 16 L19 16 Z"
                    fill="#91999d" stroke="#38251a" stroke-width="1.5"/>
                <path d="M21 5 L24 1 L27 5"
                    fill="none" stroke="#b65c42" stroke-width="2"/>
                <path d="M8 22 L16 24 L16 37
                         L10 40 L6 35 Z"
                    fill="#527e96" stroke="#38251a" stroke-width="1.5"/>
                <path d="M36 22 L42 5"
                    stroke="#ddd3bd" stroke-width="2.5"
                    stroke-linecap="round"/>
                <path d="M39 7 L44 2"
                    stroke="#765536" stroke-width="2"/>
            `,

            archer: `
                <ellipse cx="24" cy="45" rx="11" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M19 24 L18 37 L15 44
                         M29 24 L31 37 L33 44"
                    fill="none" stroke="#49352a"
                    stroke-width="2.8" stroke-linecap="round"/>
                <path d="M17 20 Q24 16 31 20
                         L31 34 L17 34 Z"
                    fill="#527d5b" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="12" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M17 12 Q18 3 24 4 Q31 3 32 12
                         L30 17 L18 17 Z"
                    fill="#46684d" stroke="#38251a" stroke-width="1.3"/>
                <path d="M8 6 Q0 23 10 39
                         Q17 23 8 6"
                    fill="none" stroke="#cda568" stroke-width="2"/>
                <path d="M8 7 L8 39"
                    stroke="#ead5a9" stroke-width=".8"/>
                <path d="M34 14 L41 5 L39 30"
                    fill="none" stroke="#765536" stroke-width="1.6"/>
                <path d="M36 19 L43 19"
                    stroke="#d3bd8f" stroke-width="1.5"/>
            `,

            squire: `
                <ellipse cx="24" cy="45" rx="13" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M18 24 L16 36 L14 44
                         M29 24 L32 36 L34 44"
                    fill="none" stroke="#49352a"
                    stroke-width="3.5" stroke-linecap="round"/>
                <path d="M16 18 Q24 14 32 18
                         L33 34 Q24 37 15 34 Z"
                    fill="#8d9698" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="11" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.4"/>
                <path d="M17 9 Q24 1 31 9 L30 15
                         L18 15 Z"
                    fill="#a4aaad" stroke="#38251a" stroke-width="1.4"/>
                <path d="M6 17 Q13 18 17 22
                         L16 39 Q10 42 5 36 Z"
                    fill="#447d9b" stroke="#38251a" stroke-width="1.8"/>
                <path d="M10 21 L10 36 M6 29 L16 29"
                    stroke="#e4ca91" stroke-width="1.4"/>
            `,

            shield_archer: `
                <ellipse cx="24" cy="45" rx="12" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M17 23 L16 36 L14 44
                         M29 23 L31 36 L34 44"
                    fill="none" stroke="#49352a"
                    stroke-width="3" stroke-linecap="round"/>
                <path d="M17 19 Q24 15 31 19
                         L32 34 L16 34 Z"
                    fill="#4d8060" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="11" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M17 11 Q19 3 24 4 Q30 3 31 11
                         L30 15 L18 15 Z"
                    fill="#416f54" stroke="#38251a" stroke-width="1.3"/>
                <path d="M7 6 Q0 22 9 36
                         Q16 22 7 6"
                    fill="none" stroke="#d2ad71" stroke-width="1.9"/>
                <path d="M34 20 L41 9"
                    stroke="#ad8c5a" stroke-width="1.5"/>
                <path d="M31 22 L38 16 L43 28
                         L36 37 L31 34 Z"
                    fill="#57879d" stroke="#38251a" stroke-width="1.6"/>
                <path d="M36 21 L38 32"
                    stroke="#e3c88e" stroke-width="1.2"/>
            `,

            spiked_squire: `
                <ellipse cx="24" cy="45" rx="13" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M17 25 L15 37 L13 44
                         M30 25 L32 37 L35 44"
                    fill="none" stroke="#49352a"
                    stroke-width="3.6" stroke-linecap="round"/>
                <path d="M14 18 Q24 13 34 18
                         L34 35 Q24 39 14 35 Z"
                    fill="#727f89" stroke="#38251a" stroke-width="1.7"/>
                <circle cx="24" cy="11" r="5.3"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.4"/>
                <path d="M17 9 L21 3 L24 7 L28 2 L32 10
                         L29 15 L19 15 Z"
                    fill="#969fa2" stroke="#38251a" stroke-width="1.2"/>
                <path d="M7 20 L15 22 L16 35
                         L10 39 L5 34 Z"
                    fill="#5b7688" stroke="#38251a" stroke-width="1.5"/>
                <path d="M5 22 L2 17 L8 19
                         M12 22 L16 17 L17 24
                         M6 34 L2 39 L9 38
                         M14 33 L18 37 L14 41"
                    fill="#d8ae6d" stroke="#654a2e" stroke-width="1.2"/>
            `,

            heavy_squire: `
                <ellipse cx="24" cy="45" rx="15" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M15 27 L14 40 L11 44
                         M33 27 L34 40 L37 44"
                    fill="none" stroke="#49352a"
                    stroke-width="5" stroke-linecap="round"/>
                <path d="M11 17 Q24 10 37 17
                         L38 35 Q24 41 10 35 Z"
                    fill="#92999c" stroke="#38251a" stroke-width="2"/>
                <circle cx="24" cy="11" r="6"
                    fill="#c6c7bd" stroke="#38251a" stroke-width="1.7"/>
                <path d="M15 9 L19 3 L24 6 L29 2 L34 10
                         L31 16 L17 16 Z"
                    fill="#737e87" stroke="#38251a" stroke-width="1.6"/>
                <path d="M5 18 L17 18 L18 39
                         L10 41 L5 34 Z"
                    fill="#54768e" stroke="#38251a" stroke-width="1.8"/>
                <path d="M9 22 L14 36 M6 29 L16 29"
                    stroke="#dfc18d" stroke-width="1.5"/>
                <path d="M19 21 L29 21 L24 31 Z"
                    fill="#d0b57e" stroke="#49352a" stroke-width="1"/>
            `,

            hare: `
                <ellipse cx="24" cy="44" rx="12" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M11 26 Q8 18 17 17
                         Q22 17 27 23 Q36 20 38 29
                         Q36 38 23 37 Q12 36 11 26 Z"
                    fill="#cba174" stroke="#49352a" stroke-width="1.5"/>
                <path d="M15 19 Q4 1 11 2
                         Q18 4 19 21
                         M21 18 Q17 0 24 3
                         Q29 6 25 22"
                    fill="#d5aa7d" stroke="#49352a" stroke-width="1.6"/>
                <path d="M11 29 Q3 30 5 36"
                    fill="none" stroke="#49352a" stroke-width="2.2"/>
                <circle cx="31" cy="26" r="1.6" fill="#38251a"/>
                <path d="M15 34 L10 42 M25 36 L28 43
                         M34 32 L41 36"
                    fill="none" stroke="#49352a" stroke-width="2.4"
                    stroke-linecap="round"/>
            `,

            unshielded_warrior: `
                <ellipse cx="24" cy="45" rx="10" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M20 24 L18 37 L15 44
                         M28 24 L30 37 L33 44"
                    fill="none" stroke="#49352a"
                    stroke-width="2.8" stroke-linecap="round"/>
                <path d="M18 18 Q24 15 30 18
                         L31 34 L17 34 Z"
                    fill="#a77c51" stroke="#38251a" stroke-width="1.4"/>
                <circle cx="24" cy="11" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M17 10 L20 4 L24 7 L29 3 L32 11
                         L29 15 L19 15 Z"
                    fill="#8b969d" stroke="#38251a" stroke-width="1.3"/>
                <path d="M33 25 L41 5"
                    stroke="#d3d4cf" stroke-width="2.5"
                    stroke-linecap="round"/>
                <path d="M39 8 L44 2"
                    stroke="#9e794e" stroke-width="1.8"/>
                <path d="M18 23 L12 28"
                    stroke="#e0bd88" stroke-width="2"/>
            `,

            mace_warrior: `
                <ellipse cx="24" cy="45" rx="11" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M18 24 L17 38 L14 44
                         M30 24 L31 38 L34 44"
                    fill="none" stroke="#49352a"
                    stroke-width="3" stroke-linecap="round"/>
                <path d="M16 18 Q24 13 32 18
                         L33 34 Q24 38 15 34 Z"
                    fill="#876d55" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="11" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M17 9 L21 3 L24 6 L29 3 L32 10
                         L29 15 L19 15 Z"
                    fill="#92999c" stroke="#38251a" stroke-width="1.4"/>
                <path d="M35 24 L41 9"
                    stroke="#805d39" stroke-width="2.8"
                    stroke-linecap="round"/>
                <circle cx="42" cy="6" r="4.3"
                    fill="#929a9e" stroke="#38251a" stroke-width="1.5"/>
                <path d="M40 2 L44 10 M38 6 L46 6"
                    stroke="#d5d5d0" stroke-width="1"/>
            `,

            mage: `
                <path d="M16 21 Q24 16 32 21
                         L35 44 L13 44 Z"
                    fill="#62568b" stroke="#38251a" stroke-width="1.5"/>
                <circle cx="24" cy="14" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M13 13 L24 0 L35 13 Z"
                    fill="#51456f" stroke="#38251a" stroke-width="1.6"/>
                <path d="M17 12 L31 12"
                    stroke="#d9b875" stroke-width="1.4"/>
                <path d="M37 13 L37 43"
                    stroke="#89633f" stroke-width="2.4"/>
                <path d="M32 13 L42 13"
                    stroke="#e6c77e" stroke-width="2"/>
                <path d="M37 5 L40 10 L45 12 L40 15
                         L37 20 L34 15 L29 12 L34 10 Z"
                    fill="#f3d16f" stroke="#80552e" stroke-width=".9"/>
                <path d="M21 27 L27 27 L24 34 Z"
                    fill="#e1c47f"/>
            `,

            healer: `
                <path d="M16 21 Q24 17 32 21
                         L35 44 L13 44 Z"
                    fill="#e7e1d2" stroke="#49352a" stroke-width="1.5"/>
                <circle cx="24" cy="13" r="5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.3"/>
                <path d="M17 10 Q24 2 31 10
                         L30 15 L18 15 Z"
                    fill="#e5e4d9" stroke="#49352a" stroke-width="1.2"/>
                <path d="M37 11 L37 43"
                    stroke="#8d6840" stroke-width="2.4"/>
                <path d="M32 17 L42 17 M37 11 L37 23"
                    stroke="#d9bc7e" stroke-width="2.5"/>
                <path d="M20 25 L28 25 L28 34 L20 34 Z"
                    fill="#a34e43"/>
                <path d="M24 24 L24 35"
                    stroke="#fff4e6" stroke-width="1.8"/>
            `,

            horse_warrior: `
                <ellipse cx="24" cy="45" rx="20" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M4 28 Q9 18 26 23
                         Q36 24 39 33 L35 39
                         L12 39 L6 35 Z"
                    fill="#9a6844" stroke="#49352a" stroke-width="1.5"/>
                <path d="M33 26 L37 14 L44 17
                         L41 31 L36 32 Z"
                    fill="#9a6844" stroke="#49352a" stroke-width="1.5"/>
                <path d="M12 37 L10 44 M22 38 L23 44
                         M32 37 L35 44"
                    stroke="#49352a" stroke-width="2.6"
                    stroke-linecap="round"/>
                <path d="M19 18 Q24 14 30 18
                         L32 29 L17 29 Z"
                    fill="#b77e4b" stroke="#49352a" stroke-width="1.4"/>
                <circle cx="24" cy="11" r="4.5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.2"/>
                <path d="M19 10 L22 4 L25 7 L30 5 L30 14
                         L20 14 Z"
                    fill="#a3a9a9" stroke="#38251a" stroke-width="1.1"/>
                <path d="M30 19 L42 4"
                    stroke="#ddd0ae" stroke-width="2"/>
                <path d="M39 7 L44 2"
                    stroke="#8b633d" stroke-width="1.6"/>
            `,

            horse_archer: `
                <ellipse cx="24" cy="45" rx="20" ry="2"
                    fill="#38251a" opacity=".2"/>
                <path d="M4 28 Q9 18 26 23
                         Q36 24 39 33 L35 39
                         L12 39 L6 35 Z"
                    fill="#a07a4d" stroke="#49352a" stroke-width="1.5"/>
                <path d="M33 26 L37 14 L44 17
                         L41 31 L36 32 Z"
                    fill="#a07a4d" stroke="#49352a" stroke-width="1.5"/>
                <path d="M12 37 L10 44 M22 38 L23 44
                         M32 37 L35 44"
                    stroke="#49352a" stroke-width="2.6"
                    stroke-linecap="round"/>
                <path d="M19 18 Q24 14 30 18
                         L32 29 L17 29 Z"
                    fill="#638268" stroke="#49352a" stroke-width="1.4"/>
                <circle cx="24" cy="11" r="4.5"
                    fill="#edc49a" stroke="#49352a" stroke-width="1.2"/>
                <path d="M18 10 Q24 3 31 10
                         L29 14 L20 14 Z"
                    fill="#547d63" stroke="#38251a" stroke-width="1.1"/>
                <path d="M41 6 Q32 17 41 30"
                    fill="none" stroke="#e2bf7f" stroke-width="2"/>
                <path d="M36 19 L45 19"
                    stroke="#e2bf7f" stroke-width="1.5"/>
            `,

            dove: `
                <ellipse cx="24" cy="44" rx="12" ry="2"
                    fill="#38251a" opacity=".18"/>
                <path d="M8 25 Q2 9 18 18
                         Q23 8 29 17 Q40 12 43 23
                         Q37 31 26 33 Q17 34 8 25 Z"
                    fill="#e8e8df" stroke="#606b70" stroke-width="1.4"/>
                <path d="M19 23 Q7 9 5 17
                         Q9 27 21 29"
                    fill="#cbd6db" stroke="#606b70" stroke-width="1.3"/>
                <path d="M28 20 L43 18 L35 25"
                    fill="#d5a35b" stroke="#735034" stroke-width="1"/>
                <circle cx="34" cy="19" r="1.2" fill="#26353b"/>
                <path d="M19 32 L16 39 M26 32 L28 39"
                    stroke="#9a7043" stroke-width="1.5"/>
            `,

            judas: `
                <path d="M13 17 Q15 2 25 4 Q36 3 36 17
                         L34 25 L38 43 L11 43 L15 25 Z"
                    fill="#62505f" stroke="#38251a" stroke-width="1.6"/>
                <path d="M16 17 Q18 6 25 7 Q33 7 34 17
                         L31 22 L18 22 Z"
                    fill="#302b37" stroke="#38251a" stroke-width="1.3"/>
                <ellipse cx="25" cy="17" rx="5" ry="4"
                    fill="#d0aa83"/>
                <path d="M18 19 L22 20 M28 20 L32 19"
                    stroke="#302b37" stroke-width="1.5"/>
                <path d="M36 17 L42 40"
                    stroke="#896541" stroke-width="2.3"/>
                <path d="M38 9 L42 4"
                    stroke="#d4c3a2" stroke-width="1.8"/>
                <path d="M22 27 L28 27 L25 34 Z"
                    fill="#a84a40"/>
            `
        };

        figures.golem = `
                <ellipse cx="24" cy="45" rx="13" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M12 16 Q23 5 36 14 L39 30 L35 42 L13 42 L9 28 Z"
                    fill="#7b766e" stroke="#3a3632" stroke-width="1.8"/>
                <path d="M17 12 Q24 5 31 11 L30 19 L18 19 Z"
                    fill="#8e887e" stroke="#3a3632" stroke-width="1.4"/>
                <circle cx="21" cy="14" r="1.6" fill="#ffe7b0"/>
                <circle cx="27" cy="14" r="1.6" fill="#ffe7b0"/>
                <path d="M16 25 L22 30 L18 37 M30 22 L33 31 L29 37"
                    fill="none" stroke="#b9732f" stroke-width="1.8"
                    stroke-linecap="round"/>`;
        figures.catapult = `
                <ellipse cx="24" cy="45" rx="15" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M8 38 L40 38 L37 31 L11 31 Z"
                    fill="#86603a" stroke="#3a2818" stroke-width="1.5"/>
                <circle cx="13" cy="41" r="4" fill="#5b3d22" stroke="#3a2818" stroke-width="1.2"/>
                <circle cx="35" cy="41" r="4" fill="#5b3d22" stroke="#3a2818" stroke-width="1.2"/>
                <path d="M19 31 L24 20 L29 31" fill="none" stroke="#9c7447" stroke-width="2.6"/>
                <path d="M11 30 L36 9" stroke="#b08657" stroke-width="3" stroke-linecap="round"/>
                <circle cx="37" cy="8" r="4" fill="#8f8a84" stroke="#3a3632" stroke-width="1.2"/>`;

        figures.machine_gunner = `
                <ellipse cx="24" cy="45" rx="12" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M15 22 L13 43 M31 22 L33 43" stroke="#38251a" stroke-width="3"/>
                <path d="M14 18 Q24 12 34 18 L33 34 L15 34 Z"
                    fill="#566447" stroke="#2c3324" stroke-width="1.6"/>
                <path d="M15 19 L33 33" stroke="#c9a24a" stroke-width="2.6" stroke-dasharray="2 1.4"/>
                <circle cx="24" cy="12" r="6" fill="#d0aa83" stroke="#38251a" stroke-width="1.2"/>
                <path d="M16 12 Q17 3 24 3 Q32 3 32 12 Z" fill="#4c5a3a" stroke="#2c3324" stroke-width="1.2"/>
                <path d="M18 27 L44 23 L44 27 L19 31 Z" fill="#3a3d42" stroke="#1f2124" stroke-width="1.2"/>
                <rect x="24" y="29" width="5" height="6" rx="1" fill="#5b4a2e"/>`;
        figures.dove_trainer = `
                <ellipse cx="24" cy="45" rx="12" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M18 30 L16 43 M29 30 L31 43" stroke="#38251a" stroke-width="3"/>
                <rect x="5" y="20" width="8" height="11" rx="2" fill="none" stroke="#8a6a3c" stroke-width="1.5"/>
                <path d="M15 19 Q24 14 33 19 L32 32 L16 32 Z"
                    fill="#7a5a8c" stroke="#3a2a44" stroke-width="1.6"/>
                <circle cx="24" cy="12" r="6" fill="#d0aa83" stroke="#38251a" stroke-width="1.2"/>
                <path d="M17 11 Q18 4 25 5 Q31 6 31 11 Z" fill="#4a3a5c"/>
                <path d="M30 9 L37 10" stroke="#4a3a5c" stroke-width="2" stroke-linecap="round"/>
                <path d="M31 22 L41 17" stroke="#7a5a8c" stroke-width="3.4" stroke-linecap="round"/>
                <ellipse cx="42" cy="13" rx="5" ry="3.5" fill="#efe9dc" stroke="#38251a" stroke-width="1"/>
                <path d="M46 13 L48 14 L46 15 Z" fill="#e0a348"/>`;

        figures.falcon = `
                <ellipse cx="24" cy="45" rx="10" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M3 18 Q14 6 21 19 Q30 4 45 13 Q35 22 27 26 L20 26 Q11 24 3 18 Z"
                    fill="#8a6a46" stroke="#3a2818" stroke-width="1.5"/>
                <ellipse cx="24" cy="27" rx="6" ry="9" fill="#b08a5c" stroke="#3a2818" stroke-width="1.3"/>
                <circle cx="29" cy="17" r="4.5" fill="#6d5236" stroke="#3a2818" stroke-width="1.2"/>
                <path d="M33 17 L37 19 L33 20 Z" fill="#e8b84a"/>
                <circle cx="30" cy="16" r="1" fill="#151515"/>
                <path d="M22 36 L21 42 M26 36 L28 42" stroke="#e8b84a" stroke-width="1.6" stroke-linecap="round"/>`;
        figures.slinger = `
                <ellipse cx="24" cy="45" rx="12" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M18 30 L16 43 M29 30 L31 43" stroke="#38251a" stroke-width="3"/>
                <path d="M15 19 Q24 14 33 19 L32 32 L16 32 Z"
                    fill="#8b6a45" stroke="#3a2818" stroke-width="1.6"/>
                <circle cx="24" cy="12" r="6" fill="#d0aa83" stroke="#38251a" stroke-width="1.2"/>
                <path d="M17 11 Q18 3 25 4 Q32 4 31 11 L29 9 L26 11 L24 8 L21 11 L19 8 Z" fill="#4a3424"/>
                <path d="M31 21 L36 8" stroke="#8b6a45" stroke-width="3" stroke-linecap="round"/>
                <path d="M36 8 Q42 0 46 7" fill="none" stroke="#6d5236" stroke-width="1.3"/>
                <circle cx="45" cy="7" r="2.4" fill="#8f8a84" stroke="#3a3632" stroke-width="1"/>`;
        figures.standard_bearer = `
                <ellipse cx="24" cy="45" rx="12" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M18 30 L16 43 M29 30 L31 43" stroke="#38251a" stroke-width="3"/>
                <path d="M14 19 Q24 14 33 19 L33 33 L15 33 Z"
                    fill="#e9e2cf" stroke="#3a2818" stroke-width="1.6"/>
                <path d="M24 17 L24 33" stroke="#b03a3a" stroke-width="2.4"/>
                <circle cx="24" cy="12" r="6" fill="#d0aa83" stroke="#38251a" stroke-width="1.2"/>
                <path d="M36 44 L36 2" stroke="#8a6a3c" stroke-width="2.2" stroke-linecap="round"/>
                <path d="M36 3 L47 6 L43 10 L47 14 L36 14 Z" fill="#b03a3a" stroke="#3a2818" stroke-width="1.1"/>
                <circle cx="40" cy="8.5" r="1.8" fill="#ffe08a"/>`;
        figures.trapper = `
                <ellipse cx="24" cy="45" rx="12" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M18 30 L16 43 M29 30 L31 43" stroke="#38251a" stroke-width="3"/>
                <path d="M13 19 Q24 14 34 19 L34 33 L14 33 Z"
                    fill="#4f6b3c" stroke="#2c3324" stroke-width="1.6"/>
                <circle cx="24" cy="12" r="6" fill="#d0aa83" stroke="#38251a" stroke-width="1.2"/>
                <path d="M17 11 Q18 3 25 3 Q32 4 31 11 Z" fill="#7a5a38"/>
                <path d="M17 11 L13 17" stroke="#7a5a38" stroke-width="2.6" stroke-linecap="round"/>
                <circle cx="40" cy="22" r="6.5" fill="none" stroke="#b8a674" stroke-width="1.3"/>
                <path d="M33.5 22 L46.5 22 M40 15.5 L40 28.5 M35.5 17.5 L44.5 26.5 M35.5 26.5 L44.5 17.5"
                    stroke="#b8a674" stroke-width=".9"/>`;
        figures.swordsman = `
                <ellipse cx="24" cy="45" rx="12" ry="2" fill="#38251a" opacity=".22"/>
                <path d="M18 30 L16 43 M29 30 L31 43" stroke="#38251a" stroke-width="3"/>
                <path d="M14 19 Q8 30 11 40 L17 33 Z" fill="#7a3a8c"/>
                <path d="M15 19 Q24 14 33 19 L32 32 L16 32 Z" fill="#d9d2c3" stroke="#3a2818" stroke-width="1.6"/>
                <circle cx="24" cy="12" r="6" fill="#d0aa83" stroke="#38251a" stroke-width="1.2"/>
                <path d="M17 11 Q18 4 25 4 Q31 5 31 11 Z" fill="#3a2a1c"/>
                <path d="M31 22 L44 3" stroke="#c9ced3" stroke-width="2.4" stroke-linecap="round"/>
                <path d="M29 20 L35 25" stroke="#b08a3c" stroke-width="2.2" stroke-linecap="round"/>`;
        figures.dizzy_horse = `
                <ellipse cx="24" cy="45" rx="16" ry="2" fill="#38251a" opacity=".22"/>
                <path d="M10 32 L9 43 M17 33 L17 43 M30 33 L30 43 M37 32 L38 43" stroke="#3a2418" stroke-width="2.6" stroke-linecap="round"/>
                <path d="M6 24 Q8 17 20 18 L34 19 Q40 21 39 30 Q32 35 12 34 Q5 31 6 24 Z" fill="#8a5a36" stroke="#3a2418" stroke-width="1.5"/>
                <path d="M34 19 L39 8 Q46 7 47 13 L41 20 Z" fill="#8a5a36" stroke="#3a2418" stroke-width="1.4"/>
                <circle cx="42" cy="12" r="2.2" fill="#fff" stroke="#3a2418" stroke-width=".7"/>
                <path d="M36 4 l 1 2 l 2.2 .3 l -1.6 1.4 l .4 2.2 l -2 -1.1 l -2 1.1 l .4 -2.2 l -1.6 -1.4 l 2.2 -.3 Z" fill="#e8b84a"/>
                <path d="M6 24 Q1 27 3 34" fill="none" stroke="#3a2418" stroke-width="2.2" stroke-linecap="round"/>`;
        figures.battering_ram = `
                <ellipse cx="24" cy="45" rx="16" ry="2"
                    fill="#38251a" opacity=".22"/>
                <path d="M4 26 L38 26 L38 31 L4 31 Z" fill="#7a5532" stroke="#3a2818" stroke-width="1.4"/>
                <path d="M38 24 L46 26 L46 31 L38 33 Z" fill="#5e6266" stroke="#2a2c30" stroke-width="1.3"/>
                <path d="M6 24 L10 10 L34 10 L38 24 Z" fill="#9c7447" stroke="#3a2818" stroke-width="1.5"/>
                <path d="M10 10 L22 4 L34 10" fill="#b03a3a" stroke="#3a2818" stroke-width="1.2"/>
                <circle cx="12" cy="38" r="5" fill="#5b3d22" stroke="#3a2818" stroke-width="1.3"/>
                <circle cx="32" cy="38" r="5" fill="#5b3d22" stroke="#3a2818" stroke-width="1.3"/>`;

        const figure = figures[profileId] || figures.warrior;

        return `
            <svg
                class="g7-unit-portrait"
                viewBox="0 0 48 48"
                role="presentation"
                aria-hidden="true"
                focusable="false"
            >
                ${figure}
            </svg>
        `;
    }

    return {
        renderUnitSprite,
        renderUnitPortrait,
        setTeamColors,
        teamPalette,
        getUnitShortName,
        escapeHtml,
        getMeleeStyle,
        meleeWeaponTransform,
        meleeImpactOpacity,
        bowGeometry
    };
});
