// XarliesArcade — monigotes caricaturescos. El modelo y las opciones canónicas
// proceden de lib/userAvatars.js (duplicadas aquí para renderizado cliente).
(function () {
    'use strict';
    const listeners = new Set();
    let svgUid = 0;

    const OPTIONS = {
        hairLength: [['muy_corto','Muy corto'],['corto','Corto'],['medio','Medio'],['largo','Largo'],['muy_largo','Muy largo']],
        hairTexture: [['liso','Liso'],['ondulado','Ondulado'],['rizado','Rizado'],['rastas','Rastas']],
        hairColor: [
            ['moreno','Moreno'],
            ['castano_oscuro','Castaño oscuro'],
            ['castano_claro','Castaño claro'],
            ['rubio_oscuro','Rubio oscuro'],
            ['rubio_claro','Rubio claro'],
            ['pelirrojo','Pelirrojo'],
            ['plateado','Plateado'],
            ['azul_fantasia','Azul'],
            ['rosa_fantasia','Rosa']
        ],
        beard: [
            ['sin_barba','Sin barba'],
            ['bigote','Bigote'],
            ['perilla','Perilla'],
            ['tres_dias','Tres días'],
            ['barba','Barba completa'],
            ['frondosa','Frondosa']
        ],
        glasses: [[false,'Sin gafas'],[true,'Con gafas']],
        faceShape: [['ovalado','Ovalado'],['alargado','Alargado'],['cuadrado','Cuadrado'],['en_v','En V'],['redondo','Redondo']],
        eyeSize: [['pequeno','Pequeños'],['mediano','Medianos'],['grande','Grandes']],
        hairStyle: [
            ['normal','Normal'],
            ['alante','Hacia delante'],
            ['atras','Hacia atrás'],
            ['izquierda','A la izquierda'],
            ['derecha','A la derecha'],
            ['librito','Librito'],
            ['tupe','Tupé'],
            ['raya_lado','Raya al lado'],
            ['monete','Moñete'],
            ['cresta','Cresta']
        ],
        expression: [
            ['sonriente','Sonriente'],
            ['seria','Seria'],
            ['morritos','Morritos'],
            ['guino','Guiño'],
            ['sorprendida','Sorpresa'],
            ['gamberra','Gamberra'],
            ['enfadada','Competitiva'],
            ['estrellas','Estrellas']
        ],
        clothing: [
            ['camiseta','Camiseta'],
            ['sudadera','Sudadera'],
            ['camisa_corbata','Traje y corbata'],
            ['chaleco','Chaleco'],
            ['deportiva','Deportiva'],
            ['smoking','Esmoquin']
        ],
        glassesStyle: [
            ['clasicas','Clásicas'],
            ['redondas','Redondas'],
            ['cuadradas','Cuadradas'],
            ['rectangulares','Rectangulares'],
            ['grandes','Grandes'],
            ['pequenas','Pequeñas'],
            ['sol','De sol'],
            ['aviador','Aviador']
        ],
        glassesTint: [['transparente','Transparentes'],['gris','Gris'],['azul','Azul'],['rosa','Rosa'],['amarillo','Amarillo']],
        piercing: [
            ['ninguno','Ninguno'],
            ['nariz_aro','Aro nariz'],
            ['nariz_lateral','Lateral nariz'],
            ['septum','Septum'],
            ['oreja_aro','Aro oreja'],
            ['oreja_pendiente','Pendiente'],
            ['ambas_orejas','Aros dobles'],
            ['labio','Labio'],
            ['ceja','Ceja']
        ],
        tattoo: [
            ['ninguno','Ninguno'],
            ['corazon','Corazón'],
            ['mus','MUS'],
            ['grandes','Grandes'],
            ['chicas','Chicas'],
            ['oros','Oros'],
            ['copas','Copas'],
            ['espadas','Espadas'],
            ['bastos','Bastos'],
            ['corona','Corona'],
            ['trofeo','Trofeo'],
            ['rayo','Rayo'],
            ['estrella','Estrella']
        ],
        tattooPosition: [['mejilla_izquierda','Mejilla izquierda'],['mejilla_derecha','Mejilla derecha'],['frente','Frente'],['cuello','Cuello']],
        makeup: [['ninguno','Ninguno'],['labios','Labios'],['sombra','Sombra de ojos'],['delineado','Delineado'],['colorete','Colorete'],['pecas','Pecas']],
        headwear: [
            ['ninguno','Ninguno'],
            ['gorra','Gorra'],
            ['gorro','Gorro'],
            ['sombrero','Sombrero'],
            ['boina','Boina'],
            ['casco_moto','Casco de moto'],
            ['auriculares','Auriculares'],
            ['cinta','Cinta pelo'],
            ['bandana','Bandana'],
            ['corona','Corona'],
            ['aureola','Aureola'],
            ['cuernos','Cuernos']
        ],
        frameStyle: [
            ['ninguno','Sin marco'],
            ['simple','Clásico'],
            ['neon','Neón Glow'],
            ['doble','Doble anillo'],
            ['dorado','Real / Galardón'],
            ['pixel','Arcade Retro'],
            ['corona','Campeón']
        ],
        backgroundPattern: [['ninguno','Sin patrón'],['puntos','Puntos'],['rayas','Rayas'],['cuadricula','Cuadrícula'],['palabras','Palabras (privilegiado)']]
    };

    const DEFAULT = {
        hairLength:'corto',hairTexture:'liso',hairColor:'castano_oscuro',beard:'sin_barba',glasses:false,faceShape:'ovalado',eyeSize:'mediano',hairStyle:'normal',
        expression:'sonriente',clothing:'camiseta',clothingColor:'#8e44ad',glassesStyle:'clasicas',glassesColor:'#263449',glassesTint:'transparente',
        piercing:'ninguno',piercingColor:'#d9dce3',tattoo:'ninguno',tattooPosition:'mejilla_izquierda',tattooColor:'#263449',
        makeup:'ninguno',makeupColor:'#e879a5',headwear:'ninguno',headwearColor:'#8e44ad',frameStyle:'ninguno',frameColor:'#a855f7',
        backgroundColor:'transparent',backgroundPattern:'ninguno',backgroundText:'MUS'
    };

    const COLORS = {
        moreno:'#211b1b',
        castano_oscuro:'#70452b',
        castano_claro:'#a66a3f',
        rubio_oscuro:'#b58a36',
        rubio_claro:'#e7c96b',
        pelirrojo:'#c04a21',
        plateado:'#cbd5e1',
        azul_fantasia:'#2563eb',
        rosa_fantasia:'#db2777'
    };

    const ALLOWED_COLORS = /^#[0-9a-f]{6}$/i;
    const nameKey = n => String(n || '').trim().toLowerCase();

    function clean(cfg) {
        const src = cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
        const out = { ...DEFAULT };
        Object.keys(OPTIONS).forEach(k => { if (OPTIONS[k].some(([v]) => v === src[k])) out[k] = src[k]; });
        out.glasses = typeof src.glasses === 'boolean' ? src.glasses : DEFAULT.glasses;
        ['clothingColor','glassesColor','piercingColor','tattooColor','makeupColor','headwearColor','frameColor'].forEach(k => {
            if (typeof src[k] === 'string' && ALLOWED_COLORS.test(src[k])) out[k] = src[k];
        });
        if (src.backgroundColor === 'transparent' || (typeof src.backgroundColor === 'string' && ALLOWED_COLORS.test(src.backgroundColor))) {
            out.backgroundColor = src.backgroundColor;
        }
        if (typeof src.backgroundText === 'string' && /^[\p{L}\p{N} _.-]{1,16}$/u.test(src.backgroundText.trim())) {
            out.backgroundText = src.backgroundText.trim();
        }
        return out;
    }

    function escapeXml(s) {
        return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
    }

    function isLightHex(hex) {
        if (!ALLOWED_COLORS.test(hex || '')) return false;
        const r = parseInt(hex.slice(1, 3), 16) / 255;
        const g = parseInt(hex.slice(3, 5), 16) / 255;
        const b = parseInt(hex.slice(5, 7), 16) / 255;
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) > 0.6;
    }

    function renderSvg(name, size = 36, override = null) {
        const c = override ? clean(override) : getConfig(name);
        const hair = COLORS[c.hairColor] || COLORS.castano_oscuro;
        const rx = c.faceShape === 'cuadrado' ? 29 : c.faceShape === 'redondo' ? 35 : c.faceShape === 'alargado' ? 27 : 31;
        const ry = c.faceShape === 'alargado' ? 39 : 35;
        const eyeR = c.eyeSize === 'pequeno' ? 2.8 : c.eyeSize === 'grande' ? 5 : 3.8;
        const clipId = 'avClip_' + (++svgUid);
        const glowId = 'avGlow_' + svgUid;

        // 1. Fondo y patrones recortados al interior del avatar
        const hasPattern = c.backgroundPattern !== 'ninguno';
        const hasSolidBg = c.backgroundColor !== 'transparent';
        const bgFill = hasSolidBg ? c.backgroundColor : (hasPattern ? 'rgba(30, 41, 59, 0.28)' : 'transparent');
        const bg = (hasSolidBg || hasPattern)
            ? `<rect x="4" y="4" width="92" height="92" rx="22" fill="${bgFill}"/>`
            : '';

        const lightBg = hasSolidBg && isLightHex(c.backgroundColor);
        const inkColor = lightBg ? '#0f172a' : '#ffffff';
        const inkStroke = lightBg ? 'rgba(255,255,255,0.68)' : 'rgba(15,23,42,0.58)';

        let pattern = '';
        if (c.backgroundPattern === 'puntos') {
            pattern = `<g fill="${inkColor}" opacity=".34"><circle cx="16" cy="18" r="3.2"/><circle cx="84" cy="20" r="3.8"/><circle cx="14" cy="52" r="2.8"/><circle cx="86" cy="54" r="2.8"/><circle cx="17" cy="82" r="3.8"/><circle cx="83" cy="82" r="3.2"/></g>`;
        } else if (c.backgroundPattern === 'rayas') {
            pattern = `<path d="M-10 75L75 -10M15 105L105 15M-10 35L35 -10M55 110L110 55" stroke="${inkColor}" stroke-width="7" opacity=".24"/>`;
        } else if (c.backgroundPattern === 'cuadricula') {
            pattern = `<path d="M0 22H100M0 48H100M0 74H100M22 0V100M50 0V100M78 0V100" stroke="${inkColor}" stroke-width="1.6" opacity=".25"/>`;
        } else if (c.backgroundPattern === 'palabras') {
            const word = escapeXml(c.backgroundText || 'MUS');
            const len = (c.backgroundText || 'MUS').length;
            const fs = len <= 4 ? 10 : len <= 8 ? 8.2 : 6.8;
            pattern = `<g fill="${inkColor}" stroke="${inkStroke}" stroke-width="1.4" paint-order="stroke" font-weight="900" font-size="${fs}" letter-spacing="0.3" opacity=".8">
                <text x="23" y="17" text-anchor="middle" transform="rotate(-12 23 17)">${word}</text>
                <text x="77" y="17" text-anchor="middle" transform="rotate(-12 77 17)">${word}</text>
                <text x="14" y="47" text-anchor="middle" transform="rotate(-12 14 47)">${word}</text>
                <text x="86" y="47" text-anchor="middle" transform="rotate(-12 86 47)">${word}</text>
                <text x="16" y="76" text-anchor="middle" transform="rotate(-12 16 76)">${word}</text>
                <text x="84" y="76" text-anchor="middle" transform="rotate(-12 84 76)">${word}</text>
                <text x="25" y="93" text-anchor="middle" transform="rotate(-12 25 93)">${word}</text>
                <text x="75" y="93" text-anchor="middle" transform="rotate(-12 75 93)">${word}</text>
            </g>`;
        }

        // 2. Pelo trasero y textura
        const hairBack = c.hairLength === 'muy_corto'
            ? ''
            : `<path d="M${50-rx-3} 48 Q${50-rx-9} 8 50 10 Q${50+rx+9} 8 ${50+rx+3} 48 L${50+rx-3} 68 Q50 88 ${50-rx+3} 68Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;

        let hairLengthExtra = '';
        if (c.hairLength === 'muy_largo') {
            hairLengthExtra = `<path d="M22 40Q12 72 24 91M78 40Q88 72 76 91" stroke="${hair}" stroke-width="8" fill="none" stroke-linecap="round"/>`;
        } else if (c.hairLength === 'largo') {
            hairLengthExtra = `<path d="M22 43Q17 65 26 79M78 43Q83 65 74 79" stroke="${hair}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
        } else if (c.hairLength === 'medio') {
            hairLengthExtra = `<path d="M21 44Q19 56 24 64M79 44Q81 56 76 64" stroke="${hair}" stroke-width="4.5" fill="none" stroke-linecap="round"/>`;
        }

        let textureSvg = '';
        if (c.hairTexture === 'ondulado') {
            textureSvg = `<path d="M${50-rx+5} 23 Q42 19 50 23 Q58 27 ${50+rx-5} 23" fill="none" stroke="#ffffff" stroke-opacity=".22" stroke-width="1.8" stroke-linecap="round"/>`;
        } else if (c.hairTexture === 'rizado') {
            textureSvg = `<g fill="${hair}" stroke="#2b1e14" stroke-width="1.6"><circle cx="${50-rx+2}" cy="24" r="5"/><circle cx="37" cy="14" r="5.5"/><circle cx="50" cy="12" r="5.8"/><circle cx="63" cy="14" r="5.5"/><circle cx="${50+rx-2}" cy="24" r="5"/></g>`;
        } else if (c.hairTexture === 'rastas') {
            textureSvg = `<g stroke="#2b1e14" stroke-width="1.4" opacity=".55"><line x1="34" y1="15" x2="31" y2="33"/><line x1="43" y1="12" x2="42" y2="29"/><line x1="50" y1="11" x2="50" y2="28"/><line x1="57" y1="12" x2="58" y2="29"/><line x1="66" y1="15" x2="69" y2="33"/></g>`;
        }

        // 3. Ropa / torso
        const clothCol = c.clothingColor || '#8e44ad';
        let bodySvg = `<path d="M37 79Q50 88 63 79L69 98H31Z" fill="${clothCol}" stroke="#263449" stroke-width="2.4"/><circle cx="50" cy="91" r="3" fill="#ffd2a6"/>`;
        if (c.clothing === 'sudadera') {
            bodySvg = `<path d="M35 79Q50 89 65 79L71 98H29Z" fill="${clothCol}" stroke="#263449" stroke-width="2.4"/><path d="M41 81Q50 92 59 81" fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width="2"/><line x1="46" y1="86" x2="46" y2="95" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/><line x1="54" y1="86" x2="54" y2="95" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>`;
        } else if (c.clothing === 'camisa_corbata') {
            bodySvg = `<path d="M36 79Q50 88 64 79L70 98H30Z" fill="#1e293b" stroke="#0f172a" stroke-width="2.4"/><polygon points="43,80 57,80 50,96" fill="#f8fafc"/><polygon points="48,81 52,81 53,95 50,98 47,95" fill="${clothCol}"/>`;
        } else if (c.clothing === 'chaleco') {
            bodySvg = `<path d="M36 79Q50 88 64 79L70 98H30Z" fill="#f8fafc" stroke="#263449" stroke-width="2.4"/><path d="M36 79L46 84V98H30Z" fill="${clothCol}"/><path d="M64 79L54 84V98H70Z" fill="${clothCol}"/><circle cx="50" cy="89" r="1.4" fill="#263449"/><circle cx="50" cy="94" r="1.4" fill="#263449"/>`;
        } else if (c.clothing === 'deportiva') {
            bodySvg = `<path d="M36 79Q50 88 64 79L70 98H30Z" fill="${clothCol}" stroke="#263449" stroke-width="2.4"/><path d="M40 80Q50 90 60 80" fill="none" stroke="#ffffff" stroke-width="2.4"/><text x="50" y="95" text-anchor="middle" font-size="8.5" font-weight="900" fill="#ffffff">10</text>`;
        } else if (c.clothing === 'smoking') {
            bodySvg = `<path d="M36 79Q50 88 64 79L70 98H30Z" fill="#0f172a" stroke="#020617" stroke-width="2.4"/><polygon points="42,80 58,80 50,97" fill="#ffffff"/><polygon points="45,83 50,86 45,89" fill="${clothCol}"/><polygon points="55,83 50,86 55,89" fill="${clothCol}"/><circle cx="50" cy="86" r="1.6" fill="${clothCol}"/>`;
        }

        // 4. Rostro y peinados diferenciados
        const face = `<ellipse cx="50" cy="49" rx="${rx}" ry="${ry}" fill="#ffd2a6" stroke="#253044" stroke-width="3"/>`;
        let fringe = `<path d="M${50-rx} 39 Q${50-rx+2} 9 50 13 Q${50+rx-2} 9 ${50+rx} 39 Q50 24 ${50-rx} 39Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        if (c.hairStyle === 'alante') {
            fringe = `<path d="M${50-rx} 41 Q${50-rx} 9 50 12 Q${50+rx} 9 ${50+rx} 41 L${50+rx-5} 34 L56 42 L50 33 L44 42 L${50-rx+5} 34 Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'atras') {
            fringe = `<path d="M${50-rx} 34 Q50 5 ${50+rx} 34 L${50+rx-4} 24 Q50 14 ${50-rx+4} 24Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'izquierda') {
            fringe = `<path d="M${50-rx} 42 Q${50-rx-2} 9 50 12 Q${50+rx} 10 ${50+rx} 34 Q56 24 ${50-rx} 42Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'derecha') {
            fringe = `<path d="M${50-rx} 34 Q${50-rx} 10 50 12 Q${50+rx+2} 9 ${50+rx} 42 Q44 24 ${50-rx} 34Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'librito') {
            fringe = `<path d="M${50-rx} 38 Q${50-rx} 10 50 14 Q${50+rx} 10 ${50+rx} 38 Q56 23 50 19 Q44 23 ${50-rx} 38Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'tupe') {
            fringe = `<path d="M${50-rx+1} 35 Q${50-rx+3} 14 42 13 Q45 3 57 6 Q65 10 61 19 Q${50+rx-1} 21 ${50+rx-1} 35 Q50 22 ${50-rx+1} 35Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'raya_lado') {
            fringe = `<path d="M${50-rx} 37 Q${50-rx} 11 40 13 L41 21 L44 13 Q${50+rx} 10 ${50+rx} 38 Q54 24 ${50-rx} 37Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'monete') {
            fringe = `<circle cx="50" cy="8" r="8.5" fill="${hair}" stroke="#2b1e14" stroke-width="2.3"/><path d="M43 14 H57" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round"/><path d="M${50-rx} 36 Q${50-rx+2} 11 50 14 Q${50+rx-2} 11 ${50+rx} 36 Q50 22 ${50-rx} 36Z" fill="${hair}" stroke="#2b1e14" stroke-width="2.4"/>`;
        } else if (c.hairStyle === 'cresta') {
            fringe = `<polygon points="38,24 42,6 47,16 50,4 53,16 58,6 62,24" fill="${hair}" stroke="#2b1e14" stroke-width="2.2"/><path d="M${50-rx} 36 Q50 20 ${50+rx} 36 Q50 25 ${50-rx} 36Z" fill="${hair}" stroke="#2b1e14" stroke-width="2"/>`;
        }

        // 5. Ojos y expresiones
        let eyes = `<circle cx="40" cy="48" r="${eyeR}" fill="#263449"/><circle cx="60" cy="48" r="${eyeR}" fill="#263449"/>`;
        let mouth = '<path d="M39 66 Q50 79 61 66" fill="none" stroke="#8d4435" stroke-width="3.5" stroke-linecap="round"/>';

        if (c.expression === 'seria') {
            eyes = `<path d="M34 43l12 2M54 45l12-2" stroke="#263449" stroke-width="3" stroke-linecap="round"/><circle cx="40" cy="51" r="${eyeR}" fill="#263449"/><circle cx="60" cy="51" r="${eyeR}" fill="#263449"/>`;
            mouth = '<path d="M42 70H58" stroke="#8d4435" stroke-width="3.5" stroke-linecap="round"/>';
        } else if (c.expression === 'morritos') {
            mouth = '<ellipse cx="50" cy="69" rx="6" ry="4.5" fill="#b85b58" stroke="#8d4435" stroke-width="1.5"/>';
        } else if (c.expression === 'guino') {
            eyes = `<circle cx="40" cy="48" r="${eyeR}" fill="#263449"/><path d="M54 48 Q60 43 66 48" fill="none" stroke="#263449" stroke-width="3.2" stroke-linecap="round"/>`;
            mouth = '<path d="M39 66 Q50 78 61 65" fill="none" stroke="#8d4435" stroke-width="3.5" stroke-linecap="round"/>';
        } else if (c.expression === 'sorprendida') {
            eyes = `<circle cx="40" cy="47" r="${eyeR + 0.8}" fill="#ffffff" stroke="#263449" stroke-width="2"/><circle cx="40" cy="47" r="${Math.max(1.8, eyeR - 1.2)}" fill="#263449"/><circle cx="60" cy="47" r="${eyeR + 0.8}" fill="#ffffff" stroke="#263449" stroke-width="2"/><circle cx="60" cy="47" r="${Math.max(1.8, eyeR - 1.2)}" fill="#263449"/>`;
            mouth = '<ellipse cx="50" cy="70" rx="5.2" ry="6.2" fill="#7f1d1d" stroke="#8d4435" stroke-width="2"/>';
        } else if (c.expression === 'gamberra') {
            eyes = `<circle cx="40" cy="48" r="${eyeR}" fill="#263449"/><path d="M54 47 L65 49" stroke="#263449" stroke-width="3.2" stroke-linecap="round"/>`;
            mouth = '<path d="M39 66 Q50 75 61 66" fill="none" stroke="#8d4435" stroke-width="3.2" stroke-linecap="round"/><path d="M46 70 V77 A4 4 0 0 0 54 77 V70 Z" fill="#f43f5e" stroke="#8d4435" stroke-width="1.4"/>';
        } else if (c.expression === 'enfadada') {
            eyes = `<path d="M33 41 L46 46 M67 41 L54 46" stroke="#263449" stroke-width="3.2" stroke-linecap="round"/><circle cx="40" cy="50" r="${eyeR}" fill="#263449"/><circle cx="60" cy="50" r="${eyeR}" fill="#263449"/>`;
            mouth = '<path d="M41 73 Q50 65 59 73" fill="none" stroke="#8d4435" stroke-width="3.4" stroke-linecap="round"/>';
        } else if (c.expression === 'estrellas') {
            eyes = '<text x="40" y="52" text-anchor="middle" font-size="12" fill="#f59e0b" stroke="#263449" stroke-width=".6">★</text><text x="60" y="52" text-anchor="middle" font-size="12" fill="#f59e0b" stroke="#263449" stroke-width=".6">★</text>';
            mouth = '<path d="M38 65 Q50 81 62 65 Z" fill="#ffffff" stroke="#8d4435" stroke-width="2.2"/>';
        }

        // 6. Barbas claramente diferenciadas
        let beard = '';
        if (c.beard === 'bigote') {
            beard = `<path d="M35 63 Q43 57 50 61 Q57 57 65 63 Q58 67 50 63 Q42 67 35 63 Z" fill="${hair}" stroke="#2b1e14" stroke-width="1.5"/>`;
        } else if (c.beard === 'perilla') {
            beard = `<path d="M38 62 Q44 58 50 61 Q56 58 62 62 Q58 65 50 63 Q42 65 38 62 Z" fill="${hair}" stroke="#2b1e14" stroke-width="1.4"/><path d="M41 73 Q50 76 59 73 L55 86 Q50 90 45 86 Z" fill="${hair}" stroke="#2b1e14" stroke-width="1.6"/>`;
        } else if (c.beard === 'tres_dias') {
            beard = `<path d="M${50-rx+3} 57 Q${50-rx+4} 84 50 85 Q${50+rx-4} 84 ${50+rx-3} 57 Q${50+rx-7} 66 58 64 Q50 61 42 64 Q${50-rx+7} 66 ${50-rx+3} 57 Z" fill="${hair}" opacity=".34"/><g fill="${hair}" opacity=".6"><circle cx="33" cy="70" r=".9"/><circle cx="38" cy="76" r=".9"/><circle cx="45" cy="80" r=".9"/><circle cx="50" cy="81" r=".9"/><circle cx="55" cy="80" r=".9"/><circle cx="62" cy="76" r=".9"/><circle cx="67" cy="70" r=".9"/></g>`;
        } else if (c.beard === 'barba') {
            beard = `<path d="M${50-rx+1} 51 L${50-rx+5} 51 Q${50-rx+7} 63 41 61 Q50 58 59 61 Q${50+rx-7} 63 ${50+rx-5} 51 L${50+rx-1} 51 Q${50+rx} 87 50 89 Q${50-rx} 87 ${50-rx+1} 51 Z M41 66 Q50 75 59 66 Q56 76 50 76 Q44 76 41 66 Z" fill="${hair}" fill-rule="evenodd" stroke="#2b1e14" stroke-width="1.8"/>`;
        } else if (c.beard === 'frondosa') {
            beard = `<path d="M${50-rx-2} 50 L${50-rx+4} 50 Q${50-rx+6} 62 39 60 Q50 56 61 60 Q${50+rx-6} 62 ${50+rx-4} 50 L${50+rx+2} 50 Q${50+rx+6} 82 65 97 Q50 105 35 97 Q${50-rx-6} 82 ${50-rx-2} 50 Z M41 65 Q50 73 59 65 Q56 74 50 74 Q44 74 41 65 Z" fill="${hair}" fill-rule="evenodd" stroke="#2b1e14" stroke-width="2.1"/><path d="M36 82 Q43 92 50 86 Q57 92 64 82" fill="none" stroke="#2b1e14" stroke-opacity=".42" stroke-width="1.8" stroke-linecap="round"/>`;
        }

        // 7. Gafas
        let glasses = '';
        if (c.glasses) {
            const round = ['redondas','sol'].includes(c.glassesStyle), big = c.glassesStyle === 'grandes', small = c.glassesStyle === 'pequenas';
            const col = c.glassesColor;
            const lens = c.glassesTint === 'transparente' ? '#ffffff' : ({gris:'#64748b',azul:'#60a5fa',rosa:'#f9a8d4',amarillo:'#fde68a'}[c.glassesTint]);
            if (c.glassesStyle === 'aviador') {
                glasses = `<g stroke="${col}" stroke-width="3" fill="${lens}" fill-opacity=".26"><path d="M29 43 H48 L46 56 Q38 61 30 55 Z"/><path d="M52 43 H71 L70 55 Q62 61 54 56 Z"/><path d="M48 45 H52 M48 48 H52" fill="none"/></g>`;
            } else {
                const w = big ? 22 : small ? 15 : 19, h = round ? w : 15;
                glasses = `<g stroke="${col}" stroke-width="3.2" fill="${lens}" fill-opacity="${c.glassesStyle==='sol'?.74:.16}"><rect x="${40-w/2}" y="42" width="${w}" height="${h}" rx="${round?h/2:5}"/><rect x="${60-w/2}" y="42" width="${w}" height="${h}" rx="${round?h/2:5}"/><path d="M${40+w/2} 48H${60-w/2}" fill="none"/></g>`;
            }
        }

        // 8. Tatuajes, maquillaje y piercings
        let tattoo = '';
        if (c.tattoo !== 'ninguno') {
            const pos = c.tattooPosition === 'mejilla_derecha' ? [69,65] : c.tattooPosition === 'frente' ? [50,29] : c.tattooPosition === 'cuello' ? [50,86] : [31,65];
            const symbol = ({corazon:'♥',mus:'M',grandes:'♠',chicas:'♣',oros:'♦',copas:'♥',espadas:'♠',bastos:'♣',corona:'♛',trofeo:'♜',rayo:'⚡',estrella:'★'}[c.tattoo]);
            tattoo = `<text x="${pos[0]}" y="${pos[1]}" text-anchor="middle" font-size="${c.tattoo==='mus'?8:11.5}" font-weight="900" fill="${c.tattooColor}">${symbol}</text>`;
        }

        let makeup = '';
        if (c.makeup === 'colorete') makeup = `<ellipse cx="29" cy="62" rx="7" ry="4" fill="${c.makeupColor}" opacity=".45"/><ellipse cx="71" cy="62" rx="7" ry="4" fill="${c.makeupColor}" opacity=".45"/>`;
        if (c.makeup === 'labios') makeup = `<path d="M40 68Q46 63 50 67Q54 63 60 68Q50 78 40 68Z" fill="${c.makeupColor}"/>`;
        if (c.makeup === 'sombra' || c.makeup === 'delineado') makeup = `<path d="M32 43Q40 37 47 43M53 43Q60 37 68 43" stroke="${c.makeupColor}" stroke-width="${c.makeup==='delineado'?3:5}" opacity=".8" fill="none"/>`;
        if (c.makeup === 'pecas') makeup = '<g fill="#a66a3f"><circle cx="30" cy="59" r="1.5"/><circle cx="35" cy="63" r="1.5"/><circle cx="65" cy="63" r="1.5"/><circle cx="70" cy="59" r="1.5"/></g>';

        let piercing = '';
        if (c.piercing === 'nariz_aro' || c.piercing === 'septum') piercing = `<path d="M47 59Q50 67 53 59" fill="none" stroke="${c.piercingColor}" stroke-width="2.5"/>`;
        if (c.piercing === 'nariz_lateral') piercing = `<circle cx="55" cy="58" r="2.2" fill="${c.piercingColor}"/>`;
        if (c.piercing === 'labio') piercing = `<circle cx="57" cy="74" r="2.2" fill="${c.piercingColor}"/>`;
        if (c.piercing === 'ceja') piercing = `<path d="M57 37l8-2" stroke="${c.piercingColor}" stroke-width="3" stroke-linecap="round"/>`;
        if (c.piercing === 'oreja_aro' || c.piercing === 'oreja_pendiente') piercing = `<circle cx="${c.piercing==='oreja_aro'?18:22}" cy="60" r="${c.piercing==='oreja_aro'?5:2.5}" fill="none" stroke="${c.piercingColor}" stroke-width="2.5"/>`;
        if (c.piercing === 'ambas_orejas') piercing = `<circle cx="18" cy="60" r="4.6" fill="none" stroke="${c.piercingColor}" stroke-width="2.4"/><circle cx="82" cy="60" r="4.6" fill="none" stroke="${c.piercingColor}" stroke-width="2.4"/>`;

        // 9. Sombreros y accesorios de cabeza
        let hat = '';
        if (c.headwear === 'gorra') hat = `<path d="M20 31Q25 5 50 9Q75 5 80 31Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="3"/><path d="M48 30Q72 26 86 36Q68 42 48 34Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2"/>`;
        if (c.headwear === 'gorro') hat = `<path d="M22 34Q25 5 50 8Q75 5 78 34Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="3"/><path d="M22 31H78V39H22Z" fill="#ffffff" stroke="#263449" stroke-width="2"/>`;
        if (c.headwear === 'sombrero') hat = `<ellipse cx="50" cy="31" rx="38" ry="6.5" fill="${c.headwearColor}" stroke="#263449" stroke-width="2.5"/><path d="M31 30 L35 12 Q50 16 65 12 L69 30 Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2.5"/><rect x="33" y="25" width="34" height="4" fill="#1e293b"/>`;
        if (c.headwear === 'boina') hat = `<path d="M22 31 Q26 11 55 12 Q81 14 78 26 Q60 32 22 31 Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2.5"/>`;
        if (c.headwear === 'casco_moto') hat = `<path d="M18 45Q14 5 50 5Q87 5 82 48L70 45L67 29Q50 17 31 30L29 46Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="3"/><path d="M30 33Q50 20 70 33" stroke="#dbeafe" stroke-width="5" fill="none"/>`;
        if (c.headwear === 'auriculares') hat = `<path d="M22 50V38Q22 10 50 10Q78 10 78 38V50" stroke="#263449" stroke-width="7" fill="none"/><rect x="15" y="43" width="12" height="22" rx="5" fill="${c.headwearColor}"/><rect x="73" y="43" width="12" height="22" rx="5" fill="${c.headwearColor}"/>`;
        if (c.headwear === 'cinta') hat = `<path d="M20 34Q50 12 80 34" stroke="${c.headwearColor}" stroke-width="7" fill="none"/>`;
        if (c.headwear === 'bandana') hat = `<path d="M20 31 Q50 22 80 31 L78 37 Q50 28 22 37 Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2"/><polygon points="78,34 89,29 86,37" fill="${c.headwearColor}" stroke="#263449" stroke-width="1.6"/>`;
        if (c.headwear === 'corona') hat = `<path d="M28 25L33 10L43 21L50 7L57 21L67 10L72 25Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2.5"/>`;
        if (c.headwear === 'aureola') hat = `<ellipse cx="50" cy="9" rx="18" ry="4.5" fill="none" stroke="${c.headwearColor}" stroke-width="3.2"/>`;
        if (c.headwear === 'cuernos') hat = `<path d="M31 26 Q21 11 35 15" fill="${c.headwearColor}" stroke="#263449" stroke-width="2"/><path d="M69 26 Q79 11 65 15" fill="${c.headwearColor}" stroke="#263449" stroke-width="2"/>`;

        // 10. Marcos elegibles del monigote
        const fc = c.frameColor || '#a855f7';
        let defsExtra = '';
        let frameSvg = '';
        if (c.frameStyle === 'simple') {
            frameSvg = `<rect x="2.5" y="2.5" width="95" height="95" rx="23" fill="none" stroke="${fc}" stroke-width="4.5"/><rect x="5.5" y="5.5" width="89" height="89" rx="20" fill="none" stroke="#ffffff" stroke-opacity=".45" stroke-width="1.2"/>`;
        } else if (c.frameStyle === 'neon') {
            defsExtra = `<filter id="${glowId}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="0" stdDeviation="2.6" flood-color="${fc}" flood-opacity="0.95"/></filter>`;
            frameSvg = `<rect x="3" y="3" width="94" height="94" rx="23" fill="none" stroke="${fc}" stroke-width="4" filter="url(#${glowId})"/><rect x="5" y="5" width="90" height="90" rx="21" fill="none" stroke="#ffffff" stroke-width="1.4"/>`;
        } else if (c.frameStyle === 'doble') {
            frameSvg = `<rect x="2" y="2" width="96" height="96" rx="24" fill="none" stroke="${fc}" stroke-width="3.5"/><rect x="7" y="7" width="86" height="86" rx="19" fill="none" stroke="${fc}" stroke-opacity=".75" stroke-width="2.2" stroke-dasharray="6 3"/>`;
        } else if (c.frameStyle === 'dorado') {
            frameSvg = `<rect x="2.5" y="2.5" width="95" height="95" rx="23" fill="none" stroke="${fc}" stroke-width="5"/><rect x="6" y="6" width="88" height="88" rx="19.5" fill="none" stroke="#fef08a" stroke-width="1.5"/><circle cx="11" cy="11" r="2.6" fill="#fef08a" stroke="${fc}" stroke-width="1.2"/><circle cx="89" cy="11" r="2.6" fill="#fef08a" stroke="${fc}" stroke-width="1.2"/><circle cx="11" cy="89" r="2.6" fill="#fef08a" stroke="${fc}" stroke-width="1.2"/><circle cx="89" cy="89" r="2.6" fill="#fef08a" stroke="${fc}" stroke-width="1.2"/>`;
        } else if (c.frameStyle === 'pixel') {
            frameSvg = `<polygon points="14,2 86,2 98,14 98,86 86,98 14,98 2,86 2,14" fill="none" stroke="${fc}" stroke-width="4.5"/><polygon points="17,6 83,6 94,17 94,83 83,94 17,94 6,83 6,17" fill="none" stroke="#ffffff" stroke-opacity=".5" stroke-width="1.3"/>`;
        } else if (c.frameStyle === 'corona') {
            frameSvg = `<rect x="3" y="5" width="94" height="92" rx="23" fill="none" stroke="${fc}" stroke-width="4.5"/><polygon points="37,9 41,2 46,7 50,1 54,7 59,2 63,9" fill="#facc15" stroke="#263449" stroke-width="1.5"/><circle cx="50" cy="95" r="3.2" fill="#facc15" stroke="#263449" stroke-width="1.3"/>`;
        }

        const innerCharacter = `${bg}${pattern}${hairBack}${hairLengthExtra}${bodySvg}${face}${fringe}${textureSvg}<path d="M18 49Q8 43 14 57Q18 64 22 59M82 49Q92 43 86 57Q82 64 78 59" fill="#ffd2a6" stroke="#263449" stroke-width="2.5"/>${makeup}${eyes}${mouth}${beard}${tattoo}${glasses}${piercing}${hat}`;

        const cleanSize = Number(size) || 36;
        const dataAttrs = override ? '' : ` data-avatar-user="${escapeXml(nameKey(name))}" data-avatar-size="${cleanSize}"`;
        return `<svg${dataAttrs} width="${cleanSize}" height="${cleanSize}" viewBox="0 0 100 100" role="img" aria-label="Monigote de ${escapeXml(name)}" style="display:inline-block; vertical-align:middle; flex-shrink:0;" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="${clipId}"><rect x="3" y="3" width="94" height="94" rx="22"/></clipPath>${defsExtra}</defs><g clip-path="url(#${clipId})">${innerCharacter}</g>${frameSvg}</svg>`;
    }

    function loadAll() { try { return JSON.parse(localStorage.getItem('arcade_user_avatars_v2') || '{}'); } catch (_) { return {}; } }
    function saveAll(map) { try { localStorage.setItem('arcade_user_avatars_v2', JSON.stringify(map)); } catch (_) {} }
    function getConfig(name) { const key = nameKey(name), all = loadAll(); return clean(all[key]); }
    function refreshDomAvatars(user) {
        if (typeof document === 'undefined' || !document.querySelectorAll) return;
        const filterKey = user && user !== '*' ? nameKey(user) : '';
        document.querySelectorAll('svg[data-avatar-user]').forEach(el => {
            const u = el.getAttribute('data-avatar-user') || '';
            if (!u || (filterKey && u !== filterKey)) return;
            const sz = Number(el.getAttribute('data-avatar-size')) || Number(el.getAttribute('width')) || 36;
            const tmp = document.createElement('div');
            tmp.innerHTML = renderSvg(u, sz);
            const nextSvg = tmp.firstElementChild;
            if (nextSvg && el.parentNode) {
                el.parentNode.replaceChild(nextSvg, el);
            }
        });
    }
    function notify(user, cfg) {
        refreshDomAvatars(user);
        listeners.forEach(fn => { try { fn(user, cfg); } catch (_) {} });
    }

    function canEditAvatar(target) {
        const app = window.app; if (!app || !app.isAuthenticatedUser) return false;
        const me = nameKey(app.myPlayerName), who = nameKey(target || me);
        const rank = typeof app.getUserRank === 'function' ? app.getUserRank() : { code: 'REGISTERED' };
        return !!me && (me === who || rank.code === 'ADMIN');
    }

    function renderOptionThumb(draft, key, value) {
        if (key === 'hairColor') {
            const hex = COLORS[value] || '#70452b';
            return `<span class="av-swatch-circle" style="background:${hex};"></span>`;
        }
        const previewCfg = { ...draft, [key]: value };
        if (key === 'glassesStyle' || key === 'glassesTint') {
            previewCfg.glasses = true;
        }
        if (key === 'tattooPosition' && previewCfg.tattoo === 'ninguno') {
            previewCfg.tattoo = 'estrella';
        }
        if (key === 'frameStyle' && value !== 'ninguno' && !previewCfg.frameColor) {
            previewCfg.frameColor = '#8e44ad';
        }
        let svg = renderSvg('preview', 48, previewCfg);
        const zoomBoxes = {
            clothing: '20 72 60 28',
            headwear: '12 0 76 54',
            beard: '20 48 60 50',
            glassesStyle: '22 36 56 30',
            glassesTint: '22 36 56 30',
            eyeSize: '25 38 50 24',
            piercing: '14 34 72 48',
            makeup: '22 35 56 44'
        };
        if (zoomBoxes[key]) {
            svg = svg.replace('viewBox="0 0 100 100"', `viewBox="${zoomBoxes[key]}"`);
        }
        return svg;
    }

    function openEditor(playerName) {
        const target = nameKey(playerName || window.app?.myPlayerName);
        if (!target) return;
        if (!canEditAvatar(target)) {
            if (typeof window.app?.auth?.openRegister === 'function') window.app.auth.openRegister();
            return;
        }
        let modal = document.getElementById('userAvatarEditorModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'userAvatarEditorModal';
            modal.className = 'modal-overlay';
            document.body.appendChild(modal);
        }
        let draft = getConfig(target);
        let tab = 'cara';
        let savedScrollTop = 0;

        const tabIcons = {
            cara: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><circle cx="12" cy="12" r="9"/><path d="M9 10h.01M15 10h.01M8.5 15a4.5 4.5 0 0 0 7 0" stroke-linecap="round"/></svg>',
            pelo: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M6 14v-3a6 6 0 1 1 12 0v3" stroke-linecap="round"/><path d="M5 12c0-5 3.5-8 7-8s7 3 7 8" stroke-linecap="round"/></svg>',
            ropa: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M8 4l4 2 4-2 5 4-2 4-3-1v9H8v-9l-3 1-2-4 5-4z" stroke-linejoin="round"/></svg>',
            accesorios: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M4 15h16M6 15a6 6 0 0 1 12 0" stroke-linecap="round"/></svg>',
            marco: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="4" y="4" width="16" height="16" rx="3"/><rect x="8" y="8" width="8" height="8" rx="1.5"/></svg>',
            fondo: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 3v18"/></svg>'
        };

        const categories = [
            { id: 'cara', label: 'Cara', fields: ['expression', 'faceShape', 'eyeSize', 'glasses', 'glassesStyle', 'glassesTint'] },
            { id: 'pelo', label: 'Pelo', fields: ['hairColor', 'hairLength', 'hairStyle', 'hairTexture', 'beard'] },
            { id: 'ropa', label: 'Ropa', fields: ['clothing'] },
            { id: 'accesorios', label: 'Accesorios', fields: ['headwear', 'piercing', 'tattoo', 'tattooPosition', 'makeup'] },
            { id: 'marco', label: 'Marco', fields: ['frameStyle'] },
            { id: 'fondo', label: 'Fondo', fields: ['backgroundPattern'] }
        ];

        const titles = {
            expression: 'Expresión facial',
            faceShape: 'Forma del rostro',
            eyeSize: 'Tamaño de ojos',
            glasses: 'Uso de gafas',
            glassesStyle: 'Montura de gafas',
            glassesTint: 'Tinte de cristales',
            hairColor: 'Color del cabello',
            hairLength: 'Longitud del cabello',
            hairTexture: 'Textura del cabello',
            hairStyle: 'Peinado',
            beard: 'Barba y bigote',
            clothing: 'Estilo de vestimenta',
            headwear: 'Sombreros y cabeza',
            piercing: 'Piercings y pendientes',
            tattoo: 'Tatuajes',
            tattooPosition: 'Ubicación del tatuaje',
            makeup: 'Maquillaje',
            frameStyle: 'Estilo de marco',
            backgroundPattern: 'Patrón de fondo'
        };

        const esc = escapeXml;
        const checkSvg = '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M3.5 8.5l3 3 6-6.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

        const renderPreviewHtml = () => `
            <div class="av-preview-stage">${renderSvg(target, 118, draft)}</div>
            <div class="av-preview-meta">
                <span class="av-badge-pill">VISTA PREVIA EN DIRECTO</span>
                <strong>${esc(target)}</strong>
                <small>Sincronizado en salas, Mus y clasificaciones</small>
            </div>
        `;

        const render = (preserveScroll = true) => {
            const prevContent = modal.querySelector('.av-content');
            if (preserveScroll && prevContent) {
                savedScrollTop = prevContent.scrollTop;
            } else if (!preserveScroll) {
                savedScrollTop = 0;
            }

            const privileged = ['WHITELIST', 'ADMIN'].includes(window.app?.getUserRank?.()?.code);
            const category = categories.find(x => x.id === tab) || categories[0];

            const cards = category.fields.flatMap(key => {
                const values = (OPTIONS[key] || []).filter(([v]) => !(key === 'backgroundPattern' && v === 'palabras' && !privileged));
                return values.length ? [`
                    <section class="av-group">
                        <h4>${esc(titles[key] || key)}</h4>
                        <div class="av-cards">${values.map(([value, label]) => {
                            const selected = draft[key] === value;
                            const val = String(value);
                            return `<button type="button" class="av-choice ${selected ? 'selected' : ''}" data-field="${key}" data-value="${esc(val)}">
                                <span class="av-choice-thumb">${renderOptionThumb(draft, key, value)}</span>
                                <span class="av-choice-label">${esc(label)}</span>
                                ${selected ? `<i aria-hidden="true">${checkSvg}</i>` : ''}
                            </button>`;
                        }).join('')}</div>
                    </section>
                `] : [];
            }).join('');

            let colors = '';
            const colorFields = tab === 'cara'
                ? [['glassesColor', 'Color de montura']]
                : tab === 'ropa'
                    ? [['clothingColor', 'Color de la prenda']]
                    : tab === 'accesorios'
                        ? [['headwearColor', 'Color cabeza'], ['piercingColor', 'Color piercing'], ['tattooColor', 'Color tatuaje'], ['makeupColor', 'Color maquillaje']]
                        : tab === 'marco'
                            ? [['frameColor', 'Color del marco']]
                            : tab === 'fondo'
                                ? [['backgroundColor', 'Color de fondo']]
                                : [];

            if (colorFields.length) {
                const isTransparent = draft.backgroundColor === 'transparent';
                colors = `
                    <section class="av-group">
                        <h4>Ajustes de color${tab === 'fondo' ? ' y texto' : ''}</h4>
                        <div class="av-color-cards">
                            ${colorFields.map(([key, label]) => `
                                <label class="av-color-card">
                                    <span>${label}</span>
                                    <input type="color" data-color="${key}" value="${draft[key] === 'transparent' ? '#6d28d9' : draft[key]}">
                                </label>
                            `).join('')}
                            ${tab === 'fondo' ? `<button type="button" class="av-color-card av-transparent ${isTransparent ? 'selected' : ''}" id="avTransparent"><span>Fondo transparente</span>${isTransparent ? `<i>${checkSvg}</i>` : ''}</button>` : ''}
                        </div>
                        ${tab === 'fondo' && privileged ? `
                            <div class="av-text-pattern">
                                <label for="avBgText">Texto de fondo</label>
                                <input id="avBgText" maxlength="16" placeholder="Ej: MUS, VIP..." value="${esc(draft.backgroundText)}">
                            </div>
                        ` : ''}
                    </section>
                `;
            }

            modal.innerHTML = `<style>
                #userAvatarEditorModal.hidden { display: none !important; }
                #userAvatarEditorModal {
                    position: fixed; inset: 0; z-index: 100000;
                    background: rgba(8, 12, 22, 0.78);
                    backdrop-filter: blur(8px);
                    -webkit-backdrop-filter: blur(8px);
                    display: flex; align-items: center; justify-content: center;
                    padding: 12px;
                }
                #userAvatarEditorModal .av-shell {
                    width: min(680px, 100%);
                    max-height: 92dvh;
                    display: flex; flex-direction: column;
                    overflow: hidden;
                    background: var(--glass-bg, linear-gradient(145deg, rgba(255,255,255,0.96), rgba(241,245,249,0.94)));
                    backdrop-filter: var(--glass-blur, blur(20px) saturate(180%));
                    -webkit-backdrop-filter: var(--glass-blur, blur(20px) saturate(180%));
                    color: var(--text-main, #0f172a);
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.16));
                    border-radius: var(--card-radius, 18px);
                    box-shadow: var(--card-shadow-3d, 0 22px 54px rgba(0, 0, 0, 0.45));
                    font-family: inherit;
                }
                #userAvatarEditorModal .av-head {
                    flex-shrink: 0;
                    display: flex; align-items: center; justify-content: space-between;
                    padding: 13px 18px;
                    background: var(--glass-subsurface, rgba(255, 255, 255, 0.75));
                    border-bottom: 1px solid var(--border-card, rgba(15, 23, 42, 0.12));
                }
                #userAvatarEditorModal .av-head h3 {
                    margin: 0; font-size: 1.02rem; font-weight: 800; letter-spacing: -0.01em;
                    color: var(--text-main, #0f172a) !important;
                }
                #userAvatarEditorModal .av-head button {
                    width: 32px; height: 32px; margin: 0; padding: 0;
                    border-radius: 8px;
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.16));
                    background: transparent;
                    color: var(--text-main, #0f172a);
                    font-weight: 700; font-size: 0.9rem; cursor: pointer;
                    display: grid; place-items: center;
                }
                #userAvatarEditorModal .av-preview {
                    flex-shrink: 0;
                    display: flex; align-items: center; justify-content: center; gap: 18px;
                    margin: 12px 16px 10px; padding: 11px 16px;
                    background: var(--glass-subsurface, rgba(255, 255, 255, 0.75));
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.14));
                    border-radius: 14px;
                }
                #userAvatarEditorModal .av-preview-stage {
                    display: grid; place-items: center;
                    padding: 4px; border-radius: 24px;
                    background: radial-gradient(circle, rgba(142,68,173,0.14) 0%, transparent 72%);
                }
                #userAvatarEditorModal .av-preview-meta { text-align: left; }
                #userAvatarEditorModal .av-badge-pill {
                    display: inline-block;
                    font-size: 0.64rem; font-weight: 800; letter-spacing: 0.08em;
                    padding: 3px 8px; border-radius: 6px;
                    background: rgba(142, 68, 173, 0.12);
                    color: var(--accent-aa-purple, #6d28d9);
                    border: 1px solid rgba(142, 68, 173, 0.28);
                    margin-bottom: 5px;
                }
                #userAvatarEditorModal .av-preview-meta strong {
                    display: block; font-size: 1.08rem; font-weight: 800;
                    color: var(--text-main, #0f172a);
                }
                #userAvatarEditorModal .av-preview-meta small {
                    display: block; font-size: 0.78rem;
                    color: var(--text-muted, #475569); margin-top: 2px;
                }
                /* TIER 1: Barra de navegación de secciones (plana, horizontal, sin aspecto de tarjeta) */
                #userAvatarEditorModal .av-tabs {
                    flex-shrink: 0;
                    display: flex; align-items: stretch; gap: 4px;
                    margin: 0 16px 10px;
                    padding: 4px;
                    background: rgba(15, 23, 42, 0.07);
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.12));
                    border-radius: 11px;
                    overflow-x: auto;
                }
                #userAvatarEditorModal .av-tab {
                    flex: 1 1 0; min-width: max-content;
                    display: inline-flex; flex-direction: row; align-items: center; justify-content: center; gap: 6px;
                    margin: 0; padding: 8px 10px;
                    border: none;
                    border-radius: 8px;
                    background: transparent;
                    color: var(--text-muted, #475569);
                    font-weight: 700; font-size: 0.78rem;
                    box-shadow: none;
                    cursor: pointer;
                    transition: background 0.15s ease, color 0.15s ease;
                }
                #userAvatarEditorModal .av-tab:hover {
                    color: var(--text-main, #0f172a);
                    background: rgba(142, 68, 173, 0.08);
                }
                #userAvatarEditorModal .av-tab.active {
                    background: #7e22ce;
                    color: #ffffff;
                    box-shadow: 0 2px 8px rgba(126, 34, 206, 0.32);
                }
                #userAvatarEditorModal .av-tab svg { flex-shrink: 0; opacity: 0.9; }
                #userAvatarEditorModal .av-content {
                    flex: 1 1 auto;
                    overflow-y: auto; overscroll-behavior: contain;
                    padding: 4px 16px 14px; min-height: 140px;
                }
                #userAvatarEditorModal .av-group { margin: 0 0 16px; }
                #userAvatarEditorModal .av-group h4 {
                    margin: 4px 0 9px;
                    padding-bottom: 5px;
                    border-bottom: 1px solid var(--border-card, rgba(15, 23, 42, 0.1));
                    font-size: 0.74rem; font-weight: 800;
                    text-transform: uppercase; letter-spacing: 0.07em;
                    color: var(--text-muted, #475569) !important; text-align: left;
                }
                /* TIER 2: Tarjetas de elección de opción con miniatura vectorial real */
                #userAvatarEditorModal .av-cards {
                    display: grid; grid-template-columns: repeat(auto-fill, minmax(106px, 1fr)); gap: 9px;
                }
                #userAvatarEditorModal .av-choice {
                    position: relative; min-height: 86px; margin: 0;
                    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
                    padding: 9px 6px 8px;
                    border: 1.5px solid var(--border-card, rgba(15, 23, 42, 0.16));
                    border-radius: 12px;
                    background: var(--bg-card, rgba(255, 255, 255, 0.86));
                    color: var(--text-main, #0f172a);
                    font-weight: 700; font-size: 0.74rem; line-height: 1.2;
                    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.06);
                    cursor: pointer;
                    transition: transform 0.12s ease, border-color 0.12s ease, box-shadow 0.12s ease;
                }
                #userAvatarEditorModal .av-choice:hover {
                    border-color: rgba(126, 34, 206, 0.55);
                    transform: translateY(-1px);
                    box-shadow: 0 5px 12px rgba(15, 23, 42, 0.1);
                }
                #userAvatarEditorModal .av-choice.selected {
                    border: 2px solid #7e22ce;
                    background: linear-gradient(180deg, rgba(126, 34, 206, 0.14), rgba(126, 34, 206, 0.06));
                    box-shadow: 0 4px 12px -4px rgba(126, 34, 206, 0.35);
                }
                #userAvatarEditorModal .av-choice-thumb {
                    width: 48px; height: 48px;
                    display: grid; place-items: center;
                    border-radius: 10px;
                    background: rgba(148, 163, 184, 0.12);
                    overflow: hidden;
                }
                #userAvatarEditorModal .av-swatch-circle {
                    width: 32px; height: 32px; border-radius: 50%;
                    border: 2px solid rgba(15, 23, 42, 0.22);
                    box-shadow: inset 0 2px 4px rgba(255,255,255,0.35);
                    display: inline-block;
                }
                #userAvatarEditorModal .av-choice-label {
                    text-align: center;
                    max-width: 100%;
                }
                #userAvatarEditorModal .av-choice i {
                    position: absolute; right: 6px; top: 6px;
                    width: 17px; height: 17px; border-radius: 50%;
                    background: #7e22ce; color: #ffffff;
                    font-style: normal;
                    display: grid; place-items: center;
                }
                #userAvatarEditorModal .av-color-cards {
                    display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 9px;
                }
                #userAvatarEditorModal .av-color-card {
                    position: relative;
                    display: flex; align-items: center; justify-content: space-between; gap: 8px;
                    margin: 0; padding: 9px 12px;
                    border: 1.5px solid var(--border-card, rgba(15, 23, 42, 0.16));
                    border-radius: 12px;
                    background: var(--bg-card, rgba(255, 255, 255, 0.86));
                    color: var(--text-main, #0f172a) !important;
                    font-size: 0.78rem; font-weight: 700; cursor: pointer;
                }
                #userAvatarEditorModal .av-color-card.selected {
                    border: 2px solid #7e22ce;
                    background: rgba(126, 34, 206, 0.12);
                }
                #userAvatarEditorModal .av-color-card i {
                    width: 17px; height: 17px; border-radius: 50%;
                    background: #7e22ce; color: #ffffff; font-style: normal;
                    display: grid; place-items: center;
                }
                #userAvatarEditorModal .av-color-card input {
                    width: 36px; height: 26px; border: 1px solid var(--border-input, #94a3b8);
                    border-radius: 6px; background: transparent; padding: 0; cursor: pointer;
                }
                #userAvatarEditorModal .av-text-pattern {
                    display: flex; align-items: center; gap: 10px; margin-top: 10px;
                }
                #userAvatarEditorModal .av-text-pattern label {
                    font-size: 0.78rem; font-weight: 700; white-space: nowrap;
                    color: var(--text-main, #0f172a) !important;
                }
                #userAvatarEditorModal .av-text-pattern input {
                    min-width: 0; flex: 1; margin: 0; padding: 9px 12px;
                    border: 1px solid var(--border-input, rgba(15, 23, 42, 0.24));
                    border-radius: 10px;
                    background: var(--bg-card, rgba(255,255,255,0.9));
                    color: var(--text-main, #0f172a);
                    font-weight: 700; font-size: 0.84rem;
                }
                /* TIER 3: Barra de acciones finales */
                #userAvatarEditorModal .av-footer {
                    flex-shrink: 0;
                    display: grid; grid-template-columns: 1fr 1fr 1.45fr; gap: 9px;
                    padding: 12px 16px;
                    background: var(--glass-subsurface, rgba(255, 255, 255, 0.78));
                    border-top: 1px solid var(--border-card, rgba(15, 23, 42, 0.12));
                }
                #userAvatarEditorModal .av-footer button {
                    width: 100%; margin: 0; padding: 10px 8px;
                    border: 1.5px solid var(--border-card, rgba(15, 23, 42, 0.18));
                    border-radius: 10px;
                    font-weight: 700; font-size: 0.8rem; cursor: pointer;
                    color: var(--text-main, #0f172a);
                    background: transparent;
                    box-shadow: none;
                }
                #userAvatarEditorModal .av-footer button:hover {
                    background: rgba(148, 163, 184, 0.12);
                }
                #userAvatarEditorModal .av-footer #avSave {
                    background: #16a34a;
                    color: #ffffff; border-color: #16a34a;
                    font-weight: 800;
                    box-shadow: 0 4px 12px rgba(22, 163, 74, 0.3);
                }
                #userAvatarEditorModal .av-footer #avSave:hover {
                    background: #15803d;
                }
                @media (max-width: 520px) {
                    #userAvatarEditorModal { padding: 6px; }
                    #userAvatarEditorModal .av-shell { max-height: 96dvh; border-radius: 16px; }
                    #userAvatarEditorModal .av-preview { margin: 8px 10px; padding: 9px 12px; gap: 12px; }
                    #userAvatarEditorModal .av-preview svg { width: 96px; height: 96px; }
                    #userAvatarEditorModal .av-tabs { margin: 0 10px 8px; gap: 3px; }
                    #userAvatarEditorModal .av-tab { font-size: 0.72rem; padding: 7px 8px; }
                    #userAvatarEditorModal .av-cards { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
                    #userAvatarEditorModal .av-choice { min-height: 78px; font-size: 0.7rem; padding: 7px 4px; }
                    #userAvatarEditorModal .av-choice-thumb { width: 42px; height: 42px; }
                    #userAvatarEditorModal .av-content { padding: 2px 10px 10px; }
                    #userAvatarEditorModal .av-footer { padding: 10px; gap: 6px; }
                }
            </style>
            <div class="av-shell">
                <header class="av-head">
                    <h3>Personalizar monigote</h3>
                    <button type="button" id="avClose" aria-label="Cerrar">✕</button>
                </header>
                <div class="av-preview">${renderPreviewHtml()}</div>
                <nav class="av-tabs" role="tablist" aria-label="Secciones de personalización">${categories.map(c => `
                    <button type="button" role="tab" aria-selected="${tab === c.id}" class="av-tab ${tab === c.id ? 'active' : ''}" data-tab="${c.id}">
                        ${tabIcons[c.id] || ''}<span>${c.label}</span>
                    </button>
                `).join('')}</nav>
                <main class="av-content">${cards}${colors}</main>
                <footer class="av-footer">
                    <button type="button" id="avRandom">Aleatorio</button>
                    <button type="button" id="avReset">Restablecer</button>
                    <button type="button" id="avSave">Guardar cambios</button>
                </footer>
            </div>`;

            const nextContent = modal.querySelector('.av-content');
            if (nextContent && savedScrollTop > 0) {
                nextContent.scrollTop = savedScrollTop;
            }

            modal.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
                tab = b.dataset.tab;
                render(false);
            });

            modal.querySelectorAll('[data-field]').forEach(b => b.onclick = () => {
                const key = b.dataset.field, val = b.dataset.value;
                draft[key] = key === 'glasses' ? (val === 'true') : val;
                if (key === 'glassesStyle') draft.glasses = true;
                render(true);
            });

            modal.querySelectorAll('[data-color]').forEach(input => input.oninput = e => {
                draft[e.target.dataset.color] = e.target.value;
                if (e.target.dataset.color === 'frameColor' && draft.frameStyle === 'ninguno') {
                    draft.frameStyle = 'simple';
                }
                render(true);
            });

            modal.querySelector('#avClose').onclick = () => modal.classList.add('hidden');
            modal.querySelector('#avTransparent')?.addEventListener('click', () => {
                draft.backgroundColor = 'transparent';
                render(true);
            });
            modal.querySelector('#avBgText')?.addEventListener('input', e => {
                draft.backgroundText = e.target.value;
                if (privileged && draft.backgroundPattern !== 'palabras') {
                    draft.backgroundPattern = 'palabras';
                }
                const previewNode = modal.querySelector('.av-preview');
                if (previewNode) previewNode.innerHTML = renderPreviewHtml();
            });
            modal.querySelector('#avReset').onclick = () => {
                draft = { ...DEFAULT };
                render(true);
            };
            modal.querySelector('#avRandom').onclick = () => {
                Object.entries(OPTIONS).forEach(([key, values]) => {
                    const choices = values.filter(([v]) => !(key === 'backgroundPattern' && v === 'palabras' && !privileged));
                    draft[key] = choices[Math.floor(Math.random() * choices.length)][0];
                });
                render(true);
            };
            modal.querySelector('#avSave').onclick = () => {
                const cfg = clean(draft);
                if (cfg.backgroundPattern === 'palabras' && !privileged) cfg.backgroundPattern = 'ninguno';
                const socket = window.socket;
                if (!socket?.connected) {
                    alert('No hay conexión con el servidor. No se ha guardado.');
                    return;
                }
                const sessionToken = localStorage.getItem('arcade_session_token') || localStorage.getItem('sessionToken') || window.app?.sessionToken || '';
                socket.emit('saveUserAvatar', { username: target, config: cfg, sessionToken }, res => {
                    if (!res?.success) {
                        alert(res?.error || 'No se pudo guardar el monigote.');
                        return;
                    }
                    const all = loadAll();
                    all[target] = cfg;
                    saveAll(all);
                    notify(target, cfg);
                    modal.classList.add('hidden');
                });
            };
        };

        render(false);
        modal.classList.remove('hidden');
    }

    const ROOM_LABELS = {
        mus: '🃏 Mus',
        impostor: '🕵️ El Impostor',
        isoitil: '📘 ISO / ITIL Challenge',
        tabu: '🚫 Tabú',
        lobo: '🐺 El Lobo',
        anecdotas: '📖 Anécdotas',
        elmas: '🏆 El Más...',
        pinturilloImp: '🎨 Pinturillo Impostor',
        cifrasyletras: '🔢 Cifras y Letras',
        orden: '📊 En Orden',
        contexto: '🧠 Contexto',
        consejo: '⚖️ El Consejo',
        fiesta: '🎉 Modo Fiesta',
        trivial: '❓ Trivial',
        fifa: '⚽ FIFA',
        torres: '🏰 Torres',
        darkstories: '🕯️ Dark Stories',
        beber: '🍻 Yo Nunca / Beber',
        tierlist: '🏅 Tier List',
        torneos: '🏆 Torneos',
        give: '🎁 Give',
        hub: '🕹️ XarliesArcade'
    };

    function detectCurrentRoom() {
        const app = window.app || {};
        const screenId = String(app.currentScreenId || '');
        const screenToRoom = {
            musScreen: 'mus',
            impostorLobby: 'impostor',
            impostorGame: 'impostor',
            isoitilScreen: 'isoitil',
            tabuLobby: 'tabu',
            tabuGame: 'tabu',
            loboLobby: 'lobo',
            loboGame: 'lobo',
            anecdotasLobby: 'anecdotas',
            anecdotasGame: 'anecdotas',
            elmasLobby: 'elmas',
            elmasGame: 'elmas',
            pinturilloImpLobby: 'pinturilloImp',
            pinturilloImpGame: 'pinturilloImp',
            cylLobby: 'cifrasyletras',
            cylGame: 'cifrasyletras',
            ordenLobby: 'orden',
            ordenGame: 'orden',
            contextoScreen: 'contexto',
            consejoScreen: 'consejo',
            fiestaScreen: 'fiesta',
            trivialScreen: 'trivial',
            trivialLobby: 'trivial',
            trivialGame: 'trivial',
            fifaScreen: 'fifa',
            torresLobby: 'torres',
            torresGame: 'torres',
            darkstoriesScreen: 'darkstories',
            beberScreen: 'beber',
            beberStatsScreen: 'beber',
            tierlistScreen: 'tierlist',
            torneosLobby: 'torneos',
            torneosViewScreen: 'torneos',
            giveScreen: 'give'
        };
        if (screenId && screenToRoom[screenId]) return screenToRoom[screenId];
        if (app.currentRoom) return String(app.currentRoom);
        if (typeof document !== 'undefined') {
            for (const [sid, rKey] of Object.entries(screenToRoom)) {
                const el = document.getElementById(sid);
                if (el && !el.classList.contains('hidden')) return rKey;
            }
        }
        return 'hub';
    }

    function openProfile(playerName, roomOverride) {
        const target = nameKey(playerName);
        if (!target || target === 'anónimo' || target === 'anonimo') return;
        if (typeof document === 'undefined' || !document.body) return;

        const roomKey = roomOverride || detectCurrentRoom();
        const roomTitle = ROOM_LABELS[roomKey] || ('🎮 ' + roomKey);
        const me = nameKey(window.app?.myPlayerName);
        const isSelf = Boolean(me && me === target);
        const musRoom = roomKey === 'mus' ? (window.app?.mus?.currentRoom || '') : '';

        let modal = document.getElementById('userAvatarProfileModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'userAvatarProfileModal';
            modal.className = 'modal-overlay';
            document.body.appendChild(modal);
        }

        const esc = escapeXml;
        const rankMap = {
            ADMIN: { label: '👑 Admin', color: '#f59e0b' },
            WHITELIST: { label: '⭐ Whitelist', color: '#38bdf8' },
            REGISTERED: { label: '✅ Registrado', color: '#22c55e' },
            GUEST: { label: '👤 Invitado', color: '#94a3b8' }
        };

        const renderModalContent = (loading, profile, errorMsg) => {
            const rankInfo = rankMap[profile?.rank] || { label: 'Jugador', color: '#a855f7' };
            let statsBodyHtml = '';

            if (loading) {
                statsBodyHtml = `<div class="avp-loading">⏳ Cargando estadísticas de ${esc(roomTitle)}...</div>`;
            } else if (errorMsg) {
                statsBodyHtml = `<div class="avp-loading">${esc(errorMsg)}</div>`;
            } else if (roomKey === 'mus' && profile?.musStats) {
                const ms = profile.musStats;
                const deltaPrefix = ms.eloDelta > 0 ? '+' : '';
                const deltaColor = ms.eloDelta > 0 ? '#22c55e' : (ms.eloDelta < 0 ? '#ef4444' : 'var(--text-muted, #64748b)');
                const winStreakText = ms.currentWinStreak > 0 ? ('+' + ms.currentWinStreak + ' rondas') : '0 rondas';
                const lossStreakText = ms.currentLossStreak > 0 ? ('-' + ms.currentLossStreak + ' rondas') : '0 rondas';

                statsBodyHtml = `
                    <div class="avp-section-label">📊 Estadísticas en ${esc(roomTitle)}${musRoom && musRoom !== 'GLOBAL' ? ' · ' + esc(musRoom) : ''}</div>
                    <div class="avp-grid">
                        <div class="avp-stat-card">
                            <span class="avp-stat-title">🎯 Rondas ganadas</span>
                            <strong class="avp-stat-value">${ms.roundsWon}</strong>
                            <small class="avp-stat-sub">${ms.winRate}% WR · ${ms.matchesPlayed} partidas</small>
                        </div>
                        <div class="avp-stat-card">
                            <span class="avp-stat-title">♟️ ELO</span>
                            <strong class="avp-stat-value">${ms.elo}</strong>
                            <small class="avp-stat-sub" style="color:${deltaColor}; font-weight:800;">Última: ${deltaPrefix}${ms.eloDelta}</small>
                        </div>
                        <div class="avp-stat-card avp-win">
                            <span class="avp-stat-title">🔥 Racha victorias</span>
                            <strong class="avp-stat-value" style="color:#22c55e;">${winStreakText}</strong>
                            <small class="avp-stat-sub">Actual · Máx: +${ms.bestWinStreak}</small>
                        </div>
                        <div class="avp-stat-card avp-loss">
                            <span class="avp-stat-title">❄️ Racha derrotas</span>
                            <strong class="avp-stat-value" style="color:#ef4444;">${lossStreakText}</strong>
                            <small class="avp-stat-sub">Actual · Peor: -${ms.bestLossStreak}</small>
                        </div>
                    </div>
                `;
            } else {
                const visits = Number(profile?.roomVisits || 0);
                const visitsLabel = visits === 1 ? '1 vez' : (visits + ' veces');
                const lastDate = profile?.lastRoomAccess
                    ? new Date(profile.lastRoomAccess).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })
                    : null;

                statsBodyHtml = `
                    <div class="avp-section-label">📊 Historial en esta sala</div>
                    <div class="avp-single-stat">
                        <div class="avp-single-icon">${esc(roomTitle.split(' ')[0] || '🎮')}</div>
                        <div class="avp-single-info">
                            <span class="avp-stat-title">Accesos históricos a ${esc(roomTitle)}</span>
                            <strong class="avp-single-value">${visitsLabel}</strong>
                            <small class="avp-stat-sub">${lastDate ? ('Último acceso: ' + esc(lastDate)) : 'Sin accesos previos registrados'}</small>
                        </div>
                    </div>
                `;
            }

            const customizeBtnHtml = isSelf
                ? `<button type="button" id="avpCustomizeBtn" class="avp-customize-btn">🧑 Personalizar mi monigote</button>`
                : '';

            modal.innerHTML = `<style>
                #userAvatarProfileModal.hidden { display: none !important; }
                #userAvatarProfileModal {
                    position: fixed; inset: 0; z-index: 99990;
                    background: rgba(8, 12, 22, 0.76);
                    backdrop-filter: blur(8px);
                    -webkit-backdrop-filter: blur(8px);
                    display: flex; align-items: center; justify-content: center;
                    padding: 14px;
                }
                #userAvatarProfileModal .avp-card {
                    width: min(420px, 100%);
                    background: var(--glass-bg, linear-gradient(145deg, rgba(255,255,255,0.95), rgba(240,242,245,0.92)));
                    backdrop-filter: var(--glass-blur, blur(20px) saturate(180%));
                    -webkit-backdrop-filter: var(--glass-blur, blur(20px) saturate(180%));
                    color: var(--text-main, #0f172a);
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.16));
                    border-radius: var(--card-radius, 18px);
                    box-shadow: var(--card-shadow-3d, 0 20px 50px rgba(0, 0, 0, 0.45));
                    overflow: hidden;
                    animation: avpPop 0.16s ease-out;
                }
                @keyframes avpPop {
                    from { opacity: 0; transform: scale(0.94) translateY(6px); }
                    to { opacity: 1; transform: scale(1) translateY(0); }
                }
                #userAvatarProfileModal .avp-head {
                    display: flex; align-items: center; justify-content: space-between;
                    padding: 12px 16px;
                    background: var(--glass-subsurface, rgba(255, 255, 255, 0.72));
                    border-bottom: 1px solid var(--border-card, rgba(15, 23, 42, 0.12));
                }
                #userAvatarProfileModal .avp-head span {
                    font-size: 0.78rem; font-weight: 800; text-transform: uppercase;
                    letter-spacing: 0.06em; color: var(--text-muted, #475569);
                }
                #userAvatarProfileModal .avp-close {
                    width: 32px; height: 32px; margin: 0; padding: 0;
                    border-radius: 9px;
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.18));
                    background: var(--bg-card, rgba(255,255,255,0.85));
                    color: var(--text-main, #0f172a);
                    font-weight: 800; cursor: pointer; display: grid; place-items: center;
                }
                #userAvatarProfileModal .avp-hero {
                    display: flex; align-items: center; gap: 14px;
                    padding: 16px;
                }
                #userAvatarProfileModal .avp-avatar-wrap {
                    padding: 4px; border-radius: 26px;
                    background: radial-gradient(circle, rgba(168,85,247,0.2) 0%, transparent 72%);
                }
                #userAvatarProfileModal .avp-identity { text-align: left; min-width: 0; }
                #userAvatarProfileModal .avp-identity h3 {
                    margin: 0 0 6px; font-size: 1.25rem; font-weight: 900;
                    color: var(--text-main, #0f172a) !important;
                    word-break: break-word;
                }
                #userAvatarProfileModal .avp-rank-pill {
                    display: inline-block; font-size: 0.72rem; font-weight: 800;
                    padding: 3px 10px; border-radius: 999px;
                    background: rgba(15, 23, 42, 0.08);
                    border: 1px solid currentColor;
                }
                #userAvatarProfileModal .avp-body { padding: 0 16px 16px; text-align: left; }
                #userAvatarProfileModal .avp-section-label {
                    font-size: 0.72rem; font-weight: 800; text-transform: uppercase;
                    letter-spacing: 0.06em; color: var(--text-muted, #475569);
                    margin-bottom: 8px;
                }
                #userAvatarProfileModal .avp-loading {
                    padding: 18px; text-align: center; font-size: 0.88rem;
                    color: var(--text-muted, #475569);
                    background: var(--glass-subsurface, rgba(255,255,255,0.65));
                    border-radius: 14px;
                }
                #userAvatarProfileModal .avp-grid {
                    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;
                }
                #userAvatarProfileModal .avp-stat-card {
                    padding: 10px 12px;
                    border-radius: 14px;
                    background: var(--glass-subsurface, rgba(255,255,255,0.75));
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.14));
                    display: flex; flex-direction: column; gap: 2px;
                }
                #userAvatarProfileModal .avp-stat-title {
                    font-size: 0.72rem; font-weight: 700; color: var(--text-muted, #475569);
                }
                #userAvatarProfileModal .avp-stat-value {
                    font-size: 1.18rem; font-weight: 900; color: var(--text-main, #0f172a);
                }
                #userAvatarProfileModal .avp-stat-sub {
                    font-size: 0.7rem; color: var(--text-muted, #64748b);
                }
                #userAvatarProfileModal .avp-single-stat {
                    display: flex; align-items: center; gap: 12px;
                    padding: 13px 14px; border-radius: 14px;
                    background: var(--glass-subsurface, rgba(255,255,255,0.75));
                    border: 1px solid var(--border-card, rgba(15, 23, 42, 0.14));
                }
                #userAvatarProfileModal .avp-single-icon { font-size: 2rem; }
                #userAvatarProfileModal .avp-single-info { display: flex; flex-direction: column; gap: 2px; }
                #userAvatarProfileModal .avp-single-value {
                    font-size: 1.35rem; font-weight: 900; color: var(--text-main, #0f172a);
                }
                #userAvatarProfileModal .avp-customize-btn {
                    width: 100%; margin: 12px 0 0; padding: 12px 14px;
                    border: none; border-radius: var(--btn-radius, 12px);
                    background: linear-gradient(135deg, #8e44ad, #6d28d9);
                    color: #ffffff; font-weight: 800; font-size: 0.9rem;
                    cursor: pointer;
                    box-shadow: 0 6px 18px rgba(109, 40, 217, 0.35);
                }
                #userAvatarProfileModal .avp-customize-btn:hover { filter: brightness(1.06); }
            </style>
            <div class="avp-card" role="dialog" aria-modal="true" aria-label="Ficha de ${esc(target)}">
                <div class="avp-head">
                    <span>${esc(roomTitle)}</span>
                    <button type="button" class="avp-close" id="avpCloseBtn" aria-label="Cerrar">✕</button>
                </div>
                <div class="avp-hero">
                    <div class="avp-avatar-wrap">${renderSvg(target, 92, getConfig(target))}</div>
                    <div class="avp-identity">
                        <h3>${esc(target)}</h3>
                        <span class="avp-rank-pill" style="color:${rankInfo.color};">${rankInfo.label}</span>
                    </div>
                </div>
                <div class="avp-body">
                    ${statsBodyHtml}
                    ${customizeBtnHtml}
                </div>
            </div>`;

            const closeModal = () => modal.classList.add('hidden');
            modal.querySelector('#avpCloseBtn')?.addEventListener('click', closeModal);
            modal.onclick = (e) => { if (e.target === modal) closeModal(); };
            modal.querySelector('#avpCustomizeBtn')?.addEventListener('click', () => {
                closeModal();
                openEditor(target);
            });
        };

        const localMusStats = (roomKey === 'mus' && window.app?.mus && typeof window.app.mus.getPlayerClassificationSummary === 'function')
            ? window.app.mus.getPlayerClassificationSummary(target)
            : null;

        const inferLocalRank = () => {
            if (isSelf && typeof window.app?.getUserRank === 'function') {
                return window.app.getUserRank().code || 'GUEST';
            }
            const admins = window.app?.mus?.adminUsers || ['administrador m', 'administrador g', 'administrador de mus', 'xarlie', 'musero', 'japa'];
            if (admins.includes(target)) return 'ADMIN';
            if (Array.isArray(window.app?.musWhitelist) && window.app.musWhitelist.includes(target)) return 'WHITELIST';
            return 'GUEST';
        };

        if (localMusStats) {
            renderModalContent(false, { rank: inferLocalRank(), roomVisits: 0, musStats: localMusStats }, null);
        } else {
            renderModalContent(true, null, null);
        }
        modal.classList.remove('hidden');

        const socket = window.socket;
        if (!socket || !socket.connected) {
            if (!localMusStats) {
                renderModalContent(false, { rank: inferLocalRank(), roomVisits: 0, musStats: null }, null);
            }
            return;
        }

        socket.emit('getPlayerAvatarProfile', { username: target, room: roomKey, musRoom }, (res) => {
            if (!res || !res.success || !res.profile) {
                if (!localMusStats) {
                    renderModalContent(false, null, res?.error || 'No se pudieron obtener los datos.');
                }
                return;
            }
            const mergedProfile = localMusStats
                ? { ...res.profile, musStats: localMusStats }
                : res.profile;
            renderModalContent(false, mergedProfile, null);
        });
    }

    function sync() {
        const socket = window.socket;
        if (!socket) return;
        socket.emit("getUserAvatars", map => {
            if (!map || typeof map !== "object") return;
            const all = loadAll();
            Object.entries(map).forEach(([u, c]) => { all[nameKey(u)] = clean(c); });
            saveAll(all);
            notify("*", null);
        });
        socket.on("userAvatarUpdated", p => {
            if (!p?.username) return;
            const all = loadAll();
            all[nameKey(p.username)] = clean(p.config);
            saveAll(all);
            notify(nameKey(p.username), clean(p.config));
        });
        socket.on("userAvatarsUpdate", map => {
            if (!map || typeof map !== "object") return;
            const all = loadAll();
            Object.entries(map).forEach(([u, c]) => { all[nameKey(u)] = clean(c); });
            saveAll(all);
            notify("*", null);
        });
    }

    function installGlobalAvatarClickHandler() {
        if (typeof document === 'undefined' || document.__userAvatarClickInstalled) return;
        document.__userAvatarClickInstalled = true;

        if (document.head && !document.getElementById('userAvatarInteractiveStyles')) {
            const st = document.createElement('style');
            st.id = 'userAvatarInteractiveStyles';
            st.textContent = `
                svg[data-avatar-user] {
                    cursor: pointer;
                    transition: transform 0.14s ease, filter 0.14s ease;
                }
                svg[data-avatar-user]:hover {
                    transform: scale(1.08);
                    filter: brightness(1.06);
                }
                #userAvatarEditorModal svg[data-avatar-user],
                #userAvatarProfileModal svg[data-avatar-user] {
                    cursor: default;
                    transform: none !important;
                    filter: none !important;
                }
            `;
            document.head.appendChild(st);
        }

        document.addEventListener('click', (e) => {
            const svgEl = e.target && typeof e.target.closest === 'function'
                ? e.target.closest('svg[data-avatar-user]')
                : null;
            if (!svgEl) return;
            if (svgEl.closest('#userAvatarEditorModal') || svgEl.closest('#userAvatarProfileModal')) return;
            const user = svgEl.getAttribute('data-avatar-user');
            if (!user) return;
            e.preventDefault();
            e.stopPropagation();
            openProfile(user);
        }, true);
    }

    const publicOptions = {};
    Object.entries(OPTIONS).forEach(([k, arr]) => publicOptions[k] = arr.map(([value, label]) => ({ value, label })));
    window.UserAvatar = {
        options: publicOptions,
        CATALOG: OPTIONS,
        DEFAULT_CONFIG: DEFAULT,
        getConfig,
        canEditAvatar,
        render: renderSvg,
        openEditor,
        openProfile,
        onChange: cb => { if (typeof cb === 'function') listeners.add(cb); }
    };

    installGlobalAvatarClickHandler();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { installGlobalAvatarClickHandler(); sync(); });
    else sync();
})();
