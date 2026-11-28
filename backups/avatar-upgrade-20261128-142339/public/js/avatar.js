// public/js/avatar.js
// Sistema completo de Monigotes (Avatares SVG personalizables) — Exclusivo para usuarios verificados (REGISTERED+)

(function() {
    'use strict';

    const STORAGE_KEY = 'arcade_user_avatars_v2';
    const listeners = new Set();

    const CATALOG = Object.freeze({
        color: [
            { id: '#ffffff', label: 'Blanco Clásico' },
            { id: '#2ed573', label: 'Verde Neón' },
            { id: '#1e90ff', label: 'Azul Eléctrico' },
            { id: '#f1c40f', label: 'Dorado' },
            { id: '#ff4757', label: 'Rojo Fuego' },
            { id: '#a55eea', label: 'Morado' },
            { id: '#00cec9', label: 'Cian' },
            { id: '#ffa502', label: 'Naranja' },
            { id: '#ff6b81', label: 'Rosa' },
            { id: '#dfe4ea', label: 'Plata' }
        ],
        face: [
            { id: 'smile', label: '😊 Sonrisa' },
            { id: 'sunglasses', label: '😎 Gafas Sol' },
            { id: 'wink', label: '😉 Guiño' },
            { id: 'cool', label: '😏 Serio Pro' },
            { id: 'surprised', label: '😮 Sorpresa' },
            { id: 'stars', label: '🤩 Estrellas' },
            { id: 'mustache', label: '🥸 Bigote' },
            { id: 'tongue', label: '😛 Lengua' },
            { id: 'angry', label: '😠 Competitivo' },
            { id: 'visor', label: '🤖 Visor Cyber' }
        ],
        hat: [
            { id: 'none', label: 'Sin sombrero' },
            { id: 'crown', label: '👑 Corona' },
            { id: 'cap', label: '🧢 Gorra' },
            { id: 'tophat', label: '🎩 Chistera' },
            { id: 'headphones', label: '🎧 Cascos' },
            { id: 'ninja', label: '🥷 Cinta Ninja' },
            { id: 'halo', label: '😇 Aureola' },
            { id: 'horns', label: '😈 Cuernos' },
            { id: 'punk', label: '🎸 Cresta Punk' },
            { id: 'party', label: '🥳 Gorro Fiesta' },
            { id: 'cowboy', label: '🤠 Vaquero' },
            { id: 'astronaut', label: '🧑‍🚀 Casco Espacial' }
        ],
        body: [
            { id: 'classic', label: 'Clásico' },
            { id: 'tie', label: '👔 Corbata' },
            { id: 'cape', label: '🦸 Capa Héroe' },
            { id: 'hoodie', label: '🧥 Sudadera' },
            { id: 'jersey', label: '👕 Camiseta' },
            { id: 'scarf', label: '🧣 Bufanda' },
            { id: 'armor', label: '🛡️ Armadura' },
            { id: 'jetpack', label: '🚀 Jetpack' }
        ],
        item: [
            { id: 'none', label: 'Sin objeto' },
            { id: 'card', label: '🃏 Carta / As' },
            { id: 'trophy', label: '🏆 Trofeo' },
            { id: 'sword', label: '⚔️ Espada' },
            { id: 'wand', label: '🪄 Varita' },
            { id: 'ball', label: '⚽ Balón' },
            { id: 'mic', label: '🎤 Micrófono' },
            { id: 'guitar', label: '🎸 Guitarra' },
            { id: 'drink', label: '🍻 Bebida' },
            { id: 'shield', label: '🛡️ Escudo' }
        ],
        pose: [
            { id: 'stand', label: '🧍 Normal' },
            { id: 'wave', label: '👋 Saludando' },
            { id: 'celebrate', label: '🙌 Celebrando' },
            { id: 'hero', label: '💪 En jarra' },
            { id: 'dance', label: '🕺 Bailando' }
        ],
        bg: [
            { id: 'none', label: 'Transparente' },
            { id: 'neon', label: '🟢 Círculo Neón' },
            { id: 'galaxy', label: '🌌 Galaxia' },
            { id: 'gold', label: '✨ Aura Dorada' },
            { id: 'fire', label: '🔥 Fuego' },
            { id: 'sky', label: '💠 Azul Cielo' }
        ]
    });

    const DEFAULT_CONFIG = Object.freeze({
        color: '#ffffff',
        face: 'smile',
        hat: 'none',
        body: 'classic',
        item: 'none',
        pose: 'stand',
        bg: 'none'
    });

    function normalizeName(name) {
        return String(name || '').trim().toLowerCase();
    }

    function loadAll() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch (_) {
            return {};
        }
    }

    function saveAll(map) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
        } catch (_) {}
    }

    function sanitizeConfig(cfg) {
        const clean = { ...DEFAULT_CONFIG };
        if (!cfg || typeof cfg !== 'object') return clean;
        for (const key of Object.keys(CATALOG)) {
            const allowed = CATALOG[key].map(x => x.id);
            if (typeof cfg[key] === 'string' && allowed.includes(cfg[key])) {
                clean[key] = cfg[key];
            }
        }
        return clean;
    }

    function getConfig(name) {
        const key = normalizeName(name);
        const all = loadAll();
        return sanitizeConfig(all[key]);
    }

    function notifyChange(username, config) {
        listeners.forEach(fn => {
            try { fn(username, config); } catch (_) {}
        });
    }

    function renderSvg(name, size = 36, overrideCfg = null) {
        const cfg = overrideCfg ? sanitizeConfig(overrideCfg) : getConfig(name);
        const c = cfg.color;

        // Fondo
        let bgSvg = '';
        if (cfg.bg === 'neon') bgSvg = `<circle cx="50" cy="50" r="46" fill="rgba(46,213,115,0.16)" stroke="#2ed573" stroke-width="3"/>`;
        else if (cfg.bg === 'galaxy') bgSvg = `<circle cx="50" cy="50" r="46" fill="#1e1b4b" stroke="#a55eea" stroke-width="3"/><circle cx="24" cy="26" r="2" fill="#fff"/><circle cx="76" cy="22" r="1.8" fill="#f1c40f"/><circle cx="78" cy="70" r="2" fill="#00cec9"/>`;
        else if (cfg.bg === 'gold') bgSvg = `<circle cx="50" cy="50" r="46" fill="rgba(241,196,15,0.18)" stroke="#f1c40f" stroke-width="3"/>`;
        else if (cfg.bg === 'fire') bgSvg = `<circle cx="50" cy="50" r="46" fill="rgba(255,71,87,0.2)" stroke="#ff4757" stroke-width="3"/>`;
        else if (cfg.bg === 'sky') bgSvg = `<circle cx="50" cy="50" r="46" fill="rgba(30,144,255,0.18)" stroke="#1e90ff" stroke-width="3"/>`;

        // Capa o Jetpack detrás del cuerpo
        let backBodySvg = '';
        if (cfg.body === 'cape') {
            backBodySvg = `<path d="M44 43 L26 78 L50 72 L74 78 L56 43 Z" fill="#e74c3c" opacity="0.88"/>`;
        } else if (cfg.body === 'jetpack') {
            backBodySvg = `<rect x="37" y="45" width="8" height="18" rx="3" fill="#95a5a6"/><rect x="55" y="45" width="8" height="18" rx="3" fill="#95a5a6"/><polygon points="39,63 43,63 41,72" fill="#ffa502"/><polygon points="57,63 61,63 59,72" fill="#ffa502"/>`;
        }

        // Brazos y piernas según pose
        let armsSvg = `<line x1="30" y1="52" x2="70" y2="52" stroke="${c}" stroke-width="4.5" stroke-linecap="round"/>`;
        let legsSvg = `<line x1="50" y1="68" x2="35" y2="90" stroke="${c}" stroke-width="4.5" stroke-linecap="round"/><line x1="50" y1="68" x2="65" y2="90" stroke="${c}" stroke-width="4.5" stroke-linecap="round"/>`;
        let handX = 72, handY = 52;

        if (cfg.pose === 'wave') {
            armsSvg = `<polyline points="30,56 50,49 68,34" fill="none" stroke="${c}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
            handX = 69; handY = 33;
        } else if (cfg.pose === 'celebrate') {
            armsSvg = `<polyline points="28,33 50,49 72,33" fill="none" stroke="${c}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
            handX = 73; handY = 32;
        } else if (cfg.pose === 'hero') {
            armsSvg = `<polyline points="50,49 33,55 42,64" fill="none" stroke="${c}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><polyline points="50,49 67,55 58,64" fill="none" stroke="${c}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
            handX = 67; handY = 55;
        } else if (cfg.pose === 'dance') {
            armsSvg = `<polyline points="28,40 50,50 72,60" fill="none" stroke="${c}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
            legsSvg = `<polyline points="50,68 34,79 38,91" fill="none" stroke="${c}" stroke-width="4.5" stroke-linecap="round"/><polyline points="50,68 66,78 62,91" fill="none" stroke="${c}" stroke-width="4.5" stroke-linecap="round"/>`;
            handX = 73; handY = 60;
        }

        // Ropa / Torso
        let torsoSvg = `<line x1="50" y1="42" x2="50" y2="68" stroke="${c}" stroke-width="4.5" stroke-linecap="round"/>`;
        if (cfg.body === 'tie') {
            torsoSvg += `<polygon points="50,44 47,50 50,62 53,50" fill="#ff4757"/>`;
        } else if (cfg.body === 'hoodie') {
            torsoSvg = `<rect x="40" y="43" width="20" height="24" rx="6" fill="#3742fa" stroke="${c}" stroke-width="2"/>`;
        } else if (cfg.body === 'jersey') {
            torsoSvg = `<rect x="41" y="43" width="18" height="23" rx="3" fill="#2ed573"/><text x="50" y="59" font-size="11" font-weight="bold" fill="#111" text-anchor="middle">10</text>`;
        } else if (cfg.body === 'scarf') {
            torsoSvg += `<rect x="41" y="41" width="18" height="5" rx="2" fill="#ffa502"/><rect x="52" y="44" width="5" height="13" rx="2" fill="#ffa502"/>`;
        } else if (cfg.body === 'armor') {
            torsoSvg = `<path d="M40 43 H60 L57 66 L50 69 L43 66 Z" fill="#ced6e0" stroke="#747d8c" stroke-width="2"/>`;
        }

        // Cara
        let faceSvg = `<circle cx="45" cy="27" r="2" fill="${c}"/><circle cx="55" cy="27" r="2" fill="${c}"/><path d="M44 33 Q50 38 56 33" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>`;
        if (cfg.face === 'sunglasses') {
            faceSvg = `<rect x="40" y="24" width="9" height="6" rx="1.5" fill="#111" stroke="#00cec9" stroke-width="1.2"/><rect x="51" y="24" width="9" height="6" rx="1.5" fill="#111" stroke="#00cec9" stroke-width="1.2"/><line x1="49" y1="26" x2="51" y2="26" stroke="#00cec9" stroke-width="1.5"/><path d="M45 34 Q50 37 55 34" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`;
        } else if (cfg.face === 'wink') {
            faceSvg = `<circle cx="45" cy="27" r="2" fill="${c}"/><line x1="53" y1="27" x2="58" y2="27" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/><path d="M44 33 Q50 38 56 33" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>`;
        } else if (cfg.face === 'cool') {
            faceSvg = `<circle cx="45" cy="27" r="2" fill="${c}"/><circle cx="55" cy="27" r="2" fill="${c}"/><line x1="45" y1="34" x2="56" y2="33" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>`;
        } else if (cfg.face === 'surprised') {
            faceSvg = `<circle cx="45" cy="26" r="2.2" fill="${c}"/><circle cx="55" cy="26" r="2.2" fill="${c}"/><circle cx="50" cy="34" r="3" fill="none" stroke="${c}" stroke-width="2"/>`;
        } else if (cfg.face === 'stars') {
            faceSvg = `<text x="45" y="29" font-size="7" text-anchor="middle" fill="#f1c40f">★</text><text x="55" y="29" font-size="7" text-anchor="middle" fill="#f1c40f">★</text><path d="M44 33 Q50 39 56 33" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>`;
        } else if (cfg.face === 'mustache') {
            faceSvg = `<circle cx="45" cy="26" r="2" fill="${c}"/><circle cx="55" cy="26" r="2" fill="${c}"/><path d="M43 33 Q47 30 50 33 Q53 30 57 33" fill="none" stroke="#8c5a2b" stroke-width="3" stroke-linecap="round"/>`;
        } else if (cfg.face === 'tongue') {
            faceSvg = `<circle cx="45" cy="26" r="2" fill="${c}"/><circle cx="55" cy="26" r="2" fill="${c}"/><line x1="44" y1="33" x2="56" y2="33" stroke="${c}" stroke-width="2"/><path d="M48 33 V37 A2 2 0 0 0 52 37 V33" fill="#ff6b81"/>`;
        } else if (cfg.face === 'angry') {
            faceSvg = `<line x1="42" y1="24" x2="47" y2="26" stroke="${c}" stroke-width="2"/><line x1="58" y1="24" x2="53" y2="26" stroke="${c}" stroke-width="2"/><circle cx="45" cy="28" r="1.8" fill="${c}"/><circle cx="55" cy="28" r="1.8" fill="${c}"/><path d="M45 36 Q50 32 55 36" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>`;
        } else if (cfg.face === 'visor') {
            faceSvg = `<rect x="39" y="24" width="22" height="6" rx="3" fill="#00cec9"/><line x1="44" y1="34" x2="56" y2="34" stroke="${c}" stroke-width="2"/>`;
        }

        // Sombreros / Pelo
        let hatSvg = '';
        if (cfg.hat === 'crown') {
            hatSvg = `<polygon points="39,17 42,8 47,14 50,7 53,14 58,8 61,17" fill="#f1c40f" stroke="#d4ac0d" stroke-width="1"/>`;
        } else if (cfg.hat === 'cap') {
            hatSvg = `<path d="M38 20 A12 10 0 0 1 62 20 Z" fill="#1e90ff"/><rect x="50" y="18" width="17" height="3.5" rx="1.5" fill="#1e90ff"/>`;
        } else if (cfg.hat === 'tophat') {
            hatSvg = `<rect x="36" y="16" width="28" height="3.5" rx="1.5" fill="#111"/><rect x="41" y="4" width="18" height="13" rx="1.5" fill="#111" stroke="#a55eea" stroke-width="1"/>`;
        } else if (cfg.hat === 'headphones') {
            hatSvg = `<path d="M36 28 A14 14 0 0 1 64 28" fill="none" stroke="#ff4757" stroke-width="3"/><rect x="33" y="23" width="5" height="10" rx="2" fill="#ff4757"/><rect x="62" y="23" width="5" height="10" rx="2" fill="#ff4757"/>`;
        } else if (cfg.hat === 'ninja') {
            hatSvg = `<rect x="37" y="19" width="26" height="4.5" fill="#ff4757"/><polyline points="37,21 29,17 31,24" fill="#ff4757"/>`;
        } else if (cfg.hat === 'halo') {
            hatSvg = `<ellipse cx="50" cy="11" rx="11" ry="3.2" fill="none" stroke="#f1c40f" stroke-width="2.5"/>`;
        } else if (cfg.hat === 'horns') {
            hatSvg = `<path d="M41 18 Q36 9 43 11" fill="#ff4757"/><path d="M59 18 Q64 9 57 11" fill="#ff4757"/>`;
        } else if (cfg.hat === 'punk') {
            hatSvg = `<polygon points="44,17 46,6 49,16 51,5 54,16 56,7 57,17" fill="#2ed573"/>`;
        } else if (cfg.hat === 'party') {
            hatSvg = `<polygon points="42,17 50,3 58,17" fill="#a55eea"/><circle cx="50" cy="3" r="2.5" fill="#f1c40f"/>`;
        } else if (cfg.hat === 'cowboy') {
            hatSvg = `<ellipse cx="50" cy="18" rx="18" ry="3.5" fill="#8c5a2b"/><path d="M41 18 L43 9 L50 12 L57 9 L59 18 Z" fill="#a06a38"/>`;
        } else if (cfg.hat === 'astronaut') {
            hatSvg = `<circle cx="50" cy="29" r="16.5" fill="rgba(116,185,255,0.18)" stroke="#74b9ff" stroke-width="2"/>`;
        }

        // Objeto en mano derecha
        let itemSvg = '';
        if (cfg.item === 'card') {
            itemSvg = `<rect x="${handX}" y="${handY - 12}" width="11" height="15" rx="2" fill="#fff" stroke="#ff4757" stroke-width="1.5"/><text x="${handX + 5.5}" y="${handY - 2}" font-size="8" font-weight="bold" fill="#ff4757" text-anchor="middle">A</text>`;
        } else if (cfg.item === 'trophy') {
            itemSvg = `<path d="M${handX - 4} ${handY - 14} H${handX + 6} L${handX + 3} ${handY - 6} H${handX - 1} Z" fill="#f1c40f"/><rect x="${handX - 2}" y="${handY - 4}" width="6" height="3" fill="#d4ac0d"/>`;
        } else if (cfg.item === 'sword') {
            itemSvg = `<line x1="${handX}" y1="${handY + 3}" x2="${handX + 12}" y2="${handY - 16}" stroke="#dfe6e9" stroke-width="3" stroke-linecap="round"/><line x1="${handX - 2}" y1="${handY - 2}" x2="${handX + 6}" y2="${handY + 2}" stroke="#f1c40f" stroke-width="2.5"/>`;
        } else if (cfg.item === 'wand') {
            itemSvg = `<line x1="${handX}" y1="${handY + 2}" x2="${handX + 11}" y2="${handY - 13}" stroke="#a55eea" stroke-width="2.5"/><text x="${handX + 12}" y="${handY - 12}" font-size="9" fill="#f1c40f">✦</text>`;
        } else if (cfg.item === 'ball') {
            itemSvg = `<circle cx="${handX + 5}" cy="${handY - 2}" r="6" fill="#fff" stroke="#111" stroke-width="1.5"/>`;
        } else if (cfg.item === 'mic') {
            itemSvg = `<line x1="${handX}" y1="${handY + 2}" x2="${handX + 6}" y2="${handY - 8}" stroke="#95a5a6" stroke-width="2.5"/><circle cx="${handX + 7}" cy="${handY - 10}" r="3.5" fill="#2f3542"/>`;
        } else if (cfg.item === 'guitar') {
            itemSvg = `<ellipse cx="${handX - 2}" cy="${handY + 2}" rx="6" ry="4.5" fill="#e67e22"/><line x1="${handX + 2}" y1="${handY}" x2="${handX + 13}" y2="${handY - 10}" stroke="#8c5a2b" stroke-width="2.5"/>`;
        } else if (cfg.item === 'drink') {
            itemSvg = `<rect x="${handX}" y="${handY - 10}" width="8" height="11" rx="1.5" fill="#ffa502" stroke="#fff" stroke-width="1"/>`;
        } else if (cfg.item === 'shield') {
            itemSvg = `<path d="M${handX - 3} ${handY - 10} H${handX + 9} V${handY} L${handX + 3} ${handY + 6} L${handX - 3} ${handY} Z" fill="#1e90ff" stroke="#fff" stroke-width="1.5"/>`;
        }

        return `<svg width="${size}" height="${size}" viewBox="0 0 100 100" style="display:inline-block; vertical-align:middle; flex-shrink:0;" aria-hidden="true">
            ${bgSvg}
            ${backBodySvg}
            ${legsSvg}
            ${torsoSvg}
            ${armsSvg}
            <circle cx="50" cy="29" r="12.5" fill="#1e272e" stroke="${c}" stroke-width="3.5"/>
            ${faceSvg}
            ${hatSvg}
            ${itemSvg}
        </svg>`;
    }

    function canEditAvatar(targetName) {
        if (typeof window.app === 'undefined') return false;
        if (!window.app.isAuthenticatedUser) return false;
        const myName = normalizeName(window.app.myPlayerName);
        const target = normalizeName(targetName || myName);
        if (!myName) return false;
        const rank = typeof window.app.getUserRank === 'function' ? window.app.getUserRank() : { code: 'ANONYMOUS' };
        return myName === target || rank.code === 'ADMIN';
    }

    function openEditor(playerName) {
        const target = normalizeName(playerName || (window.app && window.app.myPlayerName));
        if (!target) return;

        if (!canEditAvatar(target)) {
            if (confirm('🔒 La personalización de Monigotes es exclusiva para usuarios registrados con cuenta verificada.\n\n¿Quieres registrar y proteger tu nombre ahora?')) {
                if (window.app && window.app.auth && typeof window.app.auth.openRegister === 'function') {
                    window.app.auth.openRegister();
                }
            }
            return;
        }

        let modal = document.getElementById('userAvatarEditorModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'userAvatarEditorModal';
            modal.className = 'modal-overlay';
            modal.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,0.86); z-index:100000; display:flex; align-items:center; justify-content:center; padding:12px;';
            document.body.appendChild(modal);
        }

        let draft = getConfig(target);
        let activeTab = 'hat';

        const tabs = [
            { id: 'hat', label: '🎩 Sombrero' },
            { id: 'face', label: '😎 Cara' },
            { id: 'body', label: '🧥 Ropa' },
            { id: 'item', label: '⚔️ Objeto' },
            { id: 'pose', label: '🕺 Pose' },
            { id: 'color', label: '🎨 Color' },
            { id: 'bg', label: '✨ Fondo' }
        ];

        const renderModal = () => {
            const safeTarget = window.escapeHtml ? window.escapeHtml(target) : target;
            const previewSvg = renderSvg(target, 120, draft);

            const tabsHtml = tabs.map(t => `
                <button type="button" data-av-tab="${t.id}" style="width:auto; margin:0; padding:6px 10px; font-size:0.8em; border-radius:8px; border:1px solid ${activeTab === t.id ? '#a55eea' : 'rgba(255,255,255,0.15)'}; background:${activeTab === t.id ? '#8e44ad' : 'rgba(15,23,42,0.8)'}; color:#fff; cursor:pointer;">
                    ${t.label}
                </button>
            `).join('');

            const options = CATALOG[activeTab] || [];
            const optionsHtml = options.map(opt => {
                const selected = draft[activeTab] === opt.id;
                const swatch = activeTab === 'color'
                    ? `<span style="display:inline-block; width:14px; height:14px; border-radius:50%; background:${opt.id}; border:1px solid #111; vertical-align:middle; margin-right:6px;"></span>`
                    : '';
                return `
                    <button type="button" data-av-opt="${opt.id}" style="width:100%; margin:0; padding:9px 10px; font-size:0.85em; text-align:left; border-radius:8px; border:2px solid ${selected ? '#2ed573' : 'rgba(255,255,255,0.12)'}; background:${selected ? 'rgba(46,213,115,0.18)' : 'rgba(30,39,46,0.9)'}; color:#fff; cursor:pointer;">
                        ${swatch}${opt.label}
                    </button>
                `;
            }).join('');

            modal.innerHTML = `
                <div class="card" style="width:100%; max-width:460px; max-height:90vh; overflow-y:auto; background:#1e272e; border:2px solid #8e44ad; text-align:center; padding:18px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                        <h3 style="margin:0; color:#a55eea;">🧑 Personalizar Monigote</h3>
                        <button type="button" id="avCloseBtn" style="width:auto; margin:0; padding:4px 10px; background:#eb4d4b; color:#fff; font-size:0.9em;">✖</button>
                    </div>
                    <div style="font-size:0.85em; color:#cbd5e1; margin-bottom:10px;">Jugador: <strong>${safeTarget}</strong></div>

                    <div style="background:rgba(15,23,42,0.9); border:2px solid #8e44ad; border-radius:16px; padding:12px; display:inline-flex; align-items:center; justify-content:center; margin-bottom:12px;">
                        ${previewSvg}
                    </div>

                    <div style="display:flex; flex-wrap:wrap; gap:6px; justify-content:center; margin-bottom:12px;">
                        ${tabsHtml}
                    </div>

                    <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; max-height:210px; overflow-y:auto; padding:4px; margin-bottom:14px;">
                        ${optionsHtml}
                    </div>

                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        <button type="button" id="avRandomBtn" style="flex:1; margin:0; padding:10px; background:#0984e3; color:#fff; font-size:0.85em;">🎲 Aleatorio</button>
                        <button type="button" id="avResetBtn" style="flex:1; margin:0; padding:10px; background:#57606f; color:#fff; font-size:0.85em;">♻️ Reiniciar</button>
                        <button type="button" id="avSaveBtn" style="flex:1.4; margin:0; padding:10px; background:#2ed573; color:#111; font-weight:bold; font-size:0.9em;">💾 Guardar</button>
                    </div>
                </div>
            `;

            modal.classList.remove('hidden');

            modal.querySelectorAll('[data-av-tab]').forEach(btn => {
                btn.onclick = () => {
                    activeTab = btn.dataset.avTab;
                    renderModal();
                };
            });

            modal.querySelectorAll('[data-av-opt]').forEach(btn => {
                btn.onclick = () => {
                    draft = { ...draft, [activeTab]: btn.dataset.avOpt };
                    renderModal();
                };
            });

            modal.querySelector('#avCloseBtn').onclick = () => modal.classList.add('hidden');
            modal.querySelector('#avResetBtn').onclick = () => {
                draft = { ...DEFAULT_CONFIG };
                renderModal();
            };
            modal.querySelector('#avRandomBtn').onclick = () => {
                const next = {};
                for (const key of Object.keys(CATALOG)) {
                    const list = CATALOG[key];
                    next[key] = list[Math.floor(Math.random() * list.length)].id;
                }
                draft = next;
                renderModal();
            };
            modal.querySelector('#avSaveBtn').onclick = () => {
                const clean = sanitizeConfig(draft);
                const all = loadAll();
                all[target] = clean;
                saveAll(all);
                if (window.socket && window.socket.connected) {
                    window.socket.emit('saveUserAvatar', { username: target, config: clean });
                }
                notifyChange(target, clean);
                modal.classList.add('hidden');
            };
        };

        renderModal();
    }

    function syncFromServer() {
        if (!window.socket) return;
        window.socket.emit('getUserAvatars', (serverMap) => {
            if (!serverMap || typeof serverMap !== 'object') return;
            const local = loadAll();
            let changed = false;
            for (const [user, cfg] of Object.entries(serverMap)) {
                local[normalizeName(user)] = sanitizeConfig(cfg);
                changed = true;
            }
            if (changed) {
                saveAll(local);
                notifyChange('*', null);
            }
        });

        window.socket.on('userAvatarUpdated', (payload) => {
            if (!payload || !payload.username || !payload.config) return;
            const u = normalizeName(payload.username);
            const clean = sanitizeConfig(payload.config);
            const all = loadAll();
            all[u] = clean;
            saveAll(all);
            notifyChange(u, clean);
        });
    }

    window.UserAvatar = {
        CATALOG,
        DEFAULT_CONFIG,
        getConfig,
        canEditAvatar,
        render: renderSvg,
        openEditor,
        onChange: (cb) => {
            if (typeof cb === 'function') listeners.add(cb);
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', syncFromServer);
    } else {
        syncFromServer();
    }
})();
