'use strict';

(function (global) {
    const OPTIONS = {
        hairLength: [
            { value: 'muy_corto', label: 'Muy corto' },
            { value: 'corto', label: 'Corto' },
            { value: 'medio', label: 'Medio' },
            { value: 'largo', label: 'Largo' },
            { value: 'muy_largo', label: 'Muy largo' }
        ],
        hairTexture: [
            { value: 'liso', label: 'Liso' },
            { value: 'ondulado', label: 'Ondulado' },
            { value: 'rizado', label: 'Rizado' },
            { value: 'rastas', label: 'Rastas' }
        ],
        hairColor: [
            { value: 'moreno', label: 'Moreno', main: '#16161a', shade: '#09090b', highlight: '#2e2e36' },
            { value: 'castano_oscuro', label: 'Castaño oscuro', main: '#3d2314', shade: '#241309', highlight: '#593520' },
            { value: 'castano_claro', label: 'Castaño claro', main: '#85532c', shade: '#5e381b', highlight: '#a36b3e' },
            { value: 'rubio_oscuro', label: 'Rubio oscuro', main: '#b88a32', shade: '#8a641c', highlight: '#d4a64a' },
            { value: 'rubio_claro', label: 'Rubio claro', main: '#e8c96b', shade: '#c29f40', highlight: '#f7de8b' },
            { value: 'plateado', label: 'Plateado', main: '#cbd5e1', shade: '#94a3b8', highlight: '#f1f5f9' }
        ],
        beard: [
            { value: 'sin_barba', label: 'Sin barba' },
            { value: 'tres_dias', label: 'Barba dejada (3 días)' },
            { value: 'barba', label: 'Con barba' },
            { value: 'frondosa', label: 'Barba frondosa' }
        ],
        glasses: [
            { value: false, label: 'Sin gafas' },
            { value: true, label: 'Con gafas' }
        ],
        faceShape: [
            { value: 'ovalado', label: 'Ovalado' },
            { value: 'alargado', label: 'Alargado' },
            { value: 'cuadrado', label: 'Cuadrado' },
            { value: 'en_v', label: 'En V' },
            { value: 'redondo', label: 'Redondo' }
        ],
        eyeSize: [
            { value: 'pequeno', label: 'Pequeños', r: 1.35 },
            { value: 'mediano', label: 'Medianos', r: 2.1 },
            { value: 'grande', label: 'Grandes', r: 2.95 }
        ],
        hairStyle: [
            { value: 'normal', label: 'Normal' },
            { value: 'alante', label: 'Hacia adelante' },
            { value: 'atras', label: 'Hacia atrás' },
            { value: 'izquierda', label: 'Hacia lado izquierdo' },
            { value: 'derecha', label: 'Hacia lado derecho' },
            { value: 'librito', label: 'De librito' }
        ]
    };

    const DEFAULTS = {
        hairLength: 'corto',
        hairTexture: 'liso',
        hairColor: 'castano_oscuro',
        beard: 'sin_barba',
        glasses: false,
        faceShape: 'ovalado',
        eyeSize: 'mediano',
        hairStyle: 'normal'
    };

    const escapeSafe = (val) => {
        if (typeof global.escapeHtml === 'function') return global.escapeHtml(val);
        return String(val ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    };

    const UserAvatar = {
        options: OPTIONS,
        defaults: DEFAULTS,
        cache: {},
        listeners: [],
        boundSocketRef: null,
        editorState: null,

        normalize(raw) {
            const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
            const has = (arr, val) => arr.some(item => item.value === val);
            return {
                hairLength: has(OPTIONS.hairLength, src.hairLength) ? src.hairLength : DEFAULTS.hairLength,
                hairTexture: has(OPTIONS.hairTexture, src.hairTexture) ? src.hairTexture : DEFAULTS.hairTexture,
                hairColor: has(OPTIONS.hairColor, src.hairColor) ? src.hairColor : DEFAULTS.hairColor,
                beard: has(OPTIONS.beard, src.beard) ? src.beard : DEFAULTS.beard,
                glasses: Boolean(src.glasses),
                faceShape: has(OPTIONS.faceShape, src.faceShape) ? src.faceShape : DEFAULTS.faceShape,
                eyeSize: has(OPTIONS.eyeSize, src.eyeSize) ? src.eyeSize : DEFAULTS.eyeSize,
                hairStyle: has(OPTIONS.hairStyle, src.hairStyle) ? src.hairStyle : DEFAULTS.hairStyle
            };
        },

        getConfig(name) {
            const key = String(name || '').trim().toLowerCase();
            if (key && this.cache[key]) return this.normalize(this.cache[key]);
            return { ...DEFAULTS };
        },

        hasCustomConfig(name) {
            const key = String(name || '').trim().toLowerCase();
            return Boolean(key && this.cache[key]);
        },

        onChange(fn) {
            if (typeof fn === 'function' && !this.listeners.includes(fn)) {
                this.listeners.push(fn);
            }
        },

        notifyListeners() {
            this.listeners.forEach(fn => {
                try { fn(this.cache); } catch (e) {}
            });
        },

        getSocket() {
            const sock = global.socket || (global.app && global.app.socket) || null;
            if (sock && typeof sock.on === 'function' && this.boundSocketRef !== sock) {
                this.boundSocketRef = sock;
                sock.on('userAvatarsUpdate', (map) => {
                    if (map && typeof map === 'object' && !Array.isArray(map)) {
                        const next = {};
                        Object.keys(map).forEach(k => {
                            next[k.toLowerCase()] = this.normalize(map[k]);
                        });
                        this.cache = next;
                        this.notifyListeners();
                    }
                });
                sock.on('connect', () => {
                    if (typeof sock.emit === 'function') sock.emit('requestUserAvatars');
                });
                if (typeof sock.emit === 'function') {
                    sock.emit('requestUserAvatars');
                }
            }
            return sock;
        },

        bindSocket() {
            return this.getSocket();
        },

        buildSvg(rawConfig, size = 20) {
            const cfg = this.normalize(rawConfig);
            const palette = OPTIONS.hairColor.find(c => c.value === cfg.hairColor) || OPTIONS.hairColor[1];
            const eyeObj = OPTIONS.eyeSize.find(e => e.value === cfg.eyeSize) || OPTIONS.eyeSize[1];
            const eyeR = eyeObj.r;

            const skin = '#f3c69f';
            const skinShade = '#e3ae82';
            const outline = '#1f2937';

            // 1. Pelo trasero (detrás de cabeza/cuello para medio, largo y muy largo)
            let backHair = '';
            const backBottom = cfg.hairLength === 'medio' ? 43 : (cfg.hairLength === 'largo' ? 55 : (cfg.hairLength === 'muy_largo' ? 63 : 0));
            if (backBottom > 0) {
                if (cfg.hairTexture === 'liso') {
                    backHair =
                        '<path d="M 15 24 C 15 12, 49 12, 49 24 L 50 ' + backBottom + ' L 14 ' + backBottom + ' Z" fill="' + palette.shade + '" stroke="' + outline + '" stroke-width="1.1" />' +
                        '<line x1="18" y1="28" x2="17" y2="' + (backBottom - 1) + '" stroke="' + palette.highlight + '" stroke-width="0.9" opacity="0.55" />' +
                        '<line x1="46" y1="28" x2="47" y2="' + (backBottom - 1) + '" stroke="' + palette.highlight + '" stroke-width="0.9" opacity="0.55" />';
                } else if (cfg.hairTexture === 'ondulado') {
                    const midY = Math.round((24 + backBottom) / 2);
                    backHair =
                        '<path d="M 15 24 C 15 12, 49 12, 49 24 Q 53 ' + Math.round((24 + midY) / 2) + ' 49 ' + midY + ' Q 46 ' + Math.round((midY + backBottom) / 2) + ' 51 ' + backBottom + ' L 13 ' + backBottom + ' Q 18 ' + Math.round((midY + backBottom) / 2) + ' 15 ' + midY + ' Q 11 ' + Math.round((24 + midY) / 2) + ' 15 24 Z" fill="' + palette.shade + '" stroke="' + outline + '" stroke-width="1.1" />';
                } else if (cfg.hairTexture === 'rizado') {
                    let puffs = '<path d="M 15 24 C 15 12, 49 12, 49 24 L 49 ' + backBottom + ' L 15 ' + backBottom + ' Z" fill="' + palette.shade + '" />';
                    for (let y = 24; y <= backBottom; y += 6) {
                        puffs += '<circle cx="14.5" cy="' + y + '" r="4.2" fill="' + palette.shade + '" stroke="' + outline + '" stroke-width="0.9" />';
                        puffs += '<circle cx="49.5" cy="' + y + '" r="4.2" fill="' + palette.shade + '" stroke="' + outline + '" stroke-width="0.9" />';
                    }
                    backHair = puffs;
                } else if (cfg.hairTexture === 'rastas') {
                    const xs = [13.5, 16.5, 47.5, 50.5];
                    backHair = xs.map(x =>
                        '<rect x="' + (x - 1.4) + '" y="22" width="2.8" height="' + (backBottom - 20) + '" rx="1.4" fill="' + palette.shade + '" stroke="' + outline + '" stroke-width="0.8" />'
                    ).join('');
                }
            }

            // 2. Hombros y cuello
            const shoulders =
                '<path d="M 15 64 C 15 55, 23 52, 32 52 C 41 52, 49 55, 49 64 Z" fill="#334155" stroke="' + outline + '" stroke-width="1.1" />' +
                '<rect x="27.5" y="45" width="9" height="9" rx="3.5" fill="' + skinShade + '" />';

            // 3. Orejas
            const earXOffset = cfg.faceShape === 'redondo' ? 16 : (cfg.faceShape === 'alargado' ? 18.5 : 17);
            const ears =
                '<circle cx="' + earXOffset + '" cy="33" r="3" fill="' + skinShade + '" stroke="' + outline + '" stroke-width="0.9" />' +
                '<circle cx="' + (64 - earXOffset) + '" cy="33" r="3" fill="' + skinShade + '" stroke="' + outline + '" stroke-width="0.9" />';

            // 4. Tipo de rostro
            let facePath = '';
            let chinY = 49;
            if (cfg.faceShape === 'alargado') {
                chinY = 52;
                facePath = 'M 19.5 23 C 19.5 13.5, 44.5 13.5, 44.5 23 L 44.5 36.5 C 44.5 46.5, 38.5 52, 32 52 C 25.5 52, 19.5 46.5, 19.5 36.5 Z';
            } else if (cfg.faceShape === 'cuadrado') {
                chinY = 48.5;
                facePath = 'M 17.5 23 C 17.5 14, 46.5 14, 46.5 23 L 46.5 40 C 46.5 45.5, 42.5 48.5, 37 48.5 L 27 48.5 C 21.5 48.5, 17.5 45.5, 17.5 40 Z';
            } else if (cfg.faceShape === 'en_v') {
                chinY = 51;
                facePath = 'M 17 23 C 17 14, 47 14, 47 23 L 44.5 34.5 C 42 42, 36.5 48, 32 51 C 27.5 48, 22 42, 19.5 34.5 Z';
            } else if (cfg.faceShape === 'redondo') {
                chinY = 48.5;
                facePath = 'M 16.5 26 C 16.5 15, 47.5 15, 47.5 26 C 47.5 39, 42 48.5, 32 48.5 C 22 48.5, 16.5 39, 16.5 26 Z';
            } else {
                chinY = 49;
                facePath = 'M 18 24 C 18 14, 46 14, 46 24 L 46 34.5 C 46 44, 39 49, 32 49 C 25 49, 18 44, 18 34.5 Z';
            }
            const head = '<path d="' + facePath + '" fill="' + skin + '" stroke="' + outline + '" stroke-width="1.2" />';

            // 5. Barba
            let beardHtml = '';
            const jawLeft = cfg.faceShape === 'alargado' ? 19.8 : (cfg.faceShape === 'redondo' ? 17.2 : 18.2);
            const jawRight = 64 - jawLeft;
            if (cfg.beard === 'tres_dias') {
                beardHtml =
                    '<path d="M ' + jawLeft + ' 34 C ' + jawLeft + ' ' + (chinY - 2) + ', ' + jawRight + ' ' + (chinY - 2) + ', ' + jawRight + ' 34 L ' + (jawRight - 1.5) + ' 39 C ' + (jawRight - 3) + ' ' + chinY + ', ' + (jawLeft + 3) + ' ' + chinY + ', ' + (jawLeft + 1.5) + ' 39 Z" fill="' + palette.shade + '" opacity="0.34" />' +
                    '<path d="M 26.5 39.5 Q 32 37.8 37.5 39.5 Q 32 41 26.5 39.5 Z" fill="' + palette.shade + '" opacity="0.4" />';
            } else if (cfg.beard === 'barba') {
                beardHtml =
                    '<path d="M ' + jawLeft + ' 33.5 C ' + jawLeft + ' ' + (chinY + 1.5) + ', ' + jawRight + ' ' + (chinY + 1.5) + ', ' + jawRight + ' 33.5 L ' + (jawRight - 2.2) + ' 37.5 C ' + (jawRight - 3.5) + ' ' + (chinY - 1.5) + ', ' + (jawLeft + 3.5) + ' ' + (chinY - 1.5) + ', ' + (jawLeft + 2.2) + ' 37.5 Z" fill="' + palette.shade + '" stroke="' + outline + '" stroke-width="0.9" />' +
                    '<path d="M 25.5 39.5 Q 32 37 38.5 39.5 Q 35 42 32 40.8 Q 29 42 25.5 39.5 Z" fill="' + palette.shade + '" />';
            } else if (cfg.beard === 'frondosa') {
                const bushyBottom = Math.min(62, chinY + 6.5);
                beardHtml =
                    '<path d="M ' + (jawLeft - 1.2) + ' 32.5 C ' + (jawLeft - 2.5) + ' ' + bushyBottom + ', ' + (jawRight + 2.5) + ' ' + bushyBottom + ', ' + (jawRight + 1.2) + ' 32.5 L ' + (jawRight - 2.5) + ' 37 C ' + (jawRight - 4) + ' ' + (chinY - 2) + ', ' + (jawLeft + 4) + ' ' + (chinY - 2) + ', ' + (jawLeft + 2.5) + ' 37 Z" fill="' + palette.shade + '" stroke="' + outline + '" stroke-width="1.05" />' +
                    '<path d="M 24.5 39.2 Q 32 36.2 39.5 39.2 Q 35.5 42.8 32 41.2 Q 28.5 42.8 24.5 39.2 Z" fill="' + palette.main + '" />';
            }

            // 6. Boca
            const mouthHtml = cfg.beard === 'frondosa'
                ? ''
                : '<path d="M 28.8 42.5 Q 32 44 35.2 42.5" fill="none" stroke="#7c2d12" stroke-width="1.2" stroke-linecap="round" />';

            // 7. Ojos (EXCLUSIVAMENTE un punto sólido por ojo: sin iris, sin pupilas, sin colores)
            const eyesHtml =
                '<circle cx="26" cy="31.5" r="' + eyeR + '" fill="#111827" />' +
                '<circle cx="38" cy="31.5" r="' + eyeR + '" fill="#111827" />';

            // 8. Gafas
            const glassesHtml = cfg.glasses
                ? '<g stroke="#111827" stroke-width="1.65" fill="rgba(255,255,255,0.14)">' +
                    '<rect x="20.4" y="27.4" width="10.4" height="8" rx="2.1" />' +
                    '<rect x="33.2" y="27.4" width="10.4" height="8" rx="2.1" />' +
                    '<line x1="30.8" y1="31" x2="33.2" y2="31" />' +
                    '<line x1="17.5" y1="30.2" x2="20.4" y2="30.8" />' +
                    '<line x1="43.6" y1="30.8" x2="46.5" y2="30.2" />' +
                  '</g>'
                : '';

            // 9. Pelo superior / flequillo (longitud + textura + peinado)
            const crownTop = cfg.hairLength === 'muy_corto' ? 14.2 : (cfg.hairLength === 'corto' ? 11.5 : 9.8);
            const sidePad = cfg.hairLength === 'muy_corto' ? 0.4 : (cfg.hairLength === 'corto' ? 1.6 : 2.6);
            const leftX = 17.5 - sidePad;
            const rightX = 46.5 + sidePad;

            let frontHairline = 'M ' + leftX + ' 25 C ' + leftX + ' ' + crownTop + ', ' + rightX + ' ' + crownTop + ', ' + rightX + ' 25 ';
            if (cfg.hairStyle === 'alante') {
                frontHairline += 'L 45 26.5 L 40 24.5 L 35 27 L 31 24.5 L 26 27 L 21 24.5 L 18.5 26.5 Z';
            } else if (cfg.hairStyle === 'atras') {
                frontHairline += 'L 45.5 21.5 Q 32 16.5 18.5 21.5 Z';
            } else if (cfg.hairStyle === 'izquierda') {
                frontHairline += 'L 45.5 22.5 Q 39 19 34 21.5 Q 24 25.5 16.5 25.5 Z';
            } else if (cfg.hairStyle === 'derecha') {
                frontHairline += 'L 47.5 25.5 Q 40 25.5 30 21.5 Q 25 19 18.5 22.5 Z';
            } else if (cfg.hairStyle === 'librito') {
                frontHairline += 'L 46.5 27.5 Q 38 25.5 32 19.5 Q 26 25.5 17.5 27.5 Z';
            } else {
                frontHairline += 'L 45.5 23.5 Q 32 19.5 18.5 23.5 Z';
            }

            let frontHair = '<path d="' + frontHairline + '" fill="' + palette.main + '" stroke="' + outline + '" stroke-width="1.15" stroke-linejoin="round" />';

            if (cfg.hairTexture === 'ondulado') {
                frontHair += '<path d="M 21 ' + (crownTop + 5.5) + ' Q 26.5 ' + (crownTop + 3.5) + ' 32 ' + (crownTop + 5.5) + ' Q 37.5 ' + (crownTop + 7.5) + ' 43 ' + (crownTop + 5.5) + '" fill="none" stroke="' + palette.highlight + '" stroke-width="1.2" stroke-linecap="round" />';
            } else if (cfg.hairTexture === 'rizado') {
                const curlXs = [20, 26, 32, 38, 44];
                frontHair += curlXs.map((cx, idx) =>
                    '<circle cx="' + cx + '" cy="' + (crownTop + (idx % 2 === 0 ? 4.2 : 3.2)) + '" r="3.6" fill="' + palette.main + '" stroke="' + outline + '" stroke-width="0.95" />'
                ).join('');
            } else if (cfg.hairTexture === 'rastas') {
                const dreadXs = [21, 26.5, 32, 37.5, 43];
                frontHair += dreadXs.map(dx =>
                    '<line x1="' + dx + '" y1="' + (crownTop + 2.5) + '" x2="' + dx + '" y2="23.5" stroke="' + palette.shade + '" stroke-width="2.1" stroke-linecap="round" />'
                ).join('');
            } else if (cfg.hairStyle === 'atras') {
                frontHair +=
                    '<line x1="25" y1="18.5" x2="26" y2="' + (crownTop + 3.5) + '" stroke="' + palette.highlight + '" stroke-width="1" stroke-linecap="round" />' +
                    '<line x1="32" y1="17.8" x2="32" y2="' + (crownTop + 3) + '" stroke="' + palette.highlight + '" stroke-width="1" stroke-linecap="round" />' +
                    '<line x1="39" y1="18.5" x2="38" y2="' + (crownTop + 3.5) + '" stroke="' + palette.highlight + '" stroke-width="1" stroke-linecap="round" />';
            } else if (cfg.hairStyle === 'librito') {
                frontHair += '<line x1="32" y1="' + (crownTop + 1.5) + '" x2="32" y2="20.2" stroke="' + outline + '" stroke-width="1.2" stroke-linecap="round" />';
            }

            return '<svg width="' + size + '" height="' + size + '" viewBox="10 7 44 45.5" aria-hidden="true" style="display:block;">' +
                backHair + shoulders + ears + head + beardHtml + mouthHtml + eyesHtml + glassesHtml + frontHair +
            '</svg>';
        },

        render(name, size = 34, overrideConfig = null, position = 'right') {
            const cfg = overrideConfig ? this.normalize(overrideConfig) : this.getConfig(name);
            const svg = this.buildSvg(cfg, size);
            const spacingStyle = position === 'left' ? 'margin-right:8px; margin-left:0;' : 'margin-left:6px; margin-right:0;';
            return '<span class="global-user-avatar" title="Monigote de ' + escapeSafe(name) + '" style="display:inline-flex; align-items:center; justify-content:center; width:' + size + 'px; height:' + size + 'px; ' + spacingStyle + ' vertical-align:middle; border-radius:999px; overflow:hidden; background:rgba(255,255,255,0.16); border:1.5px solid rgba(255,255,255,0.35); flex-shrink:0;">' +
                svg +
            '</span>';
        },

        closeEditor() {
            const modal = document.getElementById('globalAvatarEditorModal');
            if (modal) modal.classList.add('hidden');
        },

        ensureEditorModal() {
            let modal = document.getElementById('globalAvatarEditorModal');
            if (modal) return modal;

            modal = document.createElement('div');
            modal.id = 'globalAvatarEditorModal';
            modal.className = 'hidden modal-overlay';
            modal.style.cssText = 'display:flex; align-items:center; justify-content:center; padding:14px; overflow-y:auto; z-index:200000;';
            modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };

            modal.innerHTML =
                '<div class="card" style="width:96%; max-width:440px; max-height:90vh; overflow-y:auto; text-align:left; padding:16px; background:#0f172a; border:2px solid #a855f7; color:#f8fafc;">' +
                    '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">' +
                        '<h3 style="margin:0; color:#e9d5ff; font-size:1.1rem;">🧑 Personalizar Monigote</h3>' +
                        '<button type="button" onclick="window.UserAvatar.closeEditor()" style="background:rgba(255,255,255,0.12); border:1px solid rgba(255,255,255,0.2); color:#fff; border-radius:8px; padding:4px 10px; font-weight:800; cursor:pointer;">✕</button>' +
                    '</div>' +
                    '<div id="globalAvatarEditorBody"></div>' +
                '</div>';

            document.body.appendChild(modal);
            return modal;
        },

        openEditor(playerName) {
            this.getSocket();
            const name = String(playerName || '').trim();
            if (!name) return;
            this.editorState = {
                username: name,
                config: this.getConfig(name)
            };
            const modal = this.ensureEditorModal();
            this.renderEditorBody();
            modal.classList.remove('hidden');
        },

        setEditorField(field, rawValue) {
            if (!this.editorState) return;
            let val = rawValue;
            if (field === 'glasses') {
                val = (rawValue === true || rawValue === 'true');
            }
            this.editorState.config = this.normalize({
                ...this.editorState.config,
                [field]: val
            });
            this.renderEditorBody();
        },

        setEditorStatus(msg, isError = true) {
            const el = document.getElementById('globalAvatarEditorStatus');
            if (!el) return;
            if (!msg) {
                el.textContent = '';
                el.style.display = 'none';
                return;
            }
            el.textContent = msg;
            el.style.display = 'block';
            el.style.background = isError ? 'rgba(239, 68, 68, 0.2)' : 'rgba(34, 197, 94, 0.2)';
            el.style.border = isError ? '1px solid rgba(239, 68, 68, 0.6)' : '1px solid rgba(34, 197, 94, 0.6)';
            el.style.color = isError ? '#fecaca' : '#bbf7d0';
        },

        saveEditor() {
            if (!this.editorState) return;
            const { username, config } = this.editorState;
            const sock = this.getSocket();
            if (!sock || typeof sock.emit !== 'function') {
                this.setEditorStatus('Sin conexión con el servidor.', true);
                return;
            }
            const sessionToken = (global.app && typeof global.app.getSessionToken === 'function')
                ? global.app.getSessionToken()
                : (typeof localStorage !== 'undefined' ? localStorage.getItem('arcade_session_token') : '');
            this.setEditorStatus('Guardando monigote...', false);
            sock.emit('saveUserAvatar', { username, config, sessionToken }, (res) => {
                if (res && res.success) {
                    this.cache[username.toLowerCase()] = this.normalize(config);
                    this.notifyListeners();
                    this.closeEditor();
                } else {
                    this.setEditorStatus((res && res.error) ? res.error : 'No se pudo guardar el monigote.', true);
                }
            });
        },

        renderEditorBody() {
            const body = document.getElementById('globalAvatarEditorBody');
            if (!body || !this.editorState) return;
            const { username, config } = this.editorState;

            const renderSelect = (field, label, items) => {
                const opts = items.map(it =>
                    '<option value="' + escapeSafe(String(it.value)) + '" ' + (String(config[field]) === String(it.value) ? 'selected' : '') + '>' + escapeSafe(it.label) + '</option>'
                ).join('');
                return '<div style="margin-bottom:9px;">' +
                    '<label style="display:block; font-size:0.78rem; color:#cbd5e1; font-weight:700; margin-bottom:3px;">' + escapeSafe(label) + '</label>' +
                    '<select data-field="' + escapeSafe(field) + '" onchange="window.UserAvatar.setEditorField(this.dataset.field, this.value)" style="width:100%; margin:0; padding:7px 9px; border-radius:8px; background:#1e293b; color:#fff; border:1px solid #475569;">' +
                        opts +
                    '</select>' +
                '</div>';
            };

            const colorSwatches = OPTIONS.hairColor.map(c => {
                const active = config.hairColor === c.value;
                return '<button type="button" data-color="' + escapeSafe(c.value) + '" onclick="window.UserAvatar.setEditorField(\'hairColor\', this.dataset.color)" title="' + escapeSafe(c.label) + '" style="display:inline-flex; align-items:center; gap:5px; padding:5px 8px; border-radius:8px; border:2px solid ' + (active ? '#a855f7' : '#334155') + '; background:' + (active ? 'rgba(168,85,247,0.22)' : '#1e293b') + '; color:#f8fafc; font-size:0.74rem; font-weight:700; cursor:pointer; width:auto; margin:0;">' +
                    '<span style="width:12px; height:12px; border-radius:999px; background:' + c.main + '; border:1px solid rgba(255,255,255,0.45); display:inline-block;"></span>' +
                    escapeSafe(c.label) +
                '</button>';
            }).join('');

            body.innerHTML =
                '<div style="display:flex; align-items:center; gap:14px; background:rgba(30,41,59,0.85); border:1px solid rgba(168,85,247,0.4); border-radius:12px; padding:10px 12px; margin-bottom:12px;">' +
                    '<div style="width:92px; height:92px; border-radius:999px; background:rgba(255,255,255,0.12); border:2px solid #a855f7; display:flex; align-items:center; justify-content:center; overflow:hidden; flex-shrink:0;">' +
                        this.buildSvg(config, 92) +
                    '</div>' +
                    '<div style="min-width:0;">' +
                        '<div style="font-size:1.05rem; font-weight:900; color:#fff; margin-bottom:4px;">' + escapeSafe(username) + '</div>' +
                        '<div style="font-size:0.76rem; color:#cbd5e1; margin-bottom:6px;">Vista en clasificación: <strong style="color:#fff;">' + escapeSafe(username) + '</strong>' + this.render(username, 20, config) + '</div>' +
                        '<div style="font-size:0.7rem; color:#94a3b8;">Avatar global sincronizado en toda la plataforma.</div>' +
                    '</div>' +
                '</div>' +
                '<div style="margin-bottom:10px;">' +
                    '<label style="display:block; font-size:0.78rem; color:#cbd5e1; font-weight:700; margin-bottom:5px;">🎨 Color de pelo</label>' +
                    '<div style="display:flex; flex-wrap:wrap; gap:6px;">' + colorSwatches + '</div>' +
                '</div>' +
                '<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">' +
                    renderSelect('hairLength', '📏 Longitud de pelo', OPTIONS.hairLength) +
                    renderSelect('hairTexture', '🌀 Tipo de pelo', OPTIONS.hairTexture) +
                    renderSelect('hairStyle', '💇 Peinado', OPTIONS.hairStyle) +
                    renderSelect('faceShape', '🗿 Tipo de rostro', OPTIONS.faceShape) +
                    renderSelect('eyeSize', '⚫ Tamaño de ojos', OPTIONS.eyeSize) +
                    renderSelect('beard', '🧔 Barba', OPTIONS.beard) +
                    renderSelect('glasses', '👓 Gafas', OPTIONS.glasses) +
                '</div>' +
                '<div id="globalAvatarEditorStatus" style="display:none; margin-top:10px; padding:8px 10px; border-radius:8px; font-size:0.8rem; font-weight:700;"></div>' +
                '<div style="display:flex; gap:8px; margin-top:12px;">' +
                    '<button type="button" onclick="window.UserAvatar.saveEditor()" class="main-btn" style="flex:1; margin:0; background:#9333ea; color:#fff; padding:10px;">💾 Guardar Monigote</button>' +
                '</div>';
        }
    };

    global.UserAvatar = UserAvatar;

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('DOMContentLoaded', () => UserAvatar.bindSocket());
    }
    setTimeout(() => UserAvatar.bindSocket(), 0);
    setTimeout(() => UserAvatar.bindSocket(), 250);
    setTimeout(() => UserAvatar.bindSocket(), 1000);
})(typeof window !== 'undefined' ? window : globalThis);
