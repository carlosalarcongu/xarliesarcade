#!/usr/bin/env python3
"""Genera un editor HTML local para digitalizar provincias sobre un mapa.

Uso:
  python3 crear_editor_poligonos.py public/img/games/iceMap.png --map-id ice --out /tmp/ice-editor.html
  python3 crear_editor_poligonos.py public/img/games/volcanicMap.png --map-id volcanic --out /tmp/volcanic-editor.html

El HTML resultante contiene la imagen incrustada y funciona sin servidor ni librerías
JavaScript externas. Permite dibujar polígonos y exportar JSON y SVG.
"""

from __future__ import annotations

import argparse
import base64
import html
import mimetypes
import sys
from pathlib import Path


HTML_TEMPLATE = r'''<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Editor de provincias — __MAP_ID__</title>
<style>
:root { color-scheme: dark; --bg:#101722; --panel:#182333; --line:#2c3d53; --text:#edf3fa; --muted:#a9b8ca; --accent:#54c7ff; }
* { box-sizing:border-box; }
body { margin:0; background:var(--bg); color:var(--text); font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif; }
header { padding:14px 18px; border-bottom:1px solid var(--line); display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
header h1 { margin:0; font-size:18px; }
header span { color:var(--muted); }
main { display:grid; grid-template-columns:minmax(0,1fr) 320px; min-height:calc(100vh - 60px); }
#stage { min-width:0; padding:14px; display:flex; align-items:center; justify-content:center; overflow:auto; }
#canvasWrap { position:relative; line-height:0; max-width:100%; }
canvas { display:block; max-width:100%; max-height:calc(100vh - 100px); width:auto; height:auto; cursor:crosshair; border:1px solid #53677d; box-shadow:0 12px 40px #0008; }
aside { background:var(--panel); border-left:1px solid var(--line); padding:16px; overflow:auto; }
section { border-bottom:1px solid var(--line); padding-bottom:14px; margin-bottom:14px; }
h2 { font-size:14px; margin:0 0 9px; }
label { display:block; color:var(--muted); font-size:12px; margin:8px 0 4px; }
input[type=text] { width:100%; border:1px solid var(--line); background:#0f1824; color:var(--text); padding:9px; border-radius:7px; }
.checks { display:flex; gap:14px; margin:10px 0; color:var(--muted); }
button { border:1px solid var(--line); color:var(--text); background:#24354a; padding:9px 11px; border-radius:7px; cursor:pointer; font-weight:600; }
button:hover { border-color:var(--accent); }
button.primary { background:#12628a; border-color:#238cba; }
button.danger { background:#542b35; }
.buttons { display:flex; flex-wrap:wrap; gap:7px; margin-top:9px; }
.hint { color:var(--muted); font-size:12px; }
#status { color:#9ee6ff; min-height:34px; margin-top:8px; }
#items { display:flex; flex-direction:column; gap:6px; max-height:30vh; overflow:auto; }
.item { display:flex; align-items:center; gap:8px; padding:7px; background:#101a27; border:1px solid var(--line); border-radius:6px; }
.item small { color:var(--muted); display:block; }
.item button { margin-left:auto; padding:5px 7px; }
kbd { background:#0d1520; border:1px solid var(--line); padding:1px 5px; border-radius:4px; color:#fff; }
@media(max-width:850px) { main { grid-template-columns:1fr; } aside { border-left:0; border-top:1px solid var(--line); } canvas { max-height:65vh; } }
</style>
</head>
<body>
<header><h1>Editor de provincias</h1><span>Mapa: __MAP_ID__ · Imagen: __WIDTH__ × __HEIGHT__ px</span></header>
<main>
<div id="stage"><div id="canvasWrap"><canvas id="map"></canvas></div></div>
<aside>
<section>
<h2>1. Dibujar una provincia</h2>
<p class="hint">Haz clic alrededor del borde interior de una provincia para marcar sus vértices. No necesitas poner muchos puntos: sigue las curvas principales y evita incluir el grosor de la línea fronteriza.</p>
<label for="pid">ID de provincia</label><input id="pid" type="text" value="province_01">
<label for="pname">Nombre</label><input id="pname" type="text" value="Provincia 01">
<label for="zone">Zona inicial / equipo</label><input id="zone" type="text" placeholder="zone_01 (vacío si es neutral)">
<div class="checks"><label><input id="capital" type="checkbox"> Capital</label><label><input id="neutral" type="checkbox"> Neutral</label></div>
<div class="buttons">
<button class="primary" id="close">Cerrar y añadir polígono</button>
<button id="undo">Deshacer punto</button>
<button id="clear">Borrar dibujo actual</button>
</div>
<div id="status">Haz clic en el mapa para empezar a dibujar.</div>
</section>
<section>
<h2>2. Provincias digitalizadas (<span id="count">0</span>)</h2>
<div id="items"></div>
<p class="hint">Puedes eliminar una provincia de la lista para volver a dibujarla. El orden de creación no determina el orden de los turnos ni la propiedad.</p>
</section>
<section>
<h2>3. Exportar</h2>
<div class="buttons">
<button class="primary" id="json">Descargar JSON</button>
<button id="svg">Descargar SVG</button>
<button id="preview">Descargar vista previa PNG</button>
</div>
<p class="hint">El JSON guarda coordenadas normalizadas entre 0 y 1, coordenadas en píxeles, centro aproximado y una lista de vecinos vacía para completar después.</p>
</section>
<section>
<h2>Atajos</h2>
<p class="hint"><kbd>Click</kbd> añadir vértice · <kbd>U</kbd> deshacer · <kbd>Enter</kbd> cerrar polígono · <kbd>Esc</kbd> limpiar dibujo actual</p>
</section>
</aside>
</main>
<script>
const MAP_ID = __MAP_ID_JSON__;
const IMAGE_DATA = '__IMAGE_DATA__';
const IMAGE_MIME = '__IMAGE_MIME__';
const W = __WIDTH__, H = __HEIGHT__;
const img = new Image(); img.src = `data:${IMAGE_MIME};base64,${IMAGE_DATA}`;
const canvas = document.getElementById('map');
const ctx = canvas.getContext('2d');
canvas.width = W; canvas.height = H;
let points = [];
let provinces = [];
const palette = ['#ff5555','#ff9b35','#f4d94c','#5bd66a','#2fd6a4','#35c9e8','#4389ff','#ba65ef','#d0d5df'];
function draw() {
  if (!img.complete) return;
  ctx.clearRect(0,0,W,H); ctx.drawImage(img,0,0,W,H);
  provinces.forEach((p,i) => {
    const pts = p.pixelPolygon;
    ctx.beginPath(); pts.forEach((v,j)=> j ? ctx.lineTo(v[0],v[1]) : ctx.moveTo(v[0],v[1])); ctx.closePath();
    ctx.fillStyle = palette[i%palette.length] + '26'; ctx.fill();
    ctx.strokeStyle = palette[i%palette.length]; ctx.lineWidth = Math.max(3,W/350); ctx.stroke();
    const c=p.centroidPixels; ctx.fillStyle='#fff'; ctx.font=`bold ${Math.max(14,W/45)}px sans-serif`; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.lineWidth=4; ctx.strokeStyle='#101722'; ctx.strokeText(p.id,c[0],c[1]); ctx.fillText(p.id,c[0],c[1]);
  });
  if (points.length) {
    ctx.beginPath(); points.forEach((p,i)=> i ? ctx.lineTo(p[0],p[1]) : ctx.moveTo(p[0],p[1]));
    ctx.strokeStyle='#ffffff'; ctx.lineWidth=Math.max(2,W/500); ctx.stroke();
    points.forEach((p,i)=>{ctx.beginPath();ctx.arc(p[0],p[1],Math.max(4,W/180),0,Math.PI*2);ctx.fillStyle='#ffe45c';ctx.fill();ctx.strokeStyle='#111';ctx.lineWidth=2;ctx.stroke();ctx.fillStyle='#111';ctx.font=`bold ${Math.max(10,W/90)}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(i+1),p[0],p[1]);});
  }
}
img.onload=draw;
function canvasPoint(ev) { const r=canvas.getBoundingClientRect(); return [Math.max(0,Math.min(W,(ev.clientX-r.left)*W/r.width)),Math.max(0,Math.min(H,(ev.clientY-r.top)*H/r.height))]; }
canvas.addEventListener('click',ev=>{points.push(canvasPoint(ev));status(`Vértices actuales: ${points.length}. Cierra el polígono cuando hayas recorrido toda la frontera.`);draw();});
canvas.addEventListener('contextmenu',ev=>{ev.preventDefault();undo();});
function status(s){document.getElementById('status').textContent=s;}
function undo(){if(points.length){points.pop();draw();status(`Punto eliminado. Quedan ${points.length} vértices.`);}}
function clearCurrent(){points=[];draw();status('Dibujo actual borrado.');}
function polygonCentroid(poly){let a=0,cx=0,cy=0;for(let i=0;i<poly.length;i++){const [x0,y0]=poly[i], [x1,y1]=poly[(i+1)%poly.length];const cross=x0*y1-x1*y0;a+=cross;cx+=(x0+x1)*cross;cy+=(y0+y1)*cross;}a*=0.5;if(Math.abs(a)<1e-8){return [poly.reduce((s,p)=>s+p[0],0)/poly.length,poly.reduce((s,p)=>s+p[1],0)/poly.length];}return [cx/(6*a),cy/(6*a)];}
function closePolygon(){
 if(points.length<3){status('Necesitas al menos 3 vértices.');return;}
 const id=document.getElementById('pid').value.trim();
 if(!id){status('El ID no puede estar vacío.');return;}
 if(provinces.some(p=>p.id===id)){status('Ya existe una provincia con ese ID.');return;}
 const c=polygonCentroid(points); const minX=Math.min(...points.map(p=>p[0])),maxX=Math.max(...points.map(p=>p[0])),minY=Math.min(...points.map(p=>p[1])),maxY=Math.max(...points.map(p=>p[1]));
 const norm=points.map(([x,y])=>[Number((x/W).toFixed(6)),Number((y/H).toFixed(6))]);
 provinces.push({id,name:document.getElementById('pname').value.trim()||id,zoneId:document.getElementById('zone').value.trim()||null,neutral:document.getElementById('neutral').checked,capital:document.getElementById('capital').checked,polygon:norm,pixelPolygon:points.map(p=>p.map(v=>Number(v.toFixed(2)))),centroid:[Number((c[0]/W).toFixed(6)),Number((c[1]/H).toFixed(6))],centroidPixels:c.map(v=>Number(v.toFixed(2))),bounds:{minX:Number((minX/W).toFixed(6)),minY:Number((minY/H).toFixed(6)),maxX:Number((maxX/W).toFixed(6)),maxY:Number((maxY/H).toFixed(6))},neighbors:[]});
 points=[]; renderList(); draw();
 const n=provinces.length+1;document.getElementById('pid').value=`province_${String(n).padStart(2,'0')}`;document.getElementById('pname').value=`Provincia ${String(n).padStart(2,'0')}`;document.getElementById('capital').checked=false;document.getElementById('neutral').checked=false;
 status(`Provincia añadida. Total: ${provinces.length}. Dibuja la siguiente.`);
}
function renderList(){document.getElementById('count').textContent=provinces.length;const el=document.getElementById('items');el.innerHTML='';provinces.forEach((p,i)=>{const d=document.createElement('div');d.className='item';const t=document.createElement('div');const b=document.createElement('b');b.textContent=p.id;const sm=document.createElement('small');sm.textContent=`${p.name} · ${p.neutral?'Neutral':(p.zoneId||'Sin zona')}${p.capital?' · Capital':''}`;t.append(b,sm);const del=document.createElement('button');del.className='danger';del.textContent='Eliminar';del.onclick=()=>{provinces.splice(i,1);renderList();draw();status('Provincia eliminada.');};d.append(t,del);el.append(d);});}
function download(name,blob){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
function jsonData(){return {schemaVersion:'1.0',mapId:MAP_ID,image:{file:'__SOURCE_NAME__',width:W,height:H,aspectRatio:Number((W/H).toFixed(6))},coordinateSystem:'normalized-0-to-1; origin top-left; x right; y down',provinceCount:provinces.length,provinces:provinces.map(({pixelPolygon,centroidPixels,...p})=>p),notes:['neighbors está vacío y debe rellenarse/validarse manualmente.','Las coordenadas normalizadas son relativas a la imagen original.','Comprobar que los polígonos no se solapan y cubren las provincias previstas.']};}
document.getElementById('json').onclick=()=>download(`${MAP_ID}_provinces.json`,new Blob([JSON.stringify(jsonData(),null,2)],{type:'application/json'}));
document.getElementById('svg').onclick=()=>{let body=provinces.map((p,i)=>`<polygon id="${esc(p.id)}" data-zone="${esc(p.zoneId||'')}" points="${p.pixelPolygon.map(p=>p.join(',')).join(' ')}" fill="none" stroke="${palette[i%palette.length]}" stroke-width="4"/>`).join('\n');const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">\n${body}\n</svg>`;download(`${MAP_ID}_provinces.svg`,new Blob([svg],{type:'image/svg+xml'}));};
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));}
document.getElementById('preview').onclick=()=>{const out=document.createElement('canvas');out.width=W;out.height=H;const c=out.getContext('2d');c.drawImage(img,0,0);provinces.forEach((p,i)=>{c.beginPath();p.pixelPolygon.forEach((v,j)=>j?c.lineTo(...v):c.moveTo(...v));c.closePath();c.fillStyle=palette[i%palette.length]+'35';c.fill();c.strokeStyle=palette[i%palette.length];c.lineWidth=Math.max(3,W/350);c.stroke();});out.toBlob(b=>download(`${MAP_ID}_preview.png`,b),'image/png');};
document.getElementById('close').onclick=closePolygon;
document.getElementById('undo').onclick=undo;
document.getElementById('clear').onclick=clearCurrent;
window.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();closePolygon();}else if(ev.key.toLowerCase()==='u' && !['INPUT'].includes(document.activeElement.tagName)){undo();}else if(ev.key==='Escape'){clearCurrent();}});
</script>
</body>
</html>'''


def main() -> int:
    parser = argparse.ArgumentParser(description="Genera un editor visual para trazar polígonos de provincias y exportarlos a JSON/SVG.")
    parser.add_argument("image", type=Path, help="Imagen individual del mapa (PNG/JPG/WebP)")
    parser.add_argument("--map-id", required=True, help="Identificador del mapa, por ejemplo ice o volcanic")
    parser.add_argument("--out", type=Path, default=None, help="HTML de salida (por defecto: <map-id>_editor.html)")
    parser.add_argument("--split", choices=["vertical", "horizontal"], default=None, help="Divide una imagen compuesta en dos mitades")
    parser.add_argument("--panel", choices=["left", "right", "top", "bottom"], default=None, help="Mitad que se extrae cuando se usa --split")
    args = parser.parse_args()

    image_path = args.image.expanduser().resolve()
    if not image_path.is_file():
        print(f"ERROR: no existe la imagen: {image_path}", file=sys.stderr)
        return 2

    mime, _ = mimetypes.guess_type(image_path.name)
    if not mime or not mime.startswith("image/"):
        print("ERROR: formato de imagen no reconocido. Usa PNG, JPG o WebP.", file=sys.stderr)
        return 2

    try:
        from PIL import Image
        with Image.open(image_path) as im:
            im.load()
            if args.split:
                if args.panel is None:
                    parser.error("--split requiere --panel")
                if args.split == "vertical":
                    if args.panel not in ("left", "right"):
                        parser.error("Para --split vertical usa --panel left o right")
                    mid = im.width // 2
                    box = (0, 0, mid, im.height) if args.panel == "left" else (mid, 0, im.width, im.height)
                else:
                    if args.panel not in ("top", "bottom"):
                        parser.error("Para --split horizontal usa --panel top o bottom")
                    mid = im.height // 2
                    box = (0, 0, im.width, mid) if args.panel == "top" else (0, mid, im.width, im.height)
                im = im.crop(box)
                # Normaliza el recorte a PNG incrustado, sin crear archivos intermedios.
                import io
                buffer = io.BytesIO()
                im.save(buffer, format="PNG")
                image_bytes = buffer.getvalue()
                mime = "image/png"
                width, height = im.size
            else:
                width, height = im.size
                image_bytes = image_path.read_bytes()
    except ImportError:
        print("ERROR: falta Pillow. Instálalo con: python3 -m pip install Pillow", file=sys.stderr)
        return 2
    except Exception as exc:
        print(f"ERROR: no se pudo abrir la imagen: {exc}", file=sys.stderr)
        return 2

    image_b64 = base64.b64encode(image_bytes).decode("ascii")
    out_path = args.out or Path(f"{args.map_id}_editor.html")
    out_path = out_path.expanduser().resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    replacements = {
        "__MAP_ID__": html.escape(args.map_id),
        "__MAP_ID_JSON__": __import__("json").dumps(args.map_id),
        "__WIDTH__": str(width),
        "__HEIGHT__": str(height),
        "__IMAGE_DATA__": image_b64,
        "__IMAGE_MIME__": mime,
        "__SOURCE_NAME__": html.escape(image_path.name + (f" [{args.panel}]" if args.split else "")),
    }
    page = HTML_TEMPLATE
    for token, value in replacements.items():
        page = page.replace(token, value)
    out_path.write_text(page, encoding="utf-8")

    print("Editor creado correctamente:")
    print(f"  {out_path}")
    print(f"Imagen: {width} x {height} px ({mime})")
    print("Abre el archivo HTML en Chrome, Firefox o Edge.")
    print("Dibuja cada provincia y exporta el JSON y el SVG desde el panel lateral.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
