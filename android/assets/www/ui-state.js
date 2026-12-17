'use strict';
/* DruckWerk UI-Zustand + eigene Auswahlfelder.
   - Kein natives <select>-Popup und keine Textmarkierung:
     jedes Select wird durch einen großen Knopf ersetzt, die
     Auswahl öffnet als eigenes Blatt mit Abbrechen/Zurück.
   - Letzter Zustand (Route/Ansicht, Scroll, Generator- und
     Slicer-Auswahl) wird lokal gespeichert. Keine Passwörter,
     Tokens, PINs oder API-Schlüssel. */
(function () {
  var KEY = 'druckwerk.uiState.v1';
  var state = {};
  try { state = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; }
  catch (e) { state = {}; }
  var saveTimer = 0;
  function saveNow() {
    /* __restoreScroll ist nur fuer diesen Start: nie speichern,
       sonst springt die App bei jedem Start zur alten Stelle. */
    var copy = Object.assign({}, state);
    delete copy.__restoreScroll;
    try { localStorage.setItem(KEY, JSON.stringify(copy)); } catch (e) {}
    if (typeof window.__dwUiStateSaved === 'function') {
      try { window.__dwUiStateSaved(state); } catch (e) {}
    }
  }
  function saveSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(function () { saveTimer = 0; saveNow(); }, 180);
  }
  function patch(patchObj) {
    Object.keys(patchObj || {}).forEach(function (k) {
      if (/token|pass|secret|pin|api|key/i.test(k)) return;
      state[k] = patchObj[k];
    });
    state.savedAt = Date.now();
    saveSoon();
    return state;
  }
  function cleanRoute(route) {
    route = String(route || '');
    if (!/^#\/[a-z0-9/_-]*$/i.test(route)) return '';
    if (/ersteinrichtung|onboarding/i.test(route)) return '';
    return route;
  }
  /* Android: Route vor app.js wiederherstellen, damit nach
     Schließen nicht Start, sondern z. B. Einstellungen kommt. */
  var savedRoute = cleanRoute(state.route);
  if (savedRoute && (!location.hash || location.hash === '#/' ||
      location.hash === '#')) {
    try { history.replaceState(null, '', savedRoute); }
    catch (e) { location.hash = savedRoute; }
    state.__restoreScroll = Number(state.scrollY) || 0;
    delete state.scrollY;
  }
  window.DWUiState = {
    get: function () { return state; },
    patch: patch,
    saveNow: saveNow,
    setExternal: function (external) {
      if (external && typeof external === 'object') {
        state = Object.assign({}, external, state);
        saveSoon();
      }
      return state;
    }
  };

  function rememberRouteAndScroll() {
    var route = cleanRoute(location.hash || '#/');
    var main = document.getElementById('main');
    var y = main ? main.scrollTop : (window.scrollY || 0);
    var next = { route: route || '#/', scrollY: Math.round(y) };
    if (route.indexOf('#/einstellungen') === 0) {
      next.settingsSection = route.split('/')[2] || 'start';
    }
    patch(next);
  }
  window.addEventListener('hashchange', function () {
    setTimeout(rememberRouteAndScroll, 60);
  });
  var scrollTimer = 0;
  document.addEventListener('scroll', function () {
    if (scrollTimer) return;
    scrollTimer = setTimeout(function () {
      scrollTimer = 0; rememberRouteAndScroll();
    }, 350);
  }, true);
  window.addEventListener('pagehide', function () {
    rememberRouteAndScroll(); saveNow();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') {
      rememberRouteAndScroll(); saveNow();
    }
  });
  window.addEventListener('load', function () {
    var y = Number(state.__restoreScroll) || 0;
    delete state.__restoreScroll;
    if (y > 0) {
      [80, 350, 900].forEach(function (ms) {
        setTimeout(function () {
          var main = document.getElementById('main');
          if (main) main.scrollTop = y;
          else window.scrollTo(0, y);
        }, ms);
      });
    }
  });

  /* Generator/Slicer-Auswahl generisch merken (nur harmlose IDs). */
  document.addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest(
      '[data-gen-cat],[data-gen-sub],[data-gen-cat-chip],' +
      '[data-gen-sub-chip],[data-view],[data-drawer-nav]');
    if (!el) return;
    var p = {};
    if (el.dataset.genCat) p.generatorCategory = el.dataset.genCat;
    if (el.dataset.genSub) p.generatorSub = el.dataset.genSub;
    if (el.dataset.genCatChip) p.generatorCategory = el.dataset.genCatChip;
    if (el.dataset.genSubChip) p.generatorSub = el.dataset.genSubChip;
    if (el.dataset.view) p.view = el.dataset.view;
    if (el.dataset.drawerNav) p.route = el.dataset.drawerNav;
    if (Object.keys(p).length) patch(p);
  }, true);
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el || !el.id) return;
    if (/token|pass|secret|pin|api|key/i.test(el.id)) return;
    if (el.id === 'gen-search' || el.id === 'gen-q') {
      patch({ generatorSearch: String(el.value || '').slice(0, 120) });
    }
  }, true);
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || el.tagName !== 'SELECT' || !el.id) return;
    if (/token|pass|secret|pin|api|key/i.test(el.id)) return;
    var map = {
      'gen-cat': 'generatorCategory',
      'printer': 'slicerPrinter', 'ch-printer': 'slicerPrinter',
      'plate-printer': 'slicerPrinter', 'gen-printer': 'slicerPrinter',
      'filament': 'slicerFilament', 'ch-filament': 'slicerFilament',
      'plate-material': 'slicerMaterial',
      'preset': 'slicerPreset', 'nozzle': 'slicerNozzle',
      'set-language': 'language', 'lang-sel': 'language',
      'theme-sel': 'theme', 'set-view': 'libraryView',
      'set-layer': 'layerHeight', 'sort': 'librarySort'
    };
    if (map[el.id]) {
      var p = {}; p[map[el.id]] = String(el.value || '').slice(0, 160);
      patch(p);
    }
  }, true);

  /* ---------- Eigene Auswahlfelder ---------- */
  var openSheet = null;
  function labelFor(select) {
    var lab = '';
    if (select.id) {
      var byFor = document.querySelector(
        'label[for="' + CSS.escape(select.id) + '"]');
      if (byFor) lab = byFor.textContent.trim();
    }
    if (!lab) {
      var wrap = select.closest('label,.field');
      if (wrap) {
        var clone = wrap.cloneNode(true);
        clone.querySelectorAll('select,button,input')
          .forEach(function (n) { n.remove(); });
        lab = clone.textContent.trim();
      }
    }
    return lab || select.getAttribute('aria-label') || 'Auswahl';
  }
  function selectedText(select) {
    var opt = select.options[select.selectedIndex];
    return opt ? opt.textContent.trim() : 'Bitte wählen';
  }
  function closeSheet(restoreFocus) {
    if (!openSheet) return;
    var sheet = openSheet;
    openSheet = null;
    sheet.remove();
    document.body.classList.remove('dw-select-open');
    if (restoreFocus && sheet.__returnFocus) {
      try { sheet.__returnFocus.focus(); } catch (e) {}
    }
  }
  function openSelect(select, button) {
    closeSheet(false);
    try { window.getSelection && window.getSelection().removeAllRanges(); }
    catch (e) {}
    var overlay = document.createElement('div');
    overlay.className = 'dw-select-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', labelFor(select));
    var options = Array.prototype.slice.call(select.options);
    var optionsLower = options.map(function (opt) {
      return opt.textContent.toLowerCase();
    });
    overlay.innerHTML =
      '<div class="dw-select-sheet">' +
      '<div class="dw-select-head"><button type="button" ' +
      'class="dw-select-cancel">‹ Zurück</button>' +
      '<strong></strong><span></span></div>' +
      (options.length > 12
        ? '<input class="dw-select-search" type="search" ' +
          'placeholder="Suchen …" aria-label="Auswahl suchen">'
        : '') +
      '<div class="dw-select-options" role="listbox"></div>' +
      '<button type="button" class="dw-select-cancel dw-select-bottom">' +
      'Abbrechen</button></div>';
    overlay.querySelector('strong').textContent = labelFor(select);
    var list = overlay.querySelector('.dw-select-options');
    function renderOptions(query) {
      list.innerHTML = '';
      var q = String(query || '').toLowerCase();
      var shown = 0;
      var frag = document.createDocumentFragment
        ? document.createDocumentFragment() : list;
      var matched = 0;
      var ordered = options.map(function (opt, i) { return i; })
        .sort(function (a, b) {
          /* Gewählter Eintrag immer zuerst sichtbar. */
          var sa = options[a].value === select.value ? 0 : 1;
          var sb = options[b].value === select.value ? 0 : 1;
          return sa - sb || a - b;
        });
      ordered.forEach(function (optIndex) {
        var opt = options[optIndex];
        if (q && optionsLower[optIndex].indexOf(q) < 0) return;
        matched++;
        if (shown >= 120) return;
        shown++;
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'dw-select-option' +
          (opt.value === select.value ? ' selected' : '');
        b.setAttribute('role', 'option');
        b.setAttribute('aria-selected',
          opt.value === select.value ? 'true' : 'false');
        b.disabled = !!opt.disabled;
        b.innerHTML = '<span></span><b aria-hidden="true">' +
          (opt.value === select.value ? '✓' : '') + '</b>';
        b.querySelector('span').textContent = opt.textContent.trim();
        b.addEventListener('click', function () {
          select.value = opt.value;
          select.dispatchEvent(new Event('input', { bubbles: true }));
          select.dispatchEvent(new Event('change', { bubbles: true }));
          syncButton(select);
          closeSheet(true);
        });
        frag.appendChild(b);
      });
      if (frag !== list) list.appendChild(frag);
      if (!shown) {
        list.innerHTML = '<p class="dw-select-empty">' +
          'Nichts gefunden. Zurück geht immer.</p>';
      } else if (matched > shown) {
        var more = document.createElement('p');
        more.className = 'dw-select-empty';
        more.textContent = 'Erste ' + shown + ' von ' +
          matched + ' Treffern – oben suchen zum Eingrenzen.';
        list.appendChild(more);
      }
    }
    renderOptions('');
    overlay.querySelectorAll('.dw-select-cancel')
      .forEach(function (b) {
        b.addEventListener('click', function () { closeSheet(true); });
      });
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) closeSheet(true);
    });
    var search = overlay.querySelector('.dw-select-search');
    if (search) {
      var searchTimer = 0;
      search.addEventListener('input', function () {
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(function () {
          searchTimer = 0; renderOptions(search.value);
        }, 90);
      });
    }
    overlay.__returnFocus = button;
    document.body.appendChild(overlay);
    document.body.classList.add('dw-select-open');
    openSheet = overlay;
    var focusTarget = overlay.querySelector(
      '.dw-select-option.selected') ||
      overlay.querySelector('.dw-select-cancel');
    if (focusTarget) focusTarget.focus();
    var selected = overlay.querySelector('.dw-select-option.selected');
    if (selected) selected.scrollIntoView({ block: 'center' });
  }
  function syncButton(select) {
    var btn = select.__dwButton;
    if (!btn) return;
    /* Nur bei echter Aenderung schreiben: sonst loest der
       MutationObserver ueber enhanceAll eine Endlosschleife
       aus und die App haengt/CPU laeuft heiss. */
    var text = selectedText(select);
    var span = btn.querySelector('.dw-select-value');
    if (span && span.textContent !== text) span.textContent = text;
    if (btn.disabled !== !!select.disabled) {
      btn.disabled = !!select.disabled;
    }
    var label = labelFor(select) + ': ' + text;
    if (btn.getAttribute('aria-label') !== label) {
      btn.setAttribute('aria-label', label);
    }
  }
  function enhance(select) {
    if (!select || select.dataset.dwEnhanced || !select.parentNode) return;
    if (select.closest('.dw-select-overlay')) return;
    /* Slicer-Auswahl macht slicer.js allein (kein Doppel-Blatt/Absturz). */
    if (select.closest('.slice-form')) return;
    select.dataset.dwEnhanced = '1';
    select.classList.add('dw-native-select-hidden');
    select.setAttribute('aria-hidden', 'true');
    select.tabIndex = -1;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dw-select-btn';
    btn.innerHTML = '<span class="dw-select-value"></span>' +
      '<span class="dw-select-chevron" aria-hidden="true">⌄</span>';
    select.__dwButton = btn;
    select.parentNode.insertBefore(btn, select.nextSibling);
    syncButton(select);
    btn.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      openSelect(select, btn);
    });
    btn.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    });
    select.addEventListener('change', function () { syncButton(select); });
  }
  function enhanceAll(root) {
    /* Nur neue Selects anfassen, nie alle synchronisieren:
       sonst läuft das bei jeder DOM-Änderung über die
       ganze Seite und die App hängt. */
    var scope = root && root.querySelectorAll ? root : document;
    if (scope.tagName === 'SELECT') enhance(scope);
    scope.querySelectorAll('select:not([data-dw-enhanced])')
      .forEach(enhance);
  }
  var enhanceTimer = 0, enhanceRoots = [];
  function scheduleEnhance(mutations) {
    if (mutations) mutations.forEach(function (m) {
      m.addedNodes.forEach(function (n) {
        if (n.nodeType === 1) enhanceRoots.push(n);
      });
    });
    if (enhanceTimer) return;
    enhanceTimer = setTimeout(function () {
      enhanceTimer = 0;
      if (!enhanceRoots.length) return;
      /* In Häppchen arbeiten, Rest NICHT verwerfen: sonst
         bleiben bei großen Ansichten (525) Selects nativ. */
      var roots = enhanceRoots.splice(0, 40);
      /* Ein kaputter/abgehaengter Knoten darf den Rest nicht stoppen. */
      roots.forEach(function (r) {
        try { enhanceAll(r); } catch (e) {}
      });
      if (enhanceRoots.length) scheduleEnhance(null);
    }, 30);
  }

  /* ---------- Zurück: Blatt/Dialog/Menü, dann Verlauf ----------
     Android zählt Hash-Wechsel in der WebView nicht zuverlässig
     als canGoBack(); deshalb eigener Routen-Verlauf. Erst auf
     der Startseite darf die App verlassen werden. */
  var backStack = [];
  var backExpected = '';
  function currentRoute() {
    var h = (typeof location !== 'undefined' && location.hash) || '#/';
    return (h === '#' || h === '') ? '#/' : h;
  }
  function seedBackStack() {
    var h = currentRoute();
    backStack = (h === '#/') ? ['#/'] : ['#/', h];
  }
  seedBackStack();
  window.addEventListener('hashchange', function () {
    var h = currentRoute();
    if (backExpected && h === backExpected) { backExpected = ''; return; }
    if (backStack[backStack.length - 1] === h) return;
    if (backStack.length > 1 &&
        backStack[backStack.length - 2] === h) {
      backStack.pop(); return;
    }
    backStack.push(h);
    if (backStack.length > 60) backStack.splice(1, backStack.length - 60);
  });
  function visibleEl(el) {
    return !!(el && !el.hidden &&
      el.getAttribute('aria-hidden') !== 'true');
  }
  function closeTopDialog() {
    if (openSheet) { closeSheet(true); return true; }
    var ids = ['confirm-modal', 'form-modal', 'gcode-preview',
      'ha-camera-full', 'web-detail', 'onboarding'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (!visibleEl(el)) continue;
      var btn = el.querySelector(
        '#confirm-no,#form-modal-no,#gp-close,#gp-cancel,' +
        '#ha-camera-close,#orig-cancel,#ob-skip,' +
        '.dw-select-cancel,.slicer-sheet-cancel,' +
        '[data-close],[aria-label*="schließen" i]');
      if (btn) { btn.click(); return true; }
      if (ids[i] === 'onboarding' || ids[i] === 'web-detail') {
        el.hidden = true; el.innerHTML = ids[i] === 'web-detail' ? '' : el.innerHTML;
      } else if (el.parentNode) el.parentNode.removeChild(el);
      return true;
    }
    var sheet = document.querySelector(
      '.slicer-sheet-backdrop,.modal-backdrop,.gcode-overlay');
    if (visibleEl(sheet)) {
      var b = sheet.querySelector(
        '.slicer-sheet-cancel,#confirm-no,#form-modal-no,#gp-close');
      if (b) b.click();
      else if (sheet.parentNode) sheet.parentNode.removeChild(sheet);
      return true;
    }
    return false;
  }
  window.__dwHandleBack = function () {
    if (closeTopDialog()) return true;
    if (typeof window.__closeCameraFullscreen === 'function' &&
        window.__closeCameraFullscreen()) return true;
    if (typeof window.__drawerOpen === 'function' &&
        window.__drawerOpen()) {
      if (typeof window.__closeDrawer === 'function') {
        window.__closeDrawer();
      }
      return true;
    }
    var h = currentRoute();
    if (backStack.length > 1) {
      backStack.pop();
      var target = backStack[backStack.length - 1] || '#/';
      if (target !== h) {
        backExpected = target;
        location.hash = target;
        return true;
      }
    }
    if (h !== '#/') {
      backStack = ['#/'];
      backExpected = '#/';
      location.hash = '#/';
      return true;
    }
    /* Desktop: Ansicht-Verlauf in app.js über Ereignis. */
    var handled = false;
    try {
      var ev = new CustomEvent('dw-back', { cancelable: true });
      handled = !window.dispatchEvent(ev);
    } catch (e) {}
    return handled;
  };
  window.__dwBackStack = function () { return backStack.slice(); };

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (window.__dwHandleBack && window.__dwHandleBack()) {
        e.preventDefault(); e.stopPropagation();
      }
    }
  }, true);
  document.addEventListener('selectstart', function (e) {
    var el = e.target;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ||
        el.isContentEditable)) return;
    e.preventDefault();
  }, true);
  document.addEventListener('contextmenu', function (e) {
    var el = e.target;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ||
        el.isContentEditable)) return;
    if (el && el.closest && el.closest(
        'button,select,label,.card,.dw-select-btn')) {
      e.preventDefault();
    }
  }, true);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      enhanceAll(document);
    });
  } else enhanceAll(document);
  if (window.MutationObserver) {
    new MutationObserver(scheduleEnhance).observe(
      document.documentElement, { childList: true, subtree: true });
  }

  /* Einstellungen vereinfachen: Suche + wenige offene Gruppen,
     Rest ausklappbar. Modus bestimmt Tiefe. Keine feste Liste. */
  function enhanceSettings(root, mode) {
    if (!root || root.dataset.dwSettingsSimple) return;
    var cards = Array.prototype.slice.call(root.children).filter(
      function (el) {
        return el.classList && (el.classList.contains('printer-card') ||
          el.classList.contains('card') ||
          el.classList.contains('mode-card'));
      });
    if (cards.length < 2) return;
    root.dataset.dwSettingsSimple = '1';
    mode = mode || document.body.dataset.uiMode ||
      (document.body.classList.contains('easy-mode') ? 'einfach' : 'normal');
    var openCount = mode === 'einfach' ? 1 :
      mode === 'normal' ? 2 : mode === 'experte' ? 3 : cards.length;
    var bar = document.createElement('section');
    bar.className = 'settings-simple-bar';
    bar.innerHTML =
      '<label class="settings-search-label">Einstellung suchen' +
      '<input class="settings-search" type="search" ' +
      'placeholder="z. B. Sprache, Schichthöhe, Brim, Server" ' +
      'autocomplete="off"></label>' +
      '<p class="settings-defaults"></p>' +
      '<p class="settings-empty" hidden>Nichts gefunden. ' +
      'Suchwort löschen zeigt wieder alles.</p>';
    var first = cards[0];
    root.insertBefore(bar, first);
    var groups = cards.map(function (card, i) {
      var h = card.querySelector('h2,h3');
      var title = h ? h.textContent.trim() : 'Einstellungen';
      var details = document.createElement('details');
      details.className = 'settings-group';
      details.dataset.settingsTitle = title.toLowerCase();
      if (card.id) { details.id = card.id; card.removeAttribute('id'); }
      var summary = document.createElement('summary');
      summary.innerHTML = '<span></span><small></small>';
      summary.querySelector('span').textContent = title;
      summary.querySelector('small').textContent =
        i < openCount ? 'offen' : 'antippen zum Öffnen';
      details.appendChild(summary);
      root.insertBefore(details, card);
      details.appendChild(card);
      details.open = i < openCount;
      details.addEventListener('toggle', function () {
        summary.querySelector('small').textContent =
          details.open ? 'offen' : 'antippen zum Öffnen';
      });
      return details;
    });
    function valueOf(id) {
      var el = root.querySelector('#' + id);
      if (!el) return '';
      if (el.tagName === 'SELECT') {
        var o = el.options[el.selectedIndex];
        return o ? o.textContent.trim() : el.value;
      }
      return String(el.value || '').trim();
    }
    function defaultsText() {
      return 'Nur App-Einstellungen: Modus, Design und Sprache. ' +
        'Drucker, Filament, Schichthöhe und ACE stellst du nur im Slicer ein. ' +
        'Nur wichtige Punkte sind offen, Rest klappt auf.';
    }
    var defaults = bar.querySelector('.settings-defaults');
    defaults.textContent = defaultsText();
    root.addEventListener('change', function () {
      defaults.textContent = defaultsText();
    });
    var search = bar.querySelector('.settings-search');
    var empty = bar.querySelector('.settings-empty');
    var groupText = groups.map(function (g) {
      return g.textContent.toLowerCase();
    });
    var settingsTimer = 0;
    search.addEventListener('input', function () {
      if (settingsTimer) clearTimeout(settingsTimer);
      settingsTimer = setTimeout(function () {
      var q = search.value.trim().toLowerCase();
      var shown = 0;
      groups.forEach(function (g, i) {
        var hit = !q || groupText[i].indexOf(q) >= 0;
        g.hidden = !hit;
        if (hit) shown++;
        g.open = q ? hit : i < openCount;
      });
      empty.hidden = shown !== 0;
      }, 100);
    });
    if (window.DWSelect) window.DWSelect.enhanceAll(root);
  }
  window.DWSettingsSimple = { enhance: enhanceSettings };
  window.DWSelect = { enhanceAll: enhanceAll, close: closeSheet };
})();
