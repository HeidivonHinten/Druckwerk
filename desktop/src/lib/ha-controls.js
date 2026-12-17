'use strict';
/* HA-Druckersteuerung für das Drucker-Menü: Kamera und Vorheizen
   eindeutig je ausgewähltem Drucker zuordnen.
   - Kamera: nur Entitäten, die über Modell/Gerätename/Registry-
     Beziehung (entity -> device_id des Druckers) oder Attribut-
     IDs zu diesem Drucker gehören. Eine Küchenkamera wird nie
     automatisch genommen; sie steht nur als manuell wählbar in
     allCameras, mit Grund.
   - Vorheizen: number/input_number-Zieltemperaturen, HA-Aktion
     (preheat/set_temperature) oder Vorheiz-Button des Druckers.
     Gibt Home Assistant keine Heiz-Aktion her, wird das ehrlich
     gemeldet statt geraten. Heizen nur mit Bestätigung und
     innerhalb fester Grenzen (+ Entitäts-Min/Max).
   Keine Tokens/Secrets hier. */
const haStatus = require('./ha-status');
const disc = require('./ha-discovery');

const flat = s => String(s || '').toLowerCase()
  .replace(/[äöü]/g, c => ({ ä: 'ae', ö: 'oe', ü: 'ue' }[c]))
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const TEMP_LIMITS = { nozzle: [150, 320], bed: [30, 120] };

function analyzeControls(input = {}) {
  const states = Array.isArray(input.states) ? input.states : [];
  const reg = input.registries || {};
  const devices = Array.isArray(reg.devices) ? reg.devices : [];
  const regEntities = Array.isArray(reg.entities) ? reg.entities : [];
  const printersIn = input.printers || {};
  const selectedKey = input.selectedPrinterKey || null;
  const deviceById = new Map(devices.filter(d => d && d.id)
    .map(d => [String(d.id), d]));
  const regById = new Map(regEntities.filter(e => e && e.entity_id)
    .map(e => [String(e.entity_id), e]));
  /* Effektive IDs je Drucker (inkl. Auswahl) als Zuordnungsanker. */
  const effByKey = {};
  for (const [key, entry] of Object.entries(printersIn))
    effByKey[key] = disc.effectivePrinter(entry);
  const keyByDeviceId = {}, keyByPrinterId = {};
  for (const [key, eff] of Object.entries(effByKey)) {
    if (eff.deviceId) keyByDeviceId[String(eff.deviceId)] = key;
    if (eff.printerId) keyByPrinterId[String(eff.printerId)] = key;
  }
  const deviceKey = (deviceId, depth = 0) => {
    if (!deviceId || depth > 3) return null;
    if (keyByDeviceId[String(deviceId)])
      return keyByDeviceId[String(deviceId)];
    const d = deviceById.get(String(deviceId));
    if (!d) return null;
    const m = disc.modelKeyOfText(
      [d.name_by_user, d.name, d.model].filter(Boolean).join(' '));
    if (m) return m.key;
    if (d.via_device_id) return deviceKey(d.via_device_id, depth + 1);
    return null;
  };
  const entityKey = (n, raw) => {
    const attrs = raw.attributes || {};
    /* Explizite IDs und Registry-Gerät schlagen den Namen:
       Entitäten desselben Geräts gehören zu diesem Drucker,
       auch wenn sie umbenannt sind (z. B. betttemperatur_
       einstellen ohne Drucker-Präfix am S1-Gerät). */
    if (attrs.device_id && keyByDeviceId[String(attrs.device_id)])
      return { key: keyByDeviceId[String(attrs.device_id)],
        source: 'device_id-Attribut des Druckers' };
    if (attrs.printer_id && keyByPrinterId[String(attrs.printer_id)])
      return { key: keyByPrinterId[String(attrs.printer_id)],
        source: 'printer_id-Attribut des Druckers' };
    const re = regById.get(n.id);
    if (re && re.device_id) {
      const k = deviceKey(re.device_id);
      if (k) return { key: k,
        source: 'Registry: Entität gehört zum Drucker-Gerät' };
    }
    /* Strikt: entity_id zuerst, Resttext nur wenn ID unklar. */
    const m = disc.modelKeyOfText(n.id) ||
      disc.modelKeyOfText([n.name, attrs.model,
        attrs.printer_model, attrs.device_name, attrs.printer_name]
        .filter(Boolean).join(' '));
    if (m) return { key: m.key, source: 'Modell/Name der Entität' };
    const pk = haStatus.printerKeyOf(n);
    if (pk && pk.specific)
      return { key: pk.key, source: 'Modell/Name der Entität' };
    return { key: null, source: null };
  };

  const controls = {};
  const ensure = key => {
    if (!controls[key])
      controls[key] = { key,
        label: (printersIn[key] && printersIn[key].label) ||
          disc.PRINTER_LABEL[key] || key,
        cameras: [], camera: null, aceSlots: [],
        heat: { nozzle: null, bed: null, preheatButton: null,
          cooldownButton: null, service: null,
          /* Ist-Temperaturen (Sensoren) für Ziel/Ist-Rückmeldung,
             getrennt von den Ziel-(number-)Entitäten. */
          actual: { nozzle: null, bed: null } },
        notes: [] };
    return controls[key];
  };
  for (const key of Object.keys(printersIn)) ensure(key);
  if (selectedKey) ensure(selectedKey);
  const allCameras = [];
  /* Heiz-Kandidaten erst sammeln und nach Treffergenauigkeit
     wählen: betttemperatur_einstellen / duesentemperatur_
     einstellen sind die echten Ziel-Entitäten und schlagen
     jede andere Bett-/Düsen-number, egal in welcher
     Reihenfolge HA sie liefert. Generische Kandidaten ohne
     Druckername (number.betttemperatur_einstellen) werden
     unten nur bei Eindeutigkeit dem ausgewählten Drucker
     zugeordnet. */
  const heatCands = { nozzle: [], bed: [] };
  const actualCands = { nozzle: [], bed: [] };
  const numVal = v => Number.isFinite(Number(v)) && v !== null &&
    v !== undefined && v !== '' ? Number(v) : null;
  const heatScore = (role, text, domain, state) => {
    let score = domain === 'climate' ? 40 : 50;
    if (role === 'bed' &&
        /(betttemperatur_einstellen|set_bed_temperature|set_hotbed_temperature)/.test(text))
      score = 100;
    else if (role === 'nozzle' &&
        /(duesentemperatur_einstellen|set_nozzle_temperature)/.test(text)) score = 100;
    else if (/(bett|duese|bed|nozzle)_einstellen/.test(text))
      score = 90;
    else if (/(target|soll|ziel)/.test(text)) score = 80;
    if (/^(unavailable|unknown)$/i.test(String(state || '')))
      score -= 20;
    return score;
  };

  for (const raw of states) {
    const n = haStatus.normEntity(raw);
    if (!n) continue;
    const attrs = raw.attributes || {};
    const text = flat(n.id + ' ' + n.name);
    const accessory = disc.isAccessoryText(n.id + ' ' + n.name);
    const { key, source } = entityKey(n, raw);

    if (n.domain === 'camera') {
      const isPrinterCam = !!key && !accessory;
      allCameras.push({ entity: n.id, label: n.name,
        printerKey: isPrinterCam ? key : null,
        reason: isPrinterCam
          ? 'Druckerkamera (' + source + ')'
          : 'Keine Drucker-Kamera erkannt – wird nie automatisch ' +
            'genommen, nur manuell wählbar' });
      if (isPrinterCam)
        ensure(key).cameras.push(
          { entity: n.id, label: n.name, source,
            state: n.state,
            /* Cloud-Kamera (idle) zuerst, unavailable zuletzt. */
            score: (/^(unavailable|unknown)$/i.test(n.state)
              ? -50 : 10) +
              (/cloud/.test(text) ? 30 : 0) +
              (/^(idle|streaming)$/i.test(n.state) ? 10 : 0) });
      continue;
    }
    /* ACE-Fach erkennen (auch Zubehör-Entität): Fach-Nr. +
       Material (z. B. PETG) aus Zustand/Attributen. */
    if (key && /(ace|fach|slot|spule|tray)/.test(text) &&
        /(fach|slot|spule|tray|filament|material)/.test(text)) {
      const slotMatch = text.match(
        /(?:fach|slot|spule|tray)_?([1-9])/) ||
        String(n.name).match(/(?:Fach|Slot)\s*([1-9])/i);
      const materialRaw = [attrs.filament_type, attrs.material,
        attrs.filament, attrs.type, raw.state]
        .find(v => typeof v === 'string' &&
          /^(PETG|PLA|ABS|ASA|TPU|PA|PC|PET|HIPS|PVA|BVOH)/i
            .test(v.trim()));
      const slot = slotMatch ? Number(slotMatch[1]) : null;
      const c = ensure(key);
      if (!c.aceSlots.some(x => x.entity === n.id))
        c.aceSlots.push({ entity: n.id, label: n.name, slot,
          material: materialRaw
            ? materialRaw.trim().toUpperCase().slice(0, 20) : '',
          state: n.state });
    }
    const isNozzle = /(nozzle|extruder|hotend|duese)/.test(text);
    const isBed = /(heatbed|heated_bed|bed|bett|build_plate)/.test(text);
    const isChamber = /(chamber|enclosure|kammer)/.test(text);
    if (!accessory && !isChamber &&
        ['number', 'input_number'].includes(n.domain) &&
        /(temp|temperature|target|soll|ziel|einstellen|heat|vorheiz|preheat)/.test(text) &&
        !/(diameter|durchmesser|fan|luefter|flow|speed|geschwindigkeit)/.test(text)) {
      const role = isNozzle && !isBed ? 'nozzle'
        : isBed && !isNozzle ? 'bed' : null;
      if (role)
        heatCands[role].push({ key, entity: n.id, label: n.name,
          domain: n.domain,
          min: numVal(attrs.min), max: numVal(attrs.max),
          step: numVal(attrs.step),
          current: numVal(raw.state), state: n.state,
          score: heatScore(role, text, n.domain, raw.state),
          source: source || 'generische Ziel-Entität ohne ' +
            'Druckername' });
      continue;
    }
    if (!accessory && n.domain === 'climate' &&
        (isNozzle || isBed) && !isChamber) {
      const role = isNozzle ? 'nozzle' : 'bed';
      heatCands[role].push({ key, entity: n.id, label: n.name,
        domain: 'climate', min: null, max: null, step: null,
        current: null, state: n.state,
        score: heatScore(role, text, 'climate', raw.state),
        source: source || 'generische Ziel-Entität ohne ' +
          'Druckername' });
      continue;
    }
    /* Ist-Temperaturen für die Ziel/Ist-Rückmeldung. */
    if (!accessory && n.domain === 'sensor' && !isChamber &&
        /(temperatur|temperature|temp)/.test(text) &&
        !/(einstellen|target|soll|ziel)/.test(text)) {
      const role = isNozzle && !isBed ? 'nozzle'
        : isBed && !isNozzle ? 'bed' : null;
      if (role)
        actualCands[role].push({ key, entity: n.id, label: n.name,
          value: numVal(raw.state),
          score: (/(betttemperatur|duesentemperatur)/.test(text)
            ? 90 : 50) +
            (/^(unavailable|unknown)$/i.test(String(raw.state || ''))
              ? -20 : 0),
          source: source || 'generischer Temperatur-Sensor' });
    }
    if (!key || accessory) continue;
    const heat = ensure(key).heat;
    if (['button', 'switch'].includes(n.domain)) {
      if (/(cooldown|cool_down|abkuehl|abkuhl|heater_off|heat_off)/.test(text)) {
        if (!heat.cooldownButton)
          heat.cooldownButton = { entity: n.id, label: n.name,
            domain: n.domain, source };
      } else if (/(preheat|vorheiz|heat_up|aufheiz)/.test(text)) {
        if (!heat.preheatButton)
          heat.preheatButton = { entity: n.id, label: n.name,
            domain: n.domain,
            role: isNozzle && !isBed ? 'nozzle'
              : isBed && !isNozzle ? 'bed' : 'both',
            source };
      }
    }
  }

  /* Beste Heiz-/Ist-Kandidaten je Drucker zuordnen. Generische
     Entität ohne Druckername (z. B. number.betttemperatur_
     einstellen) nur, wenn sie die einzige ihrer Art ist, der
     ausgewählte Drucker sie braucht und kein anderer Drucker
     sie ebenfalls braucht – sonst nicht geraten, dann meldet
     Vorheizen ehrlich „Bett-Ziel nicht gesetzt“. */
  const assignCands = (candsByRole, apply) => {
    for (const role of ['nozzle', 'bed']) {
      const list = [...candsByRole[role]]
        .sort((a, b) => b.score - a.score);
      for (const key of Object.keys(controls)) {
        const best = list.find(c => c.key === key);
        if (best) apply(key, role, best);
      }
      const generic = list.filter(c => !c.key);
      const distinct = [...new Set(generic.map(c => c.entity))];
      if (selectedKey && controls[selectedKey] &&
          distinct.length === 1) {
        const selHas = list.some(c => c.key === selectedKey);
        const otherNeeds = Object.keys(controls).some(k =>
          k !== selectedKey &&
          !list.some(c => c.key === k));
        if (!selHas && !otherNeeds)
          apply(selectedKey, role, { ...generic[0],
            source: generic[0].source + ' – einziger Kandidat, ' +
              'dem ausgewählten Drucker zugeordnet' });
      }
    }
  };
  assignCands(heatCands, (key, role, c) => {
    const { key: _k, score: _s, ...ent } = c;
    ensure(key).heat[role] = ent;
  });
  assignCands(actualCands, (key, role, c) => {
    const { key: _k, score: _s, ...ent } = c;
    ensure(key).heat.actual[role] = ent;
  });

  /* HA-Heiz-Aktionen (preheat/set_temperature/cooldown). Eine
     generische Aktion gilt für den Drucker, dessen IDs sie als
     Felder verlangt; eine modellgebundene nur für dieses Modell. */
  for (const svc of disc.normalizeServices(input.services)) {
    const nameFlat = flat(svc.name);
    if (!/(preheat|vorheiz|set_temperature|set_temp|heat|cooldown|cool_down)/.test(nameFlat))
      continue;
    if (/print_and_upload/.test(nameFlat)) continue;
    const slim = disc.slimService(svc);
    const fields = slim.fields;
    const hasIdField = fields.some(f =>
      /^(printer_id|device_id|config_entry|config_entry_id)$/
        .test(flat(f.name)));
    const m = disc.modelKeyOfText(svc.name + ' ' + svc.domain);
    const targets = m ? [m.key]
      : hasIdField || /anycubic|kobra|printer|drucker/.test(
          svc.domain + ' ' + svc.name)
        ? Object.keys(controls) : [];
    for (const key of targets) {
      const heat = ensure(key).heat;
      if (!heat.service)
        heat.service = { domain: svc.domain, name: svc.name,
          fields, target: slim.target,
          cooldown: /(cooldown|cool_down)/.test(nameFlat) };
    }
  }

  for (const c of Object.values(controls)) {
    c.cameras.sort((a, b) => (b.score || 0) - (a.score || 0));
    c.aceSlots.sort((a, b) =>
      (a.slot || 99) - (b.slot || 99));
    /* Verfügbare Kamera (z. B. cloud_kamera idle) automatisch;
       unavailable-Kamera nie. Gleichstand = wählen lassen. */
    c.camera = c.cameras.length &&
      (c.cameras[0].score || 0) > 0 &&
      (c.cameras.length === 1 ||
        (c.cameras[0].score || 0) > (c.cameras[1].score || 0))
      ? c.cameras[0].entity : null;
    if (c.cameras.length > 1 && !c.camera)
      c.notes.push('Mehrere Kameras für ' + c.label +
        ' erkannt – bitte im Drucker-Menü die richtige wählen ' +
        '(Auswahl wird gespeichert).');
    if (!c.cameras.length)
      c.notes.push('Keine Druckerkamera für ' + c.label +
        ' erkannt. Andere Kameras (z. B. Küche) werden nicht ' +
        'automatisch genommen.');
    const h = c.heat;
    if (h.nozzle && !h.bed && !h.service)
      c.notes.push('Bett-Ziel-Entität (betttemperatur_einstellen) ' +
        'für ' + c.label + ' nicht gefunden – „Vorheizen: Düse + ' +
        'Bett“ meldet dann einen Fehler und heizt die Düse nicht ' +
        'allein. Entitäten neu laden / Diagnose prüfen.');
    if (h.bed && !h.nozzle && !h.service)
      c.notes.push('Düsen-Ziel-Entität ' +
        '(duesentemperatur_einstellen) für ' + c.label +
        ' nicht gefunden – „Vorheizen: Düse + Bett“ meldet dann ' +
        'einen Fehler.');
    if (!h.nozzle && !h.bed && !h.preheatButton && !h.service)
      c.notes.push('Home Assistant bietet für ' + c.label +
        ' keine Heiz-Aktion (keine Zieltemperatur-Entität, kein ' +
        'Vorheiz-Button, keine preheat/set_temperature-Aktion). ' +
        'Vorheizen geht dann nur am Drucker oder in der ' +
        'Anycubic-/Handy-App.');
  }
  return { controls, allCameras };
}

/* Zielwerte prüfen: feste Sicherheitsgrenzen ablehnen,
   Entitäts-Min/Max/Step dagegen clampen/runden (HA number-
   Entitäten antworten sonst mit 400, z. B. Bett 85 bei max 80
   oder Step 5). 0 = aus nur, wenn die Entität 0 erlaubt –
   sonst würde number.set_value mit 400 abgelehnt. */
function validateTemp(role, value, entity) {
  const v = Number(value);
  if (!Number.isFinite(v))
    throw new Error('Bitte eine Zieltemperatur für ' +
      (role === 'nozzle' ? 'die Düse' : 'das Bett') + ' eintragen.');
  const min = entity && entity.min !== null &&
    entity.min !== undefined ? Number(entity.min) : null;
  const max = entity && entity.max !== null &&
    entity.max !== undefined ? Number(entity.max) : null;
  const step = entity && entity.step !== null &&
    entity.step !== undefined ? Number(entity.step) : null;
  if (v === 0) {
    if (min !== null && min > 0)
      throw new Error('Diese Entität erlaubt kein Aus (0 °C), ' +
        'Minimum ist ' + min + ' °C. Abkühlen geht dann über ' +
        'den HA-Button oder am Drucker. Es wurde nichts gesendet.');
    return 0;
  }
  const [lo, hi] = TEMP_LIMITS[role];
  if (v < lo || v > hi)
    throw new Error('Zieltemperatur ' +
      (role === 'nozzle' ? 'Düse' : 'Bett') + ' muss zwischen ' +
      lo + ' und ' + hi + ' °C liegen (oder 0 = aus). ' +
      'Es wurde nichts gesendet.');
  let out = v;
  if (min !== null && Number.isFinite(min))
    out = Math.max(min, out);
  if (max !== null && Number.isFinite(max))
    out = Math.min(max, out);
  out = disc.roundToStep(out, min, step);
  if (min !== null && Number.isFinite(min))
    out = Math.max(min, out);
  if (max !== null && Number.isFinite(max))
    out = Math.min(max, out);
  return out;
}

const NOZZLE_FIELD = /^(nozzle|extruder|hotend|duese|duesentemperatur)(_temp|_temperature|_target|_soll|_einstellen)?$/;
const BED_FIELD = /^(bed|heatbed|heated_bed|bett|betttemperatur|build_plate)(_temp|_temperature|_target|_soll|_einstellen)?$/;
function serviceHeatData(service, eff, temps) {
  const data = {}, unknown = [], covered = [];
  const put = (f, value) => {
    const r = disc.coerceServiceValue(f, value);
    if (!r.ok) { unknown.push(f.name + ' (' + r.error + ')'); return; }
    data[f.name] = r.value;
  };
  for (const f of service.fields || []) {
    const n = flat(f.name);
    const idField = /^(printer_id|anycubic_printer_id)$/.test(n)
      ? 'printerId' : n === 'device_id' ? 'deviceId'
      : /^(config_entry|config_entry_id)$/.test(n)
        ? 'configEntry' : null;
    const tempRole = NOZZLE_FIELD.test(n) ||
        /^(nozzle|extruder|hotend|duese).*temp/.test(n) ? 'nozzle'
      : BED_FIELD.test(n) || /^(bed|heatbed|bett).*temp/.test(n)
        ? 'bed'
      : /^(temperature|temp|target_temperature|target_temp)$/.test(n)
        ? (temps.nozzle !== undefined ? 'nozzle' : 'bed') : null;
    if (idField) {
      const anycubic = /anycubic/i.test(service.domain || '');
      /* Optionales printer_id weglassen: verbundene Registry-
         Kennung („<user>-<printer>“) = HTTP 400, device_id
         ist das Ziel. Pflicht nur als reine Zahl. */
      if (idField === 'printerId' && !f.required) continue;
      if (!f.required && !(anycubic &&
          (idField === 'deviceId' || idField === 'configEntry')))
        continue;
      if (idField === 'printerId' && eff.printerId &&
          f.selector === 'number' &&
          !disc.isValidPrinterId(eff.printerId))
        unknown.push(f.name + ' (keine reine Zahl – wird ' +
          'nicht gesendet, sonst HTTP 400)');
      else if (eff[idField]) put(f, eff[idField]);
      else unknown.push(f.name + ' (nicht zugeordnet)');
    } else if (tempRole) {
      if (temps[tempRole] !== undefined) {
        put(f, temps[tempRole]);
        if (data[f.name] !== undefined) covered.push(tempRole);
      } else if (f.required) unknown.push(f.name);
    } else if (f.required) {
      if (f.default !== undefined) put(f, f.default);
      else unknown.push(f.name);
    }
    /* Optionale unbekannte Felder weglassen (HA-Default gilt). */
  }
  if (/anycubic/i.test(service.domain || '')) {
    if (data.config_entry === undefined) {
      if (eff.configEntry) data.config_entry = String(eff.configEntry);
      else unknown.push('config_entry (nicht zugeordnet)');
    }
    if (data.device_id === undefined) {
      if (eff.deviceId) data.device_id = String(eff.deviceId);
      else unknown.push('device_id (Ziel-Gerät nicht zugeordnet)');
    }
  }
  if ((service.target || []).includes('device') &&
      data.device_id === undefined &&
      !(service.fields || []).some(f => flat(f.name) === 'device_id')) {
    if (eff.deviceId) data.device_id = String(eff.deviceId);
    else unknown.push('device_id (Ziel-Gerät nicht zugeordnet)');
  }
  const payloadErrors = disc.validateServicePayload(service, data)
    .filter(e => !/fehlt \(Pflichtfeld\)/.test(e));
  for (const e of payloadErrors)
    if (!unknown.some(u => u.startsWith(e.split(' ')[0])))
      unknown.push(e);
  return { data, unknown, covered };
}

/* Heiz-/Abkühl-Aufrufe bauen. mode: nozzle|bed|both|cooldown.
   Heizen nur mit confirmed=true. „both“ (Vorheizen) setzt
   Düse UND Bett – Bett zuerst, damit ein Bett-Fehler die
   Düse gar nicht erst allein heizen lässt. Fehlt ein Ziel
   (keine betttemperatur_einstellen-Entität, Aktion ohne
   Bett-Feld, nur Vorheiz-Button ohne Zielwerte), ehrlicher
   Fehler VOR dem Senden statt Teil-Erfolg. */
function buildHeatCalls(control, eff, mode, temps = {}, confirmed) {
  if (!control)
    throw new Error('Drucker noch nicht erkannt. Zuerst ' +
      '„Drucker-Entitäten laden“. Es wurde nichts gesendet.');
  const label = control.label || control.key;
  const heat = control.heat || {};
  const effIds = eff && eff.manualFields !== undefined
    ? eff : disc.effectivePrinter(eff);
  if (mode !== 'cooldown' && !confirmed)
    throw new Error('Bitte vor dem Heizen bestätigen: ' +
      '„Ich bin am Drucker, Bett ist frei.“ ' +
      'Es wurde nichts gesendet.');
  /* Bett zuerst: schlägt das Bett-Setzen fehl, wurde die Düse
     noch nicht allein vorgeheizt. */
  let wanted;
  try {
    wanted = mode === 'cooldown' ? { bed: 0, nozzle: 0 }
      : mode === 'nozzle'
        ? { nozzle: validateTemp('nozzle', temps.nozzle, heat.nozzle) }
        : mode === 'bed'
          ? { bed: validateTemp('bed', temps.bed, heat.bed) }
          : { bed: validateTemp('bed', temps.bed, heat.bed),
              nozzle: validateTemp('nozzle', temps.nozzle,
                heat.nozzle) };
    if (mode === 'cooldown')
      for (const role of ['bed', 'nozzle'])
        if (heat[role]) validateTemp(role, 0, heat[role]);
  } catch (e) {
    /* Abkühlen: erlaubt eine Entität kein 0, nimmt der
       HA-Abkühl-Button den Weg statt eines 400-Fehlers. */
    if (mode === 'cooldown' && heat.cooldownButton) {
      const b = heat.cooldownButton;
      return { label, wanted: { bed: 0, nozzle: 0 }, calls: [{
        domain: b.domain,
        service: b.domain === 'switch' ? 'turn_on' : 'press',
        data: { entity_id: b.entity },
        label: 'Abkühlen über HA-Button (' + b.label + ')' }] };
    }
    throw e;
  }
  const calls = [];
  const missingRoles = [];
  for (const role of Object.keys(wanted)) {
    const ent = heat[role];
    if (ent && /^(unavailable|unknown)$/i.test(
        String(ent.state || ''))) {
      /* Unverfügbare Entität würde HA mit 400 ablehnen:
         als fehlend behandeln (Aktion/Button kann übernehmen),
         sonst ehrlicher Fehler vor dem Senden. */
      missingRoles.push(role);
    } else if (ent) {
      if (ent.domain === 'climate')
        calls.push({ domain: 'climate', service: 'set_temperature',
          role, entity: ent.entity, value: wanted[role],
          data: { entity_id: ent.entity,
            temperature: wanted[role] },
          label: (role === 'nozzle' ? 'Düse' : 'Bett') + ' Ziel ' +
            wanted[role] + ' °C (' + ent.label + ')' });
      else
        calls.push({ domain: ent.domain, service: 'set_value',
          role, entity: ent.entity, value: wanted[role],
          data: { entity_id: ent.entity, value: Number(wanted[role]) },
          label: (role === 'nozzle' ? 'Düse' : 'Bett') + ' Ziel ' +
            wanted[role] + ' °C (' + ent.label + ')' });
    } else missingRoles.push(role);
  }
  if (!missingRoles.length) return { calls, label, wanted };
  if (mode === 'cooldown' && heat.cooldownButton && !calls.length) {
    const b = heat.cooldownButton;
    return { label, wanted, calls: [{
      domain: b.domain,
      service: b.domain === 'switch' ? 'turn_on' : 'press',
      data: { entity_id: b.entity },
      label: 'Abkühlen über HA-Button (' + b.label + ')' }] };
  }
  if (heat.service) {
    const svcTemps = {};
    for (const role of missingRoles) svcTemps[role] = wanted[role];
    const { data, unknown, covered } =
      serviceHeatData(heat.service, effIds, svcTemps);
    /* Aktion muss jedes fehlende Ziel wirklich setzen – ein
       reines Düsen-Feld deckt das Bett nicht ab. */
    const uncovered = missingRoles.filter(r => !covered.includes(r));
    if (!unknown.length && !uncovered.length)
      return { label, wanted, calls: [...calls, {
        domain: heat.service.domain, service: heat.service.name,
        role: missingRoles.join('+'), value: null, data,
        label: (mode === 'cooldown' ? 'Abkühlen' : 'Vorheizen') +
          ' ' + missingRoles.map(r =>
            (r === 'bed' ? 'Bett' : 'Düse') + ' Ziel ' +
            wanted[r] + ' °C').join(' + ') +
          ' über HA-Aktion ' + heat.service.domain + '.' +
          heat.service.name }] };
    if (uncovered.length || !calls.length)
      throw new Error((uncovered.includes('bed')
        ? 'Bett-Ziel nicht gesetzt: die HA-Heiz-Aktion ' +
          heat.service.domain + '.' + heat.service.name +
          ' hat kein Bett-Temperaturfeld für ' + label +
          ' (Bett Ziel ' + wanted.bed + ' °C). '
        : 'Die HA-Heiz-Aktion ' + heat.service.domain + '.' +
          heat.service.name + ' ist für ' + label +
          ' nicht nutzbar: fehlt ' +
          [...unknown, ...uncovered].join(', ') + '. ') +
        'Es wurde nichts gesendet – die Düse wird nicht allein ' +
        'vorgeheizt.');
  }
  /* Vorheiz-Button kennt keine Zielwerte (Bett 85 °C PETG
     wäre nicht gesetzt) – nur für Einzel-Modus, nie für
     „Düse + Bett“. */
  if (mode !== 'cooldown' && mode !== 'both' &&
      heat.preheatButton && !calls.length &&
      (heat.preheatButton.role === 'both' ||
       heat.preheatButton.role === mode)) {
    const b = heat.preheatButton;
    return { label, wanted, calls: [{
      domain: b.domain,
      service: b.domain === 'switch' ? 'turn_on' : 'press',
      data: { entity_id: b.entity },
      label: 'Vorheizen über HA-Button (' + b.label +
        ') – Zielwerte kommen aus Home Assistant, nicht aus ' +
        'deinem Filament-Profil' }] };
  }
  throw new Error((missingRoles.includes('bed')
      ? 'Bett-Ziel nicht gesetzt: für ' + label +
        ' wurde keine Bett-Ziel-Entität ' +
        '(number.…betttemperatur_einstellen) gefunden' +
        (mode === 'both' || mode === 'cooldown'
          ? ' – Düse und Bett müssen beide gesetzt werden, ' +
            'die Düse wird nicht allein vorgeheizt' : '') + '. '
      : 'Home Assistant bietet für ' + label +
        ' keine nutzbare Heiz-Aktion für ' +
        missingRoles.map(r =>
          r === 'nozzle' ? 'die Düse' : 'das Bett').join(' und ') +
        ' (keine Zieltemperatur-Entität/Aktion gefunden). ') +
    'Entitäten neu laden oder Diagnose prüfen; sonst am ' +
    'Drucker / in der Anycubic-App vorheizen. ' +
    'Es wurde nichts gesendet.');
}

function formatControlsDiagnosis(saved) {
  if (!saved || !saved.controls) return [];
  const selected = saved.selectedPrinterKey;
  const lines = ['Drucker-Menü (Kamera/Vorheizen):'];
  const entries = Object.values(saved.controls).sort((a, b) =>
    (b.key === selected) - (a.key === selected));
  for (const c of entries) {
    const h = c.heat || {};
    lines.push('- ' + c.label +
      (selected && c.key === selected ? ' (ausgewählt)' : '') +
      ': Kamera ' +
      ((c.camera && ((c.cameras || [])
          .find(x => x.entity === c.camera) || {}).label) ||
        c.camera || (c.cameras && c.cameras.length
        ? c.cameras.map(x => x.label).join(' / ') +
          ' (bitte wählen)'
        : 'keine Druckerkamera erkannt')) +
      '; Vorheizen Düse ' +
      (h.nozzle ? h.nozzle.label : 'keine Entität') +
      ', Bett ' + (h.bed ? h.bed.label : 'keine Entität') +
      (h.preheatButton ? ', Vorheiz-Button ' +
        h.preheatButton.label : '') +
      (h.service ? ', HA-Aktion ' + h.service.domain + '.' +
        h.service.name : '') +
      (c.aceSlots && c.aceSlots.length
        ? '; ACE: ' + c.aceSlots.map(x =>
            'Fach ' + (x.slot || '?') +
            (x.material ? ' ' + x.material : '')).join(', ')
        : '') + '.');
    for (const note of c.notes || []) lines.push('  Hinweis: ' + note);
  }
  const foreign = (saved.allCameras || [])
    .filter(c => !c.printerKey);
  if (foreign.length)
    lines.push('Nicht automatisch genommene Kameras: ' +
      foreign.map(c => c.label).join(', ') +
      ' (keine Drucker-Kamera erkannt).');
  return lines;
}

/* Nach dem Senden zurücklesen: Steht das Ziel wirklich in
   der number-Entität (betttemperatur_einstellen /
   duesentemperatur_einstellen), und wie ist die Ist-
   Temperatur? Bett-Abweichung = Fehler, kein stiller
   Teil-Erfolg („Düse heizt, Bett nicht“). states = rohe
   /api/states-Liste. Rückgabe {ok, lines, failures[]}. */
function verifyHeatReadback(control, wanted, states) {
  const heat = (control && control.heat) || {};
  const byId = new Map((states || [])
    .filter(s => s && s.entity_id)
    .map(s => [String(s.entity_id), s]));
  const fmt = v => v === null || v === undefined ||
      !Number.isFinite(Number(v))
    ? 'unbekannt'
    : String(Math.round(Number(v) * 10) / 10).replace('.', ',');
  const lines = [], failures = [];
  for (const role of ['bed', 'nozzle']) {
    if (wanted[role] === undefined) continue;
    const name = role === 'bed' ? 'Bett' : 'Düse';
    const ent = heat[role];
    const actualEnt = heat.actual && heat.actual[role];
    const actualState = actualEnt && byId.get(actualEnt.entity);
    const actual = actualState
      ? Number(actualState.state) : null;
    let setValue = null, verified = false;
    if (ent && ent.entity) {
      const st = byId.get(ent.entity);
      if (st) {
        setValue = ent.domain === 'climate'
          ? Number((st.attributes || {}).temperature)
          : Number(st.state);
        verified = Number.isFinite(setValue) &&
          Math.abs(setValue - wanted[role]) <= 1;
      }
    }
    lines.push(name + ' Ziel ' + wanted[role] + ' °C' +
      (ent ? ' (' + ent.entity + ', in HA eingestellt: ' +
        fmt(setValue) + ' °C)' : ' (keine Ziel-Entität)') +
      ', Ist ' + fmt(actual) + ' °C' +
      (actualEnt ? ' (' + actualEnt.label + ')' : ''));
    if (ent && !verified)
      failures.push(name + '-Ziel nicht gesetzt: Ziel ' +
        wanted[role] + ' °C, Home Assistant meldet für ' +
        ent.entity + ' ' + fmt(setValue) + ' °C' +
        ', Ist ' + fmt(actual) + ' °C');
  }
  return { ok: !failures.length, lines, failures };
}

module.exports = { analyzeControls, buildHeatCalls, validateTemp,
  formatControlsDiagnosis, verifyHeatReadback, TEMP_LIMITS };
