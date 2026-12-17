'use strict';
/* DruckWerk Desktop 1.8.15 – des Nutzers persönliche App, nur Anycubic
   (Kobra S1 Combo, Kobra 3 V2, i3 Mega S). Gemeinsame Logik mit
   der Android-App: Profile/Presets (slicer-presets.js),
   115 Einstellungen + Auswahllisten (slicer.js), Generator
   (generator.js), Sprachen (i18n.js), Handbuch (manual.js). */
const DW = window.druckwerk;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
let store = { settings: {}, favorites: [], libraryRoot: null, links: [], importHistory: [] };
let lib = null, view = 'start', filter = { q: '', type: 'Alle', folder: '', fav: false, sort: 'name', limit: 180 };
let slicerState = { printer: 's1', preset: null, filament: 'PETG', filamentId: 'gen-petg', nozzle: 0.4, aceSlot: '1', values: {}, model: null };
let catalogUi = { printerQ:'', printerBrand:'', minBed:0, favOnly:false, filamentQ:'', filamentType:'', filamentBrand:'', maxTemp:0 };
let deskGenState = { tpl: null, params: {} };
let deskGenCheck = { ok: false, errors: [] };
let phoneLib = null, serverOn = false;
let dwRestoreScrollY = 0, dwStateRestored = false;
let dwViewStack = [], dwLastView = null, dwBackNav = false;
let dwRenderSeq = 0, dwScrollByView = {}, dwViewTimers = [];
function dwClearViewTimers() {
  dwViewTimers.forEach(t => clearInterval(t)); dwViewTimers = [];
  try { haWizard.liveTimerStarted = false; } catch {}
}
function dwEvery(ms, fn) {
  const t = setInterval(fn, ms); dwViewTimers.push(t); return t;
}
let toastTimer = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 4200); }
/* Freundliche deutsche Fehler: nie Tokens/Pfade aus Rohfehlern zeigen. */
function friendlyError(e) {
  let msg = String((e && e.message) || e || 'Unbekannter Fehler.');
  msg = msg.replace(/Bearer\s+\S+/gi, 'Bearer …')
    .replace(/(token|pin|passwort|password|secret)\s*[:=]\s*\S+/gi, '$1: …')
    .replace(/[A-Za-z]:\\[^\s'"]+/g, '…')
    .slice(0, 400);
  if (/fetch project gcode data|AMS paint info|paint_info/i.test(msg))
    return 'Die Anycubic-Integration kann die Filamentdaten ' +
      'dieser Druckdatei nicht lesen, der Druck wurde nicht ' +
      'gestartet. Datei mit DruckWerk neu slicen (ab 1.8.15 ' +
      'stehen paint_info und Filament-Listen im Druckcode) oder ' +
      'die Aktion ohne Cloud-Speichern nehmen.';
  if (/failed to fetch|networkerror|load failed/i.test(msg))
    return 'Keine Verbindung. Netz (WLAN/Hotspot/VPN) und ob das andere Gerät/der Dienst läuft prüfen.';
  if (/enoent|no such file/i.test(msg))
    return 'Datei oder Ordner nicht gefunden. Wurde sie verschoben? Bibliothek neu einlesen.';
  if (/eacces|eperm|permission/i.test(msg))
    return 'Keine Schreibrechte dort. Bitte anderen Ordner wählen oder Datei schließen, falls sie offen ist.';
  if (/enospc|no space/i.test(msg))
    return 'Nicht genug freier Speicherplatz. Bitte Platz schaffen und erneut versuchen.';
  return msg;
}
/* Doppelklick-Schutz für Slicen/Upload/Start/Sync. */
const dwBusy = new Set();
async function dwGuard(key, btn, fn) {
  if (dwBusy.has(key)) { toast('Läuft schon – bitte kurz warten.'); return; }
  dwBusy.add(key);
  const oldText = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Bitte warten …'; }
  try { return await fn(); }
  finally {
    dwBusy.delete(key);
    if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = oldText; }
  }
}
/* Watchdog: Selbst wenn eine IPC-Antwort ausbleibt, endet ein
   Ladezustand spätestens hier mit klarem Fehler statt endlos
   „Bitte warten …“. (HA selbst hat zusätzlich eigene Fristen.) */
function dwWithTimeout(promise, ms, msg) {
  return Promise.race([promise, new Promise((_, reject) =>
    setTimeout(() => reject(new Error(msg)), ms))]);
}
/* Einstellungen entprellt speichern: viele kleine Änderungen
   (Expertenwerte, Auswahl, Scroll-Zustand) werden zu einem
   Schreibvorgang zusammengefasst statt die Datei zu hämmern. */
let dwSaveTimer = 0, dwSavePending = false;
function dwFlushSettings() {
  if (!dwSavePending) return Promise.resolve();
  dwSavePending = false; clearTimeout(dwSaveTimer); dwSaveTimer = 0;
  return DW.setStore({ settings: store.settings }).catch(() => {});
}
async function save(patch) {
  await dwFlushSettings();
  store = await DW.setStore(patch);
  store.settings = store.settings || {};
}
function setting(k, v) { if (v === undefined) return store.settings[k];
  store.settings[k] = v; dwSavePending = true;
  clearTimeout(dwSaveTimer);
  dwSaveTimer = setTimeout(dwFlushSettings, 150); }
window.addEventListener('beforeunload', () => { dwFlushSettings(); });
const fmtSize = n => n > 1e9 ? (n/1e9).toFixed(1)+' GB' : n > 1e6 ? (n/1e6).toFixed(1)+' MB'
  : Math.max(1, Math.round(n/1024)) + ' KB';

/* ---------- Einfügen/Kopieren in allen Textfeldern ----------
   Rechtsklick macht das native Menü (main.js). Tastatur (Strg+V,
   Umschalt+Einfg, Strg+C/X/A/Z/Y) und der Einfügen-Knopf laufen hier
   über die IPC-Zwischenablage – unabhängig davon, ob Electron seine
   Standard-Kürzel auf dem System feuert. Inhalte nie protokollieren. */
function deskIsEditable(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return !el.readOnly && !el.disabled;
  if (el.tagName !== 'INPUT' || el.readOnly || el.disabled) return false;
  return !['checkbox','radio','file','button','submit','reset','range',
    'color','image','hidden'].includes((el.type || 'text').toLowerCase());
}
function deskInsertText(el, text) {
  el.focus();
  /* Zahlenfelder: deutsches Dezimalkomma annehmen statt Wert zu verwerfen. */
  if (el.type === 'number') text = String(text).trim().replace(',', '.');
  /* insertText erhält die Rückgängig-Historie des Feldes. */
  if (document.execCommand && document.execCommand('insertText', false, text))
    return true;
  if (typeof el.setRangeText === 'function' && el.selectionStart != null) {
    el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end');
  } else if ('value' in el) {
    el.value = (el.value || '') + text;
  } else return false;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
async function deskPasteInto(el) {
  if (!deskIsEditable(el)) return false;
  let text = '';
  try { text = await DW.readClipboard(); } catch { text = ''; }
  if (!text) { toast('Zwischenablage ist leer – erst kopieren, dann einfügen.'); return false; }
  return deskInsertText(el, text);
}
function deskSelectionText(el) {
  if (!el || el.type === 'password') return ''; /* Passwortfelder nie kopieren */
  if (el.isContentEditable) return String(window.getSelection() || '');
  if (el.selectionStart == null || el.selectionStart === el.selectionEnd) return '';
  return el.value.slice(el.selectionStart, el.selectionEnd);
}
async function deskCopyFrom(el, cut) {
  const text = deskSelectionText(el);
  if (!text) return false;
  let ok = false;
  try { ok = document.execCommand && document.execCommand('copy'); } catch {}
  if (!ok) { try { await DW.writeClipboard(text); ok = true; } catch {} }
  if (ok && cut) {
    el.focus();
    if (!(document.execCommand && document.execCommand('delete')))
      deskInsertText(el, '');
  }
  return ok;
}
const pasteBtnHtml = id =>
  `<button type="button" class="ghost paste-btn" data-paste-for="${id}" title="Aus Zwischenablage einfügen (Strg+V)">📋 Einfügen</button>`;
document.addEventListener('click', async e => {
  const btn = e.target.closest && e.target.closest('[data-paste-for]');
  if (!btn) return;
  e.preventDefault();
  const el = document.getElementById(btn.dataset.pasteFor);
  if (el && await deskPasteInto(el)) el.focus();
});
document.addEventListener('keydown', e => {
  const el = e.target;
  if (!deskIsEditable(el)) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = (e.key || '').toLowerCase();
  const isPaste = (mod && !e.altKey && key === 'v') ||
    (e.shiftKey && !mod && e.key === 'Insert');
  if (isPaste) { e.preventDefault(); deskPasteInto(el); return; }
  if (e.shiftKey && e.key === 'Delete' && deskSelectionText(el)) {
    e.preventDefault(); deskCopyFrom(el, true); return; }
  if (e.ctrlKey && !e.metaKey && e.key === 'Insert') {
    e.preventDefault(); deskCopyFrom(el, false); return; }
  if (!mod || e.altKey) return;
  if (key === 'c') { if (deskSelectionText(el)) { e.preventDefault(); deskCopyFrom(el, false); } }
  else if (key === 'x') { e.preventDefault(); deskCopyFrom(el, true); }
  else if (key === 'a') { e.preventDefault(); if (el.select) el.select();
    else document.execCommand && document.execCommand('selectAll'); }
  else if (key === 'z') { e.preventDefault();
    document.execCommand && document.execCommand(e.shiftKey ? 'redo' : 'undo'); }
  else if (key === 'y') { e.preventDefault();
    document.execCommand && document.execCommand('redo'); }
}, true);

/* Ausklappbare Unterordner: Einfach zeigt wenige Hauptpunkte,
   Experte alles. Zustand gespeichert, aktive Gruppe offen. */
const NAV_GROUPS = [
  { id:'bibliothek', icon:'📚', label:'Bibliothek', items:[
    ['bibliothek','Alle'], ['favoriten','★ Favoriten'],
    ['import','⬆ Importieren'], ['verlauf','Verlauf','normal'] ] },
  { id:'slicen', icon:'⚙️', label:'Slicen', items:[
    ['slicer','Schneller Slicer'],
    ['waehlen','Alle 525 Einstellungen'],
    ['original','Slicer auswählen'],
    ['gcode','G-Code'],
    ['testdrucke','◎ Testdrucke (XYZ-Würfel)'] ] },
  { id:'teile', icon:'🧩', label:'Modell erstellen', items:[
    ['generator','Generator'], ['baukasten','Baukasten','maximal'],
 ] },
  { id:'modelle', icon:'🌐', label:'Modell suchen', items:[
    ['modelle','Plattformen'],
    ['modelle-verlauf','Verlauf','normal'] ] },
  { id:'server', icon:'🌐', label:'Server', items:[
    ['handy','📱 Handy'], ['sync','🔄 Sync PC↔Handy'],
    ['server','🖥️ PC','experte'] ] },
  { id:'drucker', icon:'🖨️', label:'Drucker', items:[
    ['drucker','Drucker-Menü'], ['drucker-ha','Kamera / Vorheizen'],
    ['drucker-test','Drucken'],
    ['drucker-anycubic','Anycubic','experte'],
    ['drucker-offline','Ohne Verbindung','experte'] ] },
  { id:'mehr', icon:'☰', label:'Mehr', items:[
    ['filament','Filament-Spulen','experte'],
    ['einstellungen','Einstellungen'], ['handbuch','Handbuch'],
    ['about','Über die App','normal'] ] }
];
/* Für Tests/Altwege: flache Listen aus den Gruppen ableiten. */
const NAV_SIMPLE = [['start','🏠 Start'],
  ...NAV_GROUPS.map(g => [g.items[0][0], g.icon + ' ' + g.label])];
const NAV_EXPERT = [['start','🏠 Start'],
  ...NAV_GROUPS.flatMap(g => g.items.map(i => [i[0], i[1]]))];
let menuForcedGroup = '';
let menuLastView = '';
function menuActiveGroup() {
  const group = NAV_GROUPS.find(g =>
    g.items.some(i => i[0] === view));
  return group ? group.id : '';
}
function menuGroupState() {
  const raw = setting('menuGroups') || {};
  return (raw && typeof raw === 'object' && !Array.isArray(raw))
    ? raw : {};
}
function toggleMenuGroup(id) {
  const state = menuGroupState();
  const panel = document.getElementById('nav-panel-' + id);
  const open = panel ? !panel.hidden : !!state[id];
  state[id] = !open;
  if (menuForcedGroup === id && !state[id]) menuForcedGroup = '';
  setting('menuGroups', state);
  renderNav();
  return state[id];
}
/* Modi (shared/modes.js): einfach/normal/experte/maximal.
   Auswahl nur in Einstellungen + Ersteinrichtung. Migration:
   easy->einfach, expert->experte, Bestand ohne Wert bleibt
   einfach, neu startet normal. */
function uiMode() {
  const raw = setting('uiMode');
  const bestand = !!(setting('onboarded') || store.libraryRoot ||
    Object.keys(store.settings || {}).length > 1);
  return (typeof normalizeUiMode === 'function')
    ? normalizeUiMode(raw, bestand)
    : (raw === 'experte' ? 'experte' : 'einfach');
}
function setUiMode(mode) {
  setting('uiMode', (typeof normalizeUiMode === 'function')
    ? normalizeUiMode(mode, true) : mode);
  render();
}
function modeAtLeastDesk(min) {
  return (typeof modeAtLeast === 'function')
    ? modeAtLeast(uiMode(), min) : uiMode() === 'experte';
}
function isEasyMode() { return uiMode() === 'einfach'; }
function renderNav() {
  const mode = uiMode();
  document.body.classList.toggle('simple-mode', mode === 'einfach');
  document.body.dataset.uiMode = mode;
  const activeGroup = menuActiveGroup();
  if (view !== menuLastView) {
    menuLastView = view;
    menuForcedGroup = activeGroup;
  }
  const saved = menuGroupState();
  $('#nav').innerHTML =
    `<button data-view="start" class="nav-main ${view==='start'?'active':''}">🏠 <span>Start</span></button>` +
    NAV_GROUPS.map(group => {
      const open = menuForcedGroup === group.id ||
        saved[group.id] === true;
      const items = group.items.filter(item =>
        !item[2] || modeAtLeastDesk(item[2]) || item[0] === view);
      return `<div class="nav-group ${open?'open':''} ${group.id===activeGroup?'active':''}" data-menu-group="${esc(group.id)}">
        <button type="button" class="nav-group-head ${group.id===activeGroup?'active':''}"
          data-nav-group="${esc(group.id)}" aria-expanded="${open}"
          aria-controls="nav-panel-${esc(group.id)}">
          <span>${group.icon} ${group.label}</span><span class="nav-chevron" aria-hidden="true">›</span>
        </button>
        <div class="nav-panel" id="nav-panel-${esc(group.id)}" ${open?'':'hidden'}>
          ${items.map(([id,label]) =>
            `<button type="button" data-view="${id}" class="nav-sub ${view===id?'active':''}" ${view===id?'aria-current="page"':''}>${label}</button>`).join('')}
        </div></div>`;
    }).join('');
  document.querySelectorAll('#nav [data-nav-group]').forEach(b =>
    b.onclick = () => toggleMenuGroup(b.dataset.navGroup));
  document.querySelectorAll('#nav button[data-view]').forEach(b =>
    b.onclick = async () => {
      const target = b.dataset.view;
      if (target === 'import') { await importFileDialog(); return; }
      if (target === 'drucker-anycubic' ||
          target === 'drucker-offline') {
        const kind = target.replace('drucker-', '');
        try {
          await DW.printerSaveSetup(kind, {});
          setting('printerKind', kind);
        } catch {}
      }
      view = target;
      render();
    });
}
function scrollToMenuSection(id, focus) {
  setTimeout(() => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.tagName === 'DETAILS') el.open = true;
    el.scrollIntoView({ behavior:'smooth', block:'start' });
    if (focus && el.focus) el.focus();
  }, 80);
}
function viewStart(v) {
  const mode = uiMode();
  const info = (typeof modeInfo === 'function') ? modeInfo(mode)
    : { label: mode, desc: '' };
  const ways = [
    ['bibliothek','📚','Bibliothek','Deine Modelle ansehen und öffnen.'],
    ['modelle','🌐','Modelle finden','Neue Modelle suchen und importieren.'],
    ['generator','🧩','Teile erstellen','Einfach Maße eintragen, Teil wird gebaut.'],
    ['slicer','⚙️','Slicen','Modell für den Drucker vorbereiten.'],
    ['drucker','🖨️','Drucker','Drucker auswählen und verbinden.'],
    ['handy','📱','Handy/PC verbinden','Dateien zwischen Handy und PC tauschen.']
  ];
  v.innerHTML = `<h1>Was möchtest du machen?</h1>
    <p class="sub">${esc(info.icon || '')} ${esc(info.label)}-Modus: ${esc(info.desc)}
      Ändern kannst du den Modus in den Einstellungen – keine Funktion geht verloren.</p>
    <div class="steps" aria-label="So geht Drucken">
      <span>1. Modell wählen</span><span>→</span><span>2. Drucker + Filament</span>
      <span>→</span><span>3. Slicen</span><span>→</span><span>4. Drucken</span></div>
    <div class="grid start-grid">${ways.map(([id,icon,title,text]) =>
      `<button class="card start-card" data-start="${id}">
        <span class="start-icon">${icon}</span><b>${title}</b><span>${text}</span></button>`).join('')}</div>
    <div class="row"><button class="ghost" id="start-help">📖 Hilfe / Handbuch</button>
      <span class="meta">Modus ändern: Einstellungen → Ansicht (Einfach, Normal, Experte, Maximal).</span></div>`;
  v.querySelectorAll('[data-start]').forEach(b=>b.onclick=()=>{view=b.dataset.start;render();});
  $('#start-help').onclick=()=>{view='handbuch';render();};
}
async function render() {
  /* Alte gespeicherte Ansichten fremder Drucker/Slicer gibt es
     nicht mehr – sie landen ehrlich auf dem Anycubic-Weg. */
  if (['drucker-bambu','drucker-klipper','drucker-octoprint',
      'drucker-prusalink'].includes(view)) view = 'drucker-anycubic';
  if (view.startsWith('original-') &&
      !['original-anycubic-next','original-orcaslicer'].includes(view))
    view = 'original';
  const seq = ++dwRenderSeq;
  const mainEl = document.getElementById('main');
  const sameView = dwLastView === view;
  if (dwLastView !== null && view !== dwLastView) {
    if (mainEl) dwScrollByView[dwLastView] = mainEl.scrollTop;
    if (!dwBackNav) {
      dwViewStack.push(dwLastView);
      if (dwViewStack.length > 60) dwViewStack.shift();
    }
  }
  const wasBack = dwBackNav;
  dwBackNav = false;
  dwLastView = view;
  dwClearViewTimers();
  renderNav();
  const v = $('#view');
  if (!v.innerHTML.trim()) v.innerHTML = '<h1>DruckWerk</h1><p class="sub">Wird geladen …</p>';
  try {
    if (view === 'start') viewStart(v);
    else if (view === 'bibliothek' || view === 'favoriten') await viewLibrary(v, view === 'favoriten');
    else if (view === 'verlauf') await viewHistory(v);
    else if (view === 'modelle' || view === 'modelle-verlauf') {
      viewModels(v);
      if (view === 'modelle-verlauf') scrollToMenuSection('model-history');
    }
    else if (view === 'slicer' || view === 'testdrucke') {
      viewSlicer(v);
      if (view === 'testdrucke')
        scrollToMenuSection('slicer-testdrucke', true);
    }
    else if (view === 'waehlen') await viewSlicerChoose(v);
    else if (view === 'original' || view.startsWith('original-'))
      await viewOriginalSlicers(v, view.replace('original-',''));
    else if (view === 'platte' || view === 'gcode') {
      await viewPlate(v);
      if (view === 'gcode') scrollToMenuSection('gcode-open', true);
    }
    else if (view === 'generator' || view === 'baukasten') {
      if (view === 'baukasten' && !modeAtLeastDesk('maximal')) {
        view = 'generator';
        toast('Baukasten gibt es im Maximal-Modus (Einstellungen → Ansicht).');
      }
      if (view === 'baukasten' && deskGenState.tpl !== 'baukasten') {
        deskGenState.tpl = 'baukasten'; genResetParams();
      }
      viewGenerator(v);
    }
    else if (view === 'drucker' || view.startsWith('drucker-')) {
      await viewPrinter(v);
      if (view === 'drucker-ha') scrollToMenuSection('printer-menu');
      else if (view === 'drucker-test') scrollToMenuSection('ha-testdruck');
      else if (view !== 'drucker') scrollToMenuSection('printer-panel');
    }
    else if (view === 'handy') viewPhone(v);
    else if (view === 'sync') viewSync(v);
    else if (view === 'server') viewServer(v);
    else if (view === 'filament') viewFilament(v);
    else if (view === 'einstellungen' || view === 'about') {
      viewSettings(v);
      if (view === 'about') scrollToMenuSection('settings-about');
    }
    else if (view === 'handbuch') viewManual(v);
  } catch (e) {
    if (seq !== dwRenderSeq) return; /* neuere Ansicht gewinnt */
    v.innerHTML = `<h1>Da ist etwas schiefgelaufen</h1>
      <p class="sub">Diese Ansicht konnte nicht geladen werden. Deine Dateien sind unverändert.</p>
      <div class="warn">${esc(friendlyError(e))}</div>
      <button class="btn" id="view-retry">Erneut versuchen</button>
      <button class="ghost" id="view-home">Zum Start</button>`;
    const r = $('#view-retry'); if (r) r.onclick = () => render();
    const h = $('#view-home'); if (h) h.onclick = () => { view = 'start'; render(); };
  }
  if (seq !== dwRenderSeq) return;
  /* Scroll: neue Ansicht oben, Zurück stellt Position wieder her,
     gleiche Ansicht (Suche/Filter) behält die Position. */
  if (mainEl && !sameView && view !== 'drucker-ha' &&
      view !== 'drucker-test' && view !== 'about' &&
      view !== 'modelle-verlauf' && view !== 'gcode' &&
      view !== 'testdrucke') {
    mainEl.scrollTop = wasBack ? (dwScrollByView[view] || 0) : 0;
  }
  if (!v.innerHTML.trim()) v.innerHTML = '<h1>DruckWerk</h1><p class="sub">Wähle links einen Bereich, z. B. Bibliothek oder Teile-Generator.</p>';
  if (uiMode()==='einfach' && view!=='start' && view!=='handbuch' && view!=='about') {
    const bar=document.createElement('div'); bar.className='help-bar';
    bar.innerHTML='<span>Schritt für Schritt: Modell wählen → Drucker/Filament → Slicen → Drucken.</span>'+
      '<button class="ghost" id="help-bar-btn">📖 Hilfe</button>'+
      '<button class="ghost" id="help-bar-home">🏠 Start</button>';
    v.prepend(bar);
    bar.querySelector('#help-bar-btn').onclick=()=>{view='handbuch';render();};
    bar.querySelector('#help-bar-home').onclick=()=>{view='start';render();};
  }
  if (window.DWUiState) {
    DWUiState.patch({ view: view,
      settingsSection: view === 'about' ? 'about' :
        (view === 'einstellungen' ? 'start' : undefined),
      generatorCategory: deskGenUi.cat, generatorSub: deskGenUi.sub,
      generatorSearch: deskGenUi.q, generatorTemplate: deskGenState.tpl,
      generatorVariant: deskGenUi.variant || '',
      slicerPrinter: slicerState.printer,
      slicerFilament: slicerState.filamentId,
      slicerPreset: slicerState.preset || '',
      slicerNozzle: slicerState.nozzle,
      theme: document.body.dataset.theme || setting('theme') || 'original',
      uiMode: uiMode() });
    if (dwRestoreScrollY > 0) {
      const main = document.getElementById('main');
      if (main) main.scrollTop = dwRestoreScrollY;
      dwRestoreScrollY = 0;
    }
  }
  applyLanguage();
}
function applyLanguage() {
  try { if (typeof applyI18n === 'function') applyI18n(document.body); } catch {}
}

/* ---------- Bibliothek ---------- */
async function ensureLib() {
  if (!lib && store.libraryRoot) lib = await DW.scan(store.libraryRoot);
  return lib;
}
/* Testmodelle prominent (Nutzer findet sie sonst nicht):
   Bibliothek + Modell erstellen oben, Suche Test/XYZ. */
function testModelsCardHtml() {
  return `<div class="card" id="testmodelle-prominent" style="margin:12px 0">
    <h2 style="margin-top:0">◎ Testmodelle &amp; XYZ-Würfel</h2>
    <p class="meta">XYZ-Würfel 20 mm, Testboot, Temperaturturm,
    Toleranz, erste Schicht und mehr – direkt hier, ohne Suchen.</p>
    <div class="row">
      <button class="btn" data-testprint-direct>Geführter Testdruck: XYZ-Würfel</button>
      <button class="ghost" data-testmodel-xyz>XYZ-Würfel öffnen</button>
      <button class="ghost" data-testmodels-all>Alle Testmodelle</button>
    </div></div>`;
}
/* Ganz unten im Slicer-Reiter: Testdrucke XYZ-Würfel etc. */
function slicerTestPrintsHtml() {
  const list = (typeof GEN_CATALOG !== 'undefined' ? GEN_CATALOG : [])
    .filter(vv => vv.sub === 'Kalibrierung & Testmodelle');
  return `<div class="card" id="slicer-testdrucke" style="margin-top:14px">
    <h2 style="margin-top:0">◎ Testdrucke</h2>
    <p class="meta">XYZ-Würfel und alle Kalibrier-/Testmodelle
    direkt hier unten im Slicer: anklicken, Maße prüfen,
    speichern + slicen. Oder geführter Testdruck mit
    XYZ-Würfel (Upload/Start getrennt, eine Bestätigung).</p>
    <div class="row">
      <button class="btn" data-testprint-direct>Geführter Testdruck: XYZ-Würfel</button>
      <button class="ghost" data-testmodels-all>Alle Testmodelle</button>
    </div>
    <div class="row">${list.map(vv =>
      `<button class="ghost" data-testmodel-open="${esc(vv.template)}">${esc(vv.name)}</button>`).join('')}
    </div></div>`;
}
function bindTestModelsCard(v) {
  v.querySelectorAll('[data-testmodel-open]').forEach(b =>
    b.onclick = () => {
      deskGenUi.q = 'Testmodell'; deskGenUi.cat = 'Alle';
      deskGenUi.sub = 'Alle'; deskGenUi.favOnly = false;
      deskGenState.tpl = b.dataset.testmodelOpen;
      genResetParams();
      view = 'generator'; render();
    });
  v.querySelectorAll('[data-testprint-direct]').forEach(b =>
    b.onclick = () => {
      haWizard.autoGuidedTest = true;
      view = 'drucker-test'; render();
    });
  v.querySelectorAll('[data-testmodel-xyz]').forEach(b =>
    b.onclick = () => {
      deskGenUi.q = 'XYZ'; deskGenUi.cat = 'Alle';
      deskGenUi.sub = 'Alle'; deskGenUi.favOnly = false;
      deskGenState.tpl = 'test-xyz-wuerfel'; genResetParams();
      view = 'generator'; render();
    });
  v.querySelectorAll('[data-testmodels-all]').forEach(b =>
    b.onclick = () => {
      deskGenUi.q = 'Testmodell'; deskGenUi.cat = 'Alle';
      deskGenUi.sub = 'Alle'; deskGenUi.favOnly = false;
      view = 'generator'; render();
    });
}
async function viewLibrary(v, favOnly) {
  await ensureLib();
  if (!lib) {
    v.innerHTML = `<h1>Bibliothek</h1><p class="sub">Wähle deinen 3D-Druck-Ordner, z. B. C:\\3D Druck.</p>
      ${testModelsCardHtml()}
      <button class="btn" id="pick">Ordner wählen</button>`;
    bindTestModelsCard(v);
    $('#pick').onclick = async () => { const f = await DW.pickFolder();
      if (f) { lib = await DW.scan(f); store.libraryRoot = f; render(); } };
    return;
  }
  const c = lib.counts;
  const favSet = new Set(store.favorites || []);
  const query = filter.q.trim().toLowerCase();
  /* Suchindex einmal pro Scan bauen statt bei jedem Tastenschlag
     alle Namen kleinzuschreiben. */
  if (lib.__indexFor !== lib.files) {
    lib.__indexFor = lib.files;
    const metaAll = store.libraryMeta || {};
    lib.__hay = lib.files.map(f => {
      const m = metaAll[f.rel] || {};
      return (f.name + ' ' + f.folder + ' ' + f.type + ' ' +
        ((m.tags || []).join(' ')) + ' ' + (m.notes || '')).toLowerCase();
    });
  }
  let files = lib.files.filter((f, i) =>
    (!favOnly || favSet.has(f.rel)) &&
    (filter.type === 'Alle' || f.type === filter.type) &&
    (!filter.folder || (filter.folder === '__hauptordner__'
      ? !f.folder : f.folder === filter.folder)) &&
    (!query || lib.__hay[i].includes(query)));
  files.sort((a,b) => filter.sort === 'size' ? b.size - a.size
    : filter.sort === 'date' ? b.mtime - a.mtime : a.name.localeCompare(b.name));
  v.innerHTML = `<h1>${favOnly ? 'Favoriten' : 'Bibliothek'}</h1>
    <p class="sub">${esc(lib.root)} · ${c.total} Dateien inkl. Unterordner</p>
    ${testModelsCardHtml()}
    <div class="stats">
      ${[['Alle',c.total,'Alle Dateien'],['STL',c.STL,'Modelle'],['3MF',c['3MF'],'Druckpakete'],
         ['CAD',c.CAD,'STEP · FreeCAD'],['G-Code',c['G-Code'],'Druckaufträge'],['Sonstige',c.Sonstige,'Referenzen']]
        .map(([t,n,s]) => `<div class="stat" data-type="${t}"><b>${n}</b><span>${t} · ${s}</span></div>`).join('')}
    </div>
    <div class="row">
      <input id="q" placeholder="Suchen: Test, XYZ-Würfel, Projekte und Dateien …" value="${esc(filter.q)}" style="flex:1;min-width:220px">
      <select id="folder"><option value="">Alle Ordner</option>
        ${lib.folders.map(f => `<option ${filter.folder===f.name?'selected':''} value="${esc(f.name==='(Hauptordner)'?'__hauptordner__':f.name)}">${esc(f.name)} (${f.count})</option>`).join('')}</select>
      <select id="sort"><option value="name">Name A–Z</option><option value="date">Neueste</option><option value="size">Größte</option></select>
      <button class="ghost" id="rescan">↻ Neu einlesen</button>
      <button class="ghost" id="change">Ordner wechseln</button>
      <button class="btn" id="import">Datei importieren</button>
    </div>
    <p class="meta">${files.length} Treffer</p>
    ${files.length ? `<div class="grid">${files.slice(0, filter.limit).map(f => fileCard(f, favSet)).join('')}</div>
    ${files.length > filter.limit ? `<div class="row"><button class="btn" id="more-files">Mehr anzeigen (${Math.min(180, files.length-filter.limit)} weitere)</button>
      <span class="meta">${filter.limit} von ${files.length} gezeigt – so bleibt das Scrollen schnell.</span></div>` : ''}`
      : '<div class="card empty-card"><b>Keine Datei gefunden.</b><p class="meta">Versuch ein anderes Suchwort, einen anderen Ordner oder importiere eine neue Datei.</p></div>'}`;
  bindTestModelsCard(v);
  $('#sort').value = filter.sort;
  let searchTimer = null;
  $('#q').oninput = e => {
    const value = e.target.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (view !== 'bibliothek' && view !== 'favoriten') return;
      filter.q = value; filter.limit = 180; render();
      const q = $('#q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
    }, 120);
  };
  $('#folder').onchange = e => { filter.folder = e.target.value; filter.limit = 180; render(); };
  $('#sort').onchange = e => { filter.sort = e.target.value; filter.limit = 180; render(); };
  document.querySelectorAll('.stat').forEach(s => s.onclick = () => { filter.type = s.dataset.type; filter.limit = 180; render(); });
  const more = $('#more-files');
  if (more) more.onclick = () => { filter.limit += 180; render(); };
  $('#rescan').onclick = e => dwGuard('rescan', e.currentTarget, async () => {
    try { lib = await DW.scan(store.libraryRoot); render();
      toast('Bibliothek neu eingelesen: ' + lib.counts.total + ' Dateien'); }
    catch (err) { toast(friendlyError(err)); } });
  $('#change').onclick = async () => { const f = await DW.pickFolder(); if (f) { lib = await DW.scan(f); store.libraryRoot = f; render(); } };
  $('#import').onclick = importFileDialog;
  bindFileCards(v);
  loadThumbs(v);
}
function fileCard(f, favSet) {
  const fav = favSet ? favSet.has(f.rel) : store.favorites.includes(f.rel);
  const meta = (store.libraryMeta || {})[f.rel] || {};
  return `<div class="card file-card" data-rel="${esc(f.rel)}">
    <button class="star ${fav?'on':''}" data-fav="${esc(f.rel)}" title="Favorit">★</button>
    <div class="thumbbox" data-thumb="${esc(f.rel)}" data-type="${f.type}"></div>
    <div class="file-name">${esc(f.name)}</div>
    <div class="meta">${esc(f.folder || 'Hauptordner')} · ${fmtSize(f.size)} · ${new Date(f.mtime).toLocaleDateString('de-DE')}</div>
    <div style="margin:8px 0"><span class="badge">${f.type}</span>${(meta.tags||[]).map(t=>`<span class="badge">🏷 ${esc(t)}</span>`).join('')}</div>
    ${meta.notes ? `<p class="meta">📝 ${esc(meta.notes)}</p>` : ''}
    <div class="row">
      <button class="ghost" data-act="details">Details</button>
      <button class="ghost" data-act="slicer">Slicen</button>
      <button class="ghost" data-act="original">Original-Slicer</button>
      <button class="ghost" data-act="open">Öffnen</button>
      <button class="ghost" data-act="reveal">Ordner</button>
    </div><div class="detail"></div></div>`;
}
function fullPath(rel) { return store.libraryRoot.replace(/[\\/]+$/,'') + '\\' + rel.replace(/\//g,'\\'); }
function bindFileCards(v) {
  v.querySelectorAll('[data-fav]').forEach(b => b.onclick = async () => {
    const rel = b.dataset.fav;
    const nowFav = !store.favorites.includes(rel);
    store.favorites = nowFav
      ? [...store.favorites, rel]
      : store.favorites.filter(x => x !== rel);
    b.classList.toggle('on', nowFav); /* ohne Neuaufbau: Scroll bleibt */
    try { await save({ favorites: store.favorites }); }
    catch (e) { toast(friendlyError(e)); }
    if (view === 'favoriten' && !nowFav) render();
  });
  v.querySelectorAll('.file-card').forEach(card => {
    const rel = card.dataset.rel, full = fullPath(rel);
    card.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
      try {
        if (b.dataset.act === 'open') await DW.openExternal(full);
        else if (b.dataset.act === 'reveal') await DW.reveal(full);
        else if (b.dataset.act === 'slicer') { slicerState.model = full; view = 'slicer'; render(); }
        else if (b.dataset.act === 'original') await openInOriginal(full);
        else if (b.dataset.act === 'details') {
          const box = card.querySelector('.detail');
          if (box.innerHTML) { box.innerHTML = ''; return; }
          box.innerHTML = '<p class="meta">Lädt …</p>';
          const d = await DW.fileMeta(full);
          const meta = (store.libraryMeta || {})[rel] || {};
          box.innerHTML = detailHtml(d, full) + `
            <div class="field"><label>Tags (Komma-getrennt, syncen mit)</label>
              <input data-meta-tags value="${esc((meta.tags||[]).join(', '))}" placeholder="z. B. werkstatt, halter"></div>
            <div class="field"><label>Notiz (synct mit)</label>
              <input data-meta-notes value="${esc(meta.notes||'')}" placeholder="z. B. PETG, 3 Wände"></div>
            <div class="row"><button class="ghost" data-meta-save>Tags/Notiz speichern</button></div>`;
          const cv = box.querySelector('canvas');
          if (cv && d.preview) drawPreview(cv, d.preview);
          box.querySelector('[data-meta-save]').onclick = async () => {
            const tags = box.querySelector('[data-meta-tags]').value
              .split(',').map(t => t.trim()).filter(Boolean).slice(0, 30);
            const notes = box.querySelector('[data-meta-notes]').value.trim();
            store.libraryMeta = { ...(store.libraryMeta || {}),
              [rel]: { tags, notes, updatedAt: new Date().toISOString() } };
            if (lib) lib.__indexFor = null;
            await save({ libraryMeta: store.libraryMeta });
            toast('Tags/Notiz gespeichert (Sync übernimmt sie).');
            render();
          };
        }
      } catch (e) { toast(friendlyError(e)); }
    });
  });
}
function detailHtml(d, full) {
  if (d.kind === 'gcode') return `<div class="meta">${Object.entries(d.meta)
    .map(([k,val]) => `<div><b>${esc(k)}:</b> ${esc(val)}</div>`).join('') || 'Keine Metadaten im Kopf gefunden.'}</div>`;
  if (d.kind === 'stl') return `<canvas class="preview" style="height:200px"></canvas>
    <div class="meta">Maße: ${d.bounds.size.join(' × ')} mm · Dreiecke: ${d.triangles} · Volumen ca. ${d.volumeCm3} cm³</div>`;
  if (d.kind === '3mf') return d.thumb ? `<img class="thumb" loading="lazy" decoding="async" src="${d.thumb}">` : '<div class="meta">3MF-Druckpaket, kein Vorschaubild enthalten.</div>';
  return '<div class="meta">Keine Vorschau für dieses Format.</div>';
}
const thumbCache = new Map();
async function loadThumb(box) {
  const rel = box.dataset.thumb;
  const cacheKey = (store.libraryRoot || '') + '|' + rel;
  if (thumbCache.has(cacheKey)) {
    const thumb = thumbCache.get(cacheKey);
    if (thumb) { box.innerHTML = '<img class="thumb" loading="lazy" decoding="async" alt="">';
      box.querySelector('img').src = thumb; }
    return;
  }
  try {
    const d = await DW.fileMeta(fullPath(rel));
    if (thumbCache.size > 120) thumbCache.delete(thumbCache.keys().next().value);
    thumbCache.set(cacheKey, d.thumb || '');
    if (d.thumb && box.isConnected)
      { box.innerHTML = '<img class="thumb" loading="lazy" decoding="async" alt="">';
        box.querySelector('img').src = d.thumb; }
  } catch { thumbCache.set(cacheKey, ''); }
}
function loadThumbs(v) {
  const boxes = [...v.querySelectorAll('[data-thumb]')]
    .filter(box => box.dataset.type === '3MF');
  if (!('IntersectionObserver' in window)) {
    boxes.forEach(loadThumb); return;
  }
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      observer.unobserve(entry.target);
      loadThumb(entry.target);
    });
  }, { rootMargin: '240px' });
  boxes.forEach(box => observer.observe(box));
}
function drawPreview(cv, tris) {
  if (!cv || !cv.getContext || !tris.length) return;
  const ctx = cv.getContext('2d'); cv.width = cv.clientWidth * 2; cv.height = 400;
  const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  for (const t of tris) for (const q of t) for (let i=0;i<3;i++) {
    if (q[i]<min[i]) min[i]=q[i]; if (q[i]>max[i]) max[i]=q[i]; }
  const c = min.map((v,i) => (v + max[i]) / 2);
  const scale = Math.min(cv.width, cv.height) * 0.42 / Math.max(...max.map((v,i) => v - min[i]), 1);
  const proj = p => { const [x,y,z] = p.map((v,i) => (v - c[i]) * scale);
    return [cv.width/2 + (x - y * 0.5), cv.height/2 - z + y * 0.28, y]; };
  const step = Math.max(1, Math.ceil(tris.length/6000));
  const sorted = tris.filter((_,i)=>i%step===0).map(t => ({ t, d: t.reduce((s,p) => s + p[1], 0) })).sort((a,b) => a.d - b.d);
  for (const { t } of sorted) {
    const pts = t.map(proj);
    ctx.beginPath(); pts.forEach((p,i) => i ? ctx.lineTo(p[0],p[1]) : ctx.moveTo(p[0],p[1]));
    ctx.closePath(); ctx.fillStyle = 'rgba(45,212,191,.75)'; ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.stroke();
  }
}
async function importFileDialog() {
  try {
    const f = await DW.pickFile(); if (!f) return;
    const dest = await DW.importToLibrary(f);
    toast('Importiert: ' + dest);
    if (store.libraryRoot) lib = await DW.scan(store.libraryRoot);
    render();
  } catch (e) { toast(friendlyError(e)); }
}

/* ---------- Modelle finden (MakerWorld, Printables, Thingiverse …) ----------
   Ehrlich und regelkonform: keine Login-/Bezahl-Umgehung, kein Scraping.
   Suche öffnet die offizielle Seite im Browser (Konto nur dort), herunter-
   geladene Dateien werden importiert, Lizenz/Quelle/Autor gespeichert. */
const MODEL_SITES = [
  { id:'makerworld', name:'MakerWorld', note:'In der App anmelden und verbunden bleiben. Suche und Download auf der offiziellen Seite.',
    search:q=>'https://makerworld.com/de/search/models?keyword='+encodeURIComponent(q), home:'https://makerworld.com/de' },
  { id:'printables', name:'Printables', note:'Direkt suchen. Optional in der App anmelden und verbunden bleiben.',
    search:q=>'https://www.printables.com/search/models?q='+encodeURIComponent(q), home:'https://www.printables.com' },
  { id:'thingiverse', name:'Thingiverse', note:'In der App anmelden und verbunden bleiben. Lizenz je Modell prüfen.',
    search:q=>'https://www.thingiverse.com/search?q='+encodeURIComponent(q)+'&type=things', home:'https://www.thingiverse.com' },
  { id:'myminifactory', name:'MyMiniFactory', note:'In der App anmelden und verbunden bleiben. Kaufmodelle bleiben Kaufmodelle.',
    search:q=>'https://www.myminifactory.com/search/?query='+encodeURIComponent(q), home:'https://www.myminifactory.com' },
  { id:'cults3d', name:'Cults3D', note:'In der App anmelden und verbunden bleiben. Kaufmodelle bleiben Kaufmodelle.',
    search:q=>'https://cults3d.com/de/suche?q='+encodeURIComponent(q), home:'https://cults3d.com/de' },
  { id:'thangs', name:'Thangs', note:'In der App anmelden und verbunden bleiben. Suche auf der offiziellen Seite.',
    search:q=>'https://thangs.com/search/'+encodeURIComponent(q), home:'https://thangs.com' },
  { id:'grabcad', name:'GrabCAD', note:'In der App anmelden und verbunden bleiben. CAD-Modelle, Lizenz prüfen.',
    search:q=>'https://grabcad.com/library?query='+encodeURIComponent(q), home:'https://grabcad.com' }
];
function viewModels(v) {
  const expert = modeAtLeastDesk('experte');
  const source = setting('modelSource') || 'printables';
  v.innerHTML = `<h1>Modelle finden</h1>
    <p class="sub">Suchen, Plattform wählen, Datei importieren. Printables direkt hier.
    Andere: einmal in der App anmelden und verbunden bleiben – jede Plattform hat
    ihre eigene dauerhafte Sitzung in DruckWerk (Cookies der offiziellen Seite,
    auch nach Neustart). Kein Passwort wird in DruckWerk gespeichert oder
    protokolliert. Im Plattform-Fenster gibt es oben Zurück/Weiter/Neu laden,
    Startseite und Abmelden. Download landet automatisch im Import-Ordner der
    Bibliothek. Ehrliche Grenze: Lehnt eine Plattform die Anmeldung im
    App-Fenster trotzdem ab (z. B. Google/Apple-Login), nimm „Im Systembrowser
    öffnen“ – dort gilt eine eigene Sitzung, die Datei danach hier importieren.
    Kauf-/Login-Schranken werden nicht umgangen.</p>
    <p class="meta"><b>1 Suchen</b> → <b>2 Plattform wählen</b> →
    <b>3 Herunterladen</b> → <b>4 Importieren</b></p>
    <h2>1. Was suchst du?</h2>
    <div class="row find-search-big"><input id="mq" placeholder="z. B. cable clip, wall holder …"
      style="flex:1;min-width:260px" value="${esc(setting('modelQuery')||'')}">
      <button class="btn" id="meta">Suchen</button></div>
    <h2>2. Plattform wählen</h2>
    <button class="btn find-import-top" id="mimport-top">⬆ Datei importieren</button>
    <div class="grid">${MODEL_SITES.map(s => `<div class="card">
      <div class="file-name">${s.name}</div>
      <p class="meta"><b>${s.id==='printables' ? 'Direkt + Anmeldung in App' : 'Anmeldung in App'}</b></p>
      <p class="meta">${s.note}</p>
      <div class="row"><button class="btn" data-search="${esc(s.id)}">${s.id==='printables' ? 'Hier in DruckWerk suchen' : 'Suche in App öffnen'}</button>
      <button class="ghost" data-login="${esc(s.id)}">Anmelden / verbunden bleiben</button>
      <button class="ghost" data-external="${esc(s.id)}">Im Systembrowser öffnen</button>
      <button class="ghost" data-clear-session="${esc(s.id)}">Abmelden / Sitzung löschen</button></div>
      <p class="meta" data-session-state="${esc(s.id)}">Sitzung: wird geprüft …</p></div>`).join('')}</div>
    <div id="meta-results"><p class="meta">Treffer von Printables erscheinen hier, sobald du oben suchst.</p></div>
    <h2>3. Datei in DruckWerk holen</h2>
    <p class="meta">Nach dem Herunterladen: Datei hierher ziehen (Drag-and-drop geht überall in der App)
    oder Knopf antippen und Datei aus „Downloads“ wählen.</p>
    <button class="btn" id="mimport">⬆ Heruntergeladene Datei importieren</button>
    <details id="model-history" ${expert || view==='modelle-verlauf'?'open':''}><summary><b>Experte: Filter, eigene Links, Verlauf</b></summary>
    <div class="row"><label>Sortierung <select id="model-sort">
      <option value="downloads">Meiste Downloads</option><option value="likes">Meiste Likes</option>
      <option value="date">Neueste zuerst</option><option value="name">Name A–Z</option></select></label>
    <label>Lizenz <select id="model-license">
      <option value="alle">Alle Lizenzen</option><option value="cc-by">Frei mit Namensnennung</option>
      <option value="noncommercial">Nur nicht kommerziell</option>
      <option value="share alike">Weitergabe unter gleichen Bedingungen</option></select></label>
    <label>Format <select id="model-format">
      <option value="alle">Alle Formate</option><option value="stl">STL</option><option value="3mf">3MF</option></select></label></div>
    <p class="meta">Sortierung und Lizenz wirken auf die Printables-Treffer hier.
    Das Format liefert die Printables-Suche nicht mit – es steht auf der
    Modellseite; DruckWerk importiert STL, 3MF und G-Code.</p>
    <h2>Eigene Links</h2>
    <div class="row"><input id="link-name" placeholder="Name"><input id="link-url" placeholder="https://…" style="flex:1">
      <button class="ghost" id="link-add">Link speichern</button></div>
    <div>${(store.links||[]).map((l,i)=>`<p><a href="#" data-link="${i}">${esc(l.name)}</a>
      <span class="meta">${esc(l.url)}</span> <button class="ghost" data-dellink="${i}">Löschen</button></p>`).join('') || '<p class="meta">Noch keine eigenen Links.</p>'}</div>
    <h2>Import-Verlauf (Quelle · Autor · Lizenz)</h2>
      <input id="hist-name" placeholder="Modellname"><input id="hist-src" placeholder="Quelle, z. B. MakerWorld">
      <input id="hist-author" placeholder="Autor"><input id="hist-license" placeholder="Lizenz, z. B. CC BY 4.0">
      <button class="ghost" id="hist-add">Eintragen</button></div>
    ${(store.importHistory||[]).map(h=>`<p>📦 <b>${esc(h.name)}</b> <span class="meta">${esc(h.src)} · ${esc(h.author)} · ${esc(h.license)} · ${esc(h.date)}</span></p>`).join('') || '<p class="meta">Noch nichts importiert.</p>'}
    </details>`;
  const q = () => { setting('modelQuery', $('#mq').value); return $('#mq').value.trim(); };
  const go = () => {
    const term = q();
    if (!term) { $('#mq').focus(); return; }
    const src = setting('modelSource') || 'printables';
    const site = MODEL_SITES.find(s => s.id === src);
    if (!site || src === 'printables') metaSearch(v, term);
    else DW.openPlatform(site.id, site.name, site.search(term))
      .catch(e => toast(friendlyError(e)));
  };
  v.querySelectorAll('[data-source]').forEach(b => b.onclick = () => {
    setting('modelSource', b.dataset.source); render();
  });
  v.querySelectorAll('[data-search]').forEach(b => b.onclick = () => {
    const term = q() || '3d print';
    if (b.dataset.search === 'printables') metaSearch(v, term);
    else { const site = MODEL_SITES.find(s => s.id === b.dataset.search);
      if (site) DW.openPlatform(site.id, site.name, site.search(term))
        .catch(e => toast(friendlyError(e))); }
  });
  v.querySelectorAll('[data-login]').forEach(b => b.onclick = () => {
    const site = MODEL_SITES.find(s => s.id === b.dataset.login);
    if (site) DW.openPlatform(site.id, site.name, site.home)
      .catch(e => toast(friendlyError(e))); });
  v.querySelectorAll('[data-external]').forEach(b => b.onclick = async () => {
    const site = MODEL_SITES.find(s => s.id === b.dataset.external);
    const term = q();
    try {
      await DW.platformOpenExternal(site.id,
        term ? site.search(term) : site.home);
      toast(site.name + ' im Systembrowser geöffnet (eigene Sitzung dort).');
    } catch (e) { toast(friendlyError(e)); } });
  const drawSessionStates = async () => {
    for (const site of MODEL_SITES) {
      const el = v.querySelector('[data-session-state="' + site.id + '"]');
      if (!el || !DW.platformSessionInfo) continue;
      try {
        const info = await DW.platformSessionInfo(site.id);
        el.textContent = info.hasSession
          ? 'Cookies der Plattform vorhanden (' + info.cookies +
            ') – ob du noch angemeldet bist, zeigt die Plattform-Seite.'
          : 'Noch keine Sitzung – einmal „Anmelden / verbunden bleiben“.';
      } catch { el.textContent = 'Sitzung: nicht prüfbar.'; }
    }
  };
  drawSessionStates();
  v.querySelectorAll('[data-clear-session]').forEach(b => b.onclick = async () => {
    const site = MODEL_SITES.find(s => s.id === b.dataset.clearSession);
    if (!site) return;
    try {
      await DW.clearPlatformSession(site.id);
      toast('Abgemeldet: Sitzung für ' + site.name + ' gelöscht.');
      drawSessionStates();
    } catch (e) { toast(friendlyError(e)); } });
  $('#meta').onclick = go;
  $('#mq').onkeydown = e => { if (e.key === 'Enter') go(); };
  const doImport = async () => {
    await importFileDialog();
    toast('Tipp: Quelle, Autor und Lizenz im Experten-Bereich im Import-Verlauf eintragen.');
  };
  $('#mimport').onclick = doImport;
  $('#mimport-top').onclick = doImport;
  const sortSel = $('#model-sort'); sortSel.value = setting('modelSort') || 'downloads';
  sortSel.onchange = () => { setting('modelSort', sortSel.value); if (q()) metaSearch(v, q()); };
  const licSel = $('#model-license'); licSel.value = setting('modelLicense') || 'alle';
  licSel.onchange = () => { setting('modelLicense', licSel.value); if (q()) metaSearch(v, q()); };
  const fmtSel = $('#model-format'); fmtSel.value = setting('modelFormat') || 'alle';
  fmtSel.onchange = () => setting('modelFormat', fmtSel.value);
  $('#link-add').onclick = async () => {
    const name = $('#link-name').value.trim(), url = $('#link-url').value.trim();
    if (!name || !/^https:\/\//.test(url)) return toast('Bitte Name und https-Link eintragen.');
    store.links = [...(store.links||[]), { name, url }]; await save({ links: store.links }); render();
  };
  v.querySelectorAll('[data-link]').forEach(a => a.onclick = e => { e.preventDefault(); DW.openUrl(store.links[+a.dataset.link].url); });
  v.querySelectorAll('[data-dellink]').forEach(b => b.onclick = async () => {
    store.links.splice(+b.dataset.dellink, 1); await save({ links: store.links }); render(); });
  $('#hist-add').onclick = async () => {
    const h = { name: $('#hist-name').value.trim(), src: $('#hist-src').value.trim(),
      author: $('#hist-author').value.trim(), license: $('#hist-license').value.trim(),
      date: new Date().toLocaleDateString('de-DE') };
    store.importHistory = [h, ...(store.importHistory||[])];
    await save({ importHistory: store.importHistory }); render();
  };
}

/* ---------- Slicer: des Nutzers Anycubic-Drucker, 115 Einstellungen ---------- */
function catalogCustomFilaments() {
  return (setting('customFilaments') || []).map(c =>
    typeof customFilamentObject === 'function' ? customFilamentObject(c) : c);
}
const ANYCUBIC_PRINTERS = {
  s1: { bedW:250, bedD:250, bedH:250, nozzle:0.4, flavor:'klipper',
    retraction:'0.8', enclosed:true },
  k3v2: { bedW:255, bedD:255, bedH:260, nozzle:0.4, flavor:'klipper',
    retraction:'0.8', enclosed:false },
  i3: { bedW:210, bedD:210, bedH:205, nozzle:0.4, flavor:'marlin',
    retraction:'6', enclosed:false }
};
function allPrinters() {
  return Object.keys(ANYCUBIC_PRINTERS)
    .filter(key => SLICER_PRESETS[key])
    .map(key => {
      const preset = SLICER_PRESETS[key], d = ANYCUBIC_PRINTERS[key];
      return { key, label: preset.label, brand: 'Anycubic',
        enginePrinter: preset.enginePrinter, preset,
        bedW: d.bedW, bedD: d.bedD, bedH: d.bedH, nozzle: d.nozzle,
        flavor: d.flavor, retraction: d.retraction,
        enclosed: d.enclosed, hostType: 'ha', quality: 'engine',
        note: '', connectionNote: '' };
    });
}
function printerDims(key) {
  const p = allPrinters().find(x => x.key === key);
  if (p) return p;
  return { ...ANYCUBIC_PRINTERS.s1 };
}
let allFilamentsCache = { key: '', list: null };
function allFilaments() {
  const cacheKey = JSON.stringify(setting('customFilaments') || []);
  if (allFilamentsCache.list && allFilamentsCache.key === cacheKey)
    return allFilamentsCache.list;
  const base = typeof FILAMENT_CATALOG !== 'undefined' ? FILAMENT_CATALOG : [];
  const mine = typeof myFilamentEntries === 'function'
    ? myFilamentEntries() : [];
  const list = mine.concat(base, catalogCustomFilaments());
  allFilamentsCache = { key: cacheKey, list };
  return list;
}
function myMachineProfile() {
  if (typeof myProfileById !== 'function') return null;
  const p = myProfileById(setting('myMachineProfileId') || '');
  return p && p.kind === 'machine' ? p : null;
}
/* Persönliche Prozess-Presets für diesen Drucker (plus
   druckerunabhängige) vor den eingebauten; Basis ist das
   eingebaute Preset mit gleicher Schichthöhe. */
function slicerPresetsFor(cur) {
  const builtIn = cur.preset.process || [];
  if (typeof myProfilesByKind !== 'function') return builtIn;
  const mine = myProfilesByKind('process')
    .filter(p => !p.printerKey || p.printerKey === slicerState.printer)
    .map(p => {
      const lh = myProfileLayerHeight(p);
      const base = builtIn.find(b =>
        String(b.values.layer_height) === lh) ||
        builtIn.find(b => b.id === cur.preset.defaultPreset) ||
        builtIn[0];
      return myProcessPreset(p, base ? base.values : {});
    });
  return mine.concat(builtIn);
}
/* Gemeinsame Slice-Übergabe für Schnellen + 525er-Slicer:
   persönliches Filament/Maschinenprofil nur, wenn gewählt
   und zum Drucker passend; Expertenwerte gewinnen immer. */
function buildSlicePayload(cur, dims, fil, engine) {
  const filVals = typeof filamentCatalogValues === 'function'
    ? filamentCatalogValues(fil, dims.retraction) : {};
  let filamentValues = { ...filVals };
  if (fil.myProfileId && typeof myFilamentEngineValues === 'function') {
    const baseFil = ((cur.preset.filaments || {})[fil.type] || {}).values || {};
    filamentValues = myFilamentEngineValues(fil,
      { ...baseFil, ...filVals });
  }
  const machine = myMachineProfile();
  const machineOk = machine &&
    (!machine.printerKey || machine.printerKey === slicerState.printer);
  const preset = slicerPresetsFor(cur)
    .find(x => x.id === slicerState.preset);
  /* Schnelle Kühlung-/Filament-Felder (Düse, Bett, Lüfter, Flow …)
     gehören ins Filamentprofil, nicht in den Prozess – sonst
     ignoriert die Engine die Änderung still. Prozent-Felder
     bekommen ihr % wie im Engine-Profil. */
  const quickProcess = {}, quickFilament = {};
  for (const [k, val] of Object.entries(slicerState.values || {})) {
    if (k.startsWith('__') || val === '' || val == null) continue;
    const field = (typeof FIELD_BY_KEY !== 'undefined')
      ? FIELD_BY_KEY[k] : null;
    let out = String(val).replace(',', '.');
    if (field && field.type === 'pct' && !out.endsWith('%')) out += '%';
    if (field && field.filament) quickFilament[k] = out;
    else quickProcess[k] = out;
  }
  return { engine, modelFile: slicerState.model,
    printer: { ...dims, key: slicerState.printer, label: cur.label,
      enginePrinter: machineOk ? machine.name : cur.enginePrinter },
    processName: preset && preset.myProfile
      ? preset.label.replace(/^Mein Profil · /, '') : undefined,
    processValues: scaleProcessForNozzle({
      ...quickProcess, ...expertValues('process') }, dims.nozzle),
    filament: { label: fil.myProfileId ? fil.product : fil.label,
      type: typeof catalogEngineFilamentType === 'function'
        ? catalogEngineFilamentType(fil) : fil.type,
      nozzle: fil.nozzle || 250, bed: fil.bed || 70,
      flow: fil.flow, maxVol: fil.maxVol },
    filamentValues: { ...filamentValues, ...quickFilament,
      ...expertValues('filament') },
    machineValues: { ...(machineOk && typeof myMachineValues === 'function'
      ? myMachineValues(machine) : {}), ...expertValues('machine') },
    aceSlot: slicerState.aceSlot };
}
function selectedFilament() {
  const list = allFilaments();
  return list.find(f => f.id === slicerState.filamentId) ||
    list.find(f => f.type === 'PETG' && f.brand === 'Generisch') ||
    list[0];
}
function printerOptionsHtml(selected) {
  const favs = setting('favoritePrinters') || [];
  const list = typeof catalogSearchPrinters === 'function'
    ? catalogSearchPrinters(allPrinters(), catalogUi.printerQ,
        { brand: catalogUi.printerBrand || undefined,
          minBed: catalogUi.minBed || undefined,
          favoritesOnly: catalogUi.favOnly, favorites: favs })
    : allPrinters();
  const cur = allPrinters().find(p => p.key === selected);
  const rows = cur && !list.find(p => p.key === selected) ? [cur, ...list] : list;
  return rows.map(p => `<option value="${p.key}" ${p.key===selected?'selected':''}>` +
    `${favs.includes(p.key)?'★ ':''}${esc(p.brand)} · ${esc(p.label)} · ` +
    `${p.bedW}×${p.bedD}×${p.bedH} · ${esc(p.quality)}</option>`).join('');
}
function filamentOptionsHtml(selectedId) {
  const favs = setting('favoriteFilaments') || [];
  const list = typeof catalogSearchFilaments === 'function'
    ? catalogSearchFilaments(catalogUi.filamentQ,
        { type: catalogUi.filamentType || undefined,
          brand: catalogUi.filamentBrand || undefined,
          maxTemp: catalogUi.maxTemp || undefined, favorites: favs,
          list: allFilaments() })
    : allFilaments();
  const cur = allFilaments().find(f => f.id === selectedId);
  const sorted = [...list.filter(f => f.myProfileId),
    ...list.filter(f => !f.myProfileId)];
  const rows = cur && !sorted.find(f => f.id === selectedId)
    ? [cur, ...sorted] : sorted;
  return rows.map(f => `<option value="${esc(f.id)}" ${f.id===selectedId?'selected':''}>` +
    `${favs.includes(f.id)?'★ ':''}${esc(f.label)} · ${esc(f.type)} · ` +
    `${f.nozzle}°C/${f.bed}°C · ${esc(f.quality)}</option>`).join('');
}
function catalogCountsText() {
  const filaments = allFilaments();
  const types = new Set(filaments.map(f => f.type)).size;
  return '3 Anycubic-Drucker (Kobra S1 Combo, Kobra 3 V2, i3 Mega S) · ' +
    filaments.length + ' Filamentprofile (' + types + ' Typen)';
}
function scaleProcessForNozzle(values, nozzle) {
  const n = Number(nozzle || 0.4), out = { ...values };
  if (n === 0.4) return out;
  const f = n / 0.4;
  ['line_width','initial_layer_line_width','outer_wall_line_width',
   'inner_wall_line_width','sparse_infill_line_width',
   'top_surface_line_width','support_line_width'].forEach(k => {
    const v = parseFloat(out[k]);
    if (v > 0) out[k] = String(Math.round(v * f * 1000) / 1000);
  });
  return out;
}
function toggleFavorite(settingKey, id) {
  const favs = setting(settingKey) || [];
  const next = favs.includes(id) ? favs.filter(x => x !== id) : [...favs, id];
  setting(settingKey, next);
  return next.includes(id);
}

/* Großer Slicer wie in den ersten Apps: Schnell-Felder oben,
   darunter alle Grund-Gruppen, Mein Profil am Ende. */
const FAST_GROUPS = [
  ['quality', 'Qualität'],
  ['walls', 'Wände & Oberflächen'],
  ['infill', 'Füllung'],
  ['support', 'Stützen'],
  ['adhesion', 'Haftung'],
  ['speed', 'Geschwindigkeiten'],
  ['filament', 'Kühlung & Filament'],
  ['other', 'Sonstiges']
];
function aceSlotOptionsHtml(selected) {
  return [['1','Fach 1'],['2','Fach 2'],['3','Fach 3'],['4','Fach 4'],
    ['extern','Externe Spule']].map(([v,l]) =>
    `<option value="${v}" ${String(selected||'1')===v?'selected':''}>${l}</option>`).join('');
}
function slicerValuesKey() {
  return slicerState.printer + '|' + (slicerState.preset || '');
}
function saveSlicerValues() {
  const all = setting('slicerValuesByKey') || {};
  all[slicerValuesKey()] = { ...slicerState.values };
  setting('slicerValuesByKey', all);
}
/* Preset-Werte laden, gespeicherte Änderungen darüberlegen.
   Standard bleibt des Nutzers Profil: 0,28 / 3 Wände / 15 % /
   Crosshatch / Stützen aus (Baum auto) / kein Brim. */
function ensureSlicerValues(cur, fil) {
  const presets = slicerPresetsFor(cur);
  if (!presets.find(p => p.id === slicerState.preset))
    slicerState.preset = cur.preset.defaultPreset ||
      (presets[0] && presets[0].id);
  const preset = presets.find(p => p.id === slicerState.preset);
  if (preset && slicerState.values.__preset !== preset.id) {
    const saved = (setting('slicerValuesByKey') || {})[
      slicerState.printer + '|' + preset.id] || {};
    /* Eingebaute Presets: bisheriger Standard (0,28/3/15 %/
       Crosshatch/kein Brim). Persönliches Preset: des Nutzers
       Werte gelten wie im Anycubic-Profil (z. B. Brim außen,
       10 % Infill beim 0,28er-PETG-Prozess). */
    slicerState.values = preset.myProfile
      ? { ...preset.values,
          nozzle_temperature: preset.values.nozzle_temperature ||
            String((fil && fil.nozzle) || 250),
          hot_plate_temp: preset.values.hot_plate_temp ||
            String((fil && fil.bed) || 70),
          ...saved, __preset: preset.id }
      : { ...preset.values,
          layer_height: setting('layerHeight') ||
            preset.values.layer_height || '0.28',
          wall_loops: setting('walls') || preset.values.wall_loops || '3',
          sparse_infill_density: setting('infill') ||
            preset.values.sparse_infill_density || '15',
          sparse_infill_pattern: preset.values.sparse_infill_pattern ||
            'crosshatch',
          enable_support: preset.values.enable_support || '0',
          support_type: preset.values.support_type || 'tree(auto)',
          brim_type: 'no_brim',
          nozzle_temperature: preset.values.nozzle_temperature ||
            String((fil && fil.nozzle) || 250),
          hot_plate_temp: preset.values.hot_plate_temp ||
            String((fil && fil.bed) || 70),
          ...saved, __preset: preset.id };
  }
  if (setting('aceSlot')) slicerState.aceSlot = setting('aceSlot');
  return { presets, preset };
}
function slicerFieldHtml([key, label, , type, unit, opts]) {
  const val = slicerState.values[key] ?? '';
  let input;
  if (type === 'select') input = `<select data-field="${key}">${(opts || [])
    .map(([ov, ol]) => `<option value="${esc(ov)}" ${String(val)===String(ov)?'selected':''}>${esc(ol)}</option>`).join('')}</select>`;
  else if (type === 'check') input =
    `<input type="checkbox" data-field="${key}" ${val==='1'?'checked':''}>`;
  else input = `<input data-field="${key}" value="${esc(val)}" inputmode="decimal">`;
  return `<div class="field"><label>${esc(label)}${unit ? ' (' + esc(unit) + ')' : ''}</label>${input}</div>`;
}
function parseSlicerProfileText(text) {
  const known = new Set(SLICER_FIELDS.map(f => f[0]));
  const out = {};
  const take = obj => { if (!obj || typeof obj !== 'object') return;
    for (const [k, v] of Object.entries(obj))
      if (known.has(k) && v !== null && v !== undefined)
        out[k] = Array.isArray(v) ? String(v[0] ?? '') : String(v); };
  try {
    const j = JSON.parse(text);
    take(j.values); take(j.processValues); take(j);
    if (j.expertValues) take(j.expertValues.process);
    if (j.values && j.values.process) take(j.values.process);
  } catch {
    for (const line of String(text).split(/\r?\n/)) {
      const m = line.match(/^\s*;?\s*([a-z0-9_]+)\s*[=:]\s*(.+?)\s*$/i);
      if (m && known.has(m[1])) out[m[1]] = m[2].replace(/%$/, '');
    }
  }
  return out;
}
function viewSlicer(v) {
  const printers = allPrinters();
  if (!printers.find(p => p.key === slicerState.printer)) slicerState.printer = printers[0].key;
  const cur = printers.find(p => p.key === slicerState.printer);
  const fil = selectedFilament();
  const { presets } = ensureSlicerValues(cur, fil);
  slicerState.filamentId = fil.id; slicerState.filament = fil.type;
  const filamentBrands = [...new Set(allFilaments().map(f => f.brand))].sort();
  const filamentTypes = [...new Set(allFilaments().map(f => f.type))].sort();
  const filWarn = typeof filamentWarnings === 'function'
    ? filamentWarnings(fil, cur) : [];
  v.innerHTML = `<h1>Schneller Slicer</h1>
    <p class="sub">Für den normalen Druck, groß wie in den ersten Apps: Modell, Drucker, Filament, ACE und Preset oben, Schnell-Felder und alle grundsätzlichen Einstellungen (115) in Gruppen darunter, direkt slicen. Keine Experten-Reiter und keine Reset/Export-Leiste hier – alle 525 Einstellungen stehen getrennt im nächsten Menüpunkt „Alle 525 Einstellungen“. Gesliced wird echt über die installierte Orca-Engine
    (OrcaSlicer / Anycubic Slicer Next, AGPL-3.0) – ohne Engine ehrlich kein G-Code.<br>
    <b>Deine Drucker:</b> ${catalogCountsText()}.</p>
    <div class="card"><div class="fields">
      <div class="field"><label>Modelldatei</label><div class="row" style="margin:0">
        <input id="model" style="flex:1" value="${esc(slicerState.model||'')}" placeholder="STL/3MF wählen …">
        <button class="ghost" id="pick-model">Wählen</button></div></div>
      <div class="field"><label>Drucker suchen</label>
        <input id="printer-q" value="${esc(catalogUi.printerQ)}" placeholder="z. B. Kobra S1, Kobra 3, i3 …"></div>
      <div class="field"><label>Drucker (Anycubic)</label><select id="printer">
        ${printerOptionsHtml(slicerState.printer)}</select>
        <div class="row" style="margin:6px 0 0"><button class="ghost" id="printer-fav">★ Favorit</button>
        <label class="meta"><input type="checkbox" id="printer-favonly" ${catalogUi.favOnly?'checked':''}> nur Favoriten</label></div>
        <span class="meta">${esc(cur.label)} · ${cur.bedW}×${cur.bedD}×${cur.bedH} mm · ${esc(cur.quality)}${cur.note?' · '+esc(cur.note):''}</span></div>
      <div class="field"><label>Düse</label><select id="nozzle">
        ${(typeof CATALOG_NOZZLES!=='undefined'?CATALOG_NOZZLES:[0.4]).map(n=>
          `<option value="${n}" ${n===Number(slicerState.nozzle||0.4)?'selected':''}>${String(n).replace('.',',')} mm</option>`).join('')}</select>
        <span class="meta">Düsen-Varianten sind abgeleitet (Linienbreiten skalieren mit).</span></div>
      <div class="field"><label>Prozess-Preset</label><select id="preset">
        ${presets.map(p=>`<option value="${esc(p.id)}" ${p.id===slicerState.preset?'selected':''}>${esc(p.label)}${p.derived?' (abgeleitet)':''}</option>`).join('')}</select></div>
      <div class="field"><label>Qualität</label><select id="quick-quality">
        <option value="0.28" ${String(slicerState.values.layer_height||'0.28')==='0.28'?'selected':''}>Schnell · 0,28 mm</option>
        <option value="0.2" ${String(slicerState.values.layer_height)==='0.2'?'selected':''}>Normal · 0,20 mm</option>
        <option value="0.12" ${String(slicerState.values.layer_height)==='0.12'?'selected':''}>Fein · 0,12 mm</option></select></div>
      <div class="field"><label>Filament suchen</label>
        <input id="filament-q" value="${esc(catalogUi.filamentQ)}" placeholder="z. B. PETG, Anycubic, Silk …"></div>
      <div class="field"><label>Filamenttyp</label><select id="filament-type">
        <option value="">Alle Typen</option>
        ${filamentTypes.map(t=>`<option ${t===catalogUi.filamentType?'selected':''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label>Filament-Marke</label><select id="filament-brand">
        <option value="">Alle Marken</option>
        ${filamentBrands.map(b=>`<option ${b===catalogUi.filamentBrand?'selected':''}>${esc(b)}</option>`).join('')}</select></div>
      <div class="field"><label>Max. Düsentemperatur</label><select id="filament-maxtemp">
        ${[[0,'Alle'],[240,'bis 240 °C'],[260,'bis 260 °C'],[280,'bis 280 °C'],[300,'bis 300 °C']]
          .map(([v,l])=>`<option value="${v}" ${v===catalogUi.maxTemp?'selected':''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label>Filament (alle Typen + Marken)</label><select id="filament">
        ${filamentOptionsHtml(fil.id)}</select>
        <div class="row" style="margin:6px 0 0"><button class="ghost" id="filament-fav">★ Favorit</button></div>
        <span class="meta">${esc(fil.label)} · ${fil.nozzle}°C Düse / ${fil.bed}°C Bett · ${esc(fil.quality)}${fil.printerKey && fil.printerKey !== slicerState.printer ? ' · ⚠ Profil ist für einen anderen Drucker angelegt' : ''}${filWarn.length?' · ⚠ '+esc(filWarn.join(' ')):''}</span></div>
      <div class="field"><label>ACE-Fach (Farbe / Slot)</label><select id="ace-slot">
        ${aceSlotOptionsHtml(slicerState.aceSlot)}</select>
        <span class="meta">Fach wird gespeichert und im Profil vermerkt. Echter Farbwechsel mit Werkzeugwechseln geht über die Engine-CLI noch nicht – gedruckt wird mit dem gewählten Fach, Material am Drucker prüfen.</span></div>
      <div class="field"><label>Engine (OrcaSlicer / Anycubic Slicer Next)</label>
        <input id="engine" value="${esc(setting('enginePath')||'')}" placeholder="Pfad zur .exe – leer = automatisch suchen"></div>
    </div>
    <details><summary>Eigenes Filament anlegen</summary>
      <div class="fields">
        <div class="field"><label>Neues Filament: Name</label><input id="cf-name" placeholder="z. B. Meine PETG-Spule"></div>
        <div class="field"><label>Typ</label><select id="cf-type">
          ${filamentTypes.map(t=>`<option ${t==='PETG'?'selected':''}>${esc(t)}</option>`).join('')}</select></div>
        <div class="field"><label>Düse / Bett (°C)</label><div class="row" style="margin:0">
          <input id="cf-nozzle" type="number" value="240" style="width:90px">
          <input id="cf-bed" type="number" value="80" style="width:90px"></div></div>
        <div class="field"><label>&nbsp;</label><button class="ghost" id="cf-add">Filament speichern</button></div>
      </div></details>
    <div class="row"><button class="btn" id="slice">Slicen (G-Code erzeugen)</button>
      <button class="ghost" id="open-slicer">Im Slicer öffnen</button>
      <button class="ghost" id="open-original">In Original-Slicer öffnen</button>
      <span class="meta" id="engine-state"></span></div>
    <div id="slice-result"></div></div>
    <div class="card"><h2 style="margin-top:0">Druckplatte 3D</h2>
      <p class="meta">Modell auf der Platte anordnen, drehen und zusammen slicen.</p>
      <button class="ghost" id="quick-plate">Druckplatte 3D öffnen</button></div>
    <div class="card" style="margin-top:14px"><h2 style="margin-top:0">Schnell-Felder</h2>
      <p class="meta">Schichthöhe, Wände, Infill und Muster, Stützen, Brim und Temperaturen – Standard 0,28 mm, 3 Wände, 15 % Crosshatch, Stützen aus (Baum auto), kein Brim, 250/70 °C bei PETG.</p>
      <div class="fields">${SLICER_FIELDS.filter(f => f[2] === 'quick').map(slicerFieldHtml).join('')}</div></div>
    <h2>Alle grundsätzlichen Einstellungen (115)</h2>
    <p class="meta">Qualität, Wände &amp; Oberflächen, Füllung, Stützen, Haftung, Geschwindigkeiten, Kühlung &amp; Filament und Sonstiges. Alle 525 Einstellungen mit Reiter Prozess/Filament/Drucker und Suche stehen getrennt unter „Alle 525 Einstellungen“.</p>
    <div class="row"><input id="field-q" placeholder="Einstellung suchen …" style="flex:1"></div>
    <div id="fields">${slicerFieldsHtml('')}</div>
    <div class="card" style="margin-top:14px"><h2 style="margin-top:0">Mein Profil</h2>
      <p class="meta">Deine persönlichen Anycubic-Presets sind eingebaut: ${typeof MY_PROFILES !== 'undefined' ? MY_PROFILES.counts.machine + ' Drucker-, ' + MY_PROFILES.counts.filament + ' Filament- und ' + MY_PROFILES.counts.process + ' Prozessprofile' : 'persönliche Profile'} (in den Auswahlen oben als „Mein Profil · …“, Filament-Marke „Mein Profil“). Standard-Kombi: Kobra S1 + „Anycubic PETG @Anycubic Kobra S1 0.4 nozzle - Petg“ (250 °C Düse, 85 °C Bett aus deinem Profil) + „0.28mm Standard @AC KS1 - PETG“ (0,28 mm, 3 Wände, 10 % Infill, Brim außen 1,5 mm – wie in deinem Anycubic-Profil). Die eingebauten Presets bleiben unverändert (kein Brim, 15 % Crosshatch). Auswahl wird gespeichert.</p>
      <div class="fields"><div class="field"><label>Mein Druckerprofil (Maschine)</label>
        <select id="my-machine">
          <option value="" ${!setting('myMachineProfileId') ? 'selected' : ''}>Standard (kein persönliches Druckerprofil)</option>
          ${(typeof myProfilesByKind === 'function' ? myProfilesByKind('machine') : []).map(p =>
            `<option value="${esc(p.id)}" ${p.id === setting('myMachineProfileId') ? 'selected' : ''}>Mein Profil · ${esc(p.name)}</option>`).join('')}
        </select>
        <span class="meta" id="my-machine-note">${(() => { const m = myMachineProfile();
          if (!m) return 'Ohne Auswahl slicet DruckWerk mit dem Standard-Maschinenprofil.';
          return m.printerKey && m.printerKey !== slicerState.printer
            ? '⚠ Dieses Druckerprofil gehört zu einem anderen Drucker und wird beim Slicen nicht angewendet.'
            : 'Wird beim Slicen über das Standard-Maschinenprofil gelegt.'; })()}</span></div></div>
      <div class="row"><button class="ghost" id="my-standard">Mein Standard laden (Kobra S1 + PETG + 0,28)</button>
        <button class="ghost" id="my-save">Mein Profil speichern</button>
        <button class="ghost" id="my-load">Mein Profil laden</button>
        <button class="ghost" id="my-import">Profil / G-Code importieren</button>
        <span class="meta" id="my-state">${setting('myFastProfile') ? 'Gespeichertes Profil vorhanden.' : 'Noch kein eigenes Profil gespeichert.'}</span></div>
      <p class="meta">Eigene Werte für Drucker + Preset speichern und wieder laden, oder ein Profil aus Anycubic Slicer Next als JSON/G-Code importieren. Keinen Token und kein Passwort auswählen – nur die Druckdatei bzw. das Profil.</p>
      <div id="my-result"></div></div>
    ${slicerTestPrintsHtml()}`;
  const bindFields = () => v.querySelectorAll('[data-field]').forEach(el =>
    el.onchange = () => {
      const field = (typeof FIELD_BY_KEY !== 'undefined')
        ? FIELD_BY_KEY[el.dataset.field] : null;
      let val = el.type === 'checkbox' ? (el.checked ? '1' : '0') :
        String(el.value).trim().replace(/,/g, '.');
      if (field && ['num','pct','accel'].includes(field.type) &&
          val !== '' && isNaN(parseFloat(val.replace('%','')))) {
        toast(field.label + ': bitte eine Zahl eintragen, z. B. 0,28.');
        el.value = slicerState.values[el.dataset.field] ?? '';
        return;
      }
      slicerState.values[el.dataset.field] = val;
      saveSlicerValues();
      if (el.dataset.field === 'layer_height' && $('#quick-quality'))
        $('#quick-quality').value = slicerState.values.layer_height; });
  bindFields();
  bindTestModelsCard(v);
  let fieldSearchTimer = null;
  $('#field-q').oninput = e => {
    const value = e.target.value;
    if (fieldSearchTimer) clearTimeout(fieldSearchTimer);
    fieldSearchTimer = setTimeout(() => {
      const box = $('#fields');
      if (box) { box.innerHTML = slicerFieldsHtml(value); bindFields(); }
    }, 100);
  };
  $('#printer').onchange = e => { slicerState.printer = e.target.value;
    slicerState.preset = null; slicerState.values = {}; setting('printer', e.target.value); render(); };
  const refreshPrinterOptions = () => { $('#printer').innerHTML =
    printerOptionsHtml(slicerState.printer); };
  $('#printer-q').oninput = e => { catalogUi.printerQ = e.target.value; refreshPrinterOptions(); };
  $('#printer-favonly').onchange = e => { catalogUi.favOnly = e.target.checked; refreshPrinterOptions(); };
  $('#printer-fav').onclick = () => { toggleFavorite('favoritePrinters', slicerState.printer); render(); };
  $('#nozzle').onchange = e => { slicerState.nozzle = +e.target.value; setting('nozzle', slicerState.nozzle); };
  const refreshFilamentOptions = () => { $('#filament').innerHTML =
    filamentOptionsHtml(slicerState.filamentId); };
  $('#filament-q').oninput = e => { catalogUi.filamentQ = e.target.value; refreshFilamentOptions(); };
  $('#filament-type').onchange = e => { catalogUi.filamentType = e.target.value; refreshFilamentOptions(); };
  $('#filament-brand').onchange = e => { catalogUi.filamentBrand = e.target.value; refreshFilamentOptions(); };
  $('#filament-maxtemp').onchange = e => { catalogUi.maxTemp = +e.target.value; refreshFilamentOptions(); };
  $('#filament').onchange = e => { slicerState.filamentId = e.target.value;
    setting('filamentId', e.target.value);
    /* Alte Temperatur-/Lüfter-Werte des vorigen Filaments nicht
       weiterverwenden: Filament-Felder neu aus dem Profil laden. */
    if (typeof FIELD_BY_KEY !== 'undefined')
      for (const k of Object.keys(slicerState.values || {}))
        if (FIELD_BY_KEY[k] && FIELD_BY_KEY[k].filament)
          delete slicerState.values[k];
    const filNow = selectedFilament();
    slicerState.values.nozzle_temperature =
      String((filNow && filNow.nozzle) || 250);
    slicerState.values.hot_plate_temp =
      String((filNow && filNow.bed) || 70);
    saveSlicerValues(); render(); };
  $('#filament-fav').onclick = () => { toggleFavorite('favoriteFilaments', slicerState.filamentId); render(); };
  $('#cf-add').onclick = () => {
    const cfg = { label: $('#cf-name').value, type: $('#cf-type').value,
      nozzle: +$('#cf-nozzle').value, bed: +$('#cf-bed').value };
    const err = typeof validateCustomFilament === 'function' && validateCustomFilament(cfg);
    if (err) return toast(err);
    const list = setting('customFilaments') || [];
    list.push(cfg); setting('customFilaments', list);
    slicerState.filamentId = customFilamentObject(cfg).id;
    toast('Eigenes Filament gespeichert.'); render();
  };
  $('#preset').onchange = e => { slicerState.preset = e.target.value;
    slicerState.values = {}; setting('slicerPreset', e.target.value); render(); };
  if ($('#my-machine')) $('#my-machine').onchange = e => {
    setting('myMachineProfileId', e.target.value);
    toast(e.target.value ? 'Mein Druckerprofil gespeichert.'
      : 'Standard-Druckerprofil gespeichert.'); render(); };
  if ($('#my-standard')) $('#my-standard').onclick = () => {
    if (typeof MY_PROFILES === 'undefined') return;
    slicerState.printer = MY_PROFILES.defaults.printer;
    slicerState.filamentId = MY_PROFILES.defaults.filament;
    slicerState.preset = MY_PROFILES.defaults.process;
    slicerState.values = {};
    setting('printer', slicerState.printer);
    setting('filamentId', slicerState.filamentId);
    setting('slicerPreset', slicerState.preset);
    setting('myMachineProfileId', MY_PROFILES.defaults.machine);
    toast('Mein Standard geladen: Kobra S1 + PETG + 0,28.'); render(); };
  if ($('#quick-quality')) $('#quick-quality').onchange=e=>{
    slicerState.values.layer_height=e.target.value; saveSlicerValues();
    const f = v.querySelector('[data-field="layer_height"]');
    if (f) f.value = e.target.value; };
  if ($('#ace-slot')) $('#ace-slot').onchange=e=>{
    slicerState.aceSlot=e.target.value; setting('aceSlot', e.target.value);
    toast('ACE-Fach gespeichert.'); };
  $('#my-save').onclick=()=>{ setting('myFastProfile',
    { printer:slicerState.printer, preset:slicerState.preset,
      filamentId:slicerState.filamentId, aceSlot:slicerState.aceSlot,
      myMachineProfileId:setting('myMachineProfileId') || '',
      values:{ ...slicerState.values } });
    $('#my-state').textContent='Mein Profil gespeichert.';
    toast('Mein Profil gespeichert.'); };
  $('#my-load').onclick=()=>{ const p=setting('myFastProfile');
    if(!p) return toast('Noch kein eigenes Profil gespeichert.');
    slicerState.printer=p.printer||slicerState.printer;
    slicerState.preset=p.preset||null;
    slicerState.filamentId=p.filamentId||slicerState.filamentId;
    slicerState.aceSlot=p.aceSlot||'1'; setting('aceSlot',slicerState.aceSlot);
    if (p.myMachineProfileId !== undefined)
      setting('myMachineProfileId', p.myMachineProfileId);
    setting('printer', slicerState.printer);
    setting('filamentId', slicerState.filamentId);
    if (slicerState.preset) setting('slicerPreset', slicerState.preset);
    slicerState.values={ ...(p.values||{}) }; saveSlicerValues();
    toast('Mein Profil geladen.'); render(); };
  $('#my-import').onclick=async()=>{ const f=await DW.pickFile();
    if(!f) return;
    try { const vals=parseSlicerProfileText(await DW.readText(f));
      const n=Object.keys(vals).length;
      if(!n) throw new Error('Keine bekannten Einstellungen in der Datei gefunden.');
      Object.assign(slicerState.values, vals); saveSlicerValues();
      $('#my-result').innerHTML='<div class="ok">'+n+
        ' Einstellungen als Mein Profil übernommen.</div>';
      setTimeout(()=>render(), 600);
    } catch(e){ $('#my-result').innerHTML=
      '<div class="warn">'+esc(e.message)+'</div>'; } };
  if ($('#quick-plate')) $('#quick-plate').onclick=()=>{ view='platte'; render(); };
  $('#pick-model').onclick = async () => { const f = await DW.pickFile();
    if (f) { slicerState.model = f; render(); } };
  $('#model').onchange = e => slicerState.model = e.target.value;
  DW.findEngine(setting('enginePath')).then(e => {
    const box = $('#engine-state'); if (!box) return;
    box.textContent = e ? 'Engine gefunden: ' + e
      : 'Keine Engine gefunden – OrcaSlicer oder Anycubic Slicer Next installieren.';
  }).catch(() => { const box = $('#engine-state');
    if (box) box.textContent = 'Engine-Suche fehlgeschlagen.'; });
  const enginePath = async () => { const p = $('#engine').value.trim();
    setting('enginePath', p); return DW.findEngine(p); };
  $('#open-slicer').onclick = async () => {
    const e = await enginePath();
    if (!e) return toast('Kein Slicer gefunden. Bitte OrcaSlicer/Anycubic Slicer Next installieren oder Pfad eintragen.');
    if (!slicerState.model) return toast('Bitte zuerst Modelldatei wählen.');
    await DW.openInSlicer(e, slicerState.model); toast('Im Slicer geöffnet.');
  };
  $('#open-original').onclick = async () => {
    if (!slicerState.model) return toast('Bitte zuerst Modelldatei wählen.');
    await openInOriginal(slicerState.model, slicerState.printer);
  };
  $('#slice').onclick = async e => dwGuard('slice-quick', e.currentTarget, async () => {
    const box = $('#slice-result');
    try {
      if (!slicerState.model) throw new Error('Bitte zuerst Modelldatei wählen.');
      const e = await enginePath();
      box.innerHTML = '<p class="meta">Slicen läuft …</p>';
      const dims = { ...printerDims(slicerState.printer),
        nozzle: Number(slicerState.nozzle || 0.4) };
      const fil = selectedFilament();
      const r = await DW.slice(buildSlicePayload(cur, dims, fil, e));
      box.innerHTML = `<div class="ok">G-Code fertig: ${esc(r.gcode)} · ACE-Fach ${esc(slicerState.aceSlot)}</div>
        <div class="row"><button class="ghost" id="reveal-g">Ordner öffnen</button>
        <button class="ghost" id="phone-g">Ans Handy senden</button></div>`;
      $('#reveal-g').onclick = () => DW.reveal(r.gcode);
      $('#phone-g').onclick = async () => { await DW.phoneUpload(r.gcode); toast('G-Code ans Handy gesendet.'); };
    } catch (err) { box.innerHTML = `<div class="warn">${esc(err.message)}</div>`; }
  });
}
function slicerFieldsHtml(q) {
  const query = q.trim().toLowerCase();
  const groups = query ? [['quick', 'Schnell-Felder'], ...FAST_GROUPS]
    : FAST_GROUPS;
  return groups.map(([gid, glabel], i) => {
    const fields = SLICER_FIELDS.filter(f => f[2] === gid &&
      (!query || f[1].toLowerCase().includes(query) ||
        f[0].includes(query)));
    if (!fields.length) return '';
    return `<details class="fast-group" ${query || i === 0 ? 'open' : ''}><summary>${esc(glabel)} (${fields.length})</summary>
      <div class="fields">${fields.map(slicerFieldHtml).join('')}</div></details>`;
  }).join('') || '<p class="meta">Nichts gefunden. Suchwort löschen zeigt wieder alles.</p>';
}


/* ---------- Slicer wählen: Bedienung wie im Original ---------- */
const SLICER_LAYOUTS = [
  ['anycubic-next','Anycubic Slicer Next','orca','Qualität · Stärke · Geschwindigkeit · Stützen · Multimaterial · Sonstiges'],
  ['orcaslicer','OrcaSlicer','orca','Qualität · Stärke · Geschwindigkeit · Stützen · Multimaterial · Sonstiges']
];
let chooseState = { cat:'process', group:'Qualität', q:'', expert:true };
let originalListCache = null, originalListPromise = null;
async function loadOriginalList(force) {
  if (originalListCache && !force) return originalListCache;
  if (originalListPromise && !force) return originalListPromise;
  originalListPromise = DW.originalList()
    .then(list => { originalListCache = list || []; return originalListCache; })
    .finally(() => { originalListPromise = null; });
  return originalListPromise;
}
function expertStore() {
  const all = setting('expertValues') || {};
  return { process: all.process || {}, filament: all.filament || {}, machine: all.machine || {} };
}
function expertValues(cat) { return { ...expertStore()[cat] }; }
function setExpertValue(cat, key, value, def) {
  const all = expertStore();
  if (JSON.stringify(value) === JSON.stringify(def)) delete all[cat][key];
  else all[cat][key] = value;
  setting('expertValues', all);
}
function expertChangedCount(cat) {
  const all = expertStore();
  return cat ? Object.keys(all[cat]).length
    : Object.values(all).reduce((n,x)=>n+Object.keys(x).length,0);
}
function expertDisplay(v) { return Array.isArray(v) ? v.join('; ') : String(v ?? ''); }
const EXPERT_OPTION_DE = { none:'Keine', disabled:'Aus', enabled:'An',
  default:'Standard', auto:'Automatisch', classic:'Klassisch',
  regular:'Normal', combined:'Kombiniert', aligned:'Ausgerichtet',
  back:'Hinten', nearest:'Nächste', random:'Zufällig', seam:'Naht',
  'no ironing':'Kein Bügeln', monotonic:'Monoton',
  monotonicline:'Monoton (Linien)', 'zig-zag':'Zickzack',
  rectilinear:'Geradlinig', grid:'Gitter', gyroid:'Gyroid',
  crosshatch:'Kreuzschraffur', '3dhoneycomb':'3D-Waben',
  honeycomb:'Waben', concentric:'Konzentrisch', 'outer_only':'Nur außen',
  auto_brim:'Automatisch', no_brim:'Kein Haftrand',
  'normal(auto)':'Normal (automatisch)', 'tree(auto)':'Baum (automatisch)',
  'tree(manual)':'Baum (manuell)', 'normal(manual)':'Normal (manuell)',
  ensure_all:'Alle sicherstellen', ensure_moderate:'Moderat sicherstellen',
  topbottom:'Oben/Unten', external:'Nur außen', all:'Alle',
  klipper:'Klipper', marlin:'Marlin', marlin2:'Marlin 2',
  corexy:'CoreXY', i3:'i3 (Bettschubser)', FFF:'FFF',
  brass:'Messing', hardened_steel:'Gehärteter Stahl',
  undefine:'Nicht festgelegt' };
function expertOptionLabel(key, value) {
  if (typeof SLICER_FIELDS !== 'undefined') {
    const f = SLICER_FIELDS.find(x => x[0] === key && x[3] === 'select');
    if (f) { const o = (f[5] || []).find(o => String(o[0]) === String(value));
      if (o) return o[1]; }
  }
  return EXPERT_OPTION_DE[value] || value;
}
async function viewSlicerChoose(v) {
  /* Alle 525 direkt. Kein Warten auf die Original-Slicer-Erkennung:
     Reiter müssen sofort gehen, Erkennung braucht es hier nicht. */
  chooseState.expert = true;
  const chosenId = setting('chosenSlicer') || 'anycubic-next';
  const chosen = SLICER_LAYOUTS.find(x=>x[0]===chosenId) || SLICER_LAYOUTS[0];
  const printers = allPrinters();
  if (!printers.find(p=>p.key===slicerState.printer)) slicerState.printer = printers[0].key;
  const cur = printers.find(p=>p.key===slicerState.printer);
  const fil0 = selectedFilament();
  const { presets } = ensureSlicerValues(cur, fil0);
  const counts = (typeof SETTINGS_COUNTS !== 'undefined') ? SETTINGS_COUNTS
    : {process:300,filament:116,machine:109,total:525};
  const catLabels = {process:'Prozess ('+counts.process+')',filament:'Filament ('+counts.filament+')',
    machine:'Drucker ('+counts.machine+')'};
  const fieldsOf = cat =>
    (typeof SETTINGS_CATALOG !== 'undefined' && SETTINGS_CATALOG[cat]) || [];
  if (!window.__dwExpertIndex) {
    window.__dwExpertIndex = [];
    for (const cat of ['process', 'filament', 'machine'])
      for (const f of fieldsOf(cat))
        window.__dwExpertIndex.push({ cat, f,
          hay: ((typeof settingLabelDe === 'function'
              ? settingLabelDe(f) : f.label) + ' ' + f.label + ' ' +
            f.key + ' ' + f.group + ' ' +
            (typeof settingGroupDe === 'function'
              ? settingGroupDe(f.group) : '')).toLowerCase() });
    window.__dwFastSelectOpts = {};
    if (typeof SLICER_FIELDS !== 'undefined')
      for (const x of SLICER_FIELDS)
        if (x[3] === 'select') window.__dwFastSelectOpts[x[0]] = x[5].map(o => o[0]);
  }
  const groupsOf = cat => [...new Set(fieldsOf(cat).map(f=>f.group))];
  const defaultGroup = cat => {
    const pref = { process:'Qualität', filament:'Temperaturen',
      machine:'Bauraum & Düse' }[cat];
    const groups = groupsOf(cat);
    return groups.includes(pref) ? pref : groups[0];
  };
  if (!groupsOf(chooseState.cat).includes(chooseState.group))
    chooseState.group = defaultGroup(chooseState.cat);
  const presetLabel = (presets.find(p=>p.id===slicerState.preset)||{}).label || slicerState.preset || '';
  v.innerHTML = `<h1>Alle 525 Einstellungen</h1>
    <p class="sub">Experten-Editor, bewusst anders als der Schnelle Slicer: Hier gibt es kein Modell-/Drucker-/Filament-Formular und keine Schnell-Felder. Oben nur die Reiter Prozess (${counts.process}), Filament (${counts.filament}) und Drucker (${counts.machine}), darunter Gruppen und Suche über alle ${counts.total} Einstellungen. Werte ändern wird sofort gespeichert, ● = geändert. Modell, Drucker, Filament, ACE und Preset stellst du im Schnellen Slicer ein – diese Auswahl gilt auch hier beim Slicen.</p>
    <div class="card">
      <div class="row" style="margin-top:0"><span class="meta" id="ch-context">Aktuelle Auswahl aus dem Schnellen Slicer: ${esc(slicerState.model ? slicerState.model.split(/[\\/]/).pop() : 'kein Modell gewählt')} · ${esc(cur.label)} · ${esc(fil0.label)} · ACE-Fach ${esc(slicerState.aceSlot)} · Preset ${esc(presetLabel)}</span>
        <button class="ghost" id="ch-to-fast">Auswahl im Schnellen Slicer ändern</button></div>
      <div class="slicer-tabs" id="ch-cat-tabs" role="tablist" aria-label="Einstellungsbereiche"></div>
      <div class="slicer-tabs" id="ch-group-tabs" role="tablist" aria-label="Gruppen"></div>
      <div class="row"><input id="ch-q" placeholder="In allen 525 suchen: deutscher Name oder Schlüssel, z. B. Naht, Gitter-Winkel, lattice_angle_1, pressure_advance …"
          value="${esc(chooseState.q)}" style="flex:1">
        <button class="ghost" id="ch-reset-cat">Bereich zurücksetzen</button>
        <button class="ghost" id="ch-reset-all">Alles zurücksetzen</button>
        <button class="ghost" id="ch-save-profile">Mein Profil speichern</button>
        <button class="ghost" id="ch-load-profile">Mein Profil laden</button></div>
      <p class="meta" id="ch-count"></p>
      <div id="ch-fields"></div>
      <div class="row"><button class="btn" id="ch-slice">Slicen (G-Code erzeugen)</button>
        <button class="ghost" id="ch-open-original">Im Original öffnen</button>
        <button class="ghost" id="ch-export">Profil als JSON exportieren</button>
        <span class="meta" id="ch-changed-total"></span></div>
      <div id="ch-result"></div>
    </div>
    ${slicerTestPrintsHtml()}`;
  bindTestModelsCard(v);
  /* Reiter/Gruppen/Felder nur in ihrem Bereich neu zeichnen:
     kein render() der ganzen Ansicht bei jedem Klick. */
  const drawCatTabs = () => {
    $('#ch-cat-tabs').innerHTML = Object.entries(catLabels)
      .map(([cat,label]) => `<button type="button" role="tab" data-cat="${cat}"
        aria-selected="${chooseState.cat===cat}"
        class="${chooseState.cat===cat?'sel':''}">${label}${expertChangedCount(cat)?' · '+expertChangedCount(cat)+' geändert':''}</button>`).join('');
    v.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{
      chooseState.cat=b.dataset.cat;
      chooseState.group=defaultGroup(chooseState.cat);
      chooseState.q=''; $('#ch-q').value='';
      drawCatTabs(); drawGroupTabs(); drawFields();
    });
    $('#ch-changed-total').textContent =
      expertChangedCount() + ' geänderte Expertenwerte gesamt';
  };
  const drawGroupTabs = () => {
    $('#ch-group-tabs').innerHTML = groupsOf(chooseState.cat)
      .map(g=>`<button type="button" role="tab" data-group="${esc(g)}"
        aria-selected="${chooseState.group===g && !chooseState.q}"
        class="${chooseState.group===g && !chooseState.q?'sel':''}">${esc(typeof settingGroupDe==='function'?settingGroupDe(g):g)}</button>`).join('');
    v.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{
      chooseState.group=b.dataset.group; chooseState.q='';
      $('#ch-q').value=''; drawGroupTabs(); drawFields();
    });
  };
  const drawFields = () => {
    /* Lazy: ohne Suche nur die Felder der gewählten Gruppe im DOM.
       Mit Suche: Treffer aus allen 525 (Prozess+Filament+Drucker),
       jeder Treffer mit Bereich/Gruppe beschriftet und im eigenen
       Bereich speicherbar. */
    const q = chooseState.q.trim().toLowerCase();
    const catShort = {process:'Prozess',filament:'Filament',machine:'Drucker'};
    let entries;
    if (q) {
      entries = window.__dwExpertIndex.filter(x => x.hay.includes(q));
    } else {
      entries = fieldsOf(chooseState.cat)
        .filter(f => f.group===chooseState.group)
        .map(f => ({cat:chooseState.cat, f}));
    }
    const totalHits = entries.length;
    const shown = q ? entries.slice(0, 150) : entries;
    $('#ch-count').textContent = q
      ? totalHits + ' Treffer in allen ' + counts.total +
        ' Einstellungen (Prozess ' + counts.process + ', Filament ' +
        counts.filament + ', Drucker ' + counts.machine + ')' +
        (totalHits > shown.length
          ? ' – erste ' + shown.length + ' gezeigt, Suche verfeinern' : '') +
        ' · Suche „' + chooseState.q + '“'
      : entries.length + ' Einstellungen sichtbar · ' +
        catLabels[chooseState.cat] + ' · Reiter ' + (typeof settingGroupDe==='function'?settingGroupDe(chooseState.group):chooseState.group) +
        ' (nur diese Gruppe geladen)';
    const storeAll = expertStore();
    $('#ch-fields').innerHTML = shown.length
      ? '<div class="fields">' + shown.map(({cat, f})=>{
      const changed = storeAll[cat];
      const isChanged = Object.prototype.hasOwnProperty.call(changed,f.key);
      const val = isChanged ? changed[f.key] : f.default;
      let input;
      if (f.type==='check') input = `<input type="checkbox" data-expert="${f.key}" data-expert-cat="${cat}" ${String(Array.isArray(val)?val[0]:val)==='1'?'checked':''}>`;
      else if (f.type==='select' && f.options) {
        const opts = [...new Set([...(window.__dwFastSelectOpts[f.key] || []),
          ...f.options, String(Array.isArray(val)?val[0]:val)])]
          .filter(o=>o!=='');
        input = `<select data-expert="${f.key}" data-expert-cat="${cat}">
        ${opts.map(o=>`<option value="${esc(o)}" ${String(Array.isArray(val)?val[0]:val)===String(o)?'selected':''}>${esc(expertOptionLabel(f.key,o))}</option>`).join('')}</select>`; }
      else if (String(f.key).includes('gcode') || String(expertDisplay(val)).length>80)
        input = `<textarea data-expert="${f.key}" data-expert-cat="${cat}" rows="3">${esc(expertDisplay(val))}</textarea>`;
      else input = `<input data-expert="${f.key}" data-expert-cat="${cat}" value="${esc(expertDisplay(val))}">`;
      const labelDe = typeof settingLabelDe === 'function'
        ? settingLabelDe(f) : f.label;
      const groupDe = typeof settingGroupDe === 'function'
        ? settingGroupDe(f.group) : f.group;
      return `<div class="field ${isChanged?'changed':''}"><label>${isChanged?'● ':''}${esc(labelDe)}
        <span class="meta" style="display:block;font-size:11px">${esc(f.key)} · ${esc(catShort[cat])} · ${esc(groupDe)}</span></label>${input}</div>`;
    }).join('') + '</div>'
      : '<p class="meta">Nichts gefunden. Suchwort löschen zeigt wieder die Gruppen.</p>';
    v.querySelectorAll('[data-expert]').forEach(el=>el.onchange=()=>{
      const cat = el.dataset.expertCat || chooseState.cat;
      const f = fieldsOf(cat).find(x=>x.key===el.dataset.expert);
      if (!f) return;
      let val = el.type==='checkbox' ? (el.checked?'1':'0') : el.value;
      if (Array.isArray(f.default)) {
        /* G-Code/mehrzeilige Werte nie an Kommas zerreißen;
           Listen trennt ';', Dezimalkomma wird Punkt. */
        if (/gcode/i.test(f.key) || String(val).includes('\n') ||
            String(val).length > 80) val = [String(val)];
        else val = String(val).split(';').map(x => {
          const t = x.trim();
          return /^-?\d+,\d+$/.test(t) && f.default.length === 1
            ? t.replace(',', '.') : t;
        });
      } else if (f.type === 'num' && /^-?\d+,\d+%?$/.test(String(val).trim())) {
        val = String(val).trim().replace(',', '.');
      }
      setExpertValue(cat, f.key, val, f.default);
      const isChanged = Object.prototype.hasOwnProperty
        .call(expertStore()[cat], f.key);
      const box = el.closest('.field');
      if (box) { box.classList.toggle('changed', isChanged);
        const lab = box.querySelector('label');
        if (lab && lab.firstChild)
          lab.firstChild.textContent =
            (isChanged ? '● ' : '') +
            (typeof settingLabelDe === 'function'
              ? settingLabelDe(f) : f.label) + '\n        '; }
      drawCatTabs();
    });
  };
  drawCatTabs(); drawGroupTabs(); drawFields();
  let searchTimer = null;
  $('#ch-q').oninput=e=>{ const value=e.target.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>{ if (view !== 'waehlen' || !$('#ch-q')) return;
      chooseState.q=value; drawGroupTabs(); drawFields(); }, 80); };
  $('#ch-to-fast').onclick=()=>{ view='slicer'; render(); };
  $('#ch-reset-cat').onclick=()=>{ const all=expertStore();
    all[chooseState.cat]={}; setting('expertValues',all);
    drawCatTabs(); drawFields(); toast('Bereich zurückgesetzt.'); };
  $('#ch-reset-all').onclick=()=>{
    setting('expertValues',{process:{},filament:{},machine:{}});
    drawCatTabs(); drawFields(); toast('Alle Expertenwerte zurückgesetzt.'); };
  $('#ch-save-profile').onclick=()=>{ setting('myExpertProfile',
    { slicer:chosen[0], printer:slicerState.printer, values:expertStore() });
    toast('Mein Profil gespeichert.'); };
  $('#ch-load-profile').onclick=()=>{ const p=setting('myExpertProfile');
    if(!p) return toast('Noch kein eigenes Profil gespeichert.');
    setting('expertValues',p.values||{});
    if(p.slicer) setting('chosenSlicer',p.slicer);
    drawCatTabs(); drawFields(); toast('Mein Profil geladen.'); };
  $('#ch-export').onclick=async()=>{
    const p=await DW.saveText('DruckWerk-'+chosen[0]+'-Profil.json', JSON.stringify({
      slicer:chosen[1], printer:cur.label, counts,
      aceSlot:slicerState.aceSlot,
      myProfile:{ preset:slicerState.preset,
        filamentId:slicerState.filamentId,
        machineProfileId:setting('myMachineProfileId') || '' },
      values:expertStore() },null,2));
    if(p) toast('Profil gespeichert: '+p); };
  $('#ch-open-original').onclick=async()=>{
    if(!slicerState.model) return toast('Kein Modell gewählt – bitte im Schnellen Slicer wählen.');
    await DW.originalOpen(chosen[0], slicerState.model);
    toast('Im Original geöffnet: '+chosen[1]); };
  $('#ch-slice').onclick=async e=>dwGuard('slice-expert', e.currentTarget, async()=>{
    const box=$('#ch-result');
    try {
      if(!slicerState.model) throw new Error('Kein Modell gewählt – bitte im Schnellen Slicer wählen, dann hier slicen.');
      const engine=await DW.findEngine(setting('enginePath'));
      box.innerHTML='<p class="meta">Slicen läuft …</p>';
      const dims={...printerDims(slicerState.printer),
        nozzle:Number(slicerState.nozzle||0.4)};
      const fil=selectedFilament();
      const r=await DW.slice(buildSlicePayload(cur,dims,fil,engine));
      box.innerHTML=`<div class="ok">G-Code fertig: ${esc(r.gcode)} · ACE-Fach ${esc(slicerState.aceSlot)}</div>
        <div class="row"><button class="ghost" id="ch-reveal">Ordner öffnen</button>
        <button class="ghost" id="ch-phone">Ans Handy senden</button></div>`;
      $('#ch-reveal').onclick=()=>DW.reveal(r.gcode);
      $('#ch-phone').onclick=async()=>{ await DW.phoneUpload(r.gcode); toast('G-Code ans Handy gesendet.'); };
    } catch(e){ box.innerHTML=`<div class="warn">${esc(e.message)}</div>`; }
  });
}

/* ---------- Teile-Generator (70 Vorlagen wie Android) ---------- */
let deskGenUi = { q:'', cat:'Alle', sub:'Alle', favOnly:false, undo:[],
  bigPreview:true, variant:null };
function viewGenerator(v) {
  if (!deskGenState.tpl) { deskGenState.tpl = GEN_TEMPLATES[0].id; genResetParams(); }
  const tpl = GEN_TEMPLATES.find(t => t.id === deskGenState.tpl) || GEN_TEMPLATES[0];
  const favs = Array.isArray(setting('generatorFavs'))
    ? setting('generatorFavs') : [];
  const recent = Array.isArray(setting('generatorRecent'))
    ? setting('generatorRecent') : [];
  const cats = (typeof GEN_CATEGORIES !== 'undefined') ? GEN_CATEGORIES : ['Alle'];
  const catalog = (typeof GEN_CATALOG !== 'undefined') ? GEN_CATALOG : [];
  const counts = (typeof genCatalogCounts === 'function')
    ? genCatalogCounts() : {};
  let variants = (typeof genCatalogSearch === 'function')
    ? genCatalogSearch(deskGenUi.q, deskGenUi.cat) : catalog;
  if (deskGenUi.sub !== 'Alle') variants = variants.filter(vv => vv.sub === deskGenUi.sub);
  if (deskGenUi.favOnly)
    variants = variants.filter(vv => favs.includes(vv.id) || favs.includes(vv.template));
  const shownVariants = variants.slice(0, 48);
  const recentNames = recent.map(id => {
    const vv = catalog.find(x => x.id === id);
    if (vv) return vv.name;
    const t = GEN_TEMPLATES.find(x => x.id === id);
    return t ? t.name : '';
  }).filter(Boolean);
  const bed = printerDims(slicerState.printer);
  const expert = true; /* Bibliothek in allen Modi */
  const maximal = modeAtLeastDesk('maximal');
  const basicIds = ['haken','werkzeug-halter','box','winkel','knopf','griff',
    'kabelclip','schild','handy-stand','deckel','rohrschelle','regalstift'];
  const filtered = !!deskGenUi.q || deskGenUi.cat !== 'Alle' ||
    deskGenUi.sub !== 'Alle' || deskGenUi.favOnly;
  const basicHtml = `<h2>Wichtigste Grundmodelle</h2>
    <p class="meta">Direkt anklicken, Maße unten einstellen, fertig. Alle weiteren Modelle stehen unten bei „Alle Kategorien“.</p>
    <div class="gen-basic-grid">${basicIds.map(id => {
      const t = GEN_TEMPLATES.find(x => x.id === id); if (!t) return '';
      return `<div class="card gen-basic-card" data-tpl="${esc(t.id)}" tabindex="0" role="button" aria-label="${esc(t.name)} öffnen">
        <canvas class="gen-thumb" data-template-thumb="${esc(t.id)}"></canvas>
        <div class="file-name">${esc(t.icon || '◆')} ${esc(t.name)}
          <button class="star ${favs.includes(t.id)?'on':''}" data-fav="${esc(t.id)}" title="Favorit">${favs.includes(t.id)?'★':'☆'}</button></div>
        <p class="meta">${esc(t.benefit || '')}</p>
        <span class="badge">Grundmodell</span></div>`;
    }).join('')}</div>`;
  const testVariants = catalog.filter(vv =>
    vv.sub === 'Kalibrierung & Testmodelle');
  const testHtml = `<h2>Kalibrier- &amp; Testmodelle</h2>
    <p class="meta">Eigene parametrische Testteile wie im Anycubic
    Slicer: XYZ-Würfel, Testboot (Benchy-Alternative), Temperaturturm,
    Rückzug, Brücken, Überhang, Toleranz, erste Schicht,
    Materialfluss, Druckvorschub, Fadenziehen, Maßhaltigkeit.
    Anklicken, Maße/Anleitung unten, speichern + slicen.</p>
    <div class="gen-basic-grid">${testVariants.map(vv => {
      const t = GEN_TEMPLATES.find(x => x.id === vv.template);
      return `<div class="card gen-basic-card" data-variant="${esc(vv.id)}" tabindex="0" role="button" aria-label="${esc(vv.name)} öffnen">
        <canvas class="gen-thumb" data-variant-thumb="${esc(vv.id)}"></canvas>
        <div class="file-name">${esc(t ? t.icon : '◎')} ${esc(vv.name)}</div>
        <p class="meta">${esc(vv.benefit || '')}</p>
        <span class="badge">Testmodell</span></div>`;
    }).join('')}</div>`;
  const resultLabel = deskGenUi.favOnly ? '★ Favoriten' :
    deskGenUi.cat !== 'Alle' ? deskGenUi.cat +
      (deskGenUi.sub !== 'Alle' ? ' · ' + deskGenUi.sub : '') :
      'Suche: „' + deskGenUi.q + '“';
  const variantsHtml = `<div class="gen-result-head"><h2>${esc(resultLabel)}</h2>
      <button class="ghost" id="gen-clear-filter">× Filter löschen</button></div>
    <p class="meta">${variants.length} Varianten${variants.length>shownVariants.length?' (erste '+shownVariants.length+' gezeigt – Suche eingrenzen)':''}</p>
    <div class="gen-variant-grid">${(() => {
      let lastSub = null;
      return shownVariants.map(vv => {
        const head = (deskGenUi.cat !== 'Alle' || deskGenUi.q) &&
          vv.sub !== lastSub
          ? `<h3 class="gen-sub">${esc(vv.category)} · ${esc(vv.sub)}</h3>` : '';
        lastSub = vv.sub;
        const t = GEN_TEMPLATES.find(x => x.id === vv.template);
        return head + `<div class="card gen-variant" data-variant="${esc(vv.id)}" tabindex="0" role="button"
          aria-pressed="${deskGenUi.variant===vv.id}"
          style="cursor:pointer;${deskGenUi.variant===vv.id?'outline:2px solid var(--accent)':''}">
          <canvas class="gen-thumb" data-variant-thumb="${esc(vv.id)}"></canvas>
          <div class="file-name">${esc(t ? t.icon : '◆')} ${esc(vv.name)}
            <button class="star ${favs.includes(vv.id)?'on':''}" data-fav="${esc(vv.id)}" title="Favorit">${favs.includes(vv.id)?'★':'☆'}</button></div>
          <span class="badge">${esc(vv.category)}</span><span class="badge">${esc(vv.sub)}</span>
          <p class="meta">${esc(vv.benefit || '')}</p></div>`;
      }).join('') || '<p class="meta">Keine Variante gefunden. Anderes Wort versuchen, z. B. „Haken“ oder „Box“.</p>';
    })()}</div>`;
  const categoriesFoldHtml = `<details class="gen-cat-fold" ${deskGenUi.cat!=='Alle'?'open':''}>
    <summary><span>Alle Kategorien</span><small>${cats.length-1} Kategorien · ${catalog.length} Varianten · anklicken zum Ausklappen</small></summary>
    <div class="gen-cat-list">${cats.slice(1).map(c => {
      if (!window.__dwGenSubs) {
        window.__dwGenSubs = {};
        for (const vv of catalog) {
          const list = window.__dwGenSubs[vv.category] =
            window.__dwGenSubs[vv.category] || [];
          if (!list.includes(vv.sub)) list.push(vv.sub);
        }
      }
      const subs = window.__dwGenSubs[c] || [];
      return `<details class="gen-cat-small" ${deskGenUi.cat===c?'open':''}>
        <summary><span>${esc(c)}</span><small>${counts[c]||0} Varianten · ${subs.length} Unterordner</small></summary>
        <div class="gen-cat-subs">
          <button class="ghost gen-chip-small ${deskGenUi.cat===c&&deskGenUi.sub==='Alle'?'sel':''}" data-gen-cat-chip="${esc(c)}" data-gen-sub-chip="Alle">Alle in ${esc(c)}</button>
          ${subs.map(sub=>`<button class="ghost gen-chip-small ${deskGenUi.cat===c&&deskGenUi.sub===sub?'sel':''}" data-gen-cat-chip="${esc(c)}" data-gen-sub-chip="${esc(sub)}">${esc(sub)}</button>`).join('')}
        </div></details>`;
    }).join('')}</div></details>`;
  v.innerHTML = `<h1>Teile-Generator</h1>
    <p class="sub">Wichtigste Grundmodelle direkt anklicken, Maße einstellen, fertig. Alle Kategorien stehen klein unten zum Ausklappen. ${GEN_TEMPLATES.length} Vorlagen, ${catalog.length} Varianten in ${Object.keys(counts).length} Kategorien mit Unterordnern${maximal ? ' plus freier Baukasten' : ''}. Offline, kein Konto.</p>
    ${testModelsCardHtml()}
    <div class="row"><input id="gen-q" placeholder="Teil suchen: Test, XYZ-Würfel, Benchy, Temperaturturm, Haken, Box …"
        value="${esc(deskGenUi.q)}" style="flex:1">
      <button class="ghost ${!filtered?'sel':''}" id="gen-basic-btn">Grundmodelle</button>
      <button class="ghost" id="gen-favonly">${deskGenUi.favOnly?'★ Nur Favoriten':'☆ Favoriten'}</button>
      ${recentNames.length?`<span class="meta">Zuletzt: ${recentNames.map(esc).join(', ')}</span>`:''}</div>
    ${filtered ? variantsHtml : testHtml + basicHtml}
    ${categoriesFoldHtml}
    ${maximal ? `<div class="row"><span class="meta">Freier Baukasten:</span>
      <button class="ghost" data-tpl="baukasten">🧩 Baukasten öffnen</button></div>`
      : '<p class="meta">Freier Baukasten und Freiform gibt es im Maximal-Modus (Einstellungen → Ansicht).</p>'}
    <h2>${esc(tpl.name || tpl.id)} <span class="badge">${esc(tpl.category||'')}</span></h2>
    <p class="meta">${esc(tpl.note || tpl.benefit || '')}</p>
    <div class="fields">${tpl.params.map(p => {
      if (p.type === 'text') return `<div class="field"><label>${esc(p.label)}</label>
        <input data-param-text="${p.key}" value="${esc(deskGenState.params[p.key] ?? p.def)}"></div>`;
      if (p.type === 'select' || p.options) return `<div class="field"><label>${esc(p.label)}</label>
        <select data-param="${p.key}">${(p.options||[]).map(o=>{
          const ov=Array.isArray(o)?o[0]:o,ol=Array.isArray(o)?o[1]:o;
          return `<option value="${esc(ov)}" ${String(deskGenState.params[p.key])===String(ov)?'selected':''}>${esc(ol)}</option>`;}).join('')}</select></div>`;
      return `<div class="field"><label>${esc(p.label)}${p.unit?' ('+esc(p.unit)+')':''}</label>
        <input type="range" data-param="${p.key}" min="${p.min}" max="${p.max}" step="${p.step||1}" value="${deskGenState.params[p.key]}">
        <input data-param-num="${p.key}" value="${deskGenState.params[p.key]}" inputmode="decimal">
        ${p.hint?`<span class="meta">${esc(p.hint)}</span>`:''}</div>`;
    }).join('')}</div>
    <div id="gen-warn"></div>
    <canvas class="preview ${deskGenUi.bigPreview?'preview-large':''}" id="gen-canvas"></canvas>
    <p class="meta">Druckbett ${esc(bed.bedW)} × ${esc(bed.bedD)} mm · Ziehen dreht, Rad zoomt, Doppelklick setzt zurück.</p>
    <div class="row">${expert ? (tpl.presets||[]).map((pr,i)=>`<button class="ghost" data-preset="${i}">${esc(pr.name)}</button>`).join('') : ''}
      <button class="ghost" id="gen-undo" ${deskGenUi.undo.length?'':'disabled'}>↩ Rückgängig</button>
      <button class="ghost" id="gen-reset-view">Ansicht zurücksetzen</button>
      <button class="ghost" id="gen-big-preview">${deskGenUi.bigPreview?'Vorschau kleiner':'Vorschau groß'}</button></div>
    <div class="row"><button class="btn" id="gen-save">In Bibliothek speichern</button>
      <button class="ghost" id="gen-export">STL exportieren …</button>
      <button class="ghost" id="gen-export3mf">3MF exportieren …</button>
      <button class="btn" id="gen-slice">Speichern + slicen</button>
      <button class="ghost" id="gen-plate">Auf Druckplatte</button>
      ${expert ? `
      <button class="ghost" id="gen-phone">Ans Handy schicken</button>
      <button class="ghost" id="gen-share">Teilen (Ordner öffnen)</button>
      <button class="ghost" id="gen-original">In Original-Slicer öffnen</button>` : ''}
      <span class="meta" id="gen-stats"></span></div>
    <p class="meta">Speichern, STL, 3MF, Slicen und Druckplatte gehen erst, wenn die Druckbarkeitsprüfung oben grün ist.</p>`;
  bindTestModelsCard(v);
  const pushUndo = () => { deskGenUi.undo.push(JSON.stringify(deskGenState.params));
    if (deskGenUi.undo.length>30) deskGenUi.undo.shift(); };
  const selectTpl = id => { deskGenState.tpl=id; genResetParams(); deskGenUi.undo=[];
    setting('generatorRecent', [id, ...recent.filter(x=>x!==id)].slice(0,5)); render(); };
  v.querySelectorAll('[data-tpl]').forEach(c => {
    c.onclick = e => { if (!e.target.dataset.fav) selectTpl(c.dataset.tpl); };
    c.onkeydown = e => { if (e.key==='Enter'||e.key===' ') { e.preventDefault(); selectTpl(c.dataset.tpl); } };
  });
  v.querySelectorAll('[data-fav]').forEach(b=>b.onclick=e=>{ e.stopPropagation();
    const next=favs.includes(b.dataset.fav)?favs.filter(x=>x!==b.dataset.fav):[...favs,b.dataset.fav];
    setting('generatorFavs',next); render(); });
  const selectVariant = id => {
    const vv = (typeof genCatalogById === 'function')
      ? genCatalogById(id) : null;
    if (!vv) return;
    deskGenState.tpl = vv.template; genResetParams();
    Object.assign(deskGenState.params, vv.params || {});
    deskGenUi.variant = vv.id; deskGenUi.undo = [];
    setting('generatorRecent',
      [vv.id, ...recent.filter(x=>x!==vv.id)].slice(0,5));
    render();
    const c = $('#gen-canvas');
    if (c) c.scrollIntoView({ behavior:'smooth', block:'center' });
  };
  v.querySelectorAll('[data-variant]').forEach(c => {
    c.onclick = e => { if (!e.target.dataset.fav)
      selectVariant(c.dataset.variant); };
    c.onkeydown = e => { if (e.key==='Enter' || e.key===' ') {
      e.preventDefault(); selectVariant(c.dataset.variant); } };
  });
  v.querySelectorAll('[data-gen-cat-chip]').forEach(b =>
    b.onclick = () => { deskGenUi.cat = b.dataset.genCatChip;
      deskGenUi.sub = b.dataset.genSubChip || 'Alle'; deskGenUi.favOnly = false; render(); });
  v.querySelectorAll('[data-gen-sub-chip]').forEach(b =>
    b.onclick = () => { if (b.dataset.genCatChip) return;
      deskGenUi.sub = b.dataset.genSubChip; render(); });
  const clearGenFilter = () => { deskGenUi.q=''; deskGenUi.cat='Alle';
    deskGenUi.sub='Alle'; deskGenUi.favOnly=false; render(); };
  if ($('#gen-clear-filter')) $('#gen-clear-filter').onclick = clearGenFilter;
  if ($('#gen-basic-btn')) $('#gen-basic-btn').onclick = clearGenFilter;
  const thumbCanvases = Array.from(v.querySelectorAll('[data-variant-thumb],[data-template-thumb]'));
  let thumbIndex = 0;
  const drawThumbChunk = () => {
    const end = Math.min(thumbIndex + 6, thumbCanvases.length);
    for (; thumbIndex < end; thumbIndex++) {
      const cv = thumbCanvases[thumbIndex];
      if (!cv.isConnected) continue;
      if (typeof genDrawPreview !== 'function') continue;
      const vv = cv.dataset.variantThumb ? genCatalogById(cv.dataset.variantThumb) : null;
      const tplId = vv ? vv.template : cv.dataset.templateThumb;
      if (!tplId) continue;
      try {
        if (!window.__dwGenThumbCache) window.__dwGenThumbCache = new Map();
        const cache = window.__dwGenThumbCache;
        const key = tplId + '|' + JSON.stringify(vv ? (vv.params || {}) : {});
        const hit = cache.get(key);
        if (hit && cv.getContext) {
          cv.width = hit.width; cv.height = hit.height;
          cv.getContext('2d').drawImage(hit, 0, 0);
        } else {
          const res = generatePart(tplId, vv ? (vv.params || {}) : {}, slicerState.printer);
          if (res.ok) {
            genDrawPreview(cv, res, { yaw:-0.6, pitch:0.55, zoom:1 }, null);
            if (cv.width && cache.size < 96) {
              const copy = document.createElement('canvas');
              copy.width = cv.width; copy.height = cv.height;
              copy.getContext('2d').drawImage(cv, 0, 0);
              cache.set(key, copy);
            }
          }
        }
      } catch (e) { /* Vorschau optional */ }
    }
    if (thumbIndex < thumbCanvases.length)
      (window.requestIdleCallback ? requestIdleCallback(drawThumbChunk,{timeout:120}) : setTimeout(drawThumbChunk,16));
  };
  requestAnimationFrame(drawThumbChunk);
  const bigBtn = $('#gen-big-preview');
  if (bigBtn) bigBtn.onclick = () => {
    deskGenUi.bigPreview = !deskGenUi.bigPreview; render();
  };
  let genSearchTimer = null;
  if ($('#gen-q')) $('#gen-q').oninput=e=>{
    const value = e.target.value;
    if (genSearchTimer) clearTimeout(genSearchTimer);
    genSearchTimer = setTimeout(() => {
      deskGenUi.q = value; render();
      const el = $('#gen-q');
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    }, 140);
  };
  if ($('#gen-favonly')) $('#gen-favonly').onclick=()=>{ deskGenUi.favOnly=!deskGenUi.favOnly; render(); };
  let previewFrame = 0;
  const upd = () => {
    if (previewFrame) return;
    previewFrame = requestAnimationFrame(() => {
      previewFrame = 0; genPreview(v, tpl);
    });
  };
  v.querySelectorAll('[data-param]').forEach(el => {
    /* Undo-Stand VOR der Änderung sichern (Fokus/Zeiger), nicht danach. */
    let undoArmed = false;
    const arm = () => { if (!undoArmed) { pushUndo(); undoArmed = true; } };
    el.addEventListener('focus', arm);
    el.addEventListener('pointerdown', arm);
    el.oninput = () => {
      arm();
      deskGenState.params[el.dataset.param] =
        isNaN(+el.value) ? el.value : +el.value;
      const num = v.querySelector(`[data-param-num="${el.dataset.param}"]`);
      if (num) num.value = el.value; upd(); };
    el.onchange = () => { undoArmed = false; render(); };
  });
  v.querySelectorAll('[data-param-num]').forEach(el => el.onchange = () => {
    const val = parseFloat(String(el.value).trim().replace(',', '.'));
    if (isNaN(val)) { toast('Bitte eine Zahl eintragen, z. B. 12,5.');
      el.value = deskGenState.params[el.dataset.paramNum]; return; }
    pushUndo(); deskGenState.params[el.dataset.paramNum] = val; render(); });
  v.querySelectorAll('[data-param-text]').forEach(el => el.onchange = () => {
    pushUndo(); deskGenState.params[el.dataset.paramText] = el.value; render(); });
  v.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
    pushUndo(); Object.assign(deskGenState.params, tpl.presets[+b.dataset.preset].values); render(); });
  $('#gen-undo').onclick=()=>{ const prev=deskGenUi.undo.pop();
    if(prev){ deskGenState.params=JSON.parse(prev); render(); } };
  const rv = $('#gen-reset-view'); if (rv) rv.onclick = () => {
    view3d.yaw = -0.7; view3d.pitch = 0.55; view3d.zoom = 1; upd(); };
  upd();
  const buildStl = () => {
    if (!deskGenCheck.ok) {
      toast('Noch nicht druckbar: ' +
        (deskGenCheck.errors[0] || 'Bitte Maße und Warnungen oben prüfen.'));
      const w = $('#gen-warn');
      if (w) w.scrollIntoView({ behavior:'smooth', block:'center' });
      return null;
    }
    const r = tpl.build(deskGenState.params);
    const name = (typeof tpl.fileName==='function' ? tpl.fileName(deskGenState.params)
      : (tpl.name || tpl.id).replace(/[^\w\- ]/g,'') + '.stl');
    return { name, text: genStlText(r.mesh, name), mesh: r.mesh };
  };
  const genAction = (id, key, fn) => { const b = $(id); if (!b) return;
    b.onclick = async e => dwGuard(key, e.currentTarget, async () => {
      try { const s = buildStl(); if (s) await fn(s); }
      catch (err) { toast(friendlyError(err)); } }); };
  genAction('#gen-save', 'gen-save', async s => {
    const p = await DW.saveToLibrary(s.name, s.text);
    toast('Gespeichert: ' + p);
    if (store.libraryRoot) lib = await DW.scan(store.libraryRoot); });
  genAction('#gen-slice', 'gen-slice', async s => {
    slicerState.model = await DW.saveToLibrary(s.name, s.text);
    view = 'slicer'; render(); });
  genAction('#gen-plate', 'gen-plate', async s => {
    slicerState.model = await DW.saveToLibrary(s.name, s.text);
    view = 'platte'; render(); });
  genAction('#gen-phone', 'gen-phone', async s => {
    const p = await DW.saveToLibrary(s.name, s.text);
    await DW.phoneUpload(p); toast('Ans Handy geschickt: ' + s.name); });
  genAction('#gen-export', 'gen-export', async s => {
    const p = await DW.saveText(s.name, s.text);
    if (p) toast('STL gespeichert: ' + p); });
  genAction('#gen-export3mf', 'gen-export3mf', async s => {
    const p = await DW.save3mf(s.name.replace(/\.stl$/i,'.3mf'), s.text);
    if (p) toast('3MF gespeichert: ' + p); });
  genAction('#gen-share', 'gen-share', async s => {
    const p = await DW.saveToLibrary(s.name, s.text); await DW.reveal(p);
    toast('Zum Teilen bereit: ' + p); });
  genAction('#gen-original', 'gen-original', async s => {
    const p = await DW.saveToLibrary(s.name, s.text);
    await openInOriginal(p, slicerState.printer); });
}
function genResetParams() {
  const tpl = GEN_TEMPLATES.find(t => t.id === deskGenState.tpl);
  deskGenState.params = {}; tpl.params.forEach(p => deskGenState.params[p.key] = p.def);
}
let genMeshCache = { key: '', mesh: null };
function genBuildCached(tpl) {
  const key = tpl.id + '|' + JSON.stringify(deskGenState.params);
  if (genMeshCache.key === key && genMeshCache.mesh)
    return { mesh: genMeshCache.mesh };
  const r = tpl.build(deskGenState.params);
  genMeshCache = { key, mesh: r.mesh };
  return r;
}
function genPreview(v, tpl) {
  try {
    const r = genBuildCached(tpl);
    const bedNow = printerDims(slicerState.printer); drawPreview3D($('#gen-canvas'), r.mesh.tris, bedNow.bedW, bedNow.bedD); bindPreview3D($('#gen-canvas'), () => genBuildCached(tpl).mesh.tris, [bedNow.bedW, bedNow.bedD]);
    const st = typeof genMeshStats === 'function' ? genMeshStats(r.mesh) : null;
    $('#gen-stats').textContent = r.mesh.tris.length + ' Dreiecke' +
      (st && st.size ? ' · ' + st.size.map(x=>Math.round(x)).join(' × ') + ' mm' : '');
    const errors = [], warns = [];
    if (typeof tpl.validate === 'function') tpl.validate(deskGenState.params, errors, warns);
    const bed = printerDims(slicerState.printer);
    if (st && (st.size[0] > bed.bedW || st.size[1] > bed.bedD))
      errors.push('Teil ist größer als das Druckbett ('+Math.round(st.size[0])+' × '+
        Math.round(st.size[1])+' mm, Bett '+bed.bedW+' × '+bed.bedD+' mm). Kleiner machen oder drehen.');
    if (st && st.size[2] > (bed.bedH || 250))
      errors.push('Teil ist höher als der Bauraum ('+Math.round(st.size[2])+' mm).');
    const man = typeof genCheckManifold === 'function' ? genCheckManifold(r.mesh) : null;
    if (man && !man.ok) errors.push('Warnung: Das Teil ist nicht geschlossen (Mesh-Fehler: ' +
      (man.openEdges || 0) + ' offene Kanten, ' +
      (man.zeroAreaTriangles || 0) + ' Dreiecke ohne Fläche) – ' +
      'bitte Maße ändern. So wird keine STL ausgegeben.');
    deskGenCheck = { ok: errors.length === 0 && (!man || man.ok),
      errors: errors.map(w => w.message || w) };
    $('#gen-warn').innerHTML =
      (man && man.ok ? '<div class="ok">Druckbarkeit: Mesh geschlossen (manifold), Maße passen aufs Bett.</div>' : '') +
      errors.map(w => `<div class="warn">${esc(w.message || w)}</div>`).join('') +
      warns.map((w,i) => `<div class="warn">${esc(w.message || w)}
        ${w.patch ? `<button class="ghost" data-gen-fix="${i}">${esc(w.fixLabel || 'Übernehmen')}</button>` : ''}</div>`).join('');
    v.querySelectorAll('[data-gen-fix]').forEach(b=>b.onclick=()=>{
      const w=warns[+b.dataset.genFix];
      if(w && w.patch){ Object.assign(deskGenState.params,w.patch); render(); } });
  } catch (e) { deskGenCheck = { ok:false, errors:[e.message] };
    $('#gen-warn').innerHTML = `<div class="warn">Noch nicht druckbar: ${esc(e.message)} Bitte Maße ändern.</div>`; }
}
function genStlText(mesh, name) {
  if (typeof genStlAscii === 'function') return genStlAscii(mesh, name);
  let out = 'solid ' + name + '\n';
  for (const t of mesh.tris) out += ' facet normal 0 0 0\n  outer loop\n' +
    t.map(p => '   vertex ' + p.join(' ')).join('\n') + '\n  endloop\n endfacet\n';
  return out + 'endsolid ' + name + '\n';
}


async function viewHistory(v) {
  await ensureLib();
  const imports = store.importHistory || [];
  const gcodes = lib ? lib.files.filter(f => f.type === 'G-Code')
    .sort((a,b) => b.mtime - a.mtime).slice(0, 30) : [];
  v.innerHTML = `<h1>Verlauf</h1>
    <p class="sub">Importierte Modelle und die neuesten G-Code-Dateien aus deiner Bibliothek.</p>
    <h2>Import-Verlauf</h2>
    ${imports.length ? imports.map(h => `<div class="card" style="margin-bottom:10px">
      <b>📦 ${esc(h.name)}</b><div class="meta">${esc(h.src || '')} · ${esc(h.author || '')} · ${esc(h.license || '')} · ${esc(h.date || '')}</div></div>`).join('')
      : '<div class="card"><b>Noch nichts importiert.</b><p class="meta">Importiere ein Modell, dann steht es hier mit Quelle, Autor und Lizenz.</p><button class="btn" id="hist-import">Datei importieren</button></div>'}
    <h2>Neueste G-Code-Dateien</h2>
    ${gcodes.length ? gcodes.map(f => `<div class="card" style="margin-bottom:10px">
      <b>${esc(f.name)}</b><div class="meta">${esc(f.folder || 'Hauptordner')} · ${fmtSize(f.size)} · ${new Date(f.mtime).toLocaleDateString('de-DE')}</div></div>`).join('')
      : '<div class="card"><b>Kein G-Code in der Bibliothek gefunden.</b><p class="meta">Slice ein Modell oder importiere eine fertige .gcode-Datei.</p><button class="btn" id="hist-plate">Zur Druckplatte</button></div>'}`;
  const imp = $('#hist-import'); if (imp) imp.onclick = importFileDialog;
  const plate = $('#hist-plate');
  if (plate) plate.onclick = () => { view = 'platte'; render(); };
}
function viewFilament(v) {
  const spools = Array.isArray(setting('filamentSpools'))
    ? setting('filamentSpools') : [];
  const total = spools.reduce((sum, x) =>
    sum + (Number(x.grams) || 0), 0);
  v.innerHTML = `<h1>Filament-Spulen</h1>
    <p class="sub">Deine Spulen und Restmengen, nur lokal in DruckWerk gespeichert.</p>
    <div class="stats"><div class="stat"><b>${spools.length}</b><span>Spulen</span></div>
      <div class="stat"><b>${Math.round(total)} g</b><span>Rest gesamt</span></div></div>
    <div class="card"><h2 style="margin-top:0">Spule hinzufügen</h2>
      <div class="fields">
        <div class="field"><label>Name / Farbe</label><input id="spool-name" placeholder="z. B. PETG Schwarz"></div>
        <div class="field"><label>Material</label><select id="spool-material">
          ${['PETG','PLA','ABS','TPU','ASA','Sonstiges'].map(m=>`<option>${m}</option>`).join('')}
        </select></div>
        <div class="field"><label>Rest (Gramm)</label><input id="spool-grams" type="number" min="0" max="10000" value="1000"></div>
      </div>
      <div class="row"><button class="btn" id="spool-add">Spule speichern</button></div>
    </div>
    <h2>Deine Spulen</h2>
    ${spools.length ? `<div class="grid">${spools.map((x,i) => `
      <div class="card"><div class="file-name">◉ ${esc(x.name)}</div>
        <span class="badge">${esc(x.material)}</span>
        <p class="meta">Rest: ${Math.round(Number(x.grams)||0)} g</p>
        <button class="ghost" data-spool-del="${i}">Löschen</button></div>`).join('')}</div>`
      : '<div class="card"><b>Noch keine Spule eingetragen.</b><p class="meta">Trage oben deine erste Spule ein, dann siehst du hier immer die Restmenge.</p></div>'}`;
  $('#spool-add').onclick = () => {
    const name = $('#spool-name').value.trim();
    const grams = Math.max(0, Math.min(10000,
      Number($('#spool-grams').value) || 0));
    if (!name) return toast('Bitte Name oder Farbe eintragen.');
    setting('filamentSpools', [...spools,
      { name, material: $('#spool-material').value, grams }]);
    render();
  };
  v.querySelectorAll('[data-spool-del]').forEach(b => b.onclick = () => {
    const next = [...spools]; next.splice(+b.dataset.spoolDel, 1);
    setting('filamentSpools', next); render();
  });
}

/* ---------- Meta-Suche über alle Modellbibliotheken ---------- */
let metaSearchSeq = 0;
async function metaSearch(v, query) {
  const seq = ++metaSearchSeq;
  const box = v.querySelector('#meta-results');
  box.innerHTML = '<p class="meta">Suche läuft bei Printables …</p>';
  let direct = [], directNote = '';
  try { direct = await DW.modelSearch(query); }
  catch (e) { directNote = friendlyError(e); }
  if (seq !== metaSearchSeq || !box.isConnected) return;
  if (!direct.length && !directNote)
    directNote = 'Keine Treffer bei Printables. Anderes Wort versuchen, am besten Englisch, oder oben eine andere Plattform öffnen.';
  const seen = new Map(), items = [];
  for (const it of direct) {
    const k = it.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (seen.has(k)) { seen.get(k).alsoOn = [...(seen.get(k).alsoOn || []), it.source]; continue; }
    seen.set(k, it); items.push(it);
  }
  const lic = setting('modelLicense') || 'alle';
  const licNorm = x => String(x || '').toLowerCase().replace(/[\s_-]+/g, '');
  const filtered = lic === 'alle' ? items : items.filter(it => {
    const l = String(it.license || '').toLowerCase();
    return lic === 'cc-by'
      ? l.includes('attribution') && !l.includes('noncommercial')
      : licNorm(l).includes(licNorm(lic));
  });
  items.length = 0; items.push(...filtered);
  const sort = setting('modelSort') || 'downloads';
  items.sort((a,b) => sort === 'likes' ? b.likes - a.likes
    : sort === 'date' ? String(b.date).localeCompare(String(a.date))
    : sort === 'name' ? a.name.localeCompare(b.name) : b.downloads - a.downloads);
  box.innerHTML = `
    ${directNote ? `<div class="warn">${esc(directNote)}</div>` : ''}
    <p class="meta">${items.length} Treffer bei Printables · Modell öffnen, Datei herunterladen, dann unten importieren. Lizenz steht an jedem Treffer.</p>
    <div class="grid">${items.map(it => `<div class="card">
      ${it.image ? `<img class="thumb" src="${esc(it.image)}" loading="lazy" decoding="async">` : ''}
      <div class="file-name">${esc(it.name)}</div>
      <div class="meta">${esc(it.source)} · ${esc(it.author)} · Lizenz: ${esc(it.license)}</div>
      <div class="meta">${esc(it.format)} · ${it.downloads} Downloads · ${it.likes} Likes
        ${it.alsoOn ? '· auch auf ' + esc(it.alsoOn.join(', ')) : ''}</div>
      <div class="row"><button class="btn" data-open="${esc(it.url)}">Modell öffnen ↗</button>
      <button class="ghost" data-importmodel="1">Datei importieren</button>
      <button class="ghost" data-favmodel='${esc(JSON.stringify({name:it.name,url:it.url}))}'>★ Merken</button></div>
      </div>`).join('')}</div>
    `;
  box.querySelectorAll('[data-open]').forEach(b => b.onclick = () => DW.openUrl(b.dataset.open));
  box.querySelectorAll('[data-importmodel]').forEach(b => b.onclick = () => importFileDialog());
  box.querySelectorAll('[data-favmodel]').forEach(b => b.onclick = async () => {
    const m = JSON.parse(b.dataset.favmodel);
    store.links = [...(store.links || []), m]; await save({ links: store.links });
    toast('Gemerkt: ' + m.name); });
}

/* ---------- Drucker: Home Assistant + Wege ---------- */
const PRINTER_KINDS = [
  ['anycubic','Anycubic','Kobra S1 Combo / Kobra 3 V2 / i3 Mega S · HA, Handy, Cloud-App oder LAN'],
  ['offline','Ohne Verbindung','G-Code speichern, SD/USB oder PC-Server']
];
let haWizard = { connected: false, entities: [], suggestions: null, analysis: null,
  confirmed: false, uploaded: null, file: null, startedAt: 0,
  discovery: null, startWay: 'button', servicePrinter: '',
  cameraCache: {}, cameraLoading: false, cameraLoadedAt: 0,
  heatTemps: null, heatConfirm: false };
/* Upload gilt nur für genau den Drucker/Weg, für den er lief:
   bei Wechsel zurücksetzen, sonst könnte eine file_id von
   Mein S1 für Mein Kobra 3 starten. */
function haResetUpload() {
  haWizard.uploaded = null;
  const m = document.querySelector('#ha-uploaded-manual');
  if (m) m.checked = false;
  const st = document.querySelector('#ha-upload-state');
  if (st) st.textContent = 'Noch nicht hochgeladen.';
}
/* EINE Bestätigung statt Checkliste. Der Stand lebt in
   haWizard (nicht nur im DOM), damit er Rerender und Upload
   überlebt und der Haken sichtbar bleibt. Zurückgesetzt nur
   bei Drucker-/Dateiwechsel und nach erfolgreichem Start. */
function haSetConfirmed(value) {
  haWizard.confirmed = !!value;
  const c = document.querySelector('#ha-confirm');
  if (c) c.checked = haWizard.confirmed;
}
/* Letzter erfolgreicher HA-Stand (Cache aus dem Hauptprozess,
   ohne Token). Nur Anzeige/Zuordnung – gilt nie als verbunden. */
function haCache() {
  const c = store && store.haCache;
  if (!c || !c.at) return null;
  let base = String(setting('haBase') || '').trim().replace(/\/+$/, '');
  if (base && !/^https?:\/\//i.test(base)) base = 'http://' + base;
  if (c.base && base && c.base.replace(/\/+$/, '') !== base)
    return null;
  return c;
}
function haCacheText(c) {
  if (!c) return '';
  const when = new Date(c.at).toLocaleString('de-DE');
  const counts = c.counts
    ? ` · ${c.counts.entities} Entitäten · ${c.counts.anycubic} ` +
      `Anycubic · ${c.counts.cameras} Kameras` : '';
  const list = Array.isArray(c.entities) && c.entities.length
    ? ` · ${c.entities.length} Drucker-/Kamera-Entitäten` : '';
  return `Letzter Stand (Cache, nicht live) von ${when}${counts}${list}.`;
}
async function viewPrinter(v) {
  const saved = await DW.printerGetSetup().catch(()=>({selected:'anycubic',setup:{}}));
  /* Alte fremde Verbindungswege gibt es nicht mehr. */
  const selected = ['anycubic','offline'].includes(saved.selected)
    ? saved.selected : 'anycubic';
  const setup = saved.setup || {};
  const cfg = setup[selected] || {};
  /* Ausgewählter Drucker ist verbindlich (Nutzer: Kobra S1 Combo):
     Modell-Auswahl bzw. gespeicherte Startweg-Auswahl bestimmt,
     für welchen Drucker Discovery/Kamera/Heizen gelten. */
  const modelKeyUi = /Kobra S1/i.test(cfg.model || '') ? 'kobra-s1'
    : /Kobra 3/i.test(cfg.model || '') ? 'kobra-3' : '';
  const savedDisc0 = setting('haPrinterDiscovery') || {};
  if (!haWizard.servicePrinter)
    haWizard.servicePrinter = savedDisc0.selectedPrinterKey ||
      modelKeyUi || '';
  const haCache0 = haCache();
  let panel = '';
  if (selected === 'anycubic') panel = `
    <h2>Anycubic einrichten</h2>
    <div class="fields">
      <div class="field"><label>Drucker</label><select id="pr-model">
        ${['Kobra S1 Combo','Kobra 3 V2'].map(m=>`<option ${cfg.model===m?'selected':''}>${m}</option>`).join('')}</select></div>
      <div class="field"><label>Weg</label><select id="pr-way">
        ${[['ha','Home Assistant (empfohlen)'],['handy','Über Handy-App'],['cloud','Offizielle Anycubic-App (Cloud)'],['lan','LAN direkt (Warnung)']]
          .map(([id,label])=>`<option value="${id}" ${cfg.way===id?'selected':''}>${label}</option>`).join('')}</select></div>
      <div class="field"><label>LAN-Adresse (nur bei LAN)</label>
        <div class="paste-row"><input id="pr-base" value="${esc(cfg.base||'')}" placeholder="192.168.1.10">${pasteBtnHtml('pr-base')}</div></div>
    </div>
    <div class="warn">LAN-Modus wirft den Drucker aus Anycubic-Konto und Home Assistant und muss danach neu gekoppelt werden. Für Senden/Drucken ist Home Assistant, Handy oder die offizielle App der sichere Weg.</div>
    <div class="row"><button class="btn" id="pr-save">Auswahl speichern</button>
      <button class="ghost" data-go="handy">Handy-Verbindung öffnen</button>
      <button class="ghost" data-go="original">Anycubic Slicer Next öffnen</button></div>`;
  else panel = `
    <h2>Ohne Verbindung</h2>
    <p class="sub">G-Code in DruckWerk slicen und dann auf SD-Karte/USB kopieren oder über den PC-Server ans Handy geben.</p>
    <div class="fields"><div class="field"><label>Übergabe</label><select id="pr-way">
      ${[['sd','SD-Karte'],['usb','USB-Stick'],['server','PC-Server / Handy']]
        .map(([id,label])=>`<option value="${id}" ${cfg.way===id?'selected':''}>${label}</option>`).join('')}</select></div></div>
    <div class="row"><button class="btn" id="pr-save">Auswahl speichern</button>
      <button class="ghost" data-go="slicer">Slicer öffnen</button>
      <button class="ghost" data-go="server">PC-Server öffnen</button>
      <button class="ghost" data-go="bibliothek">Bibliothek öffnen</button></div>`;
  v.innerHTML = `<h1 id="printer-status">Drucker</h1>
    <p class="sub">Drucker wählen, Status und Temperaturen sehen,
    Kamera, Vorheizen und Drucken. Einrichtung, Diagnose und
    Entitäten stehen in Einstellungen → Diagnose.</p>
    <div class="card" id="printer-menu" style="margin-top:14px">
      <div id="ha-printer-menu"></div><div id="ha-error"></div>
    </div>
    <div class="card" id="ha-testdruck" style="margin-top:14px">
      <h2 style="margin-top:0">Drucken</h2>
      <p class="sub">Datei wählen, Upload, einmal bestätigen, Druck starten.
      Upload und Start sind getrennt, nichts startet automatisch.</p>
      <h3>Datei</h3>
      <div class="row"><button class="btn" id="ha-guided-testprint">Geführter Testdruck: XYZ-Würfel</button>
        <span class="meta">20×20×20 mm, mit deinem aktuellen Profil slicen. Upload und Start bleiben getrennt.</span></div>
      <p class="meta" id="ha-guided-state">Testdruck-Ablauf: 1. XYZ-Würfel erzeugen + slicen · 2. Upload (startet nichts) · 3. Einmal bestätigen · 4. Druck starten.</p>
      <div class="row"><button class="ghost" id="ha-testmodel">Testmodell erzeugen</button>
        <button class="ghost" id="ha-pick-gcode">Fertige G-Code-Datei wählen</button>
        <span class="meta" id="ha-file">${haWizard.file ? esc(haWizard.file) : 'Noch keine Datei gewählt.'}</span></div>
      <h3>Upload (startet keinen Druck)</h3>
      <div class="row"><button class="ghost" id="ha-upload-phone">Datei ans Handy hochladen</button>
        <button class="ghost" id="ha-upload-entity">HA-Upload-Entität auslösen</button>
        <button class="ghost" id="ha-upload-service">HA-Upload-Aktion (getrennt, startet keinen Druck)</button>
        <label><input type="checkbox" id="ha-uploaded-manual" ${haWizard.uploaded ? 'checked' : ''}>
        Datei ist am Drucker (Name manuell geprüft)</label></div>
      <p class="meta" id="ha-upload-state">${haWizard.uploaded ? 'Upload erledigt: ' + esc(haWizard.uploaded) : 'Noch nicht hochgeladen.'}</p>
      <label class="ha-confirm"><input type="checkbox" id="ha-confirm" ${haWizard.confirmed ? 'checked' : ''}>
        <b>Bett frei, richtiger Drucker, Filament passt, ich beobachte die erste Schicht.</b></label>
      <div id="ha-start-assistant"></div>
      <div class="row"><button class="btn" id="ha-start" disabled>Druck starten</button>
        <span class="meta" id="ha-start-hint"></span></div>
      <h3>Erste Schicht, Status, Kamera</h3>
      <div id="ha-live"><p class="meta">Nach dem Start: erste Schicht beobachten.
      Status und Kamera aktualisieren sich hier alle 5 Sekunden.</p></div>
      <div class="row"><button class="ghost" id="ha-pause">Pause</button>
        <button class="ghost" id="ha-resume">Fortsetzen</button>
        <button class="ghost" id="ha-cancel">Abbrechen</button>
        <button class="ghost" id="ha-camera-btn">Kamera laden</button></div>
      <div id="cam-box"></div>
    </div>
    <details style="margin-top:14px"><summary>Einrichtung
      (Druckerart/Verbindungsweg, nur bei Wechsel nötig)</summary>
    <div class="slicer-cards" role="radiogroup" aria-label="Drucker auswählen">
      ${PRINTER_KINDS.map(([id,name,desc])=>`
        <button class="slicer-card ${id===selected?'sel':''}" data-printer-kind="${id}"
          role="radio" aria-pressed="${id===selected}" aria-checked="${id===selected}">
          <b>${id===selected?'● ':''}${esc(name)}</b><br><span class="meta">${esc(desc)}</span>
        </button>`).join('')}
    </div>
    <div class="card" id="printer-panel">${panel}<div id="pr-state"></div></div>
    </details>
    <div class="card" style="margin-top:14px">
      <p class="meta">Home-Assistant-Einrichtung, Diagnose und
      Entitäten-Zuordnung brauchst du im Normalweg nicht – sie
      stehen in <b>Einstellungen → Diagnose</b>.</p>
      <div class="row"><button class="ghost" id="ha-goto-diagnose">
      Einstellungen → Diagnose öffnen</button></div>
    </div>`;
  const collect = () => {
    const out = {};
    const val = id => { const el=$(id); return el ? el.value.trim() : undefined; };
    if ($('#pr-model')) out.model = val('#pr-model');
    if ($('#pr-way')) out.way = val('#pr-way');
    if ($('#pr-base')) out.base = val('#pr-base');
    return out;
  };
  v.querySelectorAll('[data-printer-kind]').forEach(b=>b.onclick=async()=>{
    await DW.printerSaveSetup(b.dataset.printerKind, {});
    setting('printerKind', b.dataset.printerKind);
    render();
  });
  v.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{ view=b.dataset.go; render(); });
  const saveBtn = $('#pr-save');
  if (saveBtn) saveBtn.onclick=async()=>{ try {
      const data = collect();
      await DW.printerSaveSetup(selected, data);
      /* Modell-Auswahl = ausgewählter Drucker (verbindlich). */
      if (selected === 'anycubic' && data.model) {
        const key = /Kobra S1/i.test(data.model) ? 'kobra-s1'
          : /Kobra 3/i.test(data.model) ? 'kobra-3' : '';
        if (key && key !== haWizard.servicePrinter) {
          haWizard.servicePrinter = key;
          haResetUpload(); haSetConfirmed(false);
          const savedNow = await DW.haSelectDiscoveryPrinter(key)
            .catch(() => null);
          if (savedNow) {
            haWizard.discovery = savedNow;
            store.settings.haPrinterDiscovery = savedNow;
          }
          drawHaDiscovery(); drawHaStartWay();
          drawHaPrinterMenu(); updateHaStart();
        }
      }
      $('#pr-state').innerHTML='<div class="ok">Gespeichert. Auswahl und Einrichtung bleiben erhalten.</div>';
    } catch(e){ $('#pr-state').innerHTML=`<div class="warn">${esc(friendlyError(e))}</div>`; } };
  /* HA-Adresse/Token werden in Einstellungen → Diagnose
     gepflegt; hier nur gespeicherte Adresse, Token im Main. */
  const creds = async () => [setting('haBase') || '', ''];
  const haEntitiesSaved = () => setting('haEntities') || {};
  /* Automatische Erkennung: config_entry/printer_id/device_id
     pro Drucker aus Home Assistant (Main-Prozess speichert in
     Settings, keine Secrets). Manuell nur eingeklappter Fallback
     und gewinnt gegen Automatik. */
  /* Alt-Stand <=1.8.10: print_local_file/change_print_* nie
     als Start-Aktion anzeigen/nutzen (HA-400-Ursache). */
  const haValidSvc = (svc, kinds) => {
    if (!svc || !svc.name) return null;
    const n = String(svc.name);
    const kind = /^print_and_upload/i.test(n) ? 'print_and_upload'
      : /^(upload|upload_gcode|gcode_upload)(_|$)/i.test(n) &&
          !/print/i.test(n) ? 'upload'
      : /^(start_print|print_start|start)(_|$)/i.test(n) &&
          !/(pause|resume|cancel|stop|abort|local|change)/i.test(n)
        ? 'start' : 'other';
    return kinds.includes(kind) ? { ...svc, kind } : null;
  };
  const haDiscoverySaved = () => {
    const raw = haWizard.discovery ||
      setting('haPrinterDiscovery') || null;
    if (!raw) return null;
    const startService = haValidSvc(raw.startService, ['start']);
    const combinedService = haValidSvc(raw.combinedService,
      ['print_and_upload']);
    const uploadService = haValidSvc(raw.uploadService, ['upload']);
    return { ...raw, startService, combinedService, uploadService,
      service: startService || combinedService || uploadService ||
        haValidSvc(raw.service,
          ['start', 'print_and_upload', 'upload']) };
  };
  const HA_ID_FIELDS = [['configEntry','config_entry'],
    ['printerId','printer_id'], ['deviceId','device_id']];
  const haEffectiveIds = entry => {
    const manual = (entry && entry.manual) || {};
    const choice = (entry && entry.choice) || {};
    const out = {};
    for (const [field] of HA_ID_FIELDS)
      out[field] = manual[field] || choice[field] ||
        (entry && entry[field]) || null;
    return out;
  };
  /* Verbindlich ausgewählter Drucker: Startweg-Auswahl, sonst
     gespeicherte Auswahl, sonst Modell (Kobra S1 Combo). */
  const haSelectedKey = () => {
    const saved = haDiscoverySaved();
    return haWizard.servicePrinter ||
      (saved && saved.selectedPrinterKey) || modelKeyUi || '';
  };
  const haSelectedEntry = () => {
    const saved = haDiscoverySaved();
    const key = haSelectedKey();
    return { saved, key,
      entry: saved && saved.printers && saved.printers[key],
      control: saved && saved.controls && saved.controls[key] };
  };
  const haPrinterLabel = key => {
    const saved = haDiscoverySaved();
    const entry = saved && saved.printers && saved.printers[key];
    const control = saved && saved.controls && saved.controls[key];
    return (entry && entry.label) || (control && control.label) ||
      (key === 'kobra-s1' ? 'Kobra S1 Combo'
        : key === 'kobra-3' ? 'Kobra 3 V2' : key || 'Drucker');
  };
  /* Kamera des ausgewählten Druckers: gespeicherte Wahl, sonst
     einzige erkannte Druckerkamera. Alte globale Zuordnung
     (evtl. Küchenkamera) zählt nur, wenn sie zu diesem Drucker
     gehört – sonst wird sie ignoriert, nie automatisch genommen. */
  const haCurrentCamera = () => {
    const { saved, key, control } = haSelectedEntry();
    const chosen = (setting('haPrinterCameras') || {})[key] || '';
    const cands = (control && control.cameras) || [];
    /* Gespeicherte Kamera unavailable, Cloud-Kamera idle:
       Fallback muss greifen statt leerem Bild. */
    const chosenState = (cands.find(c => c.entity === chosen) ||
      {}).state;
    if (chosen && control && control.camera &&
        control.camera !== chosen &&
        /^(unavailable|unknown)$/i.test(String(chosenState || '')))
      return { entity: control.camera,
        source: 'Fallback: gespeicherte Kamera unavailable, ' +
          'verfügbare Druckerkamera für ' + haPrinterLabel(key) };
    if (chosen) return { entity: chosen, source: 'gespeicherte Wahl' };
    if (control && control.camera)
      return { entity: control.camera,
        source: 'erkannte Druckerkamera für ' + haPrinterLabel(key) };
    const legacy = haEntitiesSaved().camera || '';
    if (legacy && cands.some(c => c.entity === legacy))
      return { entity: legacy, source: 'erkannte Druckerkamera' };
    return { entity: '', source: '' };
  };
  const haCameraHtml = () => {
    const { entity } = haCurrentCamera();
    const cached = entity && haWizard.cameraCache[entity];
    if (!cached) return '';
    /* src per Code statt ins HTML (kein Attribut-Ausbruch). */
    return '<img data-ha-cam-img style="max-width:100%;' +
      'border-radius:12px;margin-top:12px" ' +
      'alt="Druckerkamera aus Home Assistant">' +
      '<p class="meta">Kamerabild von ' +
      esc(new Date(cached.at).toLocaleString('de-DE')) +
      (cached.cached ? ' (letztes Bild, Cache)' : '') + '.</p>';
  };
  const drawHaCameraBoxes = (html, errorHtml) => {
    for (const id of ['#ha-menu-cam-box', '#cam-box']) {
      const box = $(id);
      if (box) {
        box.innerHTML = (errorHtml || '') + html;
        const img = box.querySelector('[data-ha-cam-img]');
        const { entity } = haCurrentCamera();
        const cached = entity && haWizard.cameraCache[entity];
        if (img && cached) img.src = cached.dataUrl;
      }
    }
    document.querySelectorAll('[data-ha-cam-retry]').forEach(b =>
      b.onclick = () => loadHaCamera());
  };
  /* Kamera laden: Standbild/Stream über HA (Main), harte Frist,
     deutscher Fehler + erneut laden, Cache mit Zeitstempel.
     Kein Endlos-Laden, keine fremde Kamera. */
  const loadHaCamera = async () => {
    if (haWizard.cameraLoading) return;
    const { key } = haSelectedEntry();
    const { entity } = haCurrentCamera();
    if (!entity) {
      const msg = 'Keine Druckerkamera für ' + haPrinterLabel(key) +
        ' zugeordnet. Oben „Drucker-Entitäten laden“, dann im ' +
        'Drucker-Menü die Druckerkamera wählen. Andere Kameras ' +
        '(z. B. Küche) werden nicht automatisch genommen.';
      drawHaCameraBoxes(haCameraHtml(),
        '<div class="warn">' + esc(msg) + '</div>');
      toast(msg);
      return;
    }
    haWizard.cameraLoading = true;
    drawHaCameraBoxes(haCameraHtml(),
      '<p class="meta">Kamera lädt … (höchstens 20 Sekunden, ' +
      'danach kommt ein klarer Fehler statt Endlos-Laden)</p>');
    try {
      const r = await dwWithTimeout(
        DW.haCamera((setting('haBase') || ''), '', entity, key),
        25000,
        'Kamera antwortet nicht (Zeitüberschreitung). ' +
        '„Kamera erneut laden“ versuchen.');
      const result = typeof r === 'string'
        ? { dataUrl: r, at: new Date().toISOString(), cached: false }
        : r;
      haWizard.cameraCache[entity] = result;
      haWizard.cameraLoadedAt = Date.now();
      drawHaCameraBoxes(haCameraHtml(),
        result.cached && result.error
          ? '<div class="warn">' + esc(result.error) +
            '<br>Gezeigt wird das letzte Bild (Cache). ' +
            '<button class="ghost" data-ha-cam-retry>' +
            'Kamera erneut laden</button></div>' : '');
    } catch (err) {
      haWizard.cameraLoadedAt = Date.now();
      drawHaCameraBoxes(haCameraHtml(),
        '<div class="warn"><b>Kamera konnte nicht geladen ' +
        'werden.</b><br>' + esc(friendlyError(err)) +
        (haWizard.cameraCache[entity]
          ? '<br>Gezeigt wird das letzte Bild (Cache) mit ' +
            'Zeitstempel.' : '') +
        '<br><button class="ghost" data-ha-cam-retry>' +
        'Kamera erneut laden</button></div>');
    } finally { haWizard.cameraLoading = false; }
  };
  /* Drucker-Menü für den ausgewählten Drucker: Status/
     Temperaturen, Kamera (eindeutig je Drucker, auswählbar),
     Vorheizen Düse/Bett mit Zielwerten aus Filament/Profil,
     Abkühlen. Heizen nur mit Bestätigung. */
  const drawHaPrinterMenu = () => {
    const box = $('#ha-printer-menu'); if (!box) return;
    const { saved, key, control } = haSelectedEntry();
    const label = haPrinterLabel(key);
    const analysis = haWizard.analysis;
    const ap = analysis && (analysis.printers || [])
      .find(p => p.key === key);
    const fil = selectedFilament();
    const vals = slicerState.values || {};
    const isPetg = /PETG/i.test(
      ((fil && (fil.type + ' ' + fil.label)) || ''));
    const profNozzle = parseFloat(vals.nozzle_temperature) ||
      (fil && fil.nozzle) || 250;
    /* des Nutzers PETG: Bett-Ziel 85 °C. Generische Preset-Werte
       (70/80 °C) dürfen das nicht unterschreiten; nur eine
       ausdrückliche Hand-Änderung im Feld unten gilt. */
    let profBed = parseFloat(vals.hot_plate_temp ||
      vals.bed_temperature) || (fil && fil.bed) || 70;
    if (isPetg && profBed < 85) profBed = 85;
    if (!haWizard.heatTemps || !haWizard.heatTempsManual)
      haWizard.heatTemps = { nozzle: profNozzle, bed: profBed };
    const heat = (control && control.heat) || {};
    const heatActual = heat.actual || {};
    const fmtTemp = v => v === null || v === undefined ||
        !Number.isFinite(Number(v)) ? 'unbekannt'
      : String(Math.round(Number(v) * 10) / 10)
          .replace('.', ',') + ' °C';
    const zielIst = (role, name) => {
      const ent = heat[role], act = heatActual[role];
      return name + ' Ziel ' +
        esc(haWizard.heatTemps[role]) + ' °C' +
        (ent ? ' (' + esc(ent.entity) + ', in HA eingestellt: ' +
          fmtTemp(ent.current) + ')' : ' (keine Ziel-Entität)') +
        ', Ist ' + fmtTemp(act && act.value);
    };
    const canHeatBed = !!(heat.bed || heat.service);
    const canHeatNozzle = !!(heat.nozzle || heat.service);
    const heatParts = [
      heat.nozzle ? 'Düse: ' + heat.nozzle.label : null,
      heat.bed ? 'Bett: ' + heat.bed.label : null,
      heat.preheatButton
        ? 'Vorheiz-Button: ' + heat.preheatButton.label : null,
      heat.service ? 'HA-Aktion: ' + heat.service.domain + '.' +
        heat.service.name : null].filter(Boolean);
    const { entity: camEntity, source: camSource } =
      haCurrentCamera();
    const cands = (control && control.cameras) || [];
    const foreign = ((saved && saved.allCameras) || [])
      .filter(c => !c.printerKey);
    const camOptions =
      '<option value="">– Druckerkamera wählen –</option>' +
      (cands.length
        ? '<optgroup label="Für ' + esc(label) + ' erkannt">' +
          cands.map(c => '<option value="' + esc(c.entity) + '"' +
            (c.entity === camEntity ? ' selected' : '') + '>' +
            esc(c.label) + (c.state ? ' · ' + esc(c.state) : '') + '</option>')
            .join('') + '</optgroup>' : '') +
      (foreign.length
        ? '<optgroup label="Andere Kameras (nur manuell wählen, ' +
          'nie automatisch)">' +
          foreign.map(c => '<option value="' + esc(c.entity) + '"' +
            (c.entity === camEntity ? ' selected' : '') + '>' +
            esc(c.label) + ' – keine Drucker-Kamera erkannt</option>')
            .join('') + '</optgroup>' : '');
    const menuPrinters = saved && saved.printers &&
      Object.keys(saved.printers).length
      ? Object.values(saved.printers)
      : [{ key: 'kobra-s1', label: 'Kobra S1 Combo' },
         { key: 'kobra-3', label: 'Kobra 3 V2' }];
    const ace = (control && control.aceSlots) || [];
    box.innerHTML =
      '<h2 style="margin-top:0">Drucker</h2>' +
      '<div class="fields"><div class="field"><label>Drucker ' +
      'wählen</label><select id="ha-menu-printer">' +
      menuPrinters.map(e => '<option value="' + esc(e.key) + '"' +
        (e.key === key ? ' selected' : '') + '>' +
        esc(e.label || e.key) + '</option>').join('') +
      '</select></div></div>' +
      '<p>' + (ap ? '<b>' + esc(ap.display) + '</b>'
        : haWizard.connected
          ? 'Status für ' + esc(label) + ' noch nicht erkannt.'
          : 'Status wird automatisch geladen, wenn Home ' +
            'Assistant eingerichtet ist. Einrichtung und ' +
            'Diagnose stehen in Einstellungen → Diagnose.') +
      '</p>' +
      (ace.length
        ? '<p><b>ACE:</b> ' + ace.map(x =>
            'Fach ' + (x.slot || '?') +
            (x.material ? ' · ' + esc(x.material) : '') +
            (String(slicerState.aceSlot) === String(x.slot)
              ? ' (im Slicer gewählt)' : '')).join(' &nbsp; ') +
          '</p>' : '') +
      '<h3>Kamera (' + esc(label) + ')</h3>' +
      (cands.length
        ? '<p class="meta">Erkannte Druckerkamera(s) für ' +
          esc(label) + ': ' +
          cands.map(c => esc(c.label)).join(', ') +
          (camEntity ? '. Aktiv: <b>' + esc(camEntity) +
            '</b> (' + esc(camSource) + ').' : '. Bitte wählen.') +
          '</p>'
        : '<p class="warn">Keine Druckerkamera für ' + esc(label) +
          ' erkannt. Andere Kameras (z. B. Küche) werden nicht ' +
          'automatisch genommen – nur wenn du sie hier ' +
          'ausdrücklich wählst.</p>') +
      '<div class="fields"><div class="field"><label>Kamera für ' +
      esc(label) + ' (Auswahl wird gespeichert)</label>' +
      '<select id="ha-menu-camera">' + camOptions +
      '</select></div></div>' +
      '<div class="row"><button class="ghost" ' +
      'id="ha-menu-camera-btn">Kamera laden</button>' +
      '<span class="meta">Standbild/Stream über Home Assistant, ' +
      'höchstens 20 Sekunden, sonst klarer Fehler + erneut ' +
      'laden. Letztes Bild bleibt mit Zeitstempel sichtbar.</span></div>' +
      '<div id="ha-menu-cam-box">' + haCameraHtml() + '</div>' +
      '<h3>Vorheizen / Abkühlen (' + esc(label) + ')</h3>' +
      '<p class="meta">Zielwerte aus deinem Filament/Profil: ' +
      esc((fil && fil.label) || 'Filament') + ' – Düse ' +
      profNozzle + ' °C, Bett ' + profBed + ' °C' +
      (isPetg ? ' (PETG: Bett-Ziel 85 °C)' : '') +
      '. „Vorheizen: Düse + Bett“ setzt beide Ziele, Bett ' +
      'zuerst, und meldet Ziel/Ist zurück. Werte kannst du ' +
      'hier anpassen (Düse 150–320 °C, Bett 30–120 °C).</p>' +
      '<p class="meta">Aktuell: ' + zielIst('bed', 'Bett') +
      ' · ' + zielIst('nozzle', 'Düse') + '.</p>' +
      (!canHeatBed && heat.nozzle
        ? '<p class="warn"><b>Bett-Ziel-Entität ' +
          '(betttemperatur_einstellen) für ' + esc(label) +
          ' nicht gefunden.</b> „Vorheizen: Düse + Bett“ ist ' +
          'gesperrt, damit die Düse nicht allein heizt. ' +
          'Entitäten neu laden / Diagnose prüfen.</p>' : '') +
      (heatParts.length
        ? '<p class="meta">Heiz-Weg in Home Assistant: ' +
          esc(heatParts.join(' · ')) + '.</p>'
        : '<p class="warn">Home Assistant bietet für ' +
          esc(label) + ' keine Heiz-Aktion (keine ' +
          'Zieltemperatur-Entität, kein Vorheiz-Button, keine ' +
          'preheat/set_temperature-Aktion gefunden). Vorheizen ' +
          'geht dann nur am Drucker oder in der Anycubic-/'+
          'Handy-App. Erst „Drucker-Entitäten laden“, falls noch ' +
          'nicht geschehen.</p>') +
      '<div class="fields">' +
      '<div class="field"><label>Düse Ziel (°C)</label>' +
      '<input id="ha-heat-nozzle" type="number" min="150" ' +
      'max="320" value="' + esc(haWizard.heatTemps.nozzle) +
      '"></div>' +
      '<div class="field"><label>Bett Ziel (°C)</label>' +
      '<input id="ha-heat-bed" type="number" min="30" max="120" ' +
      'value="' + esc(haWizard.heatTemps.bed) + '"></div></div>' +
      '<label class="ha-confirm"><input type="checkbox" ' +
      'id="ha-heat-confirm"' +
      (haWizard.heatConfirm ? ' checked' : '') +
      '> <b>Ich bin am Drucker, Bett ist frei.</b> ' +
      '(Pflicht vor dem Heizen)</label>' +
      '<div class="row">' +
      '<button class="btn" data-ha-heat="both"' +
      (canHeatBed && canHeatNozzle ? '' : ' disabled') +
      '>Vorheizen: Düse + Bett (' +
      esc(haWizard.heatTemps.nozzle) + ' / ' +
      esc(haWizard.heatTemps.bed) + ' °C)</button>' +
      '<button class="ghost" data-ha-heat="bed"' +
      (canHeatBed ? '' : ' disabled') +
      '>Nur Bett vorheizen</button>' +
      '<button class="ghost" data-ha-heat="nozzle"' +
      (canHeatNozzle ? '' : ' disabled') +
      '>Nur Düse vorheizen</button>' +
      '<button class="ghost" data-ha-heat="cooldown">Abkühlen (0 °C)</button>' +
      '</div><div id="ha-heat-state"></div>';
    const menuPrinter = $('#ha-menu-printer');
    if (menuPrinter) menuPrinter.onchange = async () => {
      haWizard.servicePrinter = menuPrinter.value;
      haWizard.heatConfirm = false;
      haWizard.heatTempsManual = false;
      haResetUpload(); haSetConfirmed(false);
      try {
        const savedNow = await DW.haSelectDiscoveryPrinter(
          menuPrinter.value);
        haWizard.discovery = savedNow;
        store.settings.haPrinterDiscovery = savedNow;
      } catch (err) { toast(friendlyError(err)); }
      drawHaPrinterMenu(); drawHaDiscovery(); drawHaStartWay();
      updateHaStart();
      toast(haPrinterLabel(menuPrinter.value) +
        ' ist jetzt ausgewählt (gespeichert).');
    };
    const camSel = $('#ha-menu-camera');
    if (camSel) camSel.onchange = async () => {
      try {
        const map = await DW.haSavePrinterCamera(key, camSel.value);
        store.settings.haPrinterCameras = map;
        toast(camSel.value
          ? 'Kamera für ' + label + ' gespeichert.'
          : 'Kamera-Auswahl für ' + label + ' gelöscht.');
        drawHaPrinterMenu();
      } catch (err) { toast(friendlyError(err)); }
    };
    const camBtn = $('#ha-menu-camera-btn');
    if (camBtn) camBtn.onclick = () => loadHaCamera();
    const nz = $('#ha-heat-nozzle'), bd = $('#ha-heat-bed');
    if (nz) nz.onchange = () => {
      haWizard.heatTemps.nozzle = Number(nz.value);
      haWizard.heatTempsManual = true;
    };
    if (bd) bd.onchange = () => {
      haWizard.heatTemps.bed = Number(bd.value);
      haWizard.heatTempsManual = true;
    };
    const conf = $('#ha-heat-confirm');
    if (conf) conf.onchange = () =>
      haWizard.heatConfirm = conf.checked;
    box.querySelectorAll('[data-ha-heat]').forEach(btn => {
      btn.onclick = async e => dwGuard('ha-heat-' + btn.dataset.haHeat,
        e.currentTarget, async () => {
          const state = $('#ha-heat-state');
          const mode = btn.dataset.haHeat;
          haWizard.heatTemps = {
            nozzle: Number($('#ha-heat-nozzle').value),
            bed: Number($('#ha-heat-bed').value) };
          haWizard.heatConfirm = $('#ha-heat-confirm').checked;
          if (mode !== 'cooldown' && !haWizard.heatConfirm) {
            if (state) state.innerHTML =
              '<div class="warn">Bitte vor dem Heizen bestätigen: ' +
              '„Ich bin am Drucker, Bett ist frei.“ ' +
              'Es wurde nichts gesendet.</div>';
            return;
          }
          try {
            const r = await DW.haHeat({
              base: (setting('haBase') || ''),
              connected: haWizard.connected,
              printerKey: key, mode,
              nozzle: haWizard.heatTemps.nozzle,
              bed: haWizard.heatTemps.bed,
              confirmed: haWizard.heatConfirm });
            if (state) state.innerHTML =
              '<div class="ok">' + esc(r.message) + '</div>';
            toast(r.message);
          } catch (err) {
            if (state) {
              state.innerHTML =
                '<div class="warn">' + esc(friendlyError(err)) +
                '<br><button class="ghost" data-ha-heat-diag>' +
                'Einstellungen → Diagnose öffnen (HA-Fehler ' +
                'kopierbar, ohne Token)</button></div>';
              const db = state.querySelector('[data-ha-heat-diag]');
              if (db) db.onclick = () => {
                haWizard.openDiagnose = true;
                view = 'einstellungen'; render();
              };
            }
          }
        });
    });
  };
  const drawHaDiscovery = () => {
    const box = $('#ha-discovery'); if (!box) return;
    const saved = haDiscoverySaved();
    const printers = saved && saved.printers
      ? Object.values(saved.printers) : [];
    if (!printers.length) {
      box.innerHTML = '<p class="meta"><b>Automatische Erkennung ' +
        '(config_entry / printer_id / device_id):</b> noch nichts ' +
        'gefunden. „1. Verbindung prüfen“ oder „Drucker-Entitäten ' +
        'laden“ – DruckWerk liest die Angaben dann selbst aus ' +
        'Home Assistant, du musst nichts eintragen.</p>';
      return;
    }
    const selKey = haSelectedKey();
    const ordered = [...printers].sort((a, b) =>
      (b.key === selKey) - (a.key === selKey));
    const svc = saved.service;
    const renderEntry = entry => {
      const isSel = entry.key === selKey;
      const eff = haEffectiveIds(entry);
      const manual = entry.manual || {};
      const choice = entry.choice || {};
      const rows = HA_ID_FIELDS.map(([field, label]) => {
        const cands = ((entry.candidates || {})[field]) || [];
        let assistant = '';
        if (isSel && cands.length >= 1 && !manual[field] &&
            (!eff[field] || choice[field])) {
          assistant = '<div class="warn" style="margin:6px 0">' +
            '<b>Auswahl-Assistent ' + label + ' für ' +
            esc(entry.label || entry.key) + ':</b> ' +
            (cands.length === 1
              ? 'Ein Kandidat gefunden – bitte anklicken und ' +
                'damit bestätigen. '
              : 'Mehrere gleichwertige Kandidaten – bitte den ' +
                'richtigen anklicken. ') +
            'Auswahl wird gespeichert, nichts wird geraten, ' +
            'keine ID eintragen:' +
            cands.map((c, i) =>
              '<br><label><input type="radio" name="ha-choice-' +
              esc(entry.key) + '-' + field + '" value="' +
              esc(c.value) + '" data-ha-choice="' +
              esc(entry.key) + ':' + field + '"' +
              (choice[field] === c.value ? ' checked' : '') +
              '> <b>' + esc(c.label || ('Möglichkeit ' + (i + 1))) +
              '</b> <span class="meta">(' + esc(c.source || '') +
              ')</span></label>').join('') + '</div>';
        } else if (cands.length && !eff[field]) {
          assistant = '<br><span class="meta">Kandidaten: ' +
            cands.map(c => esc(c.label)).join(' / ') +
            (isSel ? ' – bitte im Auswahl-Assistenten wählen.'
              : ' – anderer Drucker, für ' +
                esc(haPrinterLabel(selKey)) +
                ' nicht relevant.') + '</span>';
        }
        return '<br><span class="meta">' + label + ': </span>' +
          (eff[field]
            ? '<b>' + esc(eff[field]) + '</b> <span class="meta">(' +
              (manual[field] ? 'manuell eingetragen'
                : choice[field]
                  ? 'im Auswahl-Assistenten gewählt, gespeichert'
                  : esc((entry.sources || {})[field] ||
                      'automatisch gefunden')) + ')</span>'
            : '<b>nicht gefunden</b>') + assistant;
      }).join('');
      const manualFields = HA_ID_FIELDS.map(([field, label]) =>
        '<div class="field"><label>' + label +
        ' (leer = automatisch)</label><div class="paste-row">' +
        '<input id="ha-manual-' + esc(entry.key) + '-' + field +
        '" data-ha-manual="' + esc(entry.key) + ':' + field +
        '" value="' + esc(manual[field] || '') +
        '" placeholder="' + esc(entry[field] || 'automatisch') +
        '">' + pasteBtnHtml('ha-manual-' + entry.key + '-' + field) +
        '</div></div>').join('');
      return '<div class="ok" style="margin:8px 0"><b>' +
        esc(entry.label || entry.key) +
        (isSel ? ' (ausgewählt – diese Angaben gelten)' : '') +
        '</b>' + rows +
        '<details><summary>Manueller Fallback (nur wenn etwas ' +
        'fehlt)</summary>' +
        '<div class="fields">' + manualFields + '</div>' +
        '<div class="row"><button class="ghost" ' +
        'data-ha-manual-save="' + esc(entry.key) +
        '">Manuelle Angaben speichern</button></div></details></div>';
    };
    const selEntry = ordered.find(e => e.key === selKey);
    const others = ordered.filter(e => e.key !== selKey);
    const otherLabels = others.map(e => e.label || e.key);
    const notes = (saved.notes || []).filter(n =>
      !otherLabels.some(l => n.startsWith(l + ':')));
    box.innerHTML = '<h3>Automatisch gefunden für ' +
      esc(haPrinterLabel(selKey)) +
      ' (ausgewählt, nichts eintragen nötig)</h3>' +
      (selEntry ? renderEntry(selEntry)
        : '<p class="warn">Für ' + esc(haPrinterLabel(selKey)) +
          ' noch keine Angaben gefunden. „Drucker-Entitäten ' +
          'laden“ ausführen.</p>') +
      (others.length
        ? '<details><summary>Anderer Drucker (' +
          esc(otherLabels.join(', ')) +
          ') – für die aktuelle Auswahl nicht relevant</summary>' +
          others.map(renderEntry).join('') + '</details>' : '') +
      '<p class="meta">' + (svc
        ? 'HA-Start-Aktion gefunden: <b>' +
          esc(svc.domain + '.' + svc.name) + '</b> – unten im ' +
          'Testdruck als Startweg wählbar, aber nur nach ' +
          'einer Bestätigung. Kein Auto-Upload/Start. ' +
          'uploaded_gcode_file kommt aus Upload/Dateiname, ' +
          'nichts eintragen.'
        : 'Keine HA-Start-Aktion in Home Assistant ' +
          'gefunden – Start läuft weiter über die Button-Entität.') +
      '</p>' +
      (notes.length
        ? '<details><summary>Hinweise zur Erkennung</summary>' +
          '<span class="meta">' +
          notes.map(n => esc(n)).join('<br>') +
          '</span></details>' : '');
    box.querySelectorAll('[data-ha-choice]').forEach(radio => {
      radio.onchange = async () => {
        const [key, field] = radio.dataset.haChoice.split(':');
        try {
          const savedNow = await DW.haSaveDiscoveryChoice(
            key, field, radio.value);
          haWizard.discovery = savedNow;
          store.settings.haPrinterDiscovery = savedNow;
          drawHaDiscovery(); drawHaStartWay();
          drawHaPrinterMenu(); updateHaStart();
          toast('Auswahl für ' + haPrinterLabel(key) +
            ' gespeichert.');
        } catch (err) { toast(friendlyError(err)); }
      };
    });
    box.querySelectorAll('[data-ha-manual-save]').forEach(btn => {
      btn.onclick = async () => {
        const key = btn.dataset.haManualSave;
        const manual = {};
        box.querySelectorAll('[data-ha-manual]').forEach(inp => {
          const [k, field] = inp.dataset.haManual.split(':');
          if (k === key && inp.value.trim())
            manual[field] = inp.value.trim();
        });
        try {
          const savedNow = await DW.haSaveDiscoveryManual(key, manual);
          haWizard.discovery = savedNow;
          store.settings.haPrinterDiscovery = savedNow;
          drawHaDiscovery(); drawHaStartWay();
          drawHaPrinterMenu(); updateHaStart();
          toast('Gespeichert. Leere Felder bleiben automatisch.');
        } catch (err) { toast(friendlyError(err)); }
      };
    });
  };
  /* Startweg: Button-Entität (Standard) oder print_and_upload-
     Aktion (Upload+Start in einem, nur nach einer Bestätigung). */
  const drawHaStartWay = () => {
    const box = $('#ha-startway'); if (!box) return;
    const saved = haDiscoverySaved();
    const svc = saved && saved.service;
    let printers = saved && saved.printers
      ? Object.values(saved.printers) : [];
    if (!printers.length)
      printers = [{ key: 'kobra-s1', label: 'Kobra S1 Combo' },
        { key: 'kobra-3', label: 'Kobra 3 V2' }];
    if (!haWizard.servicePrinter)
      haWizard.servicePrinter = (saved &&
        saved.selectedPrinterKey) || modelKeyUi || printers[0].key;
    /* Nur Druckerwechsel setzt Upload + Bestätigung zurück;
       Startweg-Wechsel, Auswahl und Upload lassen sie stehen. */
    const resetGate = () => {
      haResetUpload(); haSetConfirmed(false);
      updateHaStart();
    };
    box.innerHTML = '<div class="fields">' +
      '<div class="field"><label>Ausgewählter Drucker ' +
      '(verbindlich für Menü, Kamera, Heizen, Start)</label>' +
      '<select id="ha-service-printer">' +
      printers.map(entry => '<option value="' + esc(entry.key) + '"' +
        (haWizard.servicePrinter === entry.key ? ' selected' : '') +
        '>' + esc(entry.label || entry.key) +
        (haWizard.servicePrinter === entry.key
          ? ' (ausgewählt)' : '') + '</option>').join('') +
      '</select></div>' +
      (svc
        ? '<div class="field"><label>Startweg</label>' +
          '<select id="ha-start-way">' +
          '<option value="button"' +
          (haWizard.startWay === 'button' ? ' selected' : '') +
          '>Button-Entität (Upload getrennt vorher)</option>' +
          '<option value="service"' +
          (haWizard.startWay === 'service' ? ' selected' : '') +
          '>HA-Aktion ' + esc(svc.domain + '.' + svc.name) +
          (svc.kind === 'start'
            ? ' (Start nach getrenntem Upload, nur nach einer Bestätigung)'
            : ' (Upload+Start, nur nach einer Bestätigung)') +
          '</option></select></div>'
        : '<p class="meta">Startweg: Button-Entität ' +
          '(keine HA-Start-Aktion gefunden).</p>') +
      '</div>';
    if (!svc) haWizard.startWay = 'button';
    const way = $('#ha-start-way');
    if (way) way.onchange = e => {
      haWizard.startWay = e.target.value; updateHaStart();
    };
    $('#ha-service-printer').onchange = async e => {
      haWizard.servicePrinter = e.target.value;
      haWizard.heatConfirm = false;
      haWizard.heatTempsManual = false;
      haResetUpload();
      try {
        const savedNow = await DW.haSelectDiscoveryPrinter(
          e.target.value);
        haWizard.discovery = savedNow;
        store.settings.haPrinterDiscovery = savedNow;
      } catch (err) { toast(friendlyError(err)); }
      drawHaDiscovery(); drawHaPrinterMenu(); resetGate();
      toast(haPrinterLabel(e.target.value) +
        ' ist jetzt ausgewählt (gespeichert).');
    };
  };
  const applyHaDiscovery = discovery => {
    if (!discovery) return;
    /* Live-Aktualisierung alle 5 s darf offene manuelle Felder
       nicht wegzeichnen, wenn sich nichts geändert hat. */
    if (JSON.stringify(haDiscoverySaved()) ===
        JSON.stringify(discovery)) return;
    haWizard.discovery = discovery;
    store.settings.haPrinterDiscovery = discovery;
    drawHaDiscovery(); drawHaStartWay(); drawHaPrinterMenu();
    updateHaStart();
  };
  /* Falsche Alt-Zuordnung erkennen: Ziel- statt Ist-Entität,
     anderer Drucker (charlies_s1 vs. charlie_druck),
     ACE-Trocknung als Restzeit, Lüfter als Geschwindigkeit. */
  const haRoleValid = (role, id, key) => {
    if (!id) return false;
    const h = '_' + String(id).toLowerCase() + '_';
    const domain = String(id).split('.')[0];
    const other = (/_charlies_s1_/.test(h) && key !== 'kobra-s1') ||
      (/_charlie_druck_/.test(h) && key !== 'kobra-3');
    if (key && other) return false;
    if (['bed','nozzle','chamber','speed','remaining','layer',
        'totalLayers','progress','status'].includes(role) &&
        ['number','input_number'].includes(domain)) return false;
    if (['bed','nozzle','chamber','speed'].includes(role) &&
        /(einstellen|target|soll|ziel|set_bed|set_nozzle)/.test(h))
      return false;
    if (role === 'remaining' &&
        /(ace|trocknung|drying|dryer)/.test(h)) return false;
    if (role === 'speed' && /(lue?fter|fan)/.test(h)) return false;
    if (role === 'layer' && /(gesamt|total)/.test(h)) return false;
    return true;
  };
  const drawHaEntities = () => {
    const box = $('#ha-entities'); if (!box) return;
    const savedMap = haEntitiesSaved();
    const sug = haWizard.suggestions || {};
    const selKey = haSelectedKey();
    const byPrinter = (sug.byPrinter || {})[selKey] || {};
    const all = haWizard.entities;
    const field = (key, label, domains) => {
      const opts = all.filter(e => domains.includes(e.id.split('.')[0]));
      const suggested = byPrinter[key] ||
        (sug[key] || []).find(id => haRoleValid(key, id, selKey)) ||
        '';
      const current = haRoleValid(key, savedMap[key], selKey)
        ? savedMap[key] : suggested;
      return `<div class="field"><label>${label}${suggested ? ' · Vorschlag: ' + esc(suggested) : ''}</label>
        <select data-ha-entity="${key}">
          <option value="">– bitte auswählen –</option>
          ${opts.map(e => `<option value="${esc(e.id)}" ${e.id===current?'selected':''}>${esc(e.name)} (${esc(e.id)} · ${esc(e.state)})</option>`).join('')}
        </select></div>`;
    };
    /* Status/Temperaturen dürfen auch aus Attributen einer
       Kamera-/Sensor-Entität kommen, deshalb alle drei Domains.
       Gespeicherte (manuelle) Auswahl gewinnt immer. */
    box.innerHTML = all.length
      ? field('start','Start / Drucken',['button','switch']) +
        field('pause','Pause',['button','switch']) +
        field('resume','Fortsetzen',['button','switch']) +
        field('cancel','Abbrechen',['button','switch']) +
        field('upload','Upload (falls vorhanden)',['button','switch']) +
        field('status','Status (auch Attribut-Quelle)',['sensor','binary_sensor','camera']) +
        field('progress','Fortschritt (auch Attribut-Quelle)',['sensor','binary_sensor','camera']) +
        field('nozzle','Düse-Temperatur (auch Attribut-Quelle)',['sensor','binary_sensor','camera']) +
        field('bed','Bett-Temperatur (auch Attribut-Quelle)',['sensor','binary_sensor','camera']) +
        field('chamber','Kammer-Temperatur (auch Attribut-Quelle)',['sensor','binary_sensor','camera']) +
        field('remaining','Restzeit (Druck, keine ACE-Trocknung)',['sensor']) +
        field('layer','Aktuelle Schicht',['sensor']) +
        field('totalLayers','Schichten gesamt',['sensor']) +
        field('speed','Druckgeschwindigkeit (kein Lüfter)',['sensor']) +
        '<p class="meta">Kamera steht im Drucker-Menü oben und ' +
        'gilt nur für den ausgewählten Drucker – eine ' +
        'Küchenkamera wird nie automatisch genommen.</p>'
      : '<p class="meta">Noch keine Entitäten geladen. Oben „1. Verbindung prüfen“, dann „Drucker-Entitäten laden“.</p>';
    box.querySelectorAll('[data-ha-entity]').forEach(sel => {
      sel.onchange = () => {
        setting('haEntities', { ...haEntitiesSaved(),
          [sel.dataset.haEntity]: sel.value });
        /* Zuordnung ändern löscht weder Upload noch Bestätigung. */
        updateHaStart();
      };
    });
    /* Vorschlag nur übernehmen, wenn noch nichts gespeichert ist
       und es genau einen Vorschlag gibt – sichtbar im Feld. */
    const next = { ...savedMap }; let changed = false;
    for (const key of ['start','pause','resume','cancel','upload','status','progress','nozzle','bed','chamber','remaining','layer','totalLayers','speed']) {
      const suggestion = byPrinter[key] ||
        ((sug[key] || []).length === 1 &&
         haRoleValid(key, sug[key][0], selKey) ? sug[key][0] : '');
      /* Falsch gespeichert (Ziel/anderer Drucker/ACE/Lüfter):
         verwerfen und durch Vorschlag des ausgewählten
         Druckers ersetzen, sonst leer lassen. */
      if (next[key] && !haRoleValid(key, next[key], selKey)) {
        if (suggestion) next[key] = suggestion;
        else delete next[key];
        changed = true;
      } else if (!next[key] && suggestion) {
        next[key] = suggestion; changed = true;
      }
    }
    if (changed) { setting('haEntities', next); drawHaEntities(); }
  };
  /* Auswahl-Assistent direkt dort, wo der Start blockiert:
     über dem Start-Knopf, sobald printer_id (oder eine andere
     Pflicht-Angabe der HA-Aktion) für den ausgewählten
     Drucker fehlt – auch bei nur einem Kandidaten. Kandidaten
     tragen verständliche Geräte-/Druckernamen (z. B. Charlies
     S1 / Mein Kobra 3), Auswahl wird gespeichert, keine ID
     eintragen, nichts wird geraten. Der andere Drucker
     blockiert den ausgewählten nicht. */
  const drawHaStartAssistant = () => {
    const box = $('#ha-start-assistant'); if (!box) return;
    const saved = haDiscoverySaved();
    const key = haWizard.servicePrinter || haSelectedKey();
    const entry = saved && saved.printers && saved.printers[key];
    const svc = (saved && saved.service) || null;
    if (!entry) {
      box.innerHTML = haWizard.startWay === 'service'
        ? '<div class="warn" style="margin:8px 0"><b>' +
          'Auswahl-Assistent:</b> Für ' +
          esc(haPrinterLabel(key)) +
          ' sind noch keine Drucker-Angaben erkannt, der Start ' +
          'ist deshalb gesperrt. Bitte Entitäten laden lassen ' +
          '(Einstellungen → Diagnose) – keine ID eintragen.</div>'
        : '';
      return;
    }
    const eff = haEffectiveIds(entry);
    const manual = entry.manual || {};
    const required = new Set(['printerId']);
    if (svc) {
      const map = { config_entry: 'configEntry',
        config_entry_id: 'configEntry', printer_id: 'printerId',
        device_id: 'deviceId' };
      for (const f of svc.fields || [])
        if (f.required && map[f.name]) required.add(map[f.name]);
      if ((svc.target || []).includes('device'))
        required.add('deviceId');
    }
    const fields = HA_ID_FIELDS.filter(([field]) =>
      required.has(field) && !eff[field] && !manual[field] &&
      /* printer_id nur zeigen, wenn sie den Service-Start
         blockiert oder Kandidaten zur Wahl stehen. */
      (haWizard.startWay === 'service' ||
        (((entry.candidates || {})[field]) || []).length >= 1));
    if (!fields.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="warn" style="margin:8px 0">' +
      '<b>Auswahl-Assistent direkt hier:</b> ' +
      fields.map(([, label]) => label).join(' / ') +
      ' für ' + esc(entry.label || haPrinterLabel(key)) +
      ' fehlt bzw. ist mehrdeutig – der Start ist deshalb ' +
      'gesperrt. Bitte den richtigen Kandidaten anklicken ' +
      'und „Auswahl speichern“ drücken. Keine ID eintragen, ' +
      'nichts wird geraten; der andere Drucker blockiert ' +
      esc(entry.label || haPrinterLabel(key)) + ' nicht.' +
      fields.map(([field, label]) => {
        const cands = ((entry.candidates || {})[field]) || [];
        if (!cands.length)
          return '<br><b>' + label + ':</b> noch kein Kandidat ' +
            'gefunden. Bitte „Drucker-Entitäten laden“ ' +
            '(Einstellungen → Diagnose) – die Angabe wird ' +
            'automatisch gelesen, nichts eintragen.';
        return '<br><b>' + label + ' für ' +
          esc(entry.label || key) + ':</b>' +
          (cands.length === 1
            ? ' ein Kandidat gefunden, bitte bestätigen:'
            : ' bitte wählen:') +
          cands.map((c, i) =>
            '<br><label><input type="radio" ' +
            'name="ha-start-choice-' + field + '" value="' +
            esc(c.value) + '" data-ha-start-choice="' +
            esc(key) + ':' + field + '"> <b>' +
            esc(c.label || ('Möglichkeit ' + (i + 1))) +
            '</b> <span class="meta">(' + esc(c.source || '') +
            ')</span></label>').join('') +
          '<br><button class="btn" ' +
          'data-ha-start-choice-save="' + esc(key) + ':' +
          field + '">Auswahl speichern</button> ' +
          '<span class="meta">Auswahl gilt für ' +
          esc(entry.label || key) +
          ' und bleibt gespeichert.</span>';
      }).join('') + '</div>';
    box.querySelectorAll('[data-ha-start-choice-save]')
      .forEach(btn => {
        btn.onclick = async () => {
          const [pkey, field] =
            btn.dataset.haStartChoiceSave.split(':');
          const radio = box.querySelector(
            'input[name="ha-start-choice-' + field +
            '"]:checked');
          if (!radio) {
            toast('Bitte zuerst einen Kandidaten anklicken ' +
              '(z. B. Mein S1) – keine ID eintragen.');
            return;
          }
          try {
            const savedNow = await DW.haSaveDiscoveryChoice(
              pkey, field, radio.value);
            haWizard.discovery = savedNow;
            store.settings.haPrinterDiscovery = savedNow;
            drawHaDiscovery(); drawHaStartWay();
            drawHaPrinterMenu(); updateHaStart();
            toast('Auswahl für ' + haPrinterLabel(pkey) +
              ' gespeichert – Angabe ist jetzt zugeordnet, ' +
              'nichts eingetragen.');
          } catch (err) { toast(friendlyError(err)); }
        };
      });
  };
  const updateHaStart = () => {
    const btn = $('#ha-start'); if (!btn) return;
    const confEl = $('#ha-confirm');
    if (confEl) confEl.checked = !!haWizard.confirmed;
    drawHaStartAssistant();
    const missing = [];
    if (!haWizard.connected) missing.push('Verbindung prüfen');
    if (haWizard.startWay === 'service') {
      /* HA-Start-Aktion für den ausgewählten Drucker:
         uploaded_gcode_file ist keine Eingabe – sie kommt aus
         Upload-Antwort/Dateiname und fehlt vor dem Upload nie
         als Start-Angabe. Nur bei reiner Start-Aktion muss der
         Upload vorher getrennt erledigt sein. */
      const saved = haDiscoverySaved();
      const entry = saved && saved.printers &&
        saved.printers[haWizard.servicePrinter];
      const svc = (saved && saved.service) || {};
      if (!haWizard.file && !haWizard.uploaded)
        missing.push('G-Code-Datei wählen');
      /* Upload/Start getrennt auch bei print_and_upload_*:
         uploaded_gcode_file = file_id aus /api/file_upload,
         ein Dateiname (manuell abgehakt) reicht nicht. */
      if (!haWizard.uploaded ||
          /\.gcode$/i.test(String(haWizard.uploaded)))
        missing.push('Upload erledigen (uploaded_gcode_file ' +
          'kommt als file_id aus dem Upload, nichts eintragen)');
      if (!entry)
        missing.push('Drucker-Angaben für ' +
          haPrinterLabel(haWizard.servicePrinter) +
          ' erkennen lassen');
      else {
        const eff = haEffectiveIds(entry);
        for (const f of svc.fields || []) {
          if (!f.required) continue;
          if (/uploaded_gcode_file|uploaded_file/.test(f.name))
            continue; /* kommt aus Upload/Dateiname */
          const map = { config_entry: 'configEntry',
            config_entry_id: 'configEntry', printer_id: 'printerId',
            device_id: 'deviceId' };
          if (map[f.name] && !eff[map[f.name]])
            missing.push(f.name + ' für ' +
              haPrinterLabel(haWizard.servicePrinter) +
              ' direkt über dem Start-Knopf im Auswahl-Assistenten wählen (keine ID eintragen)');
        }
        if ((svc.target || []).includes('device') && !eff.deviceId)
          missing.push('device_id für ' +
            haPrinterLabel(haWizard.servicePrinter) +
            ' direkt über dem Start-Knopf im Auswahl-Assistenten wählen (keine ID eintragen)');
      }
    } else {
      if (!haWizard.uploaded) missing.push('Upload erledigen');
      if (!haEntitiesSaved().start) missing.push('Start-Entität zuordnen');
    }
    if (!haWizard.confirmed)
      missing.push('Bestätigung setzen: „Bett frei, richtiger ' +
        'Drucker, Filament passt, erste Schicht beobachten“');
    btn.disabled = missing.length > 0;
    $('#ha-start-hint').textContent = missing.length
      ? 'Noch offen: ' + missing.join(' · ')
      : haWizard.startWay === 'service'
        ? 'Alles geprüft. Die HA-Aktion sendet genau eine Payload laut HA-Beschreibung – kein Auto-Retry.'
        : 'Alles geprüft. Start sendet genau einen Befehl an Home Assistant.';
  };
  /* Fehler stehen in der Karte (nicht nur als Toast, der
     weggeht), mit Erneut-versuchen + Diagnose + Cache-Stand. */
  const haErrorHtml = (err, retryId) => {
    const c = haCache();
    return `<div class="warn"><b>Home Assistant: Das hat nicht ` +
      `geklappt.</b><br>${esc(friendlyError(err))}` +
      (c ? `<br>${esc(haCacheText(c))}` : '') +
      (retryId ? `<br><button class="ghost" ` +
        `data-ha-retry="${esc(retryId)}">Erneut versuchen</button> `
        : '<br>') +
      `<button class="ghost" data-ha-copy-diag>` +
      `Diagnose kopieren</button> ` +
      `<button class="ghost" data-ha-diag>Einstellungen → Diagnose öffnen</button>` +
      `<br><span class="meta">Diagnose enthält gesendete ` +
      `Payload (bereinigt) und HA-Antwort, keinen Token. ` +
      `Kein automatischer zweiter Versuch.</span></div>`;
  };
  const bindHaError = box => {
    if (!box) return;
    box.querySelectorAll('[data-ha-retry]').forEach(b =>
      b.onclick = async () => {
        try { clearHaError(); await loadHaEntities(); }
        catch (err) { showHaError(err, 'ha-load'); }
      });
    box.querySelectorAll('[data-ha-diag]').forEach(b =>
      b.onclick = () => {
        haWizard.openDiagnose = true;
        view = 'einstellungen'; render();
      });
    box.querySelectorAll('[data-ha-copy-diag]').forEach(b =>
      b.onclick = async () => {
        try {
          const r = await DW.haDiagnose(setting('haBase') || '', '');
          await DW.writeClipboard(r.text || friendlyError(
            box.dataset.haError || ''));
          toast('Diagnose kopiert (ohne Token).');
        } catch {
          await DW.writeClipboard(
            box.dataset.haError || 'HA-Fehler ohne Details');
          toast('Fehler kopiert (Diagnose nicht ladbar).');
        }
      });
  };
  const showHaError = (err, retryId) => {
    const box = $('#ha-error');
    if (box) {
      box.dataset.haError = friendlyError(err);
      box.innerHTML = haErrorHtml(err, retryId);
      bindHaError(box);
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };
  const clearHaError = () => {
    const box = $('#ha-error'); if (box) box.innerHTML = '';
  };
  const HA_ROLE_LABEL = { status: 'Status', progress: 'Fortschritt',
    nozzle: 'Düse', bed: 'Bett', chamber: 'Kammer', camera: 'Kamera' };
  const haPrinterCards = (analysis, cached) => {
    if (!analysis || !Array.isArray(analysis.printers) ||
        !analysis.printers.length)
      return '<p class="meta">Kein Drucker sicher erkannt. ' +
        '„Diagnose“ zeigt Kandidaten-Entitäten mit Gründen; ' +
        'unsichere Zuordnung wird nicht geraten.</p>';
    return analysis.printers.map(p => {
      const src = Object.entries(p.sources || {})
        .map(([r, x]) => HA_ROLE_LABEL[r] + ': ' + x.entity +
          ' (' + x.source + (x.manual ? ', manuell' : '') + ')')
        .join(' · ');
      const cands = Object.entries(p.candidates || {})
        .filter(([, list]) => list && list.length)
        .map(([r, list]) => '<b>Kandidaten ' + HA_ROLE_LABEL[r] +
          ' (nicht zugeordnet):</b><br>' + list.map(c =>
            esc(c.entity) + ' [' + esc(c.source) +
            (c.value ? ' = ' + esc(c.value) : '') + '] – ' +
            esc(c.reason)).join('<br>')).join('<br>');
      return `<div class="${p.offline ? 'warn' : 'ok'}" style="margin:8px 0">
        <b>${esc(p.display)}</b>${cached ? ' <span class="meta">(Cache, nicht live)</span>' : ''}
        ${p.offline && p.offlineReason ? `<br><span class="meta">Offline: ${esc(p.offlineReason)} – keine Live-Werte anzeigen.</span>` : ''}
        ${p.progressNote && p.progress === null ? `<br><span class="meta">${esc(p.progressNote)}</span>` : ''}
        <br><span class="meta">Zugeordnet: ${esc(src || 'nichts sicher zugeordnet')}</span>
        ${cands ? `<details><summary>Kandidaten / warum nicht zugeordnet</summary><span class="meta">${cands}</span></details>` : ''}
      </div>`;
    }).join('') +
    (analysis.unassigned && analysis.unassigned.length
      ? `<details><summary>Nicht zugeordnete Kandidaten (${analysis.unassigned.length})</summary>
         <span class="meta">${analysis.unassigned.map(c =>
           esc(HA_ROLE_LABEL[c.role] || c.role) + ': ' + esc(c.entity) +
           ' [' + esc(c.source) + (c.value ? ' = ' + esc(c.value) : '') +
           '] – ' + esc(c.reason)).join('<br>')}</span></details>`
      : '');
  };
  const drawHaList = (list, analysis, cached) => {
    const box = $('#ha-list'); if (!box) return;
    box.innerHTML = (list.length || analysis)
      ? haPrinterCards(analysis || haWizard.analysis, cached) +
        `<details><summary>Alle Drucker-/Kamera-Entitäten (${list.length})</summary>
        <table><tr><th>Entität</th><th>Status</th><th></th></tr>
        ${list.map(e => `<tr><td>${esc(e.name)}<br><span class="meta">${esc(e.id)}</span></td>
          <td>${esc(e.state)}</td>
          <td>${e.id.startsWith('camera.') ? `<button class="ghost" data-cam="${esc(e.id)}">Kamera</button>` : ''}</td></tr>`).join('')}
        </table></details>`
      : '<p class="meta">Keine Drucker-/Kamera-Entitäten gefunden. Ist die Anycubic-Integration in Home Assistant eingerichtet?</p>';
    box.querySelectorAll('[data-cam]').forEach(b => b.onclick = async () => {
      /* Nur die Kamera des ausgewählten Druckers laden; eine
         andere (z. B. Küche/K3) wird nicht still genommen. */
      const { entity } = haCurrentCamera();
      if (b.dataset.cam !== entity) {
        toast('Diese Kamera gehört nicht zum ausgewählten ' +
          'Drucker (' + haPrinterLabel(haSelectedKey()) +
          '). Bitte im Drucker-Menü die Druckerkamera wählen.');
        const menu = $('#printer-menu');
        if (menu) menu.scrollIntoView({ behavior: 'smooth' });
        return;
      }
      await loadHaCamera();
    });
  };
  /* Cache sofort zeigen (nicht live, Start bleibt gesperrt),
     statt leer/endlos zu laden. */
  if (haCache0 && Array.isArray(haCache0.entities) &&
      haCache0.entities.length && !haWizard.entities.length) {
    haWizard.entities = haCache0.entities;
    haWizard.analysis = haCache0.analysis || null;
    drawHaList(haCache0.entities, haWizard.analysis, true);
  }
  drawHaPrinterMenu(); updateHaStart();
  const gotoDiag = $('#ha-goto-diagnose');
  if (gotoDiag) gotoDiag.onclick = () => {
    haWizard.openDiagnose = true;
    view = 'einstellungen'; render();
    setTimeout(() => {
      const el = document.getElementById('settings-diagnose');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };
  /* Normalweg: Status automatisch laden, wenn HA eingerichtet
     ist – kein Verbinden-Knopf, keine Entitäten-Liste nötig. */
  if (setting('haBase') && store.hasHaToken &&
      !haWizard.connected && !haWizard.autoLoadTried) {
    haWizard.autoLoadTried = true;
    setTimeout(async () => {
      try { clearHaError(); await loadHaEntities(); }
      catch (err) {
        haWizard.connected = false;
        haWizard.autoLoadTried = false;
        showHaError(err, 'ha-load'); updateHaStart();
      }
    }, 30);
  }
  $('#ha-confirm').onchange = e => {
    haWizard.confirmed = e.target.checked; updateHaStart();
  };
  $('#ha-uploaded-manual').onchange = e => {
    haWizard.uploaded = e.target.checked
      ? (haWizard.file
          ? haWizard.file.split(/[\\/]/).pop()
          : 'manuell geprüft') : null;
    $('#ha-upload-state').textContent = haWizard.uploaded
      ? 'Upload erledigt: ' + haWizard.uploaded : 'Noch nicht hochgeladen.';
    updateHaStart();
  };
  /* Geführter Testdruck (Nutzer erlaubt): XYZ-Würfel 20 mm
     erzeugen + mit aktuellem Profil für den ausgewählten
     Drucker slicen. Danach STOPP: Upload ist ein eigener
     Knopf, Start erst nach einer Bestätigung.
     Kein Auto-Upload/Start/Retry, kein Token in Meldungen. */
  $('#ha-guided-testprint').onclick = async e =>
    dwGuard('ha-guided-test', e.currentTarget, async () => {
      const state = $('#ha-guided-state');
      try {
        const key = haWizard.servicePrinter || haSelectedKey();
        const targetPrinter = key === 'kobra-3' ? 'k3v2' : 's1';
        if (slicerState.printer !== targetPrinter) {
          /* Kein S1-Prozess für Mein Kobra 3 (und umgekehrt). */
          slicerState.printer = targetPrinter;
          slicerState.preset = null; slicerState.values = {};
          setting('printer', targetPrinter);
        }
        if (state) state.textContent =
          'Schritt 1/4: XYZ-Würfel (20 mm) wird erzeugt und ' +
          'für ' + haPrinterLabel(key) + ' gesliced …';
        const part = generatePart('test-xyz-wuerfel',
          { groesse: 20 }, slicerState.printer);
        if (!part || !part.ok)
          throw new Error('XYZ-Würfel konnte nicht erzeugt werden.');
        const stlPath = await DW.saveToLibrary(
          'Testmodell_test_xyz_wuerfel.stl',
          genStlText(part.mesh, 'XYZ-Wuerfel-20mm'));
        slicerState.model = stlPath;
        const engine = await DW.findEngine(setting('enginePath'));
        if (!engine)
          throw new Error('Keine Slicer-Engine gefunden. ' +
            'Anycubic Slicer Next/OrcaSlicer installieren oder ' +
            'Pfad im Slicer eintragen. Es wurde nichts hochgeladen ' +
            'oder gestartet.');
        const cur = allPrinters().find(x =>
          x.key === slicerState.printer) || allPrinters()[0];
        let fil = selectedFilament();
        if (fil && fil.printerKey &&
            fil.printerKey !== slicerState.printer)
          fil = allFilaments().find(f => f.type === 'PETG' &&
            f.brand === 'Generisch') || fil;
        ensureSlicerValues(cur, fil);
        const dims = { ...printerDims(slicerState.printer),
          nozzle: Number(slicerState.nozzle || 0.4) };
        const r = await DW.slice(buildSlicePayload(
          cur, dims, fil, engine));
        if (!r || !r.gcode)
          throw new Error('Slicen hat keinen G-Code geliefert. ' +
            'Es wurde nichts hochgeladen oder gestartet.');
        haWizard.file = r.gcode;
        haWizard.uploaded = null; haSetConfirmed(false);
        $('#ha-uploaded-manual').checked = false;
        $('#ha-file').textContent = r.gcode;
        $('#ha-upload-state').textContent =
          'Noch nicht hochgeladen.';
        if (state) state.innerHTML =
          '<b>Schritt 1/4 fertig:</b> XYZ-Würfel gesliced (' +
          esc(r.gcode.split(/[\\/]/).pop()) + ', ACE-Fach ' +
          esc(slicerState.aceSlot) + '). ' +
          '<b>Schritt 2/4:</b> Jetzt „HA-Upload-Aktion“ drücken ' +
          '(startet keinen Druck). Danach einmal bestätigen, ' +
          'bestätigen und erst dann starten.';
        toast('XYZ-Würfel gesliced. Jetzt Upload drücken – ' +
          'das startet noch keinen Druck.');
        updateHaStart();
        const up = $('#ha-upload-service');
        if (up) up.scrollIntoView(
          { behavior: 'smooth', block: 'center' });
      } catch (err) {
        if (state) state.textContent =
          'Testdruck gestoppt: ' + friendlyError(err) +
          ' Es wurde nichts automatisch wiederholt.';
        showHaError(err, null);
        toast(friendlyError(err));
      }
    });
  if (haWizard.autoGuidedTest) {
    haWizard.autoGuidedTest = false;
    setTimeout(() => {
      const b = $('#ha-guided-testprint');
      if (b) b.click();
    }, 60);
  }
  $('#ha-testmodel').onclick = async e => dwGuard('ha-model', e.currentTarget, async () => {
    try {
      const r = await DW.haTestModel();
      haWizard.file = r.path; slicerState.model = r.path;
      $('#ha-file').textContent = r.path;
      toast('Testmodell erzeugt. Jetzt im Schnellen Slicer slicen, dann hier G-Code wählen.');
      view = 'slicer'; render();
    } catch (err) { toast(friendlyError(err)); }
  });
  $('#ha-pick-gcode').onclick = async () => {
    const f = await DW.pickFile(); if (!f) return;
    haWizard.file = f; $('#ha-file').textContent = f;
    haWizard.uploaded = null; haSetConfirmed(false);
    $('#ha-uploaded-manual').checked = false;
    $('#ha-upload-state').textContent = 'Noch nicht hochgeladen.';
    updateHaStart();
  };
  $('#ha-upload-phone').onclick = async e => dwGuard('ha-upload', e.currentTarget, async () => {
    try {
      if (!haWizard.file) throw new Error('Bitte zuerst Testmodell slicen oder G-Code-Datei wählen.');
      if (!/\.gcode$/i.test(haWizard.file))
        throw new Error('Das ist noch kein G-Code. Bitte erst im Schnellen Slicer slicen und dann die .gcode-Datei wählen.');
      await DW.phoneUpload(haWizard.file);
      $('#ha-upload-state').textContent = 'Datei ist auf dem Handy: ' +
        haWizard.file.split(/[\\/]/).pop() +
        '. Das hat keinen Druck gestartet. Jetzt in der Handy-App ' +
        'über Home Assistant hochladen, dann oben „Datei ist am ' +
        'Drucker“ erst nach Namensprüfung abhaken.';
      updateHaStart();
    } catch (err) { toast(friendlyError(err)); }
  });
  $('#ha-upload-entity').onclick = async e => dwGuard('ha-upload-ent', e.currentTarget, async () => {
    try {
      const entity = haEntitiesSaved().upload;
      if (!entity) throw new Error('Keine Upload-Entität zugeordnet. Entweder ans Handy hochladen oder Datei am Drucker manuell prüfen und abhaken.');
      const r = await DW.haAction('upload', entity,
        { base: (setting('haBase') || ''), confirmed: true });
      $('#ha-upload-state').textContent = r.message +
        ' Bitte prüfen, ob die Datei wirklich am Drucker ist, ' +
        'dann oben „Datei ist am Drucker“ abhaken.';
      updateHaStart();
    } catch (err) { toast(friendlyError(err)); }
  });
  $('#ha-upload-service').onclick = async e =>
    dwGuard('ha-upload-svc', e.currentTarget, async () => {
      try {
        const saved = haDiscoverySaved();
        if (!saved || !(saved.uploadService || saved.service || saved.combinedService))
          throw new Error('Keine HA-Druck-Aktion in Home Assistant gefunden. ' +
            'Zuerst „Drucker-Entitäten laden“.');
        if (!haWizard.file)
          throw new Error('Bitte zuerst eine G-Code-Datei wählen.');
        const r = await DW.haAction('upload', '', {
          base: (setting('haBase') || ''),
          connected: haWizard.connected,
          useUploadService: true,
          printerKey: haWizard.servicePrinter,
          file: haWizard.file });
        haWizard.uploaded = r.uploadedGcodeFile ||
          haWizard.file.split(/[\\/]/).pop();
        $('#ha-uploaded-manual').checked = true;
        $('#ha-upload-state').textContent = r.message;
        toast(r.message);
        updateHaStart();
      } catch (err) {
        $('#ha-upload-state').textContent = friendlyError(err);
        showHaError(err, null);
        toast(friendlyError(err));
      }
    });
  const HA_WATCHDOG_MS = 20000;
  const HA_WATCHDOG_MSG = 'Keine Antwort von Home Assistant ' +
    '(Zeitüberschreitung). Erneut versuchen oder „Diagnose“ ' +
    'öffnen – Bibliothek und Rest der App bleiben nutzbar.';
  const loadHaEntities = async () => {
    const r = await dwWithTimeout(
      (async () => DW.haPrinters(...await creds()))(),
      HA_WATCHDOG_MS, HA_WATCHDOG_MSG);
    const list = Array.isArray(r) ? r : (r.entities || []);
    haWizard.entities = list;
    haWizard.suggestions = r.suggestions || null;
    haWizard.analysis = r.analysis ||
      (r.suggestions && r.suggestions.analysis) || null;
    haWizard.connected = true;
    if (r.cache) store.haCache = r.cache;
    applyHaDiscovery(r.discovery);
    drawHaList(list, haWizard.analysis, false);
    const state = $('#ha-state');
    if (state) state.textContent =
      `Verbunden · ${list.length} Drucker-/Kamera-Entitäten · Stand ` +
      new Date(r.checkedAt || Date.now()).toLocaleTimeString('de-DE');
    drawHaEntities(); drawHaPrinterMenu(); updateHaStart();
    return list;
  };
  let haLiveBusy = false;
  const refreshHaLive = async () => {
    if (haLiveBusy) return; /* keine überlappenden Anfragen stapeln */
    haLiveBusy = true;
    try {
      const list = await loadHaEntities();
      const mins = haWizard.startedAt
        ? Math.floor((Date.now() - haWizard.startedAt) / 60000) : 0;
      const live = $('#ha-live');
      const lines = haWizard.analysis &&
        haWizard.analysis.printers.length
        ? haWizard.analysis.printers.map(p => esc(p.display)).join('<br>')
        : 'keine Status-Entität zugeordnet (Diagnose/Kandidaten prüfen)';
      if (live) live.innerHTML = `<div class="ok">Status: <b>${lines}</b>
        ${haWizard.startedAt ? ' · läuft seit ' + mins + ' Min. · erste Schicht beobachten!' : ''}</div>`;
      /* Kamera höchstens alle 15 s neu laden (kein Stau,
         kein Endlos-Laden); Fehler zeigt Cache + erneut laden. */
      if (haCurrentCamera().entity &&
          Date.now() - haWizard.cameraLoadedAt > 15000)
        await loadHaCamera();
    } catch (err) {
      haWizard.connected = false; updateHaStart();
      const live = $('#ha-live');
      if (live) live.innerHTML =
        `<div class="warn"><b>Status gerade nicht ladbar.</b><br>` +
        `${esc(friendlyError(err))}` +
        (haCache() ? `<br>${esc(haCacheText(haCache()))}` : '') +
        `<br>Nächster Versuch automatisch in 5 Sekunden; ` +
        `Bibliothek bleibt nutzbar.</div>`;
    } finally { haLiveBusy = false; }
  };
  $('#ha-camera-btn').onclick = () => loadHaCamera();
  $('#ha-start').onclick = async e => dwGuard('ha-start', e.currentTarget, async () => {
    try {
      const r = haWizard.startWay === 'service'
        ? await DW.haAction('start', '', {
            base: (setting('haBase') || ''),
            connected: haWizard.connected,
            usePrintAndUploadService: true,
            printerKey: haWizard.servicePrinter,
            file: haWizard.file,
            uploaded: !!haWizard.uploaded,
            uploadedName: haWizard.uploaded || '',
            aceSlot: slicerState.aceSlot,
            confirmed: haWizard.confirmed })
        : await DW.haAction('start', haEntitiesSaved().start, {
            base: (setting('haBase') || ''),
            connected: haWizard.connected,
            uploaded: !!haWizard.uploaded,
            confirmed: haWizard.confirmed });
      if (r.uploadedGcodeFile)
        haWizard.uploaded = r.uploadedGcodeFile;
      haWizard.startedAt = Date.now();
      /* Kein zweiter Start mit alter Bestätigung. */
      haSetConfirmed(false); updateHaStart();
      toast(r.message);
      await refreshHaLive();
      if (!haWizard.liveTimerStarted) {
        haWizard.liveTimerStarted = true;
        dwEvery(5000, refreshHaLive);
      }
    } catch (err) {
      showHaError(err, null);
      toast(friendlyError(err));
    }
  });
  const armAction = (btnId, action, label) => {
    const btn = $(btnId); let armed = false, timer = 0;
    btn.onclick = async () => {
      if (!armed) {
        armed = true; btn.textContent = 'Wirklich ' + label + '? Nochmal drücken';
        timer = setTimeout(() => { armed = false; btn.textContent = label; }, 6000);
        return;
      }
      clearTimeout(timer); armed = false; btn.textContent = label;
      await dwGuard('ha-' + action, btn, async () => {
        try {
          const entity = haEntitiesSaved()[action];
          if (!entity) throw new Error('Keine Entität für „' + label + '“ zugeordnet. Bitte oben zuordnen.');
          const r = await DW.haAction(action, entity,
            { base: (setting('haBase') || ''), confirmed: true });
          toast(r.message); await refreshHaLive();
        } catch (err) { toast(friendlyError(err)); }
      });
    };
  };
  armAction('#ha-pause', 'pause', 'Pause');
  armAction('#ha-resume', 'resume', 'Fortsetzen');
  armAction('#ha-cancel', 'cancel', 'Abbrechen');
}

/* ---------- Handy-Handshake ---------- */
let phoneConnected = null;
function phoneDiagnosisHtml(msg) {
  return `<div class="warn"><b>Verbindung klappt noch nicht.</b><br>${esc(msg)}
    <br><br>Prüfe der Reihe nach: 1. In der Handy-App Server-Reiter öffnen und Server einschalten.
    2. Adresse dort neu ablesen (WLAN/Hotspot-Wechsel ändert sie) und hier einfügen – auch die ganze QR-Adresse geht.
    3. PC und Handy im selben WLAN oder PC im Handy-Hotspot.
    4. Windows-Netzwerk auf „Privat“, DruckWerk in der Windows-Firewall erlauben.
    5. PIN genau wie im Server-Reiter eingeben.</div>`;
}
function viewPhone(v) {
  v.innerHTML = `<h1>Handy</h1>
    <p class="sub">Handshake zur DruckWerk-App auf dem Handy: Bibliothek, Download, Upload,
    Drucker-Status und Kamera. Die PIN wird nicht gespeichert und nie protokolliert.</p>
    <div class="card">
      <ol>
        <li>Am Handy in DruckWerk den <b>Server</b>-Reiter öffnen und den Server einschalten.</li>
        <li>PC und Handy ins <b>selbe WLAN</b> bringen – oder PC mit dem <b>Handy-Hotspot</b> verbinden.</li>
        <li>Adresse aus dem Server-Reiter hier einfügen. Ganze QR-Adresse, mit oder ohne <code>http://</code> und Port, geht auch.</li>
        <li>Erst <b>Verbindung testen</b>, dann PIN eingeben und <b>Verbinden</b>.</li>
      </ol>
      <div class="fields">
        <div class="field"><label>Handy-Adresse (aus Server-Reiter / QR-Code)</label>
          <div class="paste-row"><input id="phone-base" value="${esc(setting('phoneBase')||'')}"
            placeholder="192.168.1.10:8765 oder http://10.11.128.105:8765/login">${pasteBtnHtml('phone-base')}</div></div>
        <div class="field"><label>PIN (wird nicht gespeichert)</label>
          <div class="paste-row"><input id="phone-pin" type="password" inputmode="numeric" autocomplete="off"
            placeholder="PIN aus dem Server-Reiter">${pasteBtnHtml('phone-pin')}</div></div>
      </div>
      <div class="row"><button class="ghost" id="phone-test">Verbindung testen</button>
        <button class="btn" id="phone-connect">Verbinden</button>
        <button class="ghost" id="phone-upload">Datei ans Handy senden</button>
        <button class="ghost" id="phone-printer">Drucker-Status</button>
        <button class="ghost" id="phone-camera">Kamera</button></div>
      <div id="phone-state">${phoneConnected
        ? `<div class="ok">Verbunden mit ${esc(phoneConnected.base)} · ${phoneConnected.files} Dateien auf dem Handy${phoneConnected.allowUpload ? ' · Upload erlaubt' : ' · Upload auf dem Handy aus'}</div>`
        : '<p class="meta">Noch nicht verbunden.</p>'}</div>
      <div id="phone-box"></div>
    </div>`;
  const state = html => { $('#phone-state').innerHTML = html; };
  const fail = e => { state(phoneDiagnosisHtml(e.message)); toast(e.message); };
  const drawLibrary = () => {
    const files = (phoneLib && phoneLib.files) || [];
    $('#phone-box').innerHTML = `<h2>Handy-Bibliothek (${files.length})</h2>
      <div class="row"><input id="phone-q" placeholder="Auf dem Handy suchen …" style="flex:1"></div>
      <div class="grid" id="phone-grid"></div>`;
    const draw = q => {
      const list = files.filter(f => !q || (f.name+' '+(f.folder||'')).toLowerCase().includes(q)).slice(0,120);
      $('#phone-grid').innerHTML = list.map(f => `<div class="card">
        <div class="file-name">${esc(f.name)}</div>
        <div class="meta">${esc(f.folder||'')} · ${esc(f.format||f.type||'')} · ${fmtSize(f.size||0)}</div>
        <button class="ghost" data-dl="${esc(f.path||f.rel||f.name)}" data-src="${esc(f.src||'')}">Auf PC laden</button></div>`).join('')
        || '<p class="meta">Keine Datei gefunden.</p>';
      v.querySelectorAll('[data-dl]').forEach(b => b.onclick = async () => {
        try { const p = await DW.phoneDownload(b.dataset.dl, b.dataset.src || undefined);
          toast('Gespeichert: ' + p);
          if (store.libraryRoot) lib = await DW.scan(store.libraryRoot);
        } catch (e) { fail(e); } });
    };
    draw('');
    let phoneQTimer = 0;
    $('#phone-q').oninput = e => { const val = e.target.value.trim().toLowerCase();
      clearTimeout(phoneQTimer);
      phoneQTimer = setTimeout(() => draw(val), 100); };
  };
  if (phoneLib) drawLibrary();
  $('#phone-test').onclick = async () => { try {
      state('<p class="meta">Teste Verbindung zum Handy …</p>');
      const r = await DW.phoneTest($('#phone-base').value);
      setting('phoneBase', r.base); $('#phone-base').value = r.base;
      state(`<div class="ok">${esc(r.message)}</div>`);
    } catch (e) { fail(e); } };
  $('#phone-connect').onclick = async () => { try {
      state('<p class="meta">Verbinde mit dem Handy …</p>');
      const r = await DW.phoneConnect($('#phone-base').value, $('#phone-pin').value);
      phoneConnected = r; setting('phoneBase', r.base);
      $('#phone-base').value = r.base; $('#phone-pin').value = '';
      state(`<div class="ok">Verbunden mit ${esc(r.base)} · ${r.files} Dateien auf dem Handy${r.allowUpload ? ' · Upload erlaubt' : ' · Upload auf dem Handy aus (Server-Reiter)'}</div>`);
      phoneLib = await DW.phoneLibrary(); drawLibrary();
    } catch (e) { phoneConnected = null; fail(e); } };
  $('#phone-upload').onclick = async () => { try {
      const f = await DW.pickFile(); if (!f) return;
      await DW.phoneUpload(f); toast('Ans Handy geschickt.');
      phoneLib = await DW.phoneLibrary(); drawLibrary();
    } catch (e) { fail(e); } };
  $('#phone-printer').onclick = async () => { try {
      const r = await DW.phonePrinter();
      if (!r.configured) {
        $('#phone-box').innerHTML = '<div class="warn">Home Assistant ist in der Handy-App noch nicht eingerichtet, deshalb kein Drucker-Status über das Handy.</div>';
        return;
      }
      const ents = r.entities || [], cams = r.cameras || [];
      $('#phone-box').innerHTML = `<h2>Drucker-Status über Handy</h2>
        ${r.error ? '<div class="warn">Home Assistant war über das Handy nicht erreichbar.</div>' : ''}
        <div class="grid">${ents.map(e => `<div class="card"><div class="file-name">${esc(e.name)}</div>
          <div class="meta">${esc(e.entity)}</div><b>${esc(e.state)} ${esc(e.unit||'')}</b></div>`).join('')
          || '<p class="meta">Keine Drucker-Entitäten gefunden.</p>'}</div>
        ${cams.length ? `<p class="meta">Kameras: ${cams.map(c=>esc(c.name)).join(', ')}</p>` : ''}`;
    } catch (e) { fail(e); } };
  $('#phone-camera').onclick = async () => { try {
      const st = await DW.phonePrinter();
      const cam = st && st.cameras && st.cameras[0];
      if (!cam) throw new Error('Keine Kamera über das Handy gefunden. Kamera/Home Assistant in der Handy-App prüfen.');
      const img = await DW.phoneCamera(cam.entity);
      $('#phone-box').innerHTML = `<h2>${esc(cam.name)}</h2>` +
        '<img data-phone-cam-img style="max-width:100%;' +
        'border-radius:12px" alt="Druckerkamera über Handy">';
      const camImg = $('#phone-box [data-phone-cam-img]');
      if (camImg) camImg.src = img;
    } catch (e) { fail(e); } };
}

/* ---------- PC als Server ---------- */
function viewServer(v) {
  const maximal = modeAtLeastDesk('maximal');
  const pinSet = !!setting('serverPinGesetzt');
  v.innerHTML = `<h1>Server</h1>
    <p class="sub">Dieser PC als Server mit eigener Modellbibliothek im Verbindungsnetz
    (Heimnetz, Hotspot oder VPN): suchen, Ordner, Favoriten, hoch- und herunterladen.
    Keine fremde Cloud. Standardmäßig aus, PIN-Pflicht, nur private Netze.
    Die PIN wird nur als Hash gespeichert, nie im Klartext.</p>
    <div class="card"><div class="fields">
      <div class="field"><label>PIN ${pinSet ? '(gesetzt – leer lassen zum Behalten)' : ''}</label>
        <div class="paste-row"><input id="srv-pin" type="password" inputmode="numeric"
        placeholder="${pinSet ? '••••••' : '6–10 Ziffern'}" maxlength="10">${pasteBtnHtml('srv-pin')}</div></div>
      <div class="field"><label>Port</label><input id="srv-port" value="${esc(setting('serverPort')||8765)}"></div>
      <div class="field"><label>Upload vom Handy/Browser erlauben</label>
        <input type="checkbox" id="srv-upload" ${setting('serverUpload')?'checked':''}></div>
    </div>
    <div class="row"><button class="btn" id="srv-toggle">${serverOn ? 'Server ausschalten' : 'Server einschalten'}</button>
      <span class="meta" id="srv-state">${serverOn ? 'Server läuft.' : 'Server ist aus.'}</span></div>
    <div id="srv-addrs"></div>
    <p class="meta">Bibliotheks-Ordner: ${esc(store.libraryRoot || 'noch keiner gewählt (Bibliothek)')}
    · Adresse am Handy/Browser öffnen, PIN eingeben. Nicht ins Internet freigeben.</p></div>

`;
  const drawAddrs = async () => {
    try { const info = await DW.serverInfo(); serverOn = !!info.running;
      const box = $('#srv-addrs'); if (!box) return;
      box.innerHTML = info.running
        ? '<p class="meta">Eigene Cloud im privaten Netz: Bibliothek, Profile und ' +
          'Einstellungen syncen nur mit PIN und nur im Heimnetz/Hotspot/VPN – ' +
          'nie ins Internet freigeben. Upload ' +
          (info.allowUpload ? 'erlaubt' : 'aus') + ' · ' +
          (info.sessions || 0) + ' angemeldete(s) Gerät(e).</p>' +
          (info.addresses && info.addresses.length
            ? '<p class="meta">Adressen (am Handy/Tablet/Browser öffnen, PIN eingeben):<br>' +
              info.addresses.map(a => esc(a.url ||
                ('http://' + a.address + ':' + info.port)) +
                (a.name ? ' <span>(' + esc(a.name) + ')</span>' : '')).join('<br>') +
              '<br>Hotspot: PC mit dem Handy-Hotspot verbinden, dann die Adresse ' +
              'nehmen, die hier neu erscheint. Nach Netzwechsel Adresse neu ablesen.</p>'
            : '<p class="meta">Keine private Adresse gefunden – WLAN/Hotspot prüfen.</p>')
        : '<p class="meta">Server ist aus (Standard). Einschalten nur bei Bedarf, ' +
          'PIN ist Pflicht, erreichbar nur im privaten Netz.</p>';
      const st = $('#srv-state'); if (st) st.textContent = serverOn ? 'Server läuft.' : 'Server ist aus.';
      const tg = $('#srv-toggle'); if (tg) tg.textContent = serverOn ? 'Server ausschalten' : 'Server einschalten';
    } catch (e) { /* Status optional */ }
  };
  $('#srv-toggle').onclick = async () => {
    try {
      if (serverOn) { await DW.serverStop(); serverOn = false; toast('Server ausgeschaltet.'); }
      else {
        const pin = $('#srv-pin').value.trim();
        const port = Number($('#srv-port').value) || 8765;
        setting('serverPort', port); setting('serverUpload', $('#srv-upload').checked);
        await DW.serverStart(pin, $('#srv-upload').checked, port);
        if (pin) setting('serverPinGesetzt', true);
        serverOn = true; toast('Server läuft nur im privaten Netz (Heimnetz/Hotspot/VPN).');
      }
      render();
    } catch (e) { toast(e.message); }
  };
  drawAddrs();
}

/* ---------- Lokaler Sync PC <-> Handy/Tablet ---------- */
let syncUi = { preview: null, choices: {}, direction: 'beide' };
function viewSync(v) {
  const p = syncUi.preview;
  const kindLabel = k => ({ file: 'Datei', folder: 'Ordner',
    favorite: 'Favorit/Tags/Notiz', profile: 'Profil',
    settings: 'Einstellungen' }[k] || k);
  const entryLine = e => `<div class="sync-row"><span>📄 <b>${esc(e.name)}</b>
    <span class="meta">${kindLabel(e.kind)} · ${fmtSize(e.size || 0)} ·
    ${esc(String(e.updatedAt || '').slice(0, 16).replace('T', ' '))}${e.hashKnown === false ? ' · Hash unbekannt (ältere Handy-App, nur Name+Größe)' : ''}</span></span></div>`;
  v.innerHTML = `<h1>Sync PC ↔ Handy/Tablet</h1>
    <p class="sub">Lokaler Abgleich ohne fremde Cloud: Bibliothek (eigene/importierte
    Dateien, Favoriten, Tags, Notizen, Ordner), Profile und Einstellungen ohne Secrets.
    Nur privates Netz (Heimnetz/Hotspot/VPN), PIN-Pflicht über die Handy-Verbindung.
    <b>Kein stilles Löschen, kein stilles Überschreiben</b> – erst Vorschau, dann du entscheidest.</p>
    <div class="card">
      <ol class="steps-list">
        <li>Am Handy/Tablet in DruckWerk den <b>Server</b> einschalten (PIN gesetzt).</li>
        <li>Hier unter <b>Server → Handy</b> verbinden (Adresse + PIN), falls noch nicht verbunden.</li>
        <li><b>Unterschiede prüfen</b> – du siehst genau, was neu ist und wo es Konflikte gibt.</li>
        <li>Bei Konflikten wählen: <b>Beide behalten</b> (Kopie mit Datum), <b>Überschreiben</b>
        (alte Version bleibt als Sicherungskopie) oder <b>Überspringen</b>.</li>
        <li><b>Sync starten</b> – Fortschritt sichtbar, jederzeit abbrechbar.</li>
      </ol>
      <div class="row">
        <button class="ghost" id="sync-go-phone">Handy-Verbindung öffnen</button>
        <button class="btn" id="sync-preview">Unterschiede prüfen</button>
        <label>Richtung <select id="sync-direction">
          <option value="beide" ${syncUi.direction==='beide'?'selected':''}>Beide Richtungen (Neues hin und her)</option>
          <option value="holen" ${syncUi.direction==='holen'?'selected':''}>Nur vom Handy holen</option>
          <option value="senden" ${syncUi.direction==='senden'?'selected':''}>Nur ans Handy senden</option>
        </select></label>
      </div>
      <div id="sync-state">${p ? '' : '<p class="meta">Noch keine Vorschau. Erst Handy verbinden, dann „Unterschiede prüfen“.</p>'}</div>
      <div id="sync-preview-box"></div>
      <div class="row"><button class="btn" id="sync-apply" ${p ? '' : 'disabled'}>Sync starten</button>
        <button class="ghost" id="sync-cancel" disabled>Abbrechen</button>
        <span class="meta" id="sync-progress"></span></div>
      <div class="sync-bar" id="sync-bar" hidden><div id="sync-bar-fill"></div></div>
      <div id="sync-log"></div>
      <p class="meta">Protokoll: JSON-Manifest mit SHA-256, Zeitstempel, Geräte-ID/-Name.
      Einstellungen/Profile ohne Token-, PIN-, Passwort- oder Secret-Felder.
      Gelöscht wird beim Sync nie – was nur auf einer Seite ist, bleibt dort.</p>
    </div>`;
  const drawPreview = () => {
    const box = $('#sync-preview-box'); if (!box) return;
    const prev = syncUi.preview;
    $('#sync-apply').disabled = !prev;
    if (!prev) { box.innerHTML = ''; return; }
    const sum = prev.summary;
    box.innerHTML = `
      <div class="ok">Verbunden mit <b>${esc(prev.remoteName)}</b>${prev.remoteAppVersion ? ' · DruckWerk ' + esc(prev.remoteAppVersion) : ' · App-Version unbekannt (ältere Version)'} · Sync-Protokoll v${esc(prev.remoteProtocol || 1)}${prev.remoteUpdatedAt ? ' · Stand ' + esc(String(prev.remoteUpdatedAt).slice(0,16).replace('T',' ')) : ''} · hier DruckWerk ${esc(prev.localAppVersion || '')} ·
      ${prev.localCount} Einträge hier · ${prev.remoteCount} auf dem anderen Gerät ·
      ${sum.gleich} gleich · ${sum.nurAufAnderemGeraet} nur dort ·
      ${sum.nurHier} nur hier · ${sum.konflikte} Konflikt(e)
      ${prev.fallback ? '<br>Ältere Handy-App ohne Sync-Endpunkt: Dateien gehen über die Bibliothek, Profile/Einstellungen erst nach Handy-Update.' : ''}</div>
      ${prev.onlyRemote.length ? `<h3>Nur auf dem anderen Gerät (wird geholt)</h3>
        ${prev.onlyRemote.slice(0, 200).map(entryLine).join('')}
        ${prev.onlyRemote.length > 200 ? '<p class="meta">… und ' + (prev.onlyRemote.length - 200) + ' weitere (werden beim Sync ebenfalls geholt)</p>' : ''}` : ''}
      ${prev.onlyLocal.length ? `<h3>Nur hier (wird gesendet)</h3>
        ${prev.onlyLocal.slice(0, 200).map(entryLine).join('')}
        ${prev.onlyLocal.length > 200 ? '<p class="meta">… und ' + (prev.onlyLocal.length - 200) + ' weitere (werden beim Sync ebenfalls gesendet)</p>' : ''}` : ''}
      ${prev.conflicts.length ? `<h3>Konflikte – bitte je Eintrag wählen</h3>
        ${prev.conflicts.map(c => `<div class="sync-conflict">
          <b>${esc(c.name)}</b> <span class="meta">${kindLabel(c.kind)} ·
          neuer: ${c.newer === 'remote' ? 'anderes Gerät' : c.newer === 'local' ? 'hier' : 'gleiche Zeit'} ·
          hier ${c.local ? fmtSize(c.local.size || 0) + ' (' + esc(String(c.local.updatedAt||'').slice(0,16).replace('T',' ')) + ')' : 'nicht vorhanden / als gelöscht markiert'} ·
          dort ${c.remote ? fmtSize(c.remote.size || 0) + ' (' + esc(String(c.remote.updatedAt||'').slice(0,16).replace('T',' ')) + ')' : 'nicht vorhanden / als gelöscht markiert'}${(!c.local || !c.remote) ? ' · Gelöscht wird nie – dieser Eintrag bleibt übersprungen' : ''}</span>
          <div class="row" role="radiogroup" aria-label="Konflikt ${esc(c.name)}">
            ${[['keep-both','Beide behalten'],['overwrite', ['file','gcode'].includes(c.kind) ? 'Überschreiben (Sicherung bleibt)' : 'Überschreiben'],['skip','Überspringen']]
              .map(([val, label]) => `<label><input type="radio" name="sync-choice-${esc(c.id)}"
                value="${val}" data-sync-choice="${esc(c.id)}"
                ${(syncUi.choices[c.id] || 'keep-both') === val ? 'checked' : ''}> ${label}</label>`).join('')}
          </div></div>`).join('')}` : '<p class="meta">Keine Konflikte. 🎉</p>'}`;
    box.querySelectorAll('[data-sync-choice]').forEach(r => {
      r.onchange = () => { syncUi.choices[r.dataset.syncChoice] = r.value; };
    });
    /* Standard bei Konflikten: beide behalten (sicherste Wahl) */
    for (const c of prev.conflicts)
      if (!syncUi.choices[c.id]) syncUi.choices[c.id] = 'keep-both';
  };
  drawPreview();
  $('#sync-go-phone').onclick = () => { view = 'handy'; render(); };
  $('#sync-direction').onchange = e => { syncUi.direction = e.target.value; };
  $('#sync-preview').onclick = async e => dwGuard('sync-preview', e.currentTarget, async () => {
    try {
      $('#sync-state').innerHTML = '<p class="meta">Vergleiche Bibliotheken (Hash je Datei) …</p>';
      syncUi.preview = await DW.syncPreview();
      syncUi.choices = {};
      $('#sync-state').innerHTML = '';
      drawPreview();
    } catch (err) {
      $('#sync-state').innerHTML = `<div class="warn">${esc(friendlyError(err))}
        <br>Prüfe: Handy-Server an, hier unter Server → Handy verbunden, gleiches WLAN/Hotspot.</div>`;
    }
  });
  const pollSync = async () => {
    try {
      const st = await DW.syncStatus();
      const pct = st.total ? Math.round(st.done / st.total * 100) : 0;
      $('#sync-bar').hidden = !st.running && !st.total;
      $('#sync-bar-fill').style.width = pct + '%';
      $('#sync-progress').textContent = st.running
        ? st.done + ' von ' + st.total + ' · ' + (st.current || '')
        : st.total ? 'Fertig: ' + st.done + ' von ' + st.total : '';
      $('#sync-cancel').disabled = !st.running;
      $('#sync-log').innerHTML = (st.log || []).length
        ? '<div class="card sync-log">' + st.log.map(l => esc(l)).join('<br>') + '</div>' : '';
      if (!st.running && st.result) {
        const r = st.result;
        $('#sync-state').innerHTML = `<div class="ok">Sync fertig:
          ${r.geholt} geholt · ${r.gesendet} gesendet ·
          ${r.beideBehalten} beide behalten · ${r.ueberschrieben} überschrieben (Sicherung bleibt) ·
          ${r.uebersprungen} übersprungen${r.fehler && r.fehler.length
            ? '<br>Fehler/Hinweise: ' + r.fehler.map(esc).join('<br>') : ''}
          <br>Nichts wurde gelöscht. Für den nächsten Abgleich neu „Unterschiede prüfen“.</div>`;
        syncUi.preview = null; drawPreview();
        if (store.libraryRoot) lib = await DW.scan(store.libraryRoot);
        return false;
      }
      if (!st.running && st.error) {
        $('#sync-state').innerHTML = `<div class="warn">${esc(friendlyError(st.error))}</div>`;
        return false;
      }
      return st.running;
    } catch { return false; }
  };
  $('#sync-apply').onclick = async e => dwGuard('sync-apply', e.currentTarget, async () => {
    try {
      if (!syncUi.preview) throw new Error('Bitte zuerst „Unterschiede prüfen“.');
      await DW.syncApply(syncUi.choices, syncUi.direction);
      $('#sync-cancel').disabled = false;
      const timer = dwEvery(400, async () => {
        if (!await pollSync()) clearInterval(timer);
      });
      await pollSync();
    } catch (err) { toast(friendlyError(err)); }
  });
  $('#sync-cancel').onclick = async () => {
    await DW.syncCancel();
    toast('Sync wird abgebrochen. Bereits Übertragenes bleibt, nichts wird gelöscht.');
  };
}

function defaultSlicerFor(printerKey) {
  const map = setting('defaultSlicerByPrinter') || {};
  return map[printerKey || slicerState.printer] || null;
}
async function openInOriginal(file, printerKey) {
  const list = await loadOriginalList(false);
  const installed = list.filter(x => x.installed);
  if (!installed.length) {
    toast('Kein Original-Slicer gefunden. Bitte im Bereich Original-Slicer installieren oder Pfad wählen.');
    view = 'original'; render(); return;
  }
  const def = defaultSlicerFor(printerKey);
  installed.sort((a, b) => (b.id === def) - (a.id === def));
  const box = $('#onboarding'), sheet = $('#onboarding-sheet');
  sheet.innerHTML = `<h1>In Original-Slicer öffnen</h1>
    <p class="sub">${esc(file)}</p>
    ${installed.map(x => `<button class="choice" data-orig="${esc(x.id)}">
      ${esc(x.name)}${x.id === def ? ' · Standard für diesen Drucker' : ''}
      ${x.version ? ' · Version ' + esc(x.version) : ''}</button>`).join('')}
    <button class="ghost" id="orig-cancel">Abbrechen</button>`;
  box.hidden = false;
  sheet.querySelectorAll('[data-orig]').forEach(b => b.onclick = async () => {
    box.hidden = true;
    try { await DW.originalOpen(b.dataset.orig, file);
      toast('Datei im Original-Slicer geöffnet.'); }
    catch (e) { toast(e.message); }
  });
  $('#orig-cancel').onclick = () => { box.hidden = true; };
}
async function viewOriginalSlicers(v, focusId) {
  v.innerHTML = `<h1>Slicer auswählen</h1>
    <p class="sub">Deine Slicer direkt aus DruckWerk: Anycubic Slicer Next und OrcaSlicer
    (Orca-Engine) an einem Ort. DruckWerk prüft Windows-Installationsordner und Registry.
    Installiert wird nichts heimlich – Downloads nur von offizieller Quelle, den
    Windows-Installer startest du selbst.</p>
    <div class="row"><button class="btn" id="orig-refresh">Erkennung erneut prüfen</button>
      <span class="meta" id="orig-state">Suche läuft …</span></div>
    <div id="orig-grid" class="grid"></div>
    <div class="card" style="margin-top:14px"><h2 style="margin-top:0">Standard-Slicer pro Drucker</h2>
      <div class="fields">
        <div class="field"><label>Drucker</label><select id="orig-printer">
          ${allPrinters().map(p => `<option value="${p.key}" ${p.key===slicerState.printer?'selected':''}>${esc(p.brand)} · ${esc(p.label)}</option>`).join('')}</select></div>
        <div class="field"><label>Standard-Slicer</label><select id="orig-default"></select></div>
      </div>
      <div class="row"><button class="btn" id="orig-save-default">Standard speichern</button>
        <span class="meta" id="orig-default-state"></span></div>
      <div id="orig-default-list" class="meta"></div>
    </div>`;
  const drawDefaults = list => {
    const sel = $('#orig-default'), printerKey = $('#orig-printer').value;
    sel.innerHTML = list.map(x => `<option value="${esc(x.id)}">${esc(x.name)}${x.installed ? '' : ' (nicht gefunden)'}</option>`).join('');
    const cur = defaultSlicerFor(printerKey);
    if (cur) sel.value = cur;
    const map = setting('defaultSlicerByPrinter') || {};
    const printers = Object.fromEntries(allPrinters().map(p => [p.key, p.brand + ' · ' + p.label]));
    const names = Object.fromEntries(list.map(x => [x.id, x.name]));
    $('#orig-default-list').innerHTML = Object.entries(map).length
      ? Object.entries(map).map(([k, id]) =>
          `<div>${esc(printers[k] || k)} → <b>${esc(names[id] || id)}</b></div>`).join('')
      : 'Noch kein Standard festgelegt.';
  };
  const draw = async force => {
    const list = await loadOriginalList(force);
    const found = list.filter(x => x.installed).length;
    $('#orig-state').textContent = found + ' von ' + list.length + ' Slicern installiert gefunden.';
    $('#orig-grid').innerHTML = list.map(x => `<div class="card" data-orig-card="${esc(x.id)}">
      <div class="file-name">${esc(x.name)}</div>
      <div class="meta">${esc(x.brand)} · ${esc(x.note)}</div>
      <div style="margin:8px 0"><span class="badge">${x.installed ? 'Installiert' : 'Nicht gefunden'}</span>
      ${x.version ? `<span class="badge">Version ${esc(x.version)}</span>` : ''}
      ${x.source ? `<span class="badge">${esc(x.source)}</span>` : ''}</div>
      <div class="meta">${x.path ? esc(x.path) : 'Kein Installationspfad gefunden.'}</div>
      <div class="row">
        <button class="btn" data-orig-act="open" ${x.installed ? '' : 'disabled'}>Öffnen</button>
        <button class="ghost" data-orig-act="open-file" ${x.installed ? '' : 'disabled'}>Datei darin öffnen</button>
        <button class="ghost" data-orig-act="page">Offizielle Download-Seite</button>
        <button class="ghost" data-orig-act="installer">Installationsdatei herunterladen</button>
        <button class="ghost" data-orig-act="pick">Pfad wählen/ändern</button>
        ${x.customPath ? '<button class="ghost" data-orig-act="clear">Pfad zurücksetzen</button>' : ''}
      </div><div class="orig-result meta"></div></div>`).join('');
    v.querySelectorAll('[data-orig-card]').forEach(card => {
      const id = card.dataset.origCard, result = card.querySelector('.orig-result');
      card.querySelectorAll('[data-orig-act]').forEach(b => b.onclick = async () => {
        try {
          if (b.dataset.origAct === 'open') {
            await DW.originalOpen(id, null); toast('Original-Slicer geöffnet.');
          } else if (b.dataset.origAct === 'open-file') {
            const f = await DW.pickFile(); if (!f) return;
            await DW.originalOpen(id, f); toast('Datei im Original-Slicer geöffnet.');
          } else if (b.dataset.origAct === 'page') {
            await DW.originalDownloadPage(id);
            toast('Offizielle Download-Seite im Browser geöffnet.');
          } else if (b.dataset.origAct === 'installer') {
            result.textContent = 'Installationsdatei wird von offizieller Quelle geladen …';
            const r = await DW.originalDownloadInstaller(id);
            if (r.kind === 'page') {
              result.textContent = 'Für diesen Slicer gibt es keine direkte offizielle Datei – ' +
                'die Herstellerseite ist im Browser geöffnet. Dort die Windows-Installationsdatei laden.';
            } else {
              result.innerHTML = `Heruntergeladen: ${esc(r.path)}<br>
                <button class="btn" data-orig-start>Installation selbst starten</button>
                <button class="ghost" data-orig-reveal>Ordner öffnen</button>`;
              result.querySelector('[data-orig-start]').onclick = async () => {
                try { await DW.originalOpenInstaller(r.path);
                  toast('Windows-Installer gestartet – bitte Dialoge selbst bestätigen.'); }
                catch (e) { toast(e.message); } };
              result.querySelector('[data-orig-reveal]').onclick = () =>
                DW.originalRevealInstaller(r.path);
            }
          } else if (b.dataset.origAct === 'pick') {
            const updated = await DW.originalPickPath(id);
            if (updated) { originalListCache = updated; draw(false); }
          } else if (b.dataset.origAct === 'clear') {
            originalListCache = await DW.originalClearPath(id); draw(false);
          }
        } catch (e) { result.textContent = e.message; toast(e.message); }
      });
    });
    drawDefaults(list);
  };
  $('#orig-refresh').onclick = () => draw(true);
  $('#orig-printer').onchange = async () => drawDefaults(await loadOriginalList(false));
  $('#orig-save-default').onclick = async () => {
    const printerKey = $('#orig-printer').value, slicerId = $('#orig-default').value;
    const map = await DW.originalSetDefault(printerKey, slicerId);
    store.settings.defaultSlicerByPrinter = map;
    $('#orig-default-state').textContent = 'Standard gespeichert.';
    drawDefaults(await loadOriginalList(false));
  };
  await draw(false);
  if (focusId && focusId !== 'original') {
    const card = v.querySelector('[data-orig-card="' + focusId + '"]');
    if (card) {
      card.style.outline = '3px solid var(--accent)';
      card.scrollIntoView({ behavior:'smooth', block:'center' });
    }
  }
}

/* ---------- Einstellungen ---------- */
/* Einstellungen → Diagnose: Home-Assistant-Einrichtung,
   Diagnose, automatische Erkennung/Auswahl-Assistent und
   Entitäten-Zuordnung. Bewusst NICHT im Drucker-Normalweg –
   dort nur Drucker wählen, Status, Temperaturen, Vorheizen,
   Kamera, Drucken. Token nur verschlüsselt im Main-Prozess. */
function renderSettingsHaDiagnose(box) {
  if (!box) return;
  const saved = haWizard.discovery ||
    setting('haPrinterDiscovery') || null;
  const printers = saved && saved.printers
    ? Object.values(saved.printers) : [];
  const selKey = haWizard.servicePrinter ||
    (saved && saved.selectedPrinterKey) || 'kobra-s1';
  const labelOf = key => {
    const e = saved && saved.printers && saved.printers[key];
    return (e && e.label) ||
      (key === 'kobra-s1' ? 'Kobra S1 Combo'
        : key === 'kobra-3' ? 'Kobra 3 V2' : key);
  };
  const effOf = entry => {
    const manual = (entry && entry.manual) || {};
    const choice = (entry && entry.choice) || {};
    const out = {};
    for (const f of ['configEntry', 'printerId', 'deviceId'])
      out[f] = manual[f] || choice[f] || (entry && entry[f]) || null;
    return out;
  };
  const fields = [['configEntry', 'config_entry'],
    ['printerId', 'printer_id'], ['deviceId', 'device_id']];
  const entryHtml = entry => {
    const isSel = entry.key === selKey;
    const eff = effOf(entry);
    const manual = entry.manual || {};
    const choice = entry.choice || {};
    return '<div class="ok" style="margin:8px 0"><b>' +
      esc(entry.label || entry.key) +
      (isSel ? ' (ausgewählt)' : '') + '</b>' +
      fields.map(([field, label]) => {
        const cands = ((entry.candidates || {})[field]) || [];
        let assistant = '';
        if (isSel && cands.length >= 1 && !manual[field] &&
            (!eff[field] || choice[field]))
          assistant = '<div class="warn" style="margin:6px 0">' +
            '<b>Auswahl-Assistent ' + label + ' für ' +
            esc(entry.label || entry.key) + ':</b>' +
            cands.map(c =>
              '<br><label><input type="radio" name="set-choice-' +
              esc(entry.key) + '-' + field + '" value="' +
              esc(c.value) + '" data-set-choice="' +
              esc(entry.key) + ':' + field + '"' +
              (choice[field] === c.value ? ' checked' : '') +
              '> <b>' + esc(c.label) + '</b> <span class="meta">(' +
              esc(c.source || '') + ')</span></label>').join('') +
            '</div>';
        return '<br><span class="meta">' + label + ': </span>' +
          (eff[field]
            ? '<b>' + esc(eff[field]) + '</b> <span class="meta">(' +
              (manual[field] ? 'manuell eingetragen'
                : choice[field] ? 'Auswahl gespeichert'
                : esc((entry.sources || {})[field] ||
                    'automatisch gefunden')) + ')</span>'
            : '<b>nicht gefunden</b>') + assistant;
      }).join('') +
      '<details><summary>Manueller Fallback</summary>' +
      '<div class="fields">' +
      fields.map(([field, label]) =>
        '<div class="field"><label>' + label +
        ' (leer = automatisch)</label>' +
        '<input data-set-manual="' + esc(entry.key) + ':' + field +
        '" value="' + esc(manual[field] || '') +
        '" placeholder="' + esc(entry[field] || 'automatisch') +
        '"></div>').join('') + '</div>' +
      '<div class="row"><button class="ghost" ' +
      'data-set-manual-save="' + esc(entry.key) +
      '">Manuelle Angaben speichern</button></div></details></div>';
  };
  const savedEntities = setting('haEntities') || {};
  const sug = haWizard.suggestions || {};
  const entityField = (key, label, domains) => {
    const opts = (haWizard.entities || [])
      .filter(e => domains.includes(e.id.split('.')[0]));
    const suggested = (sug[key] || [])[0] || '';
    const current = savedEntities[key] || suggested;
    return '<div class="field"><label>' + label +
      (suggested ? ' · Vorschlag: ' + esc(suggested) : '') +
      '</label><select data-set-entity="' + key + '">' +
      '<option value="">– bitte auswählen –</option>' +
      opts.map(e => '<option value="' + esc(e.id) + '"' +
        (e.id === current ? ' selected' : '') + '>' +
        esc(e.name) + ' (' + esc(e.id) + ' · ' + esc(e.state) +
        ')</option>').join('') + '</select></div>';
  };
  const svc = saved && saved.service;
  box.innerHTML =
    '<h2 style="margin-top:0">Diagnose</h2>' +
    '<p class="meta">Home Assistant einrichten und bei Problemen ' +
    'prüfen. Im Drucker-Menü brauchst du das nicht: Dort stehen ' +
    'nur Drucker wählen, Status, Temperaturen, Vorheizen, ' +
    'Kamera und Drucken. Token wird verschlüsselt nur in dieser ' +
    'App gespeichert, nie angezeigt und nie gesynct.</p>' +
    '<div class="fields">' +
    '<div class="field"><label>Home-Assistant-Adresse</label>' +
    '<div class="paste-row"><input id="set-ha-base" value="' +
    esc(setting('haBase') || '') +
    '" placeholder="http://192.168.1.10:8123">' +
    pasteBtnHtml('set-ha-base') + '</div></div>' +
    '<div class="field"><label>Long-Lived Token</label>' +
    '<div class="paste-row"><input id="set-ha-token" ' +
    'type="password" autocomplete="off" placeholder="' +
    (store.hasHaToken
      ? 'gespeichert – leer lassen zum Behalten'
      : 'hier eintragen') + '">' +
    pasteBtnHtml('set-ha-token') + '</div></div></div>' +
    '<div class="row">' +
    '<button class="btn" id="set-ha-test">Verbindung prüfen</button>' +
    '<button class="ghost" id="set-ha-load">Entitäten laden</button>' +
    '<button class="ghost" id="set-ha-diag">Diagnose erstellen</button>' +
    '<span class="meta" id="set-ha-state">' +
    (haWizard.connected
      ? 'Verbunden. Ausgewählter Drucker: ' + esc(labelOf(selKey)) + '.'
      : 'Noch nicht geprüft (höchstens 12 Sekunden, sonst ' +
        'klarer Fehler).') + '</span></div>' +
    '<div id="set-ha-error"></div>' +
    (store.haLastError
      ? '<div class="warn"><b>Letzter Home-Assistant-Fehler</b>' +
        (store.haLastError.at ? ' (' + esc(new Date(
          store.haLastError.at).toLocaleString('de-DE')) + ')' : '') +
        '<br>Aktion: ' + esc(store.haLastError.action || '') +
        '<br>HTTP-Status: ' +
        esc(store.haLastError.httpStatus || 'keiner') +
        '<br>' + esc(store.haLastError.message || '') +
        (store.haLastError.body
          ? '<br>Antwort von Home Assistant (bereinigt): ' +
            esc(store.haLastError.body) : '') +
        '<br><span class="meta">„Diagnose erstellen“ enthält ' +
        'diesen Fehler kopierbar, ohne Token.</span></div>'
      : '') +
    '<div id="set-ha-diag-box"></div>' +
    '<h3>Automatisch erkannt (' + esc(labelOf(selKey)) +
    ' ausgewählt)</h3>' +
    (printers.length
      ? printers.filter(e => e.key === selKey).map(entryHtml).join('') +
        (printers.some(e => e.key !== selKey)
          ? '<details><summary>Anderer Drucker – für die ' +
            'Auswahl nicht relevant</summary>' +
            printers.filter(e => e.key !== selKey)
              .map(entryHtml).join('') + '</details>' : '')
      : '<p class="meta">Noch nichts erkannt. „Verbindung ' +
        'prüfen“ oder „Entitäten laden“ ausführen – Angaben ' +
        'werden automatisch gelesen, nichts eintragen nötig.</p>') +
    '<p class="meta">' + (svc
      ? 'HA-Start-Aktion: <b>' + esc(svc.domain + '.' + svc.name) +
        '</b>. uploaded_gcode_file kommt aus Upload/Dateiname.'
      : 'Keine HA-Start-Aktion gefunden – Start über ' +
        'Button-Entität.') + '</p>' +
    '<h3>Entitäten zuordnen</h3>' +
    ((haWizard.entities || []).length
      ? '<div class="fields">' +
        entityField('start', 'Start / Drucken', ['button', 'switch']) +
        entityField('pause', 'Pause', ['button', 'switch']) +
        entityField('resume', 'Fortsetzen', ['button', 'switch']) +
        entityField('cancel', 'Abbrechen', ['button', 'switch']) +
        entityField('upload', 'Upload (falls vorhanden)',
          ['button', 'switch']) +
        entityField('status', 'Status',
          ['sensor', 'binary_sensor', 'camera']) +
        entityField('progress', 'Fortschritt',
          ['sensor', 'binary_sensor', 'camera']) +
        entityField('nozzle', 'Düse-Temperatur (Ist)',
          ['sensor', 'binary_sensor', 'camera']) +
        entityField('bed', 'Bett-Temperatur (Ist)',
          ['sensor', 'binary_sensor', 'camera']) +
        entityField('chamber', 'Kammer-Temperatur (Ist)',
          ['sensor', 'binary_sensor', 'camera']) +
        '</div><p class="meta">Kamera steht im Drucker-Menü und ' +
        'gilt nur für den ausgewählten Drucker.</p>'
      : '<p class="meta">Erst „Entitäten laden“. Vorschläge ' +
        'werden automatisch erkannt (z. B. Mein S1: ' +
        'Betttemperatur = Bett-Ist, Bett einstellen = Soll, ' +
        'aktueller_status = Status, cloud_kamera = Kamera).</p>') +
    '<h3>Startweg</h3><div class="fields">' +
    '<div class="field"><label>Ausgewählter Drucker</label>' +
    '<select id="set-ha-printer">' +
    (printers.length ? printers
      : [{ key: 'kobra-s1', label: 'Kobra S1 Combo' },
         { key: 'kobra-3', label: 'Kobra 3 V2' }])
      .map(e => '<option value="' + esc(e.key) + '"' +
        (e.key === selKey ? ' selected' : '') + '>' +
        esc(e.label || e.key) + '</option>').join('') +
    '</select></div>' +
    (svc
      ? '<div class="field"><label>Startweg</label>' +
        '<select id="set-ha-startway">' +
        '<option value="button"' +
        (haWizard.startWay === 'button' ? ' selected' : '') +
        '>Button-Entität (Upload getrennt vorher)</option>' +
        '<option value="service"' +
        (haWizard.startWay === 'service' ? ' selected' : '') +
        '>HA-Aktion ' + esc(svc.domain + '.' + svc.name) +
        ' (nur nach einer Bestätigung)</option></select></div>'
      : '') + '</div>';
  const creds = async () => {
    const base = $('#set-ha-base').value.trim();
    const token = $('#set-ha-token').value.trim();
    await DW.haSaveCreds(base, token);
    if (token) { store.hasHaToken = true; $('#set-ha-token').value = ''; }
    setting('haBase', base);
    haWizard.autoLoadTried = false;
    return [base, ''];
  };
  const applyResult = r => {
    if (r.cache) store.haCache = r.cache;
    if (r.discovery) {
      haWizard.discovery = r.discovery;
      store.settings.haPrinterDiscovery = r.discovery;
    }
  };
  const fail = err => {
    const el = $('#set-ha-error');
    if (el) el.innerHTML = '<div class="warn">' +
      esc(friendlyError(err)) + '</div>';
  };
  $('#set-ha-test').onclick = async e =>
    dwGuard('set-ha-test', e.currentTarget, async () => {
      try {
        const r = await dwWithTimeout(
          (async () => DW.haTest(...await creds()))(), 20000,
          'Keine Antwort von Home Assistant (Zeitüberschreitung).');
        haWizard.connected = true; applyResult(r);
        renderSettingsHaDiagnose(box);
        toast('Verbunden · ' + r.entities + ' Entitäten · ' +
          r.anycubic + ' Anycubic · ' + r.cameras + ' Kameras.');
      } catch (err) { haWizard.connected = false; fail(err); }
    });
  $('#set-ha-load').onclick = async e =>
    dwGuard('set-ha-load', e.currentTarget, async () => {
      try {
        const r = await dwWithTimeout(
          (async () => DW.haPrinters(...await creds()))(), 20000,
          'Keine Antwort von Home Assistant (Zeitüberschreitung).');
        haWizard.entities = r.entities || [];
        haWizard.suggestions = r.suggestions || null;
        haWizard.analysis = r.analysis ||
          (r.suggestions && r.suggestions.analysis) || null;
        haWizard.connected = true; applyResult(r);
        renderSettingsHaDiagnose(box);
        toast('Entitäten geladen und automatisch zugeordnet.');
      } catch (err) { haWizard.connected = false; fail(err); }
    });
  $('#set-ha-diag').onclick = async e =>
    dwGuard('set-ha-diag', e.currentTarget, async () => {
      try {
        const r = await dwWithTimeout(
          (async () => DW.haDiagnose(...await creds()))(), 20000,
          'Keine Antwort von Home Assistant (Zeitüberschreitung).');
        applyResult(r);
        haWizard.connected = !!(r.diagnosis && r.diagnosis.ok);
        if (r.diagnosis && r.diagnosis.drucker)
          haWizard.analysis = r.diagnosis.drucker;
        renderSettingsHaDiagnose(box);
        const diagBox = $('#set-ha-diag-box');
        if (diagBox) {
          diagBox.innerHTML =
            '<textarea id="set-ha-diag-text" readonly rows="18" ' +
            'style="width:100%">' + esc(r.text || '') + '</textarea>' +
            '<div class="row"><button class="ghost" ' +
            'id="set-ha-diag-copy">Diagnose kopieren ' +
            '(ohne Token)</button></div>';
          $('#set-ha-diag-copy').onclick = async () => {
            await DW.writeClipboard(r.text || '');
            toast('Diagnose kopiert (ohne Token).');
          };
        }
      } catch (err) { fail(err); }
    });
  box.querySelectorAll('[data-set-choice]').forEach(radio => {
    radio.onchange = async () => {
      const [key, field] = radio.dataset.setChoice.split(':');
      try {
        const savedNow = await DW.haSaveDiscoveryChoice(
          key, field, radio.value);
        haWizard.discovery = savedNow;
        store.settings.haPrinterDiscovery = savedNow;
        renderSettingsHaDiagnose(box);
        toast('Auswahl gespeichert.');
      } catch (err) { fail(err); }
    };
  });
  box.querySelectorAll('[data-set-manual-save]').forEach(btn => {
    btn.onclick = async () => {
      const key = btn.dataset.setManualSave;
      const manual = {};
      box.querySelectorAll('[data-set-manual]').forEach(inp => {
        const [k, field] = inp.dataset.setManual.split(':');
        if (k === key && inp.value.trim())
          manual[field] = inp.value.trim();
      });
      try {
        const savedNow = await DW.haSaveDiscoveryManual(key, manual);
        haWizard.discovery = savedNow;
        store.settings.haPrinterDiscovery = savedNow;
        renderSettingsHaDiagnose(box);
        toast('Gespeichert. Leere Felder bleiben automatisch.');
      } catch (err) { fail(err); }
    };
  });
  box.querySelectorAll('[data-set-entity]').forEach(sel => {
    sel.onchange = () => {
      setting('haEntities', { ...(setting('haEntities') || {}),
        [sel.dataset.setEntity]: sel.value });
      toast('Zuordnung gespeichert.');
    };
  });
  const printerSel = $('#set-ha-printer');
  if (printerSel) printerSel.onchange = async () => {
    haWizard.servicePrinter = printerSel.value;
    haResetUpload(); haSetConfirmed(false);
    try {
      const savedNow = await DW.haSelectDiscoveryPrinter(
        printerSel.value);
      haWizard.discovery = savedNow;
      store.settings.haPrinterDiscovery = savedNow;
    } catch (err) { fail(err); }
    renderSettingsHaDiagnose(box);
  };
  const waySel = $('#set-ha-startway');
  if (waySel) waySel.onchange = () => {
    haWizard.startWay = waySel.value;
    toast('Startweg gespeichert für diese Sitzung. ' +
      'Start nach einer Bestätigung im Drucker-Menü.');
  };
}

function viewSettings(v) {
  v.innerHTML = `<h1>Einstellungen</h1>
    <div class="card"><h2>Ansicht – Modus</h2>
      <p class="meta">Der Modus wird nur hier gewählt (und einmal in der Ersteinrichtung).
      Er wird gespeichert, wirkt sofort und keine Funktion geht verloren – höhere Stufen
      zeigen alles der niedrigeren.</p>
      ${(typeof UI_MODES !== 'undefined' ? UI_MODES : []).map(m =>
        `<label class="mode-option" style="display:block;margin:8px 0">
          <input type="radio" name="set-uimode" value="${esc(m.id)}"
            ${uiMode()===m.id?'checked':''}>
          <b>${esc(m.icon)} ${esc(m.label)}</b> – ${esc(m.desc)}</label>`).join('')}
      </div>
    ${modeAtLeastDesk('maximal') ? `<div class="card" style="margin-top:14px">
      <h2 style="margin-top:0">Diagnose (Maximal)</h2>
      <p class="meta">Modus: ${esc(uiMode())} · Bibliothek: ${esc(store.libraryRoot || 'kein Ordner')} ·
      Server: ${serverOn ? 'läuft' : 'aus'} ·
      Teile-Bibliothek: 1060 Varianten</p>
      <div class="row"><button class="ghost" id="diag-server">Server-Status prüfen</button>
      <span class="meta" id="diag-out"></span></div></div>` : ''}
    <div class="card" id="settings-diagnose" style="margin-top:14px">
      <div id="settings-ha-diagnose"></div>
    </div>
    <p class="sub">Alles gespeichert, sofort wirksam, keine Telemetrie, kein Konto.</p>
  <div class="card"><h2 style="margin-top:0">Darstellung</h2><div class="fields">
    <div class="field"><label>Design</label><select id="set-theme">
      <option value="original">Original</option><option value="hell">Hell</option><option value="dunkel">Dunkel</option></select></div>
    <div class="field"><label>Sprache</label><select id="set-lang"></select></div>
  </div></div>
  <div class="card" style="margin-top:14px"><h2 style="margin-top:0">App</h2>
    <p class="meta">Nur App, Modus, Design und Sprache. Drucker, Filament, Schichthöhe und ACE stellst du nur im Slicer ein.</p>
    <div class="row"><button class="ghost" id="set-server">Server öffnen</button>
      <button class="ghost" id="set-handbuch">Handbuch öffnen</button></div>
    <div class="row"><button class="btn" id="set-save">Speichern</button>
      <button class="ghost" id="set-onboard">Ersteinrichtung erneut starten</button>
      <button class="ghost" id="set-backup">Sicherung exportieren (ohne Tokens)</button></div></div>
  <div class="card" id="settings-about" style="margin-top:14px"><h2 style="margin-top:0">Über die App</h2>
    <p class="meta">DruckWerk Desktop 1.8.15 · des Nutzers persönliche App, nur Anycubic
    (Kobra S1 Combo, Kobra 3 V2, i3 Mega S) ·
    Orca-Engine AGPL-3.0 (installierte Engine), Profile aus offenen Orca-Profilen ·
    Keine Hersteller-Cloud-Secrets, keine Telemetrie.</p></div>`;
  if (window.DWSettingsSimple) window.DWSettingsSimple.enhance(v, uiMode());
  renderSettingsHaDiagnose($('#settings-ha-diagnose'));
  if (haWizard.openDiagnose) {
    haWizard.openDiagnose = false;
    const diagCard = document.getElementById('settings-diagnose');
    if (diagCard) {
      if (diagCard.tagName === 'DETAILS') diagCard.open = true;
      setTimeout(() =>
        diagCard.scrollIntoView({ behavior: 'smooth' }), 50);
    }
  }
  fillLangSelect($('#set-lang')); $('#set-theme').value = setting('theme') || 'original';
  document.querySelectorAll('input[name="set-uimode"]').forEach(r =>
    r.onchange = () => { if (r.checked) setUiMode(r.value); });
  if ($('#diag-server')) $('#diag-server').onclick = async () => {
    try { const info = await DW.serverInfo();
      $('#diag-out').textContent = 'Server ' + (info.running ? 'läuft auf Port ' + info.port : 'aus') + '.';
    } catch (e) { $('#diag-out').textContent = e.message; }
  };
  if ($('#set-server')) $('#set-server').onclick = () => { view = 'server'; render(); };
  if ($('#set-handbuch')) $('#set-handbuch').onclick = () => { view = 'handbuch'; render(); };
  $('#set-save').onclick = () => {
    setTheme($('#set-theme').value); deskSetLanguage($('#set-lang').value);
    toast('Einstellungen gespeichert.'); };
  $('#set-onboard').onclick = () => showOnboarding(true);
  $('#set-backup').onclick = async () => {
    const safe = { ...store, settings: { ...store.settings } };
    delete safe.settings.haToken; delete safe.settings.serverPin; delete safe.settings.haPrinterDiscovery; delete safe.serverPinHash; delete safe.haTokenEnc; delete safe.printerSetup;
    const p = await DW.saveText('DruckWerk-Sicherung.json', JSON.stringify(safe, null, 2));
    if (p) toast('Sicherung gespeichert (ohne Tokens): ' + p); };
}
function setTheme(t) { document.body.dataset.theme = t; setting('theme', t); $('#theme-sel').value = t; }
function fillLangSelect(sel) {
  const names = (typeof I18N_LANGUAGE_NAMES !== 'undefined') ? I18N_LANGUAGE_NAMES
    : { de:'Deutsch', en:'English' };
  const cur = setting('language') || 'de';
  sel.innerHTML = Object.entries(names).map(([k,n]) =>
    `<option value="${k}" ${cur===k?'selected':''}>${esc(n)}</option>`).join('');
  sel.value = cur;
}
function deskSetLanguage(lang) {
  lang = lang || 'de';
  setting('language', lang); $('#lang-sel').value = lang;
  document.documentElement.lang = lang === 'system' ? 'de' : lang;
  try { if (typeof setLanguage === 'function') setLanguage(lang); } catch {}
  applyLanguage();
}

/* ---------- Handbuch ---------- */
function viewManual(v) {
  v.innerHTML = `<h1>Handbuch</h1><p class="sub">Alle Anleitungen gebündelt, offline, mit Suche.</p>
    <div class="row"><input id="man-q" placeholder="Im Handbuch suchen: Token, PIN, Brim, ACE …" style="flex:1"></div>
    <div id="man-list"></div>
    <div class="card" style="margin-top:14px"><h2 style="margin-top:0">Desktop: Modelle finden & Meta-Suche</h2>
    <p>Eine Suche, alle Quellen: Printables wird direkt über die öffentliche API durchsucht
    (ohne Konto kann die API leer antworten – dann offizielle Suche öffnen). MakerWorld,
    Thingiverse, MyMiniFactory, Cults3D, Thangs und GrabCAD haben keine freie API ohne
    Konto/Schlüssel, deshalb öffnet DruckWerk die offizielle Suche im Browser. Download und
    Bezahlung laufen dort, Lizenz lesen, Datei danach in DruckWerk importieren und Quelle,
    Autor und Lizenz im Import-Verlauf eintragen.</p>
    <h2>Desktop: Slicen für deine Anycubic-Drucker</h2>
    <p>Profile und 115 Einstellungen sind dieselben wie in der Android-App. Echt gesliced wird
    über die installierte Orca-Engine (OrcaSlicer oder Anycubic Slicer Next) für Kobra S1 Combo,
    Kobra 3 V2 und i3 Mega S. Ohne installierte Engine erzeugt DruckWerk ehrlich keinen
    G-Code, sondern bietet Öffnen im Slicer und Profil-Export an.</p></div>`;
  const draw = q => {
    const deskChapters = [
      { title: 'Desktop: Teile-Generator maximiert', sections: [
        { title: '70 Vorlagen + Baukasten', text: 'Kalibrier-/Testmodelle (XYZ-Würfel, eigenes Testboot als Benchy-Alternative, Temperaturturm, Rückzug, Brücken, Überhang, Toleranz, erste Schicht, Materialfluss, Druckvorschub, Fadenziehen, Maßhaltigkeit), Boxen/Deckel, Halter, Winkel, Knöpfe, Abstandshalter, Kabelclips, Lochraster, Rohrschellen, Scharniere, Schnappverschlüsse, Gewindeeinsätze, Mutternfallen, Schilder/Text, Code-Schild, Handy-Ständer, Werkzeug-Halter, Filament-Clip, Spulenhalter, Vase/Topf, Zahnrad, Schraube/Mutter, Scheiben, Adapter, Trichter, Messlöffel, Dübel, Kappen, Ringe/Dichtungen und freier Baukasten mit Quader/Zylinder/Kugel/Kegel/Torus/Text, Löchern, Muster, Boss, Spiegeln und Skalieren. Suche, Kategorien, Favoriten, Zuletzt, Rückgängig, Warnungen mit Übernehmen, Druckbarkeitsprüfung, STL/3MF speichern, slicen, Druckplatte, Handy und Teilen.' }] },
      { title: 'Desktop: Drucker auswählen', sections: [
        { title: 'Karten antippen', text: 'Anycubic und Ohne Verbindung sind auswählbare Karten. Darunter öffnet sich die passende Einrichtung, Auswahl und Daten werden gespeichert. Anycubic LAN nur mit Konto-/HA-Warnung, sicherer Weg ist Home Assistant, Handy oder die offizielle App.' }] },
      { title: 'Slicer: schnell, alle 525, auswählen, G-Code', sections: [
        { title: 'Wie im Original', text: 'Menü Slicen: Schneller Slicer (Modell/Drucker/Filament/ACE/Preset, Schnell-Felder und 115 Grund-Einstellungen, direkt slicen), Alle 525 Einstellungen (nur Experten-Editor mit Reitern Prozess 300/Filament 116/Drucker 109, Suche über alle, Reset/Export – kein Schnell-Formular), Slicer auswählen und G-Code. Slicer: Anycubic Slicer Next und OrcaSlicer (Orca-Engine). DruckWerk bildet Layout, Reiter Qualität/Stärke/Geschwindigkeit/Stützen/Multimaterial/Sonstiges und alle 525 Einstellungen nach (Prozess 300, Filament 116, Drucker 109). Das Original-Fenster wird nicht eingebettet; Im Original öffnen übergibt die Datei jederzeit.' },
        { title: 'Experte', text: 'Suche über Name und Engine-Key, geänderte Werte sind markiert, Bereich oder alles zurücksetzen, Mein Profil speichern/laden und als JSON exportieren. Gesliced wird über die gemeinsame Orca-Engine/Profile-Pipeline.' },
        { title: 'Mein Profil (persönliche Anycubic-Presets)', text: 'Im Schnellen Slicer stehen deine persönlichen Anycubic-Presets als „Mein Profil · …“ in der Prozess-Auswahl und als Filament-Marke „Mein Profil“; das Druckerprofil (Maschine) wählst du in der Karte „Mein Profil“. Standard-Kombi: Kobra S1 + Anycubic PETG @Anycubic Kobra S1 0.4 nozzle - Petg + 0.28mm Standard @AC KS1 - PETG. Die Profile sind Diffs über den Anycubic-Systempresets und liegen beim Slicen auf der DruckWerk-Basis; deine Werte gelten (z. B. Brim außen und 10 % Infill im 0,28er-Prozess, 85 °C Bett im PETG-Profil). Eingebaute Presets bleiben unverändert ohne Brim mit 15 % Crosshatch. Auswahl wird gespeichert und beim Start nicht überschrieben; „Mein Standard laden“ stellt die Kombi jederzeit wieder her.' }] },
      { title: 'Drucker-Menü und Drucken', sections: [
        { title: 'Normalweg', text: 'Drucker: Drucker wählen (z. B. Kobra S1 Combo), Status, Temperaturen und ACE-Fächer sehen, Kamera laden, Vorheizen/Abkühlen mit Bestätigung, dann Drucken: Datei wählen, Upload getrennt, einmal bestätigen „Bett frei, richtiger Drucker, Filament passt, ich beobachte die erste Schicht“, dann „Druck starten“. Kein Auto-Start, kein Auto-Retry. Home-Assistant-Einrichtung, Diagnose und Entitäten-Zuordnung stehen nur in Einstellungen → Diagnose, falls du sie brauchst.' }] },
      { title: 'Sync PC ↔ Handy/Tablet', sections: [
        { title: 'Lokal, ohne fremde Cloud', text: 'Server → Sync PC↔Handy: Handy-Server einschalten, hier verbinden, Unterschiede prüfen (Vorschau mit Hash/Zeit), Konflikte je Eintrag wählen (beide behalten, überschreiben mit Sicherungskopie oder überspringen), Sync starten mit Fortschritt und Abbrechen. Bibliothek mit Favoriten/Tags/Notizen/Ordnern, Profile und Einstellungen ohne Secrets. Gelöscht wird nie, nur privates Netz, PIN-Pflicht.' }] },
      { title: 'Desktop: Handy-Verbindung', sections: [
        { title: 'Verbinden', text: 'Am Handy Server-Reiter öffnen und Server einschalten. PC und Handy ins selbe WLAN bringen oder PC mit dem Handy-Hotspot verbinden. Adresse aus dem Server-Reiter in DruckWerk Desktop unter Handy einfügen (ganze QR-Adresse geht auch), Verbindung testen, PIN eingeben und verbinden. Die PIN wird auf dem PC nicht gespeichert.' },
        { title: 'Wenn es nicht klappt', text: 'Adresse nach WLAN-/Hotspot-Wechsel neu ablesen, Server muss laufen, Windows-Netzwerk auf Privat stellen und DruckWerk in der Windows-Firewall erlauben. Falsche PIN, Server aus und falsches Netz zeigt die Handy-Ansicht getrennt an.' }] },
      { title: 'Desktop: Original-Slicer', sections: [
        { title: 'Hersteller-Slicer in DruckWerk', text: 'Im Bereich Slicer auswählen siehst du Anycubic Slicer Next und OrcaSlicer. DruckWerk prüft typische Windows-Installationsordner und die Registry. Installierte Slicer kannst du direkt öffnen oder eine Datei aus Bibliothek, Slicer und Teile-Generator darin öffnen.' },
        { title: 'Installieren – nur offiziell', text: 'Nicht gefundene Slicer lädst du nur von der offiziellen Download-Seite oder als Installationsdatei aus dem offiziellen Hersteller-Projekt. DruckWerk installiert nichts heimlich: Du startest den Windows-Installer selbst und bestätigst die Dialoge. Danach auf Erkennung erneut prüfen tippen.' },
        { title: 'Pfad und Standard', text: 'Findet DruckWerk einen Slicer nicht, wählst du seine .exe manuell. Pro Drucker kannst du einen Standard-Slicer festlegen, der bei In Original-Slicer öffnen zuerst angeboten wird.' }] },
      { title: 'Desktop: Modelle finden & Meta-Suche', sections: [
        { text: 'Eine Suche, alle Quellen: Printables direkt über die öffentliche API, MakerWorld, Thingiverse, MyMiniFactory, Cults3D, Thangs und GrabCAD über die offizielle Suche im Browser. Download und Bezahlung laufen dort, Lizenz lesen, Datei danach importieren.' }] },
      { title: 'Desktop: Slicen für deine Anycubic-Drucker', sections: [
        { text: 'Profile und 115 Einstellungen sind dieselben wie in der Android-App. Echt gesliced wird über die installierte Orca-Engine (OrcaSlicer oder Anycubic Slicer Next) für Kobra S1 Combo, Kobra 3 V2 und i3 Mega S. Ohne Engine erzeugt DruckWerk ehrlich keinen G-Code, sondern bietet Öffnen im Original-Slicer und Profil-Export an.' }] }
    ];
    const chapters = deskChapters.concat(typeof MANUAL_CHAPTERS !== 'undefined' ? MANUAL_CHAPTERS : [])
      .filter(c => !q || JSON.stringify(c).toLowerCase().includes(q.toLowerCase()));
    $('#man-list').innerHTML = chapters.map((c,i) => `<details><summary>${i+1}. ${esc(c.title)}</summary>
      <div class="card">${(c.sections||c.body||[]).map(s => typeof s === 'string'
        ? `<p>${esc(s)}</p>` : `<h3>${esc(s.title||s.t||'')}</h3>` +
          (s.text||s.body ? `<p>${esc(s.text||s.body)}</p>` : '') +
          (s.p||[]).map(x=>`<p>${esc(x)}</p>`).join('') +
          (s.steps ? `<ol>${s.steps.map(x=>`<li>${esc(x)}</li>`).join('')}</ol>` : '') +
          (s.list ? `<ul>${s.list.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>` : '') +
          (s.warn ? `<div class="warn">${esc(s.warn)}</div>` : '') +
          (s.note ? `<p class="meta">${esc(s.note)}</p>` : '')).join('')}
      ${c.text ? `<p>${esc(c.text)}</p>` : ''}</div></details>`).join('')
      || '<p class="meta">Nichts gefunden.</p>';
  };
  draw(''); $('#man-q').oninput = e => draw(e.target.value);
}

/* ---------- Ersteinrichtung „Wie druckst du?“ ---------- */
function showOnboarding(force) {
  if (!force && (setting('onboarded') || store.libraryRoot)) return;
  const box = $('#onboarding'), sheet = $('#onboarding-sheet');
  let step = 0; const answers = {};
  const steps = [
    { title: 'Willkommen bei DruckWerk', body: 'Deine persönliche DruckWerk-App für deine Anycubic-Drucker – Bibliothek, Generator, Handy und Home Assistant in einer App.',
      choices: ['Los geht es'] },
    { title: 'Wie viel willst du sehen?', body: 'Einfach: geführt Schritt für Schritt. Normal: Hauptfunktionen übersichtlich (empfohlen). Experte: alle 525 Einstellungen und die extrem große Teile-Bibliothek. Maximal: alles plus Baukasten, Server-Parameter und Diagnose. Ändern kannst du das nur in den Einstellungen, keine Funktion geht verloren.',
      choices: ['Einfach','Normal','Experte','Maximal'], key: 'uiMode' },
    { title: 'Wie druckst du?', body: 'Wähle deinen Weg. Du kannst ihn später in den Einstellungen ändern.',
      choices: ['Home Assistant','Heimnetz direkt','Hersteller-App','SD-Karte/USB','Nur slicen'], key: 'printWay' },
    { title: 'Bibliotheks-Ordner', body: 'Wo liegen deine Modelle? Zum Beispiel C:\\3D Druck. Du kannst das auch später wählen.',
      choices: ['Ordner wählen','Später'], key: 'folder' },
    { title: 'Fertig', body: 'Server bleibt standardmäßig aus. Home Assistant ist das goldene Add-on oben drauf. Viel Spaß beim Drucken!',
      choices: ['DruckWerk öffnen'] }
  ];
  const draw = () => {
    const s = steps[step];
    sheet.innerHTML = `<img src="../../assets/icon.png"><h1>${esc(s.title)}</h1>
      <p class="sub">${esc(s.body)}</p>
      ${s.choices.map(c => `<button class="choice" data-c="${esc(c)}">${esc(c)}</button>`).join('')}
      <button class="ghost" id="ob-skip">Überspringen</button>`;
    sheet.querySelectorAll('[data-c]').forEach(b => b.onclick = async () => {
      if (s.key === 'printWay') setting('printWay', b.dataset.c);
      if (s.key === 'uiMode') setting('uiMode',
        b.dataset.c.toLowerCase());
      if (s.key === 'folder' && b.dataset.c === 'Ordner wählen') {
        const f = await DW.pickFolder();
        if (f) { lib = await DW.scan(f); store.libraryRoot = f; }
      }
      step++;
      if (step >= steps.length) { setting('onboarded', true); box.hidden = true; render(); }
      else draw();
    });
    $('#ob-skip').onclick = () => { setting('onboarded', true); box.hidden = true; };
  };
  box.hidden = false; draw();
}

/* ---------- Start ---------- */
(async () => {
  window.__dwBooted = true;
  // Menü, Design und Sprache sofort sichtbar, auch wenn das Laden hängt.
  document.body.dataset.theme = 'original';
  $('#theme-sel').value = 'original';
  fillLangSelect($('#lang-sel'));
  $('#lang-sel').value = 'de';
  renderNav();
  $('#view').innerHTML = '<h1>Willkommen bei DruckWerk</h1><p class="sub">Wird geladen …</p>';
  try {
    store = { links: [], importHistory: [], ...await DW.getStore() };
    store.settings = store.settings || {};
    /* Modus-Migration einmalig festschreiben (easy/expert alt). */
    if (store.settings.uiMode &&
        !['einfach','normal','experte','maximal']
          .includes(store.settings.uiMode)) {
      setting('uiMode', uiMode());
    }
    document.body.dataset.theme = setting('theme') || 'original';
    $('#theme-sel').value = document.body.dataset.theme;
    fillLangSelect($('#lang-sel'));
    $('#lang-sel').value = setting('language') || 'de';
    document.documentElement.lang = $('#lang-sel').value === 'system' ? 'de' : $('#lang-sel').value;
    try { if (typeof setLanguage === 'function') setLanguage($('#lang-sel').value); } catch {}
    $('#theme-sel').onchange = e => setTheme(e.target.value);
    $('#lang-sel').onchange = e => deskSetLanguage(e.target.value);
    if (setting('printer')) slicerState.printer = setting('printer');
    if (setting('filamentId')) slicerState.filamentId = setting('filamentId');
    if (setting('slicerPreset')) slicerState.preset = setting('slicerPreset');
    if (setting('nozzle')) slicerState.nozzle = Number(setting('nozzle'));
    if (window.DWUiState && !dwStateRestored) {
      dwStateRestored = true;
      const ui = DWUiState.setExternal(setting('uiState') || {});
      window.__dwUiStateSaved = state => setting('uiState', state);
      const allowedViews = ['start','bibliothek','favoriten','verlauf',
        'modelle','modelle-verlauf','slicer','waehlen','original',
        'platte','gcode','generator','baukasten','drucker',
        'drucker-ha','drucker-anycubic',
        'drucker-offline','drucker-test','handy','sync','server','filament',
        'einstellungen','about','handbuch'];
      if (allowedViews.includes(ui.view)) view = ui.view;
      if (ui.generatorCategory) deskGenUi.cat = ui.generatorCategory;
      if (ui.generatorSub) deskGenUi.sub = ui.generatorSub;
      if (ui.generatorSearch) deskGenUi.q = ui.generatorSearch;
      if (ui.generatorVariant) deskGenUi.variant = ui.generatorVariant;
      if (ui.generatorTemplate &&
          GEN_TEMPLATES.some(t => t.id === ui.generatorTemplate)) {
        deskGenState.tpl = ui.generatorTemplate; genResetParams();
      }
      if (ui.slicerPrinter) slicerState.printer = ui.slicerPrinter;
      if (ui.slicerFilament) slicerState.filamentId = ui.slicerFilament;
      if (ui.slicerPreset) slicerState.preset = ui.slicerPreset;
      if (ui.slicerNozzle) slicerState.nozzle = Number(ui.slicerNozzle);
      dwRestoreScrollY = Number(ui.scrollY) || 0;
    }
    /* Einmalig: des Nutzers Standard-Kombi übernehmen, wenn der
       Kobra S1 gewählt ist. Danach gilt die gespeicherte
       Auswahl – nichts wird bei jedem Start überschrieben,
       alte Presets/Werte bleiben erhalten. */
    if (!setting('myProfilesV1') &&
        typeof MY_PROFILES !== 'undefined') {
      setting('myProfilesV1', true);
      if (slicerState.printer === MY_PROFILES.defaults.printer) {
        slicerState.filamentId = MY_PROFILES.defaults.filament;
        slicerState.preset = MY_PROFILES.defaults.process;
        slicerState.values = {};
        setting('filamentId', slicerState.filamentId);
        setting('slicerPreset', slicerState.preset);
        if (!setting('myMachineProfileId'))
          setting('myMachineProfileId', MY_PROFILES.defaults.machine);
      }
    }
    // Drag-and-drop-Import überall
    document.addEventListener('dragover', e => e.preventDefault());
    document.addEventListener('drop', async e => {
      e.preventDefault();
      let imported = 0;
      for (const f of e.dataTransfer.files) {
        if (/\.(stl|3mf|gcode|step|stp|obj)$/i.test(f.name) && f.path) {
          try { await DW.importToLibrary(f.path); imported++; }
          catch (err) { toast('Import fehlgeschlagen: ' + friendlyError(err)); }
        }
      }
      if (imported) toast(imported + ' Datei(en) importiert.');
      if (store.libraryRoot) { lib = await DW.scan(store.libraryRoot); render(); }
    });
    document.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return; /* Strg+V & Co. nie abfangen */
      if (e.target.matches('input,textarea,select') ||
          e.target.isContentEditable) return;
      if (document.querySelector('.dw-select-overlay')) return;
      const ob = document.getElementById('onboarding');
      if (ob && !ob.hidden) return;
      const map = { b:'bibliothek', f:'favoriten', m:'modelle', s:'slicer', p:'platte',
        g:'generator', d:'drucker', h:'handy', v:'server', e:'einstellungen', o:'original', w:'waehlen' };
      if (map[e.key.toLowerCase()]) { view = map[e.key.toLowerCase()]; render(); }
    });
    if (DW.onPlatformDownload) DW.onPlatformDownload(async info => {
      if (info.state === 'completed') {
        toast('Download importiert: ' + info.name +
          ' (Bibliothek → Importiert)');
        if (store.libraryRoot) lib = await DW.scan(store.libraryRoot);
        if (view === 'bibliothek' || view === 'modelle') render();
      } else if (info.state !== 'cancelled') {
        toast('Download nicht fertig: ' + info.name +
          ' – bitte auf der Plattform erneut laden.');
      }
    });
    await render();
    showOnboarding(false);
  } catch (e) {
    renderNav();
    $('#view').innerHTML = `<h1>Willkommen bei DruckWerk</h1>
      <p class="sub">Der Start hat nicht geklappt. Deine Dateien sind unverändert –
      bitte App schließen und erneut öffnen.</p>
      <div class="warn">${esc(e && e.message || e)}</div>
      <button class="btn" onclick="location.reload()">Erneut versuchen</button>`;
  }
})();

/* ---------- Schöne 3D-Vorschau: Perspektive, Licht, Schatten, Bett ---------- */
const view3d = { yaw: -0.7, pitch: 0.55, zoom: 1, panX: 0, panY: 0, mode: '3d' };
function setPlateCamera(name) {
  const presets = { '3d': [-0.7, 0.55], oben: [0, 1.52], seite: [-Math.PI / 2, 0.08], vorne: [0, 0.08] };
  const p = presets[name] || presets['3d'];
  view3d.yaw = p[0]; view3d.pitch = p[1]; view3d.zoom = 1;
  view3d.panX = 0; view3d.panY = 0; view3d.mode = name;
}
function drawPreview3D(cv, tris, bedW = 250, bedD = 250, labels = null) {
  try { drawPreview3DInner(cv, tris, bedW, bedD, labels); }
  catch (e) { /* Vorschau darf nie die App reißen */ }
}
function drawPreview3DInner(cv, tris, bedW = 250, bedD = 250, labels = null) {
  const dpr = window.devicePixelRatio || 1;
  if (!cv || !cv.getContext || !cv.clientWidth) return;
  cv.width = cv.clientWidth * dpr; cv.height = (cv.clientHeight || 340) * dpr;
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#122b3a'); grad.addColorStop(1, '#08141c');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
  const emptyPlate = !tris.length;
  if (emptyPlate) tris = [[[0,0,0],[0.01,0,0],[0,0.01,0]]];
  const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  for (const t of tris) for (const q of t) for (let i=0;i<3;i++) {
    if (q[i] < min[i]) min[i] = q[i];
    if (q[i] > max[i]) max[i] = q[i];
  }
  const size = max.map((v,i) => v - min[i]);
  /* Platten-Koordinaten (0..Bett) oder zentriert (Generator):
     Bettmitte ist der Bezug, ganze Platte bleibt sichtbar. */
  const plateCoords = min[0] >= -bedW*0.2 && max[0] <= bedW*1.2 &&
    min[1] >= -bedD*0.2 && max[1] <= bedD*1.2 &&
    (max[0] > bedW*0.4 || max[1] > bedD*0.4 || min[0] >= 0);
  const center = plateCoords ? [bedW/2, bedD/2, 0] : [0, 0, min[2]];
  const cy = Math.cos(view3d.yaw), sy = Math.sin(view3d.yaw);
  const cp = Math.cos(view3d.pitch), sp = Math.sin(view3d.pitch);
  const raw = p => {
    const x = p[0]-center[0], y = p[1]-center[1], z = p[2]-center[2];
    const x1 = x*cy - y*sy, y1 = x*sy + y*cy;
    return [x1, y1*sp + z*cp, y1*cp - z*sp];
  };
  const hgt = Math.max(55, Math.min(size[2] || 0, 160));
  const corners = [];
  for (const zz of [-7, hgt]) for (const xx of [center[0]-bedW/2, center[0]+bedW/2])
    for (const yy of [center[1]-bedD/2, center[1]+bedD/2])
      corners.push(raw([xx, yy, center[2]+zz]));
  const xs = corners.map(c=>c[0]), zs = corners.map(c=>c[1]);
  const pad = 22*dpr;
  const fit = Math.min((W-pad*2)/Math.max(1,Math.max(...xs)-Math.min(...xs)),
    (H-pad*2)/Math.max(1,Math.max(...zs)-Math.min(...zs)));
  const scale = fit * view3d.zoom;
  const midX = (Math.max(...xs)+Math.min(...xs))/2;
  const midZ = (Math.max(...zs)+Math.min(...zs))/2;
  const proj = p => {
    const r = raw(p);
    const persp = 1200 / Math.max(500, 1200 + r[2]*scale*0.18);
    return [W/2 + (view3d.panX||0)*dpr + (r[0]-midX)*scale*persp,
      H/2 + (view3d.panY||0)*dpr - (r[1]-midZ)*scale*persp, r[2]];
  };
  // Bett-Dicke als Seitenflächen (echte 3D-Platte)
  const bedCorners = [[-bedW/2,-bedD/2],[bedW/2,-bedD/2],[bedW/2,bedD/2],[-bedW/2,bedD/2]];
  for (let i = 0; i < 4; i++) {
    const a = bedCorners[i], b = bedCorners[(i + 1) % 4];
    const pts = [[center[0]+a[0],center[1]+a[1],min[2]],
      [center[0]+b[0],center[1]+b[1],min[2]],
      [center[0]+b[0],center[1]+b[1],min[2]-7],
      [center[0]+a[0],center[1]+a[1],min[2]-7]].map(proj);
    ctx.beginPath(); pts.forEach((p,j)=>j?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
    ctx.closePath(); ctx.fillStyle = i % 2 ? 'rgba(35,52,64,.96)' : 'rgba(48,68,82,.96)';
    ctx.fill(); ctx.strokeStyle = 'rgba(160,210,235,.35)'; ctx.stroke();
  }
  const bedTop = bedCorners.map(c => proj([center[0]+c[0], center[1]+c[1], min[2]]));
  ctx.beginPath(); bedTop.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath(); ctx.fillStyle = 'rgba(223,231,228,.92)'; ctx.fill();
  ctx.strokeStyle = '#e8710a'; ctx.lineWidth = 2.5 * dpr; ctx.stroke();
  // Druckbett-Raster in echter Bettgröße
  ctx.lineWidth = 1;
  for (let gx = -bedW/2; gx <= bedW/2; gx += 25) {
    const a = proj([center[0] + gx, center[1] - bedD/2, min[2]]);
    const b = proj([center[0] + gx, center[1] + bedD/2, min[2]]);
    ctx.strokeStyle = gx === 0 ? 'rgba(249,115,22,.55)' : 'rgba(125,211,252,.20)';
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  }
  for (let gy = -bedD/2; gy <= bedD/2; gy += 25) {
    const a = proj([center[0] - bedW/2, center[1] + gy, min[2]]);
    const b = proj([center[0] + bedW/2, center[1] + gy, min[2]]);
    ctx.strokeStyle = gy === 0 ? 'rgba(249,115,22,.55)' : 'rgba(125,211,252,.20)';
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
  }
  // Weicher Schatten auf dem Bett
  ctx.save(); try { ctx.filter = 'blur(6px)'; } catch(e) {} ctx.fillStyle = 'rgba(0,0,0,.45)';
  ctx.beginPath();
  [[min[0],min[1]],[max[0],min[1]],[max[0],max[1]],[min[0],max[1]]].forEach((c,i) => {
    const p = proj([c[0] + size[2] * 0.18, c[1] + size[2] * 0.10, min[2]]);
    i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]);
  });
  ctx.closePath(); ctx.fill(); ctx.restore();
  // Flächen mit Beleuchtung, Painter-Sortierung
  const light = [-0.45, -0.35, 0.82];
  const triStep = Math.max(1, Math.ceil(tris.length / 12000));
  const drawTris = triStep > 1 ? tris.filter((_,i)=>i%triStep===0) : tris;
  const faces = drawTris.map(t => {
    const [a,b,c] = t;
    const u = b.map((v,i)=>v-a[i]), w = c.map((v,i)=>v-a[i]);
    let n = [u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0]];
    const l = Math.hypot(...n) || 1; n = n.map(v=>v/l);
    const shade = 0.35 + 0.65 * Math.max(0, n[0]*light[0] + n[1]*light[1] + n[2]*light[2]);
    const pts = t.map(proj);
    return { pts, shade, depth: pts.reduce((s,p)=>s+p[2],0) };
  }).sort((a,b) => b.depth - a.depth);
  for (const f of faces) {
    const r = Math.round(45 * f.shade + 20), g = Math.round(190 * f.shade + 30),
          b = Math.round(175 * f.shade + 30);
    ctx.beginPath();
    f.pts.forEach((p,i) => i ? ctx.lineTo(p[0],p[1]) : ctx.moveTo(p[0],p[1]));
    ctx.closePath();
    ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fill();
    ctx.strokeStyle = 'rgba(4,30,35,.35)'; ctx.lineWidth = 0.6; ctx.stroke();
  }
  if (labels && labels.length) {
    ctx.font = `700 ${10*dpr}px system-ui`; ctx.textAlign = 'center';
    for (const lb of labels) {
      const q = proj([lb.x, lb.y, lb.z]);
      const tw = ctx.measureText(lb.text).width + 10*dpr;
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.fillRect(q[0]-tw/2, q[1]-8*dpr, tw, 15*dpr);
      ctx.fillStyle = '#fff'; ctx.fillText(lb.text, q[0], q[1]+3*dpr);
    }
    ctx.textAlign = 'left';
  }
  ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = `${12*dpr}px system-ui`;
  ctx.fillText(emptyPlate ? `3D-Druckplatte leer · Bett ${bedW}×${bedD} mm · Ziehen dreht, Rad zoomt` : `${size.map(x=>Math.round(x)).join(' × ')} mm · Bett ${bedW}×${bedD} mm · Ansicht ${view3d.mode.toUpperCase()} · Ziehen dreht, Rad zoomt, Shift+Ziehen verschiebt Ansicht`,
    14*dpr, H - 14*dpr);
}
function bindPreview3D(cv, getTris, bed, getLabels) {
  if (!cv) return;
  let drag = null, raf = 0;
  cv.style.cursor = 'grab';
  cv.style.touchAction = 'none';
  const redraw = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0;
      try { drawPreview3D(cv, getTris(), bed && bed[0], bed && bed[1],
        getLabels ? getLabels() : null); } catch (e) {} });
  };
  cv.onpointerdown = e => {
    try { e.preventDefault(); drag = { x: e.clientX, y: e.clientY };
      if (cv.setPointerCapture) cv.setPointerCapture(e.pointerId);
    } catch (err) { drag = null; }
  };
  cv.onpointermove = e => { if (!drag) return;
    try {
      if (e.shiftKey || e.buttons === 2) {
        view3d.panX = (view3d.panX || 0) + e.clientX - drag.x;
        view3d.panY = (view3d.panY || 0) + e.clientY - drag.y;
      } else {
        view3d.yaw += (e.clientX - drag.x) * 0.01;
        view3d.pitch = Math.max(0.04, Math.min(1.52,
          view3d.pitch + (e.clientY - drag.y) * 0.01));
        view3d.mode = 'frei';
      }
      drag = { x: e.clientX, y: e.clientY };
      redraw();
    } catch (err) { drag = null; }
  };
  const end = () => { drag = null; };
  cv.onpointerup = end; cv.onpointercancel = end; cv.onpointerleave = end;
  cv.onwheel = e => { try { e.preventDefault();
    view3d.zoom = Math.max(0.35, Math.min(4,
      view3d.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    redraw(); } catch (err) {} };
  cv.ondblclick = () => { setPlateCamera('3d'); redraw(); };
}

/* ---------- Druckplatte: mehrere Objekte, G-Code-Vorschau ---------- */
let plate = { objects: [], selected: -1 };
let plateLabels = true;
function plateObjBounds(o) {
  const tris = transformTris(o); const min=[1e9,1e9,1e9], max=[-1e9,-1e9,-1e9];
  for (const t of tris) for (const q of t) for (let i=0;i<3;i++) {
    if (q[i]<min[i]) min[i]=q[i]; if (q[i]>max[i]) max[i]=q[i]; }
  return { min, max, w: max[0]-min[0], d: max[1]-min[1], h: max[2]-min[2] };
}
function plateBed() { return printerDims(slicerState.printer); }
function plateClamp(o) {
  const bed = plateBed(), b = plateObjBounds(o);
  if (b.min[0] < 0) o.x -= b.min[0];
  if (b.max[0] > bed.bedW) o.x -= b.max[0]-bed.bedW;
  if (b.min[1] < 0) o.y -= b.min[1];
  if (b.max[1] > bed.bedD) o.y -= b.max[1]-bed.bedD;
  if (b.w > bed.bedW) o.x = 0; if (b.d > bed.bedD) o.y = 0;
}
function plateWarningsDesk() {
  const bed = plateBed();
  const bs = plate.objects.map(plateObjBounds); const out = [];
  bs.forEach((b,i) => { if (b.min[0] < -0.5 || b.min[1] < -0.5 ||
    b.max[0] > bed.bedW + 0.5 || b.max[1] > bed.bedD + 0.5)
    out.push(`${i+1}. ${plate.objects[i].name} ragt über den Rand.`); });
  for (let i=0;i<bs.length;i++) for (let j=i+1;j<bs.length;j++) {
    const ox = Math.min(bs[i].max[0],bs[j].max[0])-Math.max(bs[i].min[0],bs[j].min[0]);
    const oy = Math.min(bs[i].max[1],bs[j].max[1])-Math.max(bs[i].min[1],bs[j].min[1]);
    if (ox > 1 && oy > 1) out.push(`${i+1}. und ${j+1}. liegen übereinander.`);
  }
  return out;
}
async function viewPlate(v) {
  v.innerHTML = `<h1>Druckplatte</h1>
    <p class="sub">Ausführliche 3D-Druckplatte am Desktop: ganze Platte sichtbar, Objekte sauber im Bett, Licht und Schatten. Ziehen dreht, Rad zoomt, Doppelklick zeigt die ganze Platte. Am Handy gibt es nur die ruhige 3D-Ansicht.</p>
    <div class="row"><button class="btn" id="plate-add">Objekt hinzufügen (STL)</button>
      <button class="ghost" id="plate-arrange">Automatisch anordnen</button>
      <button class="ghost" id="plate-save">Platte als STL speichern</button>
      <button class="ghost" id="plate-slice">Platte slicen</button>
      <button class="ghost" id="gcode-open">G-Code-Vorschau öffnen</button></div>
    <div class="row" role="group" aria-label="Plattenansicht">
      <button class="ghost" data-plate-view="3d">3D</button>
      <button class="ghost" data-plate-view="oben">Von oben</button>
      <button class="ghost" data-plate-view="seite">Seitlich</button>
      <button class="ghost" data-plate-view="vorne">Vorne</button>
      <button class="ghost" id="plate-zoom-out">− Zoom</button>
      <button class="ghost" id="plate-zoom-in">+ Zoom</button>
      <button class="ghost" id="plate-fit">Ganze Platte zeigen</button>
      <button class="ghost" id="plate-labels">Nummern an/aus</button>
      <span class="meta">Ziehen: Ansicht drehen · Rad: zoomen · Shift+Ziehen: Ansicht verschieben</span>
    </div>
    <canvas class="preview" id="plate-canvas" style="height:520px"></canvas>
    <div id="plate-warn"></div><div id="plate-list"></div><div id="gcode-box"></div>`;
  const labels = () => plateLabels ? plate.objects.map((o,i) => {
    const bed = plateBed(), b = plateObjBounds(o);
    return { x: bed.bedW/2+o.x, y: bed.bedD/2+o.y, z: b.h + 4,
      text: String(i+1) };
  }) : null;
  const draw = () => {
    const bed = plateBed();
    const tris = plate.objects.flatMap(o => transformTris(o));
    drawPreview3D($('#plate-canvas'), tris, bed.bedW, bed.bedD, labels());
    bindPreview3D($('#plate-canvas'),
      () => plate.objects.flatMap(o => transformTris(o)),
      [bed.bedW, bed.bedD], labels);
    const warns = plateWarningsDesk();
    $('#plate-warn').innerHTML = warns.length
      ? `<div class="warn">⚠ ${warns.map(esc).join('<br>⚠ ')}<br>„Automatisch anordnen“ räumt das auf.</div>` : '';
    $('#plate-list').innerHTML = plate.objects.map((o,i) => `<div class="card" style="margin-top:10px">
      <b>${esc(o.name)}</b> <span class="meta">X ${Math.round(o.x)} · Y ${Math.round(o.y)} ·
      Drehung ${o.rot}° · Skalierung ${o.scale}% ${o.mirror?'· gespiegelt':''}</span>
      <div class="row">
        <button class="ghost" data-p="${i}" data-a="left">←</button>
        <button class="ghost" data-p="${i}" data-a="right">→</button>
        <button class="ghost" data-p="${i}" data-a="fwd">↑</button>
        <button class="ghost" data-p="${i}" data-a="back">↓</button>
        <button class="ghost" data-p="${i}" data-a="rot">Drehen 45°</button>
        <button class="ghost" data-p="${i}" data-a="mirror">Spiegeln</button>
        <button class="ghost" data-p="${i}" data-a="bigger">Größer</button>
        <button class="ghost" data-p="${i}" data-a="smaller">Kleiner</button>
        <button class="ghost" data-p="${i}" data-a="dup">Kopieren</button>
        <button class="ghost" data-p="${i}" data-a="del">Löschen</button>
      </div></div>`).join('') || '<p class="meta">Noch keine Objekte auf der Platte.</p>';
    v.querySelectorAll('[data-p]').forEach(b => b.onclick = () => {
      const o = plate.objects[+b.dataset.p], a = b.dataset.a;
      if (a==='left') o.x -= 10; if (a==='right') o.x += 10;
      if (a==='fwd') o.y += 10; if (a==='back') o.y -= 10;
      if (a==='rot') o.rot = (o.rot + 45) % 360;
      if (a==='mirror') o.mirror = !o.mirror;
      if (a==='bigger') o.scale = Math.min(300, o.scale + 10);
      if (a==='smaller') o.scale = Math.max(20, o.scale - 10);
      if (a==='dup') plate.objects.push({ ...o, x: o.x + 30, y: o.y + 30 });
      if (a==='del') plate.objects.splice(+b.dataset.p, 1);
      else if (plate.objects[+b.dataset.p]) plateClamp(plate.objects[+b.dataset.p]);
      draw();
    });
  };
  v.querySelectorAll('[data-plate-view]').forEach(b => b.onclick = () => {
    setPlateCamera(b.dataset.plateView); draw(); });
  $('#plate-zoom-in').onclick = () => { view3d.zoom = Math.min(4, view3d.zoom * 1.25); draw(); };
  $('#plate-zoom-out').onclick = () => { view3d.zoom = Math.max(0.4, view3d.zoom / 1.25); draw(); };
  $('#plate-fit').onclick = () => { setPlateCamera('3d'); draw(); };
  $('#plate-labels').onclick = () => { plateLabels = !plateLabels; draw(); };
  $('#plate-add').onclick = async () => { try {
    const f = await DW.pickFile(); if (!f) return;
    const d = await DW.fileMeta(f);
    if (d.kind !== 'stl') return toast('Bitte STL wählen (3MF im Slicer öffnen).');
    plate.objects.push({ name: f.split(/[\\/]/).pop(), tris: d.preview,
      src: f, triangles: d.triangles,
      x: 0, y: 0, rot: 0, scale: 100, mirror: false });
    draw();
  } catch (e) { toast(friendlyError(e)); } };
  $('#plate-arrange').onclick = () => {
    const bed = plateBed(), bedW = bed.bedW, bedD = bed.bedD;
    const gap = 4; let cx = gap, cy = gap, rowH = 0, maxX = gap, fits = true;
    const items = plate.objects.map(o => ({ o, b: plateObjBounds(o) }))
      .sort((a,b) => Math.max(b.b.w,b.b.d) - Math.max(a.b.w,a.b.d));
    for (const it of items) {
      let w = it.b.w, d = it.b.d;
      if ((cx + w + gap > bedW || w + gap*2 > bedW) &&
          it.b.d + gap*2 <= bedW && cx + it.b.d + gap <= bedW) {
        it.o.rot = (it.o.rot + 90) % 360; w = it.b.d; d = it.b.w;
      }
      if (cx + w + gap > bedW && cx > gap) { cx = gap; cy += rowH + gap; rowH = 0; }
      if (w + gap*2 > bedW || cy + d + gap > bedD) fits = false;
      it.o.x = cx + w/2 - bedW/2; it.o.y = cy + d/2 - bedD/2;
      cx += w + gap; maxX = Math.max(maxX, cx - gap); rowH = Math.max(rowH, d);
    }
    if (fits && items.length) {
      const dx = Math.max(0, (bedW - maxX)/2 - gap);
      const dy = Math.max(0, (bedD - (cy + rowH))/2 - gap);
      items.forEach(it => { it.o.x += dx; it.o.y += dy; plateClamp(it.o); });
    }
    setPlateCamera('3d'); draw();
    toast(fits ? 'Sauber angeordnet, alles im Bett.' :
      'Angeordnet, aber es passt nicht komplett – kleiner skalieren oder weniger Objekte.');
  };
  const savePlate = async () => {
    if (!plate.objects.length) throw new Error('Platte ist leer.');
    /* Volle Geometrie aus der Quelldatei, nicht die dezimierte
       Vorschau (max. 4000 Dreiecke) – sonst fehlen Flächen. */
    const all = [];
    for (const o of plate.objects) {
      let full = o.tris;
      if (o.src && DW.stlTris) full = await DW.stlTris(o.src);
      all.push(...transformTris({ ...o, tris: full }));
    }
    return DW.saveToLibrary('Druckplatte.stl',
      genStlText({ tris: all }, 'Druckplatte'));
  };
  $('#plate-save').onclick = async () => { try { toast('Gespeichert: ' + await savePlate()); }
    catch (e) { toast(e.message); } };
  $('#plate-slice').onclick = async () => { try {
      slicerState.model = await savePlate(); view = 'slicer'; render();
    } catch (e) { toast(e.message); } };
  $('#gcode-open').onclick = async () => {
    const f = await DW.pickFile(); if (!f) return;
    const text = await DW.readText(f);
    gcodePreview($('#gcode-box'), text, f.split(/[\\/]/).pop());
  };
  draw();
}
const plateTransformCache = new WeakMap();
function transformTris(o) {
  const bed = plateBed();
  const key = [o.x, o.y, o.rot, o.scale, o.mirror ? 1 : 0,
    bed.bedW, bed.bedD].join('|');
  const hit = plateTransformCache.get(o);
  if (hit && hit.key === key && hit.src === o.tris) return hit.tris;
  const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  for (const t of o.tris) for (const q of t) for (let i=0;i<3;i++) {
    if (q[i]<min[i]) min[i]=q[i]; if (q[i]>max[i]) max[i]=q[i]; }
  const c = min.map((v,i) => (v + max[i]) / 2);
  const rad = o.rot * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
  const s = o.scale / 100;
  const out = o.tris.map(t => t.map(p => {
    let x = (p[0] - c[0]) * s * (o.mirror ? -1 : 1), y = (p[1] - c[1]) * s;
    return [bed.bedW/2 + o.x + x * cos - y * sin,
      bed.bedD/2 + o.y + x * sin + y * cos, (p[2] - min[2]) * s];
  }));
  plateTransformCache.set(o, { key, src: o.tris, tris: out });
  return out;
}
function gcodePreview(box, text, name) {
  const layers = []; let cur = [], z = 0, x = 0, y = 0, type = 'Wand';
  let truncated = false;
  const lines = text.split('\n');
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (layers.length > 4000) { truncated = true; break; }
    const tm = /;TYPE:(.+)/.exec(line); if (tm) type = tm[1].trim();
    if (/^;LAYER_CHANGE|^; layer/.test(line) && cur.length) { layers.push(cur); cur = []; }
    const m = /^G[01]\s+(.*)/.exec(line); if (!m) continue;
    const xm = /X([-\d.]+)/.exec(m[1]), ym = /Y([-\d.]+)/.exec(m[1]),
          zm = /Z([-\d.]+)/.exec(m[1]), em = /E([-\d.]+)/.exec(m[1]);
    const nx = xm ? +xm[1] : x, ny = ym ? +ym[1] : y;
    if (zm) z = +zm[1];
    if (em && (nx !== x || ny !== y) && cur.length < 30000)
      cur.push({ x1:x, y1:y, x2:nx, y2:ny, type });
    x = nx; y = ny;
  }
  if (cur.length) layers.push(cur);
  box.innerHTML = `<h2>G-Code-Vorschau: ${esc(name)}</h2>
    <p class="meta">${layers.length} Schichten · Linienarten farbig · Regler bewegt die Schicht${truncated ? ' · große Datei: Vorschau begrenzt, Datei selbst unverändert' : ''}</p>
    <input type="range" id="gc-layer" min="0" max="${Math.max(0,layers.length-1)}" value="0" style="width:100%">
    <div class="meta" id="gc-info"></div>
    <canvas class="preview" id="gc-canvas" style="height:520px"></canvas>`;
  const colors = { 'Outer wall':'#f97316', 'Inner wall':'#fb923c', 'Sparse infill':'#38bdf8',
    'Internal solid infill':'#2dd4bf', 'Top surface':'#facc15', 'Support':'#a78bfa' };
  const draw = idx => {
    const cv = $('#gc-canvas'), ctx = cv.getContext('2d');
    cv.width = cv.clientWidth * 2; cv.height = 1040;
    ctx.fillStyle = '#08141c'; ctx.fillRect(0,0,cv.width,cv.height);
    const segs = layers[idx] || [];
    const scale = Math.min(cv.width, cv.height) / 270;
    ctx.lineWidth = 2.4;
    for (const s of segs) {
      ctx.strokeStyle = colors[s.type] || '#2dd4bf';
      ctx.beginPath();
      ctx.moveTo(20 + s.x1 * scale, cv.height - 20 - s.y1 * scale);
      ctx.lineTo(20 + s.x2 * scale, cv.height - 20 - s.y2 * scale);
      ctx.stroke();
    }
    $('#gc-info').textContent = `Schicht ${idx+1} von ${layers.length} · ${segs.length} Linien`;
  };
  $('#gc-layer').oninput = e => draw(+e.target.value);
  draw(0);
}


/* Zurück/Escape Desktop: Blatt/Dialog schließt ui-state zuerst,
   hier dann Ansicht-Verlauf, danach Start. Auf Start schließt
   Escape das Fenster nicht. Alt+Links geht ebenfalls zurück. */
window.addEventListener('dw-back', e => {
  if (dwViewStack.length) {
    e.preventDefault();
    dwBackNav = true;
    view = dwViewStack.pop();
    render();
  } else if (view !== 'start') {
    e.preventDefault();
    dwBackNav = true;
    view = 'start';
    render();
  }
});
document.addEventListener('keydown', e => {
  if (e.altKey && e.key === 'ArrowLeft') {
    e.preventDefault();
    if (window.__dwHandleBack) window.__dwHandleBack();
  }
}, true);
