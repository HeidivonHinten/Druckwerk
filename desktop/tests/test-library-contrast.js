const fs=require('fs'),path=require('path'),assert=require('assert');
const D=path.join(__dirname,'..'),A=path.join(__dirname,'../../druckarchiv-android');
const gen=require(path.join(A,'assets/www/generator.js'));
const required=['Zuhause','Haus','Werkstatt','Büro','Garage','Auto','Fahrrad','Garten','Bad','Küche','Kinder','Tiere','Elektronik','Modellbau','Camping','Sport','Schule','Lager/Ordnung','Reparatur/Ersatzteile','Saison/Deko','Grundformen/Baukasten','Haken'];
assert.ok(gen.GEN_TEMPLATES.length>=58,'mind. 58 Vorlagen');
assert.ok(gen.GEN_CATALOG.length>=1048,'mind. 1048 Varianten');
assert.ok(new Set(gen.GEN_CATALOG.map(v=>v.category)).size>=48,'mind. 48 Kategorien');
assert.ok(new Set(gen.GEN_CATALOG.map(v=>v.category+'/'+v.sub)).size>=198,'mind. 198 Unterordner');
for(const c of required) assert.ok(gen.GEN_CATALOG.some(v=>v.category===c),'Kategorie '+c);
assert.ok(gen.genCatalogSearch('Kopfhörer','Haken').length>0);
assert.ok(gen.genCatalogSearch('Garage','Garage').length>0);
const t0=Date.now();
for(const v of gen.GEN_CATALOG){const r=gen.generatePart(v.template,v.params,'s1');assert.ok(r.ok,v.id+' '+r.errors);}
assert.ok(Date.now()-t0<10000,'Alle Varianten erzeugen <10s');
function lum(hex){const c=hex.replace('#','');const v=[0,2,4].map(i=>parseInt(c.substr(i,2),16)/255).map(x=>x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4));return .2126*v[0]+.7152*v[1]+.0722*v[2];}
function ratio(a,b){const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
const pairs=[['#2e2a22','#fdfaf0'],['#5f5947','#fdfaf0'],['#1f2430','#ffffff'],['#4f5866','#ffffff'],['#f5f5f5','#161616'],['#b8b8b8','#161616'],['#111111','#ff8a1e'],['#fff8ec','#a85b21'],['#3b2f23','#fdfaf2'],['#5f5545','#fdfaf2'],['#1c1917','#ffffff'],['#6b7280','#ffffff'],['#ffffff','#b45309'],['#ffffff','#9a4a08'],['#2e2a22','#efe9da'],['#2e2a22','#f3e0c8'],['#1f2430','#eef1f5'],['#f5f5f5','#111111'],['#f5f5f5','#1e1e1e'],['#ffffff','#2a2a2a'],['#b8b8b8','#1e1e1e'],['#3b2f23','#efe9da'],['#1c1917','#f0f0ee']];
for(const [fg,bg] of pairs) assert.ok(ratio(fg,bg)>=4.5,fg+' auf '+bg+' = '+ratio(fg,bg).toFixed(2));
for(const f of ['assets/www/style.css']){const css=fs.readFileSync(path.join(A,f),'utf8');
 assert.ok(css.includes('.mode-option,.mode-card{background:var(--surface)!important;color:var(--text)!important'));
 assert.ok(css.includes('button:disabled')&&css.includes('opacity:1!important'));}
const dcss=fs.readFileSync(path.join(D,'src/renderer/style.css'),'utf8');
assert.ok(dcss.includes('.mode-option{display:block;background:var(--card2)!important;color:var(--text)!important'));
assert.ok(dcss.includes('button:disabled'));
const aCss=fs.readFileSync(path.join(A,'assets/www/style.css'),'utf8');
assert.ok(aCss.includes('html[data-theme="dunkel"] .dw-select-option'));
assert.ok(aCss.includes('background:#1e1e1e!important;color:#f5f5f5!important'));
assert.ok(aCss.includes('.dw-select-cancel')&&aCss.includes('.dw-select-search'));
assert.ok(dcss.includes('body[data-theme=dunkel] .dw-select-option'));
assert.ok(dcss.includes('background:#1e1e1e!important;color:#f5f5f5!important'));
const uiFiles=[
 path.join(A,'assets/www/index.html'),path.join(A,'assets/www/app.js'),path.join(A,'assets/www/generator.js'),
 path.join(D,'src/renderer/index.html'),path.join(D,'src/renderer/app.js'),path.join(D,'src/lib/server.js')];
for(const f of uiFiles){const s=fs.readFileSync(f,'utf8');
 assert.ok(!/kiPanel|ki-text|ki-create|KI-Server|✨ KI|data-view="ki"|\/ki\//.test(s),'KI-Oberfläche in '+f);}
assert.ok(!fs.existsSync(path.join(A,'assets/www/ki.js')));
assert.ok(!fs.existsSync(path.join(D,'src/renderer/shared/ki.js')));
assert.ok(!fs.existsSync(path.join(D,'src/lib/ki-jobs.js')));
const aGen=fs.readFileSync(path.join(A,'assets/www/generator.js'),'utf8');
const dApp=fs.readFileSync(path.join(D,'src/renderer/app.js'),'utf8');
for(const src of [aGen,dApp]){
 assert.ok(src.includes('Wichtigste Grundmodelle'));
 assert.ok(src.includes('Alle Kategorien'));
 assert.ok(src.indexOf('Wichtigste Grundmodelle')<src.indexOf('Alle Kategorien'));
 assert.ok(src.includes('gen-cat-fold')&&src.includes('gen-cat-small'));
}
assert.ok(aGen.includes('GEN_BASIC_MODELS')&&aGen.includes('gen-basic-card'));
assert.ok(dApp.includes('gen-basic-grid')&&dApp.includes('data-template-thumb'));
assert.ok(dcss.includes('.gen-basic-grid')&&dcss.includes('.gen-cat-fold'));
console.log('Bibliothek/Kontrast/keine KI ok: Android 58 Vorlagen, 1048 Varianten, 48 Kategorien, 198 Unterordner');
