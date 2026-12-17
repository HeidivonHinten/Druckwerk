'use strict';
/* Drucker-Ansicht v1.5: Anycubic Cloud + LAN mit Senden und Steuerung.
   Ablauf strikt getrennt: 1) G-Code per LAN hochladen, 2) Druckstart
   nur nach eigener Sicherheitsbestätigung. Pause/Fortsetzen/Abbrechen
   jeweils mit Bestätigungsdialog. Kein automatischer Start.
   Cloud: Die inoffizielle Anycubic-API verlangt ein eingebettetes
   App-Secret von Anycubic in jeder App, die sie nutzt. Das bauen wir
   nicht ein (fremdes Secret, Konto-Risiko). Stattdessen öffnet die App
   die offizielle Anycubic-Cloud-Seite, in der Nutzer sich selbst
   anmeldet. LAN-Status kommt direkt vom Drucker im Heimnetz. */

const PRINTERS = [
  { key: 's1', name: 'Kobra S1 Combo', note: 'ACE 2 Pro · Bauraum 250 × 250 × 250 mm' },
  { key: 'k3v2', name: 'Kobra 3 V2', note: 'Bauraum 255 × 255 × 260 mm' }
];
let printerTimer = null;
const printerState = {
  lan: {}               // key -> {status, error, updatedAt, loading}
};

function printerSettings() {
  return Object.assign(
    { s1: { mode: 'cloud', ip: '' }, k3v2: { mode: 'cloud', ip: '' } },
    store.get('printerSettings', {}));
}
function savePrinterSettings(settings) {
  store.set('printerSettings', settings);
}
function fmtTemp(v) {
  return (v === null || v === undefined || isNaN(v)) ? '–' : Math.round(v) + ' °C';
}
function fmtRemaining(sec) {
  if (!sec || sec <= 0) return '';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h > 0 ? 'noch ca. ' + h + ' Std. ' + m + ' Min.'
               : 'noch ca. ' + m + ' Min.';
}
function fmtClock(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return 'Stand: ' + d.toLocaleTimeString('de-DE',
    { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' Uhr';
}

function fmtEtaClock(ts) {
  if (!ts) return '';
  var d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  var today = new Date();
  var sameDay = d.getDate() === today.getDate() &&
    d.getMonth() === today.getMonth() &&
    d.getFullYear() === today.getFullYear();
  var clock = d.toLocaleTimeString('de-DE',
    { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
  return sameDay ? clock
    : d.toLocaleDateString('de-DE',
        { weekday: 'short', day: '2-digit', month: '2-digit' }) +
      ' ' + clock;
}
function fmtUpdatedAt(ts, autoSec) {
  if (!ts) return '';
  var d = new Date(ts);
  return 'aktualisiert ' + d.toLocaleTimeString('de-DE',
    { hour: '2-digit', minute: '2-digit', second: '2-digit' }) +
    ' Uhr' + (autoSec ? ' · automatisch alle ' + autoSec + ' Sek.' : '');
}

function aceHtml(slots, activeSlot) {
  if (!slots || !slots.length) return '';
  const chips = slots.map(s => {
    const active = !!s.active ||
      (activeSlot && String(s.slot) === String(activeSlot));
    const color = s.color && /^#[0-9a-fA-F]{6}$/.test(s.color)
      ? '<span class="ace-color" style="background:' + s.color + '"></span>' : '';
    const label = esc(s.label || ('Slot ' + s.slot)) +
      (s.material ? ' · ' + esc(s.material) : '') +
      (s.remaining !== null && s.remaining !== undefined && s.remaining !== ''
        ? ' · ' + esc(String(s.remaining).replace('.', ',')) + ' %' : '') +
      (active ? ' · aktiv' : '');
    return '<span class="ace-slot' + (active ? ' active' : '') + '">' +
      color + label + '</span>';
  }).join('');
  return '<div class="ace-row" aria-label="ACE-Belegung">' + chips + '</div>';
}

/* Einheitliches Status-Objekt von der Android-Seite bzw. aus ha.js:
   {online, state, stateLabel, progress, nozzle, nozzleTarget, bed,
    bedTarget, chamber, chamberTarget, layer, totalLayers,
    remainingSec, etaTs, fileName, fan, fanUnit, speed, speedUnit,
    flow, flowUnit, source:'ha'|'lan', aceActiveSlot,
    aceSlots:[{slot,material,color,remaining,active}]}
   Fehlende HA-Werte werden ehrlich als „liefert Home Assistant
   nicht“ gezeigt statt erfunden. */
function printerStatusHtml(status, error, updatedAt, loading) {
  if (loading) return '<p class="small-note">Verbinde …</p>';
  if (error) return '<p class="status-error">' + esc(error) + '</p>';
  if (!status) {
    return '<p class="small-note">Noch keine Daten. Tippe auf „Aktualisieren“.</p>';
  }
  const dotClass = !status.online ? 'off'
    : (status.state === 'printing' || status.state === 'paused') ? 'busy' : 'on';
  let html = '<p style="margin:10px 0 0"><span class="status-dot ' + dotClass +
    '"></span><strong>' + esc(status.stateLabel ||
      (status.online ? 'Online' : 'Offline')) + '</strong>' +
    ' <span class="meta">· ' + (status.online ? 'online' : 'offline') +
    (status.rawState && status.rawState !== status.stateLabel
      ? ' · HA meldet: ' + esc(status.rawState) : '') + '</span>';
  if (status.fileName) html += '<br><span class="meta">Datei: ' +
    esc(status.fileName) + '</span>';
  else if (status.source === 'ha' &&
      (status.state === 'printing' || status.state === 'paused')) {
    html += '<br><span class="meta">Dateiname: liefert Home ' +
      'Assistant nicht</span>';
  }
  html += '</p>';
  /* Kein Fortschritt bei unbekannt/offline/leer/bereit: eine
     alte Zahl (z. B. 100 %) wäre irreführend. */
  const showProgress = status.progress !== null &&
    status.progress !== undefined && status.online &&
    ['printing', 'paused', 'finished', 'failed']
      .indexOf(status.state) >= 0;
  if (showProgress) {
    const pct = Math.max(0, Math.min(100, Math.round(status.progress)));
    html += '<div class="progress-line"><div style="width:' + pct + '%"></div></div>' +
      '<div class="meta">' + pct + ' %' +
      (status.layer ? ' · Schicht ' + status.layer +
        (status.totalLayers ? ' von ' + status.totalLayers : '') : '') +
      (fmtRemaining(status.remainingSec)
        ? ' · ' + fmtRemaining(status.remainingSec) : '') +
      (status.etaTs && fmtEtaClock(status.etaTs)
        ? ' · fertig ca. ' + fmtEtaClock(status.etaTs) : '') +
      '</div>';
  } else if (status.source === 'ha' && status.online &&
      (status.state === 'printing' || status.state === 'paused')) {
    html += '<div class="meta">Fortschritt/Schicht/Restzeit: ' +
      'liefert Home Assistant nicht</div>';
  }
  if ((status.state === 'printing' || status.state === 'paused') &&
      status.source === 'ha') {
    const missing = [];
    if (!status.layer) missing.push('Schicht');
    if (!status.remainingSec && !status.etaTs) missing.push('Restzeit/Ende');
    if (missing.length && showProgress) {
      html += '<div class="meta">' + missing.join(' + ') +
        ': liefert Home Assistant nicht</div>';
    }
  }
  const tempCell = (value, target, label) =>
    '<div class="temp-cell"><div class="tv">' + fmtTemp(value) + '</div>' +
    '<div class="tl">' + label +
    (target ? ' / Ziel ' + fmtTemp(target)
      : status.source === 'ha' ? ' · Ziel liefert HA nicht' : '') +
    '</div></div>';
  const offline = status.state === 'offline' || !status.online;
  html += '<div class="temp-grid">' +
    tempCell(offline ? null : status.nozzle,
      offline ? null : status.nozzleTarget, 'Düse') +
    tempCell(offline ? null : status.bed,
      offline ? null : status.bedTarget, 'Bett') +
    tempCell(offline ? null : status.chamber,
      offline ? null : status.chamberTarget, 'Kammer') + '</div>';
  const extra = [];
  const extraCell = (label, value, unit) => {
    if (value === null || value === undefined || value === '') {
      if (status.source === 'ha') {
        extra.push('<div class="temp-cell"><div class="tv">–</div>' +
          '<div class="tl">' + label +
          ': liefert HA nicht</div></div>');
      }
      return;
    }
    extra.push('<div class="temp-cell"><div class="tv">' +
      esc(String(value).replace('.', ',')) +
      (unit ? ' ' + esc(unit) : '') + '</div>' +
      '<div class="tl">' + label + '</div></div>');
  };
  extraCell('Lüfter', status.fan, status.fanUnit || '%');
  extraCell('Geschwindigkeit', status.speed, status.speedUnit || '%');
  extraCell('Flow', status.flow, status.flowUnit || '%');
  if (extra.length) {
    html += '<div class="temp-grid">' + extra.join('') + '</div>';
  }
  html += aceHtml(status.aceSlots, status.aceActiveSlot);
  if (updatedAt) {
    html += '<div class="updated">' +
      fmtUpdatedAt(updatedAt, status.autoRefreshSec || 0) + '</div>';
  }
  return html;
}

function renderPrinters(section) {
  const settings = printerSettings();
  let html = '<header class="top" id="printer-status"><div class="eyebrow">Drucker · v2.10.16</div>' +
    '<h1>Drucker</h1>' +
    '<div class="sub">Status deiner Drucker über Anycubic Cloud oder lokal ' +
    'im Heimnetz (LAN). Per LAN kannst du auch G-Code senden und den ' +
    'Druck steuern – Start, Pause und Abbruch immer nur nach deiner ' +
    'Bestätigung. Geht alles auch ohne Home Assistant.</div></header>';

  html += printPathSectionHtml();

  html += '<section class="printer-card"><h2>So funktioniert der Modus</h2>' +
    '<p class="small-note">Jeder Drucker läuft entweder über die ' +
    '<strong>Cloud</strong> (auch von unterwegs, dafür muss er im ' +
    'Anycubic-Konto sein) oder im <strong>LAN-Modus</strong> (nur zuhause ' +
    'im selben WLAN, dafür ohne Konto). Beides gleichzeitig geht am ' +
    'Drucker nicht: Schaltest du den LAN-Modus am Drucker ein, sind ' +
    'Cloud, Handy-App und KI-Fehlererkennung für ihn aus – und umgekehrt. ' +
    'Stelle unten pro Drucker ein, welcher Modus gerade aktiv ist.</p>' +
    '<p class="small-note"><strong>Achtung beim Umschalten:</strong> ' +
    'Der LAN-Modus entfernt den Drucker aus deinem Anycubic-Konto – ' +
    'und damit auch aus <strong>Home Assistant</strong>, solange er ' +
    'im LAN-Modus läuft. Schaltest du ihn wieder aus, ist der Drucker ' +
    'nicht automatisch zurück im Konto – du musst ihn dann neu ' +
    'koppeln. LAN ist deshalb die Alternative für zuhause ohne Cloud, ' +
    'nicht der Standardweg. Schalte nur um, wenn du es wirklich ' +
    'willst.</p></section>';

  // Cloud-Einrichtung: offizielle Seite, kein eingebettetes App-Secret
  html += '<section class="printer-card"><h2>☁ Anycubic Cloud (empfohlen)</h2>' +
    '<p class="small-note">Für direkten Cloud-Status in dieser App ' +
    'müsste ein geheimes Anycubic-App-Passwort in die App eingebaut ' +
    'werden – das machen wir nicht, das wäre ein fremdes Secret und ' +
    'könnte dein Konto gefährden. Stattdessen öffnest du hier die ' +
    'offizielle Anycubic-Cloud-Seite und meldest dich dort selbst an: ' +
    'Dort siehst du deine Cloud-Drucker mit Status und Fortschritt. ' +
    'In dieser App zeigt der LAN-Modus den Status direkt vom Drucker.</p>' +
    '<p class="small-note">Zum Drucken: Nach dem Slicen auf ' +
    '<strong>„Über Cloud drucken“</strong> tippen – die App stellt ' +
    'die G-Code-Datei bereit, du lädst sie in der Anycubic-App hoch ' +
    '(Me → Management → Cloud Space → Printable → +) und startest ' +
    'dort. So bleibt der Drucker in deinem Anycubic-Konto und in ' +
    'Home Assistant.</p>' +
    '<div class="actions"><button class="btn primary" id="cloud-open">' +
    'Anycubic Cloud öffnen</button></div>' +
    '<p class="small-note">Kein Token nötig und nichts zu speichern: ' +
    'Die Anmeldung bleibt im Browser bzw. auf der Anycubic-Seite.</p></section>';

  html += '<div id="printer-anycubic">';
  // Drucker-Karten
  PRINTERS.forEach(printer => {
    const cfg = settings[printer.key] || { mode: 'cloud', ip: '' };
    const mode = cfg.mode === 'lan' ? 'lan' : 'cloud';
    let status = null, error = null, updatedAt = null, loading = false;
    if (mode === 'cloud') {
      error = 'Cloud-Status siehst du auf der offiziellen Anycubic-' +
        'Cloud-Seite (Knopf oben). Für Status direkt hier in der App ' +
        'oben auf „LAN (zuhause)“ umstellen und am Drucker den ' +
        'LAN-Modus einschalten.';
    } else {
      const lan = printerState.lan[printer.key];
      if (lan) {
        status = lan.status; error = lan.error;
        updatedAt = lan.updatedAt; loading = !!lan.loading;
      }
    }
    html += '<section class="printer-card" data-printer-card="' + printer.key + '">' +
      '<h2>' + esc(printer.name) + '</h2>' +
      '<div class="meta">' + esc(printer.note) + '</div>' +
      '<div class="mode-toggle" role="group" aria-label="Verbindungsmodus">' +
      '<button data-mode-for="' + printer.key + '" data-mode="cloud" class="' +
      (mode === 'cloud' ? 'active' : '') + '">☁ Cloud</button>' +
      '<button data-mode-for="' + printer.key + '" data-mode="lan" class="' +
      (mode === 'lan' ? 'active' : '') + '">⌂ LAN (zuhause)</button></div>';
    if (mode === 'lan') {
      html += '<div class="field"><label for="ip-' + printer.key + '">IP-Adresse im Heimnetz</label>' +
        '<input type="text" id="ip-' + printer.key + '" data-ip-for="' +
        printer.key + '" inputmode="decimal" ' +
        'autocomplete="off" placeholder="z. B. 192.168.1.10" value="' + esc(cfg.ip || '') + '"></div>' +
        '<p class="small-note">Am Drucker zuerst den LAN-Modus einschalten ' +
        '(Einstellungen → Netzwerk). Die IP steht dort in der WLAN-Anzeige. ' +
        'Tipp: Im Router eine feste IP für den Drucker vergeben, dann ' +
        'ändert sie sich nicht. Der Drucker lässt nur eine ' +
        'LAN-Verbindung zur Zeit zu: Ist Anycubic Slicer Next mit dem ' +
        'Drucker verbunden, dort die Geräteseite schließen.</p>';
    }
    html += '<div id="status-' + printer.key + '">' +
      printerStatusHtml(status, error, updatedAt, loading) + '</div>';
    if (mode === 'lan') html += controlButtonsHtml(printer.key, status);
    html += '<div class="actions"><button class="btn" data-refresh="' + printer.key +
      '">Aktualisieren</button></div></section>';
  });

  html += '</div>';
  /* Etappe C: Home-Assistant-Brücke (Status/Steuerung ohne LAN).
     Ohne HA-Wahl/-Einrichtung eingeklappt: kein Nerven ohne HA. */
  if (typeof haPrintersSectionHtml === 'function') {
    if (haSectionExpanded()) {
      html += '<div id="printer-homeassistant">' + haPrintersSectionHtml() + '</div>';
    } else {
      html += '<details class="printer-card" id="printer-homeassistant"><summary>' +
        '<strong>Home Assistant (optional)</strong></summary>' +
        '<p class="small-note">Nicht eingerichtet und nicht ' +
        'als Weg gewählt – die App geht komplett ohne. Wenn du ' +
        'Home Assistant nutzt, oben bei „Wie druckst du?“ ' +
        'auswählen oder hier einrichten.</p>' +
        haPrintersSectionHtml() + '</details>';
    }
  }

  html += gcodeUniversalHtml();

  html += '<p class="local-note">Steuerung nur per LAN und nur nach Bestätigung · Cloud über die offizielle Seite · G-Code geht immer</p>' +
    bottomNav('printers');
  app.innerHTML = html;
  bindCommon();
  bindPrinters(settings);
  bindPrintPath();
  if (typeof bindHaPrinters === 'function' && haSectionExpanded()) {
    bindHaPrinters();
  }
  if (section && typeof scrollToMenuSection === 'function') {
    const ids = { status: 'printer-status',
      anycubic: 'printer-anycubic',
      homeassistant: 'printer-homeassistant' };
    if (ids[section]) scrollToMenuSection(ids[section]);
  }
}

function refreshLan(key) {
  if (!window.Android || !Android.lanRefresh) return;
  const settings = printerSettings();
  const ip = ((settings[key] || {}).ip || '').trim();
  const el = document.getElementById('status-' + key);
  if (!ip) {
    if (el) el.innerHTML = printerStatusHtml(null,
      'Bitte zuerst die IP-Adresse des Druckers eintragen.', null, false);
    return;
  }
  printerState.lan[key] = { loading: true };
  if (el) el.innerHTML = printerStatusHtml(null, null, null, true);
  Android.lanRefresh(key, ip);
}
function refreshAllPrinters() {
  const settings = printerSettings();
  PRINTERS.forEach(printer => {
    const cfg = settings[printer.key] || {};
    if (cfg.mode === 'lan') refreshLan(printer.key);
  });
  /* Etappe C: HA-Status gleich mit aktualisieren (nur lesend). */
  if (typeof haRefreshStatus === 'function' &&
      typeof haConfigured === 'function' && haConfigured()) {
    haRefreshStatus(true);
  }
}

window.__lanStatus = function (key, json) {
  try {
    const data = JSON.parse(json);
    printerState.lan[key] = {
      status: data.status || null,
      error: data.error || null,
      updatedAt: Date.now(),
      loading: false
    };
  } catch (e) {
    printerState.lan[key] = { status: null,
      error: 'Die Antwort des Druckers konnte nicht gelesen werden.',
      updatedAt: Date.now(), loading: false };
  }
  // Nicht neu zeichnen, während Nutzer gerade eine IP eintippt.
  const active = typeof document !== 'undefined' && document.activeElement;
  const typingIp = active && active.getAttribute &&
    active.getAttribute('data-ip-for');
  if (!typingIp && (location.hash || '').indexOf('#/printers') === 0) {
    renderPrinters();
  }
  /* Etappe B: ACE-Info auf Slicer-/Platten-Seite aktualisieren */
  if (typeof onAceStatusUpdated === 'function') onAceStatusUpdated();
  /* Etappe C: Statuswechsel für Meldungen/Verlauf beobachten */
  if (typeof haOnLanStatus === 'function') {
    haOnLanStatus(key, printerState.lan[key].status);
  }
};

function bindPrinters(settings) {
  app.querySelectorAll('[data-mode-for]').forEach(el => {
    el.addEventListener('click', () => {
      const key = el.getAttribute('data-mode-for');
      const current = printerSettings();
      current[key] = Object.assign({}, current[key],
        { mode: el.getAttribute('data-mode') });
      savePrinterSettings(current);
      renderPrinters();
      refreshAllPrinters();
    });
  });
  app.querySelectorAll('[data-control]').forEach(el => {
    el.addEventListener('click', () => {
      askControl(el.getAttribute('data-printer'),
        el.getAttribute('data-control'));
    });
  });
  app.querySelectorAll('[data-refresh]').forEach(el => {
    el.addEventListener('click', () => {
      const key = el.getAttribute('data-refresh');
      const current = printerSettings();
      if ((current[key] || {}).mode === 'lan') refreshLan(key);
      else renderPrinters();
    });
  });
  PRINTERS.forEach(printer => {
    const input = document.getElementById('ip-' + printer.key);
    if (input && input.addEventListener) {
      input.addEventListener('change', () => {
        const current = printerSettings();
        current[printer.key] = Object.assign({}, current[printer.key],
          { ip: input.value.trim() });
        savePrinterSettings(current);
      });
    }
  });
  const cloudOpen = document.getElementById('cloud-open');
  if (cloudOpen && cloudOpen.addEventListener) {
    cloudOpen.addEventListener('click', () => {
      if (window.Android && Android.openAnycubicCloud) {
        Android.openAnycubicCloud();
      }
    });
  }
  // LAN alle 30 s; Home Assistant aktualisiert ha.js alle 15 s
  // (nur bei offener Drucker-/HA-Ansicht, kein Dauerfeuer).
  if (printerTimer) { clearInterval(printerTimer); printerTimer = null; }
  if (typeof setInterval === 'function') {
    printerTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if ((location.hash || '').indexOf('#/printers') === 0) {
        const current = printerSettings();
        PRINTERS.forEach(printer => {
          if ((current[printer.key] || {}).mode === 'lan') {
            refreshLan(printer.key);
          }
        });
      }
    }, 30000);
  }
  if (typeof haSyncAutoRefresh === 'function') haSyncAutoRefresh();
}

/* ---------- Steuerung + Senden (Etappe 4) ---------- */
const ACTIVE_STATES = ['printing', 'paused', 'preheating', 'leveling',
  'preparing', 'busy'];

function controlButtonsHtml(key, status) {
  if (!status || !status.online) return '';
  const state = status.state || 'idle';
  let buttons = '';
  if (state === 'printing' || state === 'preheating' ||
      state === 'leveling' || state === 'preparing') {
    buttons += '<button class="btn" data-control="pause" data-printer="' +
      key + '">⏸ Pause</button>';
  }
  if (state === 'paused') {
    buttons += '<button class="btn primary" data-control="resume" ' +
      'data-printer="' + key + '">▶ Fortsetzen</button>';
  }
  if (ACTIVE_STATES.indexOf(state) >= 0) {
    buttons += '<button class="btn danger" data-control="stop" ' +
      'data-printer="' + key + '">⏹ Abbrechen</button>';
  }
  if (!buttons) return '';
  return '<div class="actions">' + buttons + '</div>';
}

/* Bestätigungsdialog als eigenes Fenster (WebView-confirm ist nicht
   verlässlich). Nichts läuft ohne ausdrückliches Antippen. */
function showConfirm(opts) {
  closeConfirm();
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.id = 'confirm-modal';
  backdrop.innerHTML = '<div class="modal-card" role="dialog" ' +
    'aria-modal="true"><h2>' + esc(opts.title) + '</h2>' + opts.bodyHtml +
    '<div class="actions"><button class="btn" id="confirm-no">' +
    esc(opts.cancelLabel || 'Abbrechen') + '</button>' +
    '<button class="btn ' + (opts.danger ? 'danger' : 'primary') +
    '" id="confirm-yes">' + esc(opts.confirmLabel) + '</button></div></div>';
  document.body.appendChild(backdrop);
  document.getElementById('confirm-no').addEventListener('click', closeConfirm);
  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) closeConfirm();
  });
  document.getElementById('confirm-yes').addEventListener('click', () => {
    closeConfirm();
    if (opts.onConfirm) opts.onConfirm();
  });
}
function closeConfirm() {
  const el = document.getElementById('confirm-modal');
  if (el && el.parentNode) el.parentNode.removeChild(el);
}
function showInfo(title, bodyHtml) {
  showConfirm({ title: title, bodyHtml: bodyHtml,
    confirmLabel: 'Verstanden', cancelLabel: 'Schließen' });
}

const CONTROL_TEXTS = {
  pause: { title: 'Druck pausieren?', label: 'Ja, pausieren',
    body: 'Der Drucker hält an und fährt den Kopf zur Seite. ' +
      'Danach kannst du hier wieder fortsetzen.' },
  resume: { title: 'Druck fortsetzen?', label: 'Ja, fortsetzen',
    body: 'Der Drucker heizt wieder auf und druckt weiter. ' +
      'Schau kurz hin, ob am Bett alles in Ordnung ist.' },
  stop: { title: 'Druck wirklich abbrechen?', label: 'Ja, abbrechen',
    body: '<span class="warn">Der laufende Druck wird endgültig ' +
      'abgebrochen und kann nicht fortgesetzt werden.</span> ' +
      'Das Teil auf dem Bett ist dann Ausschuss.' }
};

/* Druck-Verlauf (Etappe A): Einträge nur für das, was die App
   wirklich weiß. Cloud-Start sieht sie nicht -> 'unbekannt'. */
let pendingControl = null; /* {key, action} */
let pendingStart = false;
function logHistory(entry) {
  if (typeof DruckVerlauf !== 'undefined') return DruckVerlauf.add(entry);
  return null;
}
function deductButtonHtml(gcode, sliceCfg) {
  if (!gcode || !gcode.filament_g) return '';
  return '<div class="actions"><button class="btn" id="deduct-after-print">' +
    'Filament abziehen (' +
    Number(gcode.filament_g).toFixed(1).replace('.', ',') +
    ' g vorgeschlagen)</button></div>';
}
function bindDeductButton(gcode, sliceCfg, historyId) {
  const btn = document.getElementById('deduct-after-print');
  if (btn) btn.addEventListener('click', () => {
    if (typeof showFilamentDeduct === 'function') {
      showFilamentDeduct(gcode.filament_g, gcode.gcodeName,
        sliceCfg ? sliceCfg.material : '', historyId || null);
    }
  });
}

function askControl(key, action) {
  const printer = PRINTERS.find(p => p.key === key);
  const settings = printerSettings();
  const cfg = settings[key] || {};
  const text = CONTROL_TEXTS[action];
  if (!printer || !text) return;
  if (cfg.mode !== 'lan' || !(cfg.ip || '').trim()) {
    showInfo('LAN nötig', '<p>Steuern geht nur per LAN. Stelle den ' +
      esc(printer.name) + ' oben auf „LAN (zuhause)“ und trage seine ' +
      'IP-Adresse ein.</p>');
    return;
  }
  showConfirm({
    title: text.title,
    bodyHtml: '<p><strong>' + esc(printer.name) + '</strong> (' +
      esc(cfg.ip.trim()) + ')</p><p>' + text.body + '</p>',
    confirmLabel: text.label,
    danger: action === 'stop',
    onConfirm: () => {
      pendingControl = { key: key, action: action };
      if (window.Android && Android.lanControl) {
        Android.lanControl(key, cfg.ip.trim(), action);
      }
    }
  });
}

window.__lanCommandDone = function (key, json) {
  let data = {};
  try { data = JSON.parse(json); } catch (e) { /* unten behandelt */ }
  const wasStart = pendingStart;
  const control = pendingControl;
  pendingStart = false;
  pendingControl = null;
  if (wasStart && sendState) {
    const entry = logHistory({
      type: 'lan-start', fileName: sendState.uploadedName ||
        sendState.gcode.gcodeName,
      printer: sendState.printerName,
      material: sendState.cfg.material,
      estTimeSec: sendState.gcode.print_time_s,
      filamentG: sendState.gcode.filament_g,
      result: data.error ? 'fehler' : 'gestartet', source: 'lan',
      note: data.error ? String(data.error).slice(0, 200) : ''
    });
    if (!data.error) sendState.startHistoryId = entry && entry.id;
    if (!data.error && entry && typeof setActivePrint === 'function') {
      /* Etappe C: laufenden LAN-Druck für Meldungen merken */
      setActivePrint(key, { historyId: entry.id,
        fileName: sendState.uploadedName || sendState.gcode.gcodeName,
        source: 'lan', startedAt: Date.now() });
    }
  } else if (control) {
    const resultByAction = { pause: 'pausiert', resume: 'fortgesetzt',
      stop: 'abgebrochen' };
    logHistory({
      type: 'lan-control', fileName: '',
      printer: printerNameFor(key), material: '',
      result: data.error ? 'fehler'
        : (resultByAction[control.action] || 'unbekannt'),
      source: 'lan',
      note: data.error ? String(data.error).slice(0, 200) : ''
    });
  }
  if (data.error) {
    showInfo('Hat nicht geklappt', '<p>' + esc(data.error) + '</p>');
    if (sendState) {
      setSendHtml('<div class="send-status error">' +
        esc(data.error) + '</div>');
    }
  } else if (data.message) {
    showInfo('Drucker', '<p>' + esc(data.message) + '</p>');
    if (sendState && sendState.uploadedName) {
      setSendHtml('<div class="send-status ok">' +
        esc(data.message) + '</div>' +
        '<div class="actions"><button class="btn" id="goto-printers">' +
        'Zum Drucker-Tab (Status/Pause/Abbrechen)</button></div>' +
        deductButtonHtml(sendState.gcode, sendState.cfg));
      const go = document.getElementById('goto-printers');
      if (go) go.addEventListener('click', () => {
        location.hash = '#/printers';
      });
      bindDeductButton(sendState.gcode, sendState.cfg,
        sendState.startHistoryId);
    }
  }
  if ((location.hash || '').indexOf('#/printers') === 0) {
    setTimeout(() => refreshLan(key), 1200);
  }
};

/* ----- G-Code senden: erst hochladen, dann getrennt starten ----- */
let sendState = null; // {gcode, cfg, printer, uploadedName}

function printerNameFor(key) {
  const p = PRINTERS.find(x => x.key === key);
  if (p) return p.name;
  if (key === 'i3') return 'i3 Mega S';
  return key;
}

/* Prüft vor dem Senden, ob Ziel und Modus stimmen. Liefert einen
   deutschen Hinweis oder null, wenn alles passt. */
function sendTargetProblem(sliceCfg, settings) {
  if (!sliceCfg || sliceCfg.printer === 'i3') {
    return 'Der i3 Mega S hat kein Netzwerk. Für ihn den G-Code über ' +
      '„G-Code teilen / speichern“ auf SD-Karte oder USB kopieren.';
  }
  const cfg = settings[sliceCfg.printer] || {};
  if (cfg.mode !== 'lan') {
    return 'Gesendet wird per LAN. Stelle den ' +
      printerNameFor(sliceCfg.printer) + ' im Drucker-Tab auf ' +
      '„LAN (zuhause)“ und schalte am Drucker den LAN-Modus ein ' +
      '(Einstellungen → Netzwerk). Achtung: Das entfernt den Drucker ' +
      'aus deinem Anycubic-Konto und aus Home Assistant, ' +
      'Neu-Kopplung danach nötig. Für den Cloud-Weg stattdessen ' +
      '„Über Cloud drucken“ nehmen.';
  }
  if (!(cfg.ip || '').trim()) {
    return 'Für den ' + printerNameFor(sliceCfg.printer) +
      ' fehlt noch die IP-Adresse. Trage sie im Drucker-Tab ein ' +
      '(sie steht am Drucker in der WLAN-Anzeige).';
  }
  return null;
}

/* EINE klare Bestaetigung statt vieler Haken (Nutzer, 2.10.15):
   Bett frei, richtiger Drucker, Filament passt, erste Schicht
   beobachten – ein Knopf „Druck starten“ bestaetigt alles.
   Keine Checkboxen, keine Blockade. */
function startConfirmationHtml(printerName, ip, fileName, material, aceSlot, sliceCfg) {
  const slotText = aceSlot === 'extern'
    ? 'externe Spule (kein ACE-Slot)'
    : 'ACE-Slot ' + aceSlot;
  return '<p>Datei <strong>' + esc(fileName) + '</strong> ist bereit. ' +
    'Mit <strong>„Druck starten“</strong> bestätigst du:</p>' +
    '<ul class="check">' +
    '<li><strong>Bett frei und sauber</strong> – kein altes Teil, ' +
    'keine Werkzeuge darauf.</li>' +
    '<li><strong>Richtiger Drucker:</strong> ' +
    esc(printerName) + ' (' + esc(ip) + ')</li>' +
    '<li><strong>Filament passt:</strong> gesliced für ' +
    esc(material) + ', ' + esc(slotText) + ' – genau das ist geladen.</li>' +
    (sliceCfg && typeof aceAssignmentText === 'function' &&
     aceAssignmentText(sliceCfg)
      ? '<li>Objekt-Farben (Zuordnung): <strong>' +
        esc(aceAssignmentText(sliceCfg)) + '</strong>. Gedruckt wird ' +
        'in einem Material mit dem Slot des ersten Objekts – kein ' +
        'automatischer Farbwechsel.</li>' : '') +
    '<li><strong>Erste Schicht beobachten</strong> – nicht starten ' +
    'und gleich weggehen.</li></ul>' +
    '<p class="warn">Der Drucker heizt sofort auf und fährt los.</p>';
}

function startSendFlow(gcode, sliceCfg) {
  const settings = printerSettings();
  const problem = sendTargetProblem(sliceCfg, settings);
  if (problem) {
    showConfirm({
      title: 'An Drucker senden',
      bodyHtml: '<p>' + esc(problem) + '</p>',
      confirmLabel: 'Zum Drucker-Tab',
      cancelLabel: 'Schließen',
      onConfirm: () => { location.hash = '#/printers'; }
    });
    return;
  }
  const cfg = settings[sliceCfg.printer];
  const printerName = printerNameFor(sliceCfg.printer);
  sendState = { gcode: gcode, cfg: sliceCfg, ip: cfg.ip.trim(),
    printerName: printerName, uploadedName: null };
  const slotText = sliceCfg.aceSlot === 'extern'
    ? 'externe Spule' : 'ACE-Slot ' + sliceCfg.aceSlot;
  showConfirm({
    title: 'An Drucker senden?',
    bodyHtml: '<p><strong>' + esc(gcode.gcodeName) + '</strong> wird ' +
      'per LAN an den <strong>' + esc(printerName) + '</strong> (' +
      esc(cfg.ip.trim()) + ') hochgeladen.</p>' +
      '<p>Gesliced für ' + esc(sliceCfg.material) + ', ' +
      esc(slotText) + '. Der Druck startet dabei <strong>nicht</strong> ' +
      'automatisch – dafür kommt danach eine eigene Start-Bestätigung.</p>' +
      '<p>Drucker muss an sein, im selben WLAN und im LAN-Modus. ' +
      'Läuft schon ein Druck, wird nichts gesendet.</p>' +
      '<p class="warn">Achtung: Im LAN-Modus ist der Drucker aus ' +
      'deinem Anycubic-Konto und aus Home Assistant raus, bis du ihn ' +
      'neu koppelst. Wenn du das nicht willst, nimm „Über Cloud ' +
      'drucken“.</p>',
    confirmLabel: 'Ja, hochladen',
    onConfirm: beginUpload
  });
}

function sendBox() { return document.getElementById('send-box'); }
function setSendHtml(html) {
  const box = sendBox();
  if (box) box.innerHTML = html;
}

function beginUpload() {
  if (!sendState || !window.Android || !Android.lanUpload) return;
  setSendHtml('<div class="progress-wrap on"><div class="progress-bar">' +
    '<div class="progress-fill" id="upload-fill"></div></div>' +
    '<div class="progress-text" id="upload-text">Verbinde mit ' +
    esc(sendState.printerName) + ' …</div></div>' +
    '<div class="actions"><button class="btn" id="upload-cancel">' +
    'Upload abbrechen</button></div>');
  const cancel = document.getElementById('upload-cancel');
  if (cancel) cancel.addEventListener('click', () => {
    if (window.Android && Android.lanCancelUpload) Android.lanCancelUpload();
  });
  Android.lanUpload(sendState.cfg.printer, sendState.ip,
    sendState.gcode.gcodePath, sendState.gcode.gcodeName);
}

window.__lanUploadProgress = function (percent, text) {
  const fill = document.getElementById('upload-fill');
  const label = document.getElementById('upload-text');
  if (fill) fill.style.width = percent + '%';
  if (label) label.textContent = percent + ' % · ' + text;
};

window.__lanUploadDone = function (json) {
  let data = {};
  try { data = JSON.parse(json); } catch (e) { /* unten behandelt */ }
  if (sendState) {
    logHistory({
      type: 'lan-upload',
      fileName: data.fileName || sendState.gcode.gcodeName,
      printer: sendState.printerName,
      material: sendState.cfg.material,
      estTimeSec: sendState.gcode.print_time_s,
      filamentG: sendState.gcode.filament_g,
      result: data.error ? 'fehler' : 'gesendet', source: 'lan',
      note: data.error ? String(data.error).slice(0, 200) : ''
    });
  }
  if (data.error || !sendState) {
    setSendHtml('<div class="send-status error">' +
      esc(data.error || 'Upload hat nicht geklappt.') + '</div>' +
      '<div class="actions"><button class="btn" id="send-retry">' +
      'Nochmal versuchen</button></div>');
    const retry = document.getElementById('send-retry');
    if (retry && sendState) {
      retry.addEventListener('click', () =>
        startSendFlow(sendState.gcode, sendState.cfg));
    }
    return;
  }
  sendState.uploadedName = data.fileName || sendState.gcode.gcodeName;
  setSendHtml('<div class="send-status ok">✓ Datei ist auf dem ' +
    esc(sendState.printerName) + ': ' + esc(sendState.uploadedName) +
    '</div><p class="form-note">Noch nichts gestartet. Prüfe Bett ' +
    'und Filament, dann hier starten:</p>' +
    '<div class="actions"><button class="btn primary" id="start-print">' +
    '▶ Druck starten …</button></div>');
  const start = document.getElementById('start-print');
  if (start) start.addEventListener('click', askStartPrint);
};

function askStartPrint() {
  if (!sendState || !sendState.uploadedName) return;
  showConfirm({
    title: 'Druck starten?',
    bodyHtml: startConfirmationHtml(sendState.printerName, sendState.ip,
      sendState.uploadedName, sendState.cfg.material,
      sendState.cfg.aceSlot, sendState.cfg),
    confirmLabel: 'Druck starten',
    cancelLabel: 'Noch nicht',
    onConfirm: () => {
      pendingStart = true;
      setSendHtml('<div class="send-status">Start wird an den ' +
        esc(sendState.printerName) + ' gesendet …</div>');
      if (window.Android && Android.lanStartPrint) {
        Android.lanStartPrint(sendState.cfg.printer, sendState.ip,
          sendState.uploadedName, String(sendState.cfg.aceSlot),
          sendState.cfg.material);
      }
    }
  });
}

/* ----- Über Cloud drucken (empfohlener Weg) -----
   Kein Anycubic-Secret in der App, keine Zugangsdaten gespeichert:
   Die App stellt die G-Code-Datei bereit, Nutzer lädt sie auf der
   offiziellen Anycubic-Cloud-Seite selbst hoch und startet dort.
   So bleibt der Drucker im Konto und in Home Assistant. */
function cloudStepsHtml(gcode, sliceCfg) {
  const printerName = sliceCfg && sliceCfg.printer !== 'i3'
    ? printerNameFor(sliceCfg.printer) : 'deinen Drucker';
  const slotText = !sliceCfg ? ''
    : sliceCfg.aceSlot === 'extern' ? 'externe Spule'
    : 'ACE-Slot ' + sliceCfg.aceSlot;
  return '<p>So druckst du <strong>' + esc(gcode.gcodeName) +
    '</strong> über die Cloud auf dem <strong>' + esc(printerName) +
    '</strong>' + (sliceCfg ? ' (gesliced für ' +
      esc(sliceCfg.material) + ', ' + esc(slotText) + ')' : '') + ':</p>' +
    '<ol class="check">' +
    '<li><strong>Datei speichern:</strong> Knopf unten tippen und die ' +
    'G-Code-Datei auf dem Handy speichern (z. B. in „Downloads“).</li>' +
    '<li><strong>Anycubic-App öffnen:</strong> unten auf „Me“ → ' +
    '„Management“ → „Cloud Space“ → „Printable“ → „+“ und die ' +
    'gespeicherte Datei hochladen.</li>' +
    '<li>Dann die Datei antippen, den <strong>' + esc(printerName) +
    '</strong> auswählen und das Filament prüfen' +
    (sliceCfg ? ' (gesliced für ' + esc(sliceCfg.material) +
      ' – der Typ im ACE muss dazu passen, sonst lässt die App ' +
      'den Start nicht zu)' : '') + '.</li>' +
    (sliceCfg && typeof aceAssignmentText === 'function' &&
     aceAssignmentText(sliceCfg)
      ? '<li>Objekt-Farben (Zuordnung): <strong>' +
        esc(aceAssignmentText(sliceCfg)) + '</strong>. Die Datei ' +
        'enthält einen Farbwechsel <strong>nicht</strong> – gedruckt ' +
        'wird in einem Material mit dem Slot des ersten Objekts. ' +
        'Für echte Farben getrennt drucken oder in der ' +
        'Anycubic-App slicen.</li>' : '') +
    '<li>Vor dem Start: <strong>Bett frei und sauber?</strong> ' +
    'Richtiges Filament geladen? Dann in der Anycubic-App ' +
    '<strong>„Start Now“</strong> tippen und die erste Schicht ' +
    'beobachten.</li></ol>' +
    '<p>Alternativ geht der Upload auch über die offizielle ' +
    'Cloud-Webseite (Knopf danach); die Datei taucht dann in der ' +
    'Anycubic-App auf. Der Drucker bleibt bei beiden Wegen im ' +
    'Anycubic-Konto und in Home Assistant – anders als beim ' +
    'LAN-Modus. Die App speichert keine Zugangsdaten.</p>';
}

function startCloudFlow(gcode, sliceCfg) {
  if (sliceCfg && sliceCfg.printer === 'i3') {
    showInfo('i3 Mega S', '<p>Der i3 Mega S hat kein Netzwerk und ' +
      'keine Cloud. Für ihn den G-Code über „G-Code teilen / ' +
      'speichern“ auf SD-Karte oder USB kopieren.</p>');
    return;
  }
  showConfirm({
    title: '☁ Über Cloud drucken',
    bodyHtml: cloudStepsHtml(gcode, sliceCfg),
    confirmLabel: '1. Datei speichern / teilen',
    cancelLabel: 'Schließen',
    onConfirm: () => {
      const entry = logHistory({
        type: 'cloud', fileName: gcode.gcodeName,
        printer: sliceCfg ? printerNameFor(sliceCfg.printer) : '',
        material: sliceCfg ? sliceCfg.material : '',
        estTimeSec: gcode.print_time_s, filamentG: gcode.filament_g,
        result: 'unbekannt', source: 'cloud',
        note: 'Datei bereitgestellt; Upload und Start in der ' +
          'Anycubic-App hat diese App nicht gesehen.'
      });
      if (window.Android && Android.shareGcode) {
        Android.shareGcode(gcode.gcodePath, gcode.gcodeName);
      }
      setSendHtml('<div class="send-status ok">Datei bereit: ' +
        esc(gcode.gcodeName) + '</div>' +
        '<p class="form-note">Nach dem Speichern: In der ' +
        'Anycubic-App unter Me → Management → Cloud Space → ' +
        'Printable → + die Datei hochladen, Drucker wählen, ' +
        'Bett/Filament prüfen, „Start Now“. Oder hier die ' +
        'offizielle Cloud-Webseite zum Hochladen öffnen:</p>' +
        '<div class="actions"><button class="btn primary" ' +
        'id="cloud-open-2">2. Cloud-Webseite öffnen (Upload)</button></div>' +
        deductButtonHtml(gcode, sliceCfg));
      const open = document.getElementById('cloud-open-2');
      if (open) open.addEventListener('click', () => {
        if (window.Android && Android.openAnycubicCloud) {
          Android.openAnycubicCloud();
        }
      });
      bindDeductButton(gcode, sliceCfg, entry && entry.id);
    }
  });
}

/* ---------- Wie druckst du? (auch ohne Home Assistant) ----------
   Ersteinrichtung/Verbindungsauswahl: Die App ist ohne Home
   Assistant und ohne Konto vollständig nutzbar. Die Auswahl wird
   gespeichert (store "druckweg"), ist jederzeit änderbar und
   erzwingt keinen Weg – sie steuert nur, welche Karte oben
   steht bzw. ob die Home-Assistant-Karte eingeklappt ist.
   Hook für Koordinator: Dieselbe Auswahl in den Einstellungen
   (library.js) und beim ersten Start (app.js) anbieten –
   printPathChoices()/printPathSectionHtml()/setPrintPathChoice()
   sind dafür wiederverwendbar. */
function printPathChoices() {
  return [
    { key: 'ha', label: 'Home Assistant',
      text: 'Status/Steuerung über dein Home Assistant ' +
        '(Anycubic ohne LAN-Modus). ' +
        'Optional – alles andere geht auch ohne.' },
    { key: 'lan', label: 'Direkt im Heimnetz',
      text: 'Ohne Home Assistant und ohne Cloud: Anycubic LAN ' +
        '– Status, Upload, Start, Pause und Abbrechen direkt ' +
        'in der App, Start immer erst nach ' +
        'einer Bestätigung (Bett frei, richtiger Drucker, Filament passt, erste Schicht beobachten).' },
    { key: 'hersteller', label: 'Hersteller-App / Cloud-Weg',
      text: 'Datei hier bereitstellen und in der offiziellen ' +
        'Anycubic-App hochladen/starten. Diese App baut keine ' +
        'Cloud mit geheimen Schlüsseln ein.' },
    { key: 'sd', label: 'G-Code auf SD-Karte / USB',
      text: 'Der universelle Weg für jeden Drucker: G-Code ' +
        'speichern/teilen, auf SD-Karte oder USB kopieren, am ' +
        'Drucker starten. Geht immer, auch ganz ohne Netzwerk.' },
    { key: 'nur-slicen', label: 'Nur slicen, kein Drucker',
      text: 'Bibliothek, Generator und Slicer nutzen und ' +
        'G-Code exportieren – Drucker-Verbindung später ' +
        'jederzeit nachrüsten.' }
  ];
}
function coreFunctionsWithoutHa() {
  return ['Bibliothek und Import', 'Generator',
    'Slicer mit allen Profilen (Anycubic in der App)',
    'Druckplatte', 'G-Code-Vorschau', 'Filament-Verwaltung',
    'Druck-Verlauf', 'Sicherung (ohne Zugangsdaten)',
    'Handbuch', 'Lokaler Server (standardmäßig aus)'];
}
function printPathChoice() {
  const saved = (typeof store !== 'undefined' && store.get)
    ? store.get('druckweg', null) : null;
  if (saved && printPathChoices().some(c => c.key === saved.choice)) {
    return saved.choice;
  }
  return '';
}
function setPrintPathChoice(key) {
  if (!printPathChoices().some(c => c.key === key)) return false;
  if (typeof store !== 'undefined' && store.set) {
    store.set('druckweg', { choice: key, done: true });
  }
  return true;
}
function printPathSectionHtml() {
  const choice = printPathChoice();
  let html = '<section class="printer-card"><h2>Wie druckst du?</h2>' +
    '<p class="small-note">Wähle deinen Weg – gespeichert, ' +
    'jederzeit änderbar, keiner wird erzwungen. ' +
    '<strong>Home Assistant ist optional:</strong> Ohne Home ' +
    'Assistant und ohne Konto gehen trotzdem: ' +
    esc(coreFunctionsWithoutHa().join(' · ')) + '.</p>' +
    '<p class="small-note">Drucken ohne Home Assistant: direkt ' +
    'im Heimnetz (Status/Upload/Start/Pause/Abbrechen mit ' +
    'einer Bestätigung), über die Anycubic-App oder per G-Code auf ' +
    'SD-Karte/USB. ACE dann über die LAN-Verbindung oder ' +
    'manuell im Slicer wählen – ohne Home Assistant gibt es ' +
    'ehrlich keine ACE-Statusanzeige aus der Cloud.</p>';
  printPathChoices().forEach(c => {
    html += '<div class="actions"><button class="btn' +
      (choice === c.key ? ' primary' : '') +
      '" data-print-path="' + c.key + '">' +
      (choice === c.key ? '✓ ' : '') + esc(c.label) +
      '</button></div><p class="small-note">' + esc(c.text) +
      '</p>';
  });
  if (!choice) {
    html += '<p class="small-note">Noch nichts gewählt – du ' +
      'kannst die App einfach so benutzen und später hier ' +
      'wählen.</p>';
  }
  return html + '</section>';
}
function bindPrintPath(rerender) {
  document.querySelectorAll('[data-print-path]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (setPrintPathChoice(btn.getAttribute('data-print-path'))) {
        (rerender || renderPrinters)();
      }
    });
  });
}
/* Home-Assistant-Karte nur dann offen zeigen, wenn gewählt oder
   eingerichtet – sonst eingeklappt, kein Nerven ohne HA. */
function haSectionExpanded() {
  if (printPathChoice() === 'ha') return true;
  return typeof haConfigured === 'function' && haConfigured();
}

function gcodeUniversalHtml() {
  const example = typeof safeGcodeFileName === 'function'
    ? safeGcodeFileName('Halterung für Ümlaut ß.gcode')
    : 'Halterung_fuer_Uemlaut_ss.gcode';
  return '<section class="printer-card"><h2>G-Code: der Weg, ' +
    'der immer geht</h2><p class="small-note">Für deine ' +
    'Anycubic-Drucker, auch ohne Netzwerk und ohne Konto: ' +
    '1. Slicen in der App. ' +
    '2. „G-Code teilen / speichern“ und die Datei auf ' +
    'SD-Karte oder USB kopieren. 3. Am Drucker von Karte/USB ' +
    'starten und die erste Schicht beobachten.</p>' +
    '<p class="small-note">Sicherer Dateiname: Die App macht ' +
    'aus Umlauten und Sonderzeichen einen Namen, den jeder ' +
    'Drucker liest – z. B. wird aus „Halterung für Ümlaut ' +
    'ß.gcode“ <strong>' + esc(example) + '</strong> ' +
    '(nur Buchstaben, Zahlen, Punkt, Minus, Unterstrich, ' +
    'max. 60 Zeichen).</p></section>';
}
