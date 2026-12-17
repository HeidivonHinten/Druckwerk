'use strict';
/* v2.9.7 Nutzer: Schnell und Alle-525 klar getrennt (nicht
   mehr gleich): Schnell gross (115), 525 nur Einstellungen
   mit Reitern Prozess/Filament/Drucker, wirklich klickbar.
   Interaktiver DOM-Stub: Reiter klicken, Suche, Werte ändern/
   speichern, Modell wechseln, Slicen-Aufruf an die Bridge. */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
const www = path.join(__dirname, '..', 'assets', 'www');
const read = f => fs.readFileSync(path.join(www, f), 'utf8');
const SCRIPTS = ['models.js', 'parser.js', 'printers.js',
  'slicer-presets.js', 'settings-catalog.js', 'slicer.js',
  'library.js', 'plate.js', 'ha.js', 'generator.js',
  'server.js', 'manual.js', 'i18n.js',
  'modes.js', 'easy.js', 'app.js'];

function makeEl(id) {
  const el = {
    id: id || '', value: '', textContent: '', innerHTML: '',
    disabled: false, checked: false, hidden: false, open: false,
    style: {}, dataset: {}, listeners: {}, attrs: {},
    tagName: 'DIV', type: '',
    classList: { add() {}, remove() {}, toggle() {},
      contains: () => false },
    addEventListener(t, fn) {
      (this.listeners[t] = this.listeners[t] || []).push(fn);
    },
    dispatch(t, ev) {
      (this.listeners[t] || []).slice().forEach(fn =>
        fn(Object.assign({ type: t, target: this }, ev || {})));
    },
    click() { this.dispatch('click'); },
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    getAttribute(k) { return this.attrs[k]; },
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    scrollIntoView() { this.scrolled = true; },
    focus() {}
  };
  return el;
}

function render(hash, storage) {
  const timers = [];
  const sliceCalls = [];
  let els = new Map();
  let tabCache = null, keyCache = null, metaCache = null;
  const appEl = makeEl('app');
  let html = '';
  Object.defineProperty(appEl, 'innerHTML', {
    get: () => html,
    set: v => { html = String(v); els = new Map();
      tabCache = null; keyCache = null; metaCache = null; }
  });
  appEl.querySelector = sel =>
    sel === '.expert-tabs' ? makeEl('expert-tabs') : null;
  appEl.querySelectorAll = sel => {
    if (sel === '[data-expert-tab]') {
      if (!tabCache) {
        tabCache = [...html.matchAll(/data-expert-tab="(\w+)"/g)]
          .map(m => { const b = makeEl('');
            b.dataset.expertTab = m[1]; b.tagName = 'BUTTON';
            return b; });
      }
      return tabCache;
    }
    if (sel === '[data-key]' ||
        sel === 'input[type="checkbox"][data-key]') {
      if (!keyCache) {
        keyCache = new Map();
        for (const m of html.matchAll(
            /<(input|select)[^>]*data-key="([^"]+)"/g)) {
          if (keyCache.has(m[2])) continue;
          const el = makeEl('');
          el.dataset.key = m[2];
          el.tagName = m[1].toUpperCase();
          el.type = /type="checkbox"/.test(m[0]) ? 'checkbox' : '';
          keyCache.set(m[2], el);
        }
      }
      const all = [...keyCache.values()];
      return sel.includes('checkbox')
        ? all.filter(e => e.type === 'checkbox') : all;
    }
    if (sel === '[data-group-meta]') {
      if (!metaCache) {
        metaCache = [...html.matchAll(/data-group-meta="([^"]+)"/g)]
          .map(m => { const el = makeEl('');
            el.attrs['data-group-meta'] = m[1]; return el; });
      }
      return metaCache;
    }
    return [];
  };
  const sandbox = {
    console,
    location: { hash },
    localStorage: {
      getItem: k => (k in storage ? storage[k] : null),
      setItem: (k, v) => { storage[k] = v; }
    },
    document: {
      documentElement: { dataset: {} },
      body: { classList: { add() {}, remove() {}, toggle() {} },
        dataset: {} },
      getElementById: id => {
        if (id === 'app') return appEl;
        if (!els.has(id)) els.set(id, makeEl(id));
        return els.get(id);
      },
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {}
    },
    addEventListener: () => {},
    scrollTo: () => {}, scrollY: 0,
    requestAnimationFrame: () => 0,
    setTimeout: fn => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
    Android: {
      sliceModel: (p, name, json) =>
        sliceCalls.push({ path: p, name, settings: JSON.parse(json) }),
      shareText: () => {}
    }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  SCRIPTS.forEach(f => vm.runInContext(read(f), sandbox));
  return { html: () => appEl.innerHTML, appEl, sandbox, storage,
    sliceCalls, runTimers: () => timers.splice(0).forEach(fn => fn()),
    el: id => sandbox.document.getElementById(id),
    tabs: () => appEl.querySelectorAll('[data-expert-tab]'),
    keyEl: k => appEl.querySelectorAll('[data-key]')
      .find(e => e.dataset.key === k) };
}
const easy = () => ({ 'druckarchiv.uiMode': JSON.stringify('einfach') });
const comboOf = st => JSON.parse(
  st['druckarchiv.sliceProfilesV15']).combos['s1|PETG'];

/* ---------- Schneller Slicer: gross, auch im Einfach-Modus --- */
{
  const r = render('#/slicer-schnell', easy());
  const h = r.html();
  assert.ok(h.includes('Schneller Slicer'), 'Titel Schnell');
  ['id="f-model"', 'id="f-printer"', 'id="f-material"',
   'id="f-preset"', 'id="f-ace"', 'ACE / Farbe',
   'Mein Profil aus', 'id="do-slice"', 'Einstellung suchen']
    .forEach(x => assert.ok(h.includes(x), 'Schnell: ' + x));
  ['layer_height', 'wall_loops', 'sparse_infill_density',
   'sparse_infill_pattern', 'enable_support', 'support_type',
   'brim_type', 'nozzle_temperature', 'hot_plate_temp']
    .forEach(k => assert.ok(h.includes('data-key="' + k + '"'),
      'Schnell-Feld ' + k));
  ['Schnell', 'Qualität', 'Wände & Oberflächen', 'Füllung (Infill)',
   'Stützen', 'Haftung (Brim / Skirt / Raft)',
   'Geschwindigkeiten & Beschleunigung', 'Kühlung & Filament',
   'Sonstiges'].forEach(g => assert.ok(h.includes(g), 'Gruppe ' + g));
  assert.strictEqual((h.match(/data-key=/g) || []).length, 115,
    'alle 115 grundsätzlichen Einstellungen');
  assert.ok(!h.includes('basic-') && !h.includes('easy-support') &&
    !h.includes('<span class="expert-tab">'),
    'kein Mini-Formular, keine toten Span-Reiter');
  /* Trennung: Schnell hat keine 525-Reiter/Reset/Export */
  assert.ok(h.includes('data-slicer-view="fast"') &&
    h.includes('115 grundsätzliche Einstellungen') &&
    !h.includes('data-expert-tab=') &&
    !h.includes('id="expert-search"') &&
    !h.includes('id="expert-reset-section"') &&
    !h.includes('id="expert-reset-all"') &&
    !h.includes('id="expert-export"') &&
    !h.includes('Prozess (300)') &&
    !h.includes('Alle 525 Einstellungen'),
    'Schnell: kein 525-Reiter, keine Expertenleiste');

  /* Werte ändern + speichern */
  const walls = r.keyEl('wall_loops');
  walls.value = '4'; walls.dispatch('input');
  const sup = r.keyEl('enable_support');
  sup.checked = true; sup.dispatch('input');
  assert.strictEqual(comboOf(r.storage).values.wall_loops, '4');
  assert.strictEqual(comboOf(r.storage).values.enable_support, '1');

  /* Slicen ruft Bridge mit den Werten */
  r.el('do-slice').click();
  assert.strictEqual(r.sliceCalls.length, 1, 'Slicen-Aufruf');
  assert.strictEqual(
    r.sliceCalls[0].settings.overrides.wall_loops, '4');
  assert.strictEqual(
    r.sliceCalls[0].settings.overrides.enable_support, '1');

  /* Modell wechseln bleibt im grossen Slicer */
  const routes = [...h.matchAll(/value="(#\/s\/[^"]+)"/g)]
    .map(m => m[1]);
  assert.ok(routes.length >= 30, 'Modell-Auswahl voll: ' + routes.length);
  const modelEl = r.el('f-model');
  modelEl.value = routes[5];
  modelEl.dispatch('change');
  assert.strictEqual(r.sandbox.location.hash, routes[5]);
  r.sandbox.route(false); /* hashchange simulieren */
  assert.ok(r.html().includes('Schneller Slicer') &&
    (r.html().match(/data-key=/g) || []).length === 115,
    'nach Modellwechsel weiter gross');
  assert.strictEqual(JSON.parse(
    r.storage['druckarchiv.lastSlicerModelRoute']), routes[5],
    'Modellwahl gespeichert');
}

/* ---------- 525er: Reiter klicken, Suche, Werte, Slicen ----- */
{
  const r = render('#/slicer-alle', easy());
  let h = r.html();
  assert.ok(h.includes('<h1 style="font-size:26px">Alle 525 Einstellungen</h1>') &&
    h.includes('Großer Slicer · nur Einstellungen') &&
    h.includes('Prozess 300 · Filament 116 · Drucker 109'));
  ['id="f-model"', 'id="f-printer"', 'id="f-material"',
   'id="expert-search"', 'id="expert-reset-section"',
   'id="expert-reset-all"', 'id="expert-export"',
   'id="do-slice"', 'data-slicer-view="all"',
   'Preset:', 'im Schnellen Slicer']
    .forEach(x => assert.ok(h.includes(x), '525: ' + x));
  /* Trennung: kein Schnell-Formular doppelt oben/unten */
  ['id="f-preset"', 'id="f-ace"', 'id="ace-info-box"',
   'ACE / Farbe', 'id="reset-preset"', 'Mein Profil aus',
   'id="import-box"', 'id="slice-search"', 'data-key=',
   'Schnell-Felder', 'data-group="quick"']
    .forEach(x => assert.ok(!h.includes(x),
      '525 ohne Schnell-Doppelung: ' + x));
  assert.ok(h.includes('Prozess (300)') &&
    h.includes('Filament (116)') &&
    h.includes('Drucker (109)'), '525 Reiter mit Zählung');
  assert.ok(h.includes('<button type="button" class="expert-tab active" ' +
    'data-expert-tab="process"'), 'Prozess-Reiter aktiv (Button)');
  assert.ok(!h.includes('<span class="expert-tab">'),
    'keine toten Span-Reiter');
  ['Qualität', 'Stärke', 'Geschwindigkeit', 'Stützen',
   'Multimaterial', 'Sonstiges']
    .forEach(g => assert.ok(h.includes(g), 'Prozess-Gruppe ' + g));
  assert.ok(h.includes('data-expert-lazy=') &&
    (h.match(/data-expert-key=/g) || []).length < 20,
    'Gruppen lazy (kein Hänger durch 300 Felder)');

  const clickTab = name => {
    const btn = r.tabs().find(b => b.dataset.expertTab === name);
    assert.ok(btn && btn.listeners.click, 'Reiter ' + name + ' klickbar');
    btn.click();
    h = r.html();
    assert.ok(h.includes('class="expert-tab active" ' +
      'data-expert-tab="' + name + '"'), 'Reiter aktiv: ' + name);
  };
  clickTab('filament');
  assert.ok(h.includes('Temperaturen') && h.includes('Kühlung') &&
    h.includes('Filament zurücksetzen'), 'Filament-Gruppen');
  clickTab('machine');
  assert.ok(h.includes('Bauraum &amp; Düse') || h.includes('Bauraum'),
    'Drucker-Gruppen');
  assert.ok(h.includes('Drucker zurücksetzen'));
  clickTab('process');
  assert.ok(h.includes('Prozess zurücksetzen'));

  /* Lazy-Gruppe öffnen baut Felder */
  const lazyBox = makeEl('');
  lazyBox.attrs['data-expert-lazy'] = 'process|Qualität';
  const details = makeEl(''); details.open = true;
  details.querySelector = () => lazyBox;
  r.el('expert-box').dispatch('toggle', { target: details });
  assert.ok(lazyBox.innerHTML.includes('data-expert-key="layer_height"'),
    'Lazy-Gruppe füllt Felder');

  /* Suche über alle 525, dann Reiterwechsel schluckt sie nicht */
  const search = r.el('expert-search');
  search.value = 'seam_position';
  search.dispatch('input');
  r.runTimers();
  assert.ok(r.el('expert-groups').innerHTML
    .includes('data-expert-key="seam_position"'), 'Suche findet Key');
  clickTab('filament');
  assert.ok(h.includes('data-expert-lazy=') &&
    h.includes('id="expert-search" type="search" value=""'),
    'Reiterwechsel leert Suche und zeigt Filament-Gruppen');

  /* Werte ändern/speichern: Prozess + Drucker, ungültig nicht */
  const fakeField = (section, key, value) => {
    const el = makeEl(''); el.tagName = 'INPUT'; el.type = 'text';
    el.dataset.expertSection = section;
    el.dataset.expertKey = key; el.value = value;
    return el;
  };
  r.el('expert-box').dispatch('input',
    { target: fakeField('process', 'accel_to_decel_factor', '60%') });
  r.el('expert-box').dispatch('input',
    { target: fakeField('machine', 'z_offset', '0.05') });
  r.el('expert-box').dispatch('input',
    { target: fakeField('process', 'accel_to_decel_factor', 'abc') });
  const combo = comboOf(r.storage);
  assert.strictEqual(combo.expert.process.accel_to_decel_factor, '60%',
    'Prozesswert gespeichert, ungültiger verworfen');
  assert.strictEqual(combo.expert.machine.z_offset, '0.05',
    'Druckerwert gespeichert');

  /* Slicen: Prozess-Override an Engine, Drucker getrennt */
  r.el('do-slice').click();
  assert.strictEqual(r.sliceCalls.length, 1, '525 Slicen-Aufruf');
  const st = r.sliceCalls[0].settings;
  assert.strictEqual(st.overrides.accel_to_decel_factor, '60%');
  assert.strictEqual(st.machineOverrides.z_offset, '0.05');
  assert.ok(st.expertCounts.process >= 1 &&
    st.expertCounts.machine >= 1, 'Experten-Zählung an Bridge');

  /* Modell wechseln bleibt in Alle-525 (nicht Schnell) */
  const routes525 = [...h.matchAll(/value="(#\/s\/[^"]+)"/g)]
    .map(m => m[1]);
  assert.ok(routes525.length >= 30, '525 Modell-Auswahl');
  const model525 = r.el('f-model');
  model525.value = routes525[3];
  model525.dispatch('change');
  r.sandbox.route(false);
  assert.ok(r.html().includes('Alle 525 Einstellungen') &&
    r.html().includes('data-slicer-view="all"') &&
    !r.html().includes('id="f-ace"'),
    'nach Modellwechsel weiter Alle-525');
}

console.log('test_slicer_big.js: ok (Schnell 115 gross ohne 525, ' +
  '525 nur Einstellungen Reiter/Suche/Werte/Slicen)');
