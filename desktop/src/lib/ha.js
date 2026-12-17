'use strict';
/* Home Assistant REST: Status, Kamera, Steuerung, Diagnose.
   Token bleibt in der App, wird nie protokolliert/ausgegeben.
   WICHTIG gegen endloses „Lädt …“: Das Zeitlimit gilt für die
   GESAMTE Anfrage inkl. Antwortkörper (nicht nur bis zu den
   Kopfzeilen) und für Test/Diagnose als Gesamtfrist über beide
   Anfragen (/api/ + /api/states). Jede Stufe endet also mit
   Erfolg oder klarem deutschem Fehler.
   http nur im privaten Netz, fern nur https (Token-Schutz). */
const { isPrivateHost } = require('./phone');
const haStatus = require('./ha-status');
const haDiscovery = require('./ha-discovery');
const haControls = require('./ha-controls');

const HA_TIMEOUTS = {
  gesamtMs: 12000,   /* Verbindung prüfen / Entitäten / Diagnose */
  kameraMs: 20000,
  befehlMs: 10000    /* Service-Aufruf: Kopfzeilen = ausgeführt */
};

function haError(code, message, httpStatus) {
  const e = new Error(message);
  e.code = code;
  if (httpStatus) e.httpStatus = httpStatus;
  return e;
}

/* HA-Fehlerantwort bereinigen: Status + Body gehören in die
   Diagnose (sonst ist ein 400 nicht erklärbar), aber niemals
   Token/Secrets/signierte URLs. Body wird begrenzt, JSON-
   message-Felder bevorzugt, alles andere als Text. */
function sanitizeHaErrorBody(text, token) {
  let s = String(text || '').slice(0, 4000);
  if (token) s = s.split(String(token)).join('[entfernt]');
  s = s
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [entfernt]')
    .replace(/((?:access_token|token|password|passwd|secret|api[_-]?key|authorization)["']?\s*[:=]\s*["']?)[^"',}\s&]+/gi,
      '$1[entfernt]')
    .replace(/([?&]token=)[^&\s"']+/gi, '$1[entfernt]');
  try {
    const j = JSON.parse(s);
    const msg = j && (j.message || j.error ||
      (j.errors && JSON.stringify(j.errors)));
    if (msg) s = typeof msg === 'string' ? msg : JSON.stringify(msg);
    else s = JSON.stringify(j);
  } catch { /* Textantwort */ }
  return s.replace(/\s+/g, ' ').trim().slice(0, 800);
}
function haHttpError(status, bodyText, token) {
  const body = sanitizeHaErrorBody(bodyText, token);
  let message;
  if (/fetch project gcode data|AMS paint info/i.test(body)) {
    const e = haError('gcode-metadaten',
      'Die Anycubic-Integration kann die Filamentdaten dieser ' +
      'G-Code-Datei nicht lesen (HTTP ' + status + '), der Druck ' +
      'wurde nicht gestartet. Datei mit DruckWerk neu slicen ' +
      '(ab 1.8.15 stehen paint_info und Filament-Listen im ' +
      'G-Code) oder die Aktion ohne Cloud-Speichern nehmen.',
      status);
    e.haBody = body;
    return e;
  }
  if (status === 400)
    message = 'Home Assistant lehnt die Anfrage als ungültig ab ' +
      '(HTTP 400)' + (body ? ': ' + body : '') +
      '. Es wurde nichts automatisch wiederholt. Details stehen ' +
      'in Einstellungen → Diagnose (kopierbar, ohne Token).';
  else
    message = httpMessage(status) +
      (body && status !== 401 && status !== 403
        ? ' Antwort von Home Assistant: ' + body : '');
  const e = haError(status === 401 || status === 403
    ? 'auth' : 'http', message, status);
  if (body) e.haBody = body;
  return e;
}
/* Gesendete Payload für die Diagnose bereinigen: Werte ja
   (config_entry/device_id/printer_id/uploaded_gcode_file/
   slot_number erklären einen 400), aber nie Token/Secrets
   und nie Dateiinhalt. */
function maskIdForDiag(value) {
  const v = String(value === null || value === undefined
    ? '' : value);
  if (!v) return '(leer)';
  let h = 5381;
  for (let i = 0; i < v.length; i++)
    h = ((h << 5) + h + v.charCodeAt(i)) >>> 0;
  const hash = ('0000000' + h.toString(16)).slice(-8);
  return (v.length <= 8 ? v.slice(0, 2) + '…'
    : v.slice(0, 4) + '…' + v.slice(-2)) +
    '#' + hash + ' (' + v.length + ' Zeichen)';
}
function sanitizeHaPayload(data, token) {
  const walk = (v, key, depth) => {
    if (/(config_entry|device_id|entity_id|uploaded_gcode_file|file_id|printer_id)/i
        .test(key || '') &&
        (typeof v === 'string' || typeof v === 'number'))
      return maskIdForDiag(v);
    if (/^(file_content|content|gcode|gcode_content|file_data|data)$/i
        .test(key || ''))
      return '[Dateiinhalt entfernt, ' +
        String(v == null ? '' : v).length + ' Zeichen]';
    if (typeof v === 'string') {
      let out = token ? v.split(String(token)).join('[entfernt]') : v;
      out = sanitizeHaErrorBody(out, token);
      return out.length > 200 ? out.slice(0, 200) + '…' : out;
    }
    if (Array.isArray(v))
      return depth > 4 ? '[…]' : v.slice(0, 20)
        .map(x => walk(x, key, depth + 1));
    if (v && typeof v === 'object') {
      if (depth > 4) return '[…]';
      const out = {};
      for (const [k, x] of Object.entries(v).slice(0, 30)) {
        /* Token-/Secret-Feld vollständig weglassen, nicht
           einmal als Feldname im Diagnose-Export. */
        if (/(token|password|passwd|secret|api[_-]?key|credential|authorization|auth)/i
            .test(k)) continue;
        out[k] = walk(x, k, depth + 1);
      }
      return out;
    }
    return v;
  };
  return walk(data || {}, '', 0);
}
/* Letzter HA-Fehler als kopierbarer Diagnose-Abschnitt. */
function formatLastHaError(last) {
  if (!last || !last.message) return [];
  const lines = ['Letzter Home-Assistant-Fehler' +
    (last.at ? ' (' + new Date(last.at).toLocaleString('de-DE') +
      ')' : '') + ':',
    '  Aktion: ' + (last.action || 'Home Assistant'),
    '  HTTP-Status: ' + (last.httpStatus || 'keiner'),
    '  Meldung: ' + sanitizeHaErrorBody(last.message)];
  if (last.body)
    lines.push('  Antwort von Home Assistant (bereinigt): ' +
      sanitizeHaErrorBody(last.body));
  const safeFields = (last.payloadFields || []).filter(f =>
    !/(token|password|passwd|secret|api[_-]?key|credential|authorization)/i
      .test(f));
  if (safeFields.length)
    lines.push('  Gesendete Felder: ' + safeFields.join(', '));
  if (last.payload)
    lines.push('  Gesendete Payload (bereinigt, ohne Token/' +
      'Dateiinhalt): ' +
      JSON.stringify(sanitizeHaPayload(last.payload)));
  lines.push('  Kein automatischer zweiter Versuch; enthält ' +
    'keinen Token.');
  return lines;
}

/* Adresse für Anzeige/Diagnose: nie Zugangsdaten, nie Query. */
function sanitizeBase(base) {
  let s = String(base || '').trim();
  if (!s) return '(keine Adresse eingetragen)';
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  try { return new URL(s).origin; }
  catch { return '(Adresse nicht lesbar)'; }
}

function httpMessage(status) {
  if (status === 401 || status === 403)
    return 'Home Assistant ist erreichbar, lehnt den Token aber ab ' +
      '(HTTP ' + status + '). Token stimmt nicht oder ist abgelaufen. ' +
      'Bitte in Home Assistant ein neues Long-Lived Token erstellen ' +
      'und hier eintragen.';
  if (status === 404)
    return 'An dieser Adresse antwortet ein Server, aber nicht die ' +
      'Home-Assistant-API (HTTP 404). Stimmt die Adresse inkl. ' +
      'Port 8123? Kein falscher Dienst/Proxy auf dieser Adresse?';
  if (status === 502 || status === 503 || status === 504)
    return 'Home Assistant bzw. der Proxy davor ist gerade nicht ' +
      'bereit (HTTP ' + status + '). Läuft Home Assistant noch ' +
      'hoch oder ist es abgestürzt? Kurz warten und erneut versuchen.';
  if (status >= 500)
    return 'Home Assistant meldet einen internen Fehler (HTTP ' +
      status + '). In Home Assistant unter Einstellungen → System ' +
      '→ Protokolle nachsehen, ob die Integration läuft.';
  return 'Home Assistant meldet Fehler HTTP ' + status +
    '. Bitte Adresse prüfen und in Home Assistant nachsehen, ' +
    'ob die Integration läuft.';
}

class HaClient {
  constructor(base, token, opts = {}) {
    this.base = String(base || '').trim().replace(/\/+$/, '');
    if (this.base && !/^https?:\/\//i.test(this.base))
      this.base = 'http://' + this.base;
    this.token = token || '';
    this.fetchImpl = opts.fetchImpl || fetch;
    this.registryImpl = opts.registryImpl || null;
    /* Ausgewählter Drucker ist verbindlich (z. B. Kobra S1
       Combo): Discovery/Controls filtern darauf. */
    this.selectedPrinterKey = opts.selectedPrinterKey || null;
    this.selectedPrinterLabel = opts.selectedPrinterLabel || '';
    this.timeouts = { ...HA_TIMEOUTS, ...(opts.timeouts || {}) };
    if (this.base) {
      let u;
      try { u = new URL(this.base); }
      catch {
        throw haError('adresse',
          'Home-Assistant-Adresse kann ich nicht lesen. ' +
          'Beispiel: http://192.168.1.10:8123');
      }
      if (u.username || u.password)
        throw haError('adresse',
          'Bitte kein Passwort/Token in die Adresse schreiben. ' +
          'Adresse und Token gehören in getrennte Felder.');
      if (u.protocol === 'http:' && !isPrivateHost(u.hostname))
        throw haError('adresse',
          'Home Assistant über http geht nur im Heimnetz/Hotspot/VPN. ' +
          'Für fern bitte die https-Adresse nehmen, sonst wäre der ' +
          'Token ungeschützt unterwegs.');
      this.base = u.origin;
    }
  }

  /* Eine Anfrage mit harter Frist. read: 'json' | 'buffer' | 'none'.
     Die Frist endet erst, wenn der Körper gelesen ist (bei 'none'
     genügen die Kopfzeilen: ein Service-Befehl ist dann schon
     ausgeführt, ein hängender Körper darf keinen zweiten Versuch
     provozieren). Wirft haError mit code:
     adresse|token-fehlt|timeout|nicht-erreichbar|auth|http|antwort */
  async request(pathname, { method = 'GET', body, read = 'json',
      ms, ohneToken = false, headers = {} } = {}) {
    if (!this.base)
      throw haError('adresse',
        'Bitte Home-Assistant-Adresse eintragen, ' +
        'z. B. http://192.168.1.10:8123');
    if (!this.token && !ohneToken)
      throw haError('token-fehlt',
        'Bitte Long-Lived Token aus Home Assistant eintragen ' +
        '(nur in dieser App, wird verschlüsselt gespeichert).');
    if (ms !== undefined && ms <= 0)
      throw haError('timeout',
        'Home Assistant antwortet nicht (Zeitüberschreitung nach ' +
        Math.round(this.timeouts.gesamtMs / 1000) + ' Sekunden). ' +
        'Erneut versuchen oder „Diagnose“ öffnen.');
    const limit = ms || this.timeouts.gesamtMs;
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, limit);
    const timeoutError = () => haError('timeout',
      'Home Assistant antwortet nicht (Zeitüberschreitung nach ' +
      Math.round(limit / 1000) + ' Sekunden). Läuft Home Assistant, ' +
      'stimmt die Adresse (IP + Port 8123) und ist der PC im ' +
      'selben Netz/VPN? Dann „Erneut versuchen“ oder „Diagnose“.');
    try {
      let res;
      try {
        res = await this.fetchImpl(this.base + pathname, {
          method, signal: ctl.signal,
          headers: {
            ...(this.token
              ? { Authorization: 'Bearer ' + this.token } : {}),
            ...(headers['Content-Type'] === null ? {}
              : { 'Content-Type': headers['Content-Type'] ||
                  'application/json' }),
            ...Object.fromEntries(Object.entries(headers)
              .filter(([k, v]) => k !== 'Content-Type' && v !== null))
          },
          ...(body !== undefined ? { body } : {})
        });
      } catch (e) {
        if (timedOut || (e && e.name === 'AbortError'))
          throw timeoutError();
        throw haError('nicht-erreichbar',
          'Home Assistant nicht erreichbar. Adresse (IP + Port 8123), ' +
          'Netz (WLAN/Hotspot/VPN) und ob Home Assistant läuft prüfen. ' +
          'Windows-Firewall/Netzwerk „Privat“ ebenfalls prüfen.');
      }
      if (!res.ok) {
        /* Fehler-Body lesen (begrenzt, bereinigt) – ohne ihn ist
           ein 400 nicht diagnostizierbar. Kein Retry. */
        let bodyText = '';
        try {
          bodyText = res.text ? await res.text() : '';
        } catch (e) {
          if (timedOut || (e && e.name === 'AbortError'))
            throw timeoutError();
        }
        throw haHttpError(res.status, bodyText, this.token);
      }
      if (read === 'none') {
        try { if (res.body && res.body.cancel) res.body.cancel(); }
        catch { /* Körper egal, Befehl ist durch */ }
        return { status: res.status, data: null };
      }
      let data;
      try {
        if (read === 'buffer')
          data = Buffer.from(await res.arrayBuffer());
        else if (read === 'json-or-none') {
          const text = res.text ? await res.text() : '';
          data = text && text.trim() ? JSON.parse(text) : null;
        } else data = await res.json();
      } catch (e) {
        if (timedOut || (e && e.name === 'AbortError'))
          throw timeoutError();
        throw haError('antwort',
          'Die Antwort von dieser Adresse ist kein Home Assistant ' +
          '(kein lesbares JSON). Stimmt die Adresse, oder hängt ' +
          'dort eine Login-/Proxy-Seite dazwischen?', res.status);
      }
      return { status: res.status, data };
    } finally { clearTimeout(timer); }
  }

  /* Restfrist einer Gesamtfrist; <=0 heißt: schon abgelaufen. */
  static restMs(deadline) { return deadline - Date.now(); }

  async states(deadline) {
    const ms = deadline
      ? HaClient.restMs(deadline) : this.timeouts.gesamtMs;
    if (ms <= 0)
      throw haError('timeout',
        'Home Assistant antwortet nicht (Zeitüberschreitung nach ' +
        Math.round(this.timeouts.gesamtMs / 1000) + ' Sekunden). ' +
        'Erneut versuchen oder „Diagnose“ öffnen.');
    const { data } = await this.request('/api/states', { ms });
    if (!Array.isArray(data))
      throw haError('antwort',
        'Home Assistant hat keine Entitätenliste geliefert. ' +
        'Stimmt die Adresse wirklich zu Home Assistant?');
    return data;
  }

  static counts(states) {
    return {
      entities: states.length,
      anycubic: states.filter(s =>
        /anycubic|kobra/i.test(s.entity_id || '')).length,
      cameras: states.filter(s =>
        String(s.entity_id || '').startsWith('camera.')).length
    };
  }

  /* entity_picture-Pfade (signiert) nur als Kamera-Fallback im
     Main-Prozess: nie in Settings/Diagnose/Renderer speichern.
     Nur HA-eigene Pfade zur selben Kamera, keine Fremd-URLs. */
  static cameraFallbacks(states) {
    const out = {};
    for (const st of states || []) {
      const id = String(st.entity_id || '');
      const pic = st.attributes && st.attributes.entity_picture;
      if (!/^camera\.[a-z0-9_]+$/i.test(id) ||
          typeof pic !== 'string') continue;
      const path = pic.trim();
      if (path.length > 500 || path.startsWith('//') ||
          !(path.startsWith('/api/camera_proxy/' + id) ||
            path.startsWith('/api/camera_proxy_stream/' + id)))
        continue;
      out[id] = path;
    }
    return out;
  }

  async test() {
    const deadline = Date.now() + this.timeouts.gesamtMs;
    const { data } = await this.request('/api/',
      { ms: HaClient.restMs(deadline) });
    const states = await this.states(deadline);
    const discovery = await this.discover(states, deadline);
    return { message: (data && data.message) || 'ok',
      ...HaClient.counts(states), discovery,
      cameraFallbacks: HaClient.cameraFallbacks(states),
      checkedAt: new Date().toISOString() };
  }

  async services(deadline) {
    const ms = deadline
      ? HaClient.restMs(deadline) : this.timeouts.gesamtMs;
    if (ms <= 0) throw haError('timeout',
      'Home Assistant antwortet nicht (Zeitüberschreitung).');
    const { data } = await this.request('/api/services', { ms });
    if (!Array.isArray(data) && !(data && typeof data === 'object'))
      throw haError('antwort',
        'Home Assistant hat keine Aktionenliste geliefert.');
    return data;
  }

  /* Discovery (config_entry/printer_id/device_id + print_and_
     upload-Aktion) innerhalb der Gesamtfrist, parallel:
     /api/services + WebSocket-Registry. Best effort: Fehler
     werden deutsche Hinweise, sie blockieren Status nie.
     Token nur hier im Main-Prozess (WS-Auth), nie im Ergebnis. */
  async discover(states, deadline) {
    const rest = deadline ? HaClient.restMs(deadline)
      : this.timeouts.gesamtMs;
    const notes = [];
    if (rest < 300) {
      notes.push('Automatische Erkennung diesmal übersprungen ' +
        '(Zeitlimit fast erreicht) – gespeicherte Werte bleiben.');
      const d = haDiscovery.discoverFromData({ states, notes,
        selectedPrinterKey: this.selectedPrinterKey,
        selectedPrinterLabel: this.selectedPrinterLabel });
      const c = haControls.analyzeControls({ states,
        printers: d.printers,
        selectedPrinterKey: this.selectedPrinterKey });
      return { ...d, controls: c.controls,
        allCameras: c.allCameras };
    }
    const cap = Math.min(rest, 6000);
    const svcDeadline = Date.now() + cap;
    const [svc, reg] = await Promise.all([
      this.services(svcDeadline).catch(e => {
        notes.push('Aktionenliste (/api/services) nicht ladbar: ' +
          e.message);
        return null;
      }),
      (this.registryImpl
        ? this.registryImpl(this.base, this.token,
            { timeoutMs: cap })
        : haDiscovery.fetchRegistry(this.base, this.token,
            { timeoutMs: cap })
      ).catch(e => {
        notes.push('Registry nicht verfügbar: ' + e.message +
          ' Angaben kommen dann aus Entitäten/Aktionen.');
        return null;
      })
    ]);
    if (reg && Array.isArray(reg.errors))
      for (const e of reg.errors) notes.push('Registry: ' + e);
    const discovery = haDiscovery.discoverFromData({
      states, services: svc, registries: reg || {}, notes,
      selectedPrinterKey: this.selectedPrinterKey,
      selectedPrinterLabel: this.selectedPrinterLabel });
    const c = haControls.analyzeControls({ states, services: svc,
      registries: reg || {}, printers: discovery.printers,
      selectedPrinterKey: this.selectedPrinterKey });
    return { ...discovery, controls: c.controls,
      allCameras: c.allCameras };
  }

  /* Drucker-/Kamera-Entitäten inkl. Attributen (bereinigt, ohne
     access_token o. ä.). Auch Entitäten ohne Drucker-Wort, deren
     Attribute Status/Temperaturen tragen, kommen mit – sonst
     blieben genau die alternativen Quellen unsichtbar. */
  async printers() {
    const deadline = Date.now() + this.timeouts.gesamtMs;
    const states = await this.states(deadline);
    return states.filter(s => haStatus.isRelevantEntity(s))
      .map(s => ({ id: s.entity_id, state: s.state,
        name: (s.attributes && s.attributes.friendly_name) ||
          s.entity_id,
        attrs: haStatus.sanitizeAttrs(s.attributes || {}) }));
  }
  /* Wie printers(), plus sichere Status-Erkennung je Drucker. */
  async printerStatus(manual) {
    const deadline = Date.now() + this.timeouts.gesamtMs;
    const states = await this.states(deadline);
    const entities = states.filter(s => haStatus.isRelevantEntity(s))
      .map(s => ({ id: s.entity_id, state: s.state,
        name: (s.attributes && s.attributes.friendly_name) ||
          s.entity_id,
        attrs: haStatus.sanitizeAttrs(s.attributes || {}) }));
    const discovery = await this.discover(states, deadline);
    return { entities, discovery,
      cameraFallbacks: HaClient.cameraFallbacks(states),
      analysis: haStatus.analyzePrinters(states, manual || {},
        { selectedPrinterKey: this.selectedPrinterKey }) };
  }

  /* Kamera-Standbild über HA (/api/camera_proxy), Fallback:
     erstes Bild aus dem MJPEG-Stream (/api/camera_proxy_stream).
     Harte Gesamtfrist (kein Endlos-Laden, auch wenn fetch das
     Abbruchsignal ignoriert), Bildprüfung, deutsche Fehler.
     Falsche/Küchenkamera verhindert die Zuordnung im
     Drucker-Menü + Main-Guard, nicht diese Funktion. */
  async camera(entity, opts = {}) {
    if (!/^camera\.[a-z0-9_]+$/i.test(String(entity || '')))
      throw haError('adresse',
        'Bitte die Druckerkamera auswählen (camera.…). ' +
        'Es wurde kein Bild geladen.');
    const limit = opts.ms || this.timeouts.kameraMs;
    const deadline = Date.now() + limit;
    const timeoutErr = () => haError('timeout',
      'Kamera antwortet nicht (Zeitüberschreitung nach ' +
      Math.round(limit / 1000) + ' Sekunden). Drucker/Kamera in ' +
      'Home Assistant prüfen, dann „Kamera erneut laden“. ' +
      'Das letzte Bild bleibt mit Zeitstempel sichtbar, falls vorhanden.');
    const withDeadline = (promise, ms) => Promise.race([
      promise,
      new Promise((_, reject) =>
        setTimeout(() => reject(timeoutErr()), Math.max(ms, 1)))]);
    const checkImage = buf => {
      if (!buf || !buf.length)
        throw haError('antwort',
          'Home Assistant liefert kein Kamerabild (leere Antwort). ' +
          'Ist die Druckerkamera in HA verfügbar? Dann erneut laden.');
      const jpeg = buf[0] === 0xff && buf[1] === 0xd8;
      const png = buf[0] === 0x89 && buf[1] === 0x50;
      const webp = buf.length > 12 &&
        buf.toString('ascii', 0, 4) === 'RIFF' &&
        buf.toString('ascii', 8, 12) === 'WEBP';
      if (!jpeg && !png && !webp)
        throw haError('antwort',
          'Home Assistant liefert kein lesbares Kamerabild ' +
          '(kein JPEG/PNG). Stimmt die Druckerkamera-Entität? ' +
          'Dann „Kamera erneut laden“ oder Kamera neu zuordnen.');
      return buf;
    };
    const attempts = [];
    const wrapErr = errors => {
      const list = Array.isArray(errors) ? errors : [errors];
      const first = list[0] || {};
      const tried = attempts.length
        ? ' Versucht: ' + attempts.join(', ') + '.' : '';
      if (list.some(e => e && e.httpStatus >= 500))
        return haError('http',
          'Home Assistant meldet einen internen Fehler (HTTP 500) ' +
          'beim Kamerabild der Druckerkamera.' + tried +
          ' Das liegt an Home Assistant/der Kamera-Integration, ' +
          'nicht an deiner Auswahl. Drucker/Kamera in HA prüfen ' +
          '(läuft die Anycubic-Integration?), dann „Kamera erneut ' +
          'laden“. Das letzte Bild bleibt mit Zeitstempel ' +
          'sichtbar, falls vorhanden.', 500);
      if (first.httpStatus === 404)
        return haError('http',
          'Diese Kamera-Entität gibt es in Home Assistant nicht ' +
          'mehr (HTTP 404).' + tried +
          ' Bitte „Drucker-Entitäten laden“ und die ' +
          'Druckerkamera neu zuordnen.', 404);
      if (['auth', 'timeout', 'antwort', 'adresse', 'token-fehlt']
          .includes(first.code))
        return first.code === 'timeout' ? timeoutErr()
          : haError(first.code, first.message + tried,
              first.httpStatus);
      return haError(first.code || 'nicht-erreichbar',
        'Kamera konnte nicht geladen werden: ' +
        (first.message || 'unbekannter Fehler') + tried +
        ' Dann „Kamera erneut laden“ versuchen.',
        first.httpStatus);
    };
    const errors = [];
    const tryAttempt = async (label, fn) => {
      attempts.push(label);
      try { return checkImage(await fn()); }
      catch (e) { errors.push(e); return null; }
    };
    /* 1) Standbild */
    let img = await tryAttempt('Standbild', async () => {
      const { data } = await withDeadline(
        this.request('/api/camera_proxy/' +
          encodeURIComponent(entity),
          { read: 'buffer', ms: HaClient.restMs(deadline) }),
        HaClient.restMs(deadline));
      return data;
    });
    if (img) return img;
    if (errors.some(e => e.code === 'timeout') ||
        HaClient.restMs(deadline) < 800)
      throw wrapErr(errors);
    /* 2) Live-Stream (erstes Bild), außer bei Token-Fehler */
    if (!errors.some(e => ['auth', 'token-fehlt', 'adresse']
        .includes(e.code))) {
      img = await tryAttempt('Live-Stream', () =>
        withDeadline(this.cameraStreamFrame(
          entity, HaClient.restMs(deadline)),
          HaClient.restMs(deadline)));
      if (img) return img;
      if (errors.some(e => e.code === 'timeout') ||
          HaClient.restMs(deadline) < 500)
        throw wrapErr(errors);
    }
    /* 3) entity_picture (signierter HA-Pfad zur selben Kamera;
       URL wird nie gespeichert/angezeigt) */
    const pic = String(opts.entityPicture || '');
    if (pic && !pic.startsWith('//') &&
        (pic.startsWith('/api/camera_proxy/' + entity) ||
         pic.startsWith('/api/camera_proxy_stream/' + entity))) {
      img = await tryAttempt('entity_picture', async () => {
        const ctl = new AbortController();
        const ms = HaClient.restMs(deadline);
        const timer = setTimeout(() => ctl.abort(), Math.max(ms, 1));
        try {
          const res = await withDeadline(this.fetchImpl(
            this.base + pic,
            { signal: ctl.signal,
              headers: this.token
                ? { Authorization: 'Bearer ' + this.token } : {} }),
            ms);
          if (!res.ok)
            throw haHttpError(res.status,
              res.text ? await res.text().catch(() => '') : '',
              this.token);
          return Buffer.from(await res.arrayBuffer());
        } finally { clearTimeout(timer); }
      });
      if (img) return img;
    }
    throw wrapErr(errors);
  }

  /* Erstes JPEG aus dem MJPEG-Stream lesen, dann sofort
     abbrechen (kein Dauer-Stream, kein Endlos-Laden). */
  async cameraStreamFrame(entity, ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), Math.max(ms, 1));
    try {
      const res = await this.fetchImpl(
        this.base + '/api/camera_proxy_stream/' +
          encodeURIComponent(entity),
        { signal: ctl.signal,
          headers: this.token
            ? { Authorization: 'Bearer ' + this.token } : {} });
      if (!res.ok)
        throw haHttpError(res.status,
          res.text ? await res.text().catch(() => '') : '',
          this.token);
      const extract = buf => {
        const start = buf.indexOf(Buffer.from([0xff, 0xd8]));
        if (start < 0) return null;
        const end = buf.indexOf(Buffer.from([0xff, 0xd9]),
          start + 2);
        return end < 0 ? null : buf.subarray(start, end + 2);
      };
      if (res.body && res.body.getReader) {
        const reader = res.body.getReader();
        let buf = Buffer.alloc(0);
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buf = Buffer.concat([buf, Buffer.from(value)]);
            if (buf.length > 8 * 1024 * 1024)
              throw haError('antwort',
                'Kamera-Stream liefert kein Standbild.');
            const frame = extract(buf);
            if (frame) return frame;
          }
        } finally {
          try { await reader.cancel(); } catch { /* egal */ }
        }
        const frame = extract(buf);
        if (frame) return frame;
        throw haError('antwort',
          'Kamera-Stream liefert kein Standbild.');
      }
      const buf = Buffer.from(await res.arrayBuffer());
      return extract(buf) || buf;
    } finally { clearTimeout(timer); }
  }

  /* Service-Aufruf genau einmal, kein Retry. Nur wenn die
     Aktion eine Antwort deklariert (returnResponse), wird sie
     gelesen (z. B. uploaded_gcode_file) – sonst genügen die
     Kopfzeilen, ein hängender Körper provoziert nichts. */
  async service(domain, service, data, opts = {}) {
    const path = `/api/services/${domain}/${service}` +
      (opts.returnResponse ? '?return_response=true' : '');
    const r = await this.request(path,
      { method: 'POST', body: JSON.stringify(data || {}),
        read: opts.returnResponse ? 'json-or-none' : 'none',
        ms: this.timeouts.befehlMs });
    return { ok: true, data: r.data || null };
  }

  /* G-Code nur an HA hochladen (/api/file_upload, startet
     nichts). Antwort-file_id ist uploaded_gcode_file. */
  async uploadFile(name, content) {
    const safe = String(name || 'druck.gcode')
      .replace(/[^A-Za-z0-9._-]/g, '_');
    const form = new FormData();
    form.append('file', new Blob([content],
      { type: 'application/octet-stream' }), safe);
    const r = await this.request('/api/file_upload',
      { method: 'POST', body: form, read: 'json',
        headers: { 'Content-Type': null },
        ms: 120000 });
    const fileId = r.data && (r.data.file_id || r.data.upload_id);
    if (!fileId || !haDiscovery.isHaFileId(String(fileId)))
      throw haError('antwort',
        'Schritt 1 (Upload an Home Assistant) fehlgeschlagen: ' +
        'Home Assistant hat keine gültige file_id ' +
        'zurückgegeben. Es wurde kein Druck gestartet – ' +
        'Upload erneut versuchen.');
    return { ok: true, fileId: String(fileId), name: safe };
  }

  /* Diagnose wirft nie: sie beantwortet getrennt, ob HA
     erreichbar ist, ob der Token gültig ist und wie viele
     Entitäten es gibt – auch ohne Token (dann meldet HA 401,
     was Erreichbarkeit beweist, aber Token-Gültigkeit verneint).
     Ergebnis enthält nie den Token. */
  static async diagnose(base, token, opts = {}) {
    const started = Date.now();
    const timeoutMs = (opts.timeouts && opts.timeouts.gesamtMs) ||
      HA_TIMEOUTS.gesamtMs;
    const d = {
      ok: false, checkedAt: new Date().toISOString(),
      base: sanitizeBase(base),
      erreichbar: null,      /* true | false | null=nicht prüfbar */
      tokenVorhanden: !!token,
      tokenGueltig: null,    /* true | false | null=nicht prüfbar */
      entitaeten: null, anycubic: null, kameras: null,
      httpStatus: null, fehlerCode: null,
      dauerMs: 0, zeitlimitMs: timeoutMs,
      meldung: '', naechsterSchritt: '', drucker: null, discovery: null
    };
    const finish = () => { d.dauerMs = Date.now() - started; return d; };
    let client;
    try {
      client = new HaClient(base, token, opts);
    } catch (e) {
      d.fehlerCode = e.code || 'adresse';
      d.meldung = e.message;
      d.naechsterSchritt =
        'Adresse korrigieren (zuhause z. B. ' +
        'http://192.168.1.10:8123, fern nur https).';
      return finish();
    }
    if (!client.base) {
      d.fehlerCode = 'adresse';
      d.meldung = 'Keine Home-Assistant-Adresse eingetragen.';
      d.naechsterSchritt =
        'Adresse eintragen (IP deines Home Assistant + Port 8123).';
      return finish();
    }
    const deadline = started + timeoutMs;
    try {
      await client.request('/api/',
        { ms: HaClient.restMs(deadline), ohneToken: true });
      d.erreichbar = true;
      d.tokenGueltig = true;
      d.httpStatus = 200;
    } catch (e) {
      d.fehlerCode = e.code || 'unbekannt';
      d.httpStatus = e.httpStatus || null;
      d.meldung = e.message;
      if (e.code === 'auth') {
        d.erreichbar = true;
        d.tokenGueltig = false;
        if (!token) {
          d.meldung = 'Home Assistant ist erreichbar, aber es ist ' +
            'kein Token eingetragen (HTTP ' + (e.httpStatus || 401) +
            '). Ohne Token gibt Home Assistant keine Daten heraus.';
          d.naechsterSchritt =
            'In Home Assistant ein Long-Lived Token erstellen ' +
            '(Profil → Sicherheit) und hier eintragen.';
        } else {
          d.naechsterSchritt =
            'Neues Long-Lived Token in Home Assistant erstellen ' +
            'und hier ersetzen (altes ggf. löschen).';
        }
      } else if (e.code === 'http' || e.code === 'antwort') {
        d.erreichbar = true;   /* ein Server hat geantwortet */
        d.naechsterSchritt =
          'Adresse/Port prüfen; im Browser muss unter dieser ' +
          'Adresse Home Assistant aufgehen.';
      } else {
        d.erreichbar = false;  /* timeout / nicht-erreichbar */
        d.naechsterSchritt =
          'Läuft Home Assistant? PC im selben WLAN/Hotspot/VPN? ' +
          'IP + Port 8123 stimmen? Windows-Netzwerk „Privat“?';
      }
      return finish();
    }
    try {
      const states = await client.states(deadline);
      const c = HaClient.counts(states);
      d.discovery = await client.discover(states, deadline);
      d.cameraFallbacks = HaClient.cameraFallbacks(states);
      d.drucker = haStatus.analyzePrinters(states, opts.manual || {},
        { selectedPrinterKey: opts.selectedPrinterKey || null });
      d.entitaeten = c.entities;
      d.anycubic = c.anycubic;
      d.kameras = c.cameras;
      d.ok = true;
      d.meldung = 'Alles gut: Home Assistant erreichbar, Token ' +
        'gültig, ' + c.entities + ' Entitäten gefunden (' +
        c.anycubic + ' Anycubic, ' + c.cameras + ' Kameras).' +
        (c.anycubic === 0
          ? ' Aber keine Anycubic-Entitäten – ist die Anycubic-' +
            'Integration in Home Assistant eingerichtet?'
          : '');
      const erkannt = d.drucker.printers.filter(p =>
        p.phase !== 'unbekannt' || p.temps.nozzle !== null).length;
      d.naechsterSchritt = c.anycubic === 0
        ? 'Anycubic-Integration in Home Assistant einrichten/prüfen.'
        : erkannt < d.drucker.printers.length
          ? '„Drucker-Entitäten laden“ drücken; bei „Status ' +
            'unbekannt“ Kandidaten unten prüfen und ggf. manuell ' +
            'zuordnen (DruckWerk rät nicht).'
          : '„Drucker-Entitäten laden“ drücken.';
    } catch (e) {
      /* /api/ ging, Entitäten nicht: Token ist trotzdem gültig. */
      d.fehlerCode = e.code || 'unbekannt';
      d.httpStatus = e.httpStatus || d.httpStatus;
      d.meldung = 'Home Assistant erreichbar und Token gültig, ' +
        'aber die Entitätenliste kam nicht: ' + e.message;
      d.naechsterSchritt = 'Erneut versuchen; bleibt es dabei, ' +
        'Home Assistant neu starten und Integration prüfen.';
    }
    return finish();
  }
}

/* Kopierbarer Diagnose-Text ohne Token/Secrets. */
function formatDiagnosis(d, savedDiscovery, lastError) {
  const jaNein = v => v === true ? 'ja' : v === false ? 'nein'
    : 'nicht prüfbar';
  const zahl = v => v === null || v === undefined
    ? 'nicht ermittelt' : String(v);
  return [
    'DruckWerk – Home-Assistant-Diagnose',
    'Zeit: ' + new Date(d.checkedAt).toLocaleString('de-DE'),
    'Adresse (ohne Token): ' + d.base,
    'Home Assistant erreichbar: ' + jaNein(d.erreichbar),
    'Token eingetragen: ' + (d.tokenVorhanden ? 'ja' : 'nein'),
    'Token gültig: ' + jaNein(d.tokenGueltig),
    'Entitäten gefunden: ' + zahl(d.entitaeten) +
      ' (Anycubic: ' + zahl(d.anycubic) +
      ', Kameras: ' + zahl(d.kameras) + ')',
    'HTTP-Status: ' + zahl(d.httpStatus),
    'Dauer: ' + (d.dauerMs / 1000).toFixed(1).replace('.', ',') +
      ' s (Zeitlimit ' +
      Math.round(d.zeitlimitMs / 1000) + ' s)',
    'Ergebnis: ' + d.meldung,
    'Nächster Schritt: ' + d.naechsterSchritt,
    ...(d.drucker
      ? haStatus.formatPrinterDiagnosis(d.drucker) : []),
    ...haDiscovery.formatDiscoveryDiagnosis(
      savedDiscovery || (d.discovery
        ? haDiscovery.mergeDiscovery(null, d.discovery) : null)),
    ...haControls.formatControlsDiagnosis(
      savedDiscovery || (d.discovery
        ? haDiscovery.mergeDiscovery(null, d.discovery) : null)),
    ...formatLastHaError(lastError ||
      (savedDiscovery && savedDiscovery.lastError)),
    '(Enthält keinen Token und keine Zugangsdaten.)'
  ].join('\n');
}

module.exports = { HaClient, formatDiagnosis, sanitizeBase,
  HA_TIMEOUTS, sanitizeHaErrorBody, sanitizeHaPayload,
  formatLastHaError, haHttpError, maskIdForDiag };
