'use strict';
/* Modi Einfach/Normal/Experte/Maximal (modes.js): Auswahl NUR
   in den Einstellungen und einmal in der Ersteinrichtung –
   kein Schalter auf Start, im Seitenmenü, im Slicer oder in
   der Teile-Bibliothek. Einfach = geführt, Normal = Hauptfunktionen
   übersichtlich (Standard neu), Experte = alle Einstellungen
   + 525 Slicer-Werte + große Teile-Bibliothek, Maximal = alles +
   Baukasten/Freiform, Server-Parameter, Diagnose.
   Migration: easy->einfach, expert->experte, Bestand ohne
   Wert bleibt einfach, neu startet normal. Gespeichert in
   store 'uiMode'. Nichts geht verloren. */
var UI_MODES_FALLBACK = [
  { id: 'einfach', label: 'Einfach', icon: '🏠', desc: 'Geführt.' },
  { id: 'normal', label: 'Normal', icon: '🧭', desc: 'Hauptfunktionen.' },
  { id: 'experte', label: 'Experte', icon: '🎛️', desc: 'Alles.' },
  { id: 'maximal', label: 'Maximal', icon: '🚀', desc: 'Alles plus.' }
];
function uiModesList() {
  return (typeof UI_MODES !== 'undefined' && UI_MODES.length)
    ? UI_MODES : UI_MODES_FALLBACK;
}
function uiModeHasExisting() {
  try {
    if (typeof store === 'undefined' || !store.get) return false;
    if (store.get('ersteinrichtung', null)) return true;
    return ['appSettings', 'theme', 'view', 'sliceSettings',
      'druckweg', 'ersteinrichtung',
      'favFiles', 'myFiles', 'printHistory'].some(function (k) {
      return store.get(k, null) !== null;
    });
  } catch (e) { return false; }
}
function uiMode() {
  var v = null;
  try {
    if (typeof store !== 'undefined' && store.get) {
      v = store.get('uiMode', null);
    }
  } catch (e) { v = null; }
  if (typeof normalizeUiMode === 'function') {
    return normalizeUiMode(v, uiModeHasExisting());
  }
  return v === 'experte' || v === 'expert' ? 'experte'
    : v === 'normal' ? 'normal'
    : v === 'maximal' ? 'maximal' : 'einfach';
}
function isEasyMode() { return uiMode() === 'einfach'; }
function modeAtLeastHere(min) {
  return (typeof modeAtLeast === 'function')
    ? modeAtLeast(uiMode(), min)
    : uiMode() === min;
}
function isExpertMode() { return modeAtLeastHere('experte'); }
function isMaxMode() { return uiMode() === 'maximal'; }
function setUiMode(mode) {
  var next = (typeof normalizeUiMode === 'function')
    ? normalizeUiMode(mode, true)
    : (['einfach','normal','experte','maximal'].indexOf(mode) >= 0
      ? mode : mode === 'expert' ? 'experte' : 'einfach');
  try {
    if (typeof store !== 'undefined' && store.set) {
      store.set('uiMode', next);
    }
  } catch (e) { /* egal */ }
  if (typeof document !== 'undefined' && document.body) {
    document.body.classList.toggle('easy-mode',
      next === 'einfach');
    document.body.dataset.uiMode = next;
  }
  return next;
}

/* Umschalter: überall gleich, groß, mit Erklärung in
   einfacher Sprache. after = optionaler Callback nach dem
   Wechsel (z. B. Slicer neu zeichnen). */
function modeSwitchHtml() {
  var cur = uiMode();
  return '<section class="mode-card" aria-label="Modus wählen">' +
    '<div class="mode-title">Modus: Wie viel willst du sehen?</div>' +
    '<p class="mode-note">Nur hier in den Einstellungen ' +
    'änderbar, wird gespeichert, wirkt sofort. Keine ' +
    'Funktion geht verloren – höhere Stufen zeigen alles ' +
    'der niedrigeren.</p>' +
    uiModesList().map(function (m) {
      return '<button type="button" class="mode-option' +
        (m.id === cur ? ' active' : '') + '" data-ui-mode="' +
        m.id + '" aria-pressed="' + (m.id === cur) + '">' +
        '<strong>' + esc(m.icon || '') + ' ' + esc(m.label) +
        (m.id === cur ? ' ✓' : '') + '</strong>' +
        '<span>' + esc(m.desc || '') + '</span></button>';
    }).join('') + '</section>';
}
function bindModeSwitch(after) {
  if (typeof document === 'undefined' || !document.querySelectorAll) {
    return;
  }
  document.querySelectorAll('[data-ui-mode]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      setUiMode(btn.getAttribute('data-ui-mode'));
      if (typeof after === 'function') after();
      else if (typeof route === 'function') route(true);
    });
  });
}

/* Hilfe ist an jeder Stelle erreichbar: große Leiste mit
   Handbuch (passendes Kapitel) + Modus-Umschalter-Kurzform. */
function helpBarHtml(chapter) {
  var target = chapter ? '#/handbuch/' + chapter : '#/handbuch';
  return '<div class="help-bar">' +
    '<button type="button" class="help-btn" data-nav="' + target +
    '">📖 Hilfe / Handbuch</button></div>';
}
function bindHelpBar(after) {
  /* Kein Modus-Schalter in der Hilfe-Leiste: Modus nur in
     Einstellungen/Ersteinrichtung. */
}
/* Hilfe-Leiste ans Seitenende hängen, ohne vorhandene
   Knöpfe/Klicks zu zerstören (insertAdjacentHTML). Seiten
   mit eigener Leiste (Start, Finden, Slicer, Vorschau,
   Bibliothek) und Handbuch/Ersteinrichtung auslassen. */
var HELP_CHAPTERS = {
  bibliothek: 'erste-schritte', fav: 'erste-schritte',
  p: 'erste-schritte', myfolder: 'erste-schritte',
  generator: 'generator', plate: 'druckplatte-ace',
  printers: 'cloud-lan', server: 'lokaler-server',
  homeassistant: 'home-assistant',
  filament: 'filament-verlauf-meldungen',
  verlauf: 'filament-verlauf-meldungen',
  sicherung: 'sicherung', einstellungen: 'einstellungen',
  mehr: 'modi', g: 'slicer'
};
var EASY_INTROS = {
  printers: 'Hier siehst du, ob dein Drucker bereit ist. ' +
    'Wenn alles grün ist, kannst du drucken. Verbinden ' +
    'musst du nur einmal.',
  server: 'Damit kannst du am PC oder zweiten Handy ' +
    'weiterarbeiten. Der Server ist aus, bis du ihn hier ' +
    'einschaltest. Eine PIN schützt ihn.',
  generator: 'Wähle eine Vorlage, trage deine Maße ein ' +
    'und tippe auf Slicen. Fertig.',
  plate: 'Lege ein oder mehrere Modelle auf die Platte ' +
    'und tippe unten auf „Zusammen slicen“.',
  homeassistant: 'Home Assistant kann deinen Drucker ' +
    'steuern und dir Bescheid sagen, wenn er fertig ist. ' +
    'Einrichten musst du nur einmal.',
  filament: 'Hier steht, wie viel Filament noch auf ' +
    'deinen Spulen ist.',
  verlauf: 'Hier steht, was du schon gedruckt hast.',
  sicherung: 'Speichere deine Einstellungen in einer ' +
    'Datei. So geht nichts verloren.',
  einstellungen: 'Hier stellst du Aussehen, Drucker und ' +
    'Sprache ein. Alles wirkt sofort.',
  mehr: 'Hier ist alles Übrige. Die wichtigsten Wege ' +
    'stehen auf der Startseite.',
  fav: 'Deine markierten Modelle. Tippe auf den Stern, ' +
    'um ein Modell hierher zu holen.'
};
function appendHelpBar(parts) {
  var key = (parts && parts[0]) || '';
  if (!key || key === 'finden' || key === 's' || key === 'v' ||
      key === 'handbuch' || key === 'ersteinrichtung' ||
      key === 'onboarding' || key === 'bibliothek') return;
  if (typeof app === 'undefined' || !app.insertAdjacentHTML) return;
  if (app.innerHTML && app.innerHTML.indexOf('help-bar') >= 0) return;
  /* Einfach-Modus: kurze Erklärung in einfacher Sprache
     direkt unter der Kopfzeile. */
  if (isEasyMode() && EASY_INTROS[key] &&
      typeof document !== 'undefined' && document.querySelector) {
    var head = document.querySelector('header.top');
    if (head && typeof head.insertAdjacentHTML === 'function') {
      head.insertAdjacentHTML('afterend',
        '<p class="easy-intro">' + esc(EASY_INTROS[key]) + '</p>');
    }
  }
  app.insertAdjacentHTML('beforeend',
    helpBarHtml(HELP_CHAPTERS[key] || 'modi'));
  bindHelpBar();
  if (typeof document !== 'undefined' && document.querySelector) {
    var btn = document.querySelector('.help-bar [data-nav]');
    if (btn && btn.addEventListener) {
      btn.addEventListener('click', function () {
        location.hash = btn.getAttribute('data-nav');
      });
    }
  }
}

/* Geführte Schritte: Modell → Drucker/Filament → Slicen →
   Drucken. step = 1..4 (aktueller Schritt). */
var EASY_STEPS = ['Modell wählen', 'Drucker & Filament',
  'Slicen', 'Drucken'];
function guidedStepsHtml(labels, step, ariaLabel) {
  return '<ol class="easy-steps" aria-label="' +
    esc(ariaLabel || 'Schritte') + '">' +
    labels.map(function (label, i) {
      var n = i + 1;
      var cls = n === step ? 'current' : (n < step ? 'done' : '');
      return '<li class="' + cls + '"' +
        (n === step ? ' aria-current="step"' : '') + '>' +
        '<span class="easy-step-num">' +
        (n < step ? '✓' : n) + '</span>' +
        '<span class="easy-step-label">' + label + '</span></li>';
    }).join('') + '</ol>';
}
function easyStepsHtml(step) {
  return guidedStepsHtml(EASY_STEPS, step, 'Schritte zum Druck');
}

/* Freundliche Warnung/Fehler mit Lösung statt Fachchinesisch. */
function friendlyErrorHtml(title, solution) {
  return '<div class="friendly-warn" role="alert">' +
    '<div class="friendly-title">🙂 ' + esc(title) + '</div>' +
    '<p>' + esc(solution) + '</p>' +
    '<button type="button" class="btn" ' +
    'data-nav="#/handbuch/fehlerbehebung">' +
    'Hilfe ansehen</button></div>';
}
function friendlySliceError(message) {
  var m = String(message || '');
  if (/nicht verfügbar|Umgebung/i.test(m)) {
    return friendlyErrorHtml('Das geht hier gerade nicht.',
      'Der Slicer läuft nur in der App auf dem Handy. ' +
      'Öffne DruckWerk auf dem Handy und versuch es dort.');
  }
  if (/spiral|infill/i.test(m)) {
    return friendlyErrorHtml('Diese Einstellung passt nicht.',
      'Spiralvase geht nur mit 0 % Füllung. Stell die ' +
      'Füllung auf 0 oder schalte Spiralvase im ' +
      'Experten-Modus aus.');
  }
  return friendlyErrorHtml('Slicen hat nicht geklappt.',
    'Kein Problem, es ist nichts kaputt. Prüfe Drucker ' +
    'und Filament und tippe noch einmal auf „Slicen“. ' +
    'Technik-Text: ' + m);
}

/* ---------- Startseite: klare Hauptwege ---------- */
var EASY_HOME_WAYS = [
  { hash: '#/bibliothek', icon: '▦', title: 'Bibliothek',
    sub: 'Deine Modelle ansehen und öffnen' },
  { hash: '#/finden', icon: '🔎', title: 'Modelle finden',
    sub: 'Suchen, Datei vom Handy holen oder Teil erstellen' },
  { hash: '#/generator', icon: '✚', title: 'Teile erstellen',
    sub: 'Box, Haken, Winkel und mehr nach Maß' },
  { hash: '#/slicer-schnell', icon: '⚙', title: 'Slicen',
    sub: 'Modell für den Drucker vorbereiten' },
  { hash: '#/printers', icon: '🖨', title: 'Drucker',
    sub: 'Status sehen und Drucker verbinden' },
  { hash: '#/server', icon: '📱', title: 'Handy / PC verbinden',
    sub: 'Am PC oder zweiten Handy weiterarbeiten' }
];
function easyWayCardHtml(way) {
  return '<button type="button" class="easy-way" data-nav="' +
    way.hash + '"><span class="easy-way-icon" aria-hidden="true">' +
    way.icon + '</span><span class="easy-way-body">' +
    '<span class="easy-way-title">' + esc(way.title) + '</span>' +
    '<span class="easy-way-sub">' + esc(way.sub) + '</span>' +
    '</span><span class="easy-way-arrow" aria-hidden="true">›' +
    '</span></button>';
}
function easySearchHtml(id, placeholder) {
  return '<div class="easy-search">' +
    '<input class="search" id="' + id + '" type="search" ' +
    'placeholder="' + esc(placeholder) + '" autocomplete="off" ' +
    'aria-label="' + esc(placeholder) + '">' +
    '<button type="button" class="btn primary" id="' + id +
    '-btn">Suchen</button></div>';
}
function bindEasySearch(id) {
  if (typeof document === 'undefined' || !document.getElementById) {
    return;
  }
  var input = document.getElementById(id);
  var btn = document.getElementById(id + '-btn');
  var go = function () {
    var q = input && input.value ? input.value.trim() : '';
    if (typeof state !== 'undefined') {
      state.query = q.toLowerCase();
      state.tab = 'files';
    }
    location.hash = '#/bibliothek';
  };
  if (btn && btn.addEventListener) btn.addEventListener('click', go);
  if (input && input.addEventListener) {
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') go();
    });
  }
}
function easyPrinterLine() {
  try {
    if (typeof sliceState !== 'function') return '';
    var st = sliceState();
    var names = { s1: 'Kobra S1 Combo', k3v2: 'Kobra 3 V2',
      i3: 'i3 Mega S' };
    return (names[st.printer] || st.printer) + ' · ' +
      (st.material === 'TPU' ? 'TPU 95A' : st.material);
  } catch (e) { return ''; }
}
function renderEasyHome() {
  var count = 0;
  try { count = allEntries().length; } catch (e) { count = 0; }
  var printer = easyPrinterLine();
  app.innerHTML =
    '<header class="top"><div class="eyebrow">Start · v2.10.16</div>' +
    '<h1>DruckWerk</h1>' +
    '<div class="sub">Was möchtest du machen? ' +
    'Tippe einfach auf eine große Karte.</div></header>' +
    easyStepsHtml(1) +
    easySearchHtml('easy-search', 'Modell suchen, z. B. Box …') +
    (printer
      ? '<p class="easy-printer">Dein Drucker: <strong>' +
        esc(printer) + '</strong> · ' + count +
        ' Modelle in der Bibliothek</p>' : '') +
    '<nav class="easy-ways" aria-label="Hauptwege">' +
    EASY_HOME_WAYS.map(easyWayCardHtml).join('') + '</nav>' +
    helpBarHtml('modi') +
    '<p class="local-note">Alles bleibt auf diesem Handy · ' +
    'Server ist aus, bis du ihn einschaltest</p>';
  bindCommon();
  bindEasySearch('easy-search');
  bindHelpBar();
}

/* Modelle finden: Link-Reiter zu den Modell-Plattformen.
   Ehrlich pro Quelle: Printables ist direkt verbunden
   (öffentliche API, kein Konto). MakerWorld, Thingiverse,
   MyMiniFactory, Cults3D, Thangs und GrabCAD haben keine
   freie API ohne eigenen Schlüssel/Konto – dort öffnet
   DruckWerk die offizielle Suche mit dem Suchbegriff,
   danach wird die heruntergeladene Datei importiert.
   Keine fremden Logos/Assets, kein Scraping, keine
   Umgehung von Login oder Bezahlung, Lizenz steht dran. */
var FIND_SOURCES = [
  { key: 'printables', home: 'https://www.printables.com/', name: 'Printables', direct: true,
    note: 'Direkt suchen. Optional in der App anmelden und verbunden bleiben.',
    search: 'https://www.printables.com/search/models?q=' },
  { key: 'makerworld', home: 'https://makerworld.com/de', name: 'MakerWorld', direct: false,
    note: 'In der App anmelden und verbunden bleiben. Suche und Download auf der offiziellen Seite.',
    search: 'https://makerworld.com/de/search/models?keyword=' },
  { key: 'thingiverse', home: 'https://www.thingiverse.com/', name: 'Thingiverse', direct: false,
    note: 'In der App anmelden und verbunden bleiben. Suche und Download auf der offiziellen Seite.',
    search: 'https://www.thingiverse.com/search?q=' },
  { key: 'myminifactory', home: 'https://www.myminifactory.com/', name: 'MyMiniFactory', direct: false,
    note: 'In der App anmelden und verbunden bleiben. Download danach importieren.',
    search: 'https://www.myminifactory.com/search/?query=' },
  { key: 'cults3d', home: 'https://cults3d.com/de', name: 'Cults3D', direct: false,
    note: 'In der App anmelden und verbunden bleiben. Kaufmodelle bleiben Kaufmodelle.',
    search: 'https://cults3d.com/de/suche?q=' },
  { key: 'thangs', home: 'https://thangs.com/', name: 'Thangs', direct: false,
    note: 'In der App anmelden und verbunden bleiben. Suche auf der offiziellen Seite.',
    search: 'https://thangs.com/search/' },
  { key: 'grabcad', home: 'https://grabcad.com/library', name: 'GrabCAD', direct: false,
    note: 'In der App anmelden und verbunden bleiben. Technische Bauteile auf der offiziellen Seite.',
    search: 'https://grabcad.com/library?query=' }
];
var findState = { q: '', source: 'printables', sort: 'downloads',
  license: 'alle', format: 'alle', items: null, status: '' };
function findSourceByKey(key) {
  return FIND_SOURCES.filter(function (x) {
    return x.key === key;
  })[0] || FIND_SOURCES[0];
}
function findSourceUrl(source, q) {
  var term = String(q || '').trim();
  var url = source.search + encodeURIComponent(term);
  if (source.key === 'thingiverse' && term) url += '&type=things';
  return url;
}
function findSourcesHtml(q) {
  return '<div class="find-sources">' + FIND_SOURCES.map(function (src) {
      return '<article class="find-source' +
        (findState.source === src.key ? ' active' : '') + '">' +
        '<div class="find-source-head"><strong>' + src.name +
        '</strong><span class="find-badge' +
        (src.direct ? ' direct' : '') + '">' +
        (src.direct ? 'Direkt + Anmeldung in App'
          : 'Anmeldung in App') + '</span></div>' +
        '<p>' + src.note + '</p>' +
        '<button type="button" class="btn' +
        (src.direct ? ' primary' : '') + ' find-open" ' +
        'data-find-open="' + src.key + '">' +
        (src.direct
          ? 'Hier in DruckWerk suchen'
          : 'Suche in App öffnen') +
        '</button>' +
        '<button type="button" class="btn find-login" ' +
        'data-find-login="' + src.key + '">' +
        'Anmelden / verbunden bleiben</button>' +
        '<button type="button" class="btn find-clear-session" ' +
        'data-find-clear="' + src.key + '">' +
        'Sitzung löschen</button></article>';
    }).join('') + '</div>';
}
function findPrintablesCardsHtml(items) {
  var list = (items || []).slice();
  if (findState.license !== 'alle') {
    list = list.filter(function (m) {
      var lic = ((m.license || {}).name || '').toLowerCase();
      return findState.license === 'cc-by'
        ? lic.indexOf('attribution') >= 0 &&
          lic.indexOf('noncommercial') < 0
        : lic.indexOf(findState.license) >= 0;
    });
  }
  list.sort(function (a, b) {
    if (findState.sort === 'likes') {
      return (b.likesCount || 0) - (a.likesCount || 0);
    }
    if (findState.sort === 'datum') {
      return String(b.datePublished || '')
        .localeCompare(String(a.datePublished || ''));
    }
    if (findState.sort === 'name') {
      return String(a.name || '').localeCompare(String(b.name || ''));
    }
    return (b.downloadCount || 0) - (a.downloadCount || 0);
  });
  if (!list.length) {
    return '<p class="guide-note">Keine Treffer. Versuche ein ' +
      'anderes Wort, am besten auf Englisch, z. B. „cable clip“ ' +
      'statt „Kabelhalter“.</p>';
  }
  return '<div class="find-results">' + list.map(function (m) {
    var img = m.image && m.image.filePath
      ? 'https://media.printables.com/' + m.image.filePath : '';
    var lic = (m.license || {}).name || 'Lizenz auf der Modellseite';
    var author = (m.user || {}).publicUsername || 'unbekannt';
    return '<article class="find-card">' +
      (img ? '<img class="find-card-img" alt="" loading="lazy" src="' +
        esc(img) + '">' : '<div class="find-card-img"></div>') +
      '<div class="find-card-body"><strong>' + esc(m.name || '') +
      '</strong><span>Printables · von ' + esc(author) + '</span>' +
      '<span>Lizenz: ' + esc(lic) + '</span>' +
      '<span>' + (m.downloadCount || 0) + ' Downloads · ' +
      (m.likesCount || 0) + ' Likes</span>' +
      '<div class="actions">' +
      '<button type="button" class="btn primary" data-find-model="' +
      esc(String(m.id)) + '">Modell öffnen ↗</button>' +
      '<button type="button" class="btn" data-find-import="1">' +
      'Datei importieren</button></div></div></article>';
  }).join('') + '</div>';
}
function findOpenExternal(url, source) {
  if (source && typeof window !== 'undefined' && window.Android &&
      Android.openPlatformBrowser) {
    Android.openPlatformBrowser(source.key, source.name, url);
  } else if (typeof window !== 'undefined' && window.Android &&
      Android.openExternalUrl) {
    Android.openExternalUrl(url);
  } else if (typeof window !== 'undefined' && window.open) {
    window.open(url, '_blank');
  }
}
function findOpenLogin(source) {
  findRemember(source.name + ': Anmeldung in App');
  findOpenExternal(source.home || findSourceUrl(source, ''), source);
}
function findRemember(text) {
  try {
    if (typeof store === 'undefined' || !store.get) return;
    var hist = store.get('findHistory', []);
    if (!Array.isArray(hist)) hist = [];
    hist.unshift({ text: text, at: new Date().toISOString() });
    store.set('findHistory', hist.slice(0, 30));
  } catch (e) { /* egal */ }
}
var findSearchSeq = 0;
function findSearchPrintables(q) {
  var box = document.getElementById('find-results');
  if (!box) return;
  var seq = ++findSearchSeq;
  findState.q = q;
  box.innerHTML = '<p class="guide-note">Suche läuft …</p>';
  var done = function (json) {
    /* Aeltere Suche / weg navigiert: Antwort verwerfen. */
    if (seq !== findSearchSeq ||
        document.getElementById('find-results') !== box) return;
    var data = null;
    try { data = typeof json === 'string' ? JSON.parse(json) : json; }
    catch (e) { data = null; }
    if (!data || data.error) {
      box.innerHTML = '<p class="guide-note">Printables ist ' +
        'gerade nicht erreichbar' +
        (data && data.error ? ' (' + esc(data.error) + ')' : '') +
        '. Du kannst unten die offizielle Printables-Suche ' +
        'im Browser öffnen.</p>' +
        '<button type="button" class="btn primary" ' +
        'data-find-open="printables-web">' +
        'Printables im Browser öffnen ↗</button>';
      bindFindOpenButtons(box);
      return;
    }
    var items = (((data.data || {}).searchPrints2 || {}).items) || [];
    findState.items = items;
    findRemember('Printables: ' + q);
    box.innerHTML = '<h3 class="guide-title">Treffer bei ' +
      'Printables</h3><p class="guide-note">Modell antippen, ' +
      'dort die Datei herunterladen, dann hier „Datei ' +
      'importieren“. Lizenz steht an jedem Treffer – bitte ' +
      'beachten.</p>' + findPrintablesCardsHtml(items);
    bindFindOpenButtons(box);
  };
  if (typeof window !== 'undefined' && window.Android &&
      Android.printablesSearch) {
    window.__findPrintables = done;
    Android.printablesSearch(q);
  } else if (typeof fetch === 'function') {
    var ctrl = typeof AbortController === 'function'
      ? new AbortController() : null;
    var abortTimer = ctrl ? setTimeout(function () {
      try { ctrl.abort(); } catch (e) {}
    }, 15000) : 0;
    fetch('https://api.printables.com/graphql/', {
      method: 'POST',
      signal: ctrl ? ctrl.signal : undefined,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'query($q:String!,$limit:Int){searchPrints2' +
          '(query:$q,limit:$limit){items{id name downloadCount ' +
          'likesCount datePublished user{publicUsername} ' +
          'license{name} image{filePath} category{name}}}}',
        variables: { q: q, limit: 24 }
      })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (abortTimer) clearTimeout(abortTimer);
      done(j);
    }).catch(function () {
      if (abortTimer) clearTimeout(abortTimer);
      done({ error: 'kein Netz' });
    });
  } else {
    done({ error: 'kein Netz' });
  }
}
function bindFindOpenButtons(root) {
  var scope = root || document;
  scope.querySelectorAll('[data-find-open]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.getAttribute('data-find-open');
      var input = document.getElementById('find-q');
      var q = input ? input.value.trim() : findState.q;
      if (key === 'printables' && q) {
        findState.source = 'printables';
        findSearchPrintables(q);
        return;
      }
      var src = key === 'printables-web'
        ? findSourceByKey('printables') : findSourceByKey(key);
      findState.source = src.key;
      findRemember(src.name + ': ' + (q || 'Startseite'));
      findOpenExternal(findSourceUrl(src, q), src);
    });
  });
  scope.querySelectorAll('[data-find-model]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      findOpenExternal('https://www.printables.com/model/' +
        encodeURIComponent(btn.getAttribute('data-find-model')),
        findSourceByKey('printables'));
    });
  });
  scope.querySelectorAll('[data-find-login]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      findOpenLogin(findSourceByKey(
        btn.getAttribute('data-find-login')));
    });
  });
  scope.querySelectorAll('[data-find-clear]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var src = findSourceByKey(btn.getAttribute('data-find-clear'));
      if (window.Android && Android.clearPlatformSession) {
        Android.clearPlatformSession(src.key, src.name);
      }
    });
  });
  scope.querySelectorAll('[data-find-import]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (typeof startImport === 'function') startImport(null);
    });
  });
}
function renderFindModels() {
  var showHistory = typeof location !== 'undefined' &&
    (location.hash || '').indexOf('#/finden/verlauf') === 0;
  var expert = !isEasyMode() || showHistory;
  var links = [];
  var hist = [];
  try {
    if (typeof store !== 'undefined' && store.get) {
      links = store.get('findLinks', []) || [];
      hist = store.get('findHistory', []) || [];
    }
  } catch (e) { links = []; hist = []; }
  app.innerHTML =
    '<header class="top"><div class="eyebrow">Modelle finden</div>' +
    '<h1>Modelle finden</h1>' +
    '<div class="sub">Suchen, Plattform wählen, Datei importieren. ' +
    'Printables direkt hier. Andere: einmal auf der offiziellen ' +
    'Seite in der App anmelden, Sitzung bleibt pro Plattform ' +
    'getrennt erhalten. DruckWerk speichert kein Passwort.</div></header>' +
    guidedStepsHtml(['Suchen', 'Plattform wählen',
      'Herunterladen', 'Importieren'], 1, 'So findest du ein Modell') +
    '<section class="guide-section"><h2 class="guide-title">' +
    '<span class="guide-num">1</span> Was suchst du?</h2>' +
    '<p class="guide-note">Ein Wort reicht, am besten Englisch. ' +
    '</p>' +
    '<div class="find-search-row">' +
    '<input id="find-q" type="search" value="' + esc(findState.q) +
    '" placeholder="z. B. cable clip, wall holder …" ' +
    'aria-label="Suchbegriff">' +
    '<button type="button" class="btn primary" id="find-go">' +
    'Suchen</button></div></section>' +
    '<section class="guide-section"><h2 class="guide-title">' +
    '<span class="guide-num">2</span> Plattform wählen</h2>' +
    '<p class="guide-note">Printables zeigt Treffer hier. ' +
    'Andere Karten öffnen die offizielle Suche mit Zurück/Weiter ' +
    'im Fenster. „Sitzung löschen“ löscht nur diese Plattform. ' +
    'Ehrlich: Kauf-/Login-Schranken bleiben, Social Login ' +
    '(z. B. Google) kann der Anbieter im eingebetteten Browser ' +
    'blockieren – dann E-Mail/Passwort auf der offiziellen ' +
    'Seite oder externen Browser nutzen.</p>' +
    '<button type="button" class="btn primary big find-import-top" ' +
    'id="find-import-top">⬆ Datei importieren</button>' +
    '<div id="find-sources">' +
    findSourcesHtml(findState.q) + '</div></section>' +
    '<section class="guide-section" id="find-results" ' +
    'aria-live="polite">' +
    (findState.items
      ? '<h3 class="guide-title">Treffer bei Printables</h3>' +
        findPrintablesCardsHtml(findState.items)
      : '<p class="guide-note">Treffer von Printables ' +
        'erscheinen hier, sobald du oben suchst.</p>') +
    '</section>' +
    '<section class="guide-section"><h2 class="guide-title">' +
    '<span class="guide-num">3</span> Datei in DruckWerk holen</h2>' +
    '<p class="guide-note">Nach einem Download in der App ' +
    'fragt DruckWerk direkt, ob die Datei importiert werden ' +
    'soll. Sonst hier antippen und die Datei aus „Downloads“ ' +
    'wählen. Sie ' +
    'landet in deiner Bibliothek, von dort slicen oder in ' +
    'der 3D-Ansicht angucken.</p>' +
    '<button type="button" class="btn primary big" ' +
    'id="find-import">⬆ Heruntergeladene Datei importieren</button>' +
    '<nav class="easy-ways" aria-label="Andere Wege">' +
    easyWayCardHtml({ hash: '#/bibliothek', icon: '▦',
      title: 'Meine Bibliothek',
      sub: 'Alle deine Ordner und Modelle' }) +
    easyWayCardHtml({ hash: '#/generator', icon: '✚',
      title: 'Teil selbst erstellen',
      sub: '70 Vorlagen, 1060 Varianten nach Maß' }) +
    easyWayCardHtml({ hash: '#/fav', icon: '★',
      title: 'Favoriten', sub: 'Deine markierten Modelle' }) +
    '</nav></section>' +
    '<details class="plate-more" id="find-history-section"' + (expert ? ' open' : '') + '>' +
    '<summary>Experte: Filter, eigene Links, Verlauf</summary>' +
    '<div class="find-expert">' +
    '<label>Sortierung <select id="find-sort">' +
    [['downloads', 'Meiste Downloads'], ['likes', 'Meiste Likes'],
     ['datum', 'Neueste zuerst'], ['name', 'Name A–Z']]
      .map(function (o) {
        return '<option value="' + o[0] + '"' +
          (findState.sort === o[0] ? ' selected' : '') + '>' +
          o[1] + '</option>';
      }).join('') + '</select></label>' +
    '<label>Lizenz <select id="find-license">' +
    [['alle', 'Alle Lizenzen'], ['cc-by', 'Frei mit Namensnennung'],
     ['noncommercial', 'Nur nicht kommerziell'],
     ['share alike', 'Weitergabe unter gleichen Bedingungen']]
      .map(function (o) {
        return '<option value="' + o[0] + '"' +
          (findState.license === o[0] ? ' selected' : '') + '>' +
          o[1] + '</option>';
      }).join('') + '</select></label>' +
    '<label>Format <select id="find-format">' +
    [['alle', 'Alle Formate'], ['stl', 'STL'], ['3mf', '3MF']]
      .map(function (o) {
        return '<option value="' + o[0] + '"' +
          (findState.format === o[0] ? ' selected' : '') + '>' +
          o[1] + '</option>';
      }).join('') + '</select></label>' +
    '<p class="guide-note">Format siehst du auf der ' +
    'Modellseite der Plattform; DruckWerk importiert STL, ' +
    '3MF und G-Code. Filter wirken auf die Printables-' +
    'Treffer hier.</p>' +
    '<h3 class="guide-title">Eigene Links</h3>' +
    '<div class="find-search-row">' +
    '<input id="find-link-name" placeholder="Name" ' +
    'aria-label="Name des Links">' +
    '<input id="find-link-url" placeholder="https://…" ' +
    'aria-label="Adresse des Links">' +
    '<button type="button" class="btn" id="find-link-add">' +
    'Merken</button></div>' +
    (links.length ? '<div class="find-chips">' + links.map(
      function (l, i) {
        return '<button type="button" data-find-link="' + i + '">' +
          esc(l.name || l.url) + ' ↗</button>';
      }).join('') + '</div>'
      : '<p class="guide-note">Noch keine eigenen Links.</p>') +
    '<h3 class="guide-title">Verlauf</h3>' +
    (hist.length ? '<ul class="find-history">' + hist.slice(0, 10)
      .map(function (h) {
        return '<li>' + esc(h.text || '') + '</li>';
      }).join('') + '</ul>'
      : '<p class="guide-note">Noch nichts gesucht.</p>') +
    '</div></details>' +
    helpBarHtml('modelle-finden');
  var back = document.getElementById('back');
  if (back) back.addEventListener('click', function () {
    location.hash = '#/';
  });
  var go = function () {
    var input = document.getElementById('find-q');
    var q = input ? input.value.trim() : '';
    if (!q) {
      if (input) input.focus();
      return;
    }
    if (findState.source === 'printables') {
      findSearchPrintables(q);
    } else {
      var src = findSourceByKey(findState.source);
      findRemember(src.name + ': ' + q);
      findOpenExternal(findSourceUrl(src, q), src);
    }
  };
  var goBtn = document.getElementById('find-go');
  if (goBtn) goBtn.addEventListener('click', go);
  var input = document.getElementById('find-q');
  if (input) input.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') go();
  });
  document.querySelectorAll('[data-find-source]').forEach(
    function (btn) {
      btn.addEventListener('click', function () {
        findState.source = btn.getAttribute('data-find-source');
        renderFindModels();
      });
    });
  bindFindOpenButtons(document);
  ['find-import', 'find-import-top'].forEach(function (id) {
    var imp = document.getElementById(id);
    if (imp) imp.addEventListener('click', function () {
      if (typeof startImport === 'function') startImport(null);
    });
  });
  ['sort', 'license', 'format'].forEach(function (key) {
    var sel = document.getElementById('find-' + key);
    if (sel) sel.addEventListener('change', function () {
      findState[key] = sel.value;
      if (findState.items) {
        var box = document.getElementById('find-results');
        if (box) {
          box.innerHTML = '<h3 class="guide-title">Treffer bei ' +
            'Printables</h3>' +
            findPrintablesCardsHtml(findState.items);
          bindFindOpenButtons(box);
        }
      }
    });
  });
  var add = document.getElementById('find-link-add');
  if (add) add.addEventListener('click', function () {
    var name = document.getElementById('find-link-name').value.trim();
    var url = document.getElementById('find-link-url').value.trim();
    if (!/^https:\/\//.test(url)) return;
    try {
      var all = store.get('findLinks', []) || [];
      all.push({ name: name || url, url: url });
      store.set('findLinks', all.slice(-30));
    } catch (e) { /* egal */ }
    renderFindModels();
  });
  document.querySelectorAll('[data-find-link]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var l = links[Number(btn.getAttribute('data-find-link'))];
      if (l && l.url) findOpenExternal(l.url);
    });
  });
  bindCommon();
  bindHelpBar();
}

/* ---------- Einfach-Slicer: Qualität in einfacher Sprache --
   Schreibt dieselben Werte wie Standard/Experte (values),
   nur ohne Fachbegriffe. Schnell = des Nutzers 0,28-Profil. */
var EASY_QUALITIES = [
  { key: 'schnell', title: 'Schnell', layer: '0.28',
    sub: 'Für die meisten Teile. Fertig in kurzer Zeit.' },
  { key: 'normal', title: 'Normal', layer: '0.2',
    sub: 'Etwas glatter, dauert etwas länger.' },
  { key: 'fein', title: 'Fein', layer: '0.12',
    sub: 'Sehr glatt, dauert am längsten.' }
];
function easyQualityFor(values) {
  var layer = String((values || {}).layer_height || '0.28');
  var hit = EASY_QUALITIES.filter(function (q) {
    return q.layer === layer;
  })[0];
  return hit ? hit.key : 'schnell';
}
function applyEasyQuality(values, key) {
  var q = EASY_QUALITIES.filter(function (x) {
    return x.key === key;
  })[0] || EASY_QUALITIES[0];
  values.layer_height = q.layer;
  return q;
}
function easyQualityCardsHtml(values) {
  var cur = easyQualityFor(values);
  return '<div class="easy-qualities" role="group" ' +
    'aria-label="Qualität wählen">' +
    EASY_QUALITIES.map(function (q) {
      return '<button type="button" class="easy-quality' +
        (q.key === cur ? ' active' : '') +
        '" data-easy-quality="' + q.key + '" aria-pressed="' +
        (q.key === cur) + '">' +
        '<span class="easy-way-title">' + q.title + '</span>' +
        '<span class="easy-way-sub">' + q.sub + '</span>' +
        '</button>';
    }).join('') + '</div>';
}
function easyToggleHtml(id, title, sub, on) {
  return '<button type="button" class="easy-toggle' +
    (on ? ' active' : '') + '" id="' + id + '" aria-pressed="' +
    !!on + '"><span class="easy-way-body">' +
    '<span class="easy-way-title">' + esc(title) + '</span>' +
    '<span class="easy-way-sub">' + esc(sub) + '</span></span>' +
    '<span class="easy-toggle-state">' + (on ? 'An' : 'Aus') +
    '</span></button>';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    UI_MODES: uiModesList(), uiMode: uiMode,
    isEasyMode: isEasyMode, isExpertMode: isExpertMode,
    isMaxMode: isMaxMode, modeAtLeastHere: modeAtLeastHere,
    setUiMode: setUiMode, modeSwitchHtml: modeSwitchHtml,
    helpBarHtml: helpBarHtml, EASY_STEPS: EASY_STEPS,
    easyStepsHtml: easyStepsHtml,
    guidedStepsHtml: guidedStepsHtml,
    FIND_SOURCES: FIND_SOURCES, findSourceUrl: findSourceUrl,
    findSourcesHtml: findSourcesHtml,
    findPrintablesCardsHtml: findPrintablesCardsHtml,
    friendlyErrorHtml: friendlyErrorHtml,
    friendlySliceError: friendlySliceError,
    EASY_HOME_WAYS: EASY_HOME_WAYS,
    easyWayCardHtml: easyWayCardHtml,
    EASY_QUALITIES: EASY_QUALITIES,
    easyQualityFor: easyQualityFor,
    applyEasyQuality: applyEasyQuality,
    easyQualityCardsHtml: easyQualityCardsHtml,
    easyToggleHtml: easyToggleHtml
  };
}
