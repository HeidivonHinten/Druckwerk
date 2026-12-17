'use strict';
/* Druckarchiv v2.3 – helle Oberfläche angelehnt ans Original von
   druckarchiv.com, angepasst ans Handy. Alles lokal, keine Cloud. */
const DATA = window.MODELS;
const app = document.getElementById('app');
let viewer = null;

/* ---------- Einstellungen + Favoriten (lokal gespeichert) ---------- */
const store = {
  get: function (key, fallback) {
    try {
      const v = localStorage.getItem('druckarchiv.' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  },
  set: function (key, value) {
    try { localStorage.setItem('druckarchiv.' + key, JSON.stringify(value)); } catch (e) { /* egal */ }
  }
};
/* ---------- Design: Original / Hell / Dunkel ---------- */
const THEMES = [['original', 'Original'], ['hell', 'Hell'], ['dunkel', 'Dunkel']];
function currentTheme() {
  const t = store.get('theme', 'original');
  return THEMES.some(x => x[0] === t) ? t : 'original';
}
function applyTheme(theme) {
  if (document.documentElement) {
    document.documentElement.dataset.theme = theme;
  }
  if (window.Android && Android.setDarkMode) {
    Android.setDarkMode(theme === 'dunkel');
  }
}
function setTheme(theme) {
  store.set('theme', theme);
  applyTheme(theme);
}
applyTheme(currentTheme());

/* ---------- App-Einstellungen (v2.3, alle wirksam) ----------
   Ein Speicherort: store 'appSettings'. Standard-Drucker/-Filament/
   -Slot stehen in sliceState (Slicer), Design in store 'theme',
   Ansicht in store 'view' – die Einstellungen schreiben genau
   diese Werte, keine doppelte Pflege. Keine Tokens hier. */
const PRINT_ROUTES = [
  ['cloud', '☁ Über Cloud drucken'],
  ['ha', '🏠 Über Home Assistant drucken'],
  ['lan', '⌂ Per LAN an Drucker senden']
];
function normalizeRouteOrder(order) {
  const known = PRINT_ROUTES.map(r => r[0]);
  const out = [];
  (Array.isArray(order) ? order : []).forEach(k => {
    if (known.indexOf(k) >= 0 && out.indexOf(k) < 0) out.push(k);
  });
  known.forEach(k => { if (out.indexOf(k) < 0) out.push(k); });
  return out;
}
function appSettings() {
  const raw = store.get('appSettings', {}) || {};
  const slicer = Object.assign(
    { walls: 3, infill: 15, brim: false, pricePerKg: '',
      showWarnings: true },
    raw.slicer || {});
  slicer.walls = Math.max(1, Math.min(10,
    parseInt(slicer.walls, 10) || 3));
  slicer.infill = Math.max(0, Math.min(100,
    parseFloat(String(slicer.infill).replace(',', '.')) || 0));
  slicer.brim = !!slicer.brim;
  slicer.showWarnings = slicer.showWarnings !== false;
  const layer = parseFloat(String(
    raw.defaultLayerHeight || '0.28').replace(',', '.'));
  return {
    thumbs: raw.thumbs !== false,
    routeOrder: normalizeRouteOrder(raw.routeOrder),
    defaultLayerHeight: layer >= 0.04 && layer <= 0.6 ? layer : 0.28,
    slicer: slicer
  };
}
function saveAppSettings(patch) {
  const next = Object.assign({}, appSettings(), patch || {});
  if (patch && patch.slicer) {
    next.slicer = Object.assign({}, appSettings().slicer,
      patch.slicer);
  }
  next.routeOrder = normalizeRouteOrder(next.routeOrder);
  next.slicer.walls = Math.max(1, Math.min(10,
    parseInt(next.slicer.walls, 10) || 3));
  next.slicer.infill = Math.max(0, Math.min(100,
    parseFloat(String(next.slicer.infill).replace(',', '.')) || 0));
  store.set('appSettings', next);
  return next;
}
function printRouteButtonsHtml(order) {
  const labels = {};
  PRINT_ROUTES.forEach(r => { labels[r[0]] = r[1]; });
  const ids = { cloud: 'cloud-print', ha: 'ha-print',
    lan: 'send-gcode' };
  return normalizeRouteOrder(order).map((key, i) =>
    '<div class="actions"><button class="btn' +
    (i === 0 ? ' primary' : '') + '" id="' + ids[key] + '">' +
    labels[key] + '</button></div>').join('');
}

/* Absturz-/Fehlerbericht (nur JS-Fehler, lokal, ohne Geheimnisse) */
function recordAppError(message, source) {
  const clean = String(message || 'Unbekannter Fehler')
    .replace(/Bearer\s+[^\s"']+/gi, '[entfernt]')
    .replace(/\b(token|access_token|refresh_token|passw\w*|password|secret|api[_-]?key|authorization|cookie|credential)\b\s*[:=]\s*[^\s,;}"']+/gi,
      '$1=[entfernt]')
    .replace(/([?&])(?:token|access_token|api_key|password)=[^&\s"']+&?/gi, '$1')
    .slice(0, 300);
  store.set('lastAppError', {
    ts: Date.now(), message: clean,
    source: String(source || '').slice(0, 120)
  });
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('error', ev => {
    recordAppError(ev.message, ev.filename);
  });
  window.addEventListener('unhandledrejection', ev => {
    recordAppError(ev.reason && ev.reason.message || ev.reason,
      'Promise');
  });
}

function themeSwitchHtml() {
  const cur = currentTheme();
  return '<div class="theme-label">Design</div><div class="theme-switch" ' +
    'role="group" aria-label="Design auswählen">' +
    THEMES.map(t => '<button data-theme-choice="' + t[0] + '"' +
      (t[0] === cur ? ' class="active"' : '') +
      ' aria-pressed="' + (t[0] === cur) + '">' + t[1] + '</button>').join('') +
    '</div>';
}
function bindThemeSwitch() {
  app.querySelectorAll('[data-theme-choice]').forEach(btn => {
    btn.addEventListener('click', () => {
      setTheme(btn.getAttribute('data-theme-choice'));
      route(true);
    });
  });
}


/* ---------- Aufklapp-Menü oben links (Seitenleiste) ---------- */
let drawerOpen = false;
function drawerEls() {
  if (typeof document === 'undefined' || !document.getElementById) return {};
  return {
    btn: document.getElementById('menu-btn'),
    drawer: document.getElementById('drawer'),
    backdrop: document.getElementById('drawer-backdrop')
  };
}
function drawerUsable(el) {
  return !!(el && el.classList && el.setAttribute && el.addEventListener);
}
/* Ausklappbare Unterordner: Zustand bleibt gespeichert, die
   Gruppe des aktiven Bereichs öffnet sich beim Betreten und
   beim Öffnen des Menüs. Manuell zuklappen geht danach. */
let menuForcedGroup = '';
let menuLastHash = '';
function menuGroupState() {
  const raw = store.get('menuGroups', {}) || {};
  return (raw && typeof raw === 'object' && !Array.isArray(raw))
    ? raw : {};
}
function menuActiveTarget(hash) {
  const h = hash || '#/';
  if (h === '#/' || h === '' || h === '#') return '#/';
  if (h.indexOf('#/finden/verlauf') === 0) return '#/finden/verlauf';
  if (h.indexOf('#/finden') === 0) return '#/finden';
  if (h.indexOf('#/generator/baukasten') === 0)
    return '#/generator/baukasten';
  if (h.indexOf('#/generator/ki') === 0) return '#/generator';
  if (h.indexOf('#/generator') === 0) return '#/generator';
  if (h.indexOf('#/slicer-schnell') === 0 || h.indexOf('#/slicer-grund') === 0) return '#/slicer-schnell';
  if (h.indexOf('#/slicer-alle') === 0) return '#/slicer-alle';
  if (h.indexOf('#/slicer-waehlen') === 0)
    return '#/slicer-waehlen/anycubic';
  
  if (h.indexOf('#/einstellungen/about') === 0)
    return '#/einstellungen/about';
  if (h.indexOf('#/plate') === 0) return '#/plate';
  if (h.indexOf('#/gcode') === 0 || h.indexOf('#/g/') === 0)
    return '#/gcode';
  if (h.indexOf('#/s/') === 0) return slicerDepthOverride === 'all' ? '#/slicer-alle' : '#/slicer-schnell';
  if (h.indexOf('#/homeassistant') === 0) return '#/homeassistant';
  if (h.indexOf('#/printers/anycubic') === 0)
    return '#/printers/anycubic';
  if (h.indexOf('#/printers') === 0) return '#/printers/status';
  if (h.indexOf('#/server/pc') === 0) return '#/server/pc';
  if (h.indexOf('#/server') === 0) return '#/server/handy';
  if (h.indexOf('#/filament') === 0) return '#/filament';
  if (h.indexOf('#/sicherung') === 0) return '#/sicherung';
  if (h.indexOf('#/handbuch') === 0) return '#/handbuch';
  if (h.indexOf('#/einstellungen') === 0) return '#/einstellungen';
  if (h.indexOf('#/mehr') === 0) return '#/mehr';
  if (h.indexOf('#/fav') === 0) return '#/fav';
  if (h.indexOf('#/verlauf') === 0) return '#/verlauf';
  if (h.indexOf('#/bibliothek') === 0 || h.indexOf('#/p/') === 0 ||
      h.indexOf('#/myfolder/') === 0 || h.indexOf('#/v/') === 0)
    return '#/bibliothek';
  return '';
}
function menuActiveGroup(hash) {
  const target = menuActiveTarget(hash);
  const groups = {
    '#/bibliothek': 'bibliothek', '#/fav': 'bibliothek',
    '#/verlauf': 'bibliothek', '#/finden': 'modelle',
    '#/finden/verlauf': 'modelle', '#/generator': 'teile',
    '#/generator/baukasten': 'teile', '#/generator/ki': 'teile',
    '#/slicer-schnell': 'slicen', '#/testdrucke': 'slicen', '#/slicer-alle': 'slicen', '#/plate': 'slicen',
    '#/gcode': 'slicen', '#/printers/status': 'drucker',
    '#/homeassistant': 'drucker', '#/printers/anycubic': 'drucker',
    '#/server/handy': 'server',
    '#/server/pc': 'server', '#/filament': 'mehr',
    '#/sicherung': 'mehr', '#/mehr': 'mehr',
    '#/einstellungen': 'mehr', '#/handbuch': 'mehr',
    '#/einstellungen/about': 'mehr'
  };
  if (target.indexOf('#/slicer-waehlen') === 0) return 'slicen';
  return groups[target] || '';
}
function toggleMenuGroup(id) {
  const state = menuGroupState();
  const panel = typeof document !== 'undefined' &&
    document.getElementById
    ? document.getElementById('drawer-panel-' + id) : null;
  const currentlyOpen = panel ? !panel.hidden : !!state[id];
  state[id] = !currentlyOpen;
  if (menuForcedGroup === id && !state[id]) menuForcedGroup = '';
  store.set('menuGroups', state);
  updateDrawerState();
  return state[id];
}
function scrollToMenuSection(id) {
  setTimeout(() => {
    const el = document.getElementById(id);
    if (el && el.tagName === 'DETAILS') el.open = true;
    if (el && el.scrollIntoView) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, 80);
}

/* ---------- Tablet (v2.9.9) ----------
   Ab 700 px zweispaltig (Bibliothek/Generator/Slicer, CSS),
   ab 1024 px dauerhafte Seitenleiste statt Overlay: Inhalt
   rueckt daneben, kein Backdrop, Zurueck-Taste schliesst sie
   nicht. Menue-Knopf klappt sie ein/aus (Zustand gespeichert).
   Darunter bleibt das Handy-Layout unveraendert. */
const TABLET_MIN_WIDTH = 700;
const TABLET_NAV_MIN_WIDTH = 1024;
function tabletLayoutForWidth(width) {
  if (width >= TABLET_NAV_MIN_WIDTH) return 'tablet-nav';
  if (width >= TABLET_MIN_WIDTH) return 'tablet';
  return 'phone';
}
function isTabletNav() {
  return typeof window !== 'undefined' && !!window.matchMedia &&
    window.matchMedia('(min-width: ' + TABLET_NAV_MIN_WIDTH +
      'px)').matches;
}
function tabletNavCollapsed() {
  return !!store.get('tabletNavCollapsed', false);
}
function updateTabletNav() {
  const tablet = isTabletNav();
  const collapsed = tablet && tabletNavCollapsed();
  if (typeof document !== 'undefined' && document.body &&
      document.body.classList) {
    document.body.classList.toggle('tablet-nav', tablet);
    document.body.classList.toggle('tablet-nav-collapsed',
      collapsed);
    if (tablet) document.body.classList.remove('drawer-open');
  }
  if (tablet) {
    const els = drawerEls();
    if (els.backdrop) {
      if (els.backdrop.classList) els.backdrop.classList.remove('on');
      els.backdrop.hidden = true;
    }
    if (els.drawer && els.drawer.setAttribute) {
      els.drawer.setAttribute('aria-hidden', collapsed);
    }
    if (drawerUsable(els.btn)) {
      els.btn.setAttribute('aria-expanded', !collapsed);
      els.btn.setAttribute('aria-label', collapsed
        ? 'Seitenmenü einblenden' : 'Seitenmenü ausblenden');
    }
  }
  return tablet;
}
function setTabletNavCollapsed(collapsed) {
  store.set('tabletNavCollapsed', !!collapsed);
  updateTabletNav();
}
function updateDrawerState() {
  const els = drawerEls();
  /* Modus-Stufen im Menü + große Schrift in Einfach
     (body.easy-mode) immer synchron. */
  const easy = typeof isEasyMode !== 'function' || isEasyMode();
  if (typeof document !== 'undefined' && document.body &&
      document.body.classList) {
    document.body.classList.toggle('easy-mode', easy);
    if (typeof uiMode === 'function') {
      document.body.dataset.uiMode = uiMode();
    }
  }
  if (typeof document !== 'undefined' && document.querySelectorAll) {
    /* Menü-Einträge nach Modus-Stufe (data-menu-level);
       kein Modus-Schalter im Menü. */
    document.querySelectorAll('[data-menu-level]').forEach(b => {
      const min = b.getAttribute('data-menu-level');
      const show = typeof modeAtLeastHere !== 'function' ||
        modeAtLeastHere(min);
      b.style.display = show ? '' : 'none';
    });
  }
  if (typeof document !== 'undefined' && document.querySelectorAll) {
    const hash = (typeof location !== 'undefined' && location.hash) || '#/';
    const activeTarget = menuActiveTarget(hash);
    const activeGroup = menuActiveGroup(hash);
    if (hash !== menuLastHash) {
      menuLastHash = hash;
      menuForcedGroup = activeGroup;
    }
    document.querySelectorAll('[data-drawer-nav]').forEach(b => {
      const target = b.getAttribute('data-drawer-nav');
      const on = target === activeTarget;
      if (b.classList) b.classList.toggle('active', on);
      if (b.setAttribute) {
        if (on) b.setAttribute('aria-current', 'page');
        else if (b.removeAttribute) b.removeAttribute('aria-current');
      }
    });
    const savedGroups = menuGroupState();
    document.querySelectorAll('[data-menu-group]').forEach(group => {
      const id = group.getAttribute('data-menu-group');
      const open = menuForcedGroup === id || savedGroups[id] === true;
      if (group.classList) {
        group.classList.toggle('open', open);
        group.classList.toggle('active', id === activeGroup);
      }
      const head = group.querySelector
        ? group.querySelector('[data-drawer-group]') : null;
      const panel = group.querySelector
        ? group.querySelector('.drawer-panel') : null;
      if (head && head.setAttribute) {
        head.setAttribute('aria-expanded', open);
      }
      if (head && head.classList) {
        head.classList.toggle('active', id === activeGroup);
      }
      if (panel) panel.hidden = !open;
    });
  }
  if (isTabletNav()) {
    updateTabletNav();
  } else {
    if (drawerUsable(els.btn)) {
      els.btn.setAttribute('aria-expanded', drawerOpen);
      els.btn.setAttribute('aria-label',
        drawerOpen ? 'Menü schließen' : 'Menü öffnen');
    }
    if (els.drawer && els.drawer.setAttribute) {
      els.drawer.setAttribute('aria-hidden', !drawerOpen);
    }
  }
}
function openDrawer() {
  if (isTabletNav()) { setTabletNavCollapsed(false); return; }
  const els = drawerEls();
  if (!drawerUsable(els.drawer)) return;
  drawerOpen = true;
  menuForcedGroup = menuActiveGroup(
    (typeof location !== 'undefined' && location.hash) || '#/');
  if (els.backdrop) {
    els.backdrop.hidden = false;
    // erst sichtbar machen, dann einblenden (Animation)
    requestAnimationFrame(() => {
      if (els.backdrop.classList) els.backdrop.classList.add('on');
    });
  }
  els.drawer.classList.add('on');
  if (document.body && document.body.classList) {
    document.body.classList.add('drawer-open');
  }
  updateDrawerState();
}
function closeDrawer() {
  /* Tablet: Seitenleiste bleibt stehen (Navigation schliesst
     sie nicht), Einklappen geht nur ueber den Menue-Knopf. */
  if (isTabletNav()) return false;
  const els = drawerEls();
  const wasOpen = drawerOpen;
  drawerOpen = false;
  if (els.drawer && els.drawer.classList) els.drawer.classList.remove('on');
  if (els.backdrop) {
    if (els.backdrop.classList) els.backdrop.classList.remove('on');
    els.backdrop.hidden = true;
  }
  if (typeof document !== 'undefined' && document.body &&
      document.body.classList) {
    document.body.classList.remove('drawer-open');
  }
  updateDrawerState();
  return wasOpen;
}
if (typeof window !== 'undefined') {
  window.__drawerOpen = function () {
    return !isTabletNav() && drawerOpen;
  };
  window.__tabletLayoutForWidth = tabletLayoutForWidth;
  window.__closeDrawer = function () { return closeDrawer(); };
}
function updateMenuButton() {
  const els = drawerEls();
  if (!els.btn) return;
  const hash = (typeof location !== 'undefined' && location.hash) || '#/';
  const main = hash === '#/' || hash === '' || hash === '#' ||
    hash.indexOf('#/fav') === 0 || hash.indexOf('#/printers') === 0 ||
    hash.indexOf('#/server') === 0 ||
    hash.indexOf('#/ersteinrichtung') === 0 ||
    hash.indexOf('#/mehr') === 0 ||
    hash.indexOf('#/bibliothek') === 0 ||
    hash.indexOf('#/finden') === 0 ||
    hash === '#/generator' ||
    hash.indexOf('#/einstellungen') === 0 ||
    hash.indexOf('#/handbuch') === 0 ||
    hash.indexOf('#/plate') === 0 ||
    hash.indexOf('#/gcode') === 0 ||
    hash.indexOf('#/slicer-schnell') === 0 || hash.indexOf('#/slicer-alle') === 0 || hash.indexOf('#/slicer-grund') === 0 ||
    hash.indexOf('#/slicer-waehlen') === 0 ||
    hash.indexOf('#/generator') === 0 ||
    hash.indexOf('#/filament') === 0 ||
    hash.indexOf('#/verlauf') === 0 ||
    hash.indexOf('#/sicherung') === 0 ||
    hash.indexOf('#/homeassistant') === 0;
  const tablet = isTabletNav();
  els.btn.hidden = tablet ? false : !main;
  // Kopfzeile reserviert links Platz für den Knopf (keine Überlappung)
  if (typeof document !== 'undefined' && document.body &&
      document.body.classList) {
    document.body.classList.toggle('has-menu', main || tablet);
  }
  if (!main && drawerOpen && !tablet) closeDrawer();
  updateDrawerState();
}
function initDrawer() {
  const els = drawerEls();
  if (!drawerUsable(els.btn) || !drawerUsable(els.drawer)) return;
  els.btn.addEventListener('click', () => {
    if (isTabletNav()) {
      setTabletNavCollapsed(!tabletNavCollapsed());
    } else if (drawerOpen) closeDrawer();
    else openDrawer();
  });
  updateTabletNav();
  if (typeof window !== 'undefined' && window.addEventListener) {
    let tabletResizeTimer = null;
    window.addEventListener('resize', () => {
      if (tabletResizeTimer) clearTimeout(tabletResizeTimer);
      tabletResizeTimer = setTimeout(() => {
        updateTabletNav();
        updateMenuButton();
      }, 80);
    });
    window.addEventListener('orientationchange', () => {
      setTimeout(() => { updateTabletNav(); updateMenuButton(); }, 80);
    });
  }
  if (els.backdrop && els.backdrop.addEventListener) {
    els.backdrop.addEventListener('click', closeDrawer);
  }
  document.querySelectorAll('[data-drawer-group]').forEach(b => {
    b.addEventListener('click', () => {
      toggleMenuGroup(b.getAttribute('data-drawer-group'));
    });
  });
  document.querySelectorAll('[data-drawer-nav]').forEach(b => {
    b.addEventListener('click', () => {
      const target = b.getAttribute('data-drawer-nav');
      closeDrawer();
      state.query = '';
      if ((location.hash || '#/') === target) route(true);
      else location.hash = target;
    });
  });
  document.querySelectorAll('[data-drawer-action]').forEach(b => {
    b.addEventListener('click', () => {
      closeDrawer();
      if (b.getAttribute('data-drawer-action') === 'import') {
        if ((location.hash || '#/') !== '#/bibliothek') {
          location.hash = '#/bibliothek';
        }
        setTimeout(() => {
          if (typeof startImport === 'function') startImport(null);
        }, 60);
      }
    });
  });
  // Wischen vom linken Rand öffnet, Wischen nach links schließt.
  let touchX = null, touchY = null, fromEdge = false;
  document.addEventListener('touchstart', ev => {
    const t = ev.touches && ev.touches[0];
    if (!t) return;
    touchX = t.clientX; touchY = t.clientY;
    fromEdge = touchX <= 28;
  }, { passive: true });
  document.addEventListener('touchmove', ev => {
    if (isTabletNav()) return;
    const t = ev.touches && ev.touches[0];
    if (!t || touchX === null) return;
    const dx = t.clientX - touchX;
    const dy = Math.abs(t.clientY - touchY);
    if (dy > 60) { touchX = null; return; }
    if (!drawerOpen && fromEdge && dx > 64) { openDrawer(); touchX = null; }
    else if (drawerOpen && dx < -64) { closeDrawer(); touchX = null; }
  }, { passive: true });
  document.addEventListener('touchend', () => { touchX = null; },
    { passive: true });
  // Sticky Kopfzeile schrumpft beim Scrollen kompakt zusammen
  // (nur Titel + Menü-Knopf), Inhalt scrollt darunter durch.
  // v2.5.3: Die eingesparte Höhe wird als --header-collapse
  // ausgeglichen, sonst ändert sich die Dokumenthöhe, der
  // Inhalt springt und die Zeile klappt im Wechsel auf/zu
  // (des Nutzers Video). Hysterese (kompakt ab 24, groß erst
  // wieder bei <= 8) verhindert Flackern an der Schwelle.
  if (typeof window !== 'undefined' && window.addEventListener) {
    let headerCompact = false;
    const setCollapse = px => {
      if (document.documentElement &&
          document.documentElement.style &&
          document.documentElement.style.setProperty) {
        document.documentElement.style.setProperty(
          '--header-collapse', px + 'px');
      }
    };
    const applyScrollHeader = () => {
      if (!document.body || !document.body.classList) return;
      const y = window.scrollY || 0;
      const next = headerCompact ? y > 8 : y > 24;
      if (next === headerCompact) return;
      const head = document.querySelector ?
        document.querySelector('header.top') : null;
      const before = head ? head.offsetHeight : 0;
      headerCompact = next;
      document.body.classList.toggle('scrolled', next);
      if (head && next) {
        setCollapse(Math.max(0, before - head.offsetHeight));
      } else {
        setCollapse(0);
      }
    };
    // Direkt im Scroll-Ereignis umschalten (kein rAF-Verzug):
    // Gemessen wird nur beim Schwellenwechsel, sonst ist das
    // nur ein Zahlenvergleich und kostet nichts.
    const onScroll = () => { applyScrollHeader(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    // Drehen/Größenwechsel: Ausgleich neu messen (synchron,
    // vor dem nächsten Bild, also ohne sichtbares Flackern).
    window.addEventListener('resize', () => {
      if (!headerCompact || !document.querySelector) return;
      const head = document.querySelector('header.top');
      if (!head) return;
      document.body.classList.remove('scrolled');
      const expanded = head.offsetHeight;
      document.body.classList.add('scrolled');
      setCollapse(Math.max(0, expanded - head.offsetHeight));
    }, { passive: true });
    // Neue Seite von oben: Kopfzeile wieder groß, kein alter
    // Ausgleich aus der vorherigen Ansicht.
    window.__resetScrollHeader = () => {
      headerCompact = false;
      if (document.body && document.body.classList) {
        document.body.classList.remove('scrolled');
      }
      setCollapse(0);
    };
    applyScrollHeader();
  }
  updateMenuButton();
}

const favFolders = new Set(store.get('favFolders', []));
const favFiles = new Set(store.get('favFiles', []));
const state = {
  tab: 'folders',          // 'folders' | 'files'
  query: '',
  format: 'Alle',          // 'Alle' | 'STL' | '3MF'
  sort: store.get('sort', 'name'),
  view: store.get('view', 'list')  // 'list' | 'grid'
};
function saveFavs() {
  store.set('favFolders', Array.from(favFolders));
  store.set('favFiles', Array.from(favFiles));
}

/* ---------- Hilfen ---------- */
function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0).replace('.', ',') + ' KB';
  return (bytes / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
}
function prettyName(file) {
  let n = file.replace(/\.(stl|3mf|gcode|gco)$/i, '').replace(/[_-]+/g, ' ').trim();
  n = n.replace(/\bv(\d+)\b/gi, 'v$1');
  return n.charAt(0).toUpperCase() + n.slice(1);
}
function fileFormat(file) {
  if (file.format) return file.format;
  if (/\.3mf$/i.test(file.name)) return '3MF';
  if (/\.(gcode|gco)$/i.test(file.name)) return 'GCODE';
  return 'STL';
}
function allEntries() {
  const out = [];
  DATA.projects.forEach(p => p.files.forEach((f, i) => out.push({ p: p, f: f, i: i })));
  return out;
}
function projectSize(p) { return p.files.reduce((a, f) => a + f.size, 0); }
function formatCounts(files) {
  const c = { STL: 0, '3MF': 0, GCODE: 0 };
  files.forEach(f => { c[fileFormat(f)]++; });
  return c;
}
function matchesQuery(text) {
  return !state.query || text.toLowerCase().includes(state.query);
}
function sortEntries(entries) {
  const byName = (a, b) => a.f.name.localeCompare(b.f.name, 'de', { numeric: true });
  if (state.sort === 'size-desc') entries.sort((a, b) => b.f.size - a.f.size || byName(a, b));
  else if (state.sort === 'size-asc') entries.sort((a, b) => a.f.size - b.f.size || byName(a, b));
  else entries.sort(byName);
  return entries;
}
function sortProjects(projects) {
  const byName = (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true });
  if (state.sort === 'size-desc') projects.sort((a, b) => projectSize(b) - projectSize(a) || byName(a, b));
  else if (state.sort === 'size-asc') projects.sort((a, b) => projectSize(a) - projectSize(b) || byName(a, b));
  else projects.sort(byName);
  return projects;
}
function entrySearchText(e) {
  const meta = typeof metaForKey === 'function'
    ? metaForKey(e.f.path) : { tags: [], note: '' };
  return [e.f.name, e.f.title || '', e.f.desc || '', e.f.tags || '',
    e.p.name, e.p.description || '',
    (meta.tags || []).join(' '), meta.note || '']
    .join(' ').toLowerCase();
}
function visibleEntries(entries) {
  return sortEntries(entries.filter(e =>
    (state.format === 'Alle' || fileFormat(e.f) === state.format) &&
    (!state.query || matchesSearch(entrySearchText(e), state.query))));
}
function visibleProjects() {
  return sortProjects(DATA.projects.filter(p =>
    (state.format === 'Alle' || p.files.some(f => fileFormat(f) === state.format)) &&
    (!state.query || matchesQuery(p.name) ||
      p.files.some(f => matchesSearch(
        entrySearchText({ p: p, f: f }), state.query)))));
}

/* ---------- Bausteine ---------- */
function starButton(kind, key, isFav, extraClass) {
  return '<button class="star' + (isFav ? ' fav' : '') + (extraClass ? ' ' + extraClass : '') +
    '" data-star-kind="' + kind + '" data-star-key="' + esc(key) + '"' +
    ' aria-label="' + (isFav ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen') +
    '" aria-pressed="' + isFav + '">★</button>';
}
function thumbHtml(src, format, alt) {
  if (!appSettings().thumbs) {
    return '<span class="thumb thumb-compact">' +
      '<span class="fmt-badge">' + format + '</span></span>';
  }
  return '<span class="thumb"><span class="fmt-badge">' + format + '</span>' +
    '<img src="' + esc(src) + '" alt="' + esc(alt) + '" loading="lazy" decoding="async"></span>';
}
function folderCard(p) {
  const counts = formatCounts(p.files);
  const chips = ['STL', '3MF'].filter(f => counts[f] > 0)
    .map(f => '<span class="chip">' + f + ' ' + counts[f] + '</span>').join('');
  return '<article class="card" data-project="' + esc(p.id) + '" tabindex="0">' +
    thumbHtml(p.thumb, p.thumbFormat || 'STL', 'Vorschau: ' + p.name) +
    '<span class="body"><span class="title-row"><span class="title">' + esc(p.name) + '</span>' +
    starButton('folder', p.id, favFolders.has(p.id)) + '</span>' +
    '<span class="meta">' + p.files.length + (p.files.length === 1 ? ' Datei' : ' Dateien') +
    ' · ' + fmtSize(projectSize(p)) + '</span>' +
    (p.description ? '<span class="meta">' + esc(p.description) + '</span>' : '') +
    '<span class="badges"><span class="badge-folder">ORDNER</span>' + chips + '</span>' +
    '</span></article>';
}
function fileCard(e, showProject) {
  const fmt = fileFormat(e.f);
  return '<article class="card file-card" data-open="' + esc(e.p.id) + '/' + esc(e.i) + '" tabindex="0">' +
    thumbHtml(e.f.thumb, fmt, 'Vorschau: ' + prettyName(e.f.name)) +
    '<span class="body"><span class="title-row"><span class="title">' + esc(prettyName(e.f.name)) + '</span>' +
    starButton('file', e.f.path, favFiles.has(e.f.path)) + '</span>' +
    '<span class="meta">' + esc(e.f.name) + ' · ' + fmtSize(e.f.size) +
    (showProject ? '<br>' + esc(e.p.name) : '') + '</span>' +
    (e.f.desc ? '<span class="meta">' + esc(e.f.desc) + '</span>' : '') +
    '<span class="badges"><span class="chip">' + fmt + '</span></span>' +
    '</span></article>';
}
function cardsHtml(cards, emptyText) {
  if (!cards.length) return '<div class="empty">' + emptyText + '</div>';
  return '<div class="cards' + (state.view === 'grid' ? ' grid' : '') + '">' + cards.join('') + '</div>';
}
function toolbarHtml(placeholder) {
  const chips = ['Alle', 'STL', '3MF', 'GCODE'].map(f =>
    '<button class="chip-btn' + (state.format === f ? ' active' : '') +
    '" data-format="' + f + '">' + (f === 'GCODE' ? 'G-Code' : f) +
    '</button>').join('');
  const sorts = [['name', 'Name A–Z'], ['size-desc', 'Größe ↓'], ['size-asc', 'Größe ↑']]
    .map(s => '<option value="' + s[0] + '"' + (state.sort === s[0] ? ' selected' : '') +
      '>' + s[1] + '</option>').join('');
  return '<input class="search" id="search" type="search" placeholder="' + esc(placeholder) +
    '" value="' + esc(state.query) + '" autocomplete="off">' +
    '<div class="toolbar"><span class="chips">' + chips + '</span>' +
    '<select id="sort" aria-label="Sortierung">' + sorts + '</select>' +
    '<span class="view-toggle">' +
    '<button data-view="list" class="' + (state.view === 'list' ? 'active' : '') + '" aria-label="Listenansicht">☰</button>' +
    '<button data-view="grid" class="' + (state.view === 'grid' ? 'active' : '') + '" aria-label="Rasteransicht">▦</button>' +
    '</span></div>';
}
function bottomNav(active) {
  return ''; // v2.2.2: keine untere Navigation, nur Seitenmenü oben links
}
function statsHtml() {
  const entries = allEntries();
  const counts = formatCounts(entries.map(e => e.f));
  const cell = (num, lbl) => '<div class="stat"><div class="num">' + num +
    '</div><div class="lbl">' + lbl + '</div></div>';
  return '<section class="stats" aria-label="Statistik">' +
    cell(DATA.projects.length, 'Projektordner') +
    cell(entries.length, 'Alle Dateien') +
    cell(counts.STL, 'STL') +
    cell(counts['3MF'], '3MF') + '</section>';
}

/* ---------- Ereignisse ---------- */
function rerender(keepScroll, keepSearchFocus) {
  const y = window.scrollY;
  const input = document.getElementById('search');
  const pos = input ? input.selectionStart : null;
  route(true);
  if (keepScroll) window.scrollTo(0, y);
  if (keepSearchFocus) {
    const again = document.getElementById('search');
    if (again) {
      again.focus();
      try { again.setSelectionRange(pos, pos); } catch (e) { /* egal */ }
    }
  }
}
function bindCommon() {
  app.querySelectorAll('[data-open]').forEach(el => {
    el.addEventListener('click', () => { location.hash = '#/v/' + el.getAttribute('data-open'); });
  });
  app.querySelectorAll('[data-open-my]').forEach(el => {
    el.addEventListener('click', () => {
      location.hash = el.getAttribute('data-open-my');
    });
  });
  app.querySelectorAll('[data-myfolder]').forEach(el => {
    el.addEventListener('click', () => {
      state.query = '';
      location.hash = '#/myfolder/' + el.getAttribute('data-myfolder');
    });
  });
  app.querySelectorAll('[data-project]').forEach(el => {
    el.addEventListener('click', () => {
      state.query = '';
      location.hash = '#/p/' + el.getAttribute('data-project');
    });
  });
  app.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', () => {
      state.query = '';
      location.hash = el.getAttribute('data-nav');
    });
  });
  app.querySelectorAll('[data-star-kind]').forEach(el => {
    el.addEventListener('click', ev => {
      ev.stopPropagation();
      const set = el.getAttribute('data-star-kind') === 'folder' ? favFolders : favFiles;
      const key = el.getAttribute('data-star-key');
      if (set.has(key)) set.delete(key); else set.add(key);
      saveFavs();
      if (document.getElementById('gl')) {
        el.classList.toggle('fav', set.has(key));
        el.setAttribute('aria-pressed', set.has(key));
      } else {
        rerender(true, false);
      }
    });
  });
  app.querySelectorAll('[data-tab]').forEach(el => {
    el.addEventListener('click', () => { state.tab = el.getAttribute('data-tab'); rerender(false, false); });
  });
  app.querySelectorAll('[data-format]').forEach(el => {
    el.addEventListener('click', () => { state.format = el.getAttribute('data-format'); rerender(true, false); });
  });
  app.querySelectorAll('[data-view]').forEach(el => {
    el.addEventListener('click', () => {
      state.view = el.getAttribute('data-view');
      store.set('view', state.view);
      rerender(true, false);
    });
  });
  const sort = document.getElementById('sort');
  if (sort) sort.addEventListener('change', () => {
    state.sort = sort.value;
    store.set('sort', state.sort);
    rerender(true, false);
  });
  const input = document.getElementById('search');
  if (input) {
    let searchTimer = null;
    input.addEventListener('input', () => {
      const value = input.value;
      if (searchTimer) clearTimeout(searchTimer);
      /* Kurz sammeln statt bei jedem Zeichen die ganze
         Bibliothek neu zu bauen. */
      searchTimer = setTimeout(() => {
        state.query = value.trim().toLowerCase();
        rerender(false, true);
      }, 120);
    });
  }
}

/* ---------- Seiten ---------- */
/* Start (v2.5.3): Einfach = große Hauptwege, Experte =
   Bibliothek wie bisher. Bibliothek bleibt immer unter
   #/bibliothek erreichbar. */
function renderHome() {
  if ((typeof isEasyMode !== 'function' || isEasyMode()) &&
      typeof renderEasyHome === 'function') {
    renderEasyHome();
    return;
  }
  renderLibrary();
}
function renderLibrary() {
  let html = '<header class="top"><div class="eyebrow">Bibliothek · v2.10.16</div>' +
    '<h1>Bibliothek</h1>' +
    '<div class="sub">Deine 3D-Druckdateien, sortiert nach Projekten.</div></header>' +
    (typeof easyStepsHtml === 'function' &&
     (typeof isEasyMode !== 'function' || isEasyMode())
      ? easyStepsHtml(1) : '') +
    (typeof xyzTestCardHtml === 'function'
      ? xyzTestCardHtml('library') : '') +
    (typeof haOverviewHtml === 'function' ? haOverviewHtml() : '') +
    statsHtml() +
    importActionsHtml() +
    '<div class="section-head"><h2>Ordnerübersicht</h2>' +
    '<span class="tabs">' +
    '<button data-tab="folders" class="' + (state.tab === 'folders' ? 'active' : '') + '">Ordner</button>' +
    '<button data-tab="files" class="' + (state.tab === 'files' ? 'active' : '') + '">Dateien</button>' +
    '</span></div>' +
    toolbarHtml('Suchen: Test, XYZ, Name, Ordner, Tags …');
  if (state.tab === 'folders') {
    const cards = visibleProjects().map(folderCard).join('') +
      ownFolderCardsHtml();
    html += cards
      ? '<div class="cards' + (state.view === 'grid' ? ' grid' : '') +
        '">' + cards + '</div>'
      : '<div class="empty">Kein Ordner gefunden. Versuch es mit ' +
        'einem anderen Begriff oder Filter.</div>';
  } else {
    const allVisible = visibleEntries(allEntries());
    const cards = allVisible.slice(0, 80)
      .map(e => fileCard(e, true)).join('') + importedFileCardsHtml() +
      (allVisible.length > 80
        ? '<p class="guide-note">' + allVisible.length +
          ' Dateien – erste 80 gezeigt. Suche eingrenzen.</p>' : '');
    html += cards
      ? '<div class="cards' + (state.view === 'grid' ? ' grid' : '') +
        '">' + cards + '</div>'
      : '<div class="empty">Keine Datei gefunden. Versuch es mit ' +
        'einem anderen Begriff oder Filter.</div>';
  }
  html += (typeof helpBarHtml === 'function'
      ? helpBarHtml('erste-schritte') : '') +
    '<p class="local-note">Archiv bleibt lokal · Cloud nur für den Drucker-Status</p>' + bottomNav('library');
  app.innerHTML = html;
  bindCommon();
  if (typeof bindHelpBar === 'function') bindHelpBar();
  bindImportActions();
  if (typeof bindTestPrintCards === 'function') {
    bindTestPrintCards(app);
  }
  if (typeof bindHaOverview === 'function') bindHaOverview();
}

function renderFavorites() {
  const folders = sortProjects(DATA.projects.filter(p => favFolders.has(p.id) &&
    (state.format === 'Alle' || p.files.some(f => fileFormat(f) === state.format)) &&
    (!state.query || matchesQuery(p.name) ||
      p.files.some(f => matchesSearch(
        entrySearchText({ p: p, f: f }), state.query)))));
  const files = visibleEntries(allEntries().filter(e => favFiles.has(e.f.path)));
  const myFavFolders = myFolders().filter(f => favFolders.has('myfolder:' + f.id));
  const myFavFiles = filterMyFiles(
    myFiles().filter(f => favFiles.has('my:' + f.id)),
    myFolders(), fileMetaMap(), state.query, state.format);
  let html = '<header class="top"><div class="eyebrow">Bibliothek · v2.10.16</div>' +
    '<h1>Favoriten</h1>' +
    '<div class="sub">Deine markierten Ordner und Dateien.</div></header>' +
    toolbarHtml('Favoriten suchen …');
  if (!favFolders.size && !favFiles.size &&
      !myFavFolders.length && !myFavFiles.length) {
    html += '<div class="empty">Noch keine Favoriten.<br>' +
      'Tippe bei einem Ordner oder einer Datei auf den Stern ☆, dann taucht er hier auf.</div>';
  } else {
    if (folders.length || myFavFolders.length) {
      const ownCards = myFavFolders.map(f => ownFolderCard(f,
        myFiles().filter(x => x.folderId === f.id).length,
        myFiles().filter(x => x.folderId === f.id)
          .reduce((a, x) => a + (x.size || 0), 0))).join('');
      html += '<h3 class="group-title">Ordner</h3>' +
        '<div class="cards' + (state.view === 'grid' ? ' grid' : '') + '">' +
        folders.map(folderCard).join('') + ownCards + '</div>';
    }
    if (files.length || myFavFiles.length) {
      html += '<h3 class="group-title">Dateien</h3>' +
        '<div class="cards' + (state.view === 'grid' ? ' grid' : '') + '">' +
        files.map(e => fileCard(e, true)).join('') +
        myFavFiles.map(f => myFileCard(f, true)).join('') + '</div>';
    }
    if (!folders.length && !files.length &&
        !myFavFolders.length && !myFavFiles.length) {
      html += '<div class="empty">Keine Favoriten für diese Suche oder diesen Filter.</div>';
    }
  }
  html += '<p class="local-note">Archiv bleibt lokal · Cloud nur für den Drucker-Status</p>' + bottomNav('fav');
  app.innerHTML = html;
  bindCommon();
}

function renderProject(id) {
  const p = DATA.projects.find(x => x.id === id);
  if (!p) { location.hash = '#/'; return; }
  const counts = formatCounts(p.files);
  const chips = ['STL', '3MF'].filter(f => counts[f] > 0)
    .map(f => '<span class="chip">' + f + ' ' + counts[f] + '</span>').join('');
  const entries = visibleEntries(p.files.map((f, i) => ({ p: p, f: f, i: i })));
  app.innerHTML =
    '<button class="back" id="back">‹ Bibliothek</button>' +
    '<article class="card project-head">' +
    thumbHtml(p.thumb, p.thumbFormat || 'STL', 'Vorschau: ' + p.name) +
    '<span class="body"><span class="title-row"><span class="title">' + esc(p.name) + '</span>' +
    starButton('folder', p.id, favFolders.has(p.id)) + '</span>' +
    '<span class="meta">' + p.files.length + (p.files.length === 1 ? ' Datei' : ' Dateien') +
    ' · ' + fmtSize(projectSize(p)) + '</span>' +
    (p.description ? '<span class="meta">' + esc(p.description) + '</span>' : '') +
    '<span class="badges"><span class="badge-folder">ORDNER</span>' + chips + '</span>' +
    '</span></article>' +
    '<div class="section-head"><h2>Dateien</h2></div>' +
    toolbarHtml('In diesem Ordner suchen …') +
    cardsHtml(entries.map(e => fileCard(e, false)),
      'Keine Datei gefunden. Versuch es mit einem anderen Begriff oder Filter.') +
    '<p class="local-note">Archiv bleibt lokal · Cloud nur für den Drucker-Status</p>' + bottomNav('library');
  document.getElementById('back').addEventListener('click', () => history.back());
  bindCommon();
}

/* ---------- 3D-Ansicht (WebGL) ---------- */
function base64ToBuffer(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

const VS = `
attribute vec3 aPos; attribute vec3 aNorm;
uniform mat4 uMVP; uniform mat3 uNM;
varying vec3 vNorm;
void main(){ vNorm = uNM * aNorm; gl_Position = uMVP * vec4(aPos,1.0); }`;
const FS = `
precision mediump float;
varying vec3 vNorm;
uniform float uBright;
void main(){
  vec3 n = normalize(vNorm);
  if (!gl_FrontFacing) n = -n;
  vec3 l1 = normalize(vec3(0.5, 0.8, 0.9));
  vec3 l2 = normalize(vec3(-0.7, -0.3, 0.5));
  float d1 = max(dot(n, l1), 0.0);
  float d2 = max(dot(n, l2), 0.0) * 0.35;
  vec3 base = vec3(0.075, 0.24, 0.27) * uBright;
  vec3 col = base * (0.5 + 0.95 * d1 + d2);
  col += vec3(0.10, 0.05, 0.01) * pow(1.0 - abs(n.z), 2.0);
  gl_FragColor = vec4(col, 1.0);
}`;
const VS_GRID = `
attribute vec3 aPos; uniform mat4 uMVP;
void main(){ gl_Position = uMVP * vec4(aPos,1.0); }`;
const FS_GRID = `
precision mediump float;
void main(){ gl_FragColor = vec4(0.55, 0.62, 0.55, 1.0); }`;

function mat4Perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
function mat4Mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function mat4RotX(a) { const c = Math.cos(a), s = Math.sin(a); return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; }
function mat4RotY(a) { const c = Math.cos(a), s = Math.sin(a); return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; }
function mat4Trans(x, y, z) { return [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1]; }

function createViewer(canvas, geo) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true });
  if (!gl) throw new Error('3D wird auf diesem Gerät nicht unterstützt.');
  function program(vsSrc, fsSrc) {
    function shader(type, src) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(prog);
    return prog;
  }
  const prog = program(VS, FS);
  const progGrid = program(VS_GRID, FS_GRID);

  // Modell auf Einheitskugel normalisieren (Z bleibt oben)
  const radius = Math.max(geo.size[0], geo.size[1], geo.size[2]) / 2 || 1;
  const pos = new Float32Array(geo.positions.length);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = (geo.positions[i] - geo.center[0]) / radius;
    pos[i + 1] = (geo.positions[i + 2] - geo.center[2]) / radius; // Z -> oben
    pos[i + 2] = -(geo.positions[i + 1] - geo.center[1]) / radius;
  }
  const nrm = new Float32Array(geo.normals.length);
  for (let i = 0; i < nrm.length; i += 3) {
    nrm[i] = geo.normals[i]; nrm[i + 1] = geo.normals[i + 2]; nrm[i + 2] = -geo.normals[i + 1];
  }
  // Raster-Boden unter dem Modell, dreht sich mit
  const floorY = (geo.min[2] - geo.center[2]) / radius - 0.02;
  const gridPts = [];
  for (let g = -1.2; g <= 1.201; g += 0.3) {
    gridPts.push(g, floorY, -1.2, g, floorY, 1.2);
    gridPts.push(-1.2, floorY, g, 1.2, floorY, g);
  }
  function makeBuffer(data) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return b;
  }
  const posBuf = makeBuffer(pos);
  const nrmBuf = makeBuffer(nrm);
  const gridBuf = makeBuffer(new Float32Array(gridPts));
  function bindAttrib(progObj, buffer, name) {
    const loc = gl.getAttribLocation(progObj, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
  }
  gl.enable(gl.DEPTH_TEST);

  const stateV = { yaw: -0.6, pitch: 0.55, dist: 3.4, panX: 0, panY: 0 };
  const home = Object.assign({}, stateV);
  let raf = 0;

  function draw() {
    raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const model = mat4Mul(mat4RotX(stateV.pitch), mat4RotY(stateV.yaw));
    const view = mat4Trans(stateV.panX, stateV.panY, -stateV.dist);
    const proj = mat4Perspective(0.8, w / h, 0.1, 100);
    const mvp = mat4Mul(proj, mat4Mul(view, model));
    // Raster-Boden
    gl.useProgram(progGrid);
    gl.uniformMatrix4fv(gl.getUniformLocation(progGrid, 'uMVP'), false, mvp);
    bindAttrib(progGrid, gridBuf, 'aPos');
    gl.drawArrays(gl.LINES, 0, gridPts.length / 3);
    // Modell
    gl.useProgram(prog);
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uMVP'), false, mvp);
    gl.uniform1f(gl.getUniformLocation(prog, 'uBright'),
      document.documentElement &&
      document.documentElement.dataset.theme === 'dunkel' ? 1.7 : 1.0);
    gl.uniformMatrix3fv(gl.getUniformLocation(prog, 'uNM'), false, [
      model[0], model[1], model[2], model[4], model[5], model[6], model[8], model[9], model[10]
    ]);
    bindAttrib(prog, posBuf, 'aPos');
    bindAttrib(prog, nrmBuf, 'aNorm');
    gl.drawArrays(gl.TRIANGLES, 0, geo.triangles * 3);
  }
  function requestDraw() { if (!raf) raf = requestAnimationFrame(draw); }

  const pointers = new Map();
  let lastPinch = 0, lastMid = null;
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    lastPinch = 0; lastMid = null;
  });
  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      stateV.yaw += dx * 0.01;
      stateV.pitch = Math.max(-1.5, Math.min(1.5, stateV.pitch + dy * 0.01));
    } else if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      const pinch = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      if (lastPinch > 0) stateV.dist = Math.max(1.4, Math.min(10, stateV.dist * lastPinch / pinch));
      if (lastMid) { stateV.panX += (mid.x - lastMid.x) * 0.004; stateV.panY -= (mid.y - lastMid.y) * 0.004; }
      lastPinch = pinch; lastMid = mid;
    }
    requestDraw();
  });
  function endPointer(e) { pointers.delete(e.pointerId); lastPinch = 0; lastMid = null; }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    stateV.dist = Math.max(1.4, Math.min(10, stateV.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
    requestDraw();
  }, { passive: false });
  window.addEventListener('resize', requestDraw);
  requestDraw();

  return {
    reset: function () { Object.assign(stateV, home); requestDraw(); },
    destroy: function () { window.removeEventListener('resize', requestDraw); if (raf) cancelAnimationFrame(raf); }
  };
}

async function renderViewer(projectId, index) {
  if (projectId === 'my') { renderImportedViewer(index); return; }
  const p = DATA.projects.find(x => x.id === projectId);
  const file = p && p.files[Number(index)];
  if (!file) { location.hash = '#/'; return; }
  const fmt = fileFormat(file);
  app.innerHTML =
    '<section class="viewer-window">' +
    '<div class="viewer-head"><span class="grow">' +
    '<div class="eyebrow">Interaktive Vorschau</div>' +
    '<h2>' + esc(prettyName(file.name)) + '</h2>' +
    '<div class="meta">' + esc(file.name) + ' · ' + esc(p.name) + '</div></span>' +
    starButton('file', file.path, favFiles.has(file.path), 'icon-btn') +
    '<button class="icon-btn" id="close" aria-label="Vorschau schließen">✕</button></div>' +
    '<div class="viewer-wrap"><canvas id="gl"></canvas>' +
    '<div class="hint">Ziehen: drehen · Pinch: zoomen · Zwei Finger: verschieben</div></div>' +
    '</section>' +
    '<div class="info" id="info"><div class="row"><span class="k">Modell wird geladen …</span></div></div>' +
    '<div class="actions"><button class="btn" id="reset">Ansicht zurücksetzen</button>' +
    '<button class="btn" id="share">Datei teilen</button></div>' +
    '<div class="actions"><button class="btn primary easy-big-btn" id="slice">Weiter: Slicen</button></div>' +
    '<div class="actions"><button class="btn" id="to-plate">3D-Ansicht</button></div>' +
    (typeof easyStepsHtml === 'function' &&
     (typeof isEasyMode !== 'function' || isEasyMode())
      ? easyStepsHtml(2) : '') +
    metaEditorHtml(file.path) +
    (typeof helpBarHtml === 'function'
      ? helpBarHtml('slicer') : '') + bottomNav('library');
  document.getElementById('close').addEventListener('click', () => history.back());
  document.getElementById('share').addEventListener('click', () => {
    if (window.Android && Android.shareModel) Android.shareModel(file.path, file.name);
  });
  document.getElementById('slice').addEventListener('click', () => {
    location.hash = '#/s/' + projectId + '/' + index;
  });
  document.getElementById('to-plate').addEventListener('click', () => {
    addToPlate({ kind: 'archive', projectId: projectId,
      index: Number(index), path: file.path, name: file.name });
  });
  bindCommon();
  if (typeof bindHelpBar === 'function') bindHelpBar();
  bindMetaEditor(file.path);
  try {
    if (!window.Android || !Android.readModel) throw new Error('Dateizugriff nicht verfügbar.');
    const buffer = base64ToBuffer(Android.readModel(file.path));
    const geo = await parseModel(buffer, file.name);
    /* Waehrend des Parsens weg navigiert: nichts mehr schreiben,
       kein Viewer/Listener auf abgehaengtem Canvas. */
    const infoEl = document.getElementById('info');
    const glEl = document.getElementById('gl');
    if (!infoEl || !glEl) return;
    const mm = v => v.toFixed(1).replace('.', ',');
    infoEl.innerHTML =
      '<div class="row"><span class="k">Maße (B × T × H)</span><span class="v">' +
        mm(geo.size[0]) + ' × ' + mm(geo.size[1]) + ' × ' + mm(geo.size[2]) + ' mm</span></div>' +
      '<div class="row"><span class="k">Format</span><span class="v">' + fmt + '</span></div>' +
      '<div class="row"><span class="k">Dateigröße</span><span class="v">' + fmtSize(file.size) + '</span></div>' +
      '<div class="row"><span class="k">Dreiecke</span><span class="v">' + geo.triangles.toLocaleString('de-DE') + '</span></div>' +
      '<div class="row"><span class="k">Ordner</span><span class="v">' + esc(p.name) + '</span></div>';
    viewer = createViewer(glEl, geo);
    const resetEl = document.getElementById('reset');
    if (resetEl) resetEl.addEventListener('click', () => viewer && viewer.reset());
  } catch (err) {
    const infoErr = document.getElementById('info');
    if (!infoErr) return;
    infoErr.innerHTML =
      '<div class="error">Das Modell konnte nicht angezeigt werden: ' + esc(err.message || err) + '</div>';
  }
}

/* ---------- Slicer (echte Orca-Engine, Einstellungen wie
   Anycubic Slicer Next; Schema in slicer.js, Presets in
   slicer-presets.js) ---------- */
function fmtDuration(sec) {
  if (!sec || sec <= 0) return '–';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h > 0 ? h + ' Std. ' + m + ' Min.' : m + ' Min.';
}
let importSummaryHtml = '';

function catalogCustomFilaments() {
  return (store.get('customFilaments', []) || []).map(c =>
    typeof customFilamentObject === 'function'
      ? customFilamentObject(c) : c);
}
function catalogAllFilaments() {
  return (typeof FILAMENT_CATALOG !== 'undefined'
    ? FILAMENT_CATALOG : []).concat(catalogCustomFilaments());
}
function catalogFilamentById(id) {
  return catalogAllFilaments().find(f => f.id === id) || null;
}
function catalogPrinterList() {
  /* Nur des Nutzers Anycubic-Drucker; i3 Mega S nur als Profil. */
  const known = { s1: [250, 250, 250], k3v2: [255, 255, 260],
    i3: [210, 210, 205] };
  return ['s1', 'k3v2', 'i3'].map(key => ({
    key, label: SLICER_PRESETS[key].label, brand: 'Anycubic',
    bedW: known[key][0], bedD: known[key][1], bedH: known[key][2],
    quality: 'engine', favorite: false
  }));
}
function sliceState() {
  let st = store.get('sliceProfilesV15', null);
  if (!st || !st.combos) {
    const old = store.get('sliceSettings', {});
    st = {
      printer: old.printer || 's1',
      material: old.material || 'PETG',
      combos: {}, imports: {}
    };
    if (old.aceSlot) st.migratedAceSlot = old.aceSlot;
  }
  if (['s1', 'k3v2', 'i3'].indexOf(st.printer) < 0 ||
      !SLICER_PRESETS[st.printer]) st.printer = 's1';
  const knownTypes = typeof CATALOG_TYPE_BY_ID !== 'undefined'
    ? Object.keys(CATALOG_TYPE_BY_ID)
    : ['PETG', 'PLA', 'ABS', 'TPU'];
  if (knownTypes.indexOf(st.material) < 0) st.material = 'PETG';
  if (!st.filamentId || !catalogFilamentById(st.filamentId)) {
    st.filamentId = 'gen-' + String(st.material).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    if (!catalogFilamentById(st.filamentId)) st.filamentId = 'gen-petg';
  }
  return st;
}
function saveSliceState(st) { store.set('sliceProfilesV15', st); }

function presetById(printer, presetId) {
  const list = SLICER_PRESETS[printer].process;
  return list.find(p => p.id === presetId) ||
    list.find(p => p.id === SLICER_PRESETS[printer].defaultPreset) || list[0];
}
/* Reine Presetwerte (Prozess + Filament) und Engine-Baseline.
   Bei „Mein Profil (Import)“ ist die Baseline das Standard-Preset,
   die Importwerte kommen als Overrides obendrauf. */
function comboReference(st, printer, material, presetId) {
  let fil = SLICER_PRESETS[printer].filaments[material];
  if (!fil && typeof catalogFilamentsMap === 'function') {
    fil = catalogFilamentsMap('0.8')[material];
  }
  if (!fil) fil = SLICER_PRESETS[printer].filaments.PETG;
  /* Mein Profil (persönliche Presets, v2.9.9): nur aktiv, wenn
     Nutzer es ausdrücklich übernommen/gewählt hat (presetId
     '__personal' an der Kombination). Die gespeicherte Auswahl
     allein ändert keine Werte. */
  if (presetId === '__personal' &&
      typeof personalReference === 'function') {
    const combo = st.combos[printer + '|' + material] || {};
    return personalReference(
      combo.personalSelection || st.personalSelection,
      printer, material);
  }
  if (presetId === '__import' && st.imports[printer]) {
    const def = presetById(printer, SLICER_PRESETS[printer].defaultPreset);
    return {
      label: 'Mein Profil (Import)',
      engineName: def.engineName,
      filamentEngineName: fil.engineName,
      presetValues: Object.assign({}, def.values, fil.values,
        st.imports[printer].values),
      baseValues: Object.assign({}, def.baseValues, fil.values)
    };
  }
  const preset = presetById(printer, presetId);
  return {
    label: preset.label,
    engineName: preset.engineName,
    filamentEngineName: fil.engineName,
    presetValues: Object.assign({}, preset.values, fil.values),
    baseValues: Object.assign({}, preset.baseValues, fil.values)
  };
}
function getCombo(st, printer, material) {
  const key = printer + '|' + material;
  if (!st.combos[key]) {
    const ref = comboReference(st, printer, material,
      SLICER_PRESETS[printer].defaultPreset);
    /* des Nutzers Standard wie bisher: 0,28 schnell, 3 Wände, 15 %
       Crosshatch, keine Stützen, kein Brim. */
    const defaults = appSettings();
    const values = Object.assign({}, ref.presetValues, {
      wall_loops: String(defaults.slicer.walls),
      sparse_infill_density: String(defaults.slicer.infill),
      sparse_infill_pattern: 'crosshatch', enable_support: '0',
      brim_type: defaults.slicer.brim ? 'outer_only' : 'no_brim',
      skirt_loops: '0',
      layer_height: String(defaults.defaultLayerHeight),
      curr_bed_type: 'High Temp Plate'
    });
    st.combos[key] = {
      presetId: SLICER_PRESETS[printer].defaultPreset,
      values: values,
      aceSlot: st.migratedAceSlot ||
        (store.get('haSettings', {}).last || {}).aceSlot || '1',
      pricePerKg: defaults.slicer.pricePerKg || ''
    };
    saveSliceState(st);
  }
  return st.combos[key];
}

let slicerDepthOverride = '';
let expertSearchQuery = '';
function renderSlicer(projectId, index) {
  let p, file, slicePath;
  const isPlate = projectId === 'plate';
  let plateObjects = null;
  if (isPlate) {
    plateObjects = plateState().objects;
    if (!plateObjects.length) { location.hash = '#/plate'; return; }
    file = { name: 'Druckplatte_' + plateObjects.length +
      '_Objekte.stl' };
    p = { name: 'Druckplatte · ' + plateObjects.map(o =>
      prettyName(o.source.name)).join(', ') };
    slicePath = null; /* wird beim Slicen aus der Platte gebaut */
  } else if (projectId === 'my') {
    file = myFileById(index);
    /* Generator-Teil: Datei ggf. aus Parametern neu erzeugen,
       falls die Bridge sie aufgeräumt hat (generator.js). */
    if (file && typeof ensureGeneratorFile === 'function') {
      file = ensureGeneratorFile(file);
    }
    if (!file || file.missing || file.format === 'GCODE') {
      location.hash = '#/'; return;
    }
    p = { name: folderNameOf(myFolders(), file.folderId) };
    slicePath = 'imports/' + file.internalName;
  } else {
    p = DATA.projects.find(x => x.id === projectId);
    file = p && p.files[Number(index)];
    if (!file) { location.hash = '#/'; return; }
    slicePath = file.path;
  }
  const st = sliceState();
  const printer = st.printer, material = st.material;
  const combo = getCombo(st, printer, material);
  const ref = comboReference(st, printer, material, combo.presetId);
  const values = combo.values;
  /* Experten-Modus (v2.5.0): 525 Einstellungen, Werte pro
     Drucker+Filament in combo.expert (nur geänderte). */
  ensureExpert(combo);
  if (combo.expertMode !== 'expert') combo.expertMode = 'standard';
  if (!expertEntry(combo.expertSection || '', 'x') &&
      ['process', 'filament', 'machine']
        .indexOf(combo.expertSection) < 0) {
    combo.expertSection = 'process';
  }
  /* v2.5.3: Einfach-Modus verbirgt Standard(115)/Experte(525);
     Werte bleiben gespeichert und wirken weiter. */
  /* v2.9.6 (Nutzer): Schneller Slicer wieder gross wie frueher:
     alle grundsätzlichen Einstellungen (115) in Gruppen,
     kein Einfach-Mini-Formular. 525 = alle Reiter. */
  const easyMode = slicerDepthOverride ? false :
    (typeof isEasyMode !== 'function' || isEasyMode());
  /* Slicer-Tiefe folgt dem Modus (Einstellungen): Normal =
     115 Standard, Experte/Maximal = alle 525. Kein Schalter
     im Slicer. */
  const expertMode = slicerDepthOverride === 'all' ? true :
    slicerDepthOverride === 'fast' ? false :
    (!easyMode && (typeof modeAtLeastHere !== 'function' ||
     modeAtLeastHere('experte')));
  const adapted = expertChangedCounts(combo.expert, values,
    ref.presetValues).total;
  const $ = id => document.getElementById(id);

  const sel = (id, options, value) =>
    '<select id="' + id + '">' + options.map(o =>
      '<option value="' + esc(o[0]) + '"' +
      (String(o[0]) === String(value) ? ' selected' : '') +
      '>' + esc(o[1]) + '</option>').join('') + '</select>';
  const fieldWrap = (label, inner) =>
    '<div class="field"><label>' + label + '</label>' + inner + '</div>';
  /* Katalog-Auswahl: Suche, Marke/Bauraum, Favoriten, eigene
     Einträge. Einfach-Modus zeigt Anycubic + Favoriten und
     gängige Filamente, Experte alles. */
  const catUi = st.catalogUi || (st.catalogUi = {});
  const favPrinters = store.get('favoritePrinters', []) || [];
  const favFilaments = store.get('favoriteFilaments', []) || [];
  const allPrinterObjs = catalogPrinterList();
  const printerBrands = [...new Set(allPrinterObjs.map(x => x.brand))].sort();
  const allFilObjs = catalogAllFilaments();
  const filBrands = [...new Set(allFilObjs.map(x => x.brand))].sort();
  const filTypes = [...new Set(allFilObjs.map(x => x.type))].sort();
  const curFilament = catalogFilamentById(st.filamentId) ||
    allFilObjs.find(f => f.type === material) || allFilObjs[0];
  function printerOptionsFiltered() {
    return allPrinterObjs.map(x => [x.key,
      x.brand + ' · ' + x.label + ' · ' + x.bedW + '×' + x.bedD +
      '×' + x.bedH]);
  }
  function filamentOptionsFiltered() {
    let list = allFilObjs;
    if (easyMode) {
      const common = ['PETG','PLA','ABS','TPU 95A','ASA','PLA Silk'];
      list = list.filter(f => (f.brand === 'Generisch' &&
        common.indexOf(f.type) >= 0) ||
        favFilaments.indexOf(f.id) >= 0 || f.id === st.filamentId);
    } else if (typeof catalogSearchFilaments === 'function') {
      list = catalogSearchFilaments(catUi.filamentQ || '', {
        type: catUi.filamentType || undefined,
        brand: catUi.filamentBrand || undefined,
        maxTemp: catUi.maxTemp || undefined,
        favorites: favFilaments, list: allFilObjs });
    }
    if (!list.find(f => f.id === st.filamentId) && curFilament) {
      list = [curFilament].concat(list);
    }
    return list.map(f => [f.id,
      (favFilaments.indexOf(f.id) >= 0 ? '★ ' : '') + f.label +
      ' · ' + f.type + ' · ' + f.nozzle + '°C/' + f.bed +
      '°C · ' + f.quality]);
  }
  /* Katalog-Suche/-Filter hier bewusst nicht eingebaut:
     Kopfbereich bleibt Modell/Drucker/Filament/ACE/Preset
     (frueher wurde ein nie eingefuegter Block gebaut). */
  function fieldHtml(field) {
    const v = values[field.key] === undefined ? '' : values[field.key];
    const changed = v !== '' &&
      String(ref.presetValues[field.key] === undefined
        ? '' : ref.presetValues[field.key]) !== String(v);
    const label = esc(field.label) +
      (field.unit ? ' <span class="unit">(' + esc(field.unit) + ')</span>' : '') +
      (changed ? ' <span class="changed-dot" title="Vom Preset abweichend">●</span>' : '');
    let inner;
    if (field.type === 'check') {
      inner = '<div class="field check"><input type="checkbox" data-key="' +
        field.key + '"' + (v === '1' ? ' checked' : '') +
        '><label>' + label + '</label></div>';
      return '<div class="slice-field" data-search="' +
        esc((field.label + ' ' + field.key).toLowerCase()) + '">' + inner + '</div>';
    }
    if (field.type === 'select') {
      const opts = (v === '' ? [['', 'Profilwert']] : []).concat(field.options);
      inner = sel('', opts, v).replace('<select id="">',
        '<select data-key="' + field.key + '">');
    } else {
      inner = '<input type="number" data-key="' + field.key + '" value="' +
        esc(v) + '" placeholder="Profilwert" inputmode="decimal"' +
        (field.range ? ' min="' + field.range[0] + '" max="' + field.range[1] +
          '" step="' + field.range[2] + '"' : '') + '>';
    }
    return '<div class="slice-field" data-search="' +
      esc((field.label + ' ' + field.key).toLowerCase()) + '">' +
      fieldWrap(label, inner) + '</div>';
  }

  const presetOptions = ((SLICER_PRESETS[printer] || {}).process || [])
    .map(pr => [pr.id, pr.label + (pr.derived ? ' *' : '')]);
  if (typeof personalProfileList === 'function' &&
      personalProfileList('process').length) {
    presetOptions.push(['__personal',
      'Mein Profil (persönliche Presets)']);
  }
  if (st.imports[printer]) presetOptions.push(['__import', 'Mein Profil (Import)']);
  const derivedNote = ((SLICER_PRESETS[printer] || {}).process || []).some(pr => pr.derived)
    ? '<p class="form-note">* Für den Kobra S1 enthält das Anycubic-' +
      'Profilpaket nur „0,20 Standard“; die anderen Höhen sind daraus ' +
      'abgeleitet (nur Schichthöhe geändert). Deine echten Werte aus ' +
      'Slicer Next kannst du unten importieren.</p>' : '';

  /* v2.9.6: kleine Wert-Zusammenfassung rechts in der
     Gruppenzeile – nur echte aktuelle Werte (Wert oder
     Profilwert), nichts erfunden. */
  function groupVal(key) {
    const v = values[key];
    if (v !== undefined && v !== '') return String(v);
    const pv = ref.presetValues[key];
    return pv === undefined || pv === '' ? '' : String(pv);
  }
  function groupNum(key, unit) {
    const v = groupVal(key);
    return v === '' ? '' : v.replace('.', ',') + (unit || '');
  }
  function groupOpt(key, keepParen) {
    const v = groupVal(key);
    const f = FIELD_BY_KEY[key];
    const o = f && f.options && f.options.find(x => x[0] === v);
    return o ? (keepParen ? o[1] : o[1].split(' (')[0]) : v;
  }
  function groupMeta(gid) {
    const parts = [];
    if (gid === 'quality') {
      const h = groupNum('layer_height', ' mm');
      if (h) parts.push('Schicht ' + h);
      const n = groupOpt('seam_position');
      if (n) parts.push('Naht ' + n);
    } else if (gid === 'walls') {
      const w = groupVal('wall_loops');
      if (w) parts.push(w + ' Wände');
      const t = groupVal('top_shell_layers');
      if (t) parts.push('oben ' + t);
    } else if (gid === 'infill') {
      const d = groupNum('sparse_infill_density', ' %');
      if (d) parts.push(d);
      const p = groupOpt('sparse_infill_pattern');
      if (p) parts.push(p);
    } else if (gid === 'support') {
      parts.push(groupVal('enable_support') === '1' ? 'An' : 'Aus');
      const t = groupOpt('support_type', true);
      if (t) parts.push(t);
    } else if (gid === 'adhesion') {
      const b = groupOpt('brim_type');
      if (b) parts.push(b);
    } else if (gid === 'speed') {
      const v = groupNum('outer_wall_speed', ' mm/s');
      if (v) parts.push('Außenwand ' + v);
    } else if (gid === 'filament') {
      const n = groupNum('nozzle_temperature', ' °C');
      const b = groupNum('hot_plate_temp', ' °C');
      if (n) parts.push('Düse ' + n);
      if (b) parts.push('Bett ' + b);
    }
    const changedN = SLICER_FIELDS.filter(f => f[2] === gid &&
      values[f[0]] !== undefined && values[f[0]] !== '' &&
      String(ref.presetValues[f[0]] === undefined
        ? '' : ref.presetValues[f[0]]) !== String(values[f[0]])).length;
    if (changedN) parts.push('● ' + changedN + ' geändert');
    return parts.join(' · ');
  }
  let groupsHtml = '';
  if (!expertMode) SLICER_GROUPS.forEach(function (g) {
    const fields = SLICER_FIELDS
      .filter(f => f[2] === g[0])
      .map(f => fieldHtml(FIELD_BY_KEY[f[0]])).join('');
    if (g[0] === 'quick') {
      groupsHtml += '<h3 class="slice-group-title">' + g[1] + '</h3>' +
        '<div class="grid2" data-group="' + g[0] + '">' + fields + '</div>';
    } else {
      let extra = '';
      if (g[0] === 'other') {
        extra = '<div class="slice-field" data-search="preis kosten euro kg filament">' +
          fieldWrap('Filamentpreis (optional, €/kg, leer = aus)',
            '<input type="number" id="f-price" value="' +
            esc(combo.pricePerKg || '') + '" min="0" max="300" step="0.5" ' +
            'inputmode="decimal" placeholder="aus">') + '</div>';
      }
      groupsHtml += '<details class="slice-group" data-group="' + g[0] + '">' +
        '<summary><span class="slice-group-name">' + g[1] +
        '</span><span class="slice-group-meta" data-group-meta="' +
        g[0] + '">' + esc(groupMeta(g[0])) + '</span></summary>' +
        '<div class="grid2">' + fields + extra + '</div></details>';
    }
  });


  /* ---------- Experten-Ansicht (525 Einstellungen) ---------- */
  const expertCountsAll = expertCounts();
  function expertDisplayValue(section, entry) {
    if (expertIsStandardKey(entry.key)) {
      let v = values[entry.key];
      if (v === undefined || v === '') v = ref.presetValues[entry.key];
      if (v === undefined || v === '') return expertDefault(entry);
      const field = FIELD_BY_KEY[entry.key];
      if (field.type === 'pct' && String(v).indexOf('%') < 0) {
        return String(v) + '%';
      }
      return String(v);
    }
    const stored = combo.expert[section][entry.key];
    return stored === undefined ? expertDefault(entry) : String(stored);
  }
  function expertFieldChanged(section, entry) {
    if (expertIsStandardKey(entry.key)) {
      const v = values[entry.key];
      if (v === undefined || v === '') return false;
      const base = ref.presetValues[entry.key];
      return base === undefined || String(base) !== String(v);
    }
    const stored = combo.expert[section][entry.key];
    return stored !== undefined &&
      !expertSameValue(entry, stored, expertDefault(entry));
  }
  function expertFieldHtml(section, entry) {
    const v = expertDisplayValue(section, entry);
    const changed = expertFieldChanged(section, entry);
    const attrs = ' data-expert-section="' + section +
      '" data-expert-key="' + esc(entry.key) + '"';
    const label = esc(entry.label) +
      ' <span class="expert-key">' + esc(entry.key) + '</span>' +
      ' <span class="changed-dot" title="Geändert"' +
      (changed ? '' : ' hidden') + '>●</span>';
    let inner;
    if (entry.type === 'check') {
      inner = '<div class="field check"><input type="checkbox"' +
        attrs + (v === '1' ? ' checked' : '') +
        '><label>' + label + '</label></div>';
      return '<div class="slice-field expert-field">' + inner + '</div>';
    }
    if (entry.type === 'select') {
      let opts = expertOptions(entry);
      if (opts.indexOf(v) < 0) opts = [v].concat(opts);
      inner = '<select' + attrs + '>' + opts.map(o =>
        '<option value="' + esc(o) + '"' +
        (String(o) === String(v) ? ' selected' : '') + '>' +
        esc(o === '' ? '(leer)' : expertOptionLabel(o)) + '</option>').join('') +
        '</select>';
    } else if (entry.type === 'text' || entry.type === 'list' &&
        (/gcode|template|model|parameters/.test(entry.key) ||
         v.length > 42)) {
      inner = '<textarea' + attrs + ' rows="3" ' +
        'autocomplete="off">' + esc(v) + '</textarea>';
    } else {
      inner = '<input type="text"' + attrs + ' value="' + esc(v) +
        '" inputmode="decimal" autocomplete="off">';
    }
    return '<div class="slice-field expert-field">' +
      fieldWrap(label, inner) + '</div>';
  }
  function expertGroupsHtml(query) {
    let hits = query ? expertSearch(null, query)
      : (expertCatalog()[combo.expertSection] || [])
          .map(entry => ({ section: combo.expertSection,
            entry: entry }));
    if (!hits.length) {
      return '<p class="form-note">Keine Einstellung gefunden. ' +
        'Suche geht über Name und Engine-Key, z. B. „Naht“ ' +
        'oder „seam_position“.</p>';
    }
    let html = '';
    if (query && hits.length > 80) {
      html += '<p class="form-note">' + hits.length +
        ' Treffer – erste 80 gezeigt. Suche eingrenzen.</p>';
      hits = hits.slice(0, 80);
    }
    EXPERT_SECTIONS.forEach(function (sec) {
      const secHits = hits.filter(h => h.section === sec[0]);
      if (!secHits.length) return;
      if (query) {
        html += '<h3 class="slice-group-title">' + sec[1] +
          ' (' + secHits.length + ' Treffer)</h3>';
      }
      expertGroups(sec[0]).forEach(function (group) {
        const fields = secHits.filter(h => h.entry.group === group);
        if (!fields.length) return;
        const changedN = fields.filter(h =>
          expertFieldChanged(h.section, h.entry)).length;
        html += '<details class="slice-group expert-group"' +
          (query ? ' open' : '') + '><summary>' + esc(group) +
          ' (' + fields.length + ')' +
          (changedN ? ' <span class="changed-dot">● ' +
            changedN + '</span>' : '') + '</summary>' +
          (query
            ? '<div class="grid2">' + fields.map(h =>
                expertFieldHtml(h.section, h.entry)).join('') +
              '</div>'
            : '<div class="grid2" data-expert-lazy="' +
              esc(sec[0]) + '|' + esc(group) + '">' +
              '<p class="form-note">Tippen zum Öffnen …</p></div>') +
          '</details>';
      });
    });
    return html;
  }
  function expertChangedText() {
    const c = expertChangedCounts(combo.expert, values,
      ref.presetValues);
    return 'Geändert: Prozess ' + c.process + ' · Filament ' +
      c.filament + ' · Drucker ' + c.machine +
      ' (gesamt ' + c.total + ')';
  }
  function expertHtml() {
    const sectionLabel = EXPERT_SECTIONS
      .find(sec => sec[0] === combo.expertSection)[1];
    return '<div id="expert-box">' +
      '<p class="form-note"><strong>Nur Einstellungen:</strong> ' +
      'Reiter antippen, Gruppe öffnen oder über alle 525 suchen. ' +
      '● = geändert, Werte bleiben pro Drucker + Filament ' +
      'gespeichert. Prozess-/Filamentwerte gehen an die Engine. ' +
      'Druckerwerte nimmt die Engine-Schnittstelle nicht an: ' +
      'Sie werden gespeichert und als Profil exportiert, beim ' +
      'Slicen gilt das Maschinenprofil der Engine.</p>' +
      '<div class="expert-tabs" role="tablist" ' +
      'aria-label="Experten-Bereich">' +
      EXPERT_SECTIONS.map(sec =>
        '<button type="button" class="expert-tab' +
        (combo.expertSection === sec[0] ? ' active' : '') +
        '" data-expert-tab="' + sec[0] + '" role="tab" ' +
        'aria-selected="' +
        (combo.expertSection === sec[0]) + '">' + sec[1] +
        ' (' + sec[2] + ')</button>').join('') + '</div>' +
      '<p class="form-note" id="expert-changed">' +
      esc(expertChangedText()) + '</p>' +
      '<input class="search" id="expert-search" type="search" value="' + esc(expertSearchQuery) + '" ' +
      'placeholder="In allen 525 suchen: Name oder Key, ' +
      'z. B. seam_position" autocomplete="off">' +
      '<div id="expert-groups">' + expertGroupsHtml(expertSearchQuery) + '</div>' +
      '<p class="form-note" id="expert-note"></p>' +
      '<div class="actions expert-actions">' +
      '<button class="btn" id="expert-reset-section">' +
      esc(sectionLabel) + ' zurücksetzen</button>' +
      '<button class="btn" id="expert-reset-all">' +
      'Alle Expertenwerte zurücksetzen</button>' +
      '<button class="btn" id="expert-export">' +
      'Expertenprofil exportieren</button></div></div>';
  }
  const modeToggleHtml = '';

  function aceBoxInner() {
    if (isPlate) {
      const objects = plateObjects.map(o => ({
        name: prettyName(o.source.name), slot: o.slot || '1' }));
      const warnings = aceWarnings(objects, material,
        currentAceSlots(printer));
      return '<div class="row ace-row-head"><span class="k">ACE-Zuordnung</span>' +
        '<span class="v">' + esc(aceAssignmentText({ objects: objects }) ||
          objects[0].name + ' → ' + slotLabel(objects[0].slot)) +
        '</span></div>' +
        objects.map(o =>
          '<div class="row ace-object-row"><span class="k">' + esc(o.name) +
          '</span><span class="v" data-ace-info data-printer="' +
          printer + '" data-material="' + esc(material) +
          '" data-slot="' + esc(o.slot) + '">' +
          aceInfoHtml(printer, material, o.slot) + '</span></div>'
        ).join('') +
        warnings.map(w => '<div class="plate-warn">⚠ ' + esc(w) +
          '</div>').join('') +
        '<div class="actions ace-actions"><button class="btn small" ' +
        'id="ace-refresh">ACE-Status über Home Assistant laden</button>' +
        '<button class="btn small" id="ace-refresh-lan">' +
        'Per LAN laden (Alternative)</button></div>';
    }
    return '<div class="row ace-row-head"><span class="k">ACE / Farbe</span>' +
      '<span class="v" data-ace-info data-printer="' + printer +
      '" data-material="' + esc(material) + '" data-slot="' +
      esc(combo.aceSlot) + '">' +
      aceInfoHtml(printer, material, combo.aceSlot) + '</span></div>' +
      '<div class="actions ace-actions"><button class="btn small" ' +
      'id="ace-refresh">ACE-Status über Home Assistant laden</button>' +
      '<button class="btn small" id="ace-refresh-lan">' +
      'Per LAN laden (Alternative)</button></div>';
  }
  const easySliceHtml = !easyMode ? '' :
    '<section class="slice-form">' +
    easyStepsHtml(2) +
    '<p class="easy-printer"><strong>Schritt 2:</strong> ' +
    'Drucker und Filament wählen. Meist stimmt schon alles – ' +
    'dann einfach unten auf „Slicen“ tippen.</p>' +
    '<div class="grid2">' +
    fieldWrap('Drucker', sel('f-printer',
      printerOptionsFiltered(), printer)) +
    fieldWrap('Filament', sel('f-material',
      filamentOptionsFiltered(), st.filamentId)) +
    fieldWrap('Farbe / Fach (ACE-Slot)', sel('f-ace',
      [['1', 'Fach 1'], ['2', 'Fach 2'], ['3', 'Fach 3'],
       ['4', 'Fach 4'], ['extern', 'Externe Spule']],
      combo.aceSlot)) +
    '</div>' +
    '<p class="form-note">Das Fach ist nur wichtig, wenn ' +
    'dein Drucker mehrere Farben hat.</p>' +
    '<h2>Qualität und Aufbau</h2>' +
    '<div class="grid2">' +
    fieldWrap('Qualität / Schicht', sel('f-quality',
      [['0.28','Schnell · 0,28 mm'],['0.2','Normal · 0,20 mm'],
       ['0.12','Fein · 0,12 mm']],
      String(values.layer_height || '0.28'))) +
    fieldWrap('Wände', '<input id="f-walls" type="number" min="1" max="1000" step="1" inputmode="numeric" value="' +
      esc(values.wall_loops || '3') + '">') +
    fieldWrap('Infill (%)', '<input id="f-infill" type="number" min="0" max="100" step="1" inputmode="numeric" value="' +
      esc(values.sparse_infill_density || '15') + '">') +
    '</div>' +
    easyToggleHtml('easy-support', 'Stützen',
      'Hilft, wenn Teile in der Luft hängen würden. ' +
      'Im Zweifel an lassen.', values.enable_support === '1') +
    easyToggleHtml('easy-brim', 'Rand unten (Brim)',
      'Hilft, wenn das Teil nicht gut auf der Platte hält. ' +
      'Meist aus.', !!values.brim_type &&
      values.brim_type !== 'no_brim') +
    '<p class="easy-printer"><strong>Schritt 3:</strong> ' +
    'Tippe auf „Slicen“. Die App bereitet das Modell für ' +
    'den Drucker vor. Das dauert einen Moment.</p>' +
    '<div class="actions" style="margin-top:0">' +
    '<button class="btn primary easy-big-btn" id="do-slice">' +
    'Slicen</button>' +
    '<button class="btn" id="cancel-slice" ' +
    'style="display:none">Abbrechen</button></div>' +
    '<div class="progress-wrap" id="progress-wrap">' +
    '<div class="progress-bar">' +
    '<div class="progress-fill" id="progress-fill"></div></div>' +
    '<div class="progress-text" id="progress-text"></div></div>' +
    '<div id="slice-result"></div>' +
    '<p class="form-note">Du brauchst mehr Einstellungen? ' +
    'Alle 115 Standard- und 525 Experten-Einstellungen ' +
    'sind ab Experte da (Einstellungen → Modus). Deine Werte bleiben.</p>' +
    helpBarHtml('slicer') + '</section>';
  /* v2.9.6: Modell direkt im grossen Slicer wechseln
     (Schnell + 525), Auswahl bleibt gespeichert. */
  const currentModelRoute = '#/s/' + projectId + '/' + index;
  if (!easyMode && !isPlate) {
    store.set('lastSlicerModelRoute', currentModelRoute);
  }
  const modelFieldHtml = (!easyMode && !isPlate)
    ? fieldWrap('Modell', sel('f-model',
        slicerModelOptions().map(m => [m.route, m.label]),
        currentModelRoute))
    : '';
  const printerFieldOptions = [['s1', 'Kobra S1 Combo'],
    ['k3v2', 'Kobra 3 V2'], ['i3', 'i3 Mega S']];
  const materialFieldOptions = [['PETG', 'PETG'], ['PLA', 'PLA'],
    ['ABS', 'ABS'], ['TPU', 'TPU 95A']];
  if (!materialFieldOptions.some(o => o[0] === material)) {
    materialFieldOptions.push([material, material]);
  }
  /* v2.9.7 (Nutzer): Schnell und Alle-525 klar getrennt.
     Schnell = grosses Slicer-Formular (Modell/Drucker/
     Filament/ACE/Preset + Schnell-Felder + 115 Gruppen),
     direkt slicen. Alle 525 = nur Einstellungen: kompakter
     Kontext (Modell/Drucker/Filament + Preset als Text),
     Reiter/Suche/Gruppen, Reset/Export. Kein Schnell-
     Formular, keine ACE-Box, kein Import doppelt oben/
     unten. Platten-Slicer behaelt seine ACE-Zuordnung. */
  const allView = expertMode && !easyMode;
  const fastView = !easyMode && !expertMode;
  const slimAll = allView && !isPlate;
  const fastTopHtml = slimAll ? '' :
    '<div class="grid2">' + modelFieldHtml +
    fieldWrap('Drucker', sel('f-printer',
      printerFieldOptions, printer)) +
    fieldWrap('Filament', sel('f-material',
      materialFieldOptions, material)) +
    fieldWrap('Prozess-Preset', sel('f-preset', presetOptions, combo.presetId)) +
    fieldWrap('ACE-Slot (S1/K3)', sel('f-ace',
      [['1', 'Slot 1'], ['2', 'Slot 2'], ['3', 'Slot 3'], ['4', 'Slot 4'],
       ['extern', 'Extern / Spule']], combo.aceSlot)) +
    '</div>' +
    '<div class="info ace-info" id="ace-info-box">' + aceBoxInner() + '</div>' +
    '<div class="preset-row"><span id="preset-badge" class="preset-badge">' +
    esc(ref.label) + (adapted ? ' · angepasst (' + adapted +
      (adapted === 1 ? ' Wert' : ' Werte') + ')' : ' · unverändert') +
    '</span><button class="btn small" id="reset-preset">Auf Preset zurücksetzen</button></div>' +
    derivedNote;
  const allTopHtml = !slimAll ? '' :
    '<div class="expert-context">' +
    '<div class="grid2">' + modelFieldHtml +
    fieldWrap('Drucker', sel('f-printer',
      printerFieldOptions, printer)) +
    fieldWrap('Filament', sel('f-material',
      materialFieldOptions, material)) +
    '</div>' +
    '<p class="form-note expert-context-note">Preset: <strong>' +
    esc(ref.label) + '</strong> · ACE-Slot ' +
    esc(combo.aceSlot === 'extern' ? 'Extern / Spule' : combo.aceSlot) +
    ' – Preset und ACE änderst du im Schnellen Slicer. ' +
    'Hier änderst du nur die 525 Einstellungen für diese ' +
    'Drucker-/Filament-Kombination.</p></div>';

  /* Mein Profil (v2.9.9): des Nutzers 69 persönliche Anycubic-
     Presets. Auswahl wird gespeichert, aber erst der Knopf
     (oder die Preset-Wahl oben) übernimmt sie – bis dahin
     bleiben seine bisherigen Standards unverändert. */
  const personalSel = typeof personalNormalizeSelection === 'function'
    ? personalNormalizeSelection(st.personalSelection) : null;
  const personalActive = combo.presetId === '__personal';
  const personalChanged = personalActive && personalSel &&
    typeof personalSameSelection === 'function' &&
    !personalSameSelection(personalSel, combo.personalSelection);
  function personalOptions(kind) {
    return personalProfileList(kind).map(pr => [pr.id, pr.label]);
  }
  function applyPersonalProfile(selection) {
    const target = personalTarget(selection);
    st.printer = target.printer;
    st.material = target.material;
    const genId = 'gen-' + String(target.material).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    if (catalogFilamentById(genId)) st.filamentId = genId;
    const c = getCombo(st, target.printer, target.material);
    c.personalSelection = personalNormalizeSelection(selection);
    st.personalSelection = c.personalSelection;
    c.presetId = '__personal';
    const newRef = comboReference(st, target.printer,
      target.material, '__personal');
    c.values = Object.assign({}, newRef.presetValues);
    c.expert = JSON.parse(JSON.stringify(newRef.personal.expert));
    saveSliceState(st);
    renderSlicer(projectId, index);
    const box = document.getElementById('personal-box');
    if (box) box.open = true;
  }
  let personalHtml = '';
  if (!slimAll && personalSel) {
    const pTarget = personalTarget(personalSel);
    const pMerged = personalMergedSettings(personalSel);
    const pv = pMerged.values;
    const pCounts = pMerged.counts;
    const numDe = v => String(v).replace('.', ',');
    const summary = [
      pv.layer_height ? numDe(pv.layer_height) + ' mm' : '',
      pv.wall_loops ? pv.wall_loops + ' Wände' : '',
      pv.sparse_infill_density !== undefined
        ? numDe(pv.sparse_infill_density) + ' % Infill' : '',
      pv.nozzle_temperature
        ? 'Düse ' + pv.nozzle_temperature + ' °C' : '',
      pv.hot_plate_temp ? 'Bett ' + pv.hot_plate_temp + ' °C' : '',
      pv.filament_flow_ratio
        ? 'Flow ' + numDe(pv.filament_flow_ratio) : ''
    ].filter(Boolean).join(' · ');
    personalHtml =
      '<details class="slice-group personal-box" id="personal-box"' +
      (personalActive ? ' open' : '') + '><summary>' +
      '<span class="slice-group-name">Mein Profil ' +
      '(persönliche Presets)</span>' +
      '<span class="slice-group-meta">' +
      (personalChanged ? 'Auswahl geändert, noch nicht übernommen'
        : personalActive ? 'aktiv'
        : '69 Profile · nicht aktiv') +
      '</span></summary>' +
      '<p class="form-note">Deine Presets aus Anycubic Slicer ' +
      'Next: 8 Maschine, 23 Filament, 38 Prozess. Vorauswahl: ' +
      'Kobra S1 Combo + PETG + 0,28 mm. <strong>Die Auswahl ' +
      'allein ändert nichts</strong> – erst „Mein Profil ' +
      'übernehmen“ aktiviert sie, deine bisherigen Standards ' +
      'bleiben sonst unverändert. Auswahl wird gespeichert.</p>' +
      '<div class="grid2">' +
      fieldWrap('Maschine (8)', sel('f-personal-machine',
        personalOptions('machine'), personalSel.machine)) +
      fieldWrap('Filament (23)', sel('f-personal-filament',
        personalOptions('filament'), personalSel.filament)) +
      fieldWrap('Prozess (38)', sel('f-personal-process',
        personalOptions('process'), personalSel.process)) +
      '</div>' +
      '<p class="form-note" id="personal-summary"><strong>' +
      esc(summary) + '</strong><br>' +
      pCounts.standard + ' Standardwerte + ' + pCounts.expert +
      ' Expertenwerte gehen an die Engine' +
      (pCounts.machine
        ? ', ' + pCounts.machine + ' Maschinenwert' +
          (pCounts.machine === 1 ? '' : 'e') +
          ' nur gespeichert/exportierbar (Engine-Schnittstelle)'
        : '') +
      (pCounts.unknown
        ? '. ' + pCounts.unknown + ' neuere Slicer-Next-Werte ' +
          'kennt die Engine-Schnittstelle nicht, sie bleiben ' +
          'im Profil erhalten, wirken aber nicht beim Slicen'
        : '') + '.</p>' +
      (pTarget.warnings.length
        ? '<p class="form-note personal-warn">⚠ ' +
          pTarget.warnings.map(esc).join('<br>⚠ ') + '</p>'
        : '') +
      '<div class="actions" style="margin-top:0">' +
      '<button class="btn primary" id="personal-apply">' +
      (personalActive && !personalChanged
        ? 'Mein Profil ist aktiv – erneut übernehmen'
        : 'Mein Profil übernehmen') +
      '</button></div></details>';
  }
  const importHtml = slimAll ? '' :
    '<details class="slice-group" id="import-box"><summary>' +
    '<span class="slice-group-name">Mein Profil aus ' +
    'Anycubic Slicer Next importieren</span>' +
    '<span class="slice-group-meta">' +
    (combo.presetId === '__import' ? 'aktiv' : 'G-Code / JSON') +
    '</span></summary>' +
    '<p class="form-note">Wähle eine kleine G-Code-Datei aus deinem ' +
    'Slicer Next oder einen Profil-Export (JSON). Die App übernimmt die ' +
    'Einstellungen daraus als „Mein Profil“ für diesen Drucker. ' +
    '<strong>Keinen Token und kein Passwort</strong> auswählen oder ' +
    'eintragen – nur die Druckdatei bzw. das Profil.</p>' +
    '<div class="actions" style="margin-top:0"><button class="btn" ' +
    'id="import-profile">Profil / G-Code auswählen</button></div>' +
    '<div id="import-result">' + importSummaryHtml + '</div></details>';
  app.innerHTML =
    '<button class="back" id="back">‹ ' +
    (isPlate ? 'Druckplatte' : 'Vorschau') + '</button>' +
    '<header class="top"><div class="eyebrow">' +
    (allView ? 'Großer Slicer · nur Einstellungen' :
     fastView ? 'Slicen · 115 grundsätzliche Einstellungen' :
     'Slicen · Einfach') +
    '</div>' +
    '<h1 style="font-size:26px">' +
    esc(allView ? 'Alle 525 Einstellungen' :
        fastView ? 'Schneller Slicer' : prettyName(file.name)) +
    '</h1>' +
    '<div class="sub">' + esc(file.name) + ' · ' +
    (allView ? 'Prozess 300 · Filament 116 · Drucker 109'
             : esc(p.name) + (fastView ? ' · direkt slicen' : '')) +
    '</div></header>' +
    (allView
      ? '<div class="actions"><button class="btn" data-nav="#/plate">3D-Ansicht</button></div>'
      : '<div class="actions"><button class="btn" data-nav="#/plate">3D-Ansicht</button>' +
        '<button class="btn" data-nav="#/slicer-waehlen">Slicer auswählen</button>' +
        '<button class="btn" data-nav="#/gcode">G-Code</button></div>') +
    (easyMode ? easySliceHtml + bottomNav('library') : '') +
    (easyMode ? '' : '<section class="slice-form ' +
    (allView ? 'slicer-all' : 'slicer-fast') +
    '" data-slicer-view="' + (allView ? 'all' : 'fast') + '">' +
    '<p class="form-note">' +
    (allView
      ? 'Alle 525 Einstellungen wie in Anycubic Slicer Next / ' +
        'OrcaSlicer. Reiter Prozess, Filament und Drucker ' +
        'antippen, Gruppen öffnen oder suchen. Modell im ' +
        'Kontext wechseln und bei Bedarf direkt slicen.'
      : 'Modell, Drucker, Filament, ACE und Preset wählen, ' +
        'Schnell-Felder und Gruppen (115 grundsätzliche ' +
        'Einstellungen) einstellen, dann direkt slicen. ' +
        'Standard: 0,28 schnell, kein Brim. ● = vom Preset ' +
        'abweichend, leer = Profilwert.') + '</p>' +
    (slimAll ? allTopHtml : fastTopHtml) + personalHtml +
    modeToggleHtml +
    (expertMode ? expertHtml()
      : '<input class="search" id="slice-search" type="search" ' +
        'placeholder="Einstellung suchen, z. B. Ironing oder Naht" autocomplete="off">' +
        groupsHtml) +
    importHtml +
    (slimAll ? '' :
    '<p class="form-note">ACE-Slot wird gespeichert und beim ' +
    'LAN-Start bzw. in der Cloud-Anleitung verwendet. Echter ' +
    'Farbwechsel mit Werkzeugwechseln geht mit der eingebauten ' +
    'Engine nicht (ein Objekt, ein Filament) – die Slot-Zuordnung ' +
    'pro Objekt steht oben und im Verlauf. Beim ersten Slicen ' +
    'werden Engine und Profile eingerichtet, das dauert einen ' +
    'Moment.</p>') +
    '<div class="slice-action-bar"><span class="slice-action-summary" ' +
    'id="preset-badge-bottom">' +
    (allView ? '525 Einstellungen · ' : '') + esc(ref.label) +
    (adapted ? ' · angepasst (' + adapted +
      (adapted === 1 ? ' Wert' : ' Werte') + ')' : ' · unverändert') +
    '</span><button class="btn primary" id="do-slice">Slicen</button>' +
    '<button class="btn" id="cancel-slice" style="display:none">Abbrechen</button></div>' +
    '<div class="progress-wrap" id="progress-wrap"><div class="progress-bar">' +
    '<div class="progress-fill" id="progress-fill"></div></div>' +
    '<div class="progress-text" id="progress-text"></div></div>' +
    '<div id="slice-result"></div>' +
    helpBarHtml('modi') +
    '</section>' +
    (typeof xyzTestCardHtml === 'function'
      ? xyzTestCardHtml('slicer') : '') +
    bottomNav('library'));
  importSummaryHtml = '';
  $('back').addEventListener('click', () => history.back());
  bindCommon();
  if (typeof bindTestPrintCards === 'function') {
    bindTestPrintCards(app);
  }
  bindHelpBar(() => renderSlicer(projectId, index));
  if (easyMode) {
    app.querySelectorAll('[data-easy-quality]').forEach(btn => {
      btn.addEventListener('click', () => {
        applyEasyQuality(values,
          btn.getAttribute('data-easy-quality'));
        saveSliceState(st);
        renderSlicer(projectId, index);
      });
    });
    const qEl = $('f-quality');
    if (qEl) qEl.addEventListener('change', () => {
      values.layer_height = qEl.value; saveSliceState(st); });
    const wEl = $('f-walls');
    if (wEl) wEl.addEventListener('input', () => {
      values.wall_loops = wEl.value; saveSliceState(st); });
    const iEl = $('f-infill');
    if (iEl) iEl.addEventListener('input', () => {
      values.sparse_infill_density = iEl.value; saveSliceState(st); });
    const supBtn = $('easy-support');
    if (supBtn) supBtn.addEventListener('click', () => {
      values.enable_support =
        values.enable_support === '1' ? '0' : '1';
      saveSliceState(st);
      renderSlicer(projectId, index);
    });
    const brimBtn = $('easy-brim');
    if (brimBtn) brimBtn.addEventListener('click', () => {
      values.brim_type = values.brim_type &&
        values.brim_type !== 'no_brim'
        ? 'no_brim' : 'outer_only';
      saveSliceState(st);
      renderSlicer(projectId, index);
    });
  }
  function refreshAceBox() {
    const box = $('ace-info-box');
    if (!box) return;
    box.innerHTML = aceBoxInner();
    const refresh = $('ace-refresh');
    if (refresh) refresh.addEventListener('click', () => {
      if (typeof haConfigured === 'function' && haConfigured() &&
          typeof haRefreshStatus === 'function') {
        refresh.textContent = 'ACE-Status wird über Home Assistant geladen …';
        haRefreshStatus(false);
        setTimeout(refreshAceBox, 2500);
      } else {
        refresh.textContent =
          'Home Assistant erst einrichten (Menü → Home Assistant)';
      }
    });
    const refreshLanBtn = $('ace-refresh-lan');
    if (refreshLanBtn) refreshLanBtn.addEventListener('click', () => {
      const cfg = printerSettings()[printer] || {};
      if (cfg.mode === 'lan' && (cfg.ip || '').trim()) {
        refreshLan(printer);
        refreshLanBtn.textContent = 'ACE-Status wird per LAN geladen …';
        setTimeout(refreshAceInfoBoxes, 3000);
      } else {
        refreshLanBtn.textContent =
          'LAN-Alternative: Drucker im Drucker-Tab auf LAN stellen (mit IP)';
      }
    });
  }
  refreshAceBox();
  if (typeof haConfigured === 'function' && haConfigured() &&
      typeof haRefreshStatus === 'function' &&
      !(typeof haState !== 'undefined' && haState.states)) {
    haRefreshStatus(false);
    setTimeout(refreshAceBox, 2500);
  }

  /* Leere Checkboxen = Profilwert: unbestimmt anzeigen */
  app.querySelectorAll('input[type="checkbox"][data-key]').forEach(cb => {
    if (values[cb.dataset.key] === undefined || values[cb.dataset.key] === '') {
      cb.indeterminate = true;
    }
  });

  function refreshBadge() {
    const n = expertChangedCounts(combo.expert, values,
      ref.presetValues).total;
    const changedEl = $('expert-changed');
    if (changedEl) changedEl.textContent = expertChangedText();
    const badgeText = ref.label + (n
      ? ' · angepasst (' + n + (n === 1 ? ' Wert' : ' Werte') + ')'
      : ' · unverändert');
    const badgeEl = $('preset-badge');
    if (badgeEl) badgeEl.textContent = badgeText;
    const badgeBottom = $('preset-badge-bottom');
    if (badgeBottom) badgeBottom.textContent = badgeText;
    app.querySelectorAll('[data-group-meta]').forEach(el => {
      el.textContent = groupMeta(el.getAttribute('data-group-meta'));
    });
  }
  app.querySelectorAll('[data-key]').forEach(el => {
    el.addEventListener('input', () => {
      const field = FIELD_BY_KEY[el.dataset.key];
      if (field.type === 'check') {
        el.indeterminate = false;
        values[field.key] = el.checked ? '1' : '0';
      } else {
        values[field.key] = el.value.replace(',', '.');
      }
      saveSliceState(st);
      refreshBadge();
    });
  });
  const priceEl = $('f-price');
  if (priceEl) priceEl.addEventListener('input', () => {
    combo.pricePerKg = priceEl.value.replace(',', '.');
    saveSliceState(st);
    saveAppSettings({ slicer: { pricePerKg: combo.pricePerKg } });
  });

  if ($('f-model')) $('f-model').addEventListener('change', e => {
    store.set('lastSlicerModelRoute', e.target.value);
    if ((location.hash || '') !== e.target.value) {
      location.hash = e.target.value;
    } else {
      renderSlicer(projectId, index);
    }
  });
  if ($('f-printer')) $('f-printer').addEventListener('change', e => {
    st.printer = e.target.value; saveSliceState(st);
    renderSlicer(projectId, index);
  });
  if ($('f-material')) $('f-material').addEventListener('change', e => {
    const fil = catalogFilamentById(e.target.value);
    if (fil) {
      st.filamentId = fil.id; st.material = fil.type;
      const c = getCombo(st, printer, st.material);
      if (typeof filamentCatalogValues === 'function') {
        Object.assign(c.values,
          filamentCatalogValues(fil, '0.8'));
      }
      c.filamentId = fil.id;
    } else {
      st.material = e.target.value;
      const genId = 'gen-' + String(st.material).toLowerCase()
        .replace(/[^a-z0-9]+/g, '-');
      if (catalogFilamentById(genId)) st.filamentId = genId;
    }
    saveSliceState(st);
    renderSlicer(projectId, index);
  });
  /* Katalog-Filter/Favoriten/eigene Einträge (Experte) */
  function bindCatalog(id, fn) {
    const el = $(id);
    if (el) el.addEventListener(
      el.tagName === 'INPUT' && el.type === 'search'
        ? 'input' : 'change', fn);
  }
  function refreshCatalogOptions() {
    const ps = $('f-printer'), fs = $('f-material');
    if (ps) ps.innerHTML = printerOptionsFiltered().map(o =>
      '<option value="' + esc(o[0]) + '"' +
      (String(o[0]) === String(printer) ? ' selected' : '') +
      '>' + esc(o[1]) + '</option>').join('');
    if (fs) fs.innerHTML = filamentOptionsFiltered().map(o =>
      '<option value="' + esc(o[0]) + '"' +
      (String(o[0]) === String(st.filamentId)
        ? ' selected' : '') + '>' + esc(o[1]) +
      '</option>').join('');
    saveSliceState(st);
  }
  bindCatalog('cat-printer-q', e => {
    catUi.printerQ = e.target.value; refreshCatalogOptions(); });
  bindCatalog('cat-printer-brand', e => {
    catUi.printerBrand = e.target.value; refreshCatalogOptions(); });
  bindCatalog('cat-minbed', e => {
    catUi.minBed = +e.target.value; refreshCatalogOptions(); });
  bindCatalog('cat-filament-q', e => {
    catUi.filamentQ = e.target.value; refreshCatalogOptions(); });
  bindCatalog('cat-filament-type', e => {
    catUi.filamentType = e.target.value; refreshCatalogOptions(); });
  bindCatalog('cat-filament-brand', e => {
    catUi.filamentBrand = e.target.value; refreshCatalogOptions(); });
  bindCatalog('cat-maxtemp', e => {
    catUi.maxTemp = +e.target.value; refreshCatalogOptions(); });
  bindCatalog('cat-nozzle', e => {
    st.nozzle = +e.target.value; saveSliceState(st); });
  bindCatalog('cat-favonly', e => {
    catUi.favOnly = e.target.checked; refreshCatalogOptions(); });
  function toggleFav(key, id) {
    const favs = store.get(key, []) || [];
    store.set(key, favs.indexOf(id) >= 0
      ? favs.filter(x => x !== id) : favs.concat([id]));
    renderSlicer(projectId, index);
  }
  if ($('cat-printer-fav')) $('cat-printer-fav')
    .addEventListener('click', () =>
      toggleFav('favoritePrinters', printer));
  if ($('cat-filament-fav')) $('cat-filament-fav')
    .addEventListener('click', () =>
      toggleFav('favoriteFilaments', st.filamentId));
  if ($('cf-add')) $('cf-add').addEventListener('click', () => {
    const cfg = { label: $('cf-name').value,
      type: $('cf-type').value, nozzle: +$('cf-nozzle').value,
      bed: +$('cf-bed').value };
    const err = typeof validateCustomFilament === 'function' &&
      validateCustomFilament(cfg);
    if (err) { alert(err); return; }
    const list = store.get('customFilaments', []) || [];
    list.push(cfg); store.set('customFilaments', list);
    const fil = customFilamentObject(cfg);
    st.filamentId = fil.id; st.material = fil.type;
    saveSliceState(st); renderSlicer(projectId, index);
  });
  if ($('f-ace')) $('f-ace').addEventListener('change', e => {
    combo.aceSlot = e.target.value; saveSliceState(st);
    refreshAceBox();
  });
  if ($('f-preset')) $('f-preset').addEventListener('change', e => {
    if (e.target.value === '__personal' && personalSel) {
      applyPersonalProfile(personalSel);
      return;
    }
    combo.presetId = e.target.value;
    const newRef = comboReference(st, printer, material, combo.presetId);
    combo.values = Object.assign({}, newRef.presetValues);
    saveSliceState(st);
    renderSlicer(projectId, index);
  });
  ['machine', 'filament', 'process'].forEach(kind => {
    const el = $('f-personal-' + kind);
    if (el) el.addEventListener('change', e => {
      const next = Object.assign({}, personalSel);
      next[kind] = e.target.value;
      st.personalSelection = personalNormalizeSelection(next);
      saveSliceState(st);
      renderSlicer(projectId, index);
      const box = document.getElementById('personal-box');
      if (box) box.open = true;
    });
  });
  if ($('personal-apply')) $('personal-apply')
    .addEventListener('click', () => {
      if (personalSel) applyPersonalProfile(personalSel);
    });
  if ($('reset-preset')) $('reset-preset')
    .addEventListener('click', () => {
    combo.values = Object.assign({}, ref.presetValues);
    combo.expert = ref.personal
      ? JSON.parse(JSON.stringify(ref.personal.expert))
      : emptyExpert();
    saveSliceState(st);
    renderSlicer(projectId, index);
  });

  if (expertMode) {
    app.querySelectorAll('[data-expert-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        combo.expertSection = btn.dataset.expertTab;
        /* Aktive Suche zeigt alle Bereiche und wuerde den
           Reiterwechsel schlucken (wirkte wie tot). */
        expertSearchQuery = '';
        saveSliceState(st);
        renderSlicer(projectId, index);
        const tabs = app.querySelector('.expert-tabs');
        if (tabs && tabs.scrollIntoView) {
          tabs.scrollIntoView({ block: 'start' });
        }
      });
    });
    let expertSearchTimer = null;
    $('expert-search').addEventListener('input', e => {
      const value = e.target.value.trim();
      if (expertSearchTimer) clearTimeout(expertSearchTimer);
      expertSearchTimer = setTimeout(() => {
        const box = $('expert-groups');
        if (box) box.innerHTML = expertGroupsHtml(value);
      }, 120);
    });
    function resetExpertSection(section) {
      combo.expert[section] = {};
      (expertCatalog()[section] || []).forEach(entry => {
        if (!expertIsStandardKey(entry.key)) return;
        if (ref.presetValues[entry.key] === undefined) {
          delete values[entry.key];
        } else {
          values[entry.key] = ref.presetValues[entry.key];
        }
      });
    }
    $('expert-reset-section').addEventListener('click', () => {
      resetExpertSection(combo.expertSection);
      saveSliceState(st);
      renderSlicer(projectId, index);
    });
    $('expert-reset-all').addEventListener('click', () => {
      combo.expert = emptyExpert();
      combo.values = Object.assign({}, ref.presetValues);
      saveSliceState(st);
      renderSlicer(projectId, index);
    });
    $('expert-export').addEventListener('click', () => {
      const profile = expertExportObject({
        version: '2.10.16', printer: printer, material: material,
        preset: ref.label
      }, combo.expert, values, ref.presetValues);
      const name = 'druckwerk-expertenprofil-' + printer + '-' +
        material.toLowerCase() + '.json';
      if (window.Android && Android.shareText) {
        Android.shareText(name, JSON.stringify(profile, null, 2));
        $('expert-note').textContent =
          'Expertenprofil exportiert: nur geänderte Werte, ' +
          'getrennt Prozess/Filament/Drucker. Wieder importieren ' +
          'geht im Schnellen Slicer über „Mein Profil“.';
      } else {
        $('expert-note').textContent =
          'Export ist in dieser Umgebung nicht verfügbar.';
      }
    });
    function onExpertValue(e) {
      const el = e.target;
      const section = el.dataset && el.dataset.expertSection;
      const key = el.dataset && el.dataset.expertKey;
      if (!section || !key) return;
      const isCheckOrSelect = el.type === 'checkbox' ||
        el.tagName === 'SELECT';
      if (isCheckOrSelect !== (e.type === 'change')) return;
      const entry = expertEntry(section, key);
      if (!entry) return;
      const raw = el.type === 'checkbox'
        ? (el.checked ? '1' : '0') : el.value;
      const v = expertNormalize(entry, raw);
      const note = $('expert-note');
      if (v === null) {
        el.classList.add('expert-invalid');
        if (note && e.type === 'change') {
          note.textContent = entry.label + ' (' + key +
            '): Dieser Wert ist so nicht gültig und wurde ' +
            'nicht gespeichert.';
        }
        return;
      }
      el.classList.remove('expert-invalid');
      if (note) note.textContent = '';
      if (expertIsStandardKey(key)) {
        /* Gleicher Speicher wie Standard-Ansicht (115). */
        const field = FIELD_BY_KEY[key];
        values[key] = field.type === 'pct'
          ? v.replace(/%$/, '') : v;
      } else if (expertSameValue(entry, v,
          expertDefault(entry))) {
        delete combo.expert[section][key];
      } else {
        combo.expert[section][key] = v;
      }
      saveSliceState(st);
      const wrap = el.closest ? el.closest('.expert-field') : null;
      const dot = wrap ? wrap.querySelector('.changed-dot') : null;
      if (dot) dot.hidden = !expertFieldChanged(section, entry);
      refreshBadge();
    }
    $('expert-box').addEventListener('input', onExpertValue);
    $('expert-box').addEventListener('change', onExpertValue);
    /* Experten-Gruppen lazy füllen: erst beim Aufklappen
       Felder bauen, nicht 300 auf einmal (Hänger-Schutz). */
    $('expert-box').addEventListener('toggle', e => {
      const d = e.target;
      if (!d.open || !d.querySelector) return;
      const box = d.querySelector('[data-expert-lazy]');
      if (!box) return;
      const parts = box.getAttribute('data-expert-lazy').split('|');
      const fields = (expertCatalog()[parts[0]] || [])
        .filter(entry => entry.group === parts[1]);
      box.removeAttribute('data-expert-lazy');
      box.innerHTML = fields.map(entry =>
        expertFieldHtml(parts[0], entry)).join('');
    }, true);
  }

  if ($('slice-search')) {
    let sliceSearchTimer = null;
    $('slice-search').addEventListener('input', e => {
    const value = e.target.value;
    if (sliceSearchTimer) clearTimeout(sliceSearchTimer);
    sliceSearchTimer = setTimeout(() => {
    const q = value.trim().toLowerCase();
    app.querySelectorAll('.slice-field').forEach(row => {
      row.style.display = (!q || row.dataset.search.indexOf(q) >= 0)
        ? '' : 'none';
    });
    app.querySelectorAll('details.slice-group[data-group]').forEach(d => {
      const anyVisible = Array.from(d.querySelectorAll('.slice-field'))
        .some(row => row.style.display !== 'none');
      d.style.display = anyVisible ? '' : 'none';
      if (q && anyVisible) d.open = true;
      if (!q) d.open = false;
    });
    }, 80);
    });
  }

  window.__profileImported = function (name, text, error) {
    const box = $('import-result');
    if (!box) return;
    if (error) {
      box.innerHTML = '<div class="error">Import hat nicht geklappt: ' +
        esc(error) + '</div>';
      return;
    }
    const result = parseProfileImport(text, name);
    if (result.error) {
      box.innerHTML = '<div class="error">Import hat nicht geklappt: ' +
        esc(result.error) + '</div>';
      return;
    }
    st.imports[printer] = { name: name, values: result.values };
    ensureExpert(combo);
    EXPERT_SECTIONS.forEach(sec => {
      Object.assign(combo.expert[sec[0]],
        result.expert[sec[0]]);
    });
    combo.presetId = '__import';
    const newRef = comboReference(st, printer, material, '__import');
    combo.values = Object.assign({}, newRef.presetValues);
    saveSliceState(st);
    const unknown = result.unknown.length
      ? '<br>Nicht übernommen (' + result.unknown.length + '): ' +
        esc(result.unknown.slice(0, 12).join(', ')) +
        (result.unknown.length > 12 ? ' …' : '')
      : '';
    const secret = result.ignoredSecret
      ? '<br>' + result.ignoredSecret +
        ' sicherheitsrelevante Felder wurden ignoriert und nicht gespeichert.'
      : '';
    const matNote = result.meta.filament_type &&
        result.meta.filament_type.toUpperCase().indexOf(material) < 0
      ? '<br>Achtung: Die Datei war für ' +
        esc(result.meta.filament_type) + ' gesliced, du hast ' +
        esc(material) + ' gewählt.'
      : '';
    importSummaryHtml = '<div class="info"><div class="row">' +
      '<span class="k">Import</span><span class="v">' + esc(name) +
      '</span></div><div class="row"><span class="k">Übernommen</span>' +
      '<span class="v">' + result.count + ' Einstellungen als „Mein ' +
      'Profil“' + (result.expertCount
        ? ' (davon ' + result.expertCount + ' Expertenwerte, ' +
          'Druckerwerte nur gespeichert/exportierbar)' : '') +
      unknown + secret + matNote + '</span></div></div>';
    renderSlicer(projectId, index);
    const details = document.getElementById('import-box');
    if (details) details.open = true;
  };
  if ($('import-profile')) $('import-profile')
    .addEventListener('click', () => {
    if (window.Android && Android.pickProfileFile) {
      Android.pickProfileFile();
    } else {
      $('import-result').innerHTML =
        '<div class="error">Dateiauswahl ist in dieser Umgebung nicht verfügbar.</div>';
    }
  });

  function bindFriendlyHelp(box) {
    if (!box || !box.querySelector) return;
    const btn = box.querySelector('[data-nav]');
    if (btn && btn.addEventListener) {
      btn.addEventListener('click', () => {
        location.hash = btn.getAttribute('data-nav');
      });
    }
  }
  let lastGcode = null;
  let lastSliceCfg = null;
  window.__sliceProgress = function (percent, text) {
    const wrap = $('progress-wrap'); if (!wrap) return;
    wrap.classList.add('on');
    $('progress-fill').style.width = percent + '%';
    $('progress-text').textContent = percent + ' % · ' + text;
  };
  window.__sliceDone = function (json) {
    const btn = $('do-slice'); if (!btn) return;
    btn.disabled = false; btn.textContent = 'Slicen';
    $('cancel-slice').style.display = 'none';
    let r;
    try { r = JSON.parse(json); } catch (e) { r = { error: 'Unlesbares Ergebnis.' }; }
    const box = $('slice-result');
    if (r.error) {
      $('progress-text').textContent = '';
      box.innerHTML = easyMode
        ? friendlySliceError(r.error)
        : '<div class="error">Slicen hat nicht geklappt: ' +
          esc(r.error) + '</div>';
      bindFriendlyHelp(box);
      return;
    }
    lastGcode = r;
    window.__sliceProgress(100, 'Fertig');
    let sliceEntry = null;
    if (typeof DruckVerlauf !== 'undefined') {
      sliceEntry = DruckVerlauf.add({
        type: 'slice', fileName: r.gcodeName || file.name,
        printer: lastSliceCfg ? printerNameFor(lastSliceCfg.printer) : '',
        printerKey: lastSliceCfg ? lastSliceCfg.printer : printer,
        aceSlot: lastSliceCfg ? String(lastSliceCfg.aceSlot || '') : '',
        modelName: file.name,
        gcodePath: r.gcodePath || '', gcodeSize: r.gcodeSize || 0,
        material: lastSliceCfg ? lastSliceCfg.material : material,
        estTimeSec: r.print_time_s, filamentG: r.filament_g,
        result: 'gesliced', source: 'app',
        note: lastSliceCfg && lastSliceCfg.objects
          ? 'Platte: ' + aceAssignmentText(lastSliceCfg)
          : 'Modell: ' + file.name
      });
      lastGcode.historyId = sliceEntry.id;
    }
    const de = (n, digits) => Number(n).toFixed(digits).replace('.', ',');
    const grams = r.filament_g ? de(r.filament_g, 1) + ' g' : '–';
    const meters = r.filament_mm ? ' · ' + de(r.filament_mm / 1000, 2) + ' m' : '';
    const cost = estimateCostEur(r.filament_g, combo.pricePerKg);
    const costRow = cost !== null
      ? '<div class="row"><span class="k">Kosten (Schätzung)</span>' +
        '<span class="v">' + de(cost, 2) + ' €</span></div>' : '';
    const layersRow = r.layers
      ? '<div class="row"><span class="k">Schichten</span><span class="v">' +
        r.layers + '</span></div>' : '';
    /* Schnittstelle für Etappe C (HA-Brücke): gesliceter G-Code +
       Zuordnung; Start nur nach ausdrücklicher Bestätigung. */
    window.__lastSliceResult = {
      gcodePath: r.gcodePath, gcodeName: r.gcodeName,
      gcodeSize: r.gcodeSize,
      printer: lastSliceCfg ? lastSliceCfg.printer : printer,
      material: lastSliceCfg ? lastSliceCfg.material : material,
      aceSlot: lastSliceCfg ? lastSliceCfg.aceSlot : combo.aceSlot,
      objects: lastSliceCfg ? lastSliceCfg.objects || null : null,
      historyId: r.historyId || null
    };
    const warns = (appSettings().slicer.showWarnings &&
        r.warnings && r.warnings.length)
      ? '<div class="row"><span class="k">Warnungen</span><span class="v">' +
        esc(r.warnings.map(translateSlicerWarning).join('; ')) + '</span></div>' : '';
    box.innerHTML = (easyMode
      ? easyStepsHtml(4) +
        '<p class="easy-printer"><strong>Fertig!</strong> ' +
        'Schritt 4: Wähle unten, wie gedruckt wird. ' +
        'Prüfe vorher kurz Zeit und Filament.</p>' : '') +
      '<div class="info">' +
      '<div class="row"><span class="k">Druckzeit (Schätzung)</span><span class="v">' +
      fmtDuration(r.print_time_s) + '</span></div>' +
      '<div class="row"><span class="k">Filament</span><span class="v">' +
      grams + meters + '</span></div>' + layersRow + costRow +
      '<div class="row"><span class="k">G-Code</span><span class="v">' + esc(r.gcodeName || '') +
      ' · ' + fmtSize(r.gcodeSize || 0) + '</span></div>' +
      (r.expertMachineIgnored
        ? '<div class="row"><span class="k">Experten-Druckerwerte</span>' +
          '<span class="v">' + r.expertMachineIgnored +
          ' gespeichert/exportierbar, von der Engine-' +
          'Schnittstelle nicht übernommen (Maschinenprofil gilt)' +
          '</span></div>' : '') +
      '<div class="row"><span class="k">Profil</span><span class="v">' +
      esc(r.printerPreset || '') + '<br>' + esc(ref.label) +
      (countAdapted(values, ref.presetValues) ? ' (angepasst)' : '') +
      '<br>' + esc(r.filamentPreset || '') + '</span></div>' +
      warns + '</div>' +
      '<div class="actions"><button class="btn" id="preview-gcode">Schicht-Vorschau ansehen</button></div>' +
      printRouteButtonsHtml(appSettings().routeOrder) +
      '<div class="actions">' +
      '<button class="btn" id="share-gcode">G-Code teilen / speichern</button></div>' +
      (r.filament_g
        ? '<div class="actions"><button class="btn" id="deduct-slice">' +
          'Filament abziehen (' +
          Number(r.filament_g).toFixed(1).replace('.', ',') +
          ' g vorgeschlagen)</button></div>' : '') +
      '<p class="form-note">Cloud ist der empfohlene Weg: Der Drucker ' +
      'bleibt im Anycubic-Konto und in Home Assistant – auch beim ' +
      'Weg über Home Assistant. LAN geht nur ' +
      'zuhause und wirft den Drucker aus Konto und Home Assistant ' +
      '(Neu-Kopplung nötig). Vor dem ersten Druck: G-Code prüfen und ' +
      'erste Schicht beobachten.</p>' +
      '<div class="send-box" id="send-box"></div>';
    $('preview-gcode').addEventListener('click', () => {
      if (!lastGcode) return;
      openGcodePreview({
        title: lastGcode.gcodeName, size: lastGcode.gcodeSize,
        printerKey: lastSliceCfg ? lastSliceCfg.printer : printer,
        material: lastSliceCfg ? lastSliceCfg.material : material,
        readChunk: (offset, length) =>
          (window.Android && Android.readGcodeChunk)
            ? Android.readGcodeChunk(lastGcode.gcodePath, offset, length)
            : ''
      });
    });
    $('share-gcode').addEventListener('click', () => {
      if (lastGcode && window.Android && Android.shareGcode) {
        Android.shareGcode(lastGcode.gcodePath, lastGcode.gcodeName);
      }
    });
    $('cloud-print').addEventListener('click', () => {
      if (lastGcode && typeof startCloudFlow === 'function') {
        startCloudFlow(lastGcode, lastSliceCfg);
      }
    });
    $('ha-print').addEventListener('click', () => {
      if (lastGcode && typeof startHaFlow === 'function') {
        startHaFlow(lastGcode, lastSliceCfg);
      }
    });
    $('send-gcode').addEventListener('click', () => {
      if (lastGcode && typeof startSendFlow === 'function') {
        startSendFlow(lastGcode, lastSliceCfg);
      }
    });
    const deductBtn = $('deduct-slice');
    if (deductBtn) deductBtn.addEventListener('click', () => {
      if (lastGcode && typeof showFilamentDeduct === 'function') {
        showFilamentDeduct(lastGcode.filament_g, lastGcode.gcodeName,
          lastSliceCfg ? lastSliceCfg.material : material,
          lastGcode.historyId || null);
      }
    });
  };
  $('cancel-slice').addEventListener('click', () => {
    if (window.Android && Android.cancelSlice) Android.cancelSlice();
  });
  $('do-slice').addEventListener('click', async () => {
    const presetInfo = SLICER_PRESETS[printer] || {};
    if (presetInfo.sliceableInApp === false) {
      $('slice-result').innerHTML = '<div class="error">' +
        esc(presetInfo.sliceBlockReason ||
          'Slicen geht für diesen Drucker in der App noch nicht ehrlich.') +
        '</div>';
      return;
    }
    if (!window.Android || !Android.sliceModel) {
      $('slice-result').innerHTML = easyMode
        ? friendlySliceError('Slicer ist in dieser Umgebung ' +
          'nicht verfügbar.')
        : '<div class="error">Slicer ist in dieser Umgebung ' +
          'nicht verfügbar.</div>';
      bindFriendlyHelp($('slice-result'));
      return;
    }
    const errors = validateValues(values)
      .concat(validateExpertValues(combo.expert));
    if (values.spiral_mode === '1' &&
        parseFloat(values.sparse_infill_density || '0') > 0) {
      errors.push('Spiralvase-Modus geht nur mit 0 % Infill und einer Wand.');
    }
    if (errors.length) {
      $('slice-result').innerHTML = easyMode
        ? friendlySliceError(errors.join(' '))
        : '<div class="error">Bitte prüfen:<br>' +
          errors.map(esc).join('<br>') + '</div>';
      bindFriendlyHelp($('slice-result'));
      return;
    }
    const overrides = buildOverrides(values, ref.baseValues);
    /* Expertenwerte zusätzlich zu den Standardwerten:
       Prozess/Filament an die Engine, Drucker getrennt
       (JNI nimmt keine Drucker-Overrides an, siehe Slicer.java). */
    const expertOv = buildExpertOverrides(combo.expert);
    Object.assign(overrides.process, expertOv.process);
    Object.assign(overrides.filament, expertOv.filament);
    const settings = {
      printer: printer,
      material: material,
      filamentId: st.filamentId,
      nozzle: st.nozzle || 0.4,
      processPreset: ref.engineName,
      filamentPreset: ref.filamentEngineName,
      overrides: overrides.process,
      filamentOverrides: overrides.filament,
      machineOverrides: expertOv.machine,
      expertCounts: {
        process: Object.keys(expertOv.process).length,
        filament: Object.keys(expertOv.filament).length,
        machine: Object.keys(expertOv.machine).length
      },
      layerHeight: parseFloat(values.layer_height || '0.28'),
      aceSlot: combo.aceSlot,
      personalProfile: ref.personal ? {
        machine: ref.personal.machine,
        filament: ref.personal.filament,
        process: ref.personal.process
      } : undefined
    };
    let effectiveSlicePath = slicePath;
    let effectiveName = file.name;
    if (isPlate) {
      $('do-slice').disabled = true;
      $('do-slice').textContent = 'Platte wird zusammengeführt …';
      try {
        const prepared = await preparePlateSlice(printer);
        effectiveSlicePath = prepared.slicePath;
        effectiveName = prepared.name;
        settings.objects = prepared.objects;
        /* LAN-Start/Cloud nutzen den Slot des ersten Objekts */
        settings.aceSlot = prepared.objects[0].slot;
        combo.aceSlot = settings.aceSlot;
      } catch (err) {
        if (!$('do-slice') || !$('slice-result')) return;
        $('do-slice').disabled = false;
        $('do-slice').textContent = 'Slicen';
        $('slice-result').innerHTML =
          '<div class="error">Platte konnte nicht vorbereitet ' +
          'werden: ' + esc(err.message || err) + '</div>';
        return;
      }
    }
    /* Waehrend Platten-Vorbereitung weg navigiert: nicht slicen. */
    if (!$('do-slice') || !$('slice-result')) return;
    lastSliceCfg = settings;
    saveSliceState(st);
    if (typeof haRememberChoice === 'function') {
      haRememberChoice(printer, combo.aceSlot, material);
    }
    $('slice-result').innerHTML = '';
    $('do-slice').disabled = true;
    $('do-slice').textContent = 'Slicen läuft …';
    $('cancel-slice').style.display = '';
    window.__sliceProgress(1, 'Start …');
    Android.sliceModel(effectiveSlicePath, effectiveName,
      JSON.stringify(settings));
  });
  if (window.__dwAutoSliceRoute &&
      window.__dwAutoSliceRoute === (location.hash || '')) {
    window.__dwAutoSliceRoute = '';
    setTimeout(function () {
      const b = $('do-slice');
      if (b && !b.disabled) b.click();
    }, 60);
  }
}

/* ---------- Slicen: Grundsätzlicher Slicer + bekannte Slicer ---------- */
const KNOWN_SLICERS = [
  ['anycubic', 'Anycubic Slicer Next', 'Eingebaute Engine mit Anycubic-Profilen. Für deine Anycubic-Drucker direkt hier slicen.']
];
/* Modelle fuer die Auswahl im grossen Slicer (Schnell + 525):
   Bibliothek + eigene Dateien, kein G-Code. */
function slicerModelOptions() {
  const models = [];
  DATA.projects.forEach(function (pr) {
    pr.files.forEach(function (f, i) {
      if (!/\.gcode$/i.test(f.name)) models.push({
        route: '#/s/' + pr.id + '/' + i,
        label: pr.name + ' · ' + (f.title || f.name) });
    });
  });
  try {
    myFiles().filter(function (f) {
      return f.format !== 'GCODE' && !f.missing;
    }).forEach(function (f) { models.push({
      route: '#/s/my/' + f.id, label: 'Meine Datei · ' + f.name }); });
  } catch (e) {}
  return models;
}
/* v2.9.6 (Nutzer): Schneller Slicer und 525er öffnen direkt den
   grossen Slicer am Modell statt Mini-Vorformular mit toten
   Span-Reitern. Schnell = Modell/Drucker/Filament/ACE/Preset +
   Schnell-Felder + alle Gruppen (115). 525 = echte Reiter
   Prozess/Filament/Drucker mit Gruppen, Suche und Werten.
   Modell oben wechseln, zuletzt gewähltes bleibt. */
function renderBasicSlicer(depth) {
  slicerDepthOverride = depth === 'all' ? 'all' : 'fast';
  const models = slicerModelOptions();
  if (!models.length) {
    app.innerHTML =
      '<header class="top"><div class="eyebrow">Slicen</div>' +
      '<h1>' + (slicerDepthOverride === 'all'
        ? 'Alle 525 Einstellungen'
        : 'Schneller Slicer') + '</h1>' +
      '<div class="sub">Noch kein Modell da. Importiere eine ' +
      'STL-/3MF-Datei oder wähle ein Teil aus der Bibliothek, ' +
      'dann öffnen sich hier alle Einstellungen.</div></header>' +
      '<div class="actions">' +
      '<button class="btn primary" data-nav="#/bibliothek">' +
      'Bibliothek öffnen</button>' +
      '<button class="btn" data-nav="#/generator">' +
      'Teil erstellen</button></div>' + bottomNav('library');
    bindCommon();
    return;
  }
  const saved = store.get('lastSlicerModelRoute', '');
  const chosen = models.find(m => m.route === saved) || models[0];
  const parts = chosen.route.replace(/^#\/s\//, '').split('/');
  renderSlicer(parts[0], parts.slice(1).join('/'));
}
function renderSlicerChoose(focusId) {
  const chosen = 'anycubic';
  app.innerHTML =
    '<header class="top"><div class="eyebrow">Slicen · Unterordner</div>' +
    '<h1>Slicer auswählen</h1><div class="sub">Dein Slicer: ' +
    'Anycubic Slicer Next mit eingebauter Engine.</div></header>' +
    KNOWN_SLICERS.map(function (o) {
      return '<section class="printer-card"' +
        (chosen === o[0] ? ' style="outline:3px solid var(--accent)"' : '') +
        '><h2>' + (chosen === o[0] ? '✓ ' : '') + esc(o[1]) + '</h2>' +
        '<p class="small-note">' + esc(o[2]) + '</p>' +
        '<div class="actions"><button class="btn' +
        (chosen === o[0] ? ' primary' : '') +
        '" data-preferred-slicer="' + o[0] + '">' +
        (chosen === o[0] ? 'Ausgewählt' : 'Diesen Slicer nutzen') +
        '</button></div></section>';
    }).join('') +
    '<div class="actions"><button class="btn primary" ' +
    'data-nav="#/slicer-schnell">Schneller Slicer</button>' +
    '<button class="btn" data-nav="#/slicer-alle">Alle 525 Einstellungen</button>' +
    '<button class="btn" data-nav="#/plate">3D-Ansicht</button>' +
    '<button class="btn" data-nav="#/einstellungen">Einstellungen</button></div>' +
    bottomNav('library');
  bindCommon();
  app.querySelectorAll('[data-preferred-slicer]').forEach(btn => {
    btn.addEventListener('click', () => {
      store.set('preferredSlicer',
        btn.getAttribute('data-preferred-slicer'));
      renderSlicerChoose(btn.getAttribute('data-preferred-slicer'));
    });
  });
}
/* Slicen-Menue unten: Testdrucke mit XYZ-Wuerfel zuerst. */
function renderTestPrints() {
  var p = (typeof haTestModelProject === 'function')
    ? haTestModelProject() : null;
  var files = p ? p.files : [];
  app.innerHTML =
    '<header class="top"><div class="eyebrow">Slicen · Testdrucke</div>' +
    '<h1>🧪 Testdrucke</h1>' +
    '<div class="sub">XYZ-Würfel und alle Kalibrier-/Testmodelle. ' +
    'Antippen, slicen, dann über Home Assistant: Upload und Start ' +
    'getrennt bestätigen, dann eine Bestätigung (Bett frei, ' +
    'richtiger Drucker, Filament passt, erste Schicht ' +
    'beobachten) und „Druck starten“. Nichts startet von ' +
    'allein.</div></header>' +
    (typeof xyzTestCardHtml === 'function'
      ? xyzTestCardHtml('slicer') : '') +
    files.map(function (f, i) {
      var xyz = /xyz/i.test(f.name);
      return '<article class="card file-card"><span class="thumb">' +
        '<span class="thumb-empty">🧪</span></span>' +
        '<span class="body"><span class="title">' +
        esc(f.title || f.name) + '</span>' +
        '<span class="meta">' + esc(f.name) + '</span>' +
        '<span class="actions">' +
        '<button class="btn' + (xyz ? ' primary' : '') +
        '" data-testdruck-open="#/s/testmodelle/' + i + '">' +
        (xyz ? '🧪 XYZ-Würfel-Testdruck (geführt)'
             : 'Testdruck slicen (geführt)') + '</button>' +
        '<button class="btn" data-nav="#/v/testmodelle/' + i +
        '">Ansehen</button></span></span></article>';
    }).join('') +
    '<p class="local-note">Suche in der Bibliothek: „Test“ ' +
    'oder „XYZ“ findet diese Modelle auch.</p>' +
    bottomNav('library');
  bindCommon();
  if (typeof bindTestPrintCards === 'function') {
    bindTestPrintCards(app);
  }
}
function renderGcodeLibrary() {
  let files = [];
  try {
    files = myFiles().filter(f => f.format === 'GCODE');
  } catch (e) { files = []; }
  app.innerHTML =
    '<header class="top"><div class="eyebrow">Slicen</div>' +
    '<h1>G-Code</h1><div class="sub">Fertige Druckdateien ' +
    'ansehen, prüfen und zum Drucker schicken.</div></header>' +
    (files.length ? files.map(function (f) {
      return '<article class="card file-card" data-open-my="#/g/my/' +
        esc(f.id) + '" tabindex="0"><span class="thumb">' +
        '<span class="thumb-empty">≣</span></span>' +
        '<span class="body"><span class="title">' + esc(f.name) +
        '</span><span class="meta">' + fmtSize(f.size) +
        ' · G-Code</span></span><span class="badge">G-Code</span>' +
        '</article>';
    }).join('') :
      '<div class="empty"><strong>Noch kein G-Code da.</strong><br>' +
      'Slice ein Modell oder importiere eine ' +
      'fertige .gcode-Datei. Danach steht sie hier.</div>') +
    '<div class="actions"><button class="btn primary" ' +
    'data-nav="#/plate">3D-Ansicht</button>' +
    '<button class="btn" id="gcode-import">G-Code importieren</button>' +
    '</div>' + bottomNav('library');
  bindCommon();
  const imp = document.getElementById('gcode-import');
  if (imp) imp.addEventListener('click', () => {
    if (typeof startImport === 'function') startImport(null);
  });
}

function route(keepScroll) {
  /* Ersteinrichtung (v2.4.5): nur bei neuer Installation ohne
     Daten automatisch zeigen. Bestandskunden (HA verbunden,
     Favoriten/Importe/Einstellungen vorhanden) sehen sie nie
     automatisch – Logik in library.js. */
  var startHash = location.hash || '#/';
  if ((startHash === '#/' || startHash === '' || startHash === '#') &&
      typeof shouldAutoShowOnboarding === 'function' &&
      shouldAutoShowOnboarding()) {
    if (typeof markOnboardingStarted === 'function') {
      markOnboardingStarted();
    }
    location.hash = '#/ersteinrichtung';
    if (typeof renderOnboarding === 'function') {
      updateMenuButton();
      if (typeof window.__resetScrollHeader === 'function') {
        window.__resetScrollHeader();
      }
      window.scrollTo(0, 0);
      renderOnboarding();
      return;
    }
  }
  if (typeof serverHousekeeping === 'function') serverHousekeeping();
  if (viewer) { viewer.destroy(); viewer = null; }
  if (typeof printerTimer !== 'undefined' && printerTimer &&
      (location.hash || '').indexOf('#/printers') !== 0) {
    clearInterval(printerTimer); printerTimer = null;
  }
  /* HA-Auto-Aktualisierung/Kamera nur bei offener Ansicht */
  if (typeof haSyncAutoRefresh === 'function') haSyncAutoRefresh();
  if (typeof haSyncCameraTimer === 'function') haSyncCameraTimer();
  if ((location.hash || '').indexOf('#/homeassistant') !== 0 &&
      typeof haCloseCameraFullscreen === 'function') {
    haCloseCameraFullscreen();
  }
  const hash = location.hash || '#/';
  const parts = hash.replace(/^#\//, '').split('/');
  if (['slicer-schnell', 'slicer-grund', 'slicer-alle', 's',
       'filament'].indexOf(parts[0]) < 0) {
    slicerDepthOverride = '';
  }
  updateMenuButton();
  if (!keepScroll) {
    if (typeof window.__resetScrollHeader === 'function') {
      window.__resetScrollHeader();
    }
    window.scrollTo(0, 0);
  }
  if (parts[0] === 'p' && parts[1]) renderProject(parts[1]);
  else if (parts[0] === 'myfolder' && parts[1]) renderMyFolder(parts[1]);
  else if (parts[0] === 'g' && parts[1] === 'my' && parts[2]) renderImportedGcode(parts[2]);
  else if (parts[0] === 'bibliothek') renderLibrary();
  else if (parts[0] === 'finden' &&
      typeof renderFindModels === 'function') {
    renderFindModels();
    if (parts[1] === 'verlauf') {
      scrollToMenuSection('find-history-section');
    }
  }
  else if (parts[0] === 'fav') renderFavorites();
  else if (parts[0] === 'mehr') renderMore();
  else if (parts[0] === 'server' &&
      typeof renderServerPage === 'function') renderServerPage(parts[1]);
  else if ((parts[0] === 'ersteinrichtung' ||
      parts[0] === 'onboarding') &&
      typeof renderOnboarding === 'function') renderOnboarding();
  else if (parts[0] === 'einstellungen') {
    renderSettings();
    if (parts[1] === 'about') scrollToMenuSection('settings-about');
    if (parts[1] === 'diagnose') {
      scrollToMenuSection('settings-diagnose');
    }
  }
  else if (parts[0] === 'slicer-schnell' || parts[0] === 'slicer-grund') renderBasicSlicer('fast');
  else if (parts[0] === 'slicer-alle') renderBasicSlicer('all');
  else if (parts[0] === 'slicer-waehlen') renderSlicerChoose(parts[1]);
  else if (parts[0] === 'gcode') renderGcodeLibrary();
  else if (parts[0] === 'testdrucke') renderTestPrints();
  else if (parts[0] === 'handbuch' && parts[1]) renderManualChapter(parts[1]);
  else if (parts[0] === 'handbuch') renderManual();
  else if (parts[0] === 'filament') renderBasicSlicer('fast'); /* Spulen am Handy entfernt */
  else if (parts[0] === 'verlauf') renderHistory();
  else if (parts[0] === 'sicherung') renderBackup();
  else if (parts[0] === 'plate') renderPlate();
  else if (parts[0] === 'generator' && parts[1] === 'ki') renderGenerator();
  else if (parts[0] === 'generator' && parts[1]) renderGeneratorDetail(parts[1]);
  else if (parts[0] === 'generator') renderGenerator();
  else if (parts[0] === 'homeassistant') renderHomeAssistant();
  else if (parts[0] === 'printers') { renderPrinters(parts[1]); refreshAllPrinters(); }
  else if (parts[0] === 'v' && parts[1] !== undefined && parts[2] !== undefined) renderViewer(parts[1], parts[2]);
  else if (parts[0] === 's' && parts[1] !== undefined && parts[2] !== undefined) renderSlicer(parts[1], parts[2]);
  else renderHome();
  /* v2.5.3: Hilfe + Modus-Umschalter an jeder Stelle */
  if (typeof appendHelpBar === 'function') appendHelpBar(parts);
  updateDrawerState();
}
window.addEventListener('hashchange', () => route(false));
initDrawer();
route(false);
if (typeof initI18n === 'function') initI18n();
