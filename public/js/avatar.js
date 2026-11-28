// XarliesArcade — monigotes caricaturescos. El modelo y las opciones canónicas
// proceden de lib/userAvatars.js (duplicadas aquí para renderizado cliente).
(function () {
    'use strict';
    const listeners = new Set();
    const OPTIONS = {
        hairLength: [['muy_corto','Muy corto'],['corto','Corto'],['medio','Medio'],['largo','Largo'],['muy_largo','Muy largo']],
        hairTexture: [['liso','Liso'],['ondulado','Ondulado'],['rizado','Rizado'],['rastas','Rastas']],
        hairColor: [['moreno','Moreno'],['castano_oscuro','Castaño oscuro'],['castano_claro','Castaño claro'],['rubio_oscuro','Rubio oscuro'],['rubio_claro','Rubio claro'],['plateado','Plateado']],
        beard: [['sin_barba','Sin barba'],['tres_dias','Tres días'],['barba','Barba'],['frondosa','Frondosa']],
        glasses: [[false,'Sin gafas'],[true,'Con gafas']],
        faceShape: [['ovalado','Ovalado'],['alargado','Alargado'],['cuadrado','Cuadrado'],['en_v','En V'],['redondo','Redondo']],
        eyeSize: [['pequeno','Pequeños'],['mediano','Medianos'],['grande','Grandes']],
        hairStyle: [['normal','Normal'],['alante','Hacia delante'],['atras','Hacia atrás'],['izquierda','A la izquierda'],['derecha','A la derecha'],['librito','Librito']],
        expression: [['sonriente','😊 Sonriente'],['seria','😐 Seria'],['morritos','😘 Morritos']],
        glassesStyle: [['clasicas','Clásicas'],['redondas','Redondas'],['cuadradas','Cuadradas'],['rectangulares','Rectangulares'],['grandes','Grandes'],['pequenas','Pequeñas'],['sol','De sol']],
        glassesTint: [['transparente','Transparentes'],['gris','Gris'],['azul','Azul'],['rosa','Rosa'],['amarillo','Amarillo']],
        piercing: [['ninguno','Ninguno'],['nariz_aro','Aro nariz'],['nariz_lateral','Lateral nariz'],['septum','Septum'],['oreja_aro','Aro oreja'],['oreja_pendiente','Pendiente'],['labio','Labio'],['ceja','Ceja']],
        tattoo: [['ninguno','Ninguno'],['corazon','Corazón'],['mus','MUS'],['grandes','Grandes'],['chicas','Chicas'],['oros','Oros'],['copas','Copas'],['espadas','Espadas'],['bastos','Bastos'],['corona','Corona'],['trofeo','Trofeo']],
        tattooPosition: [['mejilla_izquierda','Mejilla izquierda'],['mejilla_derecha','Mejilla derecha'],['frente','Frente'],['cuello','Cuello']],
        makeup: [['ninguno','Ninguno'],['labios','Labios'],['sombra','Sombra de ojos'],['delineado','Delineado'],['colorete','Colorete'],['pecas','Pecas']],
        headwear: [['ninguno','Ninguno'],['gorra','Gorra'],['gorro','Gorro'],['casco_moto','Casco de moto'],['auriculares','Auriculares'],['cinta','Cinta pelo'],['corona','Corona']],
        backgroundPattern: [['ninguno','Sin patrón'],['puntos','Puntos'],['rayas','Rayas'],['cuadricula','Cuadrícula'],['palabras','Palabras (privilegiado)']]
    };
    const DEFAULT = {
        hairLength:'corto',hairTexture:'liso',hairColor:'castano_oscuro',beard:'sin_barba',glasses:false,faceShape:'ovalado',eyeSize:'mediano',hairStyle:'normal',
        expression:'sonriente',glassesStyle:'clasicas',glassesColor:'#263449',glassesTint:'transparente',piercing:'ninguno',piercingColor:'#d9dce3',
        tattoo:'ninguno',tattooPosition:'mejilla_izquierda',tattooColor:'#263449',makeup:'ninguno',makeupColor:'#e879a5',headwear:'ninguno',headwearColor:'#8e44ad',
        backgroundColor:'transparent',backgroundPattern:'ninguno',backgroundText:'MUS'
    };
    const COLORS = {moreno:'#211b1b',castano_oscuro:'#70452b',castano_claro:'#a66a3f',rubio_oscuro:'#b58a36',rubio_claro:'#e7c96b',plateado:'#cbd5e1'};
    const ALLOWED_COLORS = /^#[0-9a-f]{6}$/i;
    const nameKey = n => String(n || '').trim().toLowerCase();
    function clean(cfg) {
        const src = cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {};
        const out = { ...DEFAULT };
        Object.keys(OPTIONS).forEach(k => { if (OPTIONS[k].some(([v]) => v === src[k])) out[k] = src[k]; });
        out.glasses = typeof src.glasses === 'boolean' ? src.glasses : DEFAULT.glasses;
        ['glassesColor','piercingColor','tattooColor','makeupColor','headwearColor'].forEach(k => { if (typeof src[k] === 'string' && ALLOWED_COLORS.test(src[k])) out[k] = src[k]; });
        if (src.backgroundColor === 'transparent' || (typeof src.backgroundColor === 'string' && ALLOWED_COLORS.test(src.backgroundColor))) out.backgroundColor = src.backgroundColor;
        if (typeof src.backgroundText === 'string' && /^[\p{L}\p{N} _.-]{1,16}$/u.test(src.backgroundText.trim())) out.backgroundText = src.backgroundText.trim();
        return out;
    }
    function escapeXml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c])); }
    function renderSvg(name, size = 36, override = null) {
        const c = override ? clean(override) : getConfig(name), hair = COLORS[c.hairColor] || COLORS.castano_oscuro;
        const rx = c.faceShape === 'cuadrado' ? 29 : c.faceShape === 'redondo' ? 35 : c.faceShape === 'alargado' ? 27 : 31;
        const ry = c.faceShape === 'alargado' ? 39 : 35;
        const eyeR = c.eyeSize === 'pequeno' ? 2.8 : c.eyeSize === 'grande' ? 5 : 3.8;
        const bg = c.backgroundColor === 'transparent' ? '' : `<rect x="2" y="2" width="96" height="96" rx="25" fill="${c.backgroundColor}"/>`;
        let pattern = '';
        if (c.backgroundPattern === 'puntos') pattern = '<g fill="#ffffff" opacity=".24"><circle cx="15" cy="18" r="3"/><circle cx="82" cy="24" r="4"/><circle cx="18" cy="78" r="4"/><circle cx="82" cy="80" r="3"/></g>';
        if (c.backgroundPattern === 'rayas') pattern = '<path d="M0 75L75 0M25 100L100 25" stroke="#ffffff" stroke-width="8" opacity=".18"/>';
        if (c.backgroundPattern === 'cuadricula') pattern = '<path d="M0 25H100M0 50H100M0 75H100M25 0V100M50 0V100M75 0V100" stroke="#ffffff" stroke-width="1.5" opacity=".2"/>';
        if (c.backgroundPattern === 'palabras') pattern = `<text x="50" y="18" text-anchor="middle" font-size="8" font-weight="900" fill="#ffffff" opacity=".35">${escapeXml(c.backgroundText)}</text><text x="50" y="94" text-anchor="middle" font-size="8" font-weight="900" fill="#ffffff" opacity=".35">${escapeXml(c.backgroundText)}</text>`;
        const hairBack = c.hairLength === 'muy_corto' ? '' : `<path d="M${50-rx-3} 48 Q${50-rx-9} 7 50 9 Q${50+rx+9} 7 ${50+rx+3} 48 L${50+rx-3} 68 Q50 88 ${50-rx+3} 68Z" fill="${hair}" stroke="#382719" stroke-width="2.5"/>`;
        const face = `<ellipse cx="50" cy="49" rx="${rx}" ry="${ry}" fill="#ffd2a6" stroke="#253044" stroke-width="3"/>`;
        let fringe = `<path d="M${50-rx} 39 Q${50-rx+2} 8 50 12 Q${50+rx-2} 8 ${50+rx} 39 Q50 23 ${50-rx} 39Z" fill="${hair}" stroke="#382719" stroke-width="2.5"/>`;
        if (c.hairStyle === 'atras') fringe = `<path d="M${50-rx} 35 Q50 5 ${50+rx} 35 L${50+rx-5} 25 Q50 15 ${50-rx+5} 25Z" fill="${hair}" stroke="#382719" stroke-width="2.5"/>`;
        if (c.hairStyle === 'librito') fringe = `<path d="M${50-rx} 37 Q${50-rx} 9 50 13 Q${50+rx} 9 ${50+rx} 37 Q55 22 50 18 Q45 22 ${50-rx} 37Z" fill="${hair}" stroke="#382719" stroke-width="2.5"/>`;
        const eyes = c.expression === 'seria' ? `<path d="M34 43l12 2M54 45l12-2" stroke="#263449" stroke-width="3" stroke-linecap="round"/><circle cx="40" cy="51" r="${eyeR}" fill="#263449"/><circle cx="60" cy="51" r="${eyeR}" fill="#263449"/>` : `<circle cx="40" cy="48" r="${eyeR}" fill="#263449"/><circle cx="60" cy="48" r="${eyeR}" fill="#263449"/>`;
        const mouth = c.expression === 'seria' ? '<path d="M42 70H58" stroke="#8d4435" stroke-width="3.5" stroke-linecap="round"/>' : c.expression === 'morritos' ? '<ellipse cx="50" cy="69" rx="6" ry="4.5" fill="#b85b58" stroke="#8d4435" stroke-width="1.5"/>' : '<path d="M39 66 Q50 79 61 66" fill="none" stroke="#8d4435" stroke-width="3.5" stroke-linecap="round"/>';
        let glasses = '';
        if (c.glasses) {
            const round = ['redondas','sol'].includes(c.glassesStyle), big = c.glassesStyle === 'grandes', small = c.glassesStyle === 'pequenas';
            const w = big ? 22 : small ? 15 : 19, h = round ? w : 15, col = c.glassesColor;
            const lens = c.glassesTint === 'transparente' ? '#ffffff' : ({gris:'#64748b',azul:'#60a5fa',rosa:'#f9a8d4',amarillo:'#fde68a'}[c.glassesTint]);
            glasses = `<g stroke="${col}" stroke-width="3.2" fill="${lens}" fill-opacity="${c.glassesStyle==='sol'?.72:.16}"><rect x="${40-w/2}" y="42" width="${w}" height="${h}" rx="${round?h/2:5}"/><rect x="${60-w/2}" y="42" width="${w}" height="${h}" rx="${round?h/2:5}"/><path d="M${40+w/2} 48H${60-w/2}" fill="none"/></g>`;
        }
        let beard = '';
        if (c.beard !== 'sin_barba') beard = `<path d="M${50-rx+7} 64 Q50 ${c.beard==='frondosa'?103:88} ${50+rx-7} 64 Q65 83 50 82 Q35 83 ${50-rx+7} 64Z" fill="${hair}" opacity=".9"/>`;
        let tattoo = '';
        if (c.tattoo !== 'ninguno') {
            const pos = c.tattooPosition === 'mejilla_derecha' ? [69,65] : c.tattooPosition === 'frente' ? [50,29] : c.tattooPosition === 'cuello' ? [50,91] : [31,65];
            const symbol = ({corazon:'♥',mus:'M',grandes:'♠',chicas:'♣',oros:'♦',copas:'♥',espadas:'♠',bastos:'♣',corona:'♛',trofeo:'♜'}[c.tattoo]);
            tattoo = `<text x="${pos[0]}" y="${pos[1]}" text-anchor="middle" font-size="${c.tattoo==='mus'?8:12}" font-weight="900" fill="${c.tattooColor}">${symbol}</text>`;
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
        let hat = '';
        if (c.headwear === 'gorra') hat = `<path d="M20 31Q25 5 50 9Q75 5 80 31Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="3"/><path d="M48 30Q72 26 86 36Q68 42 48 34Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2"/>`;
        if (c.headwear === 'gorro') hat = `<path d="M22 34Q25 5 50 8Q75 5 78 34Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="3"/><path d="M22 31H78V39H22Z" fill="#ffffff" stroke="#263449" stroke-width="2"/>`;
        if (c.headwear === 'casco_moto') hat = `<path d="M18 45Q14 5 50 5Q87 5 82 48L70 45L67 29Q50 17 31 30L29 46Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="3"/><path d="M30 33Q50 20 70 33" stroke="#dbeafe" stroke-width="5" fill="none"/>`;
        if (c.headwear === 'auriculares') hat = '<path d="M22 50V38Q22 10 50 10Q78 10 78 38V50" stroke="#263449" stroke-width="7" fill="none"/><rect x="15" y="43" width="12" height="22" rx="5" fill="#8e44ad"/><rect x="73" y="43" width="12" height="22" rx="5" fill="#8e44ad"/>';
        if (c.headwear === 'cinta') hat = `<path d="M20 34Q50 12 80 34" stroke="${c.headwearColor}" stroke-width="7" fill="none"/>`;
        if (c.headwear === 'corona') hat = `<path d="M28 25L33 10L43 21L50 7L57 21L67 10L72 25Z" fill="${c.headwearColor}" stroke="#263449" stroke-width="2.5"/>`;
        const hairLengthExtra = c.hairLength === 'muy_largo' ? '<path d="M22 40Q12 72 24 91M78 40Q88 72 76 91" stroke="'+hair+'" stroke-width="8" fill="none" stroke-linecap="round"/>' : c.hairLength === 'largo' ? '<path d="M22 43Q17 65 26 79M78 43Q83 65 74 79" stroke="'+hair+'" stroke-width="6" fill="none" stroke-linecap="round"/>' : '';
        return `<svg width="${Number(size)||36}" height="${Number(size)||36}" viewBox="0 0 100 100" role="img" aria-label="Monigote de ${escapeXml(name)}" xmlns="http://www.w3.org/2000/svg">${bg}${pattern}${hairBack}${hairLengthExtra}<path d="M39 79Q50 88 61 79L66 100H34Z" fill="#8e44ad" stroke="#263449" stroke-width="2.5"/><circle cx="50" cy="91" r="3" fill="#ffd2a6"/>${face}${fringe}<path d="M18 49Q8 43 14 57Q18 64 22 59M82 49Q92 43 86 57Q82 64 78 59" fill="#ffd2a6" stroke="#263449" stroke-width="2.5"/>${makeup}${eyes}${mouth}${beard}${tattoo}${glasses}${piercing}${hat}</svg>`;
    }
    function loadAll() { try { return JSON.parse(localStorage.getItem('arcade_user_avatars_v2') || '{}'); } catch (_) { return {}; } }
    function saveAll(map) { try { localStorage.setItem('arcade_user_avatars_v2', JSON.stringify(map)); } catch (_) {} }
    function getConfig(name) { const key = nameKey(name), all = loadAll(); return clean(all[key]); }
    function notify(user, cfg) { listeners.forEach(fn => { try { fn(user, cfg); } catch (_) {} }); }
    function canEditAvatar(target) {
        const app = window.app; if (!app || !app.isAuthenticatedUser) return false;
        const me = nameKey(app.myPlayerName), who = nameKey(target || me);
        const rank = typeof app.getUserRank === 'function' ? app.getUserRank() : { code: 'REGISTERED' };
        return !!me && (me === who || rank.code === 'ADMIN');
    }
    function openEditor(playerName) {
        const target = nameKey(playerName || window.app?.myPlayerName); if (!target) return;
        if (!canEditAvatar(target)) { if (typeof window.app?.auth?.openRegister === 'function') window.app.auth.openRegister(); return; }
        let modal = document.getElementById('userAvatarEditorModal');
        if (!modal) { modal = document.createElement('div'); modal.id = 'userAvatarEditorModal'; modal.className = 'modal-overlay'; modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.78);z-index:100000;display:flex;align-items:center;justify-content:center;padding:12px;'; document.body.appendChild(modal); }
        let draft = getConfig(target), tab = 'expression';
        const groups = [
            ['expression','😊 Cara'],['hairColor','🎨 Pelo'],['glasses','👓 Gafas sí/no'],['glassesStyle','🕶️ Estilo gafas'],['glassesTint','🌈 Cristales'],['piercing','💎 Piercings'],['tattoo','🃏 Tatuajes'],['tattooPosition','📍 Posición tattoo'],['makeup','💄 Maquillaje'],['headwear','🧢 Cabeza'],['backgroundPattern','🖼️ Fondo'],['faceShape','🙂 Rostro'],['hairLength','📏 Longitud'],['hairTexture','🌀 Textura'],['hairStyle','💇 Peinado'],['beard','🧔 Barba'],['eyeSize','👀 Ojos']
        ];
        const render = () => {
            const privileged = ['WHITELIST','ADMIN'].includes(window.app?.getUserRank?.()?.code);
            const opts = (OPTIONS[tab] || []).filter(([v]) => !(tab === 'backgroundPattern' && v !== 'ninguno' && !privileged));
            const preview = renderSvg(target, 126, draft);
            modal.innerHTML = `<div style="width:100%;max-width:560px;max-height:92vh;overflow:auto;background:#d7d7d7;color:#172033;border:3px solid #fff;border-radius:26px;padding:16px;box-shadow:0 15px 50px #0008;font-family:inherit"><header style="display:flex;justify-content:space-between;align-items:center"><h3 style="color:#a55eea;margin:4px 0 12px">🧑 Personalizar Monigote</h3><button id="avClose" type="button" style="width:auto">✕</button></header><div style="display:flex;align-items:center;gap:14px;background:#354052;color:#eaf0fa;border:2px solid #a55eea;border-radius:18px;padding:12px;margin-bottom:12px"><div>${preview}</div><div><b>${escapeXml(target)}</b><div style="font-size:.85em;opacity:.8">Tu monigote, con su estilo cómico de siempre</div></div></div><div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">${groups.map(([id,label])=>`<button type="button" data-tab="${id}" style="width:auto;padding:7px 9px;border-radius:12px;background:${tab===id?'#a55eea':'#263449'};color:white">${label}</button>`).join('')}</div><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">${opts.map(([v,label])=>`<button type="button" data-opt="${String(v)}" style="padding:10px;border-radius:12px;background:${draft[tab]===v?'#ead9ff':'#263449'};color:${draft[tab]===v?'#263449':'white'};border:2px solid ${draft[tab]===v?'#a55eea':'#536174'}">${label}</button>`).join('')}</div><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px"><label>Color gafas <input type="color" id="avGlassesColor" value="${draft.glassesColor}"></label><label>Color accesorio <input type="color" id="avHeadColor" value="${draft.headwearColor}"></label><label>Color tatuaje <input type="color" id="avTattooColor" value="${draft.tattooColor}"></label><label>Color maquillaje <input type="color" id="avMakeupColor" value="${draft.makeupColor}"></label><label>Fondo <input type="color" id="avBgColor" value="${draft.backgroundColor==='transparent'?'#ffffff':draft.backgroundColor}"></label><button type="button" id="avTransparent">Fondo transparente</button><label>Texto patrón <input id="avBgText" maxlength="16" value="${escapeXml(draft.backgroundText)}"></label></div><div style="display:flex;gap:8px;margin-top:14px"><button type="button" id="avReset" style="flex:1">Restablecer</button><button type="button" id="avSave" style="flex:1;background:#2ed573;color:#14202b;font-weight:bold">Guardar monigote</button></div></div>`;
            modal.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render();});
            modal.querySelectorAll('[data-opt]').forEach(b=>b.onclick=()=>{const v=b.dataset.opt;draft[tab]=tab==='glasses'?(v==='true'):v;if(tab==='glassesStyle')draft.glasses=true;render();});
            modal.querySelector('#avClose').onclick=()=>modal.classList.add('hidden');
            [['avGlassesColor','glassesColor'],['avHeadColor','headwearColor'],['avTattooColor','tattooColor'],['avMakeupColor','makeupColor'],['avBgColor','backgroundColor']].forEach(([id,key])=>modal.querySelector('#'+id).onchange=e=>{draft[key]=e.target.value;render();});
            modal.querySelector('#avBgText').onchange=e=>{draft.backgroundText=e.target.value;render();};
            modal.querySelector('#avTransparent').onclick=()=>{draft.backgroundColor='transparent';render();};
            modal.querySelector('#avReset').onclick=()=>{draft={...DEFAULT};render();};
            modal.querySelector('#avSave').onclick=()=>{const cfg=clean(draft);if(cfg.backgroundPattern==='palabras'&&!privileged)cfg.backgroundPattern='ninguno';const socket=window.socket; if(!socket?.connected){alert('No hay conexión con el servidor. No se ha guardado.');return;}socket.emit('saveUserAvatar',{username:target,config:cfg},res=>{if(!res?.success){alert(res?.error||'No se pudo guardar el monigote.');return;}const all=loadAll();all[target]=cfg;saveAll(all);notify(target,cfg);modal.classList.add('hidden');});};
        };
        render(); modal.classList.remove('hidden');
    }
    function sync() {
        const socket=window.socket;if(!socket)return;
        socket.emit('getUserAvatars',map=>{if(!map||typeof map!=='object')return;const all=loadAll();Object.entries(map).forEach(([u,c])=>all[nameKey(u)]=clean(c));saveAll(all);notify('*',null);});
        socket.on('userAvatarUpdated',p=>{if(!p?.username)return;const all=loadAll();all[nameKey(p.username)]=clean(p.config);saveAll(all);notify(nameKey(p.username),clean(p.config));});
        socket.on('userAvatarsUpdate',map=>{if(!map||typeof map!=='object')return;const all=loadAll();Object.entries(map).forEach(([u,c])=>all[nameKey(u)]=clean(c));saveAll(all);notify('*',null);});
    }
    const publicOptions={};Object.entries(OPTIONS).forEach(([k,arr])=>publicOptions[k]=arr.map(([value,label])=>({value,label})));
    window.UserAvatar={options:publicOptions,CATALOG:OPTIONS,DEFAULT_CONFIG:DEFAULT,getConfig,canEditAvatar,render:renderSvg,openEditor,onChange:cb=>{if(typeof cb==='function')listeners.add(cb);}};
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync);else sync();
})();
